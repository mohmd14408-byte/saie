import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Mail,
  Trash2,
  X,
} from 'lucide-react';
import { buildMailtoForJob, formatShortDate } from '../data/masarDefaults';
import type { ApplicationLogEntry, AutoApplyConfig } from '../types';

interface JobDetailSheetProps {
  entry: ApplicationLogEntry | null;
  config: AutoApplyConfig;
  onClose: () => void;
  onMarkApplied: (id: string) => void;
  onMarkFailed: (id: string, reason: string) => void;
  onDelete: (id: string) => void;
}

export function JobDetailSheet({
  entry,
  config,
  onClose,
  onMarkApplied,
  onMarkFailed,
  onDelete,
}: JobDetailSheetProps) {
  const [customReason, setCustomReason] = useState('');
  const [showFailBox, setShowFailBox] = useState(false);

  if (!entry) return null;

  const mailHref = buildMailtoForJob(entry, config);

  const handleConfirmFail = () => {
    const clean =
      customReason.trim() || 'تعذر إكمال التقديم — النموذج يحتاج خطوات إضافية';
    onMarkFailed(entry.id, clean);
    setCustomReason('');
    setShowFailBox(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end lg:items-stretch lg:justify-end bg-slate-950/55 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="detail-sheet-title"
    >
      <button
        type="button"
        aria-label="إغلاق التفاصيل"
        className="flex-1 cursor-default"
        onClick={onClose}
      />

      <div className="w-full lg:max-w-md bg-white dark:bg-slate-900 rounded-t-3xl lg:rounded-none border-t lg:border-t-0 lg:border-r border-slate-200 dark:border-slate-800 max-h-[88vh] lg:max-h-none lg:h-full flex flex-col overflow-hidden">
        {/* Mobile Drag Handle Affordance */}
        <div className="lg:hidden pt-3 pb-1 flex justify-center">
          <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full" />
        </div>

        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2
              id="detail-sheet-title"
              className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 leading-snug"
            >
              {entry.title}
            </h2>
            <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {entry.company}
              </span>
              <span aria-hidden="true">·</span>
              <span>{entry.platform}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{formatShortDate(entry.date)}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 space-y-5 overflow-y-auto flex-1">
          {/* Status Banner */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="text-xs text-slate-500 dark:text-slate-400">حالة التقديم</div>
            {entry.status === 'applied' && (
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>تم التقديم بسيرتك الثابتة (محمي ضد التكرار)</span>
              </div>
            )}
            {entry.status === 'ready' && (
              <div className="text-sm font-semibold text-amber-700 dark:text-amber-400">
                مطابقة لشروطك وتقبل رفع CV — بانتظار تأكيد الإرسال
              </div>
            )}
            {entry.status === 'failed' && (
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 text-sm font-semibold text-red-600 dark:text-red-400">
                  <AlertCircle className="h-4 w-4" aria-hidden="true" />
                  <span>فشل التقديم أو استُبعدت</span>
                </div>
                {entry.failureReason && (
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {entry.failureReason}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Metadata Rows */}
          <dl className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl text-xs">
            <div className="px-4 py-3 flex items-center justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400">المدينة</dt>
              <dd className="font-medium text-slate-900 dark:text-slate-100">{entry.city}</dd>
            </div>
            <div className="px-4 py-3 flex items-center justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400">حجم الشركة</dt>
              <dd className="font-medium text-slate-900 dark:text-slate-100">
                {entry.companySizeLabel}
              </dd>
            </div>
            <div className="px-4 py-3 flex items-center justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400">رفع سيرة ذاتية (CV)</dt>
              <dd className="font-medium text-slate-900 dark:text-slate-100">
                {entry.requiresCvUpload ? 'نعم — تقبل رفع CV' : 'لا تقبل رفع مباشر'}
              </dd>
            </div>
            {entry.contactEmail && (
              <div className="px-4 py-3 flex items-center justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">بريد التوظيف</dt>
                <dd className="font-mono text-slate-900 dark:text-slate-100" dir="ltr">
                  {entry.contactEmail}
                </dd>
              </div>
            )}
          </dl>

          {entry.summary && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                ملخص الشاغر
              </div>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {entry.summary}
              </p>
            </div>
          )}

          {/* Optional Record Failure Reason */}
          {showFailBox && (
            <div className="space-y-2.5 p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <label
                htmlFor="fail-reason-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                سبب فشل التقديم
              </label>
              <input
                id="fail-reason-input"
                type="text"
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                placeholder="مثال: الرابط مغلق / يتطلب حساب خارجي..."
                className="w-full h-11 px-3 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleConfirmFail}
                  className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl"
                >
                  حفظ سبب الفشل
                </button>
                <button
                  type="button"
                  onClick={() => setShowFailBox(false)}
                  className="min-h-[40px] px-3 py-2 text-xs text-slate-600 dark:text-slate-300"
                >
                  إلغاء
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Bottom Action Bar */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            {entry.applyUrl && (
              <a
                href={entry.applyUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl transition-colors whitespace-nowrap"
              >
                <span>فتح الإعلان</span>
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
            )}

            {entry.status !== 'applied' ? (
              <button
                type="button"
                onClick={() => {
                  onMarkApplied(entry.id);
                  onClose();
                }}
                className={`${
                  entry.applyUrl ? '' : 'col-span-2'
                } min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors whitespace-nowrap`}
              >
                <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <span>تأكيد التقديم</span>
              </button>
            ) : mailHref ? (
              <a
                href={mailHref}
                className="min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors whitespace-nowrap"
              >
                <Mail className="h-4 w-4" aria-hidden="true" />
                <span>إرسال إيميل</span>
              </a>
            ) : null}
          </div>

          <div className="flex items-center justify-between pt-1 text-xs">
            {entry.status !== 'failed' ? (
              <button
                type="button"
                onClick={() => setShowFailBox(true)}
                className="min-h-[36px] text-amber-700 dark:text-amber-400 hover:underline underline-offset-4"
              >
                تسجيل كفشل مع السبب
              </button>
            ) : (
              <span />
            )}

            <button
              type="button"
              onClick={() => {
                onDelete(entry.id);
                onClose();
              }}
              className="min-h-[36px] inline-flex items-center gap-1 text-red-600 dark:text-red-400 hover:underline underline-offset-4"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>حذف من السجل</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
