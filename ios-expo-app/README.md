# سعي — تطبيق iOS الشخصي (Expo + React Native + TypeScript)

## الميزات المكتملة (الخطوات 1 + 2 + 3)
- **الهيكل والتنقل العربي (`RTL`)**: 5 تبويبات عبر `expo-router` (`الرئيسية`، `لنكد إن`، `السجل`، `سيرتي` للعرض فقط، `الإعدادات`) مع `lazy: false` و`freezeOnBlur: false` لعدم إيقاف `WebView` عند التنقل.
- **اسم التطبيق**: **سعي** على شاشة الآيفون (`CFBundleDisplayName: سعي`) مع هدف Xcode نظيف (`Sai`).
- **تسجيل الدخول وحفظ الجلسة**: `WKWebView` محفوظة الجلسة داخل iOS دون حفظ كلمة المرور أبداً، مع السماح للإطارات الفرعية (`!request.isTopFrame`) لعمل التحقق الأمني والكابتشا، ورصد حالة الجلسة بما فيها `/notifications` و`/my-items` و`/search/`.
- **التقديم الآلي الموحّد (`lib/linkedinApplyScript.ts`)**: بحث Easy Apply (`f_AL=true`)، قراءة الأزرار عبر `aria-label` و`role` والنصوص فقط (بدون أسماء CSS الهشة)، استخدام سيرتك المحفوظة على لنكد إن كما هي، قاعدة **عدم التخمين الصارمة** للأسئلة الإضافية (`تحتاج تدخل يدوي`)، و**وضع التجربة (Dry-Run)** مفعّل افتراضياً.
- **الحماية والدفعات (`lib/RunContext.tsx`)**: تأخير عشوائي `30–90` ثانية مع عدّ تنازلي، إبقاء الشاشة مضاءة أثناء الدفعة (`expo-keep-awake`)، إيقاف فوري وإشعار محلي (`expo-notifications`) عند التحقق الأمني أو 3 أخطاء متتالية، وبدء تلقائي عبر أتمتة iOS Shortcuts (`sai://start`).
- **السجل المحلي (`db/client.ts`) وتصدير CSV (`lib/csvExport.ts`)**: `expo-sqlite` + `drizzle-orm` بقيد تفرد `(job_external_id, is_dry_run)`، منع تكرار الشركة لـ 30 يوماً (للتقديم الفعلي فقط)، زر «أعد المحاولة» لوظيفة واحدة، وتصدير CSV بترميز UTF-8 BOM عبر `expo-sharing`.
- **تبويب «سيرتي» (عرض فقط)**: عرض ثابت لملخص سيرتك الذاتية دون أي أزرار رفع أو تعديل.
- **مراقبة الأخطاء**: `@sentry/react-native` عبر `process.env.EXPO_PUBLIC_SENTRY_DSN` فقط بدون أي أسرار مضمّنة ومع فلترة `console` وروابط التنقل.
- **بناء تلقائي للآيفون**: `.github/workflows/build-ipa.yml` يبني `sai.ipa` غير الموقّع على `macos-15` وينشره مباشرة في GitHub Releases.

## التشغيل المحلي والتحقق
```bash
npm ci
npm run typecheck
npm test
npx expo export --platform ios
npx expo install --check
npx expo-doctor
```
