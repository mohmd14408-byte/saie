import { debugLog } from '@/lib/debugLog';
import { FIXED_CV_SUMMARY } from '@/lib/cvProfile';
import type { AppSettings } from '@/lib/settingsStore';

export type FormFieldKind =
  | 'text'
  | 'number'
  | 'textarea'
  | 'select'
  | 'combobox'
  | 'radio'
  | 'checkbox';

export interface FormQuestionField {
  id: string;
  kind: FormFieldKind;
  label: string;
  required: boolean;
  options?: string[];
  sectionHeading?: string;
  errorText?: string;
}

export interface FormQuestionAnswer {
  id: string;
  canAnswer: boolean;
  value: string;
  skipReason?: string;
}

export interface FormAgentResult {
  answers: FormQuestionAnswer[];
  source: 'local' | 'gemini' | 'hybrid';
  errorNote?: string;
}

const DEFAULT_AGENT_ENDPOINT =
  'https://ais-pre-sov66eltiy4v5iw5bgfki3-916905084236.europe-west2.run.app/api/ai/form-agent';

/**
 * Accepts either a full endpoint (.../api/ai/form-agent) or just the published base URL
 * (https://my-app.run.app) and always returns a valid /api/ai/form-agent endpoint.
 */
export function normalizeAgentEndpoint(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || !/^https?:\/\/[a-z0-9.-]+/i.test(trimmed)) {
    return '';
  }
  const clean = trimmed.replace(/\/+$/, '');
  if (/\/api\/ai\/form-agent$/i.test(clean)) {
    return clean;
  }
  return `${clean}/api/ai/form-agent`;
}

export function getAiAgentEndpoint(settings?: Pick<AppSettings, 'aiAgentUrl'>): string {
  const fromSettings = normalizeAgentEndpoint(settings?.aiAgentUrl);
  if (fromSettings) return fromSettings;

  const fromEnv = normalizeAgentEndpoint(process.env.EXPO_PUBLIC_AI_AGENT_URL);
  if (fromEnv) return fromEnv;

  return DEFAULT_AGENT_ENDPOINT;
}

