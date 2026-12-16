import 'dotenv/config';
import express from 'express';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

function createGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('لم يتم العثور على مفتاح GEMINI_API_KEY في إعدادات الخادم.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractJsonArray(rawText: string): unknown[] {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;
  const start = candidate.indexOf('[');
  const end = candidate.lastIndexOf(']');
  if (start === -1 || end === -1 || end <= start) {
    return [];
  }
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function normalizeDedupeKey(company: string, title: string): string {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .replace(/\s+/g, ' ');
  return `${clean(company)}::${clean(title)}`;
}

function formatApiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (
    msg.includes('API_KEY_INVALID') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('403')
  ) {
    return {
      status: 403,
      message: 'مفتاح Gemini API غير صالح أو يفتقر للصلاحيات.',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      message: 'تم تجاوز حد الطلبات المؤقت. حاول مجدداً بعد لحظات.',
    };
  }
  return {
    status: 500,
    message: msg || 'حدث خطأ غير متوقع أثناء فحص الشواغر.',
  };
}

const COMPANY_SIZE_PROMPT_MAP: Record<string, string> = {
  all: 'جميع أحجام الشركات (الكبرى والهيئات، والمتوسطة، والصغيرة والناشئة)',
  large: 'الشركات الكبرى والهيئات فقط',
  medium: 'الشركات المتوسطة والنامية',
  small: 'الشركات الصغيرة والناشئة',
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Read-only Expo iOS project explorer & 1-click ZIP packager (strictly confined to ios-expo-app/)
  const EXPO_PROJECT_DIR = path.resolve(__dirname, 'ios-expo-app');
  const EXPO_IGNORED_DIRS = new Set(['node_modules', '.expo', '.git', 'ios', 'android', 'dist']);

  async function collectExpoProjectFiles(
    currentDir: string,
    relativePrefix = ''
  ): Promise<Array<{ path: string; content: string; sizeBytes: number }>> {
    const resolvedDir = path.resolve(currentDir);
    if (
      resolvedDir !== EXPO_PROJECT_DIR &&
      !resolvedDir.startsWith(EXPO_PROJECT_DIR + path.sep)
    ) {
      return [];
    }

    const entries = await fs.readdir(resolvedDir, { withFileTypes: true });
    const collected: Array<{ path: string; content: string; sizeBytes: number }> = [];

    for (const entry of entries) {
      if (EXPO_IGNORED_DIRS.has(entry.name)) continue;
      const fullPath = path.resolve(resolvedDir, entry.name);
      if (!fullPath.startsWith(EXPO_PROJECT_DIR + path.sep)) continue;

      const relPath = relativePrefix ? `${relativePrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        const nested = await collectExpoProjectFiles(fullPath, relPath);
        collected.push(...nested);
      } else if (entry.isFile()) {
        const content = await fs.readFile(fullPath, 'utf8');
        collected.push({
          path: relPath,
          content,
          sizeBytes: Buffer.byteLength(content, 'utf8'),
        });
      }
    }

    return collected.sort((a, b) => a.path.localeCompare(b.path));
  }

  app.get('/api/expo-project/files', async (_req, res) => {
    try {
      const files = (await collectExpoProjectFiles(EXPO_PROJECT_DIR)).filter(
        (f) => f.path !== 'package-lock.json'
      );
      res.json({
        step: 1,
        projectName: 'sai-ios',
        files,
      });
    } catch {
      res.status(500).json({ error: 'تعذر قراءة ملفات مشروع Expo.' });
    }
  });

  app.get('/api/expo-project/download', async (_req, res) => {
    try {
      const files = await collectExpoProjectFiles(EXPO_PROJECT_DIR);
      const zip = new JSZip();
      for (const file of files) {
        zip.file(`sai-ios/${file.path}`, file.content);
      }
      const buffer = await zip.generateAsync({ type: 'nodebuffer' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="sai-ios-expo-step1.zip"'
      );
      res.send(buffer);
    } catch {
      res.status(500).json({ error: 'تعذر تجهيز ملف مشروع Expo للتحميل.' });
    }
  });

  // Morning Live Web Scan: discovers real jobs in Riyadh (or selected city) across LinkedIn & Saudi boards,
  // enforces excluded keywords, CV-upload requirement, and deduplication against previous applications.
  app.post('/api/morning/run', async (req, res) => {
    try {
      const {
        jobTitles = ['أخصائي موارد بشرية', 'HR Assistant'],
        city = 'الرياض',
        companySize = 'all',
        excludedKeywords = [],
        requireCvUploadOnly = true,
        platforms = ['LinkedIn', 'Bayt', 'Jadarat'],
        existingDedupeKeys = [],
      } = req.body ?? {};

      const cleanTitles = Array.isArray(jobTitles)
        ? jobTitles.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).slice(0, 8)
        : ['أخصائي موارد بشرية'];
      const cleanExcluded = Array.isArray(excludedKeywords)
        ? excludedKeywords.filter((k): k is string => typeof k === 'string' && k.trim().length > 0).slice(0, 20)
        : [];
      const cleanPlatforms = Array.isArray(platforms)
        ? platforms.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
        : ['LinkedIn', 'Bayt', 'Jadarat'];
      const existingSet = new Set<string>(
        Array.isArray(existingDedupeKeys)
          ? existingDedupeKeys.filter((k): k is string => typeof k === 'string')
          : []
      );

      const sizeInstruction = COMPANY_SIZE_PROMPT_MAP[String(companySize)] || COMPANY_SIZE_PROMPT_MAP.all;

      const ai = createGeminiClient();
      const searchPrompt = `أنت باحث توظيف دقيق للسوق السعودي.
ابحث الآن عبر بحث جوجل عن أحدث الشواغر الوظيفية الحقيقية المطروحة مؤخراً (آخر 24 ساعة إلى 7 أيام) حسب الشروط التالية:
- المسميات الوظيفية المطلوبة: ${cleanTitles.join('، ')}
- المدينة: ${String(city).slice(0, 80)}
- حجم الشركات: ${sizeInstruction}
- المنصات المستهدفة: ${cleanPlatforms.join('، ')}
- كلمات يجب تجنّبها: ${cleanExcluded.length > 0 ? cleanExcluded.join('، ') : 'لا يوجد'}
- شرط مهم: تحقّق لكل شاغر هل يقبل رفع السيرة الذاتية (CV) في التقديم (مثل LinkedIn Easy Apply أو Bayt أو بريد إلكتروني مباشر للتوظيف) أم يحوّل لموقع تسجيل خارجي معقد بدون رفع مباشر.

أعد قائمة من 7 إلى 10 شواغر حقيقية وجدت لها نتائج فعلية في البحث فقط (لا تخترع شواغر أو إيميلات أو روابط وهمية).
أخرج JSON Array صافي داخل كتلة \`\`\`json فقط بهذا الشكل:
[
  {
    "title": "المسمى الوظيفي كما ورد",
    "company": "اسم الشركة أو الجهة",
    "companySizeLabel": "كبرى أو متوسطة أو صغيرة",
    "city": "المدينة",
    "platform": "LinkedIn أو Bayt أو Jadarat أو إيميل مباشر أو موقع الشركة",
    "applyUrl": "الرابط المباشر للشاغر إن وجد في نتائج البحث، وإلا فارغ",
    "contactEmail": "بريد التوظيف إن وجد في الإعلان، وإلا فارغ",
    "requiresCvUpload": true,
    "cvCheckNote": "سبب قصير يوضح هل تقبل رفع CV مباشرة أو لماذا لا تقبل",
    "summary": "سطر واحد يصف الشاغر"
  }
]`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: searchPrompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      });

      const parsed = extractJsonArray(response.text ?? '');
      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const sources = chunks
        .map((c: { web?: { uri?: string; title?: string } }) => ({
          title: c.web?.title ?? 'مصدر التوظيف',
          uri: c.web?.uri ?? '',
        }))
        .filter((s: { uri: string }) => Boolean(s.uri))
        .slice(0, 8);

      const today = new Date().toISOString().slice(0, 10);
      const nowIso = new Date().toISOString();
      const batchSeen = new Set<string>();

      let skippedDuplicateCount = 0;
      const entries: Array<{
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
        date: string;
        timestamp: string;
        status: 'ready' | 'failed';
        failureReason?: string;
        summary?: string;
      }> = [];

      parsed
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .forEach((item, idx) => {
          const title =
            typeof item.title === 'string' && item.title.trim()
              ? item.title.trim()
              : 'أخصائي موارد بشرية';
          const company =
            typeof item.company === 'string' && item.company.trim()
              ? item.company.trim()
              : 'شركة في القطاع الخاص';
          const jobCity =
            typeof item.city === 'string' && item.city.trim()
              ? item.city.trim()
              : String(city);
          const summary = typeof item.summary === 'string' ? item.summary.trim() : '';
          const cvCheckNote =
            typeof item.cvCheckNote === 'string' ? item.cvCheckNote.trim() : '';
          const platform =
            typeof item.platform === 'string' && item.platform.trim()
              ? item.platform.trim()
              : 'LinkedIn';
          const companySizeLabel =
            typeof item.companySizeLabel === 'string' && item.companySizeLabel.trim()
              ? item.companySizeLabel.trim()
              : 'متوسطة';
          const rawUrl = typeof item.applyUrl === 'string' ? item.applyUrl.trim() : '';
          const safeUrl =
            rawUrl.startsWith('http://') || rawUrl.startsWith('https://')
              ? rawUrl
              : `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(
                  `${title} ${company}`
                )}&location=${encodeURIComponent(jobCity)}&f_TPR=r604800`;
          const contactEmail =
            typeof item.contactEmail === 'string' ? item.contactEmail.trim() : '';
          const requiresCvUpload =
            item.requiresCvUpload !== false || Boolean(contactEmail);

          const dedupeKey = normalizeDedupeKey(company, title);

          // 1. Strict deduplication against previously logged applications
          if (existingSet.has(dedupeKey) || batchSeen.has(dedupeKey)) {
            skippedDuplicateCount += 1;
            return;
          }
          batchSeen.add(dedupeKey);

          // 2. Enforce excluded keywords filter
          const haystack = `${title} ${company} ${jobCity} ${summary}`.toLowerCase();
          const hitExcluded = cleanExcluded.find((kw) =>
            haystack.includes(kw.toLowerCase())
          );

          if (hitExcluded) {
            entries.push({
              id: `job_${Date.now()}_${idx}`,
              dedupeKey,
              title,
              company,
              companySizeLabel,
              city: jobCity,
              platform,
              applyUrl: safeUrl,
              contactEmail,
              requiresCvUpload,
              date: today,
              timestamp: nowIso,
              status: 'failed',
              failureReason: `استُبعدت تلقائياً لاحتوائها على كلمة مستبعدة: «${hitExcluded}»`,
              summary,
            });
            return;
          }

          // 3. Enforce CV-upload-only requirement
          if (requireCvUploadOnly && !requiresCvUpload) {
            entries.push({
              id: `job_${Date.now()}_${idx}`,
              dedupeKey,
              title,
              company,
              companySizeLabel,
              city: jobCity,
              platform,
              applyUrl: safeUrl,
              contactEmail,
              requiresCvUpload: false,
              date: today,
              timestamp: nowIso,
              status: 'failed',
              failureReason:
                cvCheckNote ||
                'الوظيفة لا تقبل رفع سيرة ذاتية (CV) مباشرة وتتطلب تسجيلاً خارجياً',
              summary,
            });
            return;
          }

          entries.push({
            id: `job_${Date.now()}_${idx}`,
            dedupeKey,
            title,
            company,
            companySizeLabel,
            city: jobCity,
            platform,
            applyUrl: safeUrl,
            contactEmail,
            requiresCvUpload: true,
            date: today,
            timestamp: nowIso,
            status: 'ready',
            summary,
          });
        });

      const report = {
        id: `run_${Date.now()}`,
        date: today,
        ranAt: nowIso,
        scannedCount: parsed.length,
        readyOrAppliedCount: entries.filter((e) => e.status === 'ready').length,
        failedCount: entries.filter((e) => e.status === 'failed').length,
        skippedDuplicateCount,
        sources,
      };

      res.json({ entries, report });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  if (isProduction) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Masar server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
