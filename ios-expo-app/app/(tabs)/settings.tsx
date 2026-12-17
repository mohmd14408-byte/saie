import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { normalizeLinkedInProfileUrl, testAiAgentConnection } from '@/lib/formAgentClient';
import { useRunContext } from '@/lib/RunContext';
import { settingsSchema, type AppSettings } from '@/lib/settingsStore';

export default function SettingsScreen() {
  const { t } = useTranslation();
  const { settings, updateSettings, phase } = useRunContext();
  const busy = phase === 'processing' || phase === 'searching' || phase === 'waiting_delay';
  const [savedNotice, setSavedNotice] = useState(false);
  const testVersion = useRef(0);
  const [testingAgent, setTestingAgent] = useState<'Groq' | 'Gemini' | null>(null);
  const [agentTestResult, setAgentTestResult] = useState<{
    provider: 'Groq' | 'Gemini';
    ok: boolean;
    warning?: boolean;
    message: string;
  } | null>(null);

  const clearAgentResult = () => {
    testVersion.current += 1;
    setAgentTestResult(null);
  };

  const {
    control,
    handleSubmit,
    reset,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<AppSettings>({
    resolver: zodResolver(settingsSchema),
    defaultValues: settings,
  });

  useEffect(() => {
    reset(settings);
    testVersion.current += 1;
    setAgentTestResult(null);
  }, [reset, settings]);

  const onSubmit = async (data: AppSettings) => {
    try {
      const numberText = (v: string) => v.trim().replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) & 15)).replace(/٫/g, '.');
      const age = numberText(data.ageYears);
      const total = numberText(data.yearsOfExperience);
      const recruitment = numberText(data.recruitmentYears);
      const salary = numberText(data.currentMonthlySalarySar).replace(/٬/g, ',');
      if (age && (!/^\d+$/.test(age) || Number(age) < 1 || Number(age) > 120)) {
        Alert.alert('راجع العمر', 'أدخل العمر بالسنوات كعدد صحيح أو اتركه فارغًا.');
        return;
      }
      if (recruitment && (!/^\d+(?:\.\d+)?$/.test(recruitment) || (total && Number(recruitment) > Number(total)))) {
        Alert.alert('راجع خبرة التوظيف', 'أدخل عدد سنوات لا يتجاوز إجمالي خبرتك.');
        return;
      }
      if (salary && !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(salary)) {
        Alert.alert('راجع الراتب الحالي', 'أدخل قيمة رقمية بالريال أو اترك الحقل فارغًا.');
        return;
      }
      const profile = normalizeLinkedInProfileUrl(data.linkedinUrl);
      if (data.linkedinUrl.trim() && !profile) {
        Alert.alert('راجع رابط LinkedIn', 'انسخ رابط ملفك الشخصي الذي يحتوي على linkedin.com/in/ ثم احفظ الإعدادات.');
        return;
      }
      await updateSettings({ ...data, linkedinUrl: profile });
    } catch {
      Alert.alert('تعذر حفظ الإعدادات', 'تحقق من توفر التخزين الآمن وحاول مرة أخرى.');
      return;
    }
    clearAgentResult();
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2400);
  };

  const handleTestAgent = async (provider: 'Groq' | 'Gemini') => {
    const version = ++testVersion.current;
    const currentUrl = getValues('aiAgentUrl');
    const currentGroqKey = provider === 'Groq' ? getValues('groqApiKey')?.trim() : '';
    if (provider === 'Groq' && !currentGroqKey) {
      setAgentTestResult({ provider, ok: false, message: 'أدخل مفتاح Groq أولاً لاختبار الاتصال المباشر.' });
      return;
    }
    setTestingAgent(provider);
    setAgentTestResult(null);
    try {
      const result = await testAiAgentConnection(currentUrl, currentGroqKey);
      if (version === testVersion.current) {
        setAgentTestResult({ provider, ok: result.ok, warning: result.warning === true, message: result.message });
      }
    } catch {
      if (version === testVersion.current) {
        setAgentTestResult({ provider, ok: false, message: 'تعذر اختبار الاتصال عبر ' + provider });
      }
    } finally {
      setTestingAgent(null);
    }
  };

  const connectionTest = (provider: 'Groq' | 'Gemini') => (
    <>
      <Pressable
        accessibilityRole="button"
        disabled={testingAgent !== null}
        onPress={() => handleTestAgent(provider)}
        style={[styles.testButton, testingAgent !== null && { opacity: 0.65 }]}
      >
        <Text style={styles.testButtonText}>
          {testingAgent === provider ? 'جارٍ اختبار الاتصال…' :
            provider === 'Groq' ? 'اختبار اتصال Groq مباشرة' : 'اختبار خادم Gemini الاحتياطي'}
        </Text>
      </Pressable>
      {agentTestResult?.provider === provider && (
        <Text
          accessibilityLiveRegion="polite"
          style={[
            styles.testResultText,
            agentTestResult.ok ? styles.testResultOk :
              agentTestResult.warning ? styles.testResultWarning : styles.testResultFail,
          ]}
        >
          {agentTestResult.message}
        </Text>
      )}
    </>
  );

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      {/* Search Criteria */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>معايير البحث على لنكد إن</Text>

        <View style={styles.field}>
          <Text style={styles.label}>نوع الوظيفة</Text>
          <Controller
            control={control}
            name="jobTitle"
            render={({ field: { onChange, value } }) => (
              <TextInput
                style={styles.input}
                value={value}
                onChangeText={onChange}
                placeholder="مثال: أخصائي موارد بشرية أو HR Assistant"
                textAlign="right"
              />
            )}
          />
          {errors.jobTitle && (
            <Text style={styles.errorText}>{errors.jobTitle.message}</Text>
          )}
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>المدينة</Text>
          <Controller
            control={control}
            name="city"
            render={({ field: { onChange, value } }) => (
              <TextInput
                style={styles.input}
                value={value}
                onChangeText={onChange}
                placeholder="مثال: الرياض"
                textAlign="right"
              />
            )}
          />
          {errors.city && (
            <Text style={styles.errorText}>{errors.city.message}</Text>
          )}
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>كلمات أتجنبها (مفصولة بفاصلة)</Text>
          <Controller
            control={control}
            name="excludedKeywordsText"
            render={({ field: { onChange, value } }) => (
              <TextInput
                style={[styles.input, styles.multilineInput]}
                value={value}
                onChangeText={onChange}
                placeholder="تمهير، Intern، Senior، Director، مبيعات"
                multiline
                textAlign="right"
                textAlignVertical="top"
              />
            )}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>الحد الأقصى اليومي (افتراضي 12)</Text>
          <Controller
            control={control}
            name="dailyLimit"
            render={({ field: { onChange, value } }) => (
              <TextInput
                style={styles.input}
                value={value > 0 ? String(value) : ''}
                onChangeText={(txt) => {
                  const digits = txt.replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) & 15)).replace(/[^\d]/g, '');
                  onChange(digits ? parseInt(digits, 10) : 0);
                }}
                keyboardType="number-pad"
                placeholder="12"
                textAlign="right"
              />
            )}
          />
          {errors.dailyLimit && (
            <Text style={styles.errorText}>{errors.dailyLimit.message}</Text>
          )}
        </View>
      </View>

      {/* AI Form Agent & Candidate Fixed Answers */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>الوكيل الذكي وإجاباتي الثابتة</Text>

        <View style={styles.switchRow}>
          <Controller
            control={control}
            name="aiFormAgentEnabled"
            render={({ field: { onChange, value } }) => (
              <Switch
                value={value}
                onValueChange={onChange}
                trackColor={{ false: '#cbd5e1', true: '#059669' }}
              />
            )}
          />
          <View style={styles.switchTextWrap}>
            <Text style={styles.switchTitle}>تفعيل الوكيل الذكي (AI Form Agent)</Text>
            <Text style={styles.switchDesc}>
              يقرأ أسئلة التقدم السهل والنماذج اليدوية ويجاوب عليها تلقائياً بدقة من سيرتك الذاتية وإجاباتك بالأسفل.
            </Text>
          </View>
        </View>

        <View style={styles.divider} />

        <View style={styles.field}>
          <Text style={styles.label}>مفتاح Groq API (مباشر وسريع — مجاني)</Text>
          <Controller
            control={control}
            name="groqApiKey"
            render={({ field: { onChange, value } }) => (
              <>
                <TextInput
                  style={styles.input}
                  value={value}
                  onChangeText={(text) => { clearAgentResult(); onChange(text); }}
                  placeholder="gsk_..."
                  autoCapitalize="none"
                  autoCorrect={false}
                  secureTextEntry={true}
                  textAlign="left"
                />
                <Text style={styles.switchDesc}>
                  {value?.trim()
                    ? value.trim() === settings.groqApiKey?.trim()
                      ? 'المفتاح موجود ويطابق الإعدادات المحفوظة.'
                      : 'المفتاح موجود في الخانة. احفظ الإعدادات للاحتفاظ به.'
                    : settings.groqApiKey?.trim()
                      ? 'الخانة فارغة. حفظ الإعدادات سيحذف المفتاح المحفوظ.'
                      : 'لم تُدخل مفتاح Groq بعد.'}
                </Text>
              </>
            )}
          />
          {connectionTest('Groq')}
          <Text style={styles.switchDesc}>
            الاختبار يستخدم بيانات تجريبية. أثناء التقديم تُرسل الأسئلة غير المحسومة وبيانات السيرة إلى Groq عند إضافة المفتاح. عند تعذر الاتصال أو غياب المفتاح يُستخدم خادم Gemini.
          </Text>
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>رابط خادم الوكيل الذكي المنشور (بعد Publish)</Text>
          <Controller
            control={control}
            name="aiAgentUrl"
            render={({ field: { onChange, value } }) => (
              <TextInput
                style={styles.input}
                value={value}
                onChangeText={(text) => { clearAgentResult(); onChange(text); }}
                keyboardType="url"
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="https://your-published-app.run.app"
                textAlign="right"
              />
            )}
          />
          {connectionTest('Gemini')}
        </View>

        <View style={styles.divider} />

        <View style={styles.field}>
          <Text style={styles.label}>الاسم الأول (First Name)</Text>
          <Controller
            control={control}
            name="firstName"
            render={({ field: { onChange, value } }) => (
              <TextInput
                style={styles.input}
                value={value}
                onChangeText={onChange}
                placeholder="Mohammed"
                textAlign="right"
              />
            )}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>الاسم الأخير / العائلة (Last Name)</Text>
          <Controller
            control={control}
            name="lastName"
            render={({ field: { onChange, value } }) => (
              <TextInput
                style={styles.input}
                value={value}
                onChangeText={onChange}
                placeholder="Albahlal"
                textAlign="right"
              />
            )}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>سنوات الخبرة</Text>
          <Controller
            control={control}
            name="yearsOfExperience"
            render={({ field: { onChange, value } }) => (
              <TextInput
                style={styles.input}
                value={value}
                onChangeText={onChange}
                keyboardType="number-pad"
                placeholder="2"
                textAlign="right"
              />
            )}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>الراتب المتوقع (ريال سعودي)</Text>
          <Controller
            control={control}
            name="expectedSalarySar"
            render={({ field: { onChange, value } }) => (
              <TextInput
                style={styles.input}
                value={value}
                onChangeText={onChange}
                keyboardType="number-pad"
                placeholder="7000"
                textAlign="right"
              />
            )}
          />
        </View>

        <Text style={styles.switchDescription}>اترك الإجابة فارغة إذا لم تكن متأكدًا. إذا طلبها النموذج إلزاميًا، سيتخطى التطبيق الوظيفة مع تسجيل السبب.</Text>
        <View style={styles.field}>
          <Text style={styles.label}>الراتب الشهري الحالي بالريال (يختلف عن المتوقع)</Text>
          <Controller control={control} name="currentMonthlySalarySar"
            render={({ field: { onChange, value } }) => (
                <TextInput style={styles.input} value={value} onChangeText={onChange}
                  keyboardType="decimal-pad" placeholder="غير محدد" textAlign="right" />
            )}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>العمر بالسنوات</Text>
          <Controller control={control} name="ageYears"
            render={({ field: { onChange, value } }) => (
                <TextInput style={styles.input} value={value} onChangeText={onChange}
                  keyboardType="number-pad" placeholder="غير محدد" textAlign="right" />
            )}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>سنوات الخبرة في التوظيف واستقطاب المواهب</Text>
          <Controller control={control} name="recruitmentYears"
            render={({ field: { onChange, value } }) => (
                <TextInput style={styles.input} value={value} onChangeText={onChange}
                  keyboardType="decimal-pad" placeholder="غير محدد" textAlign="right" />
            )}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>هل لديك خبرة في تخطيط القوى العاملة؟</Text>
          <Controller control={control} name="workforcePlanningExperience"
            render={({ field: { onChange, value } }) => (
                <View style={{ flexDirection: 'row-reverse', gap: 8 }}>
                  {[['', 'غير محدد'], ['yes', 'نعم'], ['no', 'لا']].map(([code, title]) => (
                    <Pressable key={title} accessibilityRole="radio" accessibilityState={{ checked: value === code }}
                      onPress={() => onChange(code)}
                      style={[styles.testButton, { flex: 1 }, value === code && { backgroundColor: '#D1FAE5', borderColor: '#059669' }]}>
                      <Text style={styles.testButtonText}>{title}</Text>
                    </Pressable>
                  ))}
                </View>
            )}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>فترة الإشعار بالأيام أو اكتب فوري</Text>
          <Controller
            control={control}
            name="noticePeriod"
            render={({ field: { onChange, value } }) => (
              <TextInput
                style={styles.input}
                value={value}
                onChangeText={onChange}
                placeholder="فوري / متاح مباشرة"
                textAlign="right"
              />
            )}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>الجنسية</Text>
          <Controller
            control={control}
            name="nationality"
            render={({ field: { onChange, value } }) => (
              <TextInput
                style={styles.input}
                value={value}
                onChangeText={onChange}
                placeholder="سعودي"
                textAlign="right"
              />
            )}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>مستوى اللغة الإنجليزية</Text>
          <Controller
            control={control}
            name="englishLevel"
            render={({ field: { onChange, value } }) => (
              <TextInput
                style={styles.input}
                value={value}
                onChangeText={onChange}
                placeholder="جيد جداً"
                textAlign="right"
              />
            )}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>رقم الجوال للنماذج اليدوية (اختياري)</Text>
          <Controller
            control={control}
            name="phone"
            render={({ field: { onChange, value } }) => (
              <TextInput
                style={styles.input}
                value={value}
                onChangeText={onChange}
                keyboardType="phone-pad"
                placeholder="05XXXXXXXX"
                textAlign="right"
              />
            )}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>البريد الإلكتروني للنماذج اليدوية (اختياري)</Text>
          <Controller
            control={control}
            name="email"
            render={({ field: { onChange, value } }) => (
              <TextInput
                style={styles.input}
                value={value}
                onChangeText={onChange}
                keyboardType="email-address"
                autoCapitalize="none"
                placeholder="name@example.com"
                textAlign="right"
              />
            )}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>رابط حساب لنكد إن (LinkedIn URL)</Text>
          <Text style={styles.switchDescription}>انسخ رابط ملفك الشخصي من LinkedIn واحفظ الإعدادات. بدون الرابط يتعذر إكمال النماذج التي تشترطه.</Text>
          <Controller
            control={control}
            name="linkedinUrl"
            render={({ field: { onChange, value } }) => (
              <TextInput
                style={styles.input}
                value={value}
                onChangeText={onChange}
                keyboardType="url"
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="https://www.linkedin.com/in/your-profile"
                textAlign="right"
              />
            )}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>رابط GitHub أو معرض الأعمال (اختياري)</Text>
          <Controller
            control={control}
            name="githubUrl"
            render={({ field: { onChange, value } }) => (
              <TextInput
                style={styles.input}
                value={value}
                onChangeText={onChange}
                keyboardType="url"
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="https://github.com/username"
                textAlign="right"
              />
            )}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>معلومات ومهارات إضافية للوكيل الذكي (اختياري)</Text>
          <Controller
            control={control}
            name="extraNotes"
            render={({ field: { onChange, value } }) => (
              <TextInput
                style={[styles.input, styles.multilineInput]}
                value={value}
                onChangeText={onChange}
                placeholder="أي دورات، مشاريع، أدوات، أو نقاط قوة إضافية تريد أن يعتمد عليها الوكيل الذكي عند الإجابة على الأسئلة المفتوحة..."
                multiline
                textAlign="right"
                textAlignVertical="top"
              />
            )}
          />
        </View>

        <View style={styles.switchRow}>
          <Controller
            control={control}
            name="willingToRelocate"
            render={({ field: { onChange, value } }) => (
              <Switch
                value={value}
                onValueChange={onChange}
                trackColor={{ false: '#cbd5e1', true: '#059669' }}
              />
            )}
          />
          <View style={styles.switchTextWrap}>
            <Text style={styles.switchTitle}>مستعد للعمل الحضوري أو الانتقال</Text>
            <Text style={styles.switchDesc}>
              يستخدمها الوكيل عند الإجابة على أسئلة الدوام من مقر الشركة أو الانتقال.
            </Text>
          </View>
        </View>
      </View>

      {/* Run Mode & Automation Controls */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>وضع التشغيل والأتمتة الصباحية</Text>

        <View style={styles.switchRow}>
          <Controller
            control={control}
            name="dryRunMode"
            render={({ field: { onChange, value } }) => (
              <Switch
                value={value}
                onValueChange={onChange}
                trackColor={{ false: '#cbd5e1', true: '#059669' }}
              />
            )}
          />
          <View style={styles.switchTextWrap}>
            <Text style={styles.switchTitle}>وضع التجربة (بدون إرسال)</Text>
            <Text style={styles.switchDesc}>
              يفحص الوظائف والنماذج ويعرض النتيجة في السجل دون إرسال الطلب فعلياً.
            </Text>
          </View>
        </View>

        <View style={styles.divider} />

        <View style={styles.switchRow}>
          <Controller
            control={control}
            name="includeExternalJobs"
            render={({ field: { onChange, value } }) => (
              <Switch
                value={value}
                onValueChange={onChange}
                trackColor={{ false: '#cbd5e1', true: '#059669' }}
              />
            )}
          />
          <View style={styles.switchTextWrap}>
            <Text style={styles.switchTitle}>تقديم تلقائي على الوظائف الخارجية (غير التقديم السهل)</Text>
            <Text style={styles.switchDesc}>
              يفتح موقع الشركة تلقائياً ليقرأ الوكيل الذكي النموذج ويعبّئه ويقدّم، ويحفظ الرابط إذا تطلب الموقع تسجيل دخول أو رفع ملف.
            </Text>
          </View>
        </View>

        <View style={styles.divider} />

        <View style={styles.switchRow}>
          <Controller
            control={control}
            name="autoStartOnLaunch"
            render={({ field: { onChange, value } }) => (
              <Switch
                value={value}
                onValueChange={onChange}
                trackColor={{ false: '#cbd5e1', true: '#059669' }}
              />
            )}
          />
          <View style={styles.switchTextWrap}>
            <Text style={styles.switchTitle}>بدء الدفعة تلقائياً عند فتح التطبيق</Text>
            <Text style={styles.switchDesc}>
              مفيد مع أتمتة iOS Shortcuts الصباحية (يمكنك أيضاً فتح الرابط sai://start).
            </Text>
          </View>
        </View>
      </View>

      <Pressable
        disabled={isSubmitting || busy}
        onPress={handleSubmit(onSubmit)}
        style={({ pressed }) => [
          styles.saveButton,
          pressed && styles.saveButtonPressed,
        ]}
      >
        <Text style={styles.saveButtonText}>{busy ? 'يتاح الحفظ بعد انتهاء الدفعة' : t('settings.save')}</Text>
      </Pressable>

      {savedNotice && (
        <Text style={styles.savedNotice}>{t('settings.saved')}</Text>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  switchDescription: { fontSize: 14, lineHeight: 22, color: '#475569', textAlign: 'right' },
  screen: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  content: {
    padding: 16,
    gap: 14,
  },
  card: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
    textAlign: 'right',
  },
  field: {
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
    textAlign: 'right',
  },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    backgroundColor: '#f8fafc',
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0f172a',
  },
  multilineInput: {
    minHeight: 82,
  },
  errorText: {
    fontSize: 12,
    color: '#be123c',
    textAlign: 'right',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  switchTextWrap: {
    flex: 1,
    gap: 2,
  },
  switchTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
    textAlign: 'right',
  },
  switchDesc: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'right',
    lineHeight: 18,
  },
  divider: {
    height: 1,
    backgroundColor: '#f1f5f9',
  },
  saveButton: {
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: '#059669',
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonPressed: {
    opacity: 0.88,
  },
  saveButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  savedNotice: {
    fontSize: 13,
    fontWeight: '700',
    color: '#047857',
    textAlign: 'center',
  },
  testButton: {
    marginTop: 4,
    minHeight: 46,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#075985',
    backgroundColor: '#075985',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  testButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#ffffff',
  },
  testResultText: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'right',
    lineHeight: 18,
  },
  testResultOk: {
    color: '#047857',
  },
  testResultWarning: {
    color: '#92400e',
  },
  testResultFail: {
    color: '#be123c',
  },
});
