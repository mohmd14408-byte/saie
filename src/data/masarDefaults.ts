import type {
  ApplicationLogEntry,
  AutoApplyConfig,
  CompanySizeFilter,
  FixedResumeFile,
} from '../types';

export const DEFAULT_FIXED_RESUME: FixedResumeFile = {
  fileName: 'Mohammed_Mousa_Albahlal_-_CV.pdf',
  fileSizeLabel: 'PDF أصلي محفوظ',
  uploadedAt: '2026-12-15T08:00:00.000Z',
  fileUrl: '/assets/aistudio/Mohammed_Mousa_Albahlal_-_CV_692baebe.pdf',
  isDefaultAsset: true,
  locked: true,
};

export const DEFAULT_CONFIG: AutoApplyConfig = {
  jobTitles: [
    'أخصائي موارد بشرية',
    'منسق موارد بشرية',
    'HR Assistant',
    'HR Operations',
    'HR Coordinator',
  ],
  city: 'الرياض',
  companySize: 'all',
  excludedKeywords: [
    'تمهير',
    'تدريب تعاوني',
    'Intern',
    'Senior',
    'Director',
    'Manager',
    'جدة',
    'مبيعات',
  ],
  requireCvUploadOnly: true,
  scheduleEnabled: true,
  morningTime: '08:30',
  platforms: ['LinkedIn', 'Bayt', 'Jadarat', 'إيميلات التوظيف المباشرة'],
  quickAnswers: {
    fullName: 'محمد موسى البهلال',
    fullNameEn: 'MOHAMMED MOUSA ALBAHLAL',
    email: 'mohmd1455@gmail.com',
    phone: '0547117505',
    linkedinUrl: 'https://www.linkedin.com/in/mohammed-albahlal-111724290',
    expectedSalarySar: '8000',
    noticePeriodDays: '0',
    yearsHrExperience: '1',
    willingToRelocate: 'لا — مقيم في الرياض فقط',
    gpaForFormsOnly: '3.72',
    englishLevelForFormsOnly: 'متوسط (للأسئلة في النماذج فقط)',
  },
};

export const SAUDI_CITIES = [
  'الرياض',
  'جدة',
  'الدمام والخبر',
  'مكة المكرمة',
  'المدينة المنورة',
  'القصيم',
  'عن بُعد (السعودية)',
  'جميع مدن المملكة',
];

export const COMPANY_SIZE_OPTIONS: Array<{
  value: CompanySizeFilter;
  label: string;
}> = [
  { value: 'all', label: 'جميع الشركات (الكبيرة والمتوسطة والصغيرة)' },
  { value: 'large', label: 'الشركات الكبرى والهيئات فقط' },
  { value: 'medium', label: 'الشركات المتوسطة والنامية' },
  { value: 'small', label: 'الشركات الصغيرة والناشئة' },
];

export const PLATFORM_OPTIONS = [
  'LinkedIn',
  'Bayt',
  'Jadarat',
  'بوابات الشركات (Workday / Greenhouse)',
  'إيميلات التوظيف المباشرة',
];

export function normalizeDedupeKey(company: string, title: string): string {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .replace(/\s+/g, ' ');
  return `${clean(company)}::${clean(title)}`;
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function formatArabicDate(isoOrDate: string): string {
  try {
    const d = isoOrDate.length === 10 ? new Date(`${isoOrDate}T09:00:00`) : new Date(isoOrDate);
    return d.toLocaleDateString('ar-SA', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
  } catch {
    return isoOrDate;
  }
}

export function formatShortDate(isoOrDate: string): string {
  try {
    const d = isoOrDate.length === 10 ? new Date(`${isoOrDate}T09:00:00`) : new Date(isoOrDate);
    return d.toLocaleDateString('ar-SA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  } catch {
    return isoOrDate;
  }
}

export function buildMailtoForJob(
  entry: ApplicationLogEntry,
  config: AutoApplyConfig
): string {
  if (!entry.contactEmail) return '';
  const subject = `التقديم على وظيفة ${entry.title} — ${config.quickAnswers.fullName}`;
  const body = `السلام عليكم ورحمة الله وبركاته،

أتقدم بطلبي لشغل وظيفة «${entry.title}» لدى ${entry.company} في ${entry.city}.
أرفق لكم سيرتي الذاتية كما هي للاطلاع، وأنا مقيم في الرياض وجاهز للمباشرة الفورية.

مع خالص التقدير،
${config.quickAnswers.fullName}
${config.quickAnswers.phone}
${config.quickAnswers.linkedinUrl}`;

  return `mailto:${encodeURIComponent(entry.contactEmail)}?subject=${encodeURIComponent(
    subject
  )}&body=${encodeURIComponent(body)}`;
}

export function exportHistoryToCsv(entries: ApplicationLogEntry[]): void {
  const headers = [
    'التاريخ',
    'اسم الوظيفة',
    'الشركة',
    'حجم الشركة',
    'المدينة',
    'المنصة',
    'الحالة',
    'سبب الفشل إن وجد',
    'الرابط',
    'بريد التوظيف',
  ];

  const statusText: Record<ApplicationLogEntry['status'], string> = {
    applied: 'تم التقديم',
    failed: 'فشل / مستبعد',
    ready: 'جاهز للتأكيد',
  };

  const escapeCsv = (v: string) => `"${(v || '').replace(/"/g, '""')}"`;

  const rows = entries.map((e) =>
    [
      e.date,
      e.title,
      e.company,
      e.companySizeLabel,
      e.city,
      e.platform,
      statusText[e.status],
      e.failureReason || '',
      e.applyUrl,
      e.contactEmail,
    ]
      .map(escapeCsv)
      .join(',')
  );

  const csv = `\uFEFF${headers.map(escapeCsv).join(',')}\n${rows.join('\n')}`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `masar-applications-log-${todayIsoDate()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
