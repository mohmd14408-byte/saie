import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { SummaryMetricCard } from '@/components/SummaryMetricCard';

export default function HomeScreen() {
  const { t } = useTranslation();
  const router = useRouter();

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.headerBlock}>
        <Text style={styles.title}>{t('home.title')}</Text>
        <Text style={styles.subtitle}>{t('home.subtitle')}</Text>
      </View>

      <View style={styles.metricsRow}>
        <SummaryMetricCard label={t('home.applied')} value={0} tone="emerald" />
        <SummaryMetricCard label={t('home.skipped')} value={0} tone="slate" />
        <SummaryMetricCard label={t('home.failed')} value={0} tone="rose" />
      </View>

      <Pressable
        onPress={() => router.push('/(tabs)/linkedin')}
        style={({ pressed }) => [
          styles.primaryButton,
          pressed && styles.primaryButtonPressed,
        ]}
      >
        <Text style={styles.primaryButtonText}>{t('home.openLinkedin')}</Text>
      </Pressable>

      <View style={styles.infoCard}>
        <Text style={styles.infoTitle}>{t('home.stepNoteTitle')}</Text>
        <Text style={styles.infoBody}>{t('home.stepNoteBody')}</Text>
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
    gap: 16,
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
    fontSize: 14,
    color: '#475569',
    textAlign: 'right',
    lineHeight: 21,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  primaryButton: {
    minHeight: 50,
    backgroundColor: '#059669',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  primaryButtonPressed: {
    opacity: 0.88,
  },
  primaryButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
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
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
    textAlign: 'right',
  },
  infoBody: {
    fontSize: 13,
    color: '#475569',
    textAlign: 'right',
    lineHeight: 21,
  },
});
