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
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import {
  getTodaySummaryStats,
  hasAppliedToCompanyWithinDays,
  hasRecordedJobForMode,
  listApplications,
  normalizeCompanyName,
  upsertApplicationRecord,
  type DailySummaryStats,
} from '@/db/client';
import type { ApplicationRow } from '@/db/schema';
import { debugLog } from '@/lib/debugLog';
import { answerFormQuestionsWithAgent } from '@/lib/formAgentClient';
import {
  buildAutoFillExternalCareerScript,
  buildClickCardIndexScript,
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
const MAX_CONSECUTIVE_FAILURES = 3;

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
  | 'stopped_failures'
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
  pausedForCaptcha: boolean;
  registerWebViewDriver: (driver: WebViewDriver | null) => void;
  handleWebViewMessage: (rawData: string) => void;
  handleWebViewLoadEnd: (url: string) => void;
  startBatch: (isResume?: boolean) => Promise<void>;
  resumeAfterCaptcha: () => Promise<void>;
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
  const [pausedForCaptcha, setPausedForCaptcha] = useState(false);

  const driverRef = useRef<WebViewDriver | null>(null);
  const processedInBatchRef = useRef<number>(0);
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);
  const abortFlagRef = useRef<boolean>(false);
  const runningRef = useRef<boolean>(false);
  const pendingLoadResolverRef = useRef<((url: string) => void) | null>(null);
  const pendingMsgResolverRef = useRef<
    ((msg: ScriptBridgeMessage) => void) | null
  >(null);
  const autoLaunchTriggeredRef = useRef<boolean>(false);
  const shortcutsLaunchPendingRef = useRef<boolean>(false);
  const settingsLoadedRef = useRef<boolean>(false);
  const probeResolverRef = useRef<
    ((msg: Extract<ScriptBridgeMessage, { type: 'PAGE_PROBE' }>) => void) | null
  >(null);
  const activeRunIdRef = useRef<string | null>(null);
  const lastHeartbeatRef = useRef<number>(0);
  const submitClickedRef = useRef<boolean>(false);
  const agentPendingRef = useRef<boolean>(false);
  const otpPendingRef = useRef<boolean>(false);
  const pausedForCaptchaRef = useRef<boolean>(false);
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
      settingsLoadedRef.current = true;
    });
    refreshData();
    ensureNotificationPermissions();
  }, [refreshData]);

  // Listen for iOS Shortcuts deep link (e.g. sai://start)
  useEffect(() => {
    const checkUrl = (url: string | null) => {
      if (!url) return;
      if (url.toLowerCase().startsWith('sai://')) {
        shortcutsLaunchPendingRef.current = true;
      }
    };
    Linking.getInitialURL().then(checkUrl).catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => checkUrl(url));
    return () => sub.remove();
  }, []);

  const updateSettings = useCallback(async (next: AppSettings) => {
    await saveSettings(next);
    settingsRef.current = next;
    setSettings(next);
    setBatchTarget(next.dailyLimit);
  }, []);

  const registerWebViewDriver = useCallback((driver: WebViewDriver | null) => {
    driverRef.current = driver;
  }, []);

  const handleWebViewLoadEnd = useCallback((url: string) => {
    if (!url || url === 'about:blank') return;
    lastLoadedUrlRef.current = url;
    debugLog('webview.loadEnd', url.slice(0, 160));
    const resolver = pendingLoadResolverRef.current;
    if (resolver) {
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
    runningRef.current = false;
    // Stop the script inside the page too, otherwise it can still press Submit
    driverRef.current?.inject('window.__SAI_ABORT__ = true; true;');
    debugLog('run', 'stop', reason);
    pendingLoadResolverRef.current = null;
    pendingMsgResolverRef.current = null;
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

  const handleWebViewMessage = useCallback((rawData: string) => {
    try {
      const msg = JSON.parse(rawData) as ScriptBridgeMessage;

      if (msg && msg.type === 'CAPTCHA_DETECTED') {
        debugLog('captcha', 'detected — pausing batch', { url: msg.url });
        pausedForCaptchaRef.current = true;
        setPausedForCaptcha(true);
        stopBatch('كابتشا — الدفعة متوقفة مؤقتًا');
        setStatusMessage('تحقق أمني — افتح لنكد إن وحل الكابتشا ثم اضغط «متابعة»');

        try {
          Notifications.scheduleNotificationAsync({
            content: {
              title: 'سعي — تحقق أمني',
              body: 'حل الكابتشا ثم اضغط «متابعة» في التطبيق',
              sound: 'default',
            },
            trigger: null,
          }).catch((e) => {
            debugLog('captcha', 'notification failed', { err: String(e) });
          });
        } catch (e) {
          debugLog('captcha', 'notification failed', { err: String(e) });
        }
        return;
      }

      if (msg.type === 'PAGE_PROBE') {
        probeResolverRef.current?.(msg);
        return;
      }

      // Drop messages from an older, abandoned script run
      if ('runId' in msg && msg.runId && msg.runId !== activeRunIdRef.current) return;
      lastHeartbeatRef.current = Date.now();
      if (msg.type === 'SCRIPT_HEARTBEAT') return;

      if (msg.type === 'SCRIPT_DEBUG') {
        if (msg.step === 'submit.click') submitClickedRef.current = true;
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
        otpPendingRef.current = true;
        lastHeartbeatRef.current = Date.now();
        setStatusMessage(
          'مطلوب رمز التحقق (OTP) — اضغط الكود الظاهر على الكيبورد الآن وسيكمل سعي التقديم تلقائياً'
        );
        try {
          Notifications.scheduleNotificationAsync({
            content: {
              title: 'سعي — رمز تحقق مطلوب (OTP)',
              body: 'اضغط الكود الظاهر على الكيبورد لإكمال التقديم والضغط على إرسال تلقائياً',
              sound: 'default',
            },
            trigger: null,
          }).catch(() => {});
        } catch {}
        return;
      }

      if (msg.type === 'OTP_FILLED') {
        otpPendingRef.current = false;
        lastHeartbeatRef.current = Date.now();
        setStatusMessage('تم استلام رمز التحقق — جاري إكمال التقديم والضغط على إرسال...');
        return;
      }

      // 2-way AI Form Agent bridge: answer questions and resolve directly inside the live WebView!
      if (msg.type === 'FORM_QUESTIONS_REQUEST') {
        debugLog('bridge', 'FORM_QUESTIONS_REQUEST', { id: msg.requestId, fields: msg.fields.length });
        agentPendingRef.current = true;
        lastHeartbeatRef.current = Date.now();
        setStatusMessage(
          `الوكيل الذكي يجيب على ${msg.fields.length} أسئلة من سيرتك الذاتية...`
        );
        answerFormQuestionsWithAgent({
          jobTitle: msg.jobTitle,
          company: msg.company,
          pageContext: msg.pageContext,
          fields: msg.fields,
          settings: settingsRef.current,
        })
          .then((result) => {
            agentPendingRef.current = false;
            lastHeartbeatRef.current = Date.now();
            debugLog('agent', 'reply -> inject', {
              source: result.source,
              canAnswer: result.answers.filter((a) => a.canAnswer).length,
              total: result.answers.length,
              error: result.errorNote || undefined,
            });
            if (result.errorNote) {
              setStatusMessage(result.errorNote);
            }
            const payloadJs = `window.__SAI_RESOLVE_FORM_ANSWERS__ && window.__SAI_RESOLVE_FORM_ANSWERS__(${JSON.stringify(
              msg.requestId
            )}, ${JSON.stringify(result.answers)}, ${JSON.stringify(
              result.errorNote || ''
            )}); true;`;
            driverRef.current?.inject(payloadJs);
          })
          .catch(() => {
            agentPendingRef.current = false;
            lastHeartbeatRef.current = Date.now();
            const payloadJs = `window.__SAI_RESOLVE_FORM_ANSWERS__ && window.__SAI_RESOLVE_FORM_ANSWERS__(${JSON.stringify(
              msg.requestId
            )}, [], ${JSON.stringify('تعذر الاتصال بالوكيل الذكي مؤقتاً')}); true;`;
            driverRef.current?.inject(payloadJs);
          });
        return;
      }

      if (msg.type === 'PAGE_FORM_FILLED') {
        setIsFillingManualForm(false);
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
  }, [stopBatch]);

  const waitForNavigation = useCallback(async (targetUrl: string, expect = '', timeoutMs = 30000) => {
    const driver = driverRef.current;
    if (!driver) throw new Error('شاشة لنكد إن غير جاهزة بعد');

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

  const runInjectedScript = useCallback(
    (script: string, idleMs = 150000, runId: string | null = null) => {
      return new Promise<ScriptBridgeMessage>((resolve) => {
        const driver = driverRef.current;
        if (!driver) {
          resolve({ type: 'JOB_FAILED', reason: 'شاشة لنكد إن غير جاهزة' });
          return;
        }
        activeRunIdRef.current = runId;
        submitClickedRef.current = false;
        agentPendingRef.current = false;
        otpPendingRef.current = false;
        externalApplyClickedRef.current = null;
        lastHeartbeatRef.current = Date.now();
        let resumes = 0;
        let submitCheckInjected = false;

        const finish = (msg: ScriptBridgeMessage) => {
          clearInterval(watchdog);
          pendingMsgResolverRef.current = null;
          activeRunIdRef.current = null;
          agentPendingRef.current = false;
          otpPendingRef.current = false;
          externalApplyClickedRef.current = null;
          resolve(msg);
        };

        // Inactivity watchdog: a long multi-step form is fine as long as the page script, AI agent, or OTP wait is alive
        const startedAt = Date.now();
        const watchdog = setInterval(() => {
          if (agentPendingRef.current || otpPendingRef.current) {
            lastHeartbeatRef.current = Date.now();
            return;
          }
          const silent = Date.now() - lastHeartbeatRef.current;
          if (abortFlagRef.current) {
            finish({ type: 'JOB_SKIPPED', reason: 'تم إيقاف الدفعة' });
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
          } else if (submitClickedRef.current && silent > 6000 && !submitCheckInjected) {
            // Submitting caused a full-page reload (e.g. "Thanks for applying") — probe new page for confirmation!
            submitCheckInjected = true;
            lastHeartbeatRef.current = Date.now();
            debugLog('run', 'post-submit navigation -> checking confirmation page');
            driverRef.current?.inject(buildConfirmSubmittedScript());
          } else if (runId && silent > 45000 && resumes < 2 && !submitClickedRef.current) {
            // Heartbeat truly lost for 45s: a full page load destroyed the script (e.g. Easy Apply opened /apply/)
            resumes += 1;
            lastHeartbeatRef.current = Date.now();
            debugLog('run', 'script lost, re-inject', { attempt: resumes });
            driverRef.current?.inject(`window.__SAI_RUN__ = null; true;`);
            driverRef.current?.inject(script);
          } else if (silent > idleMs || Date.now() - startedAt > 600000) {
            debugLog('run', 'TIMEOUT', { silent });
            driverRef.current?.inject('window.__SAI_ABORT__ = true; true;');
            finish({ type: 'JOB_FAILED', reason: 'انتهى وقت انتظار استجابة الصفحة' });
          }
        }, 1000);

        pendingMsgResolverRef.current = finish;
        driver.inject(script);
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
    if (runningRef.current || isFillingManualForm) return;
    const driver = driverRef.current;
    if (!driver) {
      setStatusMessage('افتح صفحة النموذج أولاً داخل تبويب لنكد إن.');
      return;
    }
    const latest = await loadSettings();
    settingsRef.current = latest;
    setSettings(latest);

    setIsFillingManualForm(true);
    setStatusMessage('الوكيل الذكي يفحص حقول الصفحة الحالية...');
    driver.inject(buildFillCurrentPageFormScript());

    setTimeout(() => {
      setIsFillingManualForm(false);
    }, 60000);
  }, [isFillingManualForm]);

  const processJobItem = useCallback(
    async (
      job: DiscoveredJob,
      currentSettings: AppSettings
    ): Promise<ScriptBridgeMessage> => {
      setCurrentJobTitle(`${job.title} — ${job.company}`);
      setPhase('processing');

      debugLog('job', 'open', { id: job.jobExternalId, title: job.title.slice(0, 60) });
      if (!job.jobUrl) {
        return { type: 'JOB_FAILED', reason: 'لم يتم العثور على رابط مباشر للوظيفة' };
      }
      setStatusMessage('جاري الانتقال لصفحة الوظيفة...');
      const id = job.jobExternalId;
      const arrived = await waitForNavigation(job.jobUrl, /^\d+$/.test(id) ? id : '');
      if (!arrived) {
        return { type: 'JOB_FAILED', reason: 'لم تكتمل صفحة الوظيفة — راجع سجل التشخيص' };
      }

      if (abortFlagRef.current) {
        return { type: 'JOB_SKIPPED', reason: 'تم إيقاف الدفعة' };
      }

      const excludedKeywords = parseExcludedKeywords(
        currentSettings.excludedKeywordsText
      );
      const runId = `run_${Date.now()}`;
      const script = buildProcessCurrentJobScript({
        runId,
        dryRun: currentSettings.dryRunMode,
        aiFormAgentEnabled: currentSettings.aiFormAgentEnabled,
        manualTapToAvoidCaptcha: currentSettings.manualTapToAvoidCaptcha,
        includeExternalJobs: currentSettings.includeExternalJobs,
        excludedKeywords,
        knownTitle: job.title,
        knownCompany: job.company,
      });

      const outcome = await runInjectedScript(script, 150000, runId);
      if (abortFlagRef.current) {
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
          navUrl = await waitForNavigation(outcome.externalUrl, '', 25000);
        } else if (!alreadyOnExternal) {
          // Button-driven JS redirect may take a few seconds to finish hopping off LinkedIn
          setStatusMessage('جاري انتظار التحويل إلى موقع التقديم الخارجي...');
          for (let waitIdx = 0; waitIdx < 16; waitIdx++) {
            if (abortFlagRef.current) break;
            await new Promise((r) => setTimeout(r, 500));
            const cur = lastLoadedUrlRef.current;
            if (cur && /^https?:\/\//i.test(cur) && !isTrustedLinkedInUrl(cur)) {
              navUrl = cur;
              break;
            }
          }
          if (navUrl) {
            await new Promise((r) => setTimeout(r, 1500));
          }
        } else {
          setStatusMessage('جاري انتظار تحميل نموذج التقديم على موقع الشركة...');
          await new Promise((r) => setTimeout(r, 1800));
        }

        if (abortFlagRef.current) {
          return { type: 'JOB_SKIPPED', reason: 'تم إيقاف الدفعة' };
        }

        const landedUrl = navUrl || lastLoadedUrlRef.current;
        if (!landedUrl || isTrustedLinkedInUrl(landedUrl)) {
          return {
            type: 'JOB_MANUAL_REQUIRED',
            reason: 'لم يفتح موقع الشركة الخارجي تلقائياً — افتح الوظيفة من السجل ثم اضغط «عبّئ النموذج (AI)»',
            externalUrl: outcome.externalUrl,
            resolvedJobId: outcome.resolvedJobId,
          };
        }

        const extRunId = `ext_${Date.now()}`;
        const extScript = buildAutoFillExternalCareerScript({
          runId: extRunId,
          dryRun: currentSettings.dryRunMode,
          aiFormAgentEnabled: currentSettings.aiFormAgentEnabled,
          knownTitle: job.title,
          knownCompany: job.company,
          resolvedJobId: outcome.resolvedJobId || job.jobExternalId,
        });
        return runInjectedScript(extScript, 150000, extRunId);
      }

      return outcome;
    },
    [runInjectedScript, waitForNavigation]
  );

  const startBatch = useCallback(async (isResume?: boolean) => {
    if (runningRef.current) return;

    if (sessionState !== 'authenticated') {
      setStatusMessage('يرجى تسجيل الدخول إلى حسابك في لنكد إن أولاً.');
      router.push('/(tabs)/linkedin');
      return;
    }

    const activeSettings = await loadSettings();
    settingsRef.current = activeSettings;
    setSettings(activeSettings);

    const resuming = isResume === true;
    if (!resuming) {
      setProcessedInBatch(0);
      processedInBatchRef.current = 0;
      setBatchTarget(activeSettings.dailyLimit);
    }
    pausedForCaptchaRef.current = false;
    setPausedForCaptcha(false);

    runningRef.current = true;
    abortFlagRef.current = false;
    setCurrentJobTitle(null);

    let batchAppliedOrDry = resuming ? processedInBatchRef.current : 0;
    let batchSkipped = 0;
    let batchFailed = 0;
    let consecutiveFailures = 0;
    let needsHumanDelayBeforeNext = false;

    try {
      await activateKeepAwakeAsync(KEEP_AWAKE_TAG);
      router.push('/(tabs)/linkedin');

      setPhase('searching');
      setStatusMessage(
        activeSettings.dryRunMode
          ? 'وضع التجربة (AI Agent): جاري فتح نتائج لنكد إن وقراءة الوظائف...'
          : 'الوكيل الذكي: جاري فتح نتائج لنكد إن والبدء في التقديم الآلي...'
      );

      const searchUrl = buildLinkedInEasyApplySearchUrl(
        activeSettings.jobTitle,
        activeSettings.city,
        !activeSettings.includeExternalJobs
      );
      await waitForNavigation(searchUrl);

      if (abortFlagRef.current) return;

      const extractResult = await runInjectedScript(
        buildExtractJobsScript(
          activeSettings.city,
          !activeSettings.includeExternalJobs
        ),
        35000
      );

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
        setPhase('completed');
        const msg =
          extractResult.type === 'JOBS_EXTRACTED' && extractResult.debugNote
            ? extractResult.debugNote
            : 'لم يتم العثور على وظائف مطابقة لإعداداتك حالياً.';
        setStatusMessage(msg);
        await sendLocalNotification('انتهت جولة سعي', msg);
        return;
      }

      setStatusMessage(
        `تم رصد ${extractResult.jobs.length} وظيفة — جاري الفحص والتقديم...`
      );

      const excludedList = parseExcludedKeywords(
        activeSettings.excludedKeywordsText
      );

      for (let idx = 0; idx < extractResult.jobs.length; idx++) {
        const job = extractResult.jobs[idx];
        if (abortFlagRef.current) break;
        if (batchAppliedOrDry >= activeSettings.dailyLimit) break;

        if (job.alreadyApplied) {
          continue;
        }

        const alreadyRecorded = await hasRecordedJobForMode(
          job.jobExternalId,
          activeSettings.dryRunMode
        );
        if (alreadyRecorded) {
          continue;
        }

        if (!activeSettings.dryRunMode && job.company !== 'شركة على لنكد إن') {
          const companyInCooldown = await hasAppliedToCompanyWithinDays(
            normalizeCompanyName(job.company),
            30
          );
          if (companyInCooldown) {
            batchSkipped += 1;
            await upsertApplicationRecord({
              ...job,
              status: 'skipped',
              reason: 'تم التقديم على نفس الشركة خلال آخر 30 يوماً',
              isDryRun: false,
            });
            await refreshData();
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
            `انتظار عشوائي قبل الوظيفة التالية (${batchAppliedOrDry}/${activeSettings.dailyLimit})`
          );
          await waitRandomDelay(delaySec);
          if (abortFlagRef.current) break;
        }

        const outcome = await processJobItem(job, activeSettings);
        if (abortFlagRef.current) break;

        const finalJobId =
          ('resolvedJobId' in outcome && outcome.resolvedJobId) ||
          job.jobExternalId;
        const finalJobUrl =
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
          consecutiveFailures = 0;
          batchAppliedOrDry += 1;
          needsHumanDelayBeforeNext = true;
          processedInBatchRef.current = batchAppliedOrDry;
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
            batchAppliedOrDry < activeSettings.dailyLimit &&
            shouldTakeLongBreak(batchAppliedOrDry)
          ) {
            const breakMs = getLongBreakMs();
            setStatusMessage(`استراحة طويلة ${Math.floor(breakMs / 60000)} دقائق`);
            await waitRandomDelay(Math.floor(breakMs / 1000));
            if (abortFlagRef.current) break;
            setStatusMessage('استئناف الدفعة...');
          }
        } else if (outcome.type === 'JOB_DRY_RUN_OK') {
          consecutiveFailures = 0;
          batchAppliedOrDry += 1;
          needsHumanDelayBeforeNext = true;
          processedInBatchRef.current = batchAppliedOrDry;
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
            batchAppliedOrDry < activeSettings.dailyLimit &&
            shouldTakeLongBreak(batchAppliedOrDry)
          ) {
            const breakMs = getLongBreakMs();
            setStatusMessage(`استراحة طويلة ${Math.floor(breakMs / 60000)} دقائق`);
            await waitRandomDelay(Math.floor(breakMs / 1000));
            if (abortFlagRef.current) break;
            setStatusMessage('استئناف الدفعة...');
          }
        } else if (
          outcome.type === 'JOB_MANUAL_REQUIRED' ||
          outcome.type === 'JOB_EXTERNAL_APPLY'
        ) {
          consecutiveFailures = 0;
          batchSkipped += 1;
          needsHumanDelayBeforeNext = false;
          await upsertApplicationRecord({
            jobExternalId: finalJobId,
            title: job.title,
            company: job.company,
            city: job.city,
            jobUrl: finalJobUrl,
            status: 'manual_required',
            reason: outcome.reason,
            isDryRun: activeSettings.dryRunMode,
          });
        } else if (outcome.type === 'JOB_SKIPPED') {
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
        } else if (outcome.type === 'JOB_FAILED') {
          consecutiveFailures += 1;
          batchFailed += 1;
          needsHumanDelayBeforeNext = false;
          await upsertApplicationRecord({
            jobExternalId: finalJobId,
            title: job.title,
            company: job.company,
            city: job.city,
            jobUrl: finalJobUrl,
            status: 'failed',
            reason: outcome.reason,
            isDryRun: activeSettings.dryRunMode,
          });

          if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
            setPhase('stopped_failures');
            const stopMsg =
              'تم إيقاف الدفعة تلقائياً بعد 3 محاولات فاشلة متتالية لحماية حسابك.';
            setStatusMessage(stopMsg);
            await refreshData();
            await sendLocalNotification('توقف تلقائي — سعي', stopMsg);
            return;
          }
        }

        await refreshData();
      }

      if (!abortFlagRef.current) {
        setPhase('completed');
        const modeLabel = activeSettings.dryRunMode ? 'التجربة' : 'التقديم';
        const summaryText = `اكتملت دفعة ${modeLabel}: ناجحة ${batchAppliedOrDry} · تخطّى/يدوي ${batchSkipped} · فشل ${batchFailed}`;
        setStatusMessage(summaryText);
        await sendLocalNotification('ملخص دفعة سعي', summaryText);
      }
    } finally {
      runningRef.current = false;
      setCurrentJobTitle(null);
      setCountdownSeconds(0);
      deactivateKeepAwake(KEEP_AWAKE_TAG);
      // Automatically return to LinkedIn Jobs if the batch ended while sitting on an external career portal
      // (skip auto-return if paused for captcha so user can solve it first)
      if (
        !pausedForCaptchaRef.current &&
        lastLoadedUrlRef.current &&
        !isTrustedLinkedInUrl(lastLoadedUrlRef.current)
      ) {
        driverRef.current?.returnToLinkedIn?.();
      }
      await refreshData();
    }
  }, [
    processJobItem,
    refreshData,
    router,
    runInjectedScript,
    sessionState,
    waitForNavigation,
    waitRandomDelay,
  ]);

  const resumeAfterCaptcha = useCallback(async () => {
    setPausedForCaptcha(false);
    setStatusMessage('متابعة الدفعة بعد حل الكابتشا...');
    await startBatch(true);
  }, [startBatch]);

  useEffect(() => {
    if (!settingsLoadedRef.current) return;
    if (sessionState !== 'authenticated') return;
    if (runningRef.current || autoLaunchTriggeredRef.current) return;

    if (shortcutsLaunchPendingRef.current || settings.autoStartOnLaunch) {
      autoLaunchTriggeredRef.current = true;
      shortcutsLaunchPendingRef.current = false;
      startBatch();
    }
  }, [sessionState, settings.autoStartOnLaunch, startBatch]);

  const retrySingleJob = useCallback(
    async (row: ApplicationRow) => {
      if (runningRef.current) return;
      if (sessionState !== 'authenticated') {
        setStatusMessage('سجّل الدخول إلى لنكد إن أولاً لإعادة المحاولة.');
        router.push('/(tabs)/linkedin');
        return;
      }

      const activeSettings = await loadSettings();
      settingsRef.current = activeSettings;
      runningRef.current = true;
      abortFlagRef.current = false;

      try {
        await activateKeepAwakeAsync(KEEP_AWAKE_TAG);
        router.push('/(tabs)/linkedin');
        setStatusMessage(`جاري إعادة المحاولة: ${row.title}`);

        const outcome = await processJobItem(
          {
            jobExternalId: row.jobExternalId,
            title: row.title,
            company: row.company,
            city: row.city,
            jobUrl: row.jobUrl,
          },
          activeSettings
        );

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
          JOB_MANUAL_REQUIRED: 'manual_required',
          JOB_EXTERNAL_APPLY: 'manual_required',
          JOB_SKIPPED: 'skipped',
          JOB_FAILED: 'failed',
        } as const;

        if (outcome.type in statusMap) {
          const mappedStatus =
            statusMap[outcome.type as keyof typeof statusMap];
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
      } finally {
        runningRef.current = false;
        setCurrentJobTitle(null);
        deactivateKeepAwake(KEEP_AWAKE_TAG);
        await refreshData();
      }
    },
    [processJobItem, refreshData, router, sessionState]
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
        pausedForCaptcha,
        registerWebViewDriver,
        handleWebViewMessage,
        handleWebViewLoadEnd,
        startBatch,
        resumeAfterCaptcha,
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
