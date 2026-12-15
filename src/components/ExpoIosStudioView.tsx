import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  FileCode2,
  FolderTree,
  Globe,
  Home,
  Lock,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
} from 'lucide-react';

interface ExpoProjectFile {
  path: string;
  content: string;
  sizeBytes: number;
}

type SimTab = 'home' | 'linkedin' | 'history' | 'settings';
type SimSession = 'logged_out' | 'authenticated' | 'security_challenge' | 'unknown';

export function ExpoIosStudioView() {
  const [files, setFiles] = useState<ExpoProjectFile[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>('app/(tabs)/linkedin.tsx');
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [filesError, setFilesError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Interactive Step-1 iOS Simulator state
  const [simTab, setSimTab] = useState<SimTab>('linkedin');
  const [simSession, setSimSession] = useState<SimSession>('logged_out');

  useEffect(() => {
    let active = true;
    fetch('/api/expo-project/files')
      .then(async (res) => {
        if (!res.ok) throw new Error('تعذر تحميل ملفات مشروع Expo.');
        return res.json();
      })
      .then((data) => {
        if (!active) return;
        const list: ExpoProjectFile[] = Array.isArray(data?.files) ? data.files : [];
        setFiles(list);
        if (list.length > 0 && !list.some((f) => f.path === selectedPath)) {
          setSelectedPath(list[0].path);
        }
      })
      .catch((err) => {
        if (active) {
          setFilesError(
            err instanceof Error ? err.message : 'تعذر قراءة ملفات المشروع.'
          );
        }
      })
      .finally(() => {
        if (active) setLoadingFiles(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const selectedFile = useMemo(
    () => files.find((f) => f.path === selectedPath) ?? files[0] ?? null,
    [files, selectedPath]
  );

  const groupedFiles = useMemo(() => {
    const groups: Array<{ label: string; items: ExpoProjectFile[] }> = [
      { label: 'app/ — الشاشات والتنقل', items: [] },
      { label: 'components/ — المكونات', items: [] },
      { label: 'lib/ — الخدمات والترجمة وSentry', items: [] },
      { label: 'db/ — SQLite و Drizzle', items: [] },
      { label: '.github/ — بناء masar.ipa', items: [] },
      { label: 'إعدادات المشروع والاختبارات', items: [] },
    ];

    for (const f of files) {
      if (f.path.startsWith('app/')) groups[0].items.push(f);
      else if (f.path.startsWith('components/')) groups[1].items.push(f);
      else if (f.path.startsWith('lib/')) groups[2].items.push(f);
      else if (f.path.startsWith('db/')) groups[3].items.push(f);
      else if (f.path.startsWith('.github/')) groups[4].items.push(f);
      else groups[5].items.push(f);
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

  return (
    <div className="space-y-6">
      {/* Hero Header + Single Primary Download CTA */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              Expo + React Native (TypeScript) · واجهة iOS عربية RTL · الخطوة 1 مكتملة
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              تطبيق «مسار» الشخصي للآيفون — الهيكل والتنقل وشاشة WebView
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              تم بناء الخطوة الأولى بالكامل داخل المجلد{' '}
              <span className="font-mono text-slate-800 dark:text-slate-200">
                ios-expo-app/
              </span>{' '}
              بجميع المكتبات المطلوبة، مع حفظ جلسة لنكد إن عبر{' '}
              <span className="font-mono">WKWebView</span> بدون حفظ كلمة المرور أبداً،
              وبدون أي أسرار أو مفاتيح داخل الكود.
            </p>
          </div>

          <a
            href="/api/expo-project/download"
            download="masar-ios-expo-step1.zip"
            className="min-h-[48px] inline-flex items-center justify-center gap-2 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold transition-colors whitespace-nowrap shrink-0 self-start lg:self-center"
          >
            <Download className="w-4 h-4" />
            <span>تحميل مشروع Expo (الخطوة 1) ZIP</span>
          </a>
        </div>

        {/* Step Roadmap Strip (Clean unboxed editorial steps) */}
        <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="space-y-1">
            <div className="font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>01. الهيكل والتنقل وWebView الدخول</span>
            </div>
            <p className="text-slate-600 dark:text-slate-400">
              Expo Router (4 تبويبات RTL)، i18next، SQLite + Drizzle، Sentry بدون PII، وشاشة WebView.
            </p>
          </div>
          <div className="space-y-1">
            <div className="font-bold text-slate-700 dark:text-slate-300">
              02. الإعدادات وسكربت Easy Apply ووضع التجربة
            </div>
            <p className="text-slate-500 dark:text-slate-400">
              تأخير عشوائي 30–90 ثانية، إيقاف فوري عند التحقق الأمني أو 3 أخطاء، ونموذج react-hook-form + zod.
            </p>
          </div>
          <div className="space-y-1">
            <div className="font-bold text-slate-700 dark:text-slate-300">
              03. السجل وتصدير CSV وإشعارات Shortcuts
            </div>
            <p className="text-slate-500 dark:text-slate-400">
              منع تكرار الشركة لـ 30 يوماً، إعادة محاولة لوظيفة واحدة، expo-keep-awake، و expo-notifications.
            </p>
          </div>
        </div>
      </section>

      {/* Main 2-Column Interactive Workspace: iOS Step 1 Simulator + Live File Explorer */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Column 1: Interactive iPhone Step 1 Preview */}
        <section className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                معاينة تفاعلية لشاشات iOS (الخطوة 1)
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
                      جاهز لتسجيل الدخول في الخطوة 1
                    </div>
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
                    فتح لنكد إن لتسجيل الدخول
                  </button>

                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-1">
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      المرحلة الحالية: الخطوة 1
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                      هيكل التطبيق والتنقل العربي وشاشة WebView جاهزة. في الخطوة التالية نضيف إعدادات البحث وسكربت التقديم ووضع التجربة.
                    </p>
                  </div>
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
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    قاعدة البيانات المحلية جاهزة (SQLite + Drizzle)
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    سيعرض هذا التبويب في الخطوة 3 كل وظيفة مع الحالة والسبب وزر «أعد المحاولة» وتصدير CSV عبر expo-sharing.
                  </p>
                </div>
              )}

              {simTab === 'settings' && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    إعدادات البحث والحد اليومي (افتراضي 12)
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    سيتم ربط نموذج الإعدادات في الخطوة 2 عبر react-hook-form و zod وحفظها محلياً في AsyncStorage.
                  </p>
                </div>
              )}
            </div>

            {/* Simulated iOS Bottom Tab Bar */}
            <div className="h-16 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 grid grid-cols-4 px-1">
              {(
                [
                  { id: 'home', label: 'الرئيسية', icon: Home },
                  { id: 'linkedin', label: 'لنكد إن', icon: Globe },
                  { id: 'history', label: 'السجل', icon: ClipboardList },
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

            {selectedFile && (
              <button
                type="button"
                onClick={handleCopyCode}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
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
