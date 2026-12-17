import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { WebView, type WebViewNavigation } from 'react-native-webview';
import { DebugLogPanel } from '@/components/DebugLogPanel';
import { debugLog } from '@/lib/debugLog';
import { SessionStatusBar } from '@/components/SessionStatusBar';
import {
  detectSessionStateFromUrl,
  isTrustedLinkedInUrl,
  LINKEDIN_URLS,
} from '@/lib/linkedinSession';
import { useRunContext } from '@/lib/RunContext';
import { isTouchSynthAvailable, synthTap } from '@/modules/touch-synth/src';

const INITIAL_WEBVIEW_SOURCE = { uri: LINKEDIN_URLS.login };

const IOS_MOBILE_SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1';

const STEALTH_PRELOAD_SCRIPT = `(function() {
  'use strict';
  const define = (obj, prop, getter) => {
    try { Object.defineProperty(obj, prop, { get: getter, configurable: true }); } catch(e) {}
  };

  // 1. Core headless markers
  define(navigator, 'webdriver', () => false);
  define(navigator, 'maxTouchPoints', () => 5);
  define(navigator, 'hardwareConcurrency', () => 6);
  define(navigator, 'deviceMemory', () => 4);
  define(navigator, 'plugins', () => [1, 2, 3, 4, 5]);
  define(navigator, 'languages', () => ['ar-SA', 'ar', 'en-US', 'en']);
  define(navigator, 'language', () => 'ar-SA');
  define(navigator, 'vendor', () => 'Apple Computer, Inc.');
  define(navigator, 'platform', () => 'iPhone');

  // 2. Chrome object
  if (!window.chrome) {
    window.chrome = {
      runtime: {},
      loadTimes: function() { return {}; },
      csi: function() { return {}; },
      app: { isInstalled: false }
    };
  }

  // 3. Screen dimensions (iPhone 14 Pro)
  try {
    Object.defineProperty(screen, 'width', { get: () => 393, configurable: true });
    Object.defineProperty(screen, 'height', { get: () => 852, configurable: true });
    Object.defineProperty(screen, 'availWidth', { get: () => 393, configurable: true });
    Object.defineProperty(screen, 'availHeight', { get: () => 852, configurable: true });
    Object.defineProperty(screen, 'colorDepth', { get: () => 32, configurable: true });
    Object.defineProperty(window, 'outerWidth', { get: () => window.innerWidth, configurable: true });
    Object.defineProperty(window, 'outerHeight', { get: () => window.innerHeight, configurable: true });
  } catch(e) {}

  // 4. Permissions
  try {
    const origQuery = navigator.permissions && navigator.permissions.query;
    if (origQuery) {
      navigator.permissions.query = (params) => {
        if (params && params.name === 'notifications') {
          return Promise.resolve({ state: 'denied', onchange: null });
        }
        return origQuery.call(navigator.permissions, params);
      };
    }
  } catch(e) {}

  // 5. WebGL vendor/renderer
  try {
    const getParam = WebGLRenderingContext.prototype.getParameter;
    WebGLRenderingContext.prototype.getParameter = function(p) {
      if (p === 37445) return 'Apple Inc.';
      if (p === 37446) return 'Apple GPU';
      return getParam.call(this, p);
    };
  } catch(e) {}

  // 6. Timezone
  try {
    const origResolved = Intl.DateTimeFormat.prototype.resolvedOptions;
    Intl.DateTimeFormat.prototype.resolvedOptions = function() {
      const opts = origResolved.call(this);
      opts.timeZone = 'Asia/Riyadh';
      return opts;
    };
  } catch(e) {}

  // 7. Block custom app-scheme popups (linkedin://, itms-apps://, apps.apple.com) from kicking out to native apps
  try {
    const origOpen = window.open;
    window.open = function(url) {
      if (typeof url === 'string' && !/^https?:\/\//i.test(url)) return null;
      if (typeof url === 'string' && /^https?:\/\/(apps|itunes)\.apple\.com\//i.test(url)) return null;
      return origOpen ? origOpen.apply(window, arguments) : null;
    };
  } catch(e) {}
})();
true;`;

