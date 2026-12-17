import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { SummaryMetricCard } from '@/components/SummaryMetricCard';
import { useRunContext } from '@/lib/RunContext';

export default function HomeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const {
    settings,
    sessionState,
    todayStats,
    phase,
    statusMessage,
    currentJobTitle,
    processedInBatch,
    batchTarget,
    countdownSeconds,
    pausedForCaptcha,
    resumeAfterCaptcha,
    pausedJob,
    retryPausedJob,
    skipPausedJob,
    startBatch,
    stopBatch,
  } = useRunContext();

  const isRunning =
    phase === 'searching' ||
    phase === 'processing' ||
    phase === 'paused_manual' ||
    phase === 'waiting_delay';

  const isAuthenticated = sessionState === 'authenticated';

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.headerBlock}>
        <Text style={styles.title}>{t('home.title')}</Text>
        <Text style={styles.subtitle}>
          {settings.jobTitle} · {settings.city} · الحد اليومي{' '}
          {settings.dailyLimit}
        </Text>
      </View>

      {/* Active Mode Notice */}
      <View
        style={[
          styles.modeCard,
          settings.dryRunMode ? styles.modeCardDry : styles.modeCardLive,
        ]}
      >
        <Text
          style={[
            styles.modeTitle,
            settings.dryRunMode ? styles.modeTitleDry : styles.modeTitleLive,
          ]}
        >
          {settings.dryRunMode
            ? 'وضع التجربة مفعّل (بدون إرسال فعلي)'
            : 'الوضع الفعلي مفعّل (تقديم مباشر على لنكد إن)'}
        </Text>
        <Text style={styles.modeBody}>
          {settings.dryRunMode
            ? 'يمر التطبيق على الوظائف ويفحص النماذج دون ضغط إرسال. يمكنك تغييره من تبويب الإعدادات متى ما أردت.'
            : 'يقدم تلقائياً بسيرتك المحفوظة في لنكد إن مع فاصل عشوائي 45 إلى 120 ثانية ويتوقف مؤقتاً دون فقدان النموذج عند الحاجة لتدخل يدوي.'}
        </Text>
      </View>

      {pausedForCaptcha && (
        <View style={styles.captchaBanner}>
          <Text style={styles.captchaTitle}>🚨 تحقق أمني مطلوب</Text>
          <Text style={styles.captchaBody}>
            افتح تبويب «لنكد إن»، حل الكابتشا في الصفحة، ثم عد هنا واضغط «متابعة الدفعة».
          </Text>
          <Pressable onPress={resumeAfterCaptcha} style={styles.resumeButton}>
            <Text style={styles.resumeButtonText}>متابعة الدفعة</Text>
          </Pressable>
        </View>
      )}

      {pausedJob && !pausedForCaptcha && (
        <View style={styles.captchaBanner}>
          <Text style={styles.captchaTitle}>
            ⏸️ توقف مؤقت — {pausedJob.title}
          </Text>
          <Text style={styles.captchaBody}>
            {pausedJob.errorCode ? `[${pausedJob.errorCode}] ` : ''}
            {pausedJob.reason}
            {pausedJob.questionLabel ? `\nالسؤال: ${pausedJob.questionLabel}` : ''}
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable
              onPress={() => {
                router.push('/(tabs)/linkedin');
                retryPausedJob();
              }}
              style={[styles.resumeButton, { flex: 1 }]}
            >
              <Text style={styles.resumeButtonText}>إعادة المحاولة</Text>
            </Pressable>
            <Pressable
              onPress={skipPausedJob}
              style={[
                styles.resumeButton,
                { flex: 1, backgroundColor: '#b45309' },
              ]}
            >
              <Text style={styles.resumeButtonText}>تخطي الوظيفة</Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* Daily Summary Metrics */}
      <View style={styles.metricsRow}>
        <SummaryMetricCard
          label={settings.dryRunMode ? t('home.dryRun') : t('home.applied')}
          value={
            settings.dryRunMode ? todayStats.dryRun : todayStats.applied
          }
          tone="emerald"
        />
        <SummaryMetricCard
          label={t('home.skipped')}
          value={todayStats.skipped}
          tone="slate"
        />
        <SummaryMetricCard
          label={t('home.failed')}
          value={todayStats.failed}
          tone="rose"
        />
      </View>

      {/* Primary Action Button */}
      {isRunning ? (
        <Pressable
          onPress={() => stopBatch()}
          style={({ pressed }) => [
            styles.stopButton,
            pressed && styles.buttonPressed,
          ]}
        >
          <Text style={styles.primaryButtonText}>{t('home.stopBatch')}</Text>
        </Pressable>
      ) : isAuthenticated ? (
        <Pressable
          onPress={() => startBatch()}
          style={({ pressed }) => [
            styles.primaryButton,
            pressed && styles.buttonPressed,
          ]}
        >
          <Text style={styles.primaryButtonText}>
            {settings.dryRunMode ? t('home.startDryRun') : t('home.startLive')}
          </Text>
        </Pressable>
      ) : (
        <Pressable
          onPress={() => router.push('/(tabs)/linkedin')}
          style={({ pressed }) => [
            styles.primaryButton,
            pressed && styles.buttonPressed,
          ]}
        >
          <Text style={styles.primaryButtonText}>{t('home.openLinkedin')}</Text>
        </Pressable>
      )}

      {/* Live Batch Progress / Last Status */}
      {(isRunning || statusMessage.length > 0) && (
        <View
          style={[
            styles.statusCard,
            phase === 'stopped_security' || phase === 'stopped_failures'
              ? styles.statusCardAlert
              : null,
          ]}
        >
          <View style={styles.statusHeader}>
            <Text style={styles.statusHeading}>
              {isRunning ? 'حالة الدفعة الجارية' : 'آخر تحديث'}
            </Text>
            {isRunning && (
              <Text style={styles.progressCounter}>
                {processedInBatch} / {batchTarget}
              </Text>
            )}
          </View>

          {currentJobTitle && (
            <Text style={styles.currentJob}>{currentJobTitle}</Text>
          )}

          {countdownSeconds > 0 && (
            <Text style={styles.countdownText}>
              الانتظار العشوائي قبل الطلب التالي: {countdownSeconds} ثانية
            </Text>
          )}

          {statusMessage.length > 0 && (
            <Text style={styles.statusMessage}>{statusMessage}</Text>
          )}
        </View>
      )}

      {/* Safety Rules Quick Recap */}
      <View style={styles.infoCard}>
        <Text style={styles.infoTitle}>ضوابط الأمان المفعّلة في «سعي»</Text>
        <Text style={styles.infoBody}>
          • فاصل عشوائي بين 45 و120 ثانية بين كل طلب وآخر مع استراحة طويلة كل 4–5 وظائف.{'\n'}
          • توقف فوري وإشعار عند ظهور كابتشا أو تحقق أمني أو 3 أخطاء متتالية.{'\n'}
          • تخطي النماذج ذات الأسئلة الإضافية بدون أي تخمين وتسجيلها «تحتاج تدخل يدوي».{'\n'}
          • عدم تكرار نفس الوظيفة أو نفس الشركة خلال 30 يوماً (في التقديم الفعلي).
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  content: {
    padding: 16,
    gap: 14,
  },
  headerBlock: {
    gap: 4,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: '#0f172a',
    textAlign: 'right',
  },
  subtitle: {
    fontSize: 13,
    color: '#475569',
    textAlign: 'right',
  },
  modeCard: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 13,
    gap: 4,
  },
  modeCardDry: {
    backgroundColor: '#fffbeb',
    borderColor: '#fde68a',
  },
  modeCardLive: {
    backgroundColor: '#ecfdf5',
    borderColor: '#a7f3d0',
  },
  modeTitle: {
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'right',
  },
  modeTitleDry: {
    color: '#92400e',
  },
  modeTitleLive: {
    color: '#065f46',
  },
  modeBody: {
    fontSize: 12,
    color: '#475569',
    textAlign: 'right',
    lineHeight: 19,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  primaryButton: {
    minHeight: 52,
    backgroundColor: '#059669',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  stopButton: {
    minHeight: 52,
    backgroundColor: '#be123c',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  buttonPressed: {
    opacity: 0.88,
  },
  primaryButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  statusCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 16,
    padding: 14,
    gap: 6,
  },
  statusCardAlert: {
    backgroundColor: '#fef2f2',
    borderColor: '#fecaca',
  },
  statusHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statusHeading: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
  },
  progressCounter: {
    fontSize: 14,
    fontWeight: '700',
    color: '#059669',
    fontVariant: ['tabular-nums'],
  },
  currentJob: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1e293b',
    textAlign: 'right',
  },
  countdownText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#047857',
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  statusMessage: {
    fontSize: 13,
    color: '#475569',
    textAlign: 'right',
    lineHeight: 20,
  },
  infoCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 16,
    padding: 16,
    gap: 6,
  },
  infoTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
    textAlign: 'right',
  },
  infoBody: {
    fontSize: 12,
    color: '#475569',
    textAlign: 'right',
    lineHeight: 21,
  },
  captchaBanner: {
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  captchaTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#991b1b',
    textAlign: 'right',
  },
  captchaBody: {
    fontSize: 13,
    color: '#7f1d1d',
    textAlign: 'right',
    lineHeight: 20,
  },
  resumeButton: {
    minHeight: 46,
    backgroundColor: '#059669',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resumeButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
});
