/**
 * Single-file LinkedIn Easy Apply automation script for Sai (سعي).
 * -------------------------------------------------------------------
 * Easy-to-maintain design:
 * - Relies strictly on button text, aria-label, role, and input semantics
 *   (NO brittle obfuscated LinkedIn CSS class names).
 * - Never modifies or replaces the user's saved LinkedIn CV.
 * - Never guesses answers to additional screening questions: skips immediately
 *   and reports "manual_required" ("تحتاج تدخل يدوي").
 * - Immediately halts on any captcha, security checkpoint, or restriction notice.
 * - Supports Dry-Run mode (walks modal without clicking Submit).
 */

export interface DiscoveredJob {
  jobExternalId: string;
  title: string;
  company: string;
  city: string;
  jobUrl: string;
}

export type ScriptBridgeMessage =
  | { type: 'JOBS_EXTRACTED'; jobs: DiscoveredJob[] }
  | { type: 'JOB_APPLIED'; reason: string }
  | { type: 'JOB_DRY_RUN_OK'; reason: string }
  | { type: 'JOB_MANUAL_REQUIRED'; reason: string }
  | { type: 'JOB_SKIPPED'; reason: string }
  | { type: 'JOB_FAILED'; reason: string }
  | { type: 'SECURITY_STOP'; reason: string };

/**
 * Builds LinkedIn Jobs search URL filtered strictly to Easy Apply (f_AL=true).
 */
export function buildLinkedInEasyApplySearchUrl(
  jobTitle: string,
  city: string
): string {
  const params = new URLSearchParams({
    keywords: jobTitle.trim(),
    location: city.trim(),
    f_AL: 'true',
    sortBy: 'DD',
  });
  return `https://www.linkedin.com/jobs/search/?${params.toString()}`;
}

/**
 * Picks a random human-like delay in seconds strictly within [minSec, maxSec] (default 30–90s).
 */
