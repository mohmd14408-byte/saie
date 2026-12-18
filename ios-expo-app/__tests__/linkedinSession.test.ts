jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

import {
  normalizeAgentEndpoint,
  resolveKnownProfileField,
  resolveOfflineCvFallback,
} from '@/lib/formAgentClient';
import {
  buildActiveFormProbeScript,
  buildAutoFillExternalCareerScript,
  buildClickCardIndexScript,
  buildConfirmSubmittedScript,
  buildExtractJobsScript,
  buildFillCurrentPageFormScript,
  buildLinkedInEasyApplySearchUrl,
  buildPageProbeScript,
  buildProcessCurrentJobScript,
  cleanJobTitle,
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

  it('cleans verified badges and duplicated text from job titles', () => {
    expect(
      cleanJobTitle(
        'Human Resources Manager (وظيفة تم التحقق منها) Human Resources Manager'
      )
    ).toBe('Human Resources Manager');
    expect(cleanJobTitle('HR ManagerHR Manager')).toBe('HR Manager');
    expect(
      cleanJobTitle(
        'People Operations Specialist – KSAPeople Operations Specialist – KSA'
      )
    ).toBe('People Operations Specialist – KSA');
    expect(
      cleanJobTitle('مدير موارد بشرية (وظيفة تم التحقق منها) مدير موارد بشرية')
    ).toBe('مدير موارد بشرية');
    expect(cleanJobTitle('HR Coordinator (وظيفة تم التحقق منها)')).toBe(
      'HR Coordinator'
    );
    expect(cleanJobTitle('HR Coordinator')).toBe('HR Coordinator');
  });

  it('generates syntactically valid injected WebView scripts with /jobs/view/ guard and Easy Apply checked before applied marker', () => {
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
    expect(processJs).toContain("indexOf('/jobs/view/') === -1");
    expect(processJs).toContain('/offsite|external/i.test(href)');
    expect(extractJs).toContain('EASY_APPLY_ONLY');
    expect(fillPageJs).toContain('PAGE_FORM_FILLED');

    // Detection loop must check findEasyApply() BEFORE findAppliedMarker()
    const loopStart = processJs.indexOf('for (var w = 0; w < 18; w++)');
    const loopSlice = processJs.slice(loopStart, loopStart + 1200);
    const easyIdx = loopSlice.indexOf('findEasyApply()');
    const appliedIdx = loopSlice.indexOf('findAppliedMarker()');
    expect(easyIdx).toBeGreaterThan(-1);
    expect(appliedIdx).toBeGreaterThan(-1);
    expect(easyIdx).toBeLessThan(appliedIdx);
  });

  it('resolves known factual profile questions safely and blocks sensitive ID fields', () => {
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

  it('uses yearsOfExperience only for total general experience and never guesses for a named skill, tool, or field', () => {
    const totalEn = resolveKnownProfileField(
      {
        id: 'exp1',
        kind: 'number',
        label: 'How many years of total work experience do you have?',
        required: true,
      },
      DEFAULT_SETTINGS
    );
    expect(totalEn).toEqual({ id: 'exp1', canAnswer: true, value: '2' });

    const totalAr = resolveKnownProfileField(
      {
        id: 'exp2',
        kind: 'number',
        label: 'إجمالي سنوات الخبرة العملية؟',
        required: true,
      },
      DEFAULT_SETTINGS
    );
    expect(totalAr).toEqual({ id: 'exp2', canAnswer: true, value: '2' });

    const skillSap = resolveKnownProfileField(
      {
        id: 'exp3',
        kind: 'number',
        label: 'How many years of work experience do you have with SAP?',
        required: true,
      },
      DEFAULT_SETTINGS
    );
    expect(skillSap).toBeNull();

    const fieldHr = resolveKnownProfileField(
      {
        id: 'exp4',
        kind: 'number',
        label: 'How many years of HR experience do you have?',
        required: true,
      },
      DEFAULT_SETTINGS
    );
    expect(fieldHr).toBeNull();

    const toolExcelAr = resolveKnownProfileField(
      {
        id: 'exp5',
        kind: 'number',
        label: 'كم سنة خبرة لديك في برنامج Excel؟',
        required: true,
      },
      DEFAULT_SETTINGS
    );
    expect(toolExcelAr).toBeNull();
  });

  it('answers degree questions locally only for Bachelor’s and never for Master’s, PhD, or diploma', () => {
    const bachelorYesNo = resolveKnownProfileField(
      {
        id: 'deg1',
        kind: 'radio',
        label: "Have you completed the following level of education: Bachelor's Degree?",
        required: true,
        options: ['Yes', 'No'],
      },
      DEFAULT_SETTINGS
    );
    expect(bachelorYesNo).toEqual({ id: 'deg1', canAnswer: true, value: 'Yes' });

    const bachelorAr = resolveKnownProfileField(
      {
        id: 'deg2',
        kind: 'radio',
        label: 'هل تحمل درجة البكالوريوس؟',
        required: true,
        options: ['نعم', 'لا'],
      },
      DEFAULT_SETTINGS
    );
    expect(bachelorAr).toEqual({ id: 'deg2', canAnswer: true, value: 'نعم' });

    const degreeSelect = resolveKnownProfileField(
      {
        id: 'deg3',
        kind: 'select',
        label: 'Highest Degree',
        required: true,
        options: ['Diploma', "Bachelor's Degree", "Master's Degree"],
      },
      DEFAULT_SETTINGS
    );
    expect(degreeSelect).toEqual({
      id: 'deg3',
      canAnswer: true,
      value: "Bachelor's Degree",
    });

    const masterQ = resolveKnownProfileField(
      {
        id: 'deg4',
        kind: 'radio',
        label: "Have you completed the following level of education: Master's Degree?",
        required: true,
        options: ['Yes', 'No'],
      },
      DEFAULT_SETTINGS
    );
    expect(masterQ).toBeNull();

    const phdQ = resolveKnownProfileField(
      {
        id: 'deg5',
        kind: 'radio',
        label: 'Do you hold a PhD or Doctorate degree?',
        required: true,
        options: ['Yes', 'No'],
      },
      DEFAULT_SETTINGS
    );
    expect(phdQ).toBeNull();

    const diplomaQ = resolveKnownProfileField(
      {
        id: 'deg6',
        kind: 'radio',
        label: 'هل تحمل شهادة دبلوم في الموارد البشرية؟',
        required: true,
        options: ['نعم', 'لا'],
      },
      DEFAULT_SETTINGS
    );
    expect(diplomaQ).toBeNull();
  });

  it('uses expectedSalarySar only for expected salary and never for current salary', () => {
    const expectedEn = resolveKnownProfileField(
      {
        id: 'sal1',
        kind: 'number',
        label: 'What is your expected salary (SAR)?',
        required: true,
      },
      DEFAULT_SETTINGS
    );
    expect(expectedEn).toEqual({ id: 'sal1', canAnswer: true, value: '7000' });

    const expectedAr = resolveKnownProfileField(
      {
        id: 'sal2',
        kind: 'text',
        label: 'الراتب المتوقع',
        required: true,
      },
      DEFAULT_SETTINGS
    );
    expect(expectedAr).toEqual({ id: 'sal2', canAnswer: true, value: '7000' });

    const currentEn = resolveKnownProfileField(
      {
        id: 'sal3',
        kind: 'number',
        label: 'What is your current salary?',
        required: true,
      },
      DEFAULT_SETTINGS
    );
    expect(currentEn).toMatchObject({ canAnswer: false, value: '' });

    const currentAr = resolveKnownProfileField(
      {
        id: 'sal4',
        kind: 'number',
        label: 'الراتب الحالي',
        required: true,
      },
      DEFAULT_SETTINGS
    );
    expect(currentAr).toMatchObject({ canAnswer: false, value: '' });

    const ambiguousSalary = resolveKnownProfileField(
      {
        id: 'sal5',
        kind: 'number',
        label: 'Salary',
        required: true,
      },
      DEFAULT_SETTINGS
    );
    expect(ambiguousSalary).toBeNull();
  });

  it('fills LinkedIn URL, GitHub URL, and referral source when configured, and keeps missing LinkedIn URLs out of generated answers', () => {
    const withLinks = {
      ...DEFAULT_SETTINGS,
      linkedinUrl: 'https://www.linkedin.com/in/mohammed-albahlal',
      githubUrl: 'https://github.com/mohammed-hr',
    };

    expect(
      resolveKnownProfileField(
        { id: 'li1', kind: 'text', label: 'LinkedIn', required: false },
        withLinks
      )
    ).toEqual({
      id: 'li1',
      canAnswer: true,
      value: 'https://www.linkedin.com/in/mohammed-albahlal',
    });

    expect(
      resolveKnownProfileField(
        { id: 'gh1', kind: 'text', label: 'GitHub', required: false },
        withLinks
      )
    ).toEqual({
      id: 'gh1',
      canAnswer: true,
      value: 'https://github.com/mohammed-hr',
    });

    expect(
      resolveKnownProfileField(
        { id: 'li_empty', kind: 'text', label: 'LinkedIn', required: false },
        DEFAULT_SETTINGS
      )
    ).toMatchObject({ canAnswer: false, value: '' });

    expect(
      resolveKnownProfileField(
        {
          id: 'src1',
          kind: 'select',
          label: 'How did you hear about this position?',
          required: true,
          options: ['Company Website', 'LinkedIn', 'Referral'],
        },
        withLinks
      )
    ).toEqual({
      id: 'src1',
      canAnswer: true,
      value: 'LinkedIn',
    });
  });

  it('normalizes bare published URLs to /api/ai/form-agent and resolves First/Last/Full name variations', () => {
    expect(normalizeAgentEndpoint('https://my-app-123.run.app')).toBe(
      'https://my-app-123.run.app/api/ai/form-agent'
    );
    expect(normalizeAgentEndpoint('https://my-app-123.run.app/')).toBe(
      'https://my-app-123.run.app/api/ai/form-agent'
    );
    expect(
      normalizeAgentEndpoint('https://my-app-123.run.app/api/ai/form-agent')
    ).toBe('https://my-app-123.run.app/api/ai/form-agent');

    const customNameSettings = {
      ...DEFAULT_SETTINGS,
      firstName: 'Mohammed',
      lastName: 'Albahlal',
    };
    expect(
      resolveKnownProfileField(
        { id: 'n1', kind: 'text', label: 'First name*', required: true },
        customNameSettings
      )
    ).toEqual({ id: 'n1', canAnswer: true, value: 'Mohammed' });

    expect(
      resolveKnownProfileField(
        { id: 'n2', kind: 'text', label: 'Last name *', required: true },
        customNameSettings
      )
    ).toEqual({ id: 'n2', canAnswer: true, value: 'Albahlal' });

    expect(
      resolveKnownProfileField(
        { id: 'n3', kind: 'text', label: 'الاسم الاول*', required: true },
        customNameSettings
      )
    ).toEqual({ id: 'n3', canAnswer: true, value: 'Mohammed' });

    expect(
      resolveKnownProfileField(
        { id: 'n4', kind: 'text', label: 'الاسم الاخير', required: true },
        customNameSettings
      )
    ).toEqual({ id: 'n4', canAnswer: true, value: 'Albahlal' });

    expect(
      resolveKnownProfileField(
        { id: 'n5', kind: 'text', label: 'Full name*', required: true },
        customNameSettings
      )
    ).toEqual({ id: 'n5', canAnswer: true, value: 'Mohammed Albahlal' });
  });

  it('uses humanTap single-click touch cascade, no manual prompts, pageContext, and combobox handling in injected scripts', () => {
    const processJs = buildProcessCurrentJobScript({
      runId: 'run_human_1',
      dryRun: true,
      aiFormAgentEnabled: true,
      manualTapToAvoidCaptcha: true,
      excludedKeywords: [],
    });
    const fillJs = buildFillCurrentPageFormScript();

    expect(processJs).toContain('async function humanTap');
    expect(processJs).not.toContain('var MANUAL_TAP = true');
    expect(processJs).not.toContain('showTapPrompt');
    expect(processJs).toContain('extractPageContext');
    expect(processJs).toContain("kind: 'combobox'");
    expect(processJs).not.toContain('clickSafely');
    expect(fillJs).toContain('async function humanTap');
    expect(fillJs).toContain('extractPageContext');
  });

  it('keeps random delay strictly between 30 and 90 seconds', () => {
    for (let i = 0; i < 30; i++) {
      const sec = pickRandomDelaySeconds(30, 90);
      expect(sec).toBeGreaterThanOrEqual(30);
      expect(sec).toBeLessThanOrEqual(90);
    }
  });

  it('defaults settings to dryRunMode=true, aiFormAgentEnabled=true, manualTapToAvoidCaptcha=false, includeExternalJobs=true, and dailyLimit=12', () => {
    expect(DEFAULT_SETTINGS.dryRunMode).toBe(true);
    expect(DEFAULT_SETTINGS.aiFormAgentEnabled).toBe(true);
    expect(DEFAULT_SETTINGS.manualTapToAvoidCaptcha).toBe(false);
    expect(DEFAULT_SETTINGS.includeExternalJobs).toBe(true);
    expect(DEFAULT_SETTINGS.firstName).toBe('Mohammed');
    expect(DEFAULT_SETTINGS.lastName).toBe('Albahlal');
    expect(DEFAULT_SETTINGS.aiAgentUrl).toBe('');
    expect(DEFAULT_SETTINGS.dailyLimit).toBe(12);
    expect(DEFAULT_SETTINGS.linkedinUrl).toBe('');
    expect(DEFAULT_SETTINGS.githubUrl).toBe('');
    expect(DEFAULT_SETTINGS.extraNotes).toBe('');
    expect(settingsSchema.safeParse(DEFAULT_SETTINGS).success).toBe(true);
    expect(parseExcludedKeywords('تمهير، Intern, Senior')).toEqual([
      'تمهير',
      'Intern',
      'Senior',
    ]);
  });
});

describe('captcha detection, human-like tap, and field scanning', () => {
  it('humanTap contains full event cascade', () => {
    const js = buildProcessCurrentJobScript({
      runId: 'run_human_cascade',
      dryRun: false,
      aiFormAgentEnabled: true,
      manualTapToAvoidCaptcha: false,
      excludedKeywords: [],
    });
    expect(js).toContain("dispatchEvent(new TouchEvent('touchstart'");
    expect(js).toContain("dispatchEvent(new PointerEvent('pointerdown'");
    expect(js).toContain("dispatchEvent(new MouseEvent('mousedown'");
    expect(js).toContain("dispatchEvent(new MouseEvent('mouseover'");
    expect(js).toContain('el.focus(');
  });

  it('detects captcha and emits CAPTCHA_DETECTED', () => {
    const js = buildProcessCurrentJobScript({
      runId: 'run_captcha',
      dryRun: false,
      aiFormAgentEnabled: true,
      manualTapToAvoidCaptcha: false,
      excludedKeywords: [],
    });
    expect(js).toContain('function detectCaptcha()');
    expect(js).toContain('isVisibleCaptchaElement');
    expect(js).toContain('rect.width < 100 || rect.height < 100');
    expect(js).toContain("type: 'CAPTCHA_DETECTED'");
    expect(js).toContain('recaptcha');
    expect(js).toContain('hcaptcha');
  });

  it('warmup dispatches realistic scroll and mouse events', () => {
    const js = buildProcessCurrentJobScript({
      runId: 'run_warmup',
      dryRun: false,
      aiFormAgentEnabled: true,
      manualTapToAvoidCaptcha: false,
      excludedKeywords: [],
    });
    expect(js).toContain('warmupHumanBehavior');
    expect(js).toContain('window.scrollBy');
    expect(js).toContain("dispatchEvent(new MouseEvent('mousemove'");
    expect(js).toContain('__SAI_WARMED_UP__');
  });

  it('random delay is strictly between 45 and 120 seconds', () => {
    for (let i = 0; i < 50; i++) {
      const sec = pickRandomDelaySeconds(45, 120);
      expect(sec).toBeGreaterThanOrEqual(45);
      expect(sec).toBeLessThanOrEqual(120);
    }
  });

  it('fill script scans contenteditable, combobox, and textbox roles', () => {
    const js = buildFillCurrentPageFormScript();
    expect(js).toContain('contenteditable');
    expect(js).toContain('combobox');
    expect(js).toContain('textbox');
    expect(js).toContain('applyComboboxAnswer');
    expect(js).toContain('[role="option"]');
  });

  it('labelForControl reads aria-label, placeholder, name, and parent label', () => {
    const js = buildFillCurrentPageFormScript();
    expect(js).toContain('aria-label');
    expect(js).toContain('aria-labelledby');
    expect(js).toContain('placeholder');
    expect(js).toContain('previousElementSibling');
  });

  it('humanTap bridges native TouchSynth taps via NATIVE_TAP_REQUEST before JS fallback', () => {
    const js = buildProcessCurrentJobScript({
      runId: 'run_native_tap',
      dryRun: false,
      aiFormAgentEnabled: true,
      manualTapToAvoidCaptcha: false,
      includeExternalJobs: true,
      excludedKeywords: [],
    });
    expect(js).toContain('function requestNativeTap');
    expect(js).toContain("type: 'NATIVE_TAP_REQUEST'");
    expect(js).toContain('__SAI_RESOLVE_NATIVE_TAP__');
    expect(js).toContain('tryNativeTapOnce');
    expect(js).toContain('__SAI_TAP_OFFSET__');
    expect(js).toContain('tap.fallback_js');
    expect(js).toContain('var ALLOW_EXTERNAL = true');
    expect(js).toContain('function findExternalApply()');
    expect(js).toContain('autoExternal: true');
  });

  it('generates valid external company career portal auto-fill script with login, file upload, Submit for apply, and post-submit confirmation guards', () => {
    const extJs = buildAutoFillExternalCareerScript({
      runId: 'ext_test_1',
      dryRun: false,
      aiFormAgentEnabled: true,
      knownTitle: 'HR Executive',
      knownCompany: 'IHG Hotels & Resorts',
      resolvedJobId: '4123456789',
    });
    const confirmJs = buildConfirmSubmittedScript();
    expect(() => new Function(extJs)).not.toThrow();
    expect(() => new Function(confirmJs)).not.toThrow();
    expect(extJs).toContain('function hasLoginWall()');
    expect(extJs).toContain('function hasRequiredEmptyFileUpload');
    expect(extJs).toContain('function hasSuccessConfirmation()');
    expect(extJs).toContain('function pickBestFormContainer()');
    expect(extJs).toContain('submit for apply');
    expect(extJs).toContain('with linkedin');
    expect(extJs).toContain("type: 'NATIVE_TAP_REQUEST'");
    expect(extJs).toContain("type: 'CAPTCHA_DETECTED'");
    expect(extJs).toContain('apply manually');
    expect(confirmJs).toContain('thanks for applying');
    expect(confirmJs).toContain('JOB_APPLIED');
  });

  it('resolves Country and Location (City) comboboxes and provides truthful CV-grounded offline fallback for motivation and fit questions', () => {
    expect(
      resolveKnownProfileField(
        { id: 'c1', kind: 'combobox', label: 'Country *', required: true },
        DEFAULT_SETTINGS
      )
    ).toEqual({ id: 'c1', canAnswer: true, value: 'Saudi Arabia' });

    expect(
      resolveKnownProfileField(
        { id: 'c2', kind: 'combobox', label: 'Location (City) *', required: true },
        DEFAULT_SETTINGS
      )
    ).toEqual({ id: 'c2', canAnswer: true, value: 'Riyadh, Saudi Arabia' });

    const mot = resolveOfflineCvFallback(
      { id: 'q1', kind: 'textarea', label: 'Why motivates you to join Tamara? *', required: true },
      'People Business Partner',
      'Tamara'
    );
    expect(mot?.canAnswer).toBe(true);
    expect(mot?.value).toContain('Tamara');
    expect(mot?.value).toContain('Human Resources');

    const fit = resolveOfflineCvFallback(
      { id: 'q2', kind: 'textarea', label: 'Why would you be a good fit for this role? *', required: true },
      'People Business Partner',
      'Tamara'
    );
    expect(fit?.canAnswer).toBe(true);
    expect(fit?.value).toContain('Majmaah University');
    expect(fit?.value).toContain('CIPD Level 3');
  });

  it('recognizes Quick Apply (التقديم السريع), standalone Yes/No radios, toggle pairs, and unavailable OTP reporting in injected scripts', () => {
    const extractJs = buildExtractJobsScript('الرياض', true);
    const processJs = buildProcessCurrentJobScript({
      runId: 'run_quick_otp',
      dryRun: false,
      aiFormAgentEnabled: true,
      includeExternalJobs: true,
      excludedKeywords: [],
    });
    const extJs = buildAutoFillExternalCareerScript({
      runId: 'ext_quick_otp',
      dryRun: false,
      aiFormAgentEnabled: true,
      knownTitle: 'HR Specialist',
      knownCompany: 'Tamara',
    });

    expect(() => new Function(extractJs)).not.toThrow();
    expect(() => new Function(processJs)).not.toThrow();
    expect(() => new Function(extJs)).not.toThrow();

    expect(extractJs).toContain('التقديم السريع');
    expect(processJs).toContain('التقديم السريع');
    expect(processJs).toContain('data-sai-radio-group');
    expect(processJs).toContain('data-sai-toggle-group');
    expect(processJs).toContain('function rejectMissingOtp');
    expect(processJs).toContain('one-time-code');
    expect(processJs).toContain("type: 'OTP_REQUIRED'");
    expect(processJs).not.toContain("type: 'OTP_FILLED'");
    expect(extJs).toContain('rejectMissingOtp');
  });

  it('answers CV-grounded education, employer, and Yes/No screening questions truthfully even when not in Settings', () => {
    expect(
      resolveKnownProfileField(
        { id: 'u1', kind: 'text', label: 'University / School', required: true },
        DEFAULT_SETTINGS
      )
    ).toEqual({ id: 'u1', canAnswer: true, value: 'Majmaah University' });

    expect(
      resolveKnownProfileField(
        { id: 'm1', kind: 'text', label: 'Field of study / Major', required: true },
        DEFAULT_SETTINGS
      )
    ).toEqual({ id: 'm1', canAnswer: true, value: 'Human Resources' });

    expect(
      resolveKnownProfileField(
        { id: 'g1', kind: 'number', label: 'Graduation Year', required: true },
        DEFAULT_SETTINGS
      )
    ).toEqual({ id: 'g1', canAnswer: true, value: '2023' });

    expect(
      resolveKnownProfileField(
        {
          id: 'yn1',
          kind: 'radio',
          label: 'Do you have experience in HR operations and recruitment?',
          required: true,
          options: ['Yes', 'No'],
        },
        DEFAULT_SETTINGS
      )
    ).toEqual({ id: 'yn1', canAnswer: true, value: 'Yes' });

    expect(
      resolveKnownProfileField(
        {
          id: 'yn2',
          kind: 'radio',
          label: 'Have you previously worked for this company?',
          required: true,
          options: ['Yes', 'No'],
        },
        DEFAULT_SETTINGS
      )
    ).toEqual({ id: 'yn2', canAnswer: true, value: 'No' });

    expect(
      resolveKnownProfileField(
        {
          id: 'yn3',
          kind: 'radio',
          label: 'هل أنت مقيم في الرياض حالياً؟',
          required: true,
          options: ['نعم', 'لا'],
        },
        DEFAULT_SETTINGS
      )
    ).toEqual({ id: 'yn3', canAnswer: true, value: 'نعم' });

    expect(
      resolveOfflineCvFallback(
        {
          id: 'yn4',
          kind: 'radio',
          label: 'Do you hold a Master degree or 5+ years of SAP experience?',
          required: true,
          options: ['Yes', 'No'],
        },
        'HR Specialist',
        'Company'
      )
    ).toEqual({ id: 'yn4', canAnswer: true, value: 'No' });
  });

  it('includes Quick Apply main-header support, radio question extraction, Greenhouse OTP multi-div detection, and registration Submit retries', () => {
    const processJs = buildProcessCurrentJobScript({
      runId: 'run_v2_audit',
      dryRun: false,
      aiFormAgentEnabled: true,
      includeExternalJobs: true,
      excludedKeywords: [],
    });
    const extJs = buildAutoFillExternalCareerScript({
      runId: 'ext_v2_audit',
      dryRun: false,
      aiFormAgentEnabled: true,
      knownTitle: 'HR Specialist',
      knownCompany: 'Tamara',
    });

    expect(() => new Function(processJs)).not.toThrow();
    expect(() => new Function(extJs)).not.toThrow();

    // Quick Apply / Easy Apply not blocked by main [data-job-id] or toolbar
    expect(processJs).toContain('function isInsideJobListCard');
    expect(processJs).toContain('button.jobs-apply-button');
    expect(processJs).toContain('التقديم السريع');
    expect(processJs).toContain('التقديم الفوري');

    // Radio circle question extraction, unnamed groups, shadow DOM getRootNode, and React setter
    expect(processJs).toContain('function extractRadioGroupQuestion');
    expect(processJs).toContain('data-sai-aria-radio-group');
    expect(processJs).toContain('el.getRootNode');
    expect(processJs).toContain("getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'checked')");

    // Greenhouse React-Select async combobox polling + OTP/OTA multi-div + Verify button
    expect(processJs).toContain('select__control');
    expect(processJs).toContain('security[-_]?input');
    expect(processJs).toContain('ota');
    expect(processJs).toContain('rejectMissingOtp(container)');
    expect(processJs).not.toContain('otp.verify_click');

    // Guaranteed final Submit (including Registration submit, single click)
    expect(processJs).toContain('async function findEasySubmitButton');
    expect(processJs).toContain('submit registration');
    expect(processJs).toContain('تأكيد التسجيل');
    expect(processJs).toContain('submitTry <= 1');
    expect(extJs).toContain('async function findExtSubmitButton');
    expect(extJs).toContain('allowRegSubmit');
    expect(extJs).toContain('extSubTry <= 1');
  });

  it('handles Arabic hamza normalization, last job title, CIPD, and truthful CV fallback for Yes/No, years, and open-ended experience prompts', () => {
    expect(
      resolveKnownProfileField(
        { id: 'jt1', kind: 'text', label: 'Most recent job title', required: true },
        DEFAULT_SETTINGS
      )
    ).toEqual({ id: 'jt1', canAnswer: true, value: 'HR Assistant' });

    expect(
      resolveKnownProfileField(
        { id: 'cipd1', kind: 'text', label: 'Professional Certifications (CIPD)', required: false },
        DEFAULT_SETTINGS
      )?.value
    ).toContain('CIPD Level 3');

    // Arabic without hamza still matches cleanly
    expect(
      resolveKnownProfileField(
        { id: 'ar1', kind: 'text', label: 'البريد الالكتروني', required: true },
        { ...DEFAULT_SETTINGS, email: 'mohmd16666@gmail.com' }
      )
    ).toEqual({ id: 'ar1', canAnswer: true, value: 'mohmd16666@gmail.com' });

    // Offline CV fallback answers CV-supported Yes/No, skill years, and open-ended experience prompts truthfully
    expect(
      resolveOfflineCvFallback(
        { id: 'off1', kind: 'radio', label: 'هل لديك خبرة في التوظيف واكسل؟', required: true, options: ['نعم', 'لا'] },
        'HR Specialist',
        'Company'
      )
    ).toEqual({ id: 'off1', canAnswer: true, value: 'نعم' });

    expect(
      resolveOfflineCvFallback(
        { id: 'off2', kind: 'number', label: 'How many years of HR experience do you have?', required: true },
        'HR Specialist',
        'Company'
      )
    ).toEqual({ id: 'off2', canAnswer: true, value: '1' });

    expect(
      resolveOfflineCvFallback(
        { id: 'off3', kind: 'number', label: 'How many years of SAP experience do you have?', required: true },
        'HR Specialist',
        'Company'
      )
    ).toEqual({ id: 'off3', canAnswer: true, value: '0' });

    const expText = resolveOfflineCvFallback(
      { id: 'off4', kind: 'textarea', label: 'Describe your relevant HR experience and achievements', required: true },
      'HR Coordinator',
      'Tamara'
    );
    expect(expText?.canAnswer).toBe(true);
    expect(expText?.value).toContain('Amar Food Company');

    // Still refuses sensitive IDs and current salary even in offline fallback
    expect(
      resolveOfflineCvFallback(
        { id: 'off5', kind: 'number', label: 'What is your current salary?', required: true },
        'HR Coordinator',
        'Tamara'
      )
    ).toBeNull();
  });

  it('prevents WKWebView blank modal (zero smooth scroll, safe modal container scroll, blank check, question pacing) and never dismisses modal before Submit confirmation', () => {
    const processJs = buildProcessCurrentJobScript({
      runId: 'run_wkwebview_fix',
      dryRun: false,
      aiFormAgentEnabled: true,
      includeExternalJobs: true,
      excludedKeywords: [],
    });
    const extJs = buildAutoFillExternalCareerScript({
      runId: 'ext_wkwebview_fix',
      dryRun: false,
      aiFormAgentEnabled: true,
      knownTitle: 'HR Specialist',
      knownCompany: 'Tamara',
    });
    const fillJs = buildFillCurrentPageFormScript();
    const probeJs = buildActiveFormProbeScript('probe_1');

    expect(() => new Function(processJs)).not.toThrow();
    expect(() => new Function(extJs)).not.toThrow();
    expect(() => new Function(fillJs)).not.toThrow();
    expect(() => new Function(probeJs)).not.toThrow();

    // Zero behavior: 'smooth' anywhere in generated scripts
    expect(processJs).not.toMatch(/behavior\s*:\s*['"]smooth['"]/);
    expect(extJs).not.toMatch(/behavior\s*:\s*['"]smooth['"]/);
    expect(fillJs).not.toMatch(/behavior\s*:\s*['"]smooth['"]/);

    // Safe modal scrolling, blank modal repaint check, and 250-400ms pacing between questions
    expect(processJs).toContain('function getOpenEasyApplyModal()');
    expect(processJs).toContain('function findScrollableModalContainer');
    expect(processJs).toContain('async function scrollInsideModalSafely');
    expect(processJs).toContain('async function resetModalScrollAndCheckBlank');
    expect(processJs).toContain('async function paceBetweenQuestions');
    expect(processJs).toContain('confirmWait < 30');
    expect(processJs).toContain('await sleep(400)');

    // Active form watchdog probe script
    expect(probeJs).toContain("type: 'ACTIVE_FORM_PROBE'");
    expect(probeJs).toContain('hasOpenModal');
    expect(probeJs).toContain('hasActiveForm');

    // dismissModalSafely() must ONLY be invoked in DRY_RUN and post-confirmed Submit (2 call sites + 1 definition = 3 occurrences)
    const dismissMatches = processJs.match(/dismissModalSafely\(/g) || [];
    expect(dismissMatches.length).toBe(3);
  });
});

describe('pagination and post-submit confirmation', () => {
  it('keeps filters and sorts by newest when paging', () => {
    const query = new URL(buildLinkedInEasyApplySearchUrl('HR', 'Riyadh', true, 25)).searchParams;
    expect(query.get('start')).toBe('25');
    expect(query.get('sortBy')).toBe('DD');
    expect(query.get('f_AL')).toBe('true');
    expect(buildLinkedInEasyApplySearchUrl('HR', 'Riyadh', false)).not.toContain('start=');
  });
  it.each([
    ['Too Many Attempts. Try Again Later. Try again in 30 minutes.', 'RATE_LIMIT', 30],
    ['حاول مرة أخرى بعد ٤٥ دقيقة','RATE_LIMIT',45],
    ['We could not send your verification code','OTP_NOT_SENT',30],
    ['Service temporarily unavailable','SITE_BUSY',15],
    ['تم إرسال السيرة الذاتية','JOB_APPLIED',undefined],
  ] as const)('handles %s without pressing Continue', (text, result, minutes) => {
    const postMessage = jest.fn();
    const page = {body:{innerText:text},querySelector:()=>null};
    const run = new Function('window','document','location',buildConfirmSubmittedScript('check'));
    run({ReactNativeWebView:{postMessage}},page,{href:'https://example.test/jobs/123'});
    expect(postMessage).toHaveBeenCalledTimes(1);
    const message=JSON.parse(postMessage.mock.calls[0][0]);
    expect(message.errorCode || message.type).toBe(result);
    expect(message.minutes).toBe(minutes);
  });
});
