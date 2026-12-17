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
    startBatch,
    stopBatch,
  } = useRunContext();

  const isRunning =
    phase === 'searching' ||
    phase === 'processing' ||
    phase === 'waiting_delay';

  const missing = [
    !settings.linkedinUrl.trim() && 'رابط LinkedIn',
    !settings.ageYears.trim() && 'العمر',
    !settings.currentMonthlySalarySar.trim() && 'الراتب الحالي',
    !settings.recruitmentYears.trim() && 'سنوات التوظيف',
    !settings.workforcePlanningExperience && 'تخطيط القوى العاملة',
  ].filter(Boolean);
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
            : 'يقدم تلقائياً بسيرتك المحفوظة في لنكد إن مع فاصل عشوائي 45 إلى 120 ثانية بين الطلبات الناجحة. عند تعذّر إكمال طلب، يُسجّل السبب ويتابع الدفعة.'}
        </Text>
      </View>

      {missing.length > 0 && !isRunning && (
        <Pressable style={styles.infoCard} onPress={() => router.push('/(tabs)/settings')} accessibilityRole="button">
          <Text style={styles.infoTitle}>بيانات ناقصة قد تمنع إكمال بعض الطلبات</Text>
          <Text style={styles.infoBody}>{missing.join('، ')}</Text>
          <Text style={styles.profileLink}>أكمل بياناتك في الإعدادات</Text>
        </Pressable>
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
            phase === 'stopped_security'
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
          • تتوقف الدفعة عند طلب تحقق أمني من لنكد إن.{'\n'}
          • عند نقص إجابة إلزامية، يتخطى التطبيق الوظيفة ويحفظ السبب في السجل.{'\n'}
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
  profileLink: { textAlign: 'right', color: '#047857', fontWeight: '700' },
});
