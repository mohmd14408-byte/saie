import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import * as Localization from 'expo-localization';

const ar = {
  appName: 'سعي',
  tabs: {
    home: 'الرئيسية',
    linkedin: 'لنكد إن',
    history: 'السجل',
    cv: 'سيرتي',
    settings: 'الإعدادات',
  },
  home: {
    title: 'ملخص اليوم',
    applied: 'قدّم',
    dryRun: 'تجربة',
    skipped: 'تخطّى',
    failed: 'فشل',
    startDryRun: 'ابدأ التقديم (وضع التجربة)',
    startLive: 'ابدأ التقديم الآن',
    stopBatch: 'إيقاف الدفعة',
    openLinkedin: 'فتح لنكد إن لتسجيل الدخول',
  },
  linkedin: {
    title: 'لنكد إن',
    privacyNote:
      'تُحفظ جلسة المتصفح فقط داخل نظام iOS (WKWebView) — لا يتم حفظ كلمة المرور أبداً.',
    statusAuthenticated: 'متصل بحسابك — الجلسة محفوظة',
    statusLoggedOut: 'سجّل دخولك بنفسك داخل الصفحة',
    statusChallenge: 'تنبيه أمني: ظهر تحقق أو كابتشا — أكمله يدوياً',
    statusUnknown: 'صفحة غير معروفة — تحقق من حالة الجلسة',
    statusLoading: 'جاري تحميل لنكد إن...',
    reload: 'تحديث',
    jobsHome: 'صفحة الوظائف',
    logout: 'تسجيل خروج',
  },
  history: {
    title: 'سجل التقديم',
    exportCsv: 'تصدير CSV',
    retry: 'أعد المحاولة',
    empty: 'لا توجد وظائف مسجلة بعد — ابدأ أول دفعة من الشاشة الرئيسية.',
  },
  cv: {
    title: 'سيرتي الذاتية',
    readonlyNote:
      'هذا التبويب للعرض فقط — لا يرفع التطبيق ملفاً جديداً ولا يعدّل حرفاً واحداً في سيرتك. يعتمد «سعي» مباشرةً على سيرتك الذاتية المحفوظة في حسابك على لنكد إن كما هي.',
  },
  settings: {
    title: 'الإعدادات',
    save: 'حفظ الإعدادات',
    saved: 'تم حفظ الإعدادات بنجاح',
  },
};

const locales = Localization.getLocales();
const initialLang = locales[0]?.languageCode === 'ar' ? 'ar' : 'ar';

if (!i18n.isInitialized) {
  i18n.use(initReactI18next).init({
    resources: {
      ar: { translation: ar },
    },
    lng: initialLang,
    fallbackLng: 'ar',
    interpolation: {
      escapeValue: false,
    },
  });
}

export default i18n;
