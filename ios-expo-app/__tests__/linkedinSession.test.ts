import {
  detectSessionStateFromUrl,
  isTrustedLinkedInUrl,
} from '@/lib/linkedinSession';

describe('linkedinSession helpers', () => {
  it('accepts official HTTPS LinkedIn domains only', () => {
    expect(isTrustedLinkedInUrl('https://www.linkedin.com/login/ar')).toBe(true);
    expect(isTrustedLinkedInUrl('https://m.linkedin.com/jobs/')).toBe(true);
    expect(isTrustedLinkedInUrl('http://www.linkedin.com/login')).toBe(false);
    expect(isTrustedLinkedInUrl('https://evil-linkedin.com/login')).toBe(false);
  });

  it('detects authenticated, logged_out, security_challenge, and unknown states from URL', () => {
    expect(detectSessionStateFromUrl('https://www.linkedin.com/feed/')).toBe(
      'authenticated'
    );
    expect(detectSessionStateFromUrl('https://www.linkedin.com/login')).toBe(
      'logged_out'
    );
    expect(
      detectSessionStateFromUrl(
        'https://www.linkedin.com/checkpoint/challenge/1234'
      )
    ).toBe('security_challenge');
    expect(
      detectSessionStateFromUrl('https://www.linkedin.com/legal/privacy-policy')
    ).toBe('unknown');
  });
});
