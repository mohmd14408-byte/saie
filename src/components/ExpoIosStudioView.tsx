import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  FileCode2,
  FileText,
  FolderTree,
  Globe,
  Home,
  Lock,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';

interface ExpoProjectFile {
  path: string;
  content: string;
  sizeBytes: number;
  updatedAt?: string;
}

interface IncomingFixItem {
  name: string;
  sizeBytes: number;
  updatedAt: string;
  extractedCount?: number;
}

type SimTab = 'home' | 'linkedin' | 'history' | 'cv' | 'settings';
type SimSession = 'logged_out' | 'authenticated' | 'security_challenge' | 'unknown';

export function ExpoIosStudioView() {
  const [files, setFiles] = useState<ExpoProjectFile[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>('lib/linkedinApplyScript.ts');
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [refreshingFiles, setRefreshingFiles] = useState(false);
  const [filesError, setFilesError] = useState<string | null>(null);
  const [sourceUpdatedAt, setSourceUpdatedAt] = useState<string | null>(null);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [copied, setCopied] = useState(false);

  // Incoming fix (.zip / .patch) uploader state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadedFixes, setUploadedFixes] = useState<IncomingFixItem[]>([]);
  const [uploadingFix, setUploadingFix] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Interactive iOS Simulator state
  const [simTab, setSimTab] = useState<SimTab>('linkedin');
  const [simSession, setSimSession] = useState<SimSession>('logged_out');

  const refreshUploadedFixes = async () => {
    try {
      const res = await fetch(`/api/incoming-fixes?t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.files)) {
        setUploadedFixes(data.files);
      }
    } catch {
      // Ignore refresh failure
    }
  };

  useEffect(() => {
    refreshUploadedFixes();
  }, []);

  const fetchProjectFiles = async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setRefreshingFiles(true);
    } else {
      setLoadingFiles(true);
    }
    setFilesError(null);
    const stamp = Date.now();
    try {
      const res = await fetch(`/api/expo-project/files?t=${stamp}`, {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error('تعذر تحميل ملفات مشروع Expo.');
      const data = await res.json();
      const list: ExpoProjectFile[] = Array.isArray(data?.files) ? data.files : [];
      setFiles(list);
      setSourceUpdatedAt(typeof data?.updatedAt === 'string' ? data.updatedAt : null);
      setSelectedPath((prev) =>
        list.length > 0 && !list.some((f) => f.path === prev) ? list[0].path : prev
      );
    } catch (err) {
      setFilesError(
        err instanceof Error ? err.message : 'تعذر قراءة ملفات المشروع.'
      );
    } finally {
      setLoadingFiles(false);
      setRefreshingFiles(false);
    }
  };

  useEffect(() => {
    void fetchProjectFiles(false);
    const onFocus = () => {
      void fetchProjectFiles(true);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  const handleDownloadZip = async () => {
    setDownloadingZip(true);
    try {
      const stamp = Date.now();
      const res = await fetch(`/api/expo-project/download?v=${stamp}`, {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error('تعذر تحميل ملف ZIP.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'sai-ios-expo.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      void fetchProjectFiles(true);
    } catch (err) {
      setFilesError(
        err instanceof Error ? err.message : 'تعذر تحميل ملف المشروع.'
      );
    } finally {
      setDownloadingZip(false);
    }
  };

  const formattedUpdatedAt = useMemo(() => {
    if (!sourceUpdatedAt) return null;
    try {
      return new Intl.DateTimeFormat('ar-SA', {
        dateStyle: 'short',
        timeStyle: 'short',
      }).format(new Date(sourceUpdatedAt));
    } catch {
      return sourceUpdatedAt;
    }
  }, [sourceUpdatedAt]);

  const selectedFile = useMemo(
    () => files.find((f) => f.path === selectedPath) ?? files[0] ?? null,
    [files, selectedPath]
  );

  const groupedFiles = useMemo(() => {
    const groups: Array<{ label: string; items: ExpoProjectFile[] }> = [
      { label: 'app/ — الشاشات والتنقل', items: [] },
      { label: 'components/ — المكونات', items: [] },
      { label: 'lib/ — المحرك والخدمات', items: [] },
      { label: 'modules/ — وحدة اللمس الأصلية (iOS)', items: [] },
      { label: 'db/ — SQLite و Drizzle', items: [] },
      { label: '.github/ — بناء sai.ipa', items: [] },
      { label: 'إعدادات المشروع والاختبارات', items: [] },
    ];

    for (const f of files) {
      if (f.path.startsWith('app/')) groups[0].items.push(f);
      else if (f.path.startsWith('components/')) groups[1].items.push(f);
      else if (f.path.startsWith('lib/')) groups[2].items.push(f);
      else if (f.path.startsWith('modules/')) groups[3].items.push(f);
      else if (f.path.startsWith('db/')) groups[4].items.push(f);
      else if (f.path.startsWith('.github/')) groups[5].items.push(f);
      else groups[6].items.push(f);
    }

    return groups.filter((g) => g.items.length > 0);
  }, [files]);

  const handleCopyCode = async () => {
    if (!selectedFile) return;
    try {
      await navigator.clipboard.writeText(selectedFile.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleUploadFixFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadingFix(true);
    setUploadFeedback(null);

    try {
      const results: string[] = [];
      for (const file of Array.from(fileList)) {
        const res = await fetch('/api/incoming-fixes/upload', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-Upload-Filename': encodeURIComponent(file.name),
          },
          body: file,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || `فشل رفع ${file.name}`);
        }
        const sizeKb = Math.max(1, Math.round((data.sizeBytes || file.size) / 1024));
        results.push(
          data.extractedCount > 0
            ? `${data.filename} (${sizeKb} KB · تم فك وحفظ ${data.extractedCount} ملف)`
            : `${data.filename} (${sizeKb} KB)`
        );
      }

      await refreshUploadedFixes();
      setUploadFeedback({
        type: 'ok',
        text: `تم الحفظ والتحقق على القرص: ${results.join(' + ')} — أرسل لي الآن في الشات «أضفت السورس» وسأعتمده مباشرة في المشروع.`,
      });
    } catch (err) {
      setUploadFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر رفع الملف.',
      });
    } finally {
      setUploadingFix(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDeleteFixFile = async (name: string) => {
    try {
      await fetch(`/api/incoming-fixes/${encodeURIComponent(name)}`, {
        method: 'DELETE',
      });
      await refreshUploadedFixes();
    } catch {
      // Ignore delete error
    }
  };

  return (
    <div className="space-y-6">
      {/* Hero Header + Single Primary Download CTA */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              Expo + React Native (TypeScript) · واجهة iOS عربية RTL · جميع المراحل مكتملة (1 + 2 + 3)
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              تطبيق «سعي» الشخصي للآيفون — التقديم الآلي ووضع التجربة والسجل
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              التطبيق جاهز بالكامل داخل{' '}
              <span className="font-mono text-slate-800 dark:text-slate-200">
                ios-expo-app/
              </span>{' '}
              مع التقديم الآلي عبر <span className="font-mono">aria-label</span>، وضع
              التجربة الآمن افتراضياً، الإعدادات، سجل SQLite وتصدير CSV، وتبويب «سيرتي»
              للعرض فقط.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0 self-start lg:self-center">
            <button
              type="button"
              onClick={() => void fetchProjectFiles(true)}
              disabled={refreshingFiles}
              className="min-h-[48px] inline-flex items-center justify-center gap-2 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-sm font-semibold transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${refreshingFiles ? 'animate-spin' : ''}`} />
              <span>{refreshingFiles ? 'جاري التحديث...' : 'تحديث السورس كود'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadZip()}
              disabled={downloadingZip}
              className="min-h-[48px] inline-flex items-center justify-center gap-2 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-bold transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{downloadingZip ? 'جاري تجهيز أحدث ZIP...' : 'تحميل مشروع سعي الكامل ZIP'}</span>
            </button>
          </div>
        </div>

        {formattedUpdatedAt && (
          <div className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            آخر تحديث للسورس كود: <span className="font-semibold text-slate-700 dark:text-slate-200">{formattedUpdatedAt}</span> · إجمالي الملفات: <span className="font-semibold tabular-nums text-slate-700 dark:text-slate-200">{files.length}</span>
          </div>
        )}

        {/* Step Roadmap Strip (All 3 milestones completed) */}
        <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="space-y-1">
            <div className="font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>01. الهيكل والتنقل وWebView الدخول</span>
            </div>
            <p className="text-slate-600 dark:text-slate-400">
              Expo Router (5 تبويبات RTL)، i18next، SQLite + Drizzle، Sentry بدون PII، وجلسة WKWebView محفوظة.
            </p>
          </div>
          <div className="space-y-1">
            <div className="font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>02. الإعدادات وسكربت Easy Apply ووضع التجربة</span>
            </div>
            <p className="text-slate-600 dark:text-slate-400">
              تأخير عشوائي 30–90 ثانية، عدم تخمين الأسئلة، إيقاف فوري عند التحقق الأمني أو 3 أخطاء، ووضع تجربة افتراضي.
            </p>
          </div>
          <div className="space-y-1">
            <div className="font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>03. السجل وتصدير CSV وسيرتي وShortcuts</span>
            </div>
            <p className="text-slate-600 dark:text-slate-400">
              منع تكرار الشركة لـ 30 يوماً، إعادة محاولة لوظيفة واحدة، expo-keep-awake، expo-notifications، وsai://start.
            </p>
          </div>
        </div>
      </section>

      {/* Full Source Code Uploader (.zip & patches) */}
      <section className="bg-white dark:bg-slate-900 border-2 border-dashed border-emerald-300 dark:border-emerald-800 rounded-2xl p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Upload className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>رفع السورس كود الكامل بعد التعديل (ZIP أو Patch)</span>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              ارفع ملف <span className="font-mono">.zip</span> للمشروع بالكامل (حتى 50MB) — يُحفظ ويُفك ضغطه مباشرة على القرص مع التحقق الفوري (ويتجاهل <span className="font-mono">node_modules</span> تلقائياً).
            </p>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".zip,.patch,.diff,.txt,.ts,.tsx,.js,.json,.md"
            onChange={(e) => handleUploadFixFiles(e.target.files)}
            className="hidden"
          />

          <button
            type="button"
            disabled={uploadingFix}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>{uploadingFix ? 'جاري الرفع والحفظ...' : 'رفع السورس كود الكامل (ZIP)'}</span>
          </button>
        </div>

        {uploadFeedback && (
          <div
            className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold border ${
              uploadFeedback.type === 'ok'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
            }`}
          >
            {uploadFeedback.text}
          </div>
        )}

        {uploadedFixes.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              الملفات المحفوظة فعلياً على القرص ({uploadedFixes.length}):
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {uploadedFixes.map((item) => (
                <div
                  key={item.name}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700"
                >
                  <div className="min-w-0 flex items-center gap-2" dir="ltr">
                    <FileCode2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="text-xs font-mono text-slate-800 dark:text-slate-200 truncate">
                      {item.name}
                    </span>
                    <span className="text-[10px] font-mono text-slate-500 shrink-0">
                      ({Math.max(1, Math.round(item.sizeBytes / 1024))} KB
                      {typeof item.extractedCount === 'number' && item.extractedCount > 0
                        ? ` · ${item.extractedCount} files`
                        : ''}
                      )
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteFixFile(item.name)}
                    aria-label={`حذف ${item.name}`}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Main 2-Column Interactive Workspace: iOS Step 1 Simulator + Live File Explorer */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Column 1: Interactive iPhone Step 1 Preview */}
        <section className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                معاينة تفاعلية لشاشات iOS (سعي)
              </h2>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              عربي RTL
            </span>
          </div>

          {/* Clean iPhone Viewport Frame */}
          <div className="mx-auto max-w-[340px] rounded-[28px] border-[6px] border-slate-900 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 overflow-hidden">
            {/* iOS Top Status Strip */}
            <div className="h-9 px-5 bg-white dark:bg-slate-900 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-300 border-b border-slate-100 dark:border-slate-800">
              <span>08:30</span>
              <span className="font-sans font-bold text-slate-900 dark:text-white">
                {simTab === 'home'
                  ? 'الرئيسية'
                  : simTab === 'linkedin'
                    ? 'لنكد إن'
                    : simTab === 'history'
                      ? 'السجل'
                      : simTab === 'cv'
                        ? 'سيرتي'
                        : 'الإعدادات'}
              </span>
              <span>iOS</span>
            </div>

            {/* Simulated Screen Body */}
            <div className="h-[440px] overflow-y-auto p-3.5 space-y-3 text-right">
              {simTab === 'home' && (
                <>
                  <div className="space-y-0.5">
                    <div className="text-base font-bold text-slate-900 dark:text-white">
                      ملخص اليوم
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      أخصائي موارد بشرية · الرياض · الحد اليومي 12
                    </div>
                  </div>

                  <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-xl p-2.5 space-y-0.5">
                    <div className="text-[11px] font-bold text-amber-900 dark:text-amber-300">
                      وضع التجربة مفعّل (بدون إرسال فعلي)
                    </div>
                    <p className="text-[10px] text-amber-800 dark:text-amber-400">
                      لإرسال الطلبات فعلياً أوقف «وضع التجربة» من تبويب الإعدادات.
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 text-center">
                      <div className="text-[11px] text-slate-500">قدّم</div>
                      <div className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        0
                      </div>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 text-center">
                      <div className="text-[11px] text-slate-500">تخطّى</div>
                      <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                        0
                      </div>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 text-center">
                      <div className="text-[11px] text-slate-500">فشل</div>
                      <div className="text-lg font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400">
                        0
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSimTab('linkedin')}
                    className="w-full min-h-[44px] rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 transition-colors"
                  >
                    ابدأ دفعة التقديم (تجربة)
                  </button>
                </>
              )}

              {simTab === 'linkedin' && (
                <>
                  {/* Session Banner */}
                  <div
                    className={`rounded-xl border p-2.5 text-xs font-semibold flex items-center gap-2 ${
                      simSession === 'authenticated'
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                        : simSession === 'security_challenge'
                          ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300'
                          : simSession === 'unknown'
                            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {simSession === 'authenticated' ? (
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                    ) : simSession === 'security_challenge' || simSession === 'unknown' ? (
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                    ) : (
                      <Lock className="w-4 h-4 shrink-0" />
                    )}
                    <span>
                      {simSession === 'authenticated'
                        ? 'متصل بحسابك — الجلسة محفوظة'
                        : simSession === 'security_challenge'
                          ? 'تنبيه أمني: ظهر تحقق أو كابتشا — أكمله يدوياً'
                          : simSession === 'unknown'
                            ? 'صفحة غير معروفة — تحقق من حالة الجلسة'
                            : 'سجّل دخولك بنفسك داخل الصفحة'}
                    </span>
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    تُحفظ جلسة المتصفح فقط داخل نظام iOS (WKWebView) — لا يتم حفظ كلمة المرور أبداً.
                  </p>

                  {/* Simulated WebView Box */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div
                      dir="ltr"
                      className="px-3 py-2 bg-slate-100 dark:bg-slate-800 text-[10px] font-mono text-slate-600 dark:text-slate-300 flex items-center justify-between"
                    >
                      <span className="truncate">
                        {simSession === 'authenticated'
                          ? 'https://www.linkedin.com/jobs/'
                          : simSession === 'security_challenge'
                            ? 'https://www.linkedin.com/checkpoint/challenge'
                            : simSession === 'unknown'
                              ? 'https://www.linkedin.com/legal/privacy-policy'
                              : 'https://www.linkedin.com/login/ar'}
                      </span>
                      <RefreshCw className="w-3 h-3 shrink-0" />
                    </div>

                    <div className="p-3.5 space-y-2.5 text-center">
                      <Globe className="w-7 h-7 mx-auto text-sky-700 dark:text-sky-400" />
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {simSession === 'authenticated'
                          ? 'جلسة LinkedIn نشطة داخل WKWebView'
                          : simSession === 'security_challenge'
                            ? 'توقف تلقائي — بانتظار التحقق اليدوي'
                            : simSession === 'unknown'
                              ? 'صفحة فرعية غير مصنّفة (unknown)'
                              : 'بوابة تسجيل الدخول الرسمية لـ LinkedIn'}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        {simSession === 'authenticated'
                          ? 'تم رصد المسار /jobs/ — جاهز لإضافة سكربت التقديم في الخطوة 2.'
                          : simSession === 'security_challenge'
                            ? 'يرصد التطبيق رابط /checkpoint/ ويسمح لإطارات الكابتشا الفرعية بالتحميل.'
                            : simSession === 'unknown'
                              ? 'بدل افتراض تسجيل الخروج، يُظهر التطبيق حالة unknown بوضوح.'
                              : 'جرّب محاكاة حالات الجلسة من الأزرار بالأسفل:'}
                      </p>
                    </div>
                  </div>

                  {/* Interactive State Switcher to Test Session Detection */}
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setSimSession('logged_out')}
                      className={`min-h-[38px] px-2 rounded-lg text-[11px] font-semibold border transition-colors ${
                        simSession === 'logged_out'
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      شاشة الدخول
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimSession('authenticated')}
                      className={`min-h-[38px] px-2 rounded-lg text-[11px] font-semibold border transition-colors ${
                        simSession === 'authenticated'
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      جلسة متصلة
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimSession('security_challenge')}
                      className={`min-h-[38px] px-2 rounded-lg text-[11px] font-semibold border transition-colors ${
                        simSession === 'security_challenge'
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      تحقق أمني
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimSession('unknown')}
                      className={`min-h-[38px] px-2 rounded-lg text-[11px] font-semibold border transition-colors ${
                        simSession === 'unknown'
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      غير معروفة
                    </button>
                  </div>
                </>
              )}

              {simTab === 'history' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      سجل التقديم المحلي (SQLite)
                    </span>
                    <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                      تصدير CSV
                    </span>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-1">
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      HR Coordinator — شركة مثال
                    </div>
                    <p className="text-[11px] text-amber-700 dark:text-amber-400">
                      تحتاج تدخل يدوي: تحتوي على أسئلة إضافية (لا يتم التخمين أبداً)
                    </p>
                    <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 pt-1">
                      أعد المحاولة
                    </div>
                  </div>
                </div>
              )}

              {simTab === 'cv' && (
                <div className="space-y-2.5">
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-1">
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      محمد — أخصائي موارد بشرية
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                      شاشة عرض ثابتة لملخص السيرة الذاتية فقط (بدون رفع أو تعديل). يستخدم «سعي» سيرتك المحفوظة داخل لنكد إن كما هي.
                    </p>
                  </div>
                </div>
              )}

              {simTab === 'settings' && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-2">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    إعدادات البحث ووضع التجربة
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
                    <div>نوع الوظيفة: أخصائي موارد بشرية</div>
                    <div>المدينة: الرياض</div>
                    <div>الحد اليومي: 12</div>
                    <div className="text-emerald-700 dark:text-emerald-400 font-semibold">
                      وضع التجربة: مفعّل افتراضياً · Shortcuts: sai://start
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Simulated iOS Bottom Tab Bar */}
            <div className="h-16 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 px-1">
              {(
                [
                  { id: 'home', label: 'الرئيسية', icon: Home },
                  { id: 'linkedin', label: 'لنكد إن', icon: Globe },
                  { id: 'history', label: 'السجل', icon: ClipboardList },
                  { id: 'cv', label: 'سيرتي', icon: FileText },
                  { id: 'settings', label: 'الإعدادات', icon: SlidersHorizontal },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = simTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSimTab(tab.id)}
                    className={`flex flex-col items-center justify-center gap-1 transition-colors ${
                      active
                        ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span className="text-[10px] leading-none">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Column 2: Real Expo Project File Tree & Code Viewer */}
        <section className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col">
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <FolderTree className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                ملفات مشروع Expo الفعلية ({files.length} ملف)
              </h2>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void fetchProjectFiles(true)}
                disabled={refreshingFiles}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingFiles ? 'animate-spin' : ''}`} />
                <span>تحديث</span>
              </button>

              {selectedFile && (
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span>تم النسخ</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>نسخ الملف</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {loadingFiles ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              جاري قراءة ملفات مشروع Expo...
            </div>
          ) : filesError ? (
            <div className="p-6 text-sm text-rose-600 dark:text-rose-400">
              {filesError}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-12 min-h-[480px]">
              {/* File Tree */}
              <div className="md:col-span-5 border-b md:border-b-0 md:border-l border-slate-200 dark:border-slate-800 p-3 space-y-3 max-h-[300px] md:max-h-[520px] overflow-y-auto">
                {groupedFiles.map((group) => (
                  <div key={group.label} className="space-y-1">
                    <div className="px-2 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      {group.label}
                    </div>
                    {group.items.map((file) => {
                      const isSelected = selectedFile?.path === file.path;
                      return (
                        <button
                          key={file.path}
                          type="button"
                          onClick={() => setSelectedPath(file.path)}
                          className={`w-full min-h-[36px] px-2.5 py-1.5 rounded-lg flex items-center gap-2 text-left transition-colors ${
                            isSelected
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 font-semibold'
                              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                          }`}
                          dir="ltr"
                        >
                          <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-70" />
                          <span className="text-xs font-mono truncate">
                            {file.path}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>

              {/* Code Viewer */}
              <div className="md:col-span-7 flex flex-col bg-slate-950 text-slate-100">
                <div
                  dir="ltr"
                  className="px-3.5 py-2 border-b border-slate-800 text-xs font-mono text-slate-400 flex items-center justify-between"
                >
                  <span className="truncate">{selectedFile?.path}</span>
                  <span className="tabular-nums shrink-0">
                    {selectedFile ? `${selectedFile.sizeBytes} B` : ''}
                  </span>
                </div>
                <pre
                  dir="ltr"
                  className="flex-1 p-3.5 text-xs font-mono leading-relaxed overflow-auto max-h-[480px] text-slate-200"
                >
                  <code>{selectedFile?.content}</code>
                </pre>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
