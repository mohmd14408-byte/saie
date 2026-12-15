import * as Sentry from '@sentry/react-native';

let initialized = false;

const URL_PATTERN = /https?:\/\/|linkedin\.com/i;

function containsUrl(value: unknown): boolean {
  if (typeof value === 'string') {
    return URL_PATTERN.test(value);
  }
  if (value && typeof value === 'object') {
    try {
      return URL_PATTERN.test(JSON.stringify(value));
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Initializes Sentry strictly from environment configuration (never hardcoded)
 * and strips any personally identifiable information and sensitive breadcrumbs
 * before events leave the device.
 */
export function initPrivacySafeSentry(): void {
  if (initialized) return;
  initialized = true;

  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN?.trim();
  if (!dsn) {
    return;
  }

  Sentry.init({
    dsn,
    sendDefaultPii: false,
    enableAutoSessionTracking: false,
    tracesSampleRate: 0,
    beforeBreadcrumb(breadcrumb) {
      if (breadcrumb.category === 'console') {
        return null;
      }
      if (
        breadcrumb.category === 'navigation' &&
        (containsUrl(breadcrumb.message) || containsUrl(breadcrumb.data))
      ) {
        return null;
      }
      return breadcrumb;
    },
    beforeSend(event) {
      if (event.user) {
        delete event.user;
      }
      if (event.request) {
        delete event.request.cookies;
        delete event.request.headers;
        delete event.request.data;
      }
      return event;
    },
  });
}
