jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

import {
  buildLinkedInEasyApplySearchUrl,
  pickRandomDelaySeconds,
} from '@/lib/linkedinApplyScript';
import {
  detectSessionStateFromUrl,
  isTrustedLinkedInUrl,
} from '@/lib/linkedinSession';
import {
  DEFAULT_SETTINGS,
  parseExcludedKeywords,
  settingsSchema,
} from '@/lib/settingsStore';

describe('linkedinSession helpers', () => {
  it('accepts official HTTPS LinkedIn domains only', () => {
    expect(isTrustedLinkedInUrl('https://www.linkedin.com/login/ar')).toBe(true);
    expect(isTrustedLinkedInUrl('https://m.linkedin.com/jobs/')).toBe(true);
    expect(isTrustedLinkedInUrl('http://www.linkedin.com/login')).toBe(false);
    expect(isTrustedLinkedInUrl('https://evil-linkedin.com/login')).toBe(false);
  });

  it('detects authenticated (including notifications), logged_out, security_challenge, and unknown states', () => {
    expect(detectSessionStateFromUrl('https://www.linkedin.com/feed/')).toBe(
      'authenticated'
    );
    expect(
      detectSessionStateFromUrl('https://www.linkedin.com/notifications/')
    ).toBe('authenticated');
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

describe('apply script & settings helpers', () => {
  it('builds Easy Apply search URL with f_AL=true', () => {
    const url = buildLinkedInEasyApplySearchUrl('HR Assistant', 'Riyadh');
    expect(url).toContain('f_AL=true');
    expect(url).toContain('keywords=HR+Assistant');
    expect(url).toContain('location=Riyadh');
  });

  it('keeps random delay strictly between 30 and 90 seconds', () => {
    for (let i = 0; i < 30; i++) {
      const sec = pickRandomDelaySeconds(30, 90);
      expect(sec).toBeGreaterThanOrEqual(30);
      expect(sec).toBeLessThanOrEqual(90);
    }
  });

  it('defaults settings to dryRunMode=true and dailyLimit=12', () => {
    expect(DEFAULT_SETTINGS.dryRunMode).toBe(true);
    expect(DEFAULT_SETTINGS.dailyLimit).toBe(12);
    expect(settingsSchema.safeParse(DEFAULT_SETTINGS).success).toBe(true);
    expect(parseExcludedKeywords('تمهير، Intern, Senior')).toEqual([
      'تمهير',
      'Intern',
      'Senior',
    ]);
  });
});
