import { useMemo } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileCheck2,
  Loader2,
  Mail,
  RefreshCw,
  Sunrise,
} from 'lucide-react';
import {
  buildMailtoForJob,
  formatArabicDate,
  todayIsoDate,
} from '../data/masarDefaults';
import type {
  AppTab,
  ApplicationLogEntry,
  AutoApplyConfig,
  FixedResumeFile,
  MorningRunReport,
} from '../types';

interface MorningSummaryViewProps {
  config: AutoApplyConfig;
  resume: FixedResumeFile;
  entries: ApplicationLogEntry[];
  latestReport: MorningRunReport | null;
  isScanning: boolean;
  scanError: string | null;
  onRunMorningScan: () => void;
  onSelectEntry: (entry: ApplicationLogEntry) => void;
  onMarkApplied: (id: string) => void;
  onNavigate: (tab: AppTab) => void;
}

export function MorningSummaryView({
  config,
  resume,
  entries,
  latestReport,
  isScanning,
  scanError,
  onRunMorningScan,
  onSelectEntry,
  onMarkApplied,
  onNavigate,
}: MorningSummaryViewProps) {
  const today = todayIsoDate();

  const todayData = useMemo(() => {
    const todayItems = entries.filter((e) => e.date === today);
    const appliedToday = todayItems.filter((e) => e.status === 'applied');
    const readyToday = todayItems.filter((e) => e.status === 'ready');
    const failedToday = todayItems.filter((e) => e.status === 'failed');
    const totalAppliedEver = entries.filter((e) => e.status === 'applied').length;
    return {
      todayItems,
      appliedToday,
      readyToday,
      failedToday,
      totalAppliedEver,
    };
  }, [entries, today]);

  return (
    <div className="space-y-6">
      {/* Morning Hero Banner — Single Focal Anchor */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-medium text-emerald-700 dark:text-emerald-400">
                {formatArabicDate(today)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {config.scheduleEnabled
                  ? `الجدول الصباحي ${config.morningTime}`
                  : 'التشغيل الصباحي متوقف'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{config.city}</span>
            </div>

            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight [text-wrap:balance]">
              ملخص التقديم الصباحي
            </h1>

            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
              يبحث يومياً عن الوظائف الجديدة التي تقبل رفع سيرتك الذاتية الثابتة كما هي، ويتجاهل الكلمات المستبعدة والوظائف التي سبق التقديم عليها.
            </p>
          </div>

          <button
            type="button"
            disabled={isScanning}
            onClick={onRunMorningScan}
            className="w-full sm:w-auto min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            {isScanning ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Sunrise className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{isScanning ? 'جاري فحص شواغر اليوم...' : 'تشغيل فحص الصباح الآن'}</span>
          </button>
        </div>

        {/* Quiet Fixed CV Status Footer Line (Zero Pills) */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
            <FileCheck2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <span className="font-medium text-slate-800 dark:text-slate-200 truncate" dir="ltr">
              {resume.fileName}
            </span>
            <span aria-hidden="true">·</span>
            <span>ثابتة بدون تعديل</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{config.excludedKeywords.length} كلمة مستبعدة</span>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="text-slate-700 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 underline underline-offset-4 whitespace-nowrap"
            >
              تعديل الشروط
            </button>
            <button
              type="button"
              onClick={() => onNavigate('agent')}
              className="text-emerald-700 dark:text-emerald-400 hover:underline underline-offset-4 font-medium whitespace-nowrap"
            >
              وكيل Chrome الصباحي
            </button>
          </div>
        </div>
      </section>

      {/* 3-Column Tabular KPI Strip */}
      <section
        aria-label="إحصائيات الصباح"
        className="grid grid-cols-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-x divide-x-reverse divide-slate-200 dark:divide-slate-800"
      >
        <div className="p-4 sm:p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">تم التقديم اليوم</div>
          <div className="mt-1 font-mono text-2xl sm:text-3xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {todayData.appliedToday.length}
          </div>
          {todayData.readyToday.length > 0 && (
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              +{todayData.readyToday.length} جاهز للتأكيد
            </div>
          )}
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">فشل / مستبعد اليوم</div>
          <div className="mt-1 font-mono text-2xl sm:text-3xl font-bold text-red-600 dark:text-red-400 tabular-nums">
            {todayData.failedToday.length}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            مع توضيح السبب
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">إجمالي السجل</div>
          <div className="mt-1 font-mono text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {todayData.totalAppliedEver}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            محمي ضد التكرار
          </div>
        </div>
      </section>

      {/* Error Notice */}
      {scanError && (
        <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-sm text-red-800 dark:text-red-300 flex items-start gap-2.5">
          <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <div className="font-semibold">تعذر إتمام الفحص الصباحي</div>
            <p className="text-xs leading-relaxed">{scanError}</p>
          </div>
        </div>
      )}

      {/* Loading Skeleton */}
      {isScanning && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200 dark:divide-slate-800">
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="p-4 sm:p-5 flex items-center justify-between gap-4">
              <div className="space-y-2 flex-1">
                <div className="h-4 w-48 bg-slate-200 dark:bg-slate-800 rounded" />
                <div className="h-3 w-72 max-w-full bg-slate-100 dark:bg-slate-800/70 rounded" />
              </div>
              <div className="h-9 w-24 bg-slate-100 dark:bg-slate-800/70 rounded-lg shrink-0" />
            </div>
          ))}
        </div>
      )}

      {/* Empty State when no morning scan has run today */}
      {!isScanning && todayData.todayItems.length === 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl py-12 px-5 text-center space-y-4">
          <Sunrise className="h-8 w-8 text-slate-400 dark:text-slate-500 mx-auto" aria-hidden="true" />
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              لم يُسجّل فحص صباحي لليوم بعد
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              اضغط «تشغيل فحص الصباح الآن» للبحث عن الوظائف الجديدة في {config.city} التي تقبل رفع سيرتك الثابتة، أو استورد تقرير وكيل Chrome من جهازك.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={onRunMorningScan}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl transition-colors whitespace-nowrap"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>ابدأ فحص اليوم الآن</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl transition-colors whitespace-nowrap"
            >
              <span>عرض السجل السابق</span>
            </button>
          </div>
        </div>
      )}

      {/* SECTION 1: Failed / Excluded Jobs & Exact Reasons */}
      {!isScanning && todayData.failedToday.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between gap-2 px-1">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              وظائف فشل التقديم عليها أو استُبعدت ({todayData.failedToday.length})
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              اضغط للتفاصيل أو الفتح اليدوي
            </span>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
            {todayData.failedToday.map((item) => (
              <div
                key={item.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onSelectEntry(item)}
                  className="text-right space-y-1.5 flex-1 min-w-0 focus-visible:outline-none focus-visible:underline"
                >
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                      {item.title}
                    </span>
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      {item.company}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>{item.platform}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.city}</span>
                    <span aria-hidden="true">·</span>
                    <span>شركة {item.companySizeLabel}</span>
                  </div>

                  <div className="flex items-start gap-1.5 text-xs text-red-700 dark:text-red-400 pt-0.5">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      <strong className="font-semibold">السبب: </strong>
                      {item.failureReason || 'تعذر إكمال التقديم تلقائياً'}
                    </span>
                  </div>
                </button>

                <div className="flex items-center gap-2 shrink-0">
                  {item.applyUrl && (
                    <a
                      href={item.applyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl transition-colors whitespace-nowrap"
                    >
                      <span>فتح الرابط</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* SECTION 2: Ready & Submitted Today (CV-Verified Matches) */}
      {!isScanning && (todayData.readyToday.length > 0 || todayData.appliedToday.length > 0) && (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between gap-2 px-1">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              الوظائف المطابقة اليوم ({todayData.readyToday.length + todayData.appliedToday.length})
            </h2>
            {latestReport && latestReport.skippedDuplicateCount > 0 && (
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                تم تخطي {latestReport.skippedDuplicateCount} وظيفة مكررة
              </span>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
            {[...todayData.readyToday, ...todayData.appliedToday].map((item) => {
              const mailHref = buildMailtoForJob(item, config);
              const isApplied = item.status === 'applied';
              return (
                <div
                  key={item.id}
                  className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onSelectEntry(item)}
                    className="text-right space-y-1 flex-1 min-w-0 focus-visible:outline-none focus-visible:underline"
                  >
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                      <span className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </span>
                      <span className="text-xs font-medium text-emerald-800 dark:text-emerald-400">
                        {item.company}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                      <span>{item.platform}</span>
                      <span aria-hidden="true">·</span>
                      <span>شركة {item.companySizeLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span>تقبل رفع CV</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          isApplied
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {isApplied ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>تم التقديم</span>
                          </>
                        ) : (
                          <>
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>جاهز للإرسال بالـ CV الثابت</span>
                          </>
                        )}
                      </span>
                    </div>

                    {item.summary && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 pt-0.5">
                        {item.summary}
                      </p>
                    )}
                  </button>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {mailHref && (
                      <a
                        href={mailHref}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl transition-colors whitespace-nowrap"
                      >
                        <Mail className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                        <span>إرسال إيميل</span>
                      </a>
                    )}

                    {item.applyUrl && (
                      <a
                        href={item.applyUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl transition-colors whitespace-nowrap"
                      >
                        <span>تقديم في {item.platform}</span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    )}

                    {!isApplied && (
                      <button
                        type="button"
                        onClick={() => onMarkApplied(item.id)}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl transition-colors whitespace-nowrap"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>تأكيد التقديم</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Grounding Sources (if present from live morning scan) */}
      {latestReport && latestReport.sources.length > 0 && (
        <div className="px-1 pt-1 space-y-1.5">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            مصادر فحص الصباح الموثقة ({latestReport.sources.length})
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            {latestReport.sources.map((src, i) => (
              <a
                key={`${src.uri}-${i}`}
                href={src.uri}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400 underline underline-offset-4 max-w-[220px] truncate"
              >
                <span className="truncate">{src.title}</span>
                <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
