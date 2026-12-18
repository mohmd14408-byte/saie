import { Alert } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { z } from 'zod';

const GROQ_KEY = 'sai.groqApiKey';
let keyReadFailed = false;

async function readGroqKey(): Promise<string> {
  try {
    const key = await SecureStore.getItemAsync(GROQ_KEY);
    keyReadFailed = false;
    return key || '';
  } catch {
    if (!keyReadFailed) {
      Alert.alert('تعذر قراءة مفتاح Groq',
        'سيستخدم التطبيق خادم Gemini احتياطياً. لن يُحذف المفتاح المحفوظ عند حفظ الإعدادات والخانة فارغة. أعد فتح التطبيق للمحاولة مجدداً.');
    }
    keyReadFailed = true;
    return '';
  }
}

const SETTINGS_STORAGE_KEY = 'sai_user_settings_v1';

export const settingsSchema = z.object({
  smartFilter: z.boolean(),
  resumeHosts: z.string(),
  watchBoards:z.boolean(), boardUrls: z.string(), targetCompanies: z.string(), blockedCompanies: z.string(),
  jobTitle: z.string().trim().min(2, 'أدخل نوع الوظيفة (حرفين على الأقل)'),
  city: z.string().trim().min(2, 'أدخل اسم المدينة'),
  excludedKeywordsText: z.string(),
  dailyLimit: z
    .number({ invalid_type_error: 'يجب أن يكون رقماً صحيحاً' })
    .int('يجب أن يكون رقماً صحيحاً')
    .min(1, 'الحد الأدنى 1')
    .max(50, 'الحد الأقصى 50'),
  dryRunMode: z.boolean(),
  includeExternalJobs: z.boolean(),
  autoStartOnLaunch: z.boolean(),
  aiFormAgentEnabled: z.boolean(),
  manualTapToAvoidCaptcha: z.boolean(),
  groqApiKey: z.string(),
  aiAgentUrl: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  yearsOfExperience: z.string(),
  expectedSalarySar: z.string(),
  currentMonthlySalarySar: z.string(),
  ageYears: z.string(),
  recruitmentYears: z.string(),
  workforcePlanningExperience: z.string(),
  noticePeriod: z.string(),
  nationality: z.string(),
  englishLevel: z.string(),
  phone: z.string(),
  email: z.string(),
  linkedinUrl: z.string(),
  githubUrl: z.string(),
  extraNotes: z.string(),
  willingToRelocate: z.boolean(),
});

export type AppSettings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: AppSettings = {
  smartFilter: true,
  resumeHosts: '',
  watchBoards:false, boardUrls: '', targetCompanies: '', blockedCompanies: '',
  jobTitle: 'أخصائي موارد بشرية',
  city: 'الرياض',
  excludedKeywordsText: 'تمهير، تدريب تعاوني، Intern، Senior، Director، مبيعات',
  dailyLimit: 12,
  dryRunMode: true,
  includeExternalJobs: true,
  autoStartOnLaunch: false,
  aiFormAgentEnabled: true,
  manualTapToAvoidCaptcha: false,
  groqApiKey: '',
  aiAgentUrl: '',
  firstName: 'Mohammed',
  lastName: 'Albahlal',
  yearsOfExperience: '2',
  expectedSalarySar: '7000',
  currentMonthlySalarySar: '',
  ageYears: '',
  recruitmentYears: '',
  workforcePlanningExperience: '',
  noticePeriod: 'فوري / متاح مباشرة',
  nationality: 'سعودي',
  englishLevel: 'جيد جداً',
  phone: '',
  email: '',
  linkedinUrl: '',
  githubUrl: '',
  extraNotes: '',
  willingToRelocate: true,
};

export function parseExcludedKeywords(raw: string): string[] {
  return raw
    .split(/[،,\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Loads settings from AsyncStorage (strictly non-sensitive career preferences — never passwords).
 */
export async function loadSettings(): Promise<AppSettings> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const groqApiKey = await readGroqKey();
    const validated = settingsSchema.safeParse({
      ...DEFAULT_SETTINGS,
      ...parsed,
      groqApiKey: groqApiKey || '',
    });
    return validated.success ? validated.data : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const { groqApiKey, ...validated } = settingsSchema.parse(settings);
  const key = groqApiKey.trim();
  if (key) {
    await SecureStore.setItemAsync(GROQ_KEY, key);
    keyReadFailed = false;
  } else if (!keyReadFailed) {
    await SecureStore.deleteItemAsync(GROQ_KEY);
  }
  await AsyncStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(validated));
}
