import JSZip from 'jszip';
import type {
  ApplicationLogEntry,
  AutoApplyConfig,
  FixedResumeFile,
} from '../types';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Generates the real Local Morning Chrome Agent package (ZIP) that runs on the user's computer
 * with their real logged-in Chrome browser (Playwright persistent context), uses their exact
 * unmodified PDF CV, skips excluded keywords & previously applied jobs, targets CV-only listings,
 * and saves a morning-report.json file that can be imported straight into the Masar dashboard.
 */
export async function downloadMorningChromeAgentPack(
  config: AutoApplyConfig,
  resume: FixedResumeFile,
  history: ApplicationLogEntry[]
): Promise<void> {
  const zip = new JSZip();

  const appliedDedupeKeys = Array.from(
    new Set(
      history
        .filter((h) => h.status === 'applied')
        .map((h) => h.dedupeKey)
        .filter(Boolean)
    )
  );

  const agentConfig = {
    cvFilePath: `./${resume.fileName}`,
    cvLockedNoEdits: true,
    jobTitles: config.jobTitles,
    city: config.city,
    companySize: config.companySize,
    excludedKeywords: config.excludedKeywords,
    requireCvUploadOnly: config.requireCvUploadOnly,
    morningTime: config.morningTime,
    platforms: config.platforms,
    quickAnswers: config.quickAnswers,
    alreadyAppliedKeys: appliedDedupeKeys,
  };

  const agentScript = `/**
 * Masar Local Morning Chrome Agent (وكيل مسار الصباحي لمتصفح Chrome)
 * -------------------------------------------------------------------
 * - Runs on YOUR computer using YOUR real logged-in Google Chrome browser
 * - Uses your EXACT unmodified PDF CV (never edits or alters a single word)
 * - Filters strictly by: Job Title, City, Excluded Keywords, and CV-upload requirement
 * - Reads & updates applied-history.json so it NEVER applies to the same job twice
 * - Saves morning-report.json after each morning run (importable in Masar web/mobile UI)
 *
 * One-time setup on your PC:
 *   npm install playwright
 * Run manually anytime:
 *   node masar-morning-agent.mjs
 */

import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import os from 'os';

const CONFIG = JSON.parse(fs.readFileSync('./masar-config.json', 'utf8'));
const HISTORY_FILE = './applied-history.json';
const REPORT_FILE = './morning-report.json';
const USER_DATA_DIR = path.join(os.homedir(), '.masar-chrome-session');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const humanPause = () => sleep(Math.floor(Math.random() * 1400) + 900);

function normalizeKey(company, title) {
  const clean = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/[^\\p{L}\\p{N}]+/gu, ' ')
      .trim()
      .replace(/\\s+/g, ' ');
  return clean(company) + '::' + clean(title);
}

function loadHistory() {
  if (!fs.existsSync(HISTORY_FILE)) {
    return { appliedKeys: [...(CONFIG.alreadyAppliedKeys || [])], entries: [] };
  }
  try {
    return JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
  } catch {
    return { appliedKeys: [...(CONFIG.alreadyAppliedKeys || [])], entries: [] };
  }
}

function saveHistory(data) {
  fs.writeFileSync(HISTORY_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function findExcludedWord(text) {
  const lower = String(text || '').toLowerCase();
  for (const kw of CONFIG.excludedKeywords || []) {
    if (kw && lower.includes(kw.toLowerCase())) return kw;
  }
  return null;
}

async function runMorningAgent() {
  const cvAbsolutePath = path.resolve(CONFIG.cvFilePath);
  if (!fs.existsSync(cvAbsolutePath)) {
    console.error('❌ ملف السيرة الذاتية غير موجود في المجلد:', cvAbsolutePath);
    console.error('ضع ملف الـ PDF الأصلي بجانب هذا السكربت بنفس الاسم ثم أعد التشغيل.');
    process.exit(1);
  }

  const history = loadHistory();
  const appliedSet = new Set(history.appliedKeys || []);
  const today = new Date().toISOString().slice(0, 10);
  const runEntries = [];

  console.log('🚀 بدء الجولة الصباحية لوكيل مسار على Chrome...');
  const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
    channel: 'chrome',
    headless: false,
    viewport: null,
    args: ['--disable-blink-features=AutomationControlled'],
  });

  const page = context.pages()[0] || (await context.newPage());
  const primaryQuery = (CONFIG.jobTitles || ['Human Resources']).slice(0, 3).join(' OR ');
  const linkedInUrl =
    'https://www.linkedin.com/jobs/search/?keywords=' +
    encodeURIComponent(primaryQuery) +
    '&location=' +
    encodeURIComponent(CONFIG.city === 'الرياض' ? 'Riyadh, Saudi Arabia' : CONFIG.city) +
    '&f_TPR=r86400&f_AL=true&sortBy=DD';

  await page.goto(linkedInUrl, { waitUntil: 'domcontentloaded' });
  await humanPause();

  // Check if user needs to sign in once inside this persistent Chrome profile
  if (page.url().includes('/login') || page.url().includes('/checkpoint')) {
    console.log('🔐 يرجى تسجيل الدخول لحسابك في LinkedIn داخل نافذة Chrome المفتوحة (مرة واحدة فقط).');
    await page.waitForURL(/linkedin\\.com\\/jobs/, { timeout: 180000 });
  }

  await sleep(3000);
  const jobCards = page.locator('li.jobs-search-results__list-item, div.job-card-container');
  const cardCount = Math.min(await jobCards.count(), 15);
  console.log('🔎 تم العثور على ' + cardCount + ' وظيفة حديثة للفحص.');

  for (let i = 0; i < cardCount; i++) {
    try {
      const card = jobCards.nth(i);
      await card.scrollIntoViewIfNeeded();
      await card.click();
      await humanPause();

      const title = (await page.locator('h1, .job-details-jobs-unified-top-card__job-title').first().textContent().catch(() => ''))?.trim() || 'وظيفة موارد بشرية';
      const company = (await page.locator('.job-details-jobs-unified-top-card__company-name, a[href*="/company/"]').first().textContent().catch(() => ''))?.trim() || 'شركة بالرياض';
      const description = (await page.locator('.jobs-description__content, #job-details').first().textContent().catch(() => ''))?.trim() || '';
      const jobUrl = page.url();
      const dedupeKey = normalizeKey(company, title);

      // 1. Prevent duplicate application
      if (appliedSet.has(dedupeKey)) {
        console.log('⏭️ تم التخطي (سبق التقديم):', title, '-', company);
        continue;
      }

      // 2. Check excluded keywords
      const badWord = findExcludedWord(title + ' ' + description);
      if (badWord) {
        runEntries.push({
          id: 'run_' + Date.now() + '_' + i,
          dedupeKey,
          title,
          company,
          companySizeLabel: 'الرياض',
          city: CONFIG.city,
          platform: 'LinkedIn',
          applyUrl: jobUrl,
          contactEmail: '',
          requiresCvUpload: false,
          date: today,
          timestamp: new Date().toISOString(),
          status: 'failed',
          failureReason: 'استُبعدت تلقائياً لاحتوائها على كلمة مستبعدة: «' + badWord + '»',
        });
        continue;
      }

      // 3. Check Easy Apply button (CV-supported flow)
      const easyApplyBtn = page.locator('button.jobs-apply-button:has-text("Easy Apply"), button:has-text("التقديم السهل")').first();
      const hasEasyApply = await easyApplyBtn.isVisible().catch(() => false);

      if (!hasEasyApply) {
        if (CONFIG.requireCvUploadOnly) {
          runEntries.push({
            id: 'run_' + Date.now() + '_' + i,
            dedupeKey,
            title,
            company,
            companySizeLabel: 'الرياض',
            city: CONFIG.city,
            platform: 'LinkedIn',
            applyUrl: jobUrl,
            contactEmail: '',
            requiresCvUpload: false,
            date: today,
            timestamp: new Date().toISOString(),
            status: 'failed',
            failureReason: 'تحوّل إلى موقع خارجي ولا توفر رفع CV مباشر عبر التقديم السهل',
          });
        }
        continue;
      }

      await easyApplyBtn.click();
      await humanPause();

      // 4. Attach exact unmodified CV PDF if file input is present
      const fileInput = page.locator('input[type="file"]').first();
      const hasFileInput = (await fileInput.count().catch(() => 0)) > 0;
      if (hasFileInput) {
        await fileInput.setInputFiles(cvAbsolutePath);
        await humanPause();
      } else if (CONFIG.requireCvUploadOnly) {
        // Close modal and log why skipped
        await page.locator('button[aria-label="Dismiss"], button[aria-label="إغلاق"]').first().click().catch(() => {});
        runEntries.push({
          id: 'run_' + Date.now() + '_' + i,
          dedupeKey,
          title,
          company,
          companySizeLabel: 'الرياض',
          city: CONFIG.city,
          platform: 'LinkedIn',
          applyUrl: jobUrl,
          contactEmail: '',
          requiresCvUpload: false,
          date: today,
          timestamp: new Date().toISOString(),
          status: 'failed',
          failureReason: 'نموذج التقديم لم يطلب إرفاق ملف سيرة ذاتية (CV)',
        });
        continue;
      }

      // 5. Fill standard LinkedIn screening fields from quickAnswers (WITHOUT modifying CV)
      const fillPairs = [
        ['input[aria-label*="salary" i], input[id*="salary" i]', CONFIG.quickAnswers.expectedSalarySar],
        ['input[aria-label*="notice" i]', CONFIG.quickAnswers.noticePeriodDays],
        ['input[aria-label*="experience" i]', CONFIG.quickAnswers.yearsHrExperience],
      ];
      for (const [sel, val] of fillPairs) {
        const el = page.locator(sel).first();
        if (await el.isVisible().catch(() => false)) {
          const cur = await el.inputValue().catch(() => '');
          if (!cur && val) {
            await el.fill(String(val));
            await sleep(300);
          }
        }
      }

      // 6. Pause briefly on Review/Submit or record ready state safely
      const submitBtn = page.locator('button[aria-label*="Submit application" i], button:has-text("إرسال الطلب")').first();
      if (await submitBtn.isVisible().catch(() => false)) {
        await submitBtn.click();
        await humanPause();
        appliedSet.add(dedupeKey);
        runEntries.push({
          id: 'run_' + Date.now() + '_' + i,
          dedupeKey,
          title,
          company,
          companySizeLabel: 'الرياض',
          city: CONFIG.city,
          platform: 'LinkedIn',
          applyUrl: jobUrl,
          contactEmail: '',
          requiresCvUpload: true,
          date: today,
          timestamp: new Date().toISOString(),
          status: 'applied',
        });
        console.log('✅ تم التقديم بسيرتك الثابتة:', title, '-', company);
      } else {
        runEntries.push({
          id: 'run_' + Date.now() + '_' + i,
          dedupeKey,
          title,
          company,
          companySizeLabel: 'الرياض',
          city: CONFIG.city,
          platform: 'LinkedIn',
          applyUrl: jobUrl,
          contactEmail: '',
          requiresCvUpload: true,
          date: today,
          timestamp: new Date().toISOString(),
          status: 'failed',
          failureReason: 'تطلب النموذج أسئلة مخصصة إضافية تحتاج مراجعتك اليدوية',
        });
        await page.locator('button[aria-label="Dismiss"], button[aria-label="إغلاق"]').first().click().catch(() => {});
        await page.locator('button:has-text("Discard"), button:has-text("تجاهل")').first().click().catch(() => {});
      }
    } catch (err) {
      console.error('تعذر معالجة إحدى الوظائف:', err.message);
    }
  }

  history.appliedKeys = Array.from(appliedSet);
  history.entries = [...runEntries, ...(history.entries || [])];
  saveHistory(history);

  const report = {
    date: today,
    ranAt: new Date().toISOString(),
    scannedCount: cardCount,
    entries: runEntries,
  };
  fs.writeFileSync(REPORT_FILE, JSON.stringify(report, null, 2), 'utf8');
  console.log('📊 تم حفظ تقرير الصباح في morning-report.json — يمكنك استيراده داخل تطبيق مسار.');
}

runMorningAgent().catch((err) => {
  console.error(err);
  process.exit(1);
});
`;

  const [hour = '08', minute = '30'] = (config.morningTime || '08:30').split(':');

  const windowsBat = `@echo off
echo Installing Masar Morning Chrome Schedule at ${hour}:${minute} daily...
schtasks /Create /SC DAILY /TN "MasarMorningAutoApply" /TR "node \"%~dp0masar-morning-agent.mjs\"" /ST ${hour}:${minute} /F
echo Done! Masar will run every morning at ${hour}:${minute}.
pause
`;

  const macCommand = `#!/bin/bash
DIR="$(cd "$(dirname "$0")" && pwd)"
PLIST="$HOME/Library/LaunchAgents/com.masar.morning.plist"
cat <<EOF > "$PLIST"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.masar.morning</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/local/bin/node</string>
    <string>$DIR/masar-morning-agent.mjs</string>
  </array>
  <key>WorkingDirectory</key><string>$DIR</string>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key><integer>${Number(hour)}</integer>
    <key>Minute</key><integer>${Number(minute)}</integer>
  </dict>
</dict>
</plist>
EOF
launchctl unload "$PLIST" 2>/dev/null
launchctl load "$PLIST"
echo "تم تفعيل التشغيل الصباحي لوكيل مسار الساعة ${hour}:${minute} يومياً."
`;

  const readmeAr = `وكيل «مسار» الصباحي على جهازك (Chrome)
==========================================

كيف يعمل؟
1. ضع ملف سيرتك الذاتية الأصلي (${resume.fileName}) داخل هذا المجلد كما هو بدون أي تعديل.
2. نفّذ الأمر مرة واحدة فقط لتثبيت مشغل Chrome الآمن:
   npm install playwright
3. للتجربة الفورية الآن:
   node masar-morning-agent.mjs
   (سيفتح متصفح Chrome على جهازك، وفي المرة الأولى فقط سجّل دخولك إلى LinkedIn).
4. لتشغيله تلقائياً كل صباح الساعة ${config.morningTime}:
   - على Windows: انقر مرتين على ملف install-windows-schedule.bat
   - على Mac: شغّل ملف install-mac-schedule.command
5. بعد كل جولة صباحية ينشئ الوكيل ملف morning-report.json يمكنك رفعه داخل تبويب «سجل التقديم» ليظهر ملخصك فوراً.
`;

  // Also try bundling the actual unmodified PDF file right inside the ZIP if accessible
  try {
    const res = await fetch(resume.fileUrl);
    if (res.ok) {
      const pdfBytes = await res.arrayBuffer();
      zip.file(resume.fileName, pdfBytes);
    }
  } catch {
    // User can place PDF beside the script if fetch fails
  }

  zip.file('masar-config.json', JSON.stringify(agentConfig, null, 2));
  zip.file('masar-morning-agent.mjs', agentScript);
  zip.file('install-windows-schedule.bat', windowsBat);
  zip.file('install-mac-schedule.command', macCommand);
  zip.file('README-AR.txt', readmeAr);

  const blob = await zip.generateAsync({ type: 'blob' });
  triggerDownload(blob, 'masar-morning-chrome-agent.zip');
}
