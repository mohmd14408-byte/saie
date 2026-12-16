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

function getAiAgentEndpoint(): string {
  const fromEnv = process.env.EXPO_PUBLIC_AI_AGENT_URL?.trim();
  if (fromEnv && /^https:\/\/[a-z0-9.-]+/i.test(fromEnv)) {
    return fromEnv;
  }
  return DEFAULT_AGENT_ENDPOINT;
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

  // Full name / First / Last name
  if (/^(full name|your name|الاسم الكامل|الاسم الثلاثي|الاسم)$/i.test(field.label.trim())) {
    return {
      id: field.id,
      canAnswer: true,
      value: /[\u0600-\u06FF]/.test(field.label)
        ? 'محمد موسى البهلال'
        : 'Mohammed Mousa Albahlal',
    };
  }
  if (/first name|الاسم الأول/.test(lbl)) {
    return {
      id: field.id,
      canAnswer: true,
      value: /[\u0600-\u06FF]/.test(field.label) ? 'محمد' : 'Mohammed',
    };
  }
  if (/last name|family name|اسم العائلة|اللقب/.test(lbl)) {
    return {
      id: field.id,
      canAnswer: true,
      value: /[\u0600-\u06FF]/.test(field.label) ? 'البهلال' : 'Albahlal',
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

  // City / Location / Commute / Onsite
  if (/city|location|المدينة|مقر السكن|أين تسكن|تعيش/.test(lbl) && field.kind === 'text') {
    return {
      id: field.id,
      canAnswer: true,
      value: /[\u0600-\u06FF]/.test(field.label)
        ? settings.city || 'الرياض'
        : 'Riyadh, Saudi Arabia',
    };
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

  // Relocation / Onsite / Commuting
  if (/relocate|commute|onsite|on-site|حضوري|الانتقال|الدوام من مقر/.test(lbl)) {
    if (field.kind === 'select' || field.kind === 'radio') {
      const target = settings.willingToRelocate ? [/^yes|نعم/i] : [/^no\b|^لا(\s|$|،)/i];
      const matched = pickMatchingOption(opts, target);
      if (matched) return { id: field.id, canAnswer: true, value: matched };
    }
  }

  // English / Arabic proficiency
  if (/english|الإنجليزية|الانجليزية/.test(lbl) && (field.kind === 'select' || field.kind === 'radio')) {
    const matched = pickMatchingOption(opts, [
      /professional|conversational|fluent|good|جيد|متقدم|ممتاز/i,
    ]);
    if (matched) return { id: field.id, canAnswer: true, value: matched };
  }
  if (/arabic|العربية/.test(lbl) && (field.kind === 'select' || field.kind === 'radio')) {
    const matched = pickMatchingOption(opts, [
      /native|bilingual|fluent|اللغة الأم|بطلاقة|ممتاز/i,
    ]);
    if (matched) return { id: field.id, canAnswer: true, value: matched };
  }

  // Consent / Privacy / Accuracy checkboxes
  if (
    field.kind === 'checkbox' &&
    /agree|consent|privacy|terms|confirm|accurate|أوافق|الخصوصية|صحة البيانات/.test(lbl)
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

  const endpoint = getAiAgentEndpoint();
  const startedAt = Date.now();
  debugLog('agent', 'POST', { host: endpoint.split('/')[2], fields: remainingForAi.length });
  if (/\/\/ais-(pre|dev)-/.test(endpoint)) {
    debugLog('agent', 'WARNING: AI Studio preview URL, probably cookie-gated. Set EXPO_PUBLIC_AI_AGENT_URL');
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
    // Graceful fallback: return any locally-resolved answers and mark AI-needed ones clearly
    for (const f of remainingForAi) {
      resolvedMap.set(f.id, {
        id: f.id,
        canAnswer: false,
        value: '',
        skipReason: `تعذر الاتصال بخادم الوكيل الذكي للإجابة على: ${f.label.slice(0, 60)}`,
      });
    }

    return {
      answers: fields.map((f) => resolvedMap.get(f.id)!),
      source: 'local',
      errorNote: 'تعذر الوصول إلى خادم الوكيل الذكي مؤقتاً — تم استخدام الإجابات الثابتة فقط.',
    };
  }
}
