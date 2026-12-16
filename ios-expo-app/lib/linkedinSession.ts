export const LINKEDIN_URLS = {
  login: 'https://www.linkedin.com/login/ar',
  feed: 'https://www.linkedin.com/feed/',
  jobs: 'https://www.linkedin.com/jobs/',
  logout: 'https://www.linkedin.com/m/logout/',
} as const;

export type LinkedInSessionState =
  | 'loading'
  | 'logged_out'
  | 'authenticated'
  | 'security_challenge'
  | 'unknown';

const ALLOWED_LINKEDIN_HOSTS = [
  'linkedin.com',
  'www.linkedin.com',
  'm.linkedin.com',
];

/**
 * Validates that top-frame navigation stays strictly on official LinkedIn HTTPS domains.
 */
export function isTrustedLinkedInUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    return ALLOWED_LINKEDIN_HOSTS.some(
      (host) => parsed.hostname === host || parsed.hostname.endsWith(`.${host}`)
    );
  } catch {
    return false;
  }
}

/**
 * Detects session status purely from the current WebView URL without ever touching
 * form fields or reading passwords. Returns 'unknown' for unrecognized URLs.
 */
export function detectSessionStateFromUrl(rawUrl: string): LinkedInSessionState {
  const url = rawUrl.toLowerCase();

  if (
    url.includes('/checkpoint/') ||
    url.includes('/challenge/') ||
    url.includes('/security-verification') ||
    url.includes('captcha')
  ) {
    return 'security_challenge';
  }

  if (
    url.includes('/login') ||
    url.includes('/uas/login') ||
    url.includes('/signup') ||
    url.includes('/authwall')
  ) {
    return 'logged_out';
  }

  if (
    url.includes('/feed') ||
    url.includes('/jobs') ||
    url.includes('/notifications') ||
    url.includes('/mynetwork') ||
    url.includes('/in/') ||
    url.includes('/messaging') ||
    url.includes('/my-items') ||
    url.includes('/search/')
  ) {
    return 'authenticated';
  }

  return 'unknown';
}
