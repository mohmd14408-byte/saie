import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { LinkedInSessionState } from '@/lib/linkedinSession';

interface SessionStatusBarProps {
  state: LinkedInSessionState;
}

export function SessionStatusBar({ state }: SessionStatusBarProps) {
  const { t } = useTranslation();

  const config = {
    authenticated: {
      bg: '#ecfdf5',
      border: '#a7f3d0',
      text: '#065f46',
      label: t('linkedin.statusAuthenticated'),
    },
    logged_out: {
      bg: '#f8fafc',
      border: '#cbd5e1',
      text: '#334155',
      label: t('linkedin.statusLoggedOut'),
    },
    security_challenge: {
      bg: '#fef2f2',
      border: '#fecaca',
      text: '#991b1b',
      label: t('linkedin.statusChallenge'),
    },
    unknown: {
      bg: '#fffbeb',
      border: '#fde68a',
      text: '#92400e',
      label: t('linkedin.statusUnknown'),
    },
    loading: {
      bg: '#f8fafc',
      border: '#e2e8f0',
      text: '#475569',
      label: t('linkedin.statusLoading'),
    },
  }[state];

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: config.bg, borderColor: config.border },
      ]}
    >
      <Text style={[styles.label, { color: config.text }]}>{config.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'right',
  },
});
