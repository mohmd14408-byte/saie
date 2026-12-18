import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import {
  getTodaySummaryStats, metric, recentRoles, rejectLearned,
  hasAppliedToCompanyWithinDays,
  recentAttempts, retryBlocked, blockRetry,
  hasRecordedJobForMode,
  listApplications,
  normalizeCompanyName,
  upsertApplicationRecord,
  type DailySummaryStats,
} from '@/db/client';
import type { ApplicationRow } from '@/db/schema';
import { debugLog } from '@/lib/debugLog';
import { answerWithBank } from './answerBank';
import {postingIdentity,discover,rankJob,fingerprint,safeCheckpoint,companyKey} from './discovery';
import { assessJob, searchTitles } from './automation';
import { resumeForSite } from './resume';
import { writeBank, clearLearnedAnswers, type BankRow } from '@/db/client';
import { normalizeLinkedInProfileUrl } from '@/lib/formAgentClient';
import {
  buildAutoFillExternalCareerScript,
  buildConfirmSubmittedScript,
  buildExtractJobsScript,
  buildFillCurrentPageFormScript,
  buildLinkedInEasyApplySearchUrl,
  buildPageProbeScript,
  buildProcessCurrentJobScript,
  pickRandomDelaySeconds,
  type DiscoveredJob,
  type ScriptBridgeMessage,
} from '@/lib/linkedinApplyScript';
import {
  isTrustedLinkedInUrl,
  type LinkedInSessionState,
} from '@/lib/linkedinSession';
import {
  ensureNotificationPermissions,
  sendLocalNotification,
} from '@/lib/notifications';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  parseExcludedKeywords,
  saveSettings,
  type AppSettings,
} from '@/lib/settingsStore';

const KEEP_AWAKE_TAG = 'sai-batch-runner';

function profileCountry({ city, nationality }: Pick<AppSettings, 'city' | 'nationality'>): string {
  const place = (city || '').trim().toLowerCase();
  const origin = (nationality || '').trim().toLowerCase();
  if (/السعودية|الرياض|جدة|مكة|المدينة المنورة|الدمام|الخبر|الظهران|الطائف|الجبيل|تبوك|أبها|بريدة|حائل|جازان|ينبع|الأحساء|نجران/.test(place)) return 'السعودية';
  if (/\b(riyadh|jeddah|makkah|mecca|madinah|medina|dammam|khobar|dhahran|taif|jubail|tabuk|abha|buraidah|hail|jazan|yanbu|najran|ksa|saudi arabia)\b/.test(place)) return 'Saudi Arabia';
  if (/سعود/.test(origin)) return 'السعودية';
  if (/^(sa|sau|ksa|saudi|saudi arabian|saudi arabia)$/i.test(origin)) return 'Saudi Arabia';
  // The requested fallback for this Saudi application flow. The form chooses the display language.
  return 'Saudi Arabia';
}

const PROCESS_TERMINATED = 'WK_PROCESS_TERMINATED';
function terminatedJob(url: string): Extract<ScriptBridgeMessage, { type: 'JOB_FAILED' }> {
  return {
    type: 'JOB_FAILED',
    reason: 'أنهى iOS عملية المتصفح قبل اكتمال الخطوة',
    errorCode: PROCESS_TERMINATED,
    externalUrl: url && !isTrustedLinkedInUrl(url) ? url : undefined,
  };
}

function shouldTakeLongBreak(jobsProcessed: number): boolean {
  return jobsProcessed > 0 && jobsProcessed % (4 + Math.floor(Math.random() * 2)) === 0;
}

function getLongBreakMs(): number {
  return (5 + Math.floor(Math.random() * 6)) * 60 * 1000;
}

export type BatchRunPhase =
  | 'idle'
  | 'searching'
  | 'processing'
  | 'waiting_delay'
  | 'stopped_security'
  | 'completed';

export interface WebViewDriver {
  navigate: (url: string) => void;
  inject: (script: string) => void;
  nativeTap?: (viewportX: number, viewportY: number) => Promise<boolean>;
  returnToLinkedIn?: () => void;
}

interface RunContextValue {
  settings: AppSettings;
  updateSettings: (next: AppSettings) => Promise<void>;
  sessionState: LinkedInSessionState;
  setSessionState: (state: LinkedInSessionState) => void;
  todayStats: DailySummaryStats;
  history: ApplicationRow[];
  refreshData: () => Promise<void>;
  phase: BatchRunPhase;
  statusMessage: string;
  currentJobTitle: string | null;
  processedInBatch: number;
  batchTarget: number;
  countdownSeconds: number;
  isFillingManualForm: boolean;
  registerWebViewDriver: (driver: WebViewDriver | null) => void;
  handleWebViewMessage: (rawData: string, nativeUrl?:string) => void;
  handleWebViewLoadEnd: (url: string, navigationOnly?: boolean) => void;
  handleContentProcessTerminated: () => void;
  startBatch: () => Promise<void>;
  retrySingleJob: (row: ApplicationRow) => Promise<void>;
  openJobManually: (jobUrl: string) => Promise<void>;
  fillCurrentPageWithAi: () => Promise<void>;
  stopBatch: (reason?: string) => void;
}

const EMPTY_STATS: DailySummaryStats = {
  applied: 0,
  dryRun: 0,
  skipped: 0,
  failed: 0,
  manualRequired: 0,
  totalProcessedToday: 0,
};

const RunContext = createContext<RunContextValue | null>(null);

