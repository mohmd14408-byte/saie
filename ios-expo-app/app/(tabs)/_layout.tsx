import React from 'react';
import { Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { NavSvgIcon } from '@/components/NavSvgIcon';

export default function TabsLayout() {
  const { t } = useTranslation();

  return (
    <Tabs
      screenOptions={{
        lazy: false,
        freezeOnBlur: false,
        headerTitleAlign: 'center',
        headerStyle: {
          backgroundColor: '#ffffff',
        },
        headerTitleStyle: {
          fontSize: 17,
          fontWeight: '700',
          color: '#0f172a',
        },
        tabBarActiveTintColor: '#059669',
        tabBarInactiveTintColor: '#64748b',
        tabBarStyle: {
          backgroundColor: '#ffffff',
          borderTopColor: '#e2e8f0',
          height: 82,
          paddingTop: 8,
          paddingBottom: 22,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('tabs.home'),
          tabBarIcon: ({ color }) => <NavSvgIcon name="home" color={color} />,
        }}
      />
      <Tabs.Screen
        name="linkedin"
        options={{
          title: t('tabs.linkedin'),
          tabBarIcon: ({ color }) => (
            <NavSvgIcon name="linkedin" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="history"
        options={{
          title: t('tabs.history'),
          tabBarIcon: ({ color }) => (
            <NavSvgIcon name="history" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="cv"
        options={{
          title: t('tabs.cv'),
          tabBarIcon: ({ color }) => <NavSvgIcon name="cv" color={color} />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: t('tabs.settings'),
          tabBarIcon: ({ color }) => (
            <NavSvgIcon name="settings" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="test-touch"
        options={{
          title: 'Test',
          tabBarIcon: ({ color }) => <NavSvgIcon name="test" color={color} />,
        }}
      />
    </Tabs>
  );
}
