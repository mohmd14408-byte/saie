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
import { SessionStatusBar } from '@/components/SessionStatusBar';
import {
  detectSessionStateFromUrl,
  isTrustedLinkedInUrl,
  LINKEDIN_URLS,
} from '@/lib/linkedinSession';
import { useRunContext } from '@/lib/RunContext';

/**
 * LinkedIn WebView Screen:
 * - Persists user session natively via iOS WKWebView cookies (never stores passwords).
 * - Exposes a clean navigation + script-injection driver to RunContext for Easy Apply batches.
 * - Allows non-top-frame subframes (!request.isTopFrame) so captcha/security verification works.
 */
export default function LinkedInScreen() {
  const { t } = useTranslation();
  const webViewRef = useRef<WebView | null>(null);
  const [currentUrl, setCurrentUrl] = useState<string>(LINKEDIN_URLS.login);

  const {
    settings,
    sessionState,
    setSessionState,
    phase,
    statusMessage,
    countdownSeconds,
    registerWebViewDriver,
    handleWebViewMessage,
    handleWebViewLoadEnd,
    startBatch,
    stopBatch,
  } = useRunContext();

  const isRunning =
    phase === 'searching' ||
    phase === 'processing' ||
    phase === 'waiting_delay';

  const navigateOrReloadUrl = (targetUrl: string) => {
    setSessionState('loading');
    setCurrentUrl(targetUrl);
    webViewRef.current?.injectJavaScript(
      `window.location.href = ${JSON.stringify(targetUrl)}; true;`
    );
  };

  useEffect(() => {
    registerWebViewDriver({
      navigate: (url: string) => {
        setCurrentUrl(url);
        webViewRef.current?.injectJavaScript(
          `window.location.href = ${JSON.stringify(url)}; true;`
        );
      },
      inject: (script: string) => {
        webViewRef.current?.injectJavaScript(script);
      },
    });
    return () => registerWebViewDriver(null);
  }, [registerWebViewDriver]);

  const handleNavigationChange = (navState: WebViewNavigation) => {
    if (!navState.url) return;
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

  return (
    <View style={styles.screen}>
      {/* Compact Arabic Status + Action Toolbar */}
      <View style={styles.topPanel}>
        <SessionStatusBar state={sessionState} />

        {isRunning && (
          <View style={styles.runningBar}>
            <Text style={styles.runningText} numberOfLines={2}>
              {countdownSeconds > 0
                ? `انتظار عشوائي: ${countdownSeconds} ثانية — ${statusMessage}`
                : statusMessage || 'جاري تنفيذ الدفعة...'}
            </Text>
            <Pressable
              onPress={() => stopBatch()}
              style={styles.stopSmallButton}
            >
              <Text style={styles.stopSmallText}>إيقاف</Text>
            </Pressable>
          </View>
        )}

        <View style={styles.actionsRow}>
          {sessionState === 'authenticated' && !isRunning && (
            <Pressable
              onPress={startBatch}
              style={[styles.actionButton, styles.startButton]}
            >
              <Text style={styles.startButtonText}>
                {settings.dryRunMode ? 'ابدأ (تجربة)' : 'ابدأ التقديم'}
              </Text>
            </Pressable>
          )}

          <Pressable
            onPress={() => navigateOrReloadUrl(LINKEDIN_URLS.jobs)}
            style={styles.actionButton}
          >
            <Text style={styles.actionButtonText}>
              {t('linkedin.jobsHome')}
            </Text>
          </Pressable>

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

      {/* Persistent Native iOS WKWebView */}
      <View style={styles.webViewWrapper}>
        <WebView
          ref={webViewRef}
          source={{ uri: currentUrl }}
          sharedCookiesEnabled={true}
          thirdPartyCookiesEnabled={true}
          domStorageEnabled={true}
          incognito={false}
          allowsBackForwardNavigationGestures={true}
          startInLoadingState={true}
          onNavigationStateChange={handleNavigationChange}
          onLoadEnd={(event) => {
            if (event.nativeEvent?.url) {
              handleWebViewLoadEnd(event.nativeEvent.url);
            }
          }}
          onMessage={(event) => {
            if (event.nativeEvent?.data) {
              handleWebViewMessage(event.nativeEvent.data);
            }
          }}
          onShouldStartLoadWithRequest={(request) => {
            if (!request.isTopFrame) return true;
            return isTrustedLinkedInUrl(request.url);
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
  runningText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#065f46',
    textAlign: 'right',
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
