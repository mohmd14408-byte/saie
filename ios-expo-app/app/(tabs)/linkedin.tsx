import React, { useRef, useState } from 'react';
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
  type LinkedInSessionState,
} from '@/lib/linkedinSession';

/**
 * Step 1 LinkedIn Login WebView:
 * - User signs in directly inside iOS WKWebView.
 * - Session cookies persist natively via sharedCookiesEnabled + incognito={false}.
 * - Passwords are NEVER captured, logged, or stored anywhere in the app.
 */
export default function LinkedInScreen() {
  const { t } = useTranslation();
  const webViewRef = useRef<WebView | null>(null);
  const [currentUrl, setCurrentUrl] = useState<string>(LINKEDIN_URLS.login);
  const [sessionState, setSessionState] =
    useState<LinkedInSessionState>('loading');

  const handleNavigationChange = (navState: WebViewNavigation) => {
    if (!navState.url) return;
    if (navState.loading) {
      setSessionState('loading');
      return;
    }
    setSessionState(detectSessionStateFromUrl(navState.url));
  };

  /**
   * Navigates to and reloads the target URL inside the active WebView even if
   * the WebView is already on that same URL.
   */
  const navigateOrReloadUrl = (targetUrl: string) => {
    setSessionState('loading');
    setCurrentUrl(targetUrl);
    webViewRef.current?.injectJavaScript(
      `window.location.href = ${JSON.stringify(targetUrl)}; true;`
    );
  };

  return (
    <View style={styles.screen}>
      {/* Compact Arabic Status + Action Toolbar */}
      <View style={styles.topPanel}>
        <SessionStatusBar state={sessionState} />

        <Text style={styles.privacyNote}>{t('linkedin.privacyNote')}</Text>

        <View style={styles.actionsRow}>
          <Pressable
            onPress={() => webViewRef.current?.reload()}
            style={styles.actionButton}
          >
            <Text style={styles.actionButtonText}>{t('linkedin.reload')}</Text>
          </Pressable>

          <Pressable
            onPress={() => navigateOrReloadUrl(LINKEDIN_URLS.jobs)}
            style={styles.actionButton}
          >
            <Text style={styles.actionButtonText}>
              {t('linkedin.jobsHome')}
            </Text>
          </Pressable>

          {sessionState === 'authenticated' && (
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
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 8,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  privacyNote: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'right',
    lineHeight: 18,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  actionButton: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0f172a',
  },
  logoutButton: {
    borderColor: '#fecdd3',
    backgroundColor: '#fff1f2',
  },
  logoutButtonText: {
    fontSize: 13,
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
