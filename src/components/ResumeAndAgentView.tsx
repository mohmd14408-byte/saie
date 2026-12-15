import { useRef, useState } from 'react';
import {
  CheckCircle2,
  Chrome,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck2,
  Loader2,
  Lock,
  RotateCcw,
  Terminal,
  Upload,
} from 'lucide-react';
import {
  DEFAULT_FIXED_RESUME,
  formatShortDate,
} from '../data/masarDefaults';
import { downloadMorningChromeAgentPack } from '../services/chromeAgentPack';
import type {
  ApplicationLogEntry,
  AutoApplyConfig,
  FixedResumeFile,
} from '../types';

interface ResumeAndAgentViewProps {
  resume: FixedResumeFile;
  config: AutoApplyConfig;
  history: ApplicationLogEntry[];
  onReplaceResume: (next: FixedResumeFile) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

export function ResumeAndAgentView({
  resume,
  config,
  history,
  onReplaceResume,
}: ResumeAndAgentViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [showPdfPreview, setShowPdfPreview] = useState(false);
  const [isPackaging, setIsPackaging] = useState(false);
  const [packSuccess, setPackSuccess] = useState(false);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    setUploadSuccess(null);

    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const isPdf =
      file.type === 'application/pdf' ||
      file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setUploadError('يرجى اختيار ملف بصيغة PDF فقط حتى يبقى التنسيق ثابتاً.');
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      setUploadError('حجم الملف كبير جداً (الحد الأقصى 8 ميجابايت).');
      return;
    }

    const commitResume = (fileUrl: string) => {
      onReplaceResume({
        fileName: file.name,
        fileSizeLabel: formatBytes(file.size),
        uploadedAt: new Date().toISOString(),
        fileUrl,
        isDefaultAsset: false,
        locked: true,
      });
      setUploadSuccess(
        'تم حفظ ملف السيرة الذاتية الجديد كما هو تماماً بدون أي تعديل.'
      );
    };

