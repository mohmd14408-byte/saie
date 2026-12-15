export type AppTab = 'ios' | 'summary' | 'history' | 'settings' | 'agent';

export type LogStatus = 'applied' | 'failed' | 'ready';

export type CompanySizeFilter =
  | 'all'
  | 'large'
  | 'medium'
  | 'small';

export interface FixedResumeFile {
  fileName: string;
  fileSizeLabel: string;
  uploadedAt: string;
  fileUrl: string;
  isDefaultAsset: boolean;
  locked: true;
}

export interface LinkedInQuickAnswers {
  fullName: string;
  fullNameEn: string;
  email: string;
  phone: string;
  linkedinUrl: string;
  expectedSalarySar: string;
  noticePeriodDays: string;
  yearsHrExperience: string;
  willingToRelocate: string;
  gpaForFormsOnly: string;
  englishLevelForFormsOnly: string;
}

export interface AutoApplyConfig {
  jobTitles: string[];
  city: string;
  companySize: CompanySizeFilter;
  excludedKeywords: string[];
  requireCvUploadOnly: boolean;
  scheduleEnabled: boolean;
  morningTime: string;
  platforms: string[];
  quickAnswers: LinkedInQuickAnswers;
}

export interface ApplicationLogEntry {
  id: string;
  dedupeKey: string;
  title: string;
  company: string;
  companySizeLabel: string;
  city: string;
  platform: string;
  applyUrl: string;
  contactEmail: string;
  requiresCvUpload: boolean;
  date: string; // YYYY-MM-DD
  timestamp: string; // ISO
  status: LogStatus;
  failureReason?: string;
  summary?: string;
}

export interface MorningRunReport {
  id: string;
  date: string; // YYYY-MM-DD
  ranAt: string; // ISO
  scannedCount: number;
  readyOrAppliedCount: number;
  failedCount: number;
  skippedDuplicateCount: number;
  sources: Array<{ title: string; uri: string }>;
}