export function RunProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [sessionState, setSessionState] =
    useState<LinkedInSessionState>('loading');
  const [todayStats, setTodayStats] = useState<DailySummaryStats>(EMPTY_STATS);
  const [history, setHistory] = useState<ApplicationRow[]>([]);
  const [phase, setPhase] = useState<BatchRunPhase>('idle');
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [currentJobTitle, setCurrentJobTitle] = useState<string | null>(null);
  const [processedInBatch, setProcessedInBatch] = useState(0);
  const [batchTarget, setBatchTarget] = useState(DEFAULT_SETTINGS.dailyLimit);
  const [countdownSeconds, setCountdownSeconds] = useState(0);
  const [isFillingManualForm, setIsFillingManualForm] = useState(false);

  const manualRequest = useRef(0);
  const fillingRef = useRef(false);
  const endManualFill = useCallback(() => {
    manualRequest.current += 1;
    fillingRef.current = false;
    setIsFillingManualForm(false);
  }, []);
  const processVersionRef = useRef(0);
  const recoveryRef = useRef<Promise<void> | null>(null);
  const driverRef = useRef<WebViewDriver | null>(null);
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);
  const abortFlagRef = useRef<boolean>(false);
  const runningRef = useRef<boolean>(false);
  const pendingLoadResolverRef = useRef<((url: string) => void) | null>(null);
  const pendingMsgResolverRef = useRef<
    ((msg: ScriptBridgeMessage) => void) | null
  >(null);
  const autoLaunchTriggeredRef = useRef<boolean>(false);
  const shortcutsLaunchPendingRef = useRef<boolean>(false);
  const [settingsReady, setSettingsReady] = useState(false);
  const [shortcutEvent, setShortcutEvent] = useState(0);
  const probeResolverRef = useRef<
    ((msg: Extract<ScriptBridgeMessage, { type: 'PAGE_PROBE' }>) => void) | null
  >(null);
  const externalPageRef = useRef<((url: string) => void) | null>(null);
  const agentWaitRef = useRef<{ started: number; ended?: number } | null>(null);
  const progressRef = useRef<((step: string, data: unknown) => void) | null>(null);
  const activeRunIdRef = useRef<string | null>(null);
  const lastHeartbeatRef = useRef<number>(0);
  const checkpoint=useRef({url:'',stage:'',submitted:false});
  const activeVacancy = useRef('');
  const submitClickedRef = useRef<boolean>(false);
  const lastAgentErrorRef = useRef<{
    errorNote?: string;
    httpStatus?: number;
    questionLabel?: string;
  } | null>(null);
  const externalApplyClickedRef = useRef<{ url?: string; resolvedJobId?: string } | null>(null);
  const lastLoadedUrlRef = useRef<string>('');

  const refreshData = useCallback(async () => {
    try {
      const [stats, rows] = await Promise.all([
        getTodaySummaryStats(),
        listApplications(250),
      ]);
      setTodayStats(stats);
      setHistory(rows);
    } catch {
      // Errors already captured at DB init
    }
  }, []);

  useEffect(() => {
    loadSettings().then((loaded) => {
      settingsRef.current = loaded;
      setSettings(loaded);
      setBatchTarget(loaded.dailyLimit);
      setSettingsReady(true);
    });
    refreshData();
    ensureNotificationPermissions();
  }, [refreshData]);

  // Listen for iOS Shortcuts deep link (e.g. sai://start)
  useEffect(() => {
    const checkUrl = (url: string | null) => {
      if (!url) return;
      if (/^sai:\/\/start\/?(?:[?#].*)?$/i.test(url) && !runningRef.current) {
        setShortcutEvent(x => x + 1);
        shortcutsLaunchPendingRef.current = true;
      }
    };
    Linking.getInitialURL().then(checkUrl).catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => checkUrl(url));
    return () => sub.remove();
  }, []);

  const updateSettings = useCallback(async (next: AppSettings) => {
    await saveSettings(next);
    const profileKeys: (keyof AppSettings)[] = ['firstName','lastName','city','yearsOfExperience',
      'expectedSalarySar','currentMonthlySalarySar','ageYears','recruitmentYears','workforcePlanningExperience',
      'noticePeriod','nationality','englishLevel','phone','email','linkedinUrl','githubUrl','extraNotes','willingToRelocate'];
    if (profileKeys.some(key=>next[key]!==settingsRef.current[key])) {
      try { clearLearnedAnswers(); } catch { debugLog('bank','cache invalidation failed'); }
    }
    settingsRef.current = next;
    setSettings(next);
    setBatchTarget(next.dailyLimit);
  }, []);

  const registerWebViewDriver = useCallback((driver: WebViewDriver | null) => {
    driverRef.current = driver;
  }, []);

  const handleWebViewLoadEnd = useCallback((url: string, navigationOnly = false) => {
    if (!url || url === 'about:blank') return;
    if (externalPageRef.current) {
      lastLoadedUrlRef.current = url;
      externalPageRef.current(url);
    }
    if (navigationOnly) {
      // A slow external navigation may already be in progress when LinkedIn's script finishes.
      // Record the destination before the load ends so processJobItem never re-opens the link.
      if (externalApplyClickedRef.current && /^https?:\/\//i.test(url) && !isTrustedLinkedInUrl(url)) {
        lastLoadedUrlRef.current = url;
      }
      return;
    }
    lastLoadedUrlRef.current = url;
    debugLog('webview.loadEnd', url.slice(0, 160));
    const resolver = pendingLoadResolverRef.current;
    if (resolver && isTrustedLinkedInUrl(url)) {
      pendingLoadResolverRef.current = null;
      resolver(url);
    }
    // If we just tapped an external Apply button and WKWebView landed on the company's HTTPS site,
    // immediately hand off to the external career portal auto-fill stage.
    const extClick = externalApplyClickedRef.current;
    if (
      extClick &&
      /^https?:\/\//i.test(url) &&
      !isTrustedLinkedInUrl(url) &&
      pendingMsgResolverRef.current
    ) {
      externalApplyClickedRef.current = null;
      const msgResolver = pendingMsgResolverRef.current;
      pendingMsgResolverRef.current = null;
      msgResolver({
        type: 'JOB_EXTERNAL_APPLY',
        reason: 'تم الانتقال لموقع الشركة الخارجي — جاري فحص وتعبئة النموذج...',
        externalUrl: url,
        autoExternal: true,
        resolvedJobId: extClick.resolvedJobId,
      });
    }
  }, []);

  const stopBatch = useCallback((reason?: string) => {
    abortFlagRef.current = true;
    // Keep the lock until the active task has unwound.
    // Stop the script inside the page too, otherwise it can still press Submit
    driverRef.current?.inject('window.__SAI_ABORT__ = true; true;');
    debugLog('run', 'stop', reason);
    pendingLoadResolverRef.current?.('');
    pendingLoadResolverRef.current = null;
    pendingMsgResolverRef.current?.({ type: 'JOB_SKIPPED', reason: 'تم إيقاف الدفعة' });
    setCountdownSeconds(0);
    setCurrentJobTitle(null);
    deactivateKeepAwake(KEEP_AWAKE_TAG);
    setPhase('idle');
    if (reason) {
      setStatusMessage(reason);
    } else {
      setStatusMessage('تم إيقاف الدفعة يدوياً.');
    }
  }, []);

  const handleContentProcessTerminated = useCallback(() => {
    const currentUrl = lastLoadedUrlRef.current || '';
    debugLog('webview', 'contentProcessDidTerminate', {
      url: currentUrl.slice(0, 140),
      running: runningRef.current,
    });
    processVersionRef.current += 1;
    endManualFill();
    setStatusMessage('أُعيد تشغيل المتصفح بعد أن أنهى iOS عمليته.');
    // The screen mounts a fresh WebView. Never resend an application with an unknown outcome.
    if (runningRef.current && !pendingLoadResolverRef.current) {
      recoveryRef.current = new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          if (pendingLoadResolverRef.current === done) pendingLoadResolverRef.current = null;
          recoveryRef.current = null;
          resolve();
        };
        const timer = setTimeout(done, 6000);
        pendingLoadResolverRef.current = done;
      });
    }
    pendingMsgResolverRef.current?.(terminatedJob(currentUrl));
  }, []);

  const candidates = useRef(new Map<string,BankRow>());
  const accepted = useRef(new Map<string,BankRow>());
  const filterAsked = useRef(false);
  const resumeRequests = useRef(new Map<string,number>());
  const handleWebViewMessage = useCallback((rawData: string, nativeUrl?:string) => {
    try {
      const msg = JSON.parse(rawData) as ScriptBridgeMessage;

      if ('runId' in msg && msg.runId && msg.runId !== activeRunIdRef.current) return;
      if (msg.type==='SCREEN_JOB' || msg.type==='RESUME_REQUEST' || msg.type==='EMAIL_GATE') {
        if (!msg.runId || msg.runId!==activeRunIdRef.current || !nativeUrl || typeof msg.href!=='string' ||
          abortFlagRef.current || !/^[a-z0-9_]{1,70}$/i.test(msg.token)) return;
        // WKWebView reports the original frame URL after history.pushState.
        // Require the same origin here and the exact live page again at delivery.
        if (new URL(nativeUrl).origin!==new URL(msg.href).origin || !/^https?:/.test(nativeUrl)) return;
        const snapshot=settingsRef.current;
        const send=(value:string)=>{
          if (abortFlagRef.current || activeRunIdRef.current!==msg.runId) return;
          driverRef.current?.inject(`if(location.href===${JSON.stringify(msg.href)} && window.__SAI_RUN__===${JSON.stringify(msg.runId)}) window.__saiReply?.(${JSON.stringify(msg.token)},${JSON.stringify(value)});true;`);
        };
        if(msg.type==='SCREEN_JOB'){
          if(!isTrustedLinkedInUrl(nativeUrl)||externalPageRef.current||filterAsked.current) return;
          filterAsked.current=true;
          setStatusMessage('فحص متطلبات الوظيفة قبل فتح الاستمارة…');
          void assessJob(msg.title.slice(0,160),msg.description.slice(0,500),snapshot).then(send).catch(()=>send(''));
        } else {
          if(!externalPageRef.current || !msg.runId.startsWith('ext_') || isTrustedLinkedInUrl(nativeUrl) ||
              !snapshot.includeExternalJobs || snapshot.dryRunMode || submitClickedRef.current) return;
          if (msg.type==='EMAIL_GATE') {
            const key='gate:'+activeVacancy.current;
            if (!activeVacancy.current || retryBlocked(key)) {send('blocked');return;}
            blockRetry(key,30);
            send('ok');
            return;
          }
          const count=resumeRequests.current.get(nativeUrl)||0;
          if(count>=2) {send('');return;}
          resumeRequests.current.set(nativeUrl,count+1);
          void resumeForSite(nativeUrl,snapshot.resumeHosts,snapshot.dryRunMode).then(send).catch(()=>send(''));
        }
        return;
      }
      if (msg && msg.type === 'CAPTCHA_DETECTED') {
        const external = externalPageRef.current !== null;
        const reason = external ? 'طلب موقع الشركة تحقق CAPTCHA' : 'تحقق أمني في لنكد إن';
        debugLog('captcha', reason);
        pendingMsgResolverRef.current?.(external
          ? { type: 'JOB_FAILED', reason, errorCode: 'CAPTCHA' }
          : { type: 'SECURITY_STOP', reason });
        return;
      }

      if (msg.type === 'PAGE_PROBE') {
        probeResolverRef.current?.(msg);
        return;
      }

      if (msg.type === 'ACTIVE_FORM_PROBE') return;
      if (msg.type === 'EXTERNAL_ROUTE') {
        if (externalPageRef.current && msg.runId === activeRunIdRef.current &&
            lastLoadedUrlRef.current === msg.from && /^https?:\/\//i.test(msg.href) && !isTrustedLinkedInUrl(msg.href)) {
          lastLoadedUrlRef.current = msg.href;
          externalPageRef.current(msg.href);
        }
        return;
      }

      lastHeartbeatRef.current = Date.now();
      if (msg.type === 'SCRIPT_HEARTBEAT') return;

      if (msg.type === 'SCRIPT_DEBUG') {
        if (msg.step==='field.rejected' && msg.runId && msg.runId===activeRunIdRef.current) {
          const row=candidates.current.get((msg.data as {id:string})?.id);
          if(row) { accepted.current.delete(row.key); rejectLearned(row.key); }
          metric('rejected');
        }
        if(msg.step==='field.accepted' && msg.runId && msg.runId===activeRunIdRef.current) {
          const row=candidates.current.get((msg.data as {id:string})?.id);
          if(row) accepted.current.set(row.key,row);
        }
        progressRef.current?.(msg.step, msg.data);
        if (msg.step === 'submit.click' && activeRunIdRef.current && msg.runId === activeRunIdRef.current) {
          checkpoint.current.submitted=true;
          submitClickedRef.current = true;
          if (activeVacancy.current && !settingsRef.current.dryRunMode) {
            blockRetry('job:'+activeVacancy.current,30*1440);
            const posting=postingIdentity(lastLoadedUrlRef.current);
            if(posting && posting!==activeVacancy.current) blockRetry('job:'+posting,30*1440);
          }
        }
        if (msg.step === 'external.click' && msg.data && typeof msg.data === 'object') {
          const d = msg.data as { href?: string; resolvedJobId?: string };
          externalApplyClickedRef.current = {
            url: d.href || undefined,
            resolvedJobId: d.resolvedJobId || undefined,
          };
        }
        debugLog('page', msg.step, msg.data);
        return;
      }

      if (msg.type === 'NATIVE_TAP_REQUEST') {
        lastHeartbeatRef.current = Date.now();
        const tapPromise = driverRef.current?.nativeTap
          ? driverRef.current.nativeTap(msg.x, msg.y)
          : Promise.resolve(false);
        tapPromise
          .then((ok) => {
            lastHeartbeatRef.current = Date.now();
            driverRef.current?.inject(
              `window.__SAI_RESOLVE_NATIVE_TAP__ && window.__SAI_RESOLVE_NATIVE_TAP__(${JSON.stringify(
                msg.requestId
              )}, ${ok ? 'true' : 'false'}); true;`
            );
          })
          .catch(() => {
            lastHeartbeatRef.current = Date.now();
            driverRef.current?.inject(
              `window.__SAI_RESOLVE_NATIVE_TAP__ && window.__SAI_RESOLVE_NATIVE_TAP__(${JSON.stringify(
                msg.requestId
              )}, false); true;`
            );
          });
        return;
      }

      if (msg.type !== 'FORM_QUESTIONS_REQUEST') {
        debugLog('bridge', msg.type, 'reason' in msg ? msg.reason : undefined);
      }

      if (msg.type === 'SCRIPT_PROGRESS') {
        setStatusMessage(msg.message);
        return;
      }

      if (msg.type === 'OTP_REQUIRED') {
        pendingMsgResolverRef.current?.({
          type: 'JOB_FAILED', errorCode: 'OTP_REQUIRED',
          reason: 'يتطلب النموذج رمز تحقق غير متاح تلقائياً', questionLabel: msg.label,
        });
        return;
      }
      if (msg.type === 'OTP_FILLED') return;

      // 2-way AI Form Agent bridge: answer questions and resolve directly inside the live WebView!
      if (msg.type === 'FORM_QUESTIONS_REQUEST') {
        debugLog('bridge', 'FORM_QUESTIONS_REQUEST', { id: msg.requestId, fields: msg.fields.length });
        const requestRun = activeRunIdRef.current;
        const requestVersion = processVersionRef.current;
        const manualVersion = manualRequest.current;
        if (!requestRun && !fillingRef.current) return;
        const profile = settingsRef.current;
        const localAnswers = msg.fields.flatMap<{ id: string; value: string; canAnswer: boolean; skipReason?: string }>((field) => {
          if (field.label === 'LinkedIn profile URL') {
            const value = normalizeLinkedInProfileUrl(profile.linkedinUrl);
            return value
              ? [{ id: field.id, value, canAnswer: true }]
              : [{ id: field.id, value: '', canAnswer: false, skipReason: 'أضف رابط LinkedIn صالحًا في الإعدادات بصيغة linkedin.com/in/اسمك' }];
          }
          if (field.label === 'Country of residence') {
            return [{ id: field.id, value: profileCountry(profile), canAnswer: true }];
          }
          return [];
        });
        const localIds = new Set(localAnswers.map((answer) => answer.id));
        const remaining = msg.fields.filter((field) => !localIds.has(field.id));
        lastAgentErrorRef.current = null;
        lastHeartbeatRef.current = Date.now();
        setStatusMessage(
          `الوكيل الذكي يجيب على ${msg.fields.length} أسئلة من سيرتك الذاتية...`
        );
        if (!remaining.length || msg.profileOnly) {
          driverRef.current?.inject(
            `window.__SAI_RESOLVE_FORM_ANSWERS__?.(${JSON.stringify(msg.requestId)}, ${JSON.stringify(localAnswers)}, ''); true;`
          );
          return;
        }
        const wait = { started: Date.now(), ended: undefined as number | undefined };
        if (requestRun) agentWaitRef.current = wait;
        candidates.current.clear();
        answerWithBank({
          jobTitle: msg.jobTitle,
          company: msg.company,
          pageContext: msg.pageContext,
          fields: remaining,
          settings: settingsRef.current,
        }, (row,id)=>{
          if(requestRun && requestRun===activeRunIdRef.current && agentWaitRef.current===wait) candidates.current.set(id,row);
        })
          .then((result) => {
            if (!requestRun && manualRequest.current !== manualVersion) return;
            if (requestRun && agentWaitRef.current !== wait) return;
            wait.ended = Date.now();
            if (requestVersion !== processVersionRef.current || requestRun !== activeRunIdRef.current ||
                (abortFlagRef.current && requestRun)) return;
            lastHeartbeatRef.current = Date.now();
            debugLog('agent', 'reply -> inject', {
              source: result.source,
              canAnswer: result.answers.filter((a) => a.canAnswer).length,
              total: result.answers.length,
              httpStatus: result.httpStatus,
              failedQuestions: result.failedQuestionLabels,
              error: result.errorNote || undefined,
            });
            if (result.remoteFailed || result.errorNote) {
              lastAgentErrorRef.current = {
                errorNote: result.errorNote,
                httpStatus: result.httpStatus,
                questionLabel: result.failedQuestionLabels?.[0],
              };
              if (result.errorNote) {
                setStatusMessage(result.errorNote);
              }
            }
            const payloadJs = `window.__SAI_RESOLVE_FORM_ANSWERS__ && window.__SAI_RESOLVE_FORM_ANSWERS__(${JSON.stringify(
              msg.requestId
            )}, ${JSON.stringify([...result.answers, ...localAnswers])}, ${JSON.stringify(
              result.errorNote || ''
            )}); true;`;
            driverRef.current?.inject(payloadJs);
          })
          .catch((err) => {
            if (!requestRun && manualRequest.current !== manualVersion) return;
            if (requestRun && agentWaitRef.current !== wait) return;
            wait.ended = Date.now();
            if (requestVersion !== processVersionRef.current || requestRun !== activeRunIdRef.current ||
                (abortFlagRef.current && requestRun)) return;
            lastHeartbeatRef.current = Date.now();
            const errMsg = `فشل الاتصال بالوكيل الذكي: ${err instanceof Error ? err.message : String(err)}`;
            lastAgentErrorRef.current = {
              errorNote: errMsg,
              questionLabel: remaining[0]?.label?.slice(0, 80),
            };
            debugLog('agent', 'unexpected error', { error: errMsg });
            setStatusMessage(errMsg);
            const payloadJs = `window.__SAI_RESOLVE_FORM_ANSWERS__ && window.__SAI_RESOLVE_FORM_ANSWERS__(${JSON.stringify(
              msg.requestId
            )}, ${JSON.stringify(localAnswers)}, ${JSON.stringify(errMsg)}); true;`;
            driverRef.current?.inject(payloadJs);
          });
        return;
      }

      if (msg.type === 'PAGE_FORM_FILLED') {
        if (!fillingRef.current) return;
        endManualFill();
        setStatusMessage(msg.summary);
        return;
      }

      const resolver = pendingMsgResolverRef.current;
      if (resolver) {
        pendingMsgResolverRef.current = null;
        resolver(msg);
      }
    } catch (error) {
      debugLog('bridge', 'bad message', String(error));
    }
  }, []);

  const waitForNavigation = useCallback(async (targetUrl: string, expect = '', timeoutMs = 30000) => {
    const driver = driverRef.current;
    if (!driver) throw new Error('شاشة لنكد إن غير جاهزة بعد');

    const version = processVersionRef.current;
    const token = `nav_${Date.now()}`;
    debugLog('nav', 'go', targetUrl.slice(0, 160));
    // Mark the current document so it cannot be mistaken for the destination,
    // then delegate navigation to driver.navigate() so cross-origin External -> LinkedIn
    // uses native WKWebView loadRequest (never triggering iOS Universal Links!)
    driver.inject(
      `window.__SAI_NAV__=${JSON.stringify(token)};window.__SAI_NAV_FROM__=location.href;true;`
    );
    driver.navigate(targetUrl);

    const deadline = Date.now() + timeoutMs;
    let lastSize = -1;
    let stable = 0;
    while (Date.now() < deadline && !abortFlagRef.current) {
      await new Promise((r) => setTimeout(r, 900));
      if (version !== processVersionRef.current) return '';
      const probe = await new Promise<Extract<ScriptBridgeMessage, { type: 'PAGE_PROBE' }> | null>((resolve) => {
        const timer = setTimeout(() => resolve(null), 1500);
        probeResolverRef.current = (msg) => {
          if (msg.token !== token) return;
          clearTimeout(timer);
          resolve(msg);
        };
        driverRef.current?.inject(buildPageProbeScript(token, expect));
      });
      probeResolverRef.current = null;
      if (version !== processVersionRef.current) return '';
      if (!probe || probe.stale || !probe.ready) {
        stable = 0;
        continue;
      }
      stable = Math.abs(probe.size - lastSize) < 200 ? stable + 1 : 0;
      lastSize = probe.size;
      if (stable >= 2) {
        debugLog('nav', 'ready', probe.href.slice(0, 160));
        return probe.href;
      }
    }
    debugLog('nav', 'TIMEOUT: page never became ready', { expect });
    return '';
  }, []);

  const leaveFailedJob = useCallback(async (alreadyRecovering = false) => {
    if (alreadyRecovering || recoveryRef.current) {
      await recoveryRef.current;
      return;
    }
    const driver = driverRef.current;
    if (!driver || abortFlagRef.current) return;
    // A native navigation also closes an open Easy Apply sheet, including a blank one.
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        pendingLoadResolverRef.current = null;
        resolve();
      };
      const timer = setTimeout(done, 6000);
      pendingLoadResolverRef.current = done;
      try {
        driver.inject('window.__SAI_ABORT__ = true; true;');
        if (driver.returnToLinkedIn) driver.returnToLinkedIn();
        else driver.navigate('https://www.linkedin.com/jobs/');
      } catch { done(); }
    });
  }, []);

  const runInjectedScript = useCallback(
    (script: string, idleMs = 150000, runId: string | null = null, externalUrl = '') => {
      return new Promise<ScriptBridgeMessage>((resolve) => {
        const driver = driverRef.current;
        if (!driver) {
          resolve({ type: 'JOB_FAILED', reason: 'شاشة لنكد إن غير جاهزة' });
          return;
        }
        candidates.current.clear();
        accepted.current.clear();
        filterAsked.current=false;
        resumeRequests.current.clear();
        activeRunIdRef.current = runId;
        submitClickedRef.current = false;
        externalApplyClickedRef.current = null;
        lastHeartbeatRef.current = Date.now();
        let submitCheckInjected = false;
        let finished = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let lastProgress = Date.now();
        const seen = new Set<string>();
        const attempts = new Map<string, number>();

        const finish = (msg: ScriptBridgeMessage) => {
          if (finished) return;
          finished = true;
          if (runId && (msg.type==='JOB_FAILED'||msg.type==='JOB_MANUAL_REQUIRED') && !settingsRef.current.dryRunMode) {
            const period = Number((msg as {minutes?:number}).minutes);
            if (externalUrl && ['RATE_LIMIT','SITE_BUSY'].includes(msg.errorCode || '')) {
              const current=lastLoadedUrlRef.current || externalUrl;
              if (/^https?:\/\//i.test(current) && !isTrustedLinkedInUrl(current)) {
                try { blockRetry('host:'+new URL(current).hostname,Number.isFinite(period)?Math.min(43200,Math.max(1,period)):30); }
                catch { debugLog('job','host guard write failed'); }
              }
            }
            if (submitClickedRef.current && !msg.reason.includes('تأكيد')) {
              msg = {...msg,reason:msg.reason+' — لم يتم تأكيد الإرسال، لن نكرر الضغط'};
            }
          }
          if (runId && (msg.type==='JOB_APPLIED'||msg.type==='JOB_DRY_RUN_OK')) {
            for(const row of accepted.current.values()) {
              try { writeBank(row); } catch { debugLog('bank','write failed'); }
            }
          }
          if (runId && (msg.type === 'JOB_FAILED' || msg.type === 'JOB_MANUAL_REQUIRED') &&
              msg.errorCode !== PROCESS_TERMINATED) {
            try { driver.inject('window.__SAI_ABORT__ = true; true;'); } catch {}
          }
          if (timer !== undefined) clearTimeout(timer);
          externalPageRef.current = null;
          progressRef.current = null;
          agentWaitRef.current = null;
          clearInterval(watchdog);
          pendingMsgResolverRef.current = null;
          activeRunIdRef.current = null;
          externalApplyClickedRef.current = null;
          resolve(msg);
        };

        const watchdog = setInterval(() => {
          const now = Date.now();
          const silent = now - lastHeartbeatRef.current;
          // Only an outstanding native request can suspend the page watchdog.
          const wait = agentWaitRef.current;
          if (wait && !abortFlagRef.current) {
            if (wait.ended === undefined) {
              if (now - wait.started >= 105000) {
                finish({ type: 'JOB_FAILED', errorCode: 'AGENT_TIMEOUT',
                  reason: 'انتهت مهلة الرد من الوكيل بعد 105 ثوانٍ' });
              }
              return;
            }
            lastProgress = Math.max(lastProgress, wait.ended);
            agentWaitRef.current = null;
          }
          if (abortFlagRef.current) {
            finish({ type: 'JOB_SKIPPED', reason: 'تم إيقاف الدفعة' });
          } else if (Date.now() - lastProgress >= idleMs) {
            finish({ type: 'JOB_FAILED', errorCode: 'STEP_TIMEOUT',
              reason: (externalUrl ? 'موقع الشركة' : 'صفحة لنكد إن') +
                ' بلا تقدم لمدة ' + idleMs / 1000 + ' ثانية',
              externalUrl: externalUrl ? lastLoadedUrlRef.current : undefined });
          } else if (externalApplyClickedRef.current && silent > 6000) {
            // Clicking external Apply triggered a redirect away from LinkedIn — hand off cleanly
            const extInfo = externalApplyClickedRef.current;
            const currentUrl = lastLoadedUrlRef.current;
            const targetUrl =
              currentUrl && /^https?:\/\//i.test(currentUrl) && !isTrustedLinkedInUrl(currentUrl)
                ? currentUrl
                : extInfo.url;
            finish({
              type: 'JOB_EXTERNAL_APPLY',
              reason: 'تم الانتقال لموقع الشركة الخارجي — جاري فحص وتعبئة النموذج...',
              externalUrl: targetUrl,
              autoExternal: true,
              resolvedJobId: extInfo.resolvedJobId,
            });
          } else if (!externalUrl && submitClickedRef.current && silent > 6000 && !submitCheckInjected) {
            // Submitting caused a full-page reload (e.g. "Thanks for applying") — probe new page for confirmation!
            submitCheckInjected = true;
            lastHeartbeatRef.current = Date.now();
            debugLog('run', 'post-submit navigation -> checking confirmation page');
            driverRef.current?.inject(buildConfirmSubmittedScript(runId || undefined));
          }
        }, 1000);

        pendingMsgResolverRef.current = finish;
        let validation = '';
        progressRef.current = (step, data) => {
          const info = data as { fields?: string; path?: string; validation?: string; message?: string; text?: string } | undefined;
          if (step==='external.step') {
            const stage=JSON.stringify(info?.fields||'');
            if(stage!==checkpoint.current.stage) {
              checkpoint.current.stage=stage;
              checkpoint.current.url=safeCheckpoint(lastLoadedUrlRef.current);
            }
          }
          if(step==='external.engine'){
            const name=(data as {name?:string})?.name;
            if(name && /^(Greenhouse|Lever|Workday|Oracle|Workable|Zoho|Ashby|Generic)$/.test(name)) setStatusMessage('فحص نموذج الشركة · '+name);
          }
          if (step === 'external.start') {
            // The previous document no longer owns any pending AI request.
            agentWaitRef.current = null;
            return;
          }
          if (step === 'external.validation') {
            validation = info?.message?.slice(0, 160) || '';
            return;
          }
          if (step === 'external.next' || step === 'external.cta_click') {
            // Re-rendering or waiting for a button is not a second attempt.
            const action = JSON.stringify([step, info?.path, info?.fields || info?.text]);
            const count = (attempts.get(action) || 0) + 1;
            attempts.set(action, count);
            if (count > 2) {
              finish({ type: 'JOB_FAILED', errorCode: 'STEP_REPEAT',
                reason: validation || 'لم تتغير خطوة موقع الشركة بعد محاولتين', externalUrl: lastLoadedUrlRef.current });
            }
            return;
          }
          if (!['external.step', 'form.step', 'field.accepted'].includes(step)) return;
          const key = step + JSON.stringify(step === 'external.step'
            ? [info?.path, info?.fields] : data);
          if (step === 'external.step') validation = info?.validation || '';
          if (!seen.has(key)) {
            seen.add(key);
            lastProgress = Date.now();
          }
        };
        const inject = (source: string) => {
          try { driver.inject(source); }
          catch (e) { finish({ type: 'JOB_FAILED', reason: String(e), errorCode: 'INJECT' }); }
        };
        if (!externalUrl) { inject(script); return; }
        let scheduledUrl = '';
        const schedule = (url: string) => {
          if (finished || (timer !== undefined && scheduledUrl === url)) return;
          if (timer !== undefined) clearTimeout(timer);
          timer = undefined;
          if (isTrustedLinkedInUrl(url) || !/^https?:\/\//i.test(url)) return;
          scheduledUrl = url;
          timer = setTimeout(() => {
            timer = undefined;
            if (finished || abortFlagRef.current || activeRunIdRef.current !== runId) return;
            if (!submitClickedRef.current && !settingsRef.current.dryRunMode && retryBlocked('host:'+new URL(url).hostname)) {
              finish({type:'JOB_FAILED',errorCode:'HOST_COOLDOWN',reason:'الموقع في فترة انتظار بعد تعذر التحقق أو بلوغ حد المحاولات'});
              return;
            }
            const posting=postingIdentity(url);
            if (posting && !submitClickedRef.current && !settingsRef.current.dryRunMode && retryBlocked('job:'+posting)) {
              finish({type:'JOB_SKIPPED',reason:'سبق الضغط على الإرسال لنفس الإعلان عبر مصدر آخر'});
              return;
            }
            // Never repeat Submit after a redirect with an unknown outcome.
            const source = submitClickedRef.current ? buildConfirmSubmittedScript(runId || undefined) : script;
            inject(`if (location.href === new URL(${JSON.stringify(url)}).href &&
              document.readyState !== 'loading') { ${source} } true;`);
          }, 1200);
        };
        externalPageRef.current = schedule;
        schedule(externalUrl);
      });
    },
    []
  );

  const waitRandomDelay = useCallback(async (seconds: number) => {
    setPhase('waiting_delay');
    setCountdownSeconds(seconds);
    for (let remaining = seconds; remaining > 0; remaining--) {
      if (abortFlagRef.current) break;
      setCountdownSeconds(remaining);
      await new Promise((r) => setTimeout(r, 1000));
    }
    setCountdownSeconds(0);
  }, []);

  /**
   * Opens any HTTPS LinkedIn or external company job link right inside the WebView
   * so the user can also use the 1-tap AI Form Agent on manual/external career portals.
   */
  const openJobManually = useCallback(
    async (jobUrl: string) => {
      if (!jobUrl) return;
      if (/^https:\/\//i.test(jobUrl)) {
        router.push('/(tabs)/linkedin');
        setStatusMessage(
          'تم فتح الوظيفة — يمكنك الضغط على «عبّئ النموذج (AI)» عند ظهور الأسئلة.'
        );
        setTimeout(() => {
          driverRef.current?.navigate(jobUrl);
        }, 250);
      }
    },
    [router]
  );

  /**
   * 1-tap AI Form Filler for ANY currently open manual LinkedIn step or external company form.
   */
  const fillCurrentPageWithAi = useCallback(async () => {
    if (runningRef.current || fillingRef.current) return;
    const driver = driverRef.current;
    if (!driver) {
      setStatusMessage('افتح صفحة النموذج أولاً داخل تبويب لنكد إن.');
      return;
    }
    const version = ++manualRequest.current;
    fillingRef.current = true;
    setIsFillingManualForm(true);
    try {
      const latest = await loadSettings();
      if (version !== manualRequest.current) return;
      settingsRef.current = latest;
      setStatusMessage('الوكيل الذكي يفحص حقول الصفحة الحالية...');
      driver.inject(buildFillCurrentPageFormScript(latest.city));
      setTimeout(() => {
        if (version !== manualRequest.current) return;
        endManualFill();
        setStatusMessage('انتهت مهلة تعبئة الصفحة الحالية.');
      }, 110000);
    } catch {
      if (version !== manualRequest.current) return;
      endManualFill();
      setStatusMessage('تعذر تشغيل التعبئة على هذه الصفحة.');
    }
  }, [endManualFill]);

  const processJobItem = useCallback(
    async (
      job: DiscoveredJob,
      currentSettings: AppSettings,
    ): Promise<ScriptBridgeMessage> => {
      if (recoveryRef.current) await recoveryRef.current;
      if (abortFlagRef.current) return { type: 'JOB_SKIPPED', reason: 'تم إيقاف الدفعة' };
      const version = processVersionRef.current;
      activeVacancy.current = job.jobExternalId;
      checkpoint.current={url:'',stage:'',submitted:false};
      const runExternal = async (url:string,resolvedJobId:string):Promise<ScriptBridgeMessage> => {
        for(let pass=0;pass<2;pass++) {
          if (abortFlagRef.current) return {type:'JOB_SKIPPED',reason:'تم إيقاف الدفعة'};
          const runId='ext_'+Date.now()+'_'+pass;
          const script=buildAutoFillExternalCareerScript({runId,dryRun:currentSettings.dryRunMode,
            aiFormAgentEnabled:currentSettings.aiFormAgentEnabled,city:currentSettings.city,knownTitle:job.title,knownCompany:job.company,resolvedJobId});
          const result=await runInjectedScript(script,45000,runId,url);
          if(pass || result.type!=='JOB_FAILED' || result.errorCode!==PROCESS_TERMINATED ||
            checkpoint.current.submitted || !checkpoint.current.url || retryBlocked('gate:'+job.jobExternalId)) return result;
          if(recoveryRef.current) await recoveryRef.current;
          if(abortFlagRef.current) return result;
          setStatusMessage('استعادة نموذج الشركة بعد إعادة تشغيل المتصفح');
          metric('recovery');
          url=await waitForNavigation(checkpoint.current.url);
          if(!url || safeCheckpoint(url)!==checkpoint.current.url) return result;
        }
        return terminatedJob('');
      };
      setCurrentJobTitle(`${job.title} — ${job.company}`);
      setPhase('processing');
      lastAgentErrorRef.current = null;

      {
        debugLog('job', 'open', { id: job.jobExternalId, title: job.title.slice(0, 60) });
        if (!job.jobUrl) {
          return { type: 'JOB_FAILED', reason: 'لم يتم العثور على رابط مباشر للوظيفة' };
        }
        setStatusMessage('جاري الانتقال لصفحة الوظيفة...');
        const id = job.jobExternalId;
        if (/^(greenhouse|lever|ashby):/.test(id) && (!currentSettings.includeExternalJobs || !safeCheckpoint(job.jobUrl))) {
          return {type:'JOB_SKIPPED',reason:'التقديم الخارجي معطّل أو الرابط غير معتمد'};
        }
        const arrived = await waitForNavigation(job.jobUrl, /^\d+$/.test(id) ? id : '');
        if (version !== processVersionRef.current) return terminatedJob(lastLoadedUrlRef.current);
        if (arrived && /^(greenhouse|lever|ashby):/.test(id)) lastLoadedUrlRef.current=arrived;
        if (!arrived) {
          return {
            type: 'JOB_MANUAL_REQUIRED',
            reason: 'انتهت مهلة تحميل صفحة الوظيفة',
            errorCode: 'NAV_TIMEOUT',
          };
        }
      }

      if (abortFlagRef.current) {
        return { type: 'JOB_SKIPPED', reason: 'تم إيقاف الدفعة' };
      }

      if (/^(greenhouse|lever|ashby):/.test(job.jobExternalId)) {
        if (!currentSettings.includeExternalJobs || !safeCheckpoint(job.jobUrl)) return {type:'JOB_SKIPPED',reason:'رابط خارجي غير مدعوم أو التقديم الخارجي معطّل'};
        const current=lastLoadedUrlRef.current;
        if(!current || new URL(current).origin!==new URL(job.jobUrl).origin) return {type:'JOB_FAILED',reason:'تغيّر نطاق نموذج الشركة'};
        return runExternal(current,job.jobExternalId);
      }
      const excludedKeywords = parseExcludedKeywords(
        currentSettings.excludedKeywordsText
      );
      const runId = `run_${Date.now()}`;
      const script = buildProcessCurrentJobScript({
        runId,
        dryRun: currentSettings.dryRunMode,
        aiFormAgentEnabled: currentSettings.aiFormAgentEnabled,
        includeExternalJobs: currentSettings.includeExternalJobs,
        excludedKeywords,
        smartFilter: currentSettings.smartFilter,
        city:currentSettings.city,
        knownTitle: job.title,
        knownCompany: job.company,
      });

      const outcome = await runInjectedScript(script, 150000, runId);
      if (abortFlagRef.current && outcome.type !== 'JOB_APPLIED') {
        return { type: 'JOB_SKIPPED', reason: 'تم إيقاف الدفعة' };
      }

      // Automatic external company portal flow when user enabled includeExternalJobs
      if (
        outcome.type === 'JOB_EXTERNAL_APPLY' &&
        outcome.autoExternal &&
        currentSettings.includeExternalJobs
      ) {
        const currentUrl = lastLoadedUrlRef.current;
        const alreadyOnExternal =
          Boolean(currentUrl) &&
          /^https?:\/\//i.test(currentUrl) &&
          !isTrustedLinkedInUrl(currentUrl);

        let navUrl = '';
        if (!alreadyOnExternal && outcome.externalUrl && /^https?:\/\//i.test(outcome.externalUrl)) {
          setStatusMessage('جاري فتح موقع التقديم الخارجي للشركة...');
          // Arm the external watchdog immediately, including slow redirects through LinkedIn.
          navUrl = outcome.externalUrl;
          driverRef.current?.navigate(navUrl);
        } else if (!alreadyOnExternal) {
          // Button-driven JS redirect may take a few seconds to finish hopping off LinkedIn
          setStatusMessage('جاري انتظار التحويل إلى موقع التقديم الخارجي...');
          for (let waitIdx = 0; waitIdx < 16; waitIdx++) {
            if (abortFlagRef.current) break;
            await new Promise((r) => setTimeout(r, 500));
            if (version !== processVersionRef.current) return terminatedJob(lastLoadedUrlRef.current);
            const cur = lastLoadedUrlRef.current;
            if (cur && /^https?:\/\//i.test(cur) && !isTrustedLinkedInUrl(cur)) {
              navUrl = cur;
              break;
            }
          }
        } else {
          setStatusMessage('جاري انتظار تحميل نموذج التقديم على موقع الشركة...');
        }

        if (abortFlagRef.current) {
          return { type: 'JOB_SKIPPED', reason: 'تم إيقاف الدفعة' };
        }

        if (version !== processVersionRef.current) return terminatedJob(lastLoadedUrlRef.current);
        const landedUrl = navUrl || lastLoadedUrlRef.current;
        if (!landedUrl || (!navUrl && isTrustedLinkedInUrl(landedUrl))) {
          return {
            type: 'JOB_MANUAL_REQUIRED',
            reason: 'لم يفتح موقع الشركة الخارجي تلقائياً',
            externalUrl: outcome.externalUrl,
            resolvedJobId: outcome.resolvedJobId,
          };
        }

        return runExternal(landedUrl,outcome.resolvedJobId || job.jobExternalId);
      }

      return outcome;
    },
    [runInjectedScript, waitForNavigation]
  );

  const startBatch = useCallback(async () => {
    if (runningRef.current || fillingRef.current) return;

    if (sessionState !== 'authenticated') {
      setStatusMessage('يرجى تسجيل الدخول إلى حسابك في لنكد إن أولاً.');
      router.push('/(tabs)/linkedin');
      return;
    }

    runningRef.current = true;
    abortFlagRef.current = false;
    setPhase('searching');
    setCurrentJobTitle(null);
    setCountdownSeconds(0);
    setProcessedInBatch(0);
    try {
      const activeSettings = await loadSettings();
      const stats = await getTodaySummaryStats();
      if (abortFlagRef.current) return;
      settingsRef.current = activeSettings;
      setSettings(activeSettings);
      setTodayStats(stats);
      const remaining = activeSettings.dryRunMode ? activeSettings.dailyLimit :
        Math.max(0, activeSettings.dailyLimit - stats.applied);
      setBatchTarget(remaining);
      if (!remaining) {
        setStatusMessage('اكتمل حد التقديم الفعلي لهذا اليوم.');
        setPhase('completed');
        return;
      }
      let batchAppliedOrDry = 0;
      let batchSkipped = 0;
      let batchFailed = 0;
      let needsHumanDelayBeforeNext = false;
      await activateKeepAwakeAsync(KEEP_AWAKE_TAG);
      router.push('/(tabs)/linkedin');

      setPhase('searching');
      setStatusMessage(
        activeSettings.dryRunMode
          ? 'وضع التجربة (AI Agent): جاري فتح نتائج لنكد إن وقراءة الوظائف...'
          : 'الوكيل الذكي: جاري فتح نتائج لنكد إن والبدء في التقديم الآلي...'
      );

      const seenJobs=new Set<string>();
      const titles=searchTitles(activeSettings.jobTitle);
      const roles=new Set(recentRoles(activeSettings.dryRunMode).map(fingerprint).filter(Boolean));
      const companies=new Set<string>();
      const recent=recentAttempts(activeSettings.dryRunMode);
      const exhausted=new Set<string>();
      let duplicates=0, returnNeeded=false;
      const batchDay=new Date().toDateString();
      const pages=[0,25,50].flatMap(offset=>titles.map(title=>({title,offset})));
      const direct=activeSettings.includeExternalJobs && activeSettings.boardUrls?.trim()
        ? await discover(activeSettings,()=>abortFlagRef.current) : {jobs:[],errors:0};
      if(direct.errors) metric('feedErrors',direct.errors);
      if (activeSettings.watchBoards && activeSettings.includeExternalJobs && activeSettings.boardUrls?.trim()) {
        pages.push({title:'تحديث مصادر الشركات',offset:-2});
      }
      if(direct.jobs.length) pages.unshift({title:'مواقع الشركات',offset:-1});
      for(const {title,offset} of pages) {
        if (offset>=0 && exhausted.has(title)) continue;
        if(abortFlagRef.current || batchAppliedOrDry>=remaining) break;
        if(offset===-2) {
          if(returnNeeded) { await leaveFailedJob(); returnNeeded=false; }
          setCurrentJobTitle(null);
          setStatusMessage('تحديث لوحات الشركات بعد ١٥ دقيقة. الإيقاف ينهي المتابعة.');
          await waitRandomDelay(900);
          if(abortFlagRef.current || new Date().toDateString()!==batchDay) break;
          const update=await discover(activeSettings,()=>abortFlagRef.current);
          if(update.errors) metric('feedErrors',update.errors);
          if (abortFlagRef.current || new Date().toDateString()!==batchDay) break;
          // Array iteration includes the appended poll; each poll waits before fetching.
          if (!update.errors || update.jobs.length) pages.push({title,offset});
          direct.jobs=update.jobs.filter(j=>!seenJobs.has(j.jobExternalId));
          if(!direct.jobs.length) continue;
        }
        setPhase('searching');
        setCurrentJobTitle(null);
        setStatusMessage(offset<0?'ترتيب وظائف مواقع الشركات':'البحث عن '+title+' • صفحة '+(1+offset/25)+' • مكرر '+duplicates);
        returnNeeded=false;
        const searchUrl = buildLinkedInEasyApplySearchUrl(
          title,
          activeSettings.city,
          !activeSettings.includeExternalJobs, offset
        );
        // Search is read-only. Retry it once if iOS kills the process during navigation or extraction.
        let extractResult: ScriptBridgeMessage = terminatedJob('');
        if (offset<0) extractResult={type:'JOBS_EXTRACTED',jobs:direct.jobs};
        else for (let attempt = 0; attempt < 2; attempt++) {
          if (recoveryRef.current) await recoveryRef.current;
          if (abortFlagRef.current) return;
          const version = processVersionRef.current;
          const searchReady = await waitForNavigation(searchUrl);
          if (!searchReady && !abortFlagRef.current && version === processVersionRef.current) {
            extractResult = { type: 'JOB_FAILED', reason: 'انتهت مهلة تحميل نتائج البحث' };
            continue;
          }
          if (abortFlagRef.current) return;
          if (version !== processVersionRef.current) continue;
          extractResult = await runInjectedScript(
            buildExtractJobsScript(activeSettings.city, !activeSettings.includeExternalJobs),
            35000
          );
          if (abortFlagRef.current) return;
          if (extractResult.type !== 'JOB_FAILED' || extractResult.errorCode !== PROCESS_TERMINATED) break;
        }

        if (extractResult.type === 'SECURITY_STOP') {
          setPhase('stopped_security');
          setStatusMessage(extractResult.reason);
          await sendLocalNotification(
            'توقف فوري — تحقق أمني في لنكد إن',
            extractResult.reason
          );
          return;
        }

        if (
          extractResult.type !== 'JOBS_EXTRACTED' ||
          extractResult.jobs.length === 0
        ) {
          exhausted.add(title);
          debugLog('search','empty or failed',{title,reason:'reason' in extractResult?extractResult.reason:'empty'});
          continue;
        }

        if (extractResult.ownProfile && !activeSettings.linkedinUrl && isTrustedLinkedInUrl(lastLoadedUrlRef.current)) {
          const own=normalizeLinkedInProfileUrl(extractResult.ownProfile);
          if (own && !own.endsWith('/me')) {
            settingsRef.current={...activeSettings,linkedinUrl:own};
            debugLog('profile','using own profile link for this batch');
          }
        }
        setStatusMessage(
          `تم رصد ${extractResult.jobs.length} وظيفة — جاري الفحص والتقديم...`
        );

        const excludedList = parseExcludedKeywords(
          activeSettings.excludedKeywordsText
        );

        metric('found',extractResult.jobs.length);
        extractResult.jobs.sort((a,b)=>rankJob(b,activeSettings)-rankJob(a,activeSettings));
        const beforePage=seenJobs.size;
        for (let idx = 0; idx < extractResult.jobs.length; idx++) {
          const job = extractResult.jobs[idx];
          if (abortFlagRef.current) break;
          if (batchAppliedOrDry >= remaining) break;

          const identity=offset<0?job.jobExternalId:job.jobUrl?.match(/(?:jobs\/view\/(?:[^/?#]*-)?|currentJobId=)(\d+)/)?.[1] || job.jobExternalId || job.jobUrl;
          if(!identity || seenJobs.has(identity)) { duplicates++; continue; }
          seenJobs.add(identity);
          if(rankJob(job,activeSettings)<0) {metric('excluded');continue;}
          const role=fingerprint(job), org=companyKey(job.company);
          if ((role && roles.has(role)) || (org && companies.has(org))) {duplicates++;continue;}
          const company = job.company && job.company !== 'شركة على لنكد إن' ? normalizeCompanyName(job.company) : '';
          if (recent.jobs.has(identity) || recent.jobs.has(job.jobExternalId) ||
              (company && recent.companies.has(company)) ||
              (!activeSettings.dryRunMode && (retryBlocked('job:'+identity) || retryBlocked('job:'+job.jobExternalId) || retryBlocked('gate:'+job.jobExternalId)))) {
            duplicates++;
            continue;
          }
          if (job.alreadyApplied) {
            duplicates++;
            if (company) recent.companies.add(company);
            continue;
          }

          const alreadyRecorded = await hasRecordedJobForMode(
            job.jobExternalId,
            activeSettings.dryRunMode
          );
          if (alreadyRecorded) {
            duplicates++;
            continue;
          }

          if (!activeSettings.dryRunMode && job.company !== 'شركة على لنكد إن') {
            const companyInCooldown = await hasAppliedToCompanyWithinDays(
              normalizeCompanyName(job.company),
              30
            );
            if (companyInCooldown) {
              duplicates++;
              if (company) recent.companies.add(company);
              continue;
            }
          }

          const titleLower = job.title.toLowerCase();
          const hitKw = excludedList.find((kw) =>
            titleLower.includes(kw.toLowerCase())
          );
          if (hitKw) {
            batchSkipped += 1;
            await upsertApplicationRecord({
              ...job,
              status: 'skipped',
              reason: `تم التخطي لوجود كلمة مستبعدة في المسمى: «${hitKw}»`,
              isDryRun: activeSettings.dryRunMode,
            });
            await refreshData();
            continue;
          }

          if (needsHumanDelayBeforeNext) {
            const delaySec = pickRandomDelaySeconds(45, 120);
            setStatusMessage(
              `انتظار عشوائي قبل الوظيفة التالية (${batchAppliedOrDry}/${remaining})`
            );
            await waitRandomDelay(delaySec);
            if (abortFlagRef.current) break;
          }

          returnNeeded=false;
          if (company) recent.companies.add(company);
          if(org) companies.add(org);
          if(role) roles.add(role);
          metric(activeSettings.dryRunMode?'trials':'opened');
          recordJob: {
            const outcome = await processJobItem(job, activeSettings).catch(
              (err): ScriptBridgeMessage => ({ type: 'JOB_FAILED', reason: String(err) })
            );
            if (abortFlagRef.current && outcome.type !== 'JOB_APPLIED') break;

            if (outcome.type==='JOB_APPLIED') metric('confirmed');
            else if (checkpoint.current.submitted) metric('unknown');
            if ('errorCode' in outcome && outcome.errorCode) {
              const code=outcome.errorCode;
              metric(/OTP|GATE/.test(code)?'otp':/RATE_LIMIT|SITE_BUSY|COOLDOWN/.test(code)?'busy':/TIMEOUT/.test(code)?'timeout':'other');
            }
            const finalJobId =
              ('resolvedJobId' in outcome && outcome.resolvedJobId) ||
              job.jobExternalId;
            const finalJobUrl = offset<0 ? job.jobUrl :
              ('externalUrl' in outcome && outcome.externalUrl) ||
              job.jobUrl ||
              (/^\d+$/.test(finalJobId)
                ? `https://www.linkedin.com/jobs/view/${finalJobId}/`
                : searchUrl);

            if (outcome.type === 'SECURITY_STOP') {
              setPhase('stopped_security');
              setStatusMessage(outcome.reason);
              await sendLocalNotification(
                'توقف فوري — تحقق أمني في لنكد إن',
                outcome.reason
              );
              return;
            }

            if (outcome.type === 'JOB_APPLIED') {
              batchAppliedOrDry += 1;
              needsHumanDelayBeforeNext = true;
              setProcessedInBatch(batchAppliedOrDry);
              await upsertApplicationRecord({
                jobExternalId: finalJobId,
                title: job.title,
                company: job.company,
                city: job.city,
                jobUrl: finalJobUrl,
                status: 'applied',
                reason: outcome.reason,
                isDryRun: false,
              });
              if (
                batchAppliedOrDry < remaining &&
                shouldTakeLongBreak(batchAppliedOrDry)
              ) {
                const breakMs = getLongBreakMs();
                setStatusMessage(`استراحة طويلة ${Math.floor(breakMs / 60000)} دقائق`);
                await waitRandomDelay(Math.floor(breakMs / 1000));
                if (abortFlagRef.current) break;
                setStatusMessage('استئناف الدفعة...');
              }
              break recordJob;
            }

            if (outcome.type === 'JOB_DRY_RUN_OK') {
              batchAppliedOrDry += 1;
              needsHumanDelayBeforeNext = true;
              setProcessedInBatch(batchAppliedOrDry);
              await upsertApplicationRecord({
                jobExternalId: finalJobId,
                title: job.title,
                company: job.company,
                city: job.city,
                jobUrl: finalJobUrl,
                status: 'dry_run',
                reason: outcome.reason,
                isDryRun: true,
              });
              if (
                batchAppliedOrDry < remaining &&
                shouldTakeLongBreak(batchAppliedOrDry)
              ) {
                const breakMs = getLongBreakMs();
                setStatusMessage(`استراحة طويلة ${Math.floor(breakMs / 60000)} دقائق`);
                await waitRandomDelay(Math.floor(breakMs / 1000));
                if (abortFlagRef.current) break;
                setStatusMessage('استئناف الدفعة...');
              }
              break recordJob;
            }

            if (outcome.type === 'JOB_SKIPPED') {
              // Only reached for pre-form skips (already applied / excluded keyword / aborted)
              batchSkipped += 1;
              needsHumanDelayBeforeNext = false;
              await upsertApplicationRecord({
                jobExternalId: finalJobId,
                title: job.title,
                company: job.company,
                city: job.city,
                jobUrl: finalJobUrl,
                status: 'skipped',
                reason: outcome.reason,
                isDryRun: activeSettings.dryRunMode,
              });
              break recordJob;
            }

            const agentErr = lastAgentErrorRef.current;
            const rawReason = 'reason' in outcome ? outcome.reason : 'لم تصل نتيجة للتقديم';
            const outcomeQuestion =
              ('questionLabel' in outcome && outcome.questionLabel) ||
              agentErr?.questionLabel;
            const outcomeErrCode =
              ('errorCode' in outcome && outcome.errorCode) ||
              (agentErr?.httpStatus ? `HTTP ${agentErr.httpStatus}` : undefined);

            const fullReason =
              agentErr?.errorNote && !rawReason.includes(agentErr.errorNote)
                ? `${rawReason} (${agentErr.errorNote})`
                : rawReason;

            const reason = [outcomeErrCode, fullReason,
              outcomeQuestion && !fullReason.includes(outcomeQuestion) ? outcomeQuestion : null
            ].filter(Boolean).join(' — ');
            const failed = outcome.type === 'JOB_FAILED';
            if (failed) batchFailed += 1;
            else batchSkipped += 1;
            needsHumanDelayBeforeNext = false;
            debugLog('job', 'auto_skip', { id: finalJobId, reason });
            setStatusMessage(reason);
            await upsertApplicationRecord({
              jobExternalId: finalJobId, title: job.title, company: job.company, city: job.city,
              jobUrl: finalJobUrl, status: failed ? 'failed' : 'skipped', reason,
              isDryRun: activeSettings.dryRunMode,
            });
            // The next direct navigation closes the sheet without a redundant trip to the jobs feed.
            returnNeeded=!(outcome.type === 'JOB_FAILED' && outcome.errorCode === PROCESS_TERMINATED);
          }

          await refreshData();
        }

        if (seenJobs.size===beforePage) exhausted.add(title);
      }
      metric('duplicates',duplicates);
      if (returnNeeded && !abortFlagRef.current) await leaveFailedJob();
      if (!abortFlagRef.current) {
        setPhase('completed');
        const modeLabel = activeSettings.dryRunMode ? 'التجربة' : 'التقديم';
        const summaryText = `اكتملت دفعة ${modeLabel}: ناجحة ${batchAppliedOrDry} · تخطّى ${batchSkipped} · فشل ${batchFailed} · مكرر أو مؤجل ${duplicates}`;
        setStatusMessage(summaryText);
        await sendLocalNotification('ملخص دفعة سعي', summaryText);
      }
    } catch (err) {
      debugLog('batch', 'failed', String(err));
      if (!abortFlagRef.current) {
        setPhase('completed');
        setStatusMessage('تعذر إكمال الدفعة. راجع السجل قبل إعادة التقديم.');
      }
    } finally {
      runningRef.current = false;
      setCurrentJobTitle(null);
      setCountdownSeconds(0);
      deactivateKeepAwake(KEEP_AWAKE_TAG);
      await refreshData();
    }
  }, [
    processJobItem,
    refreshData,
    router,
    runInjectedScript,
    sessionState,
    waitForNavigation,
    leaveFailedJob,
    waitRandomDelay,
  ]);

  useEffect(() => {
    if (!settingsReady || isFillingManualForm) return;
    if (sessionState !== 'authenticated') return;
    if (runningRef.current || (autoLaunchTriggeredRef.current && !shortcutsLaunchPendingRef.current)) return;

    if (shortcutsLaunchPendingRef.current || settings.autoStartOnLaunch) {
      autoLaunchTriggeredRef.current = true;
      shortcutsLaunchPendingRef.current = false;
      startBatch();
    }
  }, [sessionState, settings.autoStartOnLaunch, startBatch, settingsReady, shortcutEvent, isFillingManualForm]);

  const retrySingleJob = useCallback(
    async (row: ApplicationRow) => {
      if (runningRef.current || fillingRef.current) return;
      if (sessionState !== 'authenticated') {
        setStatusMessage('سجّل الدخول إلى لنكد إن أولاً لإعادة المحاولة.');
        router.push('/(tabs)/linkedin');
        return;
      }

      runningRef.current = true;
      abortFlagRef.current = false;
      setPhase('processing');
      setCountdownSeconds(0);
      setProcessedInBatch(0);
      setBatchTarget(1);
      try {
        const activeSettings = await loadSettings();
        settingsRef.current = activeSettings;
        if (!activeSettings.dryRunMode) {
          const stats = await getTodaySummaryStats();
          if (retryBlocked('gate:'+row.jobExternalId) && !retryBlocked('job:'+row.jobExternalId)) {
            setPhase('completed');
            setStatusMessage('سبق إرسال خطوة البريد لهذه الوظيفة. انتظر انتهاء مهلة التحقق.');
            return;
          }
          if (retryBlocked('job:'+row.jobExternalId)) {
            setPhase('completed');
            setStatusMessage('سبق الضغط على الإرسال. تحقّق من سجل الموقع لتجنّب تكرار الطلب.');
            return;
          }
          if (stats.applied >= activeSettings.dailyLimit || await hasRecordedJobForMode(row.jobExternalId, false)) {
            setPhase('completed');
            setStatusMessage(stats.applied >= activeSettings.dailyLimit ? 'اكتمل حد اليوم' : 'سبق التقديم على الوظيفة.');
            return;
          }
        }
        if (abortFlagRef.current) return;
        await activateKeepAwakeAsync(KEEP_AWAKE_TAG);
        router.push('/(tabs)/linkedin');
        setStatusMessage(`جاري إعادة المحاولة: ${row.title}`);

        // A stored ATS URL may be a later step or an expired one-time link.
        const retryUrl = /^\d+$/.test(row.jobExternalId) && !isTrustedLinkedInUrl(row.jobUrl)
          ? 'https://www.linkedin.com/jobs/view/' + row.jobExternalId + '/'
          : row.jobUrl;
        const outcome = await processJobItem(
          {
            jobExternalId: row.jobExternalId,
            title: row.title,
            company: row.company,
            city: row.city,
            jobUrl: retryUrl,
          },
          activeSettings
        );
        if (abortFlagRef.current && outcome.type !== 'JOB_APPLIED') return;

        if (outcome.type === 'SECURITY_STOP') {
          setPhase('stopped_security');
          setStatusMessage(outcome.reason);
          await sendLocalNotification(
            'توقف فوري — تحقق أمني في لنكد إن',
            outcome.reason
          );
          return;
        }

        const statusMap = {
          JOB_APPLIED: 'applied',
          JOB_DRY_RUN_OK: 'dry_run',
          JOB_MANUAL_REQUIRED: 'skipped',
          JOB_EXTERNAL_APPLY: 'skipped',
          JOB_SKIPPED: 'skipped',
          JOB_FAILED: 'failed',
        } as const;

        if (['JOB_FAILED', 'JOB_MANUAL_REQUIRED', 'JOB_EXTERNAL_APPLY'].includes(outcome.type)) {
          await leaveFailedJob(outcome.type === 'JOB_FAILED' && outcome.errorCode === PROCESS_TERMINATED);
        }
        if (outcome.type in statusMap) {
          const mappedStatus =
            statusMap[outcome.type as keyof typeof statusMap];
          setProcessedInBatch(mappedStatus === 'applied' || mappedStatus === 'dry_run' ? 1 : 0);
          const updatedUrl =
            ('externalUrl' in outcome && outcome.externalUrl) || row.jobUrl;
          await upsertApplicationRecord({
            jobExternalId: row.jobExternalId,
            title: row.title,
            company: row.company,
            city: row.city,
            jobUrl: updatedUrl,
            status: mappedStatus,
            reason: 'reason' in outcome ? outcome.reason : '',
            isDryRun: activeSettings.dryRunMode,
          });
          setStatusMessage(
            'reason' in outcome ? outcome.reason : 'اكتملت إعادة المحاولة'
          );
        }

        setPhase('completed');
      } catch (err) {
        debugLog('retry', 'failed', String(err));
        if (!abortFlagRef.current) {
          setPhase('completed');
          setStatusMessage('تعذرت إعادة المحاولة، راجع السجل.');
        }
      } finally {
        setCountdownSeconds(0);
        runningRef.current = false;
        setCurrentJobTitle(null);
        deactivateKeepAwake(KEEP_AWAKE_TAG);
        await refreshData();
      }
    },
    [leaveFailedJob, processJobItem, refreshData, router, sessionState]
  );

  return (
    <RunContext.Provider
      value={{
        settings,
        updateSettings,
        sessionState,
        setSessionState,
        todayStats,
        history,
        refreshData,
        phase,
        statusMessage,
        currentJobTitle,
        processedInBatch,
        batchTarget,
        countdownSeconds,
        isFillingManualForm,
        registerWebViewDriver,
        handleWebViewMessage,
        handleWebViewLoadEnd,
        handleContentProcessTerminated,
        startBatch,
        retrySingleJob,
        openJobManually,
        fillCurrentPageWithAi,
        stopBatch,
      }}
    >
      {children}
    </RunContext.Provider>
  );
}

export function useRunContext(): RunContextValue {
  const ctx = useContext(RunContext);
  if (!ctx) {
    throw new Error('useRunContext must be used inside RunProvider');
  }
  return ctx;
}
