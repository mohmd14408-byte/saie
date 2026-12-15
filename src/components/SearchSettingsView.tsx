import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clock,
  FileCheck2,
  MapPin,
  Plus,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  COMPANY_SIZE_OPTIONS,
  DEFAULT_CONFIG,
  PLATFORM_OPTIONS,
  SAUDI_CITIES,
} from '../data/masarDefaults';
import type { AutoApplyConfig, CompanySizeFilter } from '../types';

interface SearchSettingsViewProps {
  config: AutoApplyConfig;
  onChangeConfig: (next: AutoApplyConfig) => void;
}

export function SearchSettingsView({
  config,
  onChangeConfig,
}: SearchSettingsViewProps) {
  const [newTitle, setNewTitle] = useState('');
  const [newExcluded, setNewExcluded] = useState('');
  const [showLinkedInAnswers, setShowLinkedInAnswers] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const flashSaved = (message = 'تم حفظ الإعدادات تلقائياً') => {
    setSavedNotice(message);
    window.setTimeout(() => {
      setSavedNotice((current) => (current === message ? null : current));
    }, 2400);
  };

  const update = (patch: Partial<AutoApplyConfig>) => {
    onChangeConfig({ ...config, ...patch });
    flashSaved();
  };

  const updateQuickAnswer = (
    key: keyof AutoApplyConfig['quickAnswers'],
    value: string
  ) => {
    onChangeConfig({
      ...config,
      quickAnswers: {
        ...config.quickAnswers,
        [key]: value,
      },
    });
    flashSaved();
  };

  const handleAddTitle = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newTitle.trim();
    if (!cleaned) return;
    const exists = config.jobTitles.some(
      (t) => t.toLowerCase() === cleaned.toLowerCase()
    );
    if (exists) {
      setNewTitle('');
      return;
    }
    update({ jobTitles: [...config.jobTitles, cleaned] });
    setNewTitle('');
  };

  const handleRemoveTitle = (title: string) => {
    if (config.jobTitles.length <= 1) return;
    update({ jobTitles: config.jobTitles.filter((t) => t !== title) });
  };

  const handleAddExcluded = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newExcluded.trim();
    if (!cleaned) return;
    const exists = config.excludedKeywords.some(
      (k) => k.toLowerCase() === cleaned.toLowerCase()
    );
    if (exists) {
      setNewExcluded('');
      return;
    }
    update({ excludedKeywords: [...config.excludedKeywords, cleaned] });
    setNewExcluded('');
  };

  const handleRemoveExcluded = (kw: string) => {
    update({
      excludedKeywords: config.excludedKeywords.filter((k) => k !== kw),
    });
  };

  const togglePlatform = (platform: string) => {
    const has = config.platforms.includes(platform);
    if (has && config.platforms.length <= 1) return;
    const next = has
      ? config.platforms.filter((p) => p !== platform)
      : [...config.platforms, platform];
    update({ platforms: next });
  };

  const handleResetDefaults = () => {
    onChangeConfig(DEFAULT_CONFIG);
    flashSaved('تمت استعادة الإعدادات الافتراضية للرياض');
  };

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            إعدادات البحث والتصفية
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            حدّد الوظائف المطلوبة، المدينة، والكلمات التي يتجنبها النظام كل صباح.
          </p>
        </div>
        <div className="flex items-center gap-3 self-start sm:self-auto">
          {savedNotice && (
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
              {savedNotice}
            </span>
          )}
          <button
            type="button"
            onClick={handleResetDefaults}
            className="min-h-[44px] inline-flex items-center gap-2 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>استعادة الافتراضي</span>
          </button>
        </div>
      </div>

      {/* 1. Target Job Titles */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <SlidersHorizontal className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              نوع الوظيفة المطلوبة
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              المسميات التي يبحث عنها النظام يومياً في المنصات والشركات
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {config.jobTitles.map((title) => (
            <div
              key={title}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm text-slate-800 dark:text-slate-100"
            >
              <span>{title}</span>
              {config.jobTitles.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleRemoveTitle(title)}
                  aria-label={`حذف ${title}`}
                  className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>

        <form onSubmit={handleAddTitle} className="flex gap-2">
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="أضف مسمى وظيفي (مثل: شؤون موظفين أو Recruitment)"
            className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
          />
          <button
            type="submit"
            className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة</span>
          </button>
        </form>
      </section>

      {/* 2. City & Company Size */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <MapPin className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              المدينة وحجم الشركات
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              يشمل الشركات الكبرى والمتوسطة والصغيرة في مدينتك
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              المدينة
            </span>
            <select
              value={config.city}
              onChange={(e) => update({ city: e.target.value })}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
            >
              {SAUDI_CITIES.map((city) => (
                <option key={city} value={city}>
                  {city}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              نطاق حجم الشركات
            </span>
            <select
              value={config.companySize}
              onChange={(e) =>
                update({ companySize: e.target.value as CompanySizeFilter })
              }
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
            >
              {COMPANY_SIZE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {/* 3. Excluded Keywords */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              كلمات أتجنبها (استبعاد تلقائي)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              أي وظيفة تحتوي على إحدى هذه الكلمات يتم تخطيها تلقائياً وتسجيل سبب الاستبعاد
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {config.excludedKeywords.map((kw) => (
            <div
              key={kw}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 text-sm text-rose-800 dark:text-rose-200"
            >
              <span>{kw}</span>
              <button
                type="button"
                onClick={() => handleRemoveExcluded(kw)}
                aria-label={`إزالة الكلمة المستبعدة ${kw}`}
                className="p-1 text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          {config.excludedKeywords.length === 0 && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              لا توجد كلمات مستبعدة حالياً.
            </p>
          )}
        </div>

        <form onSubmit={handleAddExcluded} className="flex gap-2">
          <input
            type="text"
            value={newExcluded}
            onChange={(e) => setNewExcluded(e.target.value)}
            placeholder="أضف كلمة للتجنب (مثل: Senior أو مبيعات أو تمهير)"
            className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
          />
          <button
            type="submit"
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>استبعاد</span>
          </button>
        </form>
      </section>

      {/* 4. Strict CV-Only Rule + Morning Schedule + Platforms */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-5">
        {/* Strict CV Upload Toggle */}
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-start gap-2.5">
            <FileCheck2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                فقط الوظائف التي تطلب سيرة ذاتية (CV)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                عند التفعيل، يتم تجاهل أي وظيفة لا تقبل رفع ملف CV مباشر أو إرساله عبر البريد.
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={config.requireCvUploadOnly}
            aria-label="تفعيل شرط السيرة الذاتية فقط"
            onClick={() =>
              update({ requireCvUploadOnly: !config.requireCvUploadOnly })
            }
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-600/40 ${
              config.requireCvUploadOnly
                ? 'bg-emerald-600'
                : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 rounded-full bg-white transition-transform ${
                config.requireCvUploadOnly ? '-translate-x-6' : '-translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* Morning Schedule */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-start gap-2.5">
            <Clock className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                موعد الجولة الصباحية التلقائية
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                يُستخدم هذا التوقيت في ملف الجدولة الصباحية لوكيل Chrome على جهازك
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <input
              type="time"
              value={config.morningTime}
              onChange={(e) => update({ morningTime: e.target.value })}
              className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
            />
            <button
              type="button"
              role="switch"
              aria-checked={config.scheduleEnabled}
              aria-label="تفعيل الجدول الصباحي"
              onClick={() =>
                update({ scheduleEnabled: !config.scheduleEnabled })
              }
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                config.scheduleEnabled
                  ? 'bg-emerald-600'
                  : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full bg-white transition-transform ${
                  config.scheduleEnabled ? '-translate-x-6' : '-translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Platforms */}
        <div className="space-y-2.5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            منصات البحث والتقديم
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {PLATFORM_OPTIONS.map((platform) => {
              const checked = config.platforms.includes(platform);
              return (
                <label
                  key={platform}
                  className={`min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl border cursor-pointer transition-colors ${
                    checked
                      ? 'border-emerald-600/50 bg-emerald-50/50 dark:bg-emerald-950/20 text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => togglePlatform(platform)}
                    className="h-4 w-4 accent-emerald-600 rounded"
                  />
                  <span className="text-sm font-medium">{platform}</span>
                </label>
              );
            })}
          </div>
        </div>
      </section>

      {/* 5. LinkedIn Screening Form Answers (Strictly Separate from CV) */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowLinkedInAnswers((v) => !v)}
          className="w-full min-h-[56px] px-4 sm:px-5 py-4 flex items-center justify-between gap-3 text-right hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
        >
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              إجابات أسئلة نماذج LinkedIn السريعة
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              تُستخدم فقط لتعبئة أسئلة النماذج الإلزامية على الإنترنت — لا تُضاف مطلقاً إلى ملف سيرتك الذاتية.
            </p>
          </div>
          {showLinkedInAnswers ? (
            <ChevronUp className="w-5 h-5 text-slate-500 shrink-0" />
          ) : (
            <ChevronDown className="w-5 h-5 text-slate-500 shrink-0" />
          )}
        </button>

        {showLinkedInAnswers && (
          <div className="px-4 sm:px-5 pb-5 pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                الراتب المتوقع (ريال سعودي)
              </span>
              <input
                type="text"
                inputMode="numeric"
                value={config.quickAnswers.expectedSalarySar}
                onChange={(e) =>
                  updateQuickAnswer('expectedSalarySar', e.target.value)
                }
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono tabular-nums text-slate-900 dark:text-white"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                فترة الإشعار (بالأيام)
              </span>
              <input
                type="text"
                inputMode="numeric"
                value={config.quickAnswers.noticePeriodDays}
                onChange={(e) =>
                  updateQuickAnswer('noticePeriodDays', e.target.value)
                }
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono tabular-nums text-slate-900 dark:text-white"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                سنوات الخبرة في الموارد البشرية
              </span>
              <input
                type="text"
                inputMode="numeric"
                value={config.quickAnswers.yearsHrExperience}
                onChange={(e) =>
                  updateQuickAnswer('yearsHrExperience', e.target.value)
                }
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono tabular-nums text-slate-900 dark:text-white"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                المعدل التراكمي (لنماذج التقديم فقط)
              </span>
              <input
                type="text"
                value={config.quickAnswers.gpaForFormsOnly}
                onChange={(e) =>
                  updateQuickAnswer('gpaForFormsOnly', e.target.value)
                }
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono tabular-nums text-slate-900 dark:text-white"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                الانتقال خارج الرياض
              </span>
              <input
                type="text"
                value={config.quickAnswers.willingToRelocate}
                onChange={(e) =>
                  updateQuickAnswer('willingToRelocate', e.target.value)
                }
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                مستوى الإنجليزية (لأسئلة النماذج فقط)
              </span>
              <input
                type="text"
                value={config.quickAnswers.englishLevelForFormsOnly}
                onChange={(e) =>
                  updateQuickAnswer('englishLevelForFormsOnly', e.target.value)
                }
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
              />
            </label>
          </div>
        )}
      </section>
    </div>
  );
}