export function pickRandomDelaySeconds(minSec = 30, maxSec = 90): number {
  const min = Math.max(30, Math.floor(minSec));
  const max = Math.max(min, Math.floor(maxSec));
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Injected into LinkedIn Easy Apply search results page to extract visible jobs
 * using semantic anchors and list structure (no fragile CSS class selectors).
 */
export function buildExtractJobsScript(fallbackCity: string): string {
  const cityLiteral = JSON.stringify(fallbackCity);
  return `(function() {
  function post(payload) {
    try {
      window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    } catch (e) {}
  }

  function hasSecurityChallenge() {
    var href = (window.location.href || '').toLowerCase();
    var bodyText = ((document.body && document.body.innerText) || '').toLowerCase();
    var urlHit = /checkpoint|challenge|security-verification|captcha|restricted/.test(href);
    var textHit = /security verification|unusual activity|verify your identity|account has been restricted|let's do a quick security check|تحقق أمني|تم تقييد|نشاط غير معتاد|أثبت أنك لست روبوت/.test(bodyText);
    return urlHit || textHit;
  }

  setTimeout(function() {
    if (hasSecurityChallenge()) {
      post({ type: 'SECURITY_STOP', reason: 'ظهر تحقق أمني أو كابتشا أو رسالة تقييد في صفحة البحث' });
      return;
    }

    var links = Array.prototype.slice.call(
      document.querySelectorAll('a[href*="/jobs/view/"], a[href*="currentJobId="]')
    );

    var seen = {};
    var jobs = [];

    for (var i = 0; i < links.length; i++) {
      var a = links[i];
      var href = a.getAttribute('href') || '';
      var match = href.match(/\\/jobs\\/view\\/(\\d+)/) || href.match(/currentJobId=(\\d+)/);
      if (!match) continue;
      var jobId = match[1];
      if (seen[jobId]) continue;
      seen[jobId] = true;

      var title = (a.getAttribute('aria-label') || a.innerText || '').replace(/\\s+/g, ' ').trim();
      if (!title || title.length < 2) title = 'وظيفة على لنكد إن #' + jobId;

      var container = a.closest('li') || a.closest('[role="listitem"]') || a.parentElement;
      var company = 'شركة على لنكد إن';
      var city = ${cityLiteral};

      if (container) {
        var lines = (container.innerText || '')
          .split('\\n')
          .map(function(s) { return s.trim(); })
          .filter(Boolean);
        // Typically line 0 is title, line 1 is company, line 2 is location
        if (lines.length >= 2 && lines[1] !== title) {
          company = lines[1];
        }
        if (lines.length >= 3 && lines[2].length <= 60) {
          city = lines[2];
        }
      }

      jobs.push({
        jobExternalId: jobId,
        title: title,
        company: company,
        city: city,
        jobUrl: 'https://www.linkedin.com/jobs/view/' + jobId + '/'
      });

      if (jobs.length >= 25) break;
    }

    post({ type: 'JOBS_EXTRACTED', jobs: jobs });
  }, 2800);
  true;
})();`;
}

/**
 * Injected into an individual LinkedIn job page (/jobs/view/<id>/).
 * Follows strict safety rules:
 * - Stops immediately on security check / captcha / restriction
 * - Skips excluded keywords
 * - Uses only aria-label & visible button text
 * - Never guesses additional questions (closes modal & marks manual_required)
 * - In dryRun mode, reaches Submit without clicking it
 */
export function buildProcessCurrentJobScript(options: {
  dryRun: boolean;
  excludedKeywords: string[];
}): string {
  const dryRunLiteral = JSON.stringify(Boolean(options.dryRun));
  const excludedLiteral = JSON.stringify(options.excludedKeywords);

  return `(async function() {
  var DRY_RUN = ${dryRunLiteral};
  var EXCLUDED = ${excludedLiteral};

  function post(payload) {
    try {
      window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    } catch (e) {}
  }

  function sleep(ms) {
    return new Promise(function(resolve) { setTimeout(resolve, ms); });
  }

  function normalize(str) {
    return String(str || '').replace(/\\s+/g, ' ').trim();
  }

  function isVisible(el) {
    if (!el) return false;
    var style = window.getComputedStyle(el);
    if (!style || style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    var rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function detectSecurityIssue() {
    var href = (window.location.href || '').toLowerCase();
    var bodyText = ((document.body && document.body.innerText) || '').toLowerCase();
    if (/checkpoint|challenge|security-verification|captcha|restricted/.test(href)) {
      return 'تم توجيه الصفحة إلى تحقق أمني أو كابتشا';
    }
    if (/security verification|unusual activity|verify your identity|account has been restricted|let's do a quick security check|temporarily restricted|تحقق أمني|تم تقييد|نشاط غير معتاد|أثبت أنك لست روبوت/.test(bodyText)) {
      return 'ظهرت رسالة تحقق أمني أو تقييد على الحساب';
    }
    if (document.querySelector('iframe[src*="captcha" i], iframe[title*="captcha" i], iframe[src*="challenge" i]')) {
      return 'ظهر إطار تحقق أمني (كابتشا) داخل الصفحة';
    }
    return null;
  }

  function findButtonByMatcher(root, pattern) {
    var scope = root || document;
    var buttons = Array.prototype.slice.call(scope.querySelectorAll('button, [role="button"]'));
    for (var i = 0; i < buttons.length; i++) {
      var btn = buttons[i];
      if (!isVisible(btn) || btn.disabled || btn.getAttribute('aria-disabled') === 'true') continue;
      var label = normalize(btn.getAttribute('aria-label') || '');
      var text = normalize(btn.innerText || btn.textContent || '');
      if (pattern.test(label) || pattern.test(text)) {
        return btn;
      }
    }
    return null;
  }

  async function dismissModalSafely() {
    var closeBtn = findButtonByMatcher(document, /^(dismiss|close|إغلاق|اغلاق)/i) ||
      findButtonByMatcher(document, /dismiss|إغلاق/i);
    if (closeBtn) {
      closeBtn.click();
      await sleep(700);
      var discardBtn = findButtonByMatcher(document, /^(discard|تجاهل|حذف المسودة)/i) ||
        findButtonByMatcher(document, /discard|تجاهل/i);
      if (discardBtn) {
        discardBtn.click();
        await sleep(500);
      }
    }
  }

  function detectExtraQuestionsInDialog(dialog) {
    if (!dialog) return null;

    // 1. Check empty text/number/textarea inputs (ignoring pre-filled phone/email/search/file)
    var inputs = Array.prototype.slice.call(
      dialog.querySelectorAll('input:not([type="hidden"]):not([type="file"]):not([type="search"]):not([type="radio"]):not([type="checkbox"]), textarea')
    );
    for (var i = 0; i < inputs.length; i++) {
      var inp = inputs[i];
      if (!isVisible(inp) || inp.disabled || inp.readOnly) continue;
      var val = normalize(inp.value || '');
      if (!val) {
        return 'يوجد حقل سؤال إضافي فارغ في النموذج';
      }
    }

    // 2. Check dropdown selects that are empty or still on default placeholder
    var selects = Array.prototype.slice.call(dialog.querySelectorAll('select'));
    for (var j = 0; j < selects.length; j++) {
      var sel = selects[j];
      if (!isVisible(sel) || sel.disabled) continue;
      var selectedOpt = sel.options && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex] : null;
      var selVal = normalize(sel.value || '');
      var selText = normalize(selectedOpt ? selectedOpt.text : '');
      if (!selVal || /^(select an option|اختر|choose|--)/i.test(selText)) {
        return 'توجد قائمة اختيار سؤال إضافي بدون إجابة';
      }
    }

    // 3. Check radio groups without any checked choice (ignore resume radio selector)
    var fieldsets = Array.prototype.slice.call(dialog.querySelectorAll('fieldset, [role="radiogroup"]'));
    for (var k = 0; k < fieldsets.length; k++) {
      var fs = fieldsets[k];
      if (!isVisible(fs)) continue;
      var radios = Array.prototype.slice.call(fs.querySelectorAll('input[type="radio"]'));
      if (radios.length > 0) {
        var anyChecked = radios.some(function(r) { return r.checked; });
        if (!anyChecked) {
          return 'يوجد سؤال اختيار متعدد بدون إجابة';
        }
      }
    }

    // 4. Check required unchecked checkboxes
    var checkboxes = Array.prototype.slice.call(dialog.querySelectorAll('input[type="checkbox"]'));
    for (var c = 0; c < checkboxes.length; c++) {
      var cb = checkboxes[c];
      if (!isVisible(cb) || cb.disabled) continue;
      var isReq = cb.required || cb.getAttribute('aria-required') === 'true';
      if (isReq && !cb.checked) {
        return 'يوجد مربع موافقة أو سؤال إلزامي يحتاج تدخلك';
      }
    }

    // 5. Check visible validation error messages
    var alertEl = dialog.querySelector('[role="alert"]');
    if (alertEl && isVisible(alertEl) && normalize(alertEl.innerText).length > 3) {
      return 'طلب النموذج إجابة إضافية: ' + normalize(alertEl.innerText).slice(0, 80);
    }

    return null;
  }

  try {
    await sleep(2400);

    var secErr = detectSecurityIssue();
    if (secErr) {
      post({ type: 'SECURITY_STOP', reason: secErr });
      return;
    }

    // Check excluded keywords against page text
    var pageText = ((document.body && document.body.innerText) || '').toLowerCase();
    for (var e = 0; e < EXCLUDED.length; e++) {
      var kw = String(EXCLUDED[e] || '').trim();
      if (kw && pageText.indexOf(kw.toLowerCase()) !== -1) {
        post({ type: 'JOB_SKIPPED', reason: 'تم التخطي لوجود كلمة مستبعدة: «' + kw + '»' });
        return;
      }
    }

    // Check if LinkedIn already marks this vacancy as Applied
    if (/\\bapplied\\s+\\d+|تم التقديم منذ/i.test(pageText)) {
      post({ type: 'JOB_SKIPPED', reason: 'سبق التقديم على هذه الوظيفة في حسابك' });
      return;
    }

    // Locate Easy Apply button strictly by aria-label or button text
    var easyApplyBtn = findButtonByMatcher(document, /easy apply|التقديم السهل/i);
    if (!easyApplyBtn) {
      post({ type: 'JOB_SKIPPED', reason: 'لا يوجد زر التقديم السهل (Easy Apply) لهذه الوظيفة' });
      return;
    }

    easyApplyBtn.click();
    await sleep(1600);

    for (var step = 0; step < 6; step++) {
      var stepSec = detectSecurityIssue();
      if (stepSec) {
        await dismissModalSafely();
        post({ type: 'SECURITY_STOP', reason: stepSec });
        return;
      }

      var dialog = document.querySelector('[role="dialog"]');
      if (!dialog) {
        post({ type: 'JOB_FAILED', reason: 'لم تُفتح نافذة التقديم السهل' });
        return;
      }

      // Check for any additional questions — STRICTLY NO GUESSING
      var extraQuestionReason = detectExtraQuestionsInDialog(dialog);
      if (extraQuestionReason) {
        await dismissModalSafely();
        post({
          type: 'JOB_MANUAL_REQUIRED',
          reason: 'تحتاج تدخل يدوي: ' + extraQuestionReason
        });
        return;
      }

      // Check for Submit button by aria-label or text
      var submitBtn = findButtonByMatcher(dialog, /submit application|إرسال الطلب|تقديم الطلب/i);
      if (submitBtn) {
        if (DRY_RUN) {
          await dismissModalSafely();
          post({
            type: 'JOB_DRY_RUN_OK',
            reason: 'نجحت التجربة — النموذج جاهز بسيرتك المحفوظة بدون أسئلة إضافية (لم يتم الإرسال)'
          });
          return;
        }

        submitBtn.click();
        await sleep(2400);

        var afterSec = detectSecurityIssue();
        if (afterSec) {
          post({ type: 'SECURITY_STOP', reason: afterSec });
          return;
        }

        await dismissModalSafely();
        post({
          type: 'JOB_APPLIED',
          reason: 'تم التقديم بنجاح بسيرتك المحفوظة في لنكد إن بدون أي تعديل'
        });
        return;
      }

      // Otherwise advance to Review or Next step
      var nextBtn = findButtonByMatcher(dialog, /review|مراجعة|continue to next step|next|التالي/i);
      if (!nextBtn) {
        await dismissModalSafely();
        post({
          type: 'JOB_MANUAL_REQUIRED',
          reason: 'تحتاج تدخل يدوي: خطوة غير قياسية داخل نموذج التقديم'
        });
        return;
      }

      nextBtn.click();
      await sleep(1400);
    }

    await dismissModalSafely();
    post({
      type: 'JOB_MANUAL_REQUIRED',
      reason: 'تحتاج تدخل يدوي: النموذج أطول من الخطوات القياسية'
    });
  } catch (err) {
    await dismissModalSafely();
    post({
      type: 'JOB_FAILED',
      reason: 'تعذر معالجة النموذج: ' + (err && err.message ? err.message : 'خطأ غير متوقع')
    });
  }
})();
true;`;
}
