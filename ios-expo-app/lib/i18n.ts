import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import * as Localization from 'expo-localization';

const ar = {
  appName: 'مسار',
  tabs: {
    home: 'الرئيسية',
    linkedin: 'لنكد إن',
    history: 'السجل',
    settings: 'الإعدادات',
  },
  home: {
    title: 'ملخص اليوم',
    subtitle: 'جاهز لتسجيل الدخول في الخطوة 1 قبل تفعيل التقديم التلقائي',
    applied: 'قدّم',
    skipped: 'تخطّى',
    failed: 'فشل',
    openLinkedin: 'فتح لنكد إن لتسجيل الدخول',
    stepNoteTitle: 'المرحلة الحالية: الخطوة 1',
    stepNoteBody:
      'تم تجهيز هيكل التطبيق والتنقل العربي وشاشة WebView مع حفظ الجلسة محلياً بدون حفظ كلمة المرور. في الخطوة التالية نضيف إعدادات البحث وسكربت التقديم ووضع التجربة.',
  },
  linkedin: {
    title: 'تسجيل الدخول إلى لنكد إن',
    privacyNote:
      'تُحفظ جلسة المتصفح فقط داخل نظام iOS (WKWebView) — لا يتم حفظ كلمة المرور في التطبيق أبداً.',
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
    placeholderTitle: 'قاعدة البيانات المحلية جاهزة (SQLite + Drizzle)',
    placeholderBody:
      'سيعرض هذا التبويب في الخطوة القادمة كل وظيفة تم التقديم عليها أو تخطيها مع السبب وزر إعادة المحاولة وتصدير CSV.',
  },
  settings: {
    title: 'الإعدادات',
    placeholderTitle: 'إعدادات البحث والحد اليومي',
    placeholderBody:
      'سيتم تفعيل نموذج الإعدادات (نوع الوظيفة، المدينة، الكلمات المستبعدة، والحد اليومي الافتراضي 12) في الخطوة التالية عبر react-hook-form و zod.',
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
