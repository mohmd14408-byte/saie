# سعي — تطبيق iOS الشخصي (Expo + React Native + TypeScript)

## الخطوة 1 (مكتملة ومُحسّنة)
- هيكل المشروع المرتّب: `app/`، `components/`، `lib/`، `db/`
- اسم التطبيق على الآيفون: **سعي** (`CFBundleDisplayName: سعي`) مع مشروع Xcode نظيف (`Sai`)
- دعم العربية والاتجاه من اليمين لليسار (`RTL`) عبر الإضافة الرسمية `["expo-localization", { "supportsRTL": true }]` ووضع الواجهة `light`
- شريط تنقل سفلي بـ `expo-router` من 4 شاشات مع `lazy: false` و`freezeOnBlur: false` لعدم إيقاف شاشة لنكد إن عند التنقل
- شاشة `WebView` لتسجيل الدخول إلى LinkedIn مع السماح للإطارات الفرعية (`!request.isTopFrame`) لعمل التحقق الأمني والكابتشا، وحالة `unknown` للروابط غير المعروفة، وإعادة تحميل زر «صفحة الوظائف» دائماً عبر `injectJavaScript`
- قاعدة بيانات `expo-sqlite` بمصدر واحد للجدول في `db/client.ts` مع قيد تفرد مزدوج `(job_external_id, is_dry_run)` واستبعاد سجلات التجربة من فحص منع تكرار الشركة (30 يوم)، و`drizzle-orm` للاستعلامات
- تهيئة `@sentry/react-native` على مستوى الملف وتغليف الجذر بـ `Sentry.wrap` مع فلترة `beforeBreadcrumb` لحذف سجلات `console` والروابط
- مسار GitHub Actions جاهز في `.github/workflows/build-ipa.yml` لبناء ملف `sai.ipa` غير الموقّع تلقائياً على `macos-latest`

## التشغيل المحلي
```bash
npm install
npm test
npx expo prebuild --platform ios --clean
npx expo run:ios
```