    // Prefer Data URL for files <= 2.5MB so it persists cleanly across reloads
    if (file.size <= 2.5 * 1024 * 1024) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          commitResume(reader.result);
        } else {
          commitResume(URL.createObjectURL(file));
        }
      };
      reader.onerror = () => {
        commitResume(URL.createObjectURL(file));
      };
      reader.readAsDataURL(file);
    } else {
      commitResume(URL.createObjectURL(file));
    }
  };

  const handleRestoreOriginal = () => {
    setUploadError(null);
    onReplaceResume(DEFAULT_FIXED_RESUME);
    setUploadSuccess('تمت استعادة ملف سيرتك الذاتية الأصلي المحفوظ.');
  };

  const handleDownloadAgent = async () => {
    setIsPackaging(true);
    setPackSuccess(false);
    try {
      await downloadMorningChromeAgentPack(config, resume, history);
      setPackSuccess(true);
    } finally {
      setIsPackaging(false);
    }
  };

  const appliedCount = history.filter((h) => h.status === 'applied').length;

  return (
    <div className="space-y-6">
      {/* Page Title */}
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          سيرتي الذاتية ووكيل Chrome
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          ملف سيرتك الذاتية ثابت ومقفل بدون أي تعديل، ووكيل الكمبيوتر يستخدمه كما هو للتقديم الصباحي.
        </p>
      </div>

      {/* Section 1: Fixed Unmodified CV */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 flex items-center justify-center shrink-0">
              <FileCheck2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <Lock className="w-3.5 h-3.5" />
                <span>سيرة ذاتية ثابتة — مقفلة ضد أي تعديل تلقائي</span>
              </div>
              <h2 className="mt-1 text-base font-bold text-slate-900 dark:text-white break-all" dir="ltr">
                {resume.fileName}
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {resume.fileSizeLabel} · محفوظة بتاريخ {formatShortDate(resume.uploadedAt)} · تُرفع كما هي 100%
              </p>
            </div>
          </div>

          {!resume.isDefaultAsset && (
            <button
              type="button"
              onClick={handleRestoreOriginal}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors self-start whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>استعادة الملف الأصلي</span>
            </button>
          )}
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 rounded-xl p-3.5">
          لا يقوم «مسار» بإعادة كتابة سيرتك أو تغيير ترتيب المهارات أو إضافة أي معلومات غير موجودة فيها. الملف الذي ترفعه هنا هو نفس ملف الـ PDF الذي يُرسل للشركات والمنصات.
        </p>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          <a
            href={resume.fileUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
          >
            <ExternalLink className="w-4 h-4" />
            <span>فتح الـ PDF كما هو</span>
          </a>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-4 h-4" />
            <span>تبديل ملف السيرة (PDF)</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPdfPreview((v) => !v)}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            {showPdfPreview ? (
              <>
                <EyeOff className="w-4 h-4" />
                <span>إخفاء المعاينة</span>
              </>
            ) : (
              <>
                <Eye className="w-4 h-4" />
                <span>معاينة داخل الصفحة</span>
              </>
            )}
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>

        {uploadError && (
          <p className="text-sm text-rose-600 dark:text-rose-400 font-medium">
            {uploadError}
          </p>
        )}

        {uploadSuccess && (
          <p className="text-sm text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{uploadSuccess}</span>
          </p>
        )}

        {showPdfPreview && (
          <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950">
            <iframe
              src={resume.fileUrl}
              title="معاينة سيرتك الذاتية الأصلية بدون أي تعديل"
              className="w-full h-[520px] sm:h-[680px]"
            />
          </div>
        )}
      </section>

      {/* Section 2: Local Morning Chrome Agent */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-center shrink-0">
            <Chrome className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
              وكيل الكمبيوتر الصباحي (Google Chrome)
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              يعمل مباشرة على جهازك عبر متصفح Chrome الحقيقي بصلاحياتك حتى لا يحظر LinkedIn حسابك؛ يبحث كل صباح الساعة{' '}
              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                {config.morningTime}
              </span>
              ، يتجنب الكلمات المستبعدة والوظائف المكررة ({appliedCount} محفوظة)، ويرفع ملف الـ CV الثابت فقط للوظائف التي تطلب سيرة ذاتية.
            </p>
          </div>
        </div>

        {/* Single Prominent CTA */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <button
            type="button"
            disabled={isPackaging}
            onClick={handleDownloadAgent}
            className="min-h-[48px] inline-flex items-center justify-center gap-2 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-bold transition-colors whitespace-nowrap shrink-0"
          >
            {isPackaging ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>جاري تجهيز الحزمة...</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                <span>تحميل حزمة وكيل Chrome الصباحي (ZIP)</span>
              </>
            )}
          </button>

          {packSuccess && (
            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>تم تنزيل الحزمة وبداخلها ملف سيرتك وإعداداتك الحالية</span>
            </span>
          )}
        </div>

        {/* 3 Clear Steps */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-1.5">
            <div className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
              01 · تجهيز لمرة واحدة
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              فك الضغط وتثبيت المشغّل
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              افتح مجلد الحزمة على جهازك ونفّذ الأمر مرة واحدة فقط:
            </p>
            <div
              dir="ltr"
              className="mt-1 flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900 text-slate-100 font-mono text-xs overflow-x-auto"
            >
              <Terminal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>npm install playwright</span>
            </div>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-1.5">
            <div className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
              02 · تشغيل وتجربة فورية
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              تسجيل دخول Chrome مرة واحدة
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              شغّل الوكيل الآن، وسجّل دخولك لـ LinkedIn مرة واحدة فقط داخل النافذة:
            </p>
            <div
              dir="ltr"
              className="mt-1 flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900 text-slate-100 font-mono text-xs overflow-x-auto"
            >
              <Terminal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>node masar-morning-agent.mjs</span>
            </div>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-1.5">
            <div className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
              03 · تشغيل يومي كل صباح
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              جدولة تلقائية + تقرير الصباح
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              شغّل ملف <span className="font-mono">install-windows-schedule.bat</span> (لويندوز) أو <span className="font-mono">install-mac-schedule.command</span> (لماك)، ثم ارفع ملف <span className="font-mono">morning-report.json</span> في «سجل التقديم».
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
