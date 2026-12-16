import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { ApplicationRow, ApplicationStatus } from '@/db/schema';

const STATUS_LABELS: Record<ApplicationStatus, string> = {
  applied: 'تم التقديم',
  dry_run: 'تجربة ناجحة (بدون إرسال)',
  manual_required: 'تحتاج تدخل يدوي',
  skipped: 'تم التخطي',
  failed: 'فشل',
};

function escapeCsvCell(value: string | null | undefined): string {
  const safe = String(value ?? '').replace(/"/g, '""');
  return `"${safe}"`;
}

export function buildApplicationsCsv(rows: ApplicationRow[]): string {
  const header = [
    'التاريخ',
    'اسم الوظيفة',
    'الشركة',
    'المدينة',
    'الحالة',
    'الوضع',
    'السبب',
    'الرابط',
  ];

  const lines = rows.map((row) =>
    [
      row.appliedDate,
      row.title,
      row.company,
      row.city,
      STATUS_LABELS[row.status] ?? row.status,
      row.isDryRun ? 'تجربة' : 'فعلي',
      row.reason ?? '',
      row.jobUrl,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  // Include UTF-8 BOM so Excel/Numbers opens Arabic text cleanly
  return `\uFEFF${header.map(escapeCsvCell).join(',')}\n${lines.join('\n')}`;
}

export async function exportApplicationsCsv(
  rows: ApplicationRow[]
): Promise<{ shared: boolean; filePath: string }> {
  const csv = buildApplicationsCsv(rows);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const baseDir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory ?? '';
  const filePath = `${baseDir}sai-applications-${dateStamp}.csv`;

  await FileSystem.writeAsStringAsync(filePath, csv, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  const available = await Sharing.isAvailableAsync();
  if (available) {
    await Sharing.shareAsync(filePath, {
      mimeType: 'text/csv',
      dialogTitle: 'تصدير سجل التقديم — سعي',
      UTI: 'public.comma-separated-values-text',
    });
    return { shared: true, filePath };
  }

  return { shared: false, filePath };
}