export async function testAiAgentConnection(
  customUrl?: string
): Promise<{ ok: boolean; endpoint: string; message: string }> {
  const endpoint = getAiAgentEndpoint(
    customUrl !== undefined ? { aiAgentUrl: customUrl } : undefined
  );
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        jobTitle: 'HR Specialist',
        company: 'Test Company',
        cvSummary: FIXED_CV_SUMMARY,
        fields: [
          {
            id: 'ping_1',
            kind: 'text',
            label: 'Why are you interested in HR roles?',
            required: true,
          },
        ],
      }),
    });
    const contentType = res.headers.get('content-type') || '';
    const text = await res.text();
    clearTimeout(timer);

    if (!res.ok || !contentType.includes('json')) {
      const previewHint = /\/\/ais-(pre|dev)-/.test(endpoint)
        ? ' (هذا رابط معاينة محمي بكوكيز — انشر التطبيق بـ Publish والصق الرابط العام هنا)'
        : '';
      return {
        ok: false,
        endpoint,
        message: `فشل الاتصال (${res.status} ${contentType.split(';')[0] || 'غير JSON'})${previewHint}`,
      };
    }

    const parsed = JSON.parse(text) as { answers?: FormQuestionAnswer[] };
    const answered = Array.isArray(parsed.answers) && parsed.answers.some((a) => a.canAnswer);
    return {
      ok: true,
      endpoint,
      message: answered
        ? 'متصل بالوكيل الذكي (Gemini) بنجاح — جاهز للإجابة على أي سؤال مفتوح!'
        : 'الخادم يستجيب بنجاح (JSON 200 OK).',
    };
  } catch (err) {
    return {
      ok: false,
      endpoint,
      message: `تعذر الوصول للخادم: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function pickMatchingOption(
  options: string[] | undefined,
  patterns: RegExp[]
): string | null {
  if (!options || options.length === 0) return null;
  for (const pat of patterns) {
    const found = options.find((opt) => pat.test(opt.trim()));
    if (found) return found;
  }
  return null;
}

/**
 * Fast, truthful, deterministic resolver for common HR/Saudi LinkedIn screening
 * questions directly grounded in the user's saved settings & fixed CV.
 * Returns null for open-ended or custom questions so Gemini handles them accurately.
 */
export function resolveKnownProfileField(
  field: FormQuestionField,
  settings: AppSettings
): FormQuestionAnswer | null {
  const lbl = field.label.toLowerCase();
  const opts = field.options ?? [];

  // Sensitive personal IDs not stored in app — never fabricate
  if (
    /national id|iqama|هوية وطنية|رقم الهوية|الإقامة|passport|جواز السفر|iban|آيبان|حساب بنكي|password|كلمة المرور/.test(
      lbl
    )
  ) {
    return {
      id: field.id,
      canAnswer: false,
      value: '',
      skipReason: `حقل شخصي حساس لا يُعبأ تلقائياً: ${field.label.slice(0, 60)}`,
    };
  }

  // Phone / Mobile
  if (/phone|mobile|الجوال|الهاتف|رقم التواصل/.test(lbl) && field.kind !== 'select') {
    if (settings.phone.trim()) {
      return { id: field.id, canAnswer: true, value: settings.phone.trim() };
    }
    return {
      id: field.id,
      canAnswer: false,
      value: '',
      skipReason: 'أضف رقم جوالك في الإعدادات (إجاباتي الثابتة) لتعبئته تلقائياً',
    };
  }

  // Email
  if (/email|البريد الإلكتروني|ايميل|إيميل/.test(lbl) && field.kind !== 'select') {
    if (settings.email.trim()) {
      return { id: field.id, canAnswer: true, value: settings.email.trim() };
    }
    return {
      id: field.id,
      canAnswer: false,
      value: '',
      skipReason: 'أضف بريدك الإلكتروني في الإعدادات (إجاباتي الثابتة)',
    };
  }

  // LinkedIn Profile URL
  if (
    /linkedin|لنكد\s*إن|لينكد\s*إن|لينكدإن|رابط\s+حساب/.test(lbl) &&
    !/github|جيت\s*هب|قيت\s*هب/.test(lbl) &&
    (field.kind === 'text' || field.kind === 'textarea')
  ) {
    if (settings.linkedinUrl.trim()) {
      return { id: field.id, canAnswer: true, value: settings.linkedinUrl.trim() };
    }
    return null;
  }

  // GitHub Profile / Portfolio URL
  if (
    /github|جيت\s*هب|قيت\s*هب|git\s*hub/.test(lbl) &&
    (field.kind === 'text' || field.kind === 'textarea')
  ) {
    if (settings.githubUrl.trim()) {
      return { id: field.id, canAnswer: true, value: settings.githubUrl.trim() };
    }
    return null;
  }

  // How did you hear about this role? (always LinkedIn when coming from LinkedIn)
  if (
    /how did you hear|where did you (?:hear|find|learn)|referral source|source of application|كيف سمعت|من أين عرفت|مصدر التقديم/.test(
      lbl
    )
  ) {
    if (field.kind === 'select' || field.kind === 'radio' || field.kind === 'combobox') {
      const matched = pickMatchingOption(opts, [/linkedin|لنكد|لينكد/i, /job board|social media|مواقع التوظيف/i]);
      if (matched) return { id: field.id, canAnswer: true, value: matched };
      if (field.kind === 'combobox') {
        return { id: field.id, canAnswer: true, value: 'LinkedIn' };
      }
      return null;
    }
    if (field.kind === 'text') {
      return { id: field.id, canAnswer: true, value: 'LinkedIn' };
    }
  }

  // Full name / First / Last name (handles asterisks, required markers, and Arabic with/without hamza)
  const cleanNameLbl = lbl
    .replace(/\((?:required|optional|إلزامي|اختياري)\)/gi, '')
    .replace(/[*؟?:.,]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const isArabicLabel = /[\u0600-\u06FF]/.test(field.label);
  const firstVal =
    settings.firstName.trim() || (isArabicLabel ? 'محمد' : 'Mohammed');
  const lastVal =
    settings.lastName.trim() || (isArabicLabel ? 'البهلال' : 'Albahlal');

  if (
    /^(full name|your name|applicant name|candidate name|name|الاسم الكامل|الاسم الثلاثي|الاسم الرباعي|الاسم بالكامل|الاسم)$/i.test(
      cleanNameLbl
    ) &&
    field.kind === 'text'
  ) {
    return {
      id: field.id,
      canAnswer: true,
      value: isArabicLabel
        ? (settings.firstName.trim() && settings.lastName.trim() && /[\u0600-\u06FF]/.test(settings.firstName)
            ? `${settings.firstName.trim()} ${settings.lastName.trim()}`
            : 'محمد موسى البهلال')
        : `${firstVal} ${lastVal}`.trim(),
    };
  }
  if (
    /(first\s*name|given\s*name|fname|الاسم\s+الأول|الاسم\s+الاول)/i.test(cleanNameLbl) &&
    field.kind === 'text'
  ) {
    return {
      id: field.id,
      canAnswer: true,
      value: firstVal,
    };
  }
  if (
    /(last\s*name|family\s*name|surname|lname|الاسم\s+الأخير|الاسم\s+الاخير|اسم\s+العائلة|اسم\s+العائله|اللقب)/i.test(
      cleanNameLbl
    ) &&
    field.kind === 'text'
  ) {
    return {
      id: field.id,
      canAnswer: true,
      value: lastVal,
    };
  }

  // Years of experience — ONLY for total/general experience; never guess for a named skill, tool, or field
  const normalizedExpLabel = lbl
    .replace(/\((?:required|optional|in years|بالسنوات|اختياري|إلزامي)\)/gi, ' ')
    .replace(/[?*؟:.,،()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const isGeneralTotalExperience =
    /^(?:how many\s+)?(?:total\s+|overall\s+|general\s+)?years?\s+of\s+(?:(?:total|overall|general|work|professional)\s+){0,2}experience(?:\s+do\s+you\s+have)?$/i.test(
      normalizedExpLabel
    ) ||
    /^(?:total|overall|general)\s+(?:work\s+|professional\s+)?experience(?:\s+in\s+years)?$/i.test(
      normalizedExpLabel
    ) ||
    /^(?:كم\s+)?(?:إجمالي\s+|اجمالي\s+|عدد\s+)?(?:سنوات|سنة|سنين)\s+(?:ال)?خبرة(?:\s+(?:العملية|المهنية|الكلية|العامة|الإجمالية|الاجمالية))?(?:\s+(?:لديك|عندك))?$/.test(
      normalizedExpLabel
    );

  if (isGeneralTotalExperience) {
    const yrs = settings.yearsOfExperience.replace(/[^\d]/g, '') || '2';
    if (field.kind === 'select' || field.kind === 'radio') {
      const matched = pickMatchingOption(opts, [
        new RegExp(`\\b${yrs}\\b`),
        /1\s*[-–to]+\s*3|1-2|2-3|أقل من 3|سنة|سنتين/i,
      ]);
      if (matched) return { id: field.id, canAnswer: true, value: matched };
      return null;
    }
    return { id: field.id, canAnswer: true, value: yrs };
  }

  // Expected salary — ONLY for expected/desired salary, NEVER current/previous salary
  const isCurrentOrPastSalary =
    /current|present|previous|last|existing|الحالي|الحالية|السابق|السابقة|الأخير/.test(
      lbl
    );
  const isExpectedSalary =
    /salary|الراتب|المرتب|compensation|pay/.test(lbl) &&
    /expected|expectation|desired|target|asking|required|المتوقع|المتوقعة|المطلوب|المطلوبة|المرغوب|توقعات/.test(
      lbl
    );
  if (isExpectedSalary && !isCurrentOrPastSalary) {
    const sal = settings.expectedSalarySar.replace(/[^\d]/g, '') || '7000';
    if (field.kind === 'number' || field.kind === 'text') {
      return { id: field.id, canAnswer: true, value: sal };
    }
    return null;
  }

  // Notice period / Availability
  if (/notice period|when can you start|immediately|فترة الإشعار|متى يمكنك|المباشرة|البدء/.test(lbl)) {
    if (field.kind === 'select' || field.kind === 'radio') {
      const matched = pickMatchingOption(opts, [
        /immediate|\bnow\b|^0(\s|$)|^yes|^نعم|فوري|مباشرة|فوراً/i,
      ]);
      if (matched) return { id: field.id, canAnswer: true, value: matched };
      return null;
    }
    return {
      id: field.id,
      canAnswer: true,
      value:
        field.kind === 'number'
          ? '0'
          : /[\u0600-\u06FF]/.test(field.label)
            ? settings.noticePeriod || 'فوري'
            : 'Immediate',
    };
  }

  // Country (Greenhouse/Lever/Workday Country dropdown or combobox)
  if (
    /\bcountry\b|country\/region|الدولة|البلد|بلد الإقامة/.test(lbl) &&
    !/nationality|الجنسية/.test(lbl)
  ) {
    if (field.kind === 'select' || field.kind === 'radio') {
      const matched = pickMatchingOption(opts, [
        /saudi arabia|المملكة العربية السعودية|السعودية|\bksa\b|\+966/i,
      ]);
      if (matched) return { id: field.id, canAnswer: true, value: matched };
    }
    if (field.kind === 'combobox') {
      const matched = pickMatchingOption(opts, [
        /saudi arabia|المملكة العربية السعودية|السعودية|\bksa\b|\+966/i,
      ]);
      return {
        id: field.id,
        canAnswer: true,
        value: matched || (isArabicLabel ? 'المملكة العربية السعودية' : 'Saudi Arabia'),
      };
    }
    if (field.kind === 'text') {
      return {
        id: field.id,
        canAnswer: true,
        value: isArabicLabel ? 'المملكة العربية السعودية' : 'Saudi Arabia',
      };
    }
  }

  // City / Location / Commute / Onsite (supports text, combobox autocomplete, and select)
  if (/city|location|المدينة|مقر السكن|أين تسكن|تعيش/.test(lbl)) {
    if (field.kind === 'select' || field.kind === 'radio') {
      const matched = pickMatchingOption(opts, [/riyadh|الرياض/i, /saudi|السعودية/i]);
      if (matched) return { id: field.id, canAnswer: true, value: matched };
    }
    if (field.kind === 'text' || field.kind === 'combobox') {
      return {
        id: field.id,
        canAnswer: true,
        value: isArabicLabel
          ? settings.city || 'الرياض'
          : 'Riyadh, Saudi Arabia',
      };
    }
  }

  // Saudi Nationality / Authorized to work in Saudi Arabia / Sponsorship
  if (/sponsorship|visa sponsorship|تحتاج.*كفالة|نقل كفالة/.test(lbl)) {
    if (field.kind === 'select' || field.kind === 'radio') {
      const matched = pickMatchingOption(opts, [/^no\b|^لا(\s|$|،)/i]);
      if (matched) return { id: field.id, canAnswer: true, value: matched };
    }
  }
  if (
    /saudi national|nationality|الجنسية|authorized to work|مصرّح لك بالعمل|سعودي/.test(
      lbl
    )
  ) {
    if (field.kind === 'select' || field.kind === 'radio') {
      const matched = pickMatchingOption(opts, [
        /saudi|سعودي|yes|نعم/i,
      ]);
      if (matched) return { id: field.id, canAnswer: true, value: matched };
      return null;
    }
    if (field.kind === 'text') {
      return {
        id: field.id,
        canAnswer: true,
        value: /[\u0600-\u06FF]/.test(field.label)
          ? settings.nationality || 'سعودي'
          : 'Saudi',
      };
    }
  }

  // Degree questions — ONLY for Bachelor's; never answer locally for Master's, PhD, or diploma
  const mentionsNonBachelorDegree =
    /master|mba|phd|ph\.d|doctorate|doctoral|diploma|ماجستير|دكتوراه|دبلوم/.test(
      lbl
    );
  if (!mentionsNonBachelorDegree) {
    if (/bachelor|بكالوريوس/.test(lbl)) {
      if (field.kind === 'select' || field.kind === 'radio') {
        const matched = pickMatchingOption(opts, [
          /^yes\b|^نعم(\s|$|،)|bachelor|بكالوريوس/i,
        ]);
        if (matched) return { id: field.id, canAnswer: true, value: matched };
      }
    } else if (/degree|education|مؤهل علمي|شهادة جامعية|الدرجة العلمية/.test(lbl)) {
      if (field.kind === 'select' || field.kind === 'radio') {
        const matched = pickMatchingOption(opts, [/bachelor|بكالوريوس/i]);
        if (matched) return { id: field.id, canAnswer: true, value: matched };
      }
    }
  }

  // Relocation / Onsite / Commuting / Riyadh / Saudi Arabia location Yes/No
  if (/relocate|commute|onsite|on-site|hybrid|حضوري|الانتقال|الدوام من مقر|العمل في الرياض|مقيم في الرياض|residing in|currently.*(?:riyadh|saudi|ksa)|based in.*(?:riyadh|saudi|ksa)/i.test(lbl)) {
    if (field.kind === 'select' || field.kind === 'radio') {
      const isRiyadhOrKsa = /riyadh|saudi|ksa|الرياض|السعودية/i.test(lbl);
      const target = (isRiyadhOrKsa || settings.willingToRelocate || /commute|onsite|on-site|hybrid|حضوري/i.test(lbl))
        ? [/^yes\b|^نعم(\s|$|،)/i]
        : [/^no\b|^لا(\s|$|،)/i];
      const matched = pickMatchingOption(opts, target);
      if (matched) return { id: field.id, canAnswer: true, value: matched };
    }
  }

  // English / Arabic proficiency (supports BOTH level selects AND Yes/No radios!)
  if (/english|الإنجليزية|الانجليزية/.test(lbl) && (field.kind === 'select' || field.kind === 'radio')) {
    const matched = pickMatchingOption(opts, [
      /professional|conversational|fluent|very good|good|جيد|متقدم|ممتاز/i,
      /^yes\b|^نعم(\s|$|،)/i,
    ]);
    if (matched) return { id: field.id, canAnswer: true, value: matched };
  }
  if (/arabic|العربية/.test(lbl) && (field.kind === 'select' || field.kind === 'radio')) {
    const matched = pickMatchingOption(opts, [
      /native|bilingual|fluent|اللغة الأم|بطلاقة|ممتاز/i,
      /^yes\b|^نعم(\s|$|،)/i,
    ]);
    if (matched) return { id: field.id, canAnswer: true, value: matched };
  }

  // Education details grounded directly in FIXED_CV_SUMMARY (even when not in Settings!)
  if (
    /university|college|school|alma mater|institution|الجامعة|اسم الجامعة|المؤسسة التعليمية/.test(
      lbl
    ) &&
    (field.kind === 'text' || field.kind === 'combobox' || field.kind === 'select')
  ) {
    if (field.kind === 'select') {
      const matched = pickMatchingOption(opts, [/majmaah|المجمعة/i]);
      if (matched) return { id: field.id, canAnswer: true, value: matched };
    } else {
      return {
        id: field.id,
        canAnswer: true,
        value: isArabicLabel ? 'جامعة المجمعة' : 'Majmaah University',
      };
    }
  }

  if (
    /\bmajor\b|field of study|discipline|specialization|التخصص|مجال الدراسة/.test(lbl) &&
    (field.kind === 'text' || field.kind === 'combobox' || field.kind === 'select')
  ) {
    if (field.kind === 'select') {
      const matched = pickMatchingOption(opts, [/human resources|\bhr\b|business|الموارد البشرية|إدارة الأعمال/i]);
      if (matched) return { id: field.id, canAnswer: true, value: matched };
    } else {
      return {
        id: field.id,
        canAnswer: true,
        value: isArabicLabel ? 'الموارد البشرية' : 'Human Resources',
      };
    }
  }

  if (
    /graduation year|year of graduation|سنة التخرج|عام التخرج/.test(lbl) &&
    (field.kind === 'text' || field.kind === 'number' || field.kind === 'select')
  ) {
    if (field.kind === 'select') {
      const matched = pickMatchingOption(opts, [/\b2023\b/]);
      if (matched) return { id: field.id, canAnswer: true, value: matched };
    } else {
      return { id: field.id, canAnswer: true, value: '2023' };
    }
  }

  // Recent Employer / Company from CV (when explicitly asked)
  if (
    /(?:current|last|most recent|previous)\s+(?:company|employer|organization)|الشركة الحالية|جهة العمل السابقة|آخر جهة عمل/.test(
      lbl
    ) &&
    field.kind === 'text'
  ) {
    return {
      id: field.id,
      canAnswer: true,
      value: isArabicLabel
        ? 'جمعية البر الخيرية بالزلفي'
        : 'Al-Birr Charity Association',
    };
  }

  // Standard HR compliance / eligibility Yes/No radio or select questions
  if (field.kind === 'radio' || field.kind === 'select') {
    // 18+ / legal working age
    if (/18 years|at least 18|legal age|عمرك.*18|أكبر من 18/.test(lbl)) {
      const matched = pickMatchingOption(opts, [/^yes\b|^نعم(\s|$|،)/i]);
      if (matched) return { id: field.id, canAnswer: true, value: matched };
    }
    // Previously employed / relatives at company / conflict of interest
    if (
      /previously worked|worked for .* before|former employee|relatives working|family member.*working|conflict of interest|سبق.*العمل|أقارب يعملون|تعارض مصالح/.test(
        lbl
      )
    ) {
      const matched = pickMatchingOption(opts, [/^no\b|^لا(\s|$|،)/i]);
      if (matched) return { id: field.id, canAnswer: true, value: matched };
    }
    // Gender (Saudi application forms)
    if (/\bgender\b|\bsex\b|الجنس/.test(lbl) && !/nationality|الجنسية/.test(lbl)) {
      const matched = pickMatchingOption(opts, [/^male\b|^ذكر(\s|$)/i]);
      if (matched) return { id: field.id, canAnswer: true, value: matched };
    }
    // Full-time / Immediate start Yes/No
    if (
      /full[- ]?time|available immediately|start immediately|الدوام الكامل|المباشرة الفورية/.test(
        lbl
      )
    ) {
      const matched = pickMatchingOption(opts, [/^yes\b|^نعم(\s|$|،)|full[- ]?time|دوام كامل/i]);
      if (matched) return { id: field.id, canAnswer: true, value: matched };
    }
    // CV-verified core HR & Office skills (Yes/No ONLY — never guesses numeric years!)
    const hasYesNoOptions =
      opts.length > 0 &&
      opts.some((o) => /^yes\b|^نعم(\s|$|،)/i.test(o.trim())) &&
      opts.some((o) => /^no\b|^لا(\s|$|،)/i.test(o.trim()));
    if (
      hasYesNoOptions &&
      !mentionsNonBachelorDegree &&
      !/\b(?:sap|oracle|python|java|sql|workday admin|5\+|6\+|7\+|8\+|10\+|senior|director|managerial)\b/i.test(
        lbl
      ) &&
      /(?:experience|proficient|familiar|knowledge|skilled|background|خبرة|إلمام|إجادة).*(?:human resources|\bhr\b|hr operations|recruitment|onboarding|talent acquisition|hris|excel|ms office|microsoft office|ms word|google workspace|administrative|records management|الموارد البشرية|التوظيف|تهيئة الموظفين|إكسل|اكسل|أوفيس|الشؤون الإدارية)/i.test(
        lbl
      )
    ) {
      const matched = pickMatchingOption(opts, [/^yes\b|^نعم(\s|$|،)/i]);
      if (matched) return { id: field.id, canAnswer: true, value: matched };
    }
  }

  // Consent / Privacy / Accuracy checkboxes
  if (
    field.kind === 'checkbox' &&
    /agree|consent|privacy|terms|confirm|accurate|acknowledge|certify|أوافق|الخصوصية|صحة البيانات|أقر/.test(lbl)
  ) {
    return { id: field.id, canAnswer: true, value: 'true' };
  }

  return null;
}

/**
 * Answers a batch of form questions using:
 * 1. Instant local profile resolution for known factual fields
 * 2. Server-side Gemini 4 Flash (/api/ai/form-agent) for any open-ended,
 *    dropdown, or nuanced screening questions (zero API keys on device).
 */
export async function answerFormQuestionsWithAgent(params: {
  jobTitle: string;
  company: string;
  pageContext?: string;
  fields: FormQuestionField[];
  settings: AppSettings;
}): Promise<FormAgentResult> {
  const { jobTitle, company, pageContext, fields, settings } = params;
  const resolvedMap = new Map<string, FormQuestionAnswer>();
  const remainingForAi: FormQuestionField[] = [];

  for (const field of fields) {
    const localAnswer = resolveKnownProfileField(field, settings);
    if (localAnswer) {
      resolvedMap.set(field.id, localAnswer);
    } else {
      remainingForAi.push(field);
    }
  }

  if (remainingForAi.length === 0) {
    return {
      answers: fields.map((f) => resolvedMap.get(f.id)!),
      source: 'local',
    };
  }

  const endpoint = getAiAgentEndpoint(settings);
  const startedAt = Date.now();
  debugLog('agent', 'POST', {
    host: endpoint.split('/')[2],
    fieldCount: remainingForAi.length,
    labels: remainingForAi.slice(0, 8).map((f) => f.label.slice(0, 50)),
    isPreviewUrl: /\/\/ais-(pre|dev)-/.test(endpoint),
  });
  if (/\/\/ais-(pre|dev)-/.test(endpoint)) {
    debugLog('agent', 'WARNING: AI Studio preview URL, probably cookie-gated. Set aiAgentUrl in Settings or EXPO_PUBLIC_AI_AGENT_URL');
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        jobTitle,
        company,
        pageContext: (pageContext || '').slice(0, 1800),
        cvSummary: FIXED_CV_SUMMARY,
        userAnswers: {
          firstName: settings.firstName,
          lastName: settings.lastName,
          city: settings.city,
          yearsOfExperience: settings.yearsOfExperience,
          expectedSalarySar: settings.expectedSalarySar,
          noticePeriod: settings.noticePeriod,
          nationality: settings.nationality,
          englishLevel: settings.englishLevel,
          phone: settings.phone,
          email: settings.email,
          linkedinUrl: settings.linkedinUrl,
          githubUrl: settings.githubUrl,
          extraNotes: settings.extraNotes,
          willingToRelocate: settings.willingToRelocate,
        },
        fields: remainingForAi,
      }),
    });

    const contentType = response.headers.get('content-type') || '';
    const raw = await response.text();
    clearTimeout(timeout);
    debugLog('agent', 'response', {
      status: response.status,
      contentType,
      ms: Date.now() - startedAt,
      finalPath: (response.url || '').split('?')[0].slice(-60),
    });

    if (!response.ok || !contentType.includes('json')) {
      debugLog('agent', 'not a JSON API reply', raw.slice(0, 150));
      throw new Error(`HTTP ${response.status} ${contentType}`);
    }

    const data = JSON.parse(raw) as {
      answers?: FormQuestionAnswer[];
    };

    if (Array.isArray(data.answers)) {
      for (const ans of data.answers) {
        if (ans && typeof ans.id === 'string') {
          resolvedMap.set(ans.id, ans);
        }
      }
    }

    const unanswered = fields.filter((f) => {
      const ans = resolvedMap.get(f.id);
      return !ans || !ans.canAnswer;
    });
    if (unanswered.length > 0) {
      debugLog('agent', 'unanswered after Gemini', {
        count: unanswered.length,
        labels: unanswered.slice(0, 8).map((f) => f.label.slice(0, 60)),
      });
    }

    // Any field still unanswered gets a clean manual_required reason
    for (const f of remainingForAi) {
      if (!resolvedMap.has(f.id)) {
        resolvedMap.set(f.id, {
          id: f.id,
          canAnswer: false,
          value: '',
          skipReason: `لم يتأكد الوكيل من إجابة السؤال: ${f.label.slice(0, 60)}`,
        });
      }
    }

    return {
      answers: fields.map((f) => resolvedMap.get(f.id)!),
      source: resolvedMap.size === remainingForAi.length ? 'gemini' : 'hybrid',
    };
  } catch (error) {
    debugLog('agent', 'FAILED', { error: String(error), ms: Date.now() - startedAt });
    // Graceful fallback: use truthful CV-grounded local responses for standard motivation/fit questions
    // when the remote Gemini server is temporarily unreachable, and leave unknown fields for the user.
    for (const f of remainingForAi) {
      const offlineAns = resolveOfflineCvFallback(f, jobTitle, company);
      if (offlineAns) {
        resolvedMap.set(f.id, offlineAns);
      } else {
        resolvedMap.set(f.id, {
          id: f.id,
          canAnswer: false,
          value: '',
          skipReason: `تعذر الاتصال بخادم الوكيل الذكي للإجابة على: ${f.label.slice(0, 60)}`,
        });
      }
    }

    return {
      answers: fields.map((f) => resolvedMap.get(f.id)!),
      source: 'local',
      errorNote: 'تعذر الوصول إلى خادم الوكيل الذكي مؤقتاً — تم استخدام الإجابات الثابتة وملخص السيرة.',
    };
  }
}

/**
 * Truthful, strictly CV-grounded offline fallback used ONLY when the remote Gemini
 * server cannot be reached. Covers common open-ended motivation / role-fit questions
 * using Mohammed's actual degree, experience, and skills from FIXED_CV_SUMMARY.
 */
export function resolveOfflineCvFallback(
  field: FormQuestionField,
  jobTitle: string,
  company: string
): FormQuestionAnswer | null {
  const lbl = field.label.toLowerCase();
  const isArabic = /[\u0600-\u06FF]/.test(field.label);
  const opts = field.options ?? [];

  // Truthful Yes/No offline fallback for clearly unsupported degrees/tools/seniority
  if ((field.kind === 'radio' || field.kind === 'select') && opts.length > 0) {
    const noOpt = pickMatchingOption(opts, [/^no\b|^لا(\s|$|،)/i]);
    if (
      noOpt &&
      /master|mba|phd|ph\.d|doctorate|diploma|ماجستير|دكتوراه|دبلوم|\bsap\b|\boracle\b|\bpython\b|\bjava\b|\bc\+\+\b|\bkubernetes\b|medical license|nursing|5\+\s*years|6\+\s*years|7\+\s*years|8\+\s*years|10\+\s*years/.test(
        lbl
      )
    ) {
      return { id: field.id, canAnswer: true, value: noOpt };
    }
    return null;
  }

  if (field.kind !== 'textarea' && field.kind !== 'text') return null;

  const cleanCompany =
    company && !/شركة على لنكد إن|greenhouse|lever|workday/i.test(company)
      ? company.trim()
      : '';
  const cleanRole =
    jobTitle && !/وظيفة على لنكد إن|طلب توظيف/i.test(jobTitle)
      ? jobTitle.trim()
      : 'this role';

  // Motivation / Why join [company] / Why interested
  if (
    /motivat|why\s+(?:do you\s+)?(?:want\s+to\s+)?join|why\s+are\s+you\s+interested|why\s+this\s+(?:company|role|position)|لماذا\s+ترغب|ما\s+الذي\s+يحفزك|لماذا\s+اخترت|سبب\s+اهتمامك/.test(
      lbl
    )
  ) {
    const text = isArabic
      ? `أتطلع للانضمام${cleanCompany ? ` إلى ${cleanCompany}` : ''} للمساهمة بخبرتي في عمليات الموارد البشرية والتوظيف وتهيئة الموظفين الجدد، وتطوير مسيرتي المهنية في بيئة عمل احترافية وديناميكية في الرياض.`
      : `I am motivated to join${cleanCompany ? ` ${cleanCompany}` : ' your team'} to contribute my background in HR operations, recruitment, and onboarding while growing professionally in a dynamic organization in Riyadh. My Bachelor's degree in Human Resources and hands-on HR experience align strongly with the team's people-focused goals.`;
    return { id: field.id, canAnswer: true, value: text };
  }

  // Good fit / Why hire / Tell us about yourself / Cover letter / Strengths / Additional info
  if (
    /good fit|right fit|great fit|why\s+(?:should\s+we\s+)?hire|why\s+you\b|about\s+yourself|introduce\s+yourself|cover\s+letter|your\s+background|qualifications|strengths|additional information|anything else|summary|لماذا\s+ترى\s+نفسك|حدثنا\s+عن\s+نفسك|نبذة\s+عنك|رسالة\s+تغطية|مؤهلاتك|معلومات إضافية/.test(
      lbl
    )
  ) {
    const text = isArabic
      ? `أحمل بكالوريوس الموارد البشرية من جامعة المجمعة وأدرس حالياً شهادة CIPD Level 3، ولدي خبرة عملية كمساعد موارد بشرية في الرياض في التوظيف، تهيئة الموظفين، إدارة السجلات، وأنظمة HRIS وExcel، مما يؤهلني لدعم الفريق بفعالية في هذا الدور.`
      : `I hold a Bachelor's degree in Human Resources from Majmaah University and am currently pursuing CIPD Level 3 in People Practice. With practical HR Assistant experience in Riyadh covering recruitment, onboarding, HR operations, HRIS, and Excel reporting, I can add immediate value to ${cleanRole}.`;
    return { id: field.id, canAnswer: true, value: text };
  }

  return null;
}
