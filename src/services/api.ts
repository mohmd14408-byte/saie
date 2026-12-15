import type {
  ApplicationLogEntry,
  AutoApplyConfig,
  MorningRunReport,
} from '../types';

export interface MorningScanResponse {
  entries: ApplicationLogEntry[];
  report: MorningRunReport;
}

export async function runMorningWebScan(
  config: AutoApplyConfig,
  existingDedupeKeys: string[]
): Promise<MorningScanResponse> {
  const response = await fetch('/api/morning/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jobTitles: config.jobTitles,
      city: config.city,
      companySize: config.companySize,
      excludedKeywords: config.excludedKeywords,
      requireCvUploadOnly: config.requireCvUploadOnly,
      platforms: config.platforms,
      existingDedupeKeys,
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      typeof data?.error === 'string'
        ? data.error
        : `تعذر إتمام الفحص الصباحي (رمز ${response.status}).`
    );
  }
  return data as MorningScanResponse;
}
