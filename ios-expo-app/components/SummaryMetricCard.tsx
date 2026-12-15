import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

interface SummaryMetricCardProps {
  label: string;
  value: number;
  tone?: 'emerald' | 'slate' | 'rose';
}

export function SummaryMetricCard({
  label,
  value,
  tone = 'slate',
}: SummaryMetricCardProps) {
  const valueColor =
    tone === 'emerald' ? '#047857' : tone === 'rose' ? '#be123c' : '#0f172a';

  return (
    <View style={styles.card}>
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.value, { color: valueColor }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  label: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '500',
    marginBottom: 6,
  },
  value: {
    fontSize: 24,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
