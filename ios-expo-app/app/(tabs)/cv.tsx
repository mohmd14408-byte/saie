import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

/**
 * Read-only CV reference screen (عرض فقط).
 * Strictly NEVER uploads, alters, reformats, or replaces the user's CV.
 * Applications on LinkedIn use the exact CV already saved in the user's LinkedIn account.
 */
export default function CvReadOnlyScreen() {
  const { t } = useTranslation();

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.lockNotice}>
        <Text style={styles.lockTitle}>عرض فقط — بدون رفع أو تعديل</Text>
        <Text style={styles.lockBody}>{t('cv.readonlyNote')}</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.name}>MOHAMMED MOUSA ALBAHLAL</Text>
        <Text style={styles.meta}>الرياض، المملكة العربية السعودية</Text>
        <Text style={styles.meta}>
          تُستخدم سيرتك الذاتية الأصلية المحفوظة في لنكد إن كما هي 100%.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>التعليم</Text>
        <Text style={styles.body}>
          بكالوريوس الموارد البشرية — جامعة المجمعة (2019 – 2023)
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>الخبرات العملية</Text>
        <Text style={styles.itemTitle}>باحث اجتماعي (مشروع بعقد محدد)</Text>
        <Text style={styles.meta}>جمعية البر الخيرية بالزلفي · 02/2024 – 05/2024</Text>

        <View style={styles.divider} />

        <Text style={styles.itemTitle}>مساعد موارد بشرية (HR Assistant)</Text>
        <Text style={styles.meta}>شركة أمار الغذائية (دومينوز) · الرياض · 12/2022 – 09/2023</Text>

        <View style={styles.divider} />

        <Text style={styles.itemTitle}>منسق إداري ومالي</Text>
        <Text style={styles.meta}>شركة سنابل الأمن للأثاث · الرياض · 09/2018 – 12/2018</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>المهارات (مرتّبة عمودياً كما في سيرتك)</Text>
        <Text style={styles.body}>
          • HR Operations & Policies{'\n'}
          • Recruitment & Onboarding{'\n'}
          • Records Management & Reporting{'\n'}
          • HRIS Systems & Google Workspace{'\n'}
          • MS Excel (Advanced Data Analysis){'\n'}
          • MS Word (Advanced Documentation){'\n'}
          • Professional Communication{'\n'}
          • Problem Solving & Decision Making{'\n'}
          • Teamwork & Collaboration{'\n'}
          • Time Management{'\n'}
          • Organizational Skills
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>الشهادات والدورات</Text>
        <Text style={styles.body}>
          • CIPD Level 3 Foundation Certificate in People Practice – ICS Learn (قيد الدراسة){'\n'}
          • Business Communications Course – HP Foundation (2025){'\n'}
          • Customer Service and Call Center English – Alison (2025){'\n'}
          • MS Excel for Data Analysis & Spreadsheet Management (2025){'\n'}
          • MS Word for Advanced Document Creation (2025)
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>اللغات</Text>
        <Text style={styles.body}>العربية · الإنجليزية</Text>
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
    gap: 12,
  },
  lockNotice: {
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
    borderRadius: 14,
    padding: 14,
    gap: 4,
  },
  lockTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#065f46',
    textAlign: 'right',
  },
  lockBody: {
    fontSize: 12,
    color: '#047857',
    textAlign: 'right',
    lineHeight: 19,
  },
  card: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 14,
    padding: 14,
    gap: 6,
  },
  name: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
    textAlign: 'right',
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
    textAlign: 'right',
  },
  itemTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1e293b',
    textAlign: 'right',
  },
  meta: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'right',
  },
  body: {
    fontSize: 13,
    color: '#334155',
    textAlign: 'right',
    lineHeight: 22,
  },
  divider: {
    height: 1,
    backgroundColor: '#f1f5f9',
    marginVertical: 4,
  },
});
