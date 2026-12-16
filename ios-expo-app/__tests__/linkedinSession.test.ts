jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

import { resolveKnownProfileField } from '@/lib/formAgentClient';
import {
  buildClickCardIndexScript,
  buildExtractJobsScript,
  buildFillCurrentPageFormScript,
  buildLinkedInEasyApplySearchUrl,
  buildPageProbeScript,
  buildProcessCurrentJobScript,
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

describe('apply script, AI Form Agent & settings helpers', () => {
  it('builds Easy Apply and All Jobs search URLs properly', () => {
    const easyUrl = buildLinkedInEasyApplySearchUrl('HR Assistant', 'Riyadh', true);
    expect(easyUrl).toContain('f_AL=true');
    expect(easyUrl).toContain('keywords=HR+Assistant');
    expect(easyUrl).toContain('location=Riyadh');

    const allUrl = buildLinkedInEasyApplySearchUrl('HR Assistant', 'Riyadh', false);
    expect(allUrl).not.toContain('f_AL=true');
  });

  it('generates syntactically valid injected WebView scripts including AI Form Agent bridge', () => {
    const extractJs = buildExtractJobsScript('الرياض');
    const clickJs = buildClickCardIndexScript(0);
    const probeJs = buildPageProbeScript('nav_1', '123456');
    const processJs = buildProcessCurrentJobScript({
      runId: 'run_test_1',
      dryRun: false,
      aiFormAgentEnabled: true,
      excludedKeywords: ['Senior', 'مبيعات'],
      knownTitle: 'HR Specialist',
      knownCompany: '700apps',
    });
    const fillPageJs = buildFillCurrentPageFormScript();

    expect(() => new Function(extractJs)).not.toThrow();
    expect(() => new Function(clickJs)).not.toThrow();
    expect(() => new Function(probeJs)).not.toThrow();
    expect(() => new Function(processJs)).not.toThrow();
    expect(() => new Function(fillPageJs)).not.toThrow();
    expect(processJs).toContain('FORM_QUESTIONS_REQUEST');
    expect(processJs).toContain('التقدم السهل');
    expect(fillPageJs).toContain('PAGE_FORM_FILLED');
  });

  it('resolves known factual profile questions safely and blocks sensitive ID fields', () => {
    const yearsAns = resolveKnownProfileField(
      {
        id: 'f1',
        kind: 'number',
        label: 'How many years of HR experience do you have?',
        required: true,
      },
      DEFAULT_SETTINGS
    );
    expect(yearsAns?.canAnswer).toBe(true);
    expect(yearsAns?.value).toBe('2');

    const idAns = resolveKnownProfileField(
      {
        id: 'f2',
        kind: 'text',
        label: 'National ID / رقم الهوية الوطنية',
        required: true,
      },
      DEFAULT_SETTINGS
    );
    expect(idAns?.canAnswer).toBe(false);

    const openEnded = resolveKnownProfileField(
      {
        id: 'f3',
        kind: 'textarea',
        label: 'Why do you want to join ZenHR?',
        required: true,
      },
      DEFAULT_SETTINGS
    );
    expect(openEnded).toBeNull();
  });

  it('keeps random delay strictly between 30 and 90 seconds', () => {
    for (let i = 0; i < 30; i++) {
      const sec = pickRandomDelaySeconds(30, 90);
      expect(sec).toBeGreaterThanOrEqual(30);
      expect(sec).toBeLessThanOrEqual(90);
    }
  });

  it('defaults settings to dryRunMode=true, aiFormAgentEnabled=true, and dailyLimit=12', () => {
    expect(DEFAULT_SETTINGS.dryRunMode).toBe(true);
    expect(DEFAULT_SETTINGS.aiFormAgentEnabled).toBe(true);
    expect(DEFAULT_SETTINGS.dailyLimit).toBe(12);
    expect(settingsSchema.safeParse(DEFAULT_SETTINGS).success).toBe(true);
    expect(parseExcludedKeywords('تمهير، Intern, Senior')).toEqual([
      'تمهير',
      'Intern',
      'Senior',
    ]);
  });
});
