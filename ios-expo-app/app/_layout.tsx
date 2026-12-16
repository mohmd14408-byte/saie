import '@/lib/i18n';
import React, { useEffect, useState } from 'react';
import * as Sentry from '@sentry/react-native';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { initializeDatabase } from '@/db/client';
import { ensureArabicRtl } from '@/lib/rtl';
import { RunProvider } from '@/lib/RunContext';
import { initPrivacySafeSentry } from '@/lib/sentry';

// Initialize Sentry at module top-level before rendering any screens
initPrivacySafeSentry();

SplashScreen.preventAutoHideAsync().catch(() => {});

function RootLayout() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      ensureArabicRtl();
      initializeDatabase();
    } catch (error) {
      Sentry.captureException(error);
    } finally {
      setReady(true);
      SplashScreen.hideAsync().catch(() => {});
    }
  }, []);

  if (!ready) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <RunProvider>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
        </Stack>
      </RunProvider>
    </SafeAreaProvider>
  );
}

export default Sentry.wrap(RootLayout);
