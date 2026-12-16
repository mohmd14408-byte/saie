import AsyncStorage from '@react-native-async-storage/async-storage';
import { z } from 'zod';

const SETTINGS_STORAGE_KEY = 'sai_user_settings_v1';

export const settingsSchema = z.object({
  jobTitle: z.string().trim().min(2, 'أدخل نوع الوظيفة (حرفين على الأقل)'),
  city: z.string().trim().min(2, 'أدخل اسم المدينة'),
  excludedKeywordsText: z.string(),
  dailyLimit: z
    .number({ invalid_type_error: 'يجب أن يكون رقماً صحيحاً' })
    .int('يجب أن يكون رقماً صحيحاً')
    .min(1, 'الحد الأدنى 1')
    .max(50, 'الحد الأقصى 50'),
  dryRunMode: z.boolean(),
  autoStartOnLaunch: z.boolean(),
});

export type AppSettings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: AppSettings = {
  jobTitle: 'أخصائي موارد بشرية',
  city: 'الرياض',
  excludedKeywordsText: 'تمهير، تدريب تعاوني، Intern، Senior، Director، مبيعات',
  dailyLimit: 12,
  dryRunMode: true,
  autoStartOnLaunch: false,
};

export function parseExcludedKeywords(raw: string): string[] {
  return raw
    .split(/[،,\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Loads settings from AsyncStorage (strictly non-sensitive preferences only — never passwords).
 */
export async function loadSettings(): Promise<AppSettings> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    const validated = settingsSchema.safeParse({
      ...DEFAULT_SETTINGS,
      ...parsed,
    });
    return validated.success ? validated.data : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const validated = settingsSchema.parse(settings);
  await AsyncStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(validated));
}