/**
 * LinkedIn WebView Screen:
 * - Persists user session natively via iOS WKWebView cookies (never stores passwords).
 * - Uses authentic iOS Mobile Safari User-Agent & clean pre-load environment.
 * - Exposes a single stable source prop and navigates via injectJavaScript so batch
 *   automation never suffers double-load races.
 * - Provides 1-tap «عبّئ النموذج (AI)» button to fill any manual LinkedIn or external
 *   HTTPS company career form directly from the user's CV and saved preferences.
 */
export default function LinkedInScreen() {
  const { t } = useTranslation();
  const [showLog, setShowLog] = useState(false);
  const [currentUrl, setCurrentUrl] = useState<string>(LINKEDIN_URLS.login);
  const [canGoBack, setCanGoBack] = useState(false);
  const [webViewSource, setWebViewSource] = useState<{ uri: string }>(
    INITIAL_WEBVIEW_SOURCE
  );
  const webViewRef = useRef<WebView | null>(null);
  const webViewWrapRef = useRef<View | null>(null);
  const currentUrlRef = useRef<string>(LINKEDIN_URLS.login);
  const lastSourceUriRef = useRef<string>(LINKEDIN_URLS.login);

  const {
    settings,
    sessionState,
    setSessionState,
    phase,
    statusMessage,
    currentJobTitle,
    countdownSeconds,
    isFillingManualForm,
    pausedJob,
    registerWebViewDriver,
    handleWebViewMessage,
    handleWebViewLoadEnd,
    handleContentProcessTerminated,
    startBatch,
    retryPausedJob,
    skipPausedJob,
    fillCurrentPageWithAi,
    stopBatch,
  } = useRunContext();

  const isRunning =
    phase === 'searching' ||
    phase === 'processing' ||
    phase === 'paused_manual' ||
    phase === 'waiting_delay';

  /**
   * Navigates WKWebView via native `source={{ uri }}` (Obj-C `[WKWebView loadRequest:]`).
   * CRITICAL on iOS: native `loadRequest:` produces `WKNavigationTypeOther` which NEVER
   * triggers iOS Universal Links (so returning from Greenhouse/Workday to linkedin.com
   * stays inside Sai instead of launching the native LinkedIn iOS app!).
   */
  const loadUrlNatively = (targetUrl: string) => {
    let navUrl = targetUrl;
    if (navUrl === lastSourceUriRef.current) {
      const sep = navUrl.includes('?') ? '&' : '?';
      navUrl = `${navUrl}${sep}sai_r=${Date.now()}`;
    }
    lastSourceUriRef.current = navUrl;
    debugLog('webview.nativeLoad', navUrl.slice(0, 160));
    setWebViewSource({ uri: navUrl });
  };

  const navigateOrReloadUrl = (targetUrl: string) => {
    setSessionState('loading');
    const isJobsHome = targetUrl === LINKEDIN_URLS.jobs;
    const navUrl = isJobsHome
      ? `${LINKEDIN_URLS.jobs}?sai_r=${Date.now()}`
      : targetUrl;
    currentUrlRef.current = targetUrl;
    setCurrentUrl(targetUrl);
    loadUrlNatively(navUrl);
  };

  useEffect(() => {
    registerWebViewDriver({
      navigate: (url: string) => {
        const cur = currentUrlRef.current;
        const isSameOriginLinkedIn =
          isTrustedLinkedInUrl(cur) && isTrustedLinkedInUrl(url);
        if (isSameOriginLinkedIn) {
          // Same-origin LinkedIn navigation keeps SPA cookies/state fast and never triggers Universal Links
          webViewRef.current?.injectJavaScript(
            `window.location.assign(${JSON.stringify(url)}); true;`
          );
        } else {
          // Cross-origin navigation (especially External ATS -> LinkedIn!) MUST use native loadRequest
          // so iOS Universal Links never jump out to the native LinkedIn app
          loadUrlNatively(url);
        }
      },
      returnToLinkedIn: () => {
        const navUrl = `${LINKEDIN_URLS.jobs}?sai_r=${Date.now()}`;
        currentUrlRef.current = LINKEDIN_URLS.jobs;
        setCurrentUrl(LINKEDIN_URLS.jobs);
        loadUrlNatively(navUrl);
      },
      inject: (script: string) => {
        webViewRef.current?.injectJavaScript(script);
      },
      nativeTap: async (viewportX: number, viewportY: number) => {
        if (!isTouchSynthAvailable()) return false;
        const wrap = webViewWrapRef.current;
        if (!wrap || typeof wrap.measureInWindow !== 'function') return false;
        try {
          const frame = await new Promise<{
            x: number;
            y: number;
            width: number;
            height: number;
          } | null>((resolve) => {
            const timer = setTimeout(() => resolve(null), 800);
            wrap.measureInWindow((x, y, width, height) => {
              clearTimeout(timer);
              resolve({ x, y, width, height });
            });
          });
          if (!frame || frame.width <= 0 || frame.height <= 0) return false;
          if (
            viewportX < 2 ||
            viewportY < 2 ||
            viewportX > frame.width - 2 ||
            viewportY > frame.height - 2
          ) {
            return false;
          }
          const screenX = Math.round((frame.x + viewportX) * 10) / 10;
          const screenY = Math.round((frame.y + viewportY) * 10) / 10;
          const durationMs = 50 + Math.floor(Math.random() * 25);
          // deliveryOptions = 0 (TSDeliveryAll) is proven on iOS WKWebView to deliver isTrusted=true DOM events
          const res = await synthTap(screenX, screenY, durationMs, 0);
          debugLog('touchSynth', 'tap', {
            vx: Math.round(viewportX),
            vy: Math.round(viewportY),
            sx: Math.round(screenX),
            sy: Math.round(screenY),
            ok: res.ok,
          });
          return res.ok;
        } catch (err) {
          debugLog('touchSynth', 'error', String(err));
          return false;
        }
      },
    });
    return () => registerWebViewDriver(null);
  }, [registerWebViewDriver]);

  const handleNavigationChange = (navState: WebViewNavigation) => {
    if (!navState.url || !/^https?:\/\//i.test(navState.url)) return;
    setCanGoBack(Boolean(navState.canGoBack));
    // Only commit currentUrl when page finished loading OR when moving to an external site,
    // so an intercepted/aborted LinkedIn link never hides the external-site banner while still on an ATS
    if (!navState.loading || !isTrustedLinkedInUrl(navState.url)) {
      currentUrlRef.current = navState.url;
      setCurrentUrl(navState.url);
    }
    if (!isTrustedLinkedInUrl(navState.url)) {
      // Navigating to an external company career site does not invalidate the LinkedIn session
      return;
    }
    if (navState.loading) {
      setSessionState('loading');
      return;
    }
    const detected = detectSessionStateFromUrl(navState.url);
    setSessionState(detected);
    if (detected === 'security_challenge' && isRunning) {
      stopBatch('تم إيقاف الدفعة تلقائياً لظهور تحقق أمني في لنكد إن.');
    }
  };

  const isExternalCareerSite =
    /^https?:\/\//i.test(currentUrl) && !isTrustedLinkedInUrl(currentUrl);

  return (
    <View style={styles.screen}>
      {/* Compact Arabic Status + Action Toolbar */}
      <View style={styles.topPanel}>
        {isExternalCareerSite ? (
          <View style={styles.externalSiteBar}>
            <Text style={styles.externalSiteText}>
              موقع تقديم خارجي — يمكنك تعبئته بالوكيل الذكي أو الرجوع فوراً إلى لنكد إن
            </Text>
            <Pressable
              onPress={() => navigateOrReloadUrl(LINKEDIN_URLS.jobs)}
              style={styles.returnLinkedInButton}
            >
              <Text style={styles.returnLinkedInButtonText}>العودة إلى لنكد إن ↩</Text>
            </Pressable>
          </View>
        ) : (
          <SessionStatusBar state={sessionState} />
        )}

        {pausedJob ? (
          <View style={styles.pausedBar}>
            <View style={styles.pausedTextWrap}>
              <Text style={styles.pausedTitle} numberOfLines={1}>
                توقف مؤقت: {pausedJob.title}
              </Text>
              <Text style={styles.pausedReason} numberOfLines={3}>
                {pausedJob.errorCode ? `[${pausedJob.errorCode}] ` : ''}
                {pausedJob.reason}
                {pausedJob.questionLabel && !pausedJob.reason.includes(pausedJob.questionLabel)
                  ? ` — السؤال: «${pausedJob.questionLabel}»`
                  : ''}
              </Text>
            </View>
            <View style={styles.pausedActionsRow}>
              <Pressable onPress={retryPausedJob} style={styles.retryPausedButton}>
                <Text style={styles.retryPausedButtonText}>إعادة المحاولة</Text>
              </Pressable>
              <Pressable onPress={skipPausedJob} style={styles.skipPausedButton}>
                <Text style={styles.skipPausedButtonText}>تخطي الوظيفة</Text>
              </Pressable>
              <Pressable onPress={() => stopBatch()} style={styles.stopSmallButton}>
                <Text style={styles.stopSmallText}>إيقاف</Text>
              </Pressable>
            </View>
          </View>
        ) : (isRunning || isFillingManualForm || Boolean(statusMessage)) ? (
          <View style={styles.runningBar}>
            <View style={styles.runningTextWrap}>
              {currentJobTitle ? (
                <Text style={styles.runningJobTitle} numberOfLines={1}>
                  {currentJobTitle}
                </Text>
              ) : null}
              <Text style={styles.runningText} numberOfLines={2}>
                {countdownSeconds > 0
                  ? `فاصل أمان عشوائي: ${countdownSeconds} ثانية — ${statusMessage}`
                  : statusMessage || 'جاري تنفيذ الدفعة...'}
              </Text>
            </View>
            {isRunning && (
              <Pressable
                onPress={() => stopBatch()}
                style={styles.stopSmallButton}
              >
                <Text style={styles.stopSmallText}>إيقاف</Text>
              </Pressable>
            )}
          </View>
        ) : null}

        <View style={styles.actionsRow}>
          {sessionState === 'authenticated' && !isRunning && (
            <Pressable
              onPress={() => startBatch()}
              style={[styles.actionButton, styles.startButton]}
            >
              <Text style={styles.startButtonText}>
                {settings.dryRunMode ? 'ابدأ (تجربة)' : 'ابدأ التقديم'}
              </Text>
            </Pressable>
          )}

          {!isRunning && (
            <Pressable
              disabled={isFillingManualForm}
              onPress={fillCurrentPageWithAi}
              style={[styles.actionButton, styles.aiFillButton]}
            >
              <Text style={styles.aiFillButtonText}>
                {isFillingManualForm ? 'جاري التعبئة...' : 'عبّئ النموذج (AI)'}
              </Text>
            </Pressable>
          )}

          <Pressable onPress={() => setShowLog((v) => !v)} style={styles.actionButton}>
            <Text style={styles.actionButtonText}>السجل</Text>
          </Pressable>

          <Pressable
            onPress={() => navigateOrReloadUrl(LINKEDIN_URLS.jobs)}
            style={[
              styles.actionButton,
              isExternalCareerSite && styles.returnActionHighlight,
            ]}
          >
            <Text
              style={[
                styles.actionButtonText,
                isExternalCareerSite && styles.returnActionHighlightText,
              ]}
            >
              {isExternalCareerSite ? 'رجوع لنكد إن' : t('linkedin.jobsHome')}
            </Text>
          </Pressable>

          {canGoBack && (
            <Pressable
              onPress={() => webViewRef.current?.goBack()}
              style={styles.actionButton}
            >
              <Text style={styles.actionButtonText}>رجوع ◀</Text>
            </Pressable>
          )}

          <Pressable
            onPress={() => webViewRef.current?.reload()}
            style={styles.actionButton}
          >
            <Text style={styles.actionButtonText}>{t('linkedin.reload')}</Text>
          </Pressable>

          {sessionState === 'authenticated' && !isRunning && (
            <Pressable
              onPress={() => navigateOrReloadUrl(LINKEDIN_URLS.logout)}
              style={[styles.actionButton, styles.logoutButton]}
            >
              <Text style={styles.logoutButtonText}>
                {t('linkedin.logout')}
              </Text>
            </Pressable>
          )}
        </View>
      </View>

      {showLog && <DebugLogPanel />}

      {/* Persistent Native iOS WKWebView */}
      <View ref={webViewWrapRef} collapsable={false} style={styles.webViewWrapper}>
        <WebView
          ref={webViewRef}
          source={webViewSource}
          originWhitelist={['https://*', 'http://*', 'about:*', 'blob:*', 'data:*']}
          userAgent={IOS_MOBILE_SAFARI_UA}
          injectedJavaScriptBeforeContentLoaded={STEALTH_PRELOAD_SCRIPT}
          injectedJavaScriptForMainFrameOnly={false}
          sharedCookiesEnabled={true}
          thirdPartyCookiesEnabled={true}
          domStorageEnabled={true}
          incognito={false}
          setSupportMultipleWindows={false}
          pullToRefreshEnabled={false}
          bounces={false}
          allowsBackForwardNavigationGestures={!isRunning && !pausedJob}
          keyboardDisplayRequiresUserAction={false}
          startInLoadingState={true}
          onNavigationStateChange={handleNavigationChange}
          onOpenWindow={(syntheticEvent) => {
            const targetUrl = syntheticEvent.nativeEvent?.targetUrl;
            if (targetUrl && /^https?:\/\//i.test(targetUrl)) {
              if (
                /^https?:\/\/(apps|itunes)\.apple\.com\//i.test(targetUrl) ||
                /^https?:\/\/([a-z0-9-]+\.)?linkedin\.com\/(m\/app|app-download|mobile-app|get-app)/i.test(targetUrl)
              ) {
                return;
              }
              if (!isRunning || settings.includeExternalJobs || isTrustedLinkedInUrl(targetUrl)) {
                debugLog('webview.openWindow', targetUrl.slice(0, 160));
                loadUrlNatively(targetUrl);
              }
            }
          }}
          onLoadEnd={(event) => {
            const loadedUrl = event.nativeEvent?.url;
            if (loadedUrl && /^https?:\/\//i.test(loadedUrl)) {
              currentUrlRef.current = loadedUrl;
              setCurrentUrl(loadedUrl);
              handleWebViewLoadEnd(loadedUrl);
            }
          }}
          onError={(e) => debugLog('webview.error', e.nativeEvent.description)}
          onHttpError={(e) => debugLog('webview.http', String(e.nativeEvent.statusCode))}
          onContentProcessDidTerminate={() => {
            // NEVER auto-reload or silently skip when iOS kills WKWebView WebContent process!
            handleContentProcessTerminated();
          }}
          onMessage={(event) => {
            if (event.nativeEvent?.data) {
              handleWebViewMessage(event.nativeEvent.data);
            }
          }}
          onShouldStartLoadWithRequest={(request) => {
            const url = request.url || '';
            // 1. Block ALL non-HTTP(S) custom app schemes (linkedin://, itms-apps://, intent://, etc.)
            //    even inside hidden subframes so iOS can NEVER jump out to the native LinkedIn app
            if (!/^(https?|about|blob|data):/i.test(url)) {
              debugLog('webview.blockScheme', url.slice(0, 120));
              return false;
            }
            // 2. Block App Store and LinkedIn "Open in App" trampoline URLs in any frame
            if (
              /^https?:\/\/(apps|itunes)\.apple\.com\//i.test(url) ||
              /^https?:\/\/([a-z0-9-]+\.)?linkedin\.com\/(m\/app|app-download|mobile-app|get-app)/i.test(url)
            ) {
              debugLog('webview.blockAppLink', url.slice(0, 120));
              return false;
            }
            if (!request.isTopFrame) return true;

            // 3. iOS Universal Link Shield:
            //    When currently on an external ATS (e.g. Greenhouse), ANY web-initiated link/redirect
            //    back to linkedin.com triggers iOS Universal Links and launches the native LinkedIn app.
            //    Cancel it and load via native loadRequest (or drop accidental "Apply with LinkedIn" detours during batch).
            if (
              isTrustedLinkedInUrl(url) &&
              !isTrustedLinkedInUrl(currentUrlRef.current) &&
              request.navigationType !== 'other'
            ) {
              debugLog('webview', 'interceptUniversalLink', {
                url: url.slice(0, 140),
                navType: request.navigationType,
              });
              if (isRunning && !/\/jobs\/(view|search)/i.test(url)) {
                return false;
              }
              loadUrlNatively(url);
              return false;
            }

            if (isRunning) {
              if (isTrustedLinkedInUrl(url)) return true;
              if (settings.includeExternalJobs && /^https?:\/\//i.test(url)) {
                return true;
              }
              return false;
            }
            // Outside automated batch, allow HTTPS external career forms so 1-tap AI Form Fill works there too
            return /^https?:\/\//i.test(url);
          }}
          renderLoading={() => (
            <View style={styles.loaderOverlay}>
              <ActivityIndicator size="large" color="#059669" />
            </View>
          )}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  topPanel: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 8,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  externalSiteBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  externalSiteText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#1d4ed8',
    textAlign: 'right',
  },
  returnLinkedInButton: {
    backgroundColor: '#1d4ed8',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  returnLinkedInButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
  },
  returnActionHighlight: {
    backgroundColor: '#1d4ed8',
    borderColor: '#1d4ed8',
  },
  returnActionHighlightText: {
    color: '#ffffff',
    fontWeight: '700',
  },
  runningBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  runningTextWrap: {
    flex: 1,
    gap: 2,
  },
  runningJobTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#064e3b',
    textAlign: 'right',
  },
  runningText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#065f46',
    textAlign: 'right',
  },
  pausedBar: {
    gap: 8,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fcd34d',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  pausedTextWrap: {
    gap: 3,
  },
  pausedTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#92400e',
    textAlign: 'right',
  },
  pausedReason: {
    fontSize: 12,
    fontWeight: '600',
    color: '#78350f',
    textAlign: 'right',
    lineHeight: 17,
  },
  pausedActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'flex-end',
  },
  retryPausedButton: {
    backgroundColor: '#059669',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  retryPausedButtonText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  skipPausedButton: {
    backgroundColor: '#d97706',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  skipPausedButtonText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  stopSmallButton: {
    backgroundColor: '#be123c',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  stopSmallText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  actionButton: {
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#0f172a',
  },
  startButton: {
    backgroundColor: '#059669',
    borderColor: '#059669',
  },
  startButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
  },
  aiFillButton: {
    backgroundColor: '#0f172a',
    borderColor: '#0f172a',
  },
  aiFillButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
  },
  logoutButton: {
    borderColor: '#fecdd3',
    backgroundColor: '#fff1f2',
  },
  logoutButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#be123c',
  },
  webViewWrapper: {
    flex: 1,
  },
  loaderOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
