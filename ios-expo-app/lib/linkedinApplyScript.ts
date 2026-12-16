/**
 * Single-file LinkedIn Easy Apply + AI Form Agent automation script for Sai (سعي).
 * -------------------------------------------------------------------------------
 * Works on BOTH LinkedIn Mobile Web (iOS WKWebView) and Desktop Web, in BOTH
 * Arabic («التقدم السهل», «تم التقدم», «التالي», «مراجعة», «إرسال الطلب») and English.
 *
 * Key capabilities:
 * - Reads visible job cards across 3 resilient layers (links, data attributes, mobile SPA cards).
 * - When Easy Apply or any manual/external application form contains screening questions,
 *   extracts every visible unanswered field (text, number, textarea, select, radio, checkbox)
 *   and requests truthful answers from the AI Form Agent via a 2-way WebView bridge.
 * - Applies answers using React/Ember-compatible native value setters and DOM events.
 * - Never alters or replaces the user's saved LinkedIn CV.
 * - Immediately halts on any captcha, security checkpoint, or restriction notice.
 * - Supports Dry-Run mode (walks modal up to Submit without clicking Submit).
 */

import type { FormQuestionField } from '@/lib/formAgentClient';

export interface DiscoveredJob {
  jobExternalId: string;
  title: string;
  company: string;
  city: string;
  jobUrl: string;
  alreadyApplied?: boolean;
  cardIndex?: number;
}

export type ScriptBridgeMessage =
  | { type: 'SCRIPT_PROGRESS'; message: string; runId?: string }
  | { type: 'SCRIPT_DEBUG'; step: string; data?: unknown; runId?: string }
  | { type: 'SCRIPT_HEARTBEAT'; runId?: string }
  | {
      type: 'PAGE_PROBE';
      token: string;
      href: string;
      stale: boolean;
      ready: boolean;
      size: number;
    }
  | {
      type: 'FORM_QUESTIONS_REQUEST';
      requestId: string;
      jobTitle: string;
      company: string;
      pageContext?: string;
      fields: FormQuestionField[];
    }
  | {
      type: 'PAGE_FORM_FILLED';
      filledCount: number;
      skippedCount: number;
      summary: string;
    }
  | { type: 'JOBS_EXTRACTED'; jobs: DiscoveredJob[]; debugNote?: string }
  | { type: 'JOB_APPLIED'; reason: string; resolvedJobId?: string }
  | { type: 'JOB_DRY_RUN_OK'; reason: string; resolvedJobId?: string }
  | { type: 'JOB_MANUAL_REQUIRED'; reason: string; resolvedJobId?: string }
  | {
      type: 'JOB_EXTERNAL_APPLY';
      reason: string;
      externalUrl?: string;
      resolvedJobId?: string;
    }
  | { type: 'JOB_SKIPPED'; reason: string; resolvedJobId?: string }
  | { type: 'JOB_FAILED'; reason: string; resolvedJobId?: string }
  | { type: 'SECURITY_STOP'; reason: string };

/**
 * Builds LinkedIn Jobs search URL.
 * When easyApplyOnly is true (default), includes f_AL=true.
 */
export function buildLinkedInEasyApplySearchUrl(
  jobTitle: string,
  city: string,
  easyApplyOnly = true
): string {
  const params = new URLSearchParams({
    keywords: jobTitle.trim(),
    location: city.trim(),
    sortBy: 'DD',
  });
  if (easyApplyOnly) {
    params.set('f_AL', 'true');
  }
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
 * Cleans LinkedIn job card titles by stripping verification badges such as
 * "(وظيفة تم التحقق منها)" and removing adjacent duplicated title text
 * (e.g. "HR ManagerHR Manager" or "HR Manager (وظيفة تم التحقق منها) HR Manager").
 */
export function cleanJobTitle(raw: string): string {
  let s = String(raw || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';

  s = s
    .replace(
      /\(\s*(?:وظيفة تم التحقق منها|تم التحقق منها|verified job|with verification)\s*\)/gi,
      ' '
    )
    .replace(/وظيفة تم التحقق منها/g, ' ')
    .replace(/\b(?:verified job|with verification)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const dupMatch = s.match(/^(.{3,}?)\s*\1$/i);
  if (dupMatch) {
    s = dupMatch[1].trim();
  }

  return s;
}

/**
 * Shared DOM helpers stringified into both Easy Apply and Manual Page AI Form Filler scripts.
 */
const SHARED_FORM_DOM_HELPERS = `
  function post(payload) {
    try {
      window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    } catch (e) {}
  }

  function sleep(ms) {
    return new Promise(function(resolve, reject) {
      setTimeout(function() {
        if (window.__SAI_ABORT__) reject(new Error('SAI_ABORTED')); else resolve();
      }, ms);
    });
  }

  function humanPause(minMs, maxMs) {
    var span = Math.max(10, (maxMs || minMs + 200) - minMs);
    return sleep(minMs + Math.floor(Math.random() * span));
  }

  function normalize(str) {
    return String(str || '').replace(/\\s+/g, ' ').trim();
  }

  function dbg(step, data) { post({ type: 'SCRIPT_DEBUG', step: step, data: data }); }

  // querySelectorAll that also walks OPEN shadow roots (LinkedIn may mount Easy Apply in #interop-outlet)
  function deepAll(selector, root) {
    var out = [];
    (function walk(node) {
      if (!node || !node.querySelectorAll) return;
      if (node.shadowRoot) walk(node.shadowRoot);
      var all = node.querySelectorAll('*');
      for (var i = 0; i < all.length; i++) {
        if (all[i].matches(selector)) out.push(all[i]);
        if (all[i].shadowRoot) walk(all[i].shadowRoot);
      }
    })(root || document);
    return out;
  }

  function deepText(root) {
    var node = root || document.body;
    if (!node) return '';
    var text = node.innerText || node.textContent || '';
    deepAll('*', node).forEach(function(el) {
      if (!el.shadowRoot) return;
      Array.prototype.forEach.call(el.shadowRoot.children, function(c) { text += ' ' + (c.innerText || ''); });
    });
    return text;
  }

  function extractPageContext(root) {
    var raw = normalize(deepText(root || document.body));
    return raw.slice(0, 1600);
  }

  // Removes bidi marks, tashkeel and tatweel that break Arabic regex matching
  function cleanLabel(str) {
    return normalize(String(str || '').replace(/[\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069\\u064b-\\u065f\\u0640]/g, ''));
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

  /**
   * Realistic single-finger iOS Safari tap simulation.
   * Smoothly scrolls element into view, computes natural jittered coordinates inside the
   * visible hit box, resolves the true hit target via elementFromPoint, and dispatches ONE
   * complete pointer -> touch -> hold (55-125ms) -> pointerup/touchend -> mouse -> click cascade.
   * Never double-clicks.
   */
  async function humanTap(el) {
    if (!el) return;
    try {
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
    } catch (e) {
      try { el.scrollIntoView(true); } catch (e2) {}
    }
    await humanPause(240, 460);

    var rect = el.getBoundingClientRect();
    var jitterX = (Math.random() - 0.5) * Math.min(rect.width * 0.3, 18);
    var jitterY = (Math.random() - 0.5) * Math.min(rect.height * 0.3, 12);
    var cx = Math.max(2, Math.min(window.innerWidth - 2, rect.left + rect.width / 2 + jitterX));
    var cy = Math.max(2, Math.min(window.innerHeight - 2, rect.top + rect.height / 2 + jitterY));
    var sx = cx + (window.screenX || 0);
    var sy = cy + (window.screenY || 0) + 88;

    var hit = el;
    try {
      var topEl = document.elementFromPoint(cx, cy);
      if (topEl && (topEl === el || el.contains(topEl))) {
        hit = topEl;
      }
    } catch (e) {}

    var pOpts = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: cx,
      clientY: cy,
      screenX: sx,
      screenY: sy,
      pointerId: 1,
      pointerType: 'touch',
      isPrimary: true,
      width: 14,
      height: 14,
      pressure: 0.5,
      button: 0,
      buttons: 1
    };

    try { hit.dispatchEvent(new PointerEvent('pointerover', pOpts)); } catch (e) {}
    try { hit.dispatchEvent(new PointerEvent('pointerenter', Object.assign({}, pOpts, { bubbles: false }))); } catch (e) {}
    try { hit.dispatchEvent(new PointerEvent('pointerdown', pOpts)); } catch (e) {}

    var touchObj = null;
    try {
      if (typeof Touch === 'function' && typeof TouchEvent === 'function') {
        touchObj = new Touch({
          identifier: Date.now() % 100000,
          target: hit,
          clientX: cx,
          clientY: cy,
          pageX: cx + window.scrollX,
          pageY: cy + window.scrollY,
          screenX: sx,
          screenY: sy,
          radiusX: 11,
          radiusY: 11,
          rotationAngle: 0,
          force: 0.6
        });
        hit.dispatchEvent(new TouchEvent('touchstart', {
          bubbles: true,
          cancelable: true,
          composed: true,
          view: window,
          touches: [touchObj],
          targetTouches: [touchObj],
          changedTouches: [touchObj]
        }));
      }
    } catch (e) {}

    await humanPause(55, 125);

    try { hit.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, pOpts, { pressure: 0, buttons: 0 }))); } catch (e) {}
    try {
      if (touchObj && typeof TouchEvent === 'function') {
        hit.dispatchEvent(new TouchEvent('touchend', {
          bubbles: true,
          cancelable: true,
          composed: true,
          view: window,
          touches: [],
          targetTouches: [],
          changedTouches: [touchObj]
        }));
      }
    } catch (e) {}

    var mOpts = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      detail: 1,
      clientX: cx,
      clientY: cy,
      screenX: sx,
      screenY: sy,
      button: 0,
      buttons: 1
    };
    try { hit.dispatchEvent(new MouseEvent('mousedown', mOpts)); } catch (e) {}
    try { el.focus && el.focus({ preventScroll: true }); } catch (e) {}
    try { hit.dispatchEvent(new MouseEvent('mouseup', Object.assign({}, mOpts, { buttons: 0 }))); } catch (e) {}
    // Dispatch ONE single click event with realistic coordinates (never followed by a second el.click())
    var beforeHref = location.href;
    var notCancelled = true;
    try {
      notCancelled = hit.dispatchEvent(new MouseEvent('click', Object.assign({}, mOpts, { buttons: 0 })));
    } catch (e) {
      try { el.click(); } catch (e2) {}
      return;
    }
    var anchorEl = el.tagName === 'A' ? el : (el.closest ? el.closest('a[href]') : null);
    if (notCancelled && anchorEl && anchorEl.href && /^https?:/i.test(anchorEl.href) && anchorEl.href !== beforeHref) {
      await humanPause(120, 220);
      if (location.href === beforeHref && !document.querySelector('dialog[open], [role="dialog"], [aria-modal="true"]')) {
        try { window.location.assign(anchorEl.href); } catch (e) {}
      }
    }
  }

  function labelForControl(container, el) {
    var aria = normalize(el.getAttribute('aria-label') || '');
    if (aria && aria.length >= 2) return aria;
    var labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      var rootNode = el.getRootNode();
      var parts = labelledBy.split(/\\s+/);
      var combined = [];
      for (var p = 0; p < parts.length; p++) {
        var refEl = rootNode.getElementById ? rootNode.getElementById(parts[p]) : document.getElementById(parts[p]);
        if (refEl) {
          var refTxt = normalize(refEl.innerText || refEl.textContent || '');
          if (refTxt) combined.push(refTxt);
        }
      }
      if (combined.length) return combined.join(' ').slice(0, 260);
    }
    var id = el.getAttribute('id');
    if (id) {
      try {
        var lbl = container.querySelector('label[for="' + id.replace(/"/g, '\\\\"') + '"]') ||
          document.querySelector('label[for="' + id.replace(/"/g, '\\\\"') + '"]');
        if (lbl) {
          var lblTxt = normalize(lbl.innerText || lbl.textContent || '');
          if (lblTxt) return lblTxt.slice(0, 260);
        }
      } catch (e) {}
    }
    var parentLbl = el.closest('label');
    if (parentLbl) {
      var pTxt = normalize(parentLbl.innerText || parentLbl.textContent || '');
      if (pTxt) return pTxt.slice(0, 260);
    }
    if (el.previousElementSibling) {
      var prevTag = (el.previousElementSibling.tagName || '').toLowerCase();
      if (prevTag === 'label' || prevTag === 'span' || prevTag === 'p' || prevTag === 'div') {
        var prevTxt = normalize(el.previousElementSibling.innerText || el.previousElementSibling.textContent || '');
        if (prevTxt && prevTxt.length >= 2 && prevTxt.length <= 140) return prevTxt;
      }
    }
    var placeholder = normalize(el.getAttribute('placeholder') || '');
    var cur = el.parentElement;
    for (var depth = 0; depth < 3 && cur && cur !== container && cur !== document.body; depth++) {
      var heading = cur.querySelector('legend, label, h3, h4, [class*="label" i]');
      if (heading && heading !== el && !heading.contains(el)) {
        var hTxt = normalize(heading.innerText || heading.textContent || '');
        if (hTxt && hTxt.length >= 2 && hTxt.length <= 220) return hTxt.slice(0, 260);
      }
      cur = cur.parentElement;
    }
    return placeholder.slice(0, 200);
  }

  function isControlRequired(el, labelText) {
    if (el.required) return true;
    if (el.getAttribute('aria-required') === 'true') return true;
    if (/\\*|مطلوب|required/i.test(labelText || '')) return true;
    return false;
  }

  function setNativeInputValue(el, value) {
    try {
      var proto = el.tagName === 'TEXTAREA'
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
      var desc = Object.getOwnPropertyDescriptor(proto, 'value');
      if (desc && desc.set) {
        desc.set.call(el, value);
      } else {
        el.value = value;
      }
    } catch (e) {
      el.value = value;
    }
    try {
      el.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: value }));
    } catch (e) {
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  async function humanFillInput(el, value) {
    try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
    await humanPause(90, 170);
    try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) {} }
    await humanPause(60, 130);
    var lastChar = value.slice(-1) || 'a';
    try { el.dispatchEvent(new KeyboardEvent('keydown', { key: lastChar, bubbles: true })); } catch (e) {}
    try { el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: value })); } catch (e) {}
    setNativeInputValue(el, value);
    try { el.dispatchEvent(new KeyboardEvent('keyup', { key: lastChar, bubbles: true })); } catch (e) {}
    await humanPause(70, 140);
    try { el.dispatchEvent(new Event('blur', { bubbles: true })); } catch (e) {}
  }

  function scanUnansweredFields(container, includeOptionalText) {
    var fields = [];
    var counter = 0;

    function nextId() {
      counter += 1;
      return 'sai_f_' + counter;
    }

    // 1. Text / number / email / tel / url / textarea inputs
    var inputs = deepAll(
      'input:not([type="hidden"]):not([type="file"]):not([type="search"]):not([type="radio"]):not([type="checkbox"]):not([type="submit"]):not([type="button"]), textarea',
      container
    );
    for (var i = 0; i < inputs.length; i++) {
      var inp = inputs[i];
      if (!isVisible(inp) || inp.disabled || inp.readOnly) continue;
      // Skip inputs that act as ARIA comboboxes — handled in section 2b
      if (inp.getAttribute('role') === 'combobox') continue;
      var val = normalize(inp.value || '');
      if (val) continue;
      var lbl = labelForControl(container, inp);
      if (!lbl) continue;
      var req = isControlRequired(inp, lbl);
      if (!req && !includeOptionalText) continue;

      var fid = nextId();
      inp.setAttribute('data-sai-field-id', fid);
      var inputType = (inp.getAttribute('type') || '').toLowerCase();
      var kind = inp.tagName === 'TEXTAREA'
        ? 'textarea'
        : (inputType === 'number' || inp.getAttribute('inputmode') === 'numeric' || inp.getAttribute('inputmode') === 'decimal' ? 'number' : 'text');
      fields.push({ id: fid, kind: kind, label: lbl, required: req });
    }

    // 2. Native <select> dropdowns still on empty/placeholder
    var selects = deepAll('select', container);
    for (var j = 0; j < selects.length; j++) {
      var sel = selects[j];
      if (!isVisible(sel) || sel.disabled) continue;
      var selectedOpt = sel.options && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex] : null;
      var selVal = normalize(sel.value || '');
      var selText = normalize(selectedOpt ? selectedOpt.text : '');
      var isPlaceholder = !selVal || /^(select an option|select|اختر|اختيار|choose|--)/i.test(selText);
      if (!isPlaceholder) continue;

      var selLbl = labelForControl(container, sel) || 'قائمة اختيار';
      var options = [];
      for (var o = 0; o < sel.options.length; o++) {
        var optTxt = normalize(sel.options[o].text || '');
        if (optTxt && !/^(select an option|select|اختر|اختيار|choose|--)/i.test(optTxt)) {
          options.push(optTxt);
        }
      }
      if (options.length === 0) continue;

      var sfid = nextId();
      sel.setAttribute('data-sai-field-id', sfid);
      fields.push({
        id: sfid,
        kind: 'select',
        label: selLbl,
        required: isControlRequired(sel, selLbl) || true,
        options: options.slice(0, 25)
      });
    }

    // 2b. Custom ARIA Comboboxes / React-Select / ATS listboxes (Greenhouse, Personio, Workday, LinkedIn)
    var combos = deepAll('[role="combobox"], button[aria-haspopup="listbox"]', container);
    for (var cbIdx = 0; cbIdx < combos.length; cbIdx++) {
      var combo = combos[cbIdx];
      if (!isVisible(combo) || combo.disabled || combo.getAttribute('aria-disabled') === 'true') continue;
      if (combo.getAttribute('data-sai-field-id')) continue;
      var comboVal = normalize(combo.value || combo.innerText || '');
      var comboPlaceholder = !comboVal || /^(select an option|select|please select|choose|اختر|اختيار|--)/i.test(comboVal);
      if (!comboPlaceholder) continue;
      var comboLbl = labelForControl(container, combo);
      if (!comboLbl) continue;
      var comboReq = isControlRequired(combo, comboLbl);
      if (!comboReq && !includeOptionalText) continue;

      var cfid2 = nextId();
      combo.setAttribute('data-sai-field-id', cfid2);
      fields.push({
        id: cfid2,
        kind: 'combobox',
        label: comboLbl,
        required: comboReq
      });
    }

    // 3. Radio groups (native <input type="radio"> AND custom [role="radio"])
    var groups = deepAll('fieldset, [role="radiogroup"]', container);
    for (var k = 0; k < groups.length; k++) {
      var grp = groups[k];
      if (!isVisible(grp)) continue;
      var radios = Array.prototype.slice.call(grp.querySelectorAll('input[type="radio"]'));
      var ariaRadios = radios.length === 0 ? Array.prototype.slice.call(grp.querySelectorAll('[role="radio"]')) : [];
      if (radios.length === 0 && ariaRadios.length === 0) continue;
      if (radios.some(function(r) { return r.checked; })) continue;
      if (ariaRadios.some(function(r) { return r.getAttribute('aria-checked') === 'true'; })) continue;

      var legendEl = grp.querySelector('legend, h3, h4, span');
      var qLabel = legendEl ? normalize(legendEl.innerText || legendEl.textContent || '') : '';
      if (!qLabel) qLabel = normalize(grp.getAttribute('aria-label') || '') || 'سؤال اختيار متعدد';

      var radioOptions = [];
      for (var rIdx = 0; rIdx < radios.length; rIdx++) {
        var rad = radios[rIdx];
        var rLbl = labelForControl(grp, rad) || normalize(rad.value || '');
        if (rLbl) radioOptions.push(rLbl);
      }
      for (var arIdx = 0; arIdx < ariaRadios.length; arIdx++) {
        var arad = ariaRadios[arIdx];
        var arLbl = normalize(arad.innerText || arad.getAttribute('aria-label') || '');
        if (arLbl) radioOptions.push(arLbl);
      }
      if (radioOptions.length === 0) continue;

      var rfid = nextId();
      grp.setAttribute('data-sai-field-id', rfid);
      fields.push({
        id: rfid,
        kind: 'radio',
        label: qLabel.slice(0, 260),
        required: true,
        options: radioOptions.slice(0, 20)
      });
    }

    // 4. Required unchecked checkboxes (skips optional "Follow company")
    var checkboxes = deepAll('input[type="checkbox"], [role="checkbox"]', container);
    for (var c = 0; c < checkboxes.length; c++) {
      var cb = checkboxes[c];
      var isNativeCb = cb.tagName === 'INPUT';
      var isChecked = isNativeCb ? cb.checked : cb.getAttribute('aria-checked') === 'true';
      if (!(isVisible(cb) || isVisible(cb.closest('label') || cb.parentElement)) || cb.disabled || isChecked) continue;
      var cbLbl = labelForControl(container, cb);
      var cbReq = isControlRequired(cb, cbLbl);
      if (!cbReq) continue;

      var cfid = nextId();
      cb.setAttribute('data-sai-field-id', cfid);
      fields.push({
        id: cfid,
        kind: 'checkbox',
        label: cbLbl || 'موافقة مطلوبة',
        required: true
      });
    }

    return fields.slice(0, 20);
  }

  function requestAnswersFromNativeAgent(jobTitle, company, fields, pageContext) {
    return new Promise(function(resolve) {
      var reqId = 'req_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
      window.__SAI_PENDING_AGENT__ = window.__SAI_PENDING_AGENT__ || {};
      var timer = setTimeout(function() {
        delete window.__SAI_PENDING_AGENT__[reqId];
        dbg('agent.timeout', { requestId: reqId });
        resolve({ answers: [], errorNote: 'انتهت مهلة استجابة الوكيل الذكي' });
      }, 40000);

      window.__SAI_PENDING_AGENT__[reqId] = function(answers, errorNote) {
        clearTimeout(timer);
        delete window.__SAI_PENDING_AGENT__[reqId];
        resolve({ answers: Array.isArray(answers) ? answers : [], errorNote: errorNote || '' });
      };

      window.__SAI_RESOLVE_FORM_ANSWERS__ = function(id, answers, errorNote) {
        var fn = window.__SAI_PENDING_AGENT__ && window.__SAI_PENDING_AGENT__[id];
        if (fn) fn(answers, errorNote);
      };

      post({
        type: 'FORM_QUESTIONS_REQUEST',
        requestId: reqId,
        jobTitle: jobTitle,
        company: company,
        pageContext: pageContext || '',
        fields: fields
      });
    });
  }

  async function applyAnswersToContainer(container, fields, answers) {
    var answerMap = {};
    for (var i = 0; i < answers.length; i++) {
      if (answers[i] && answers[i].id) {
        answerMap[answers[i].id] = answers[i];
      }
    }

    var filledCount = 0;
    var unanswerableReason = null;

    for (var j = 0; j < fields.length; j++) {
      var f = fields[j];
      var ans = answerMap[f.id];
      if (!ans || !ans.canAnswer) {
        if (f.required && !unanswerableReason) {
          unanswerableReason = (ans && ans.skipReason) || ('سؤال يحتاج تدخلك: ' + f.label.slice(0, 70));
        }
        continue;
      }

      var el = deepAll('[data-sai-field-id="' + f.id + '"]', container)[0];
      if (!el) continue;

      if (f.kind === 'text' || f.kind === 'number' || f.kind === 'textarea') {
        var cleanVal = f.kind === 'number'
          ? (String(ans.value || '').replace(/[^\\d.]/g, '') || String(ans.value || ''))
          : String(ans.value || '');
        if (!cleanVal) continue;
        await humanFillInput(el, cleanVal);
        filledCount += 1;
      } else if (f.kind === 'select') {
        var targetLower = normalize(ans.value).toLowerCase();
        var matchedIdx = -1;
        for (var o = 0; o < el.options.length; o++) {
          var optTxt = normalize(el.options[o].text || '').toLowerCase();
          var optVal = normalize(el.options[o].value || '').toLowerCase();
          if (optTxt === targetLower || optVal === targetLower) {
            matchedIdx = o;
            break;
          }
        }
        if (matchedIdx === -1) {
          for (var o2 = 0; o2 < el.options.length; o2++) {
            var optTxt2 = normalize(el.options[o2].text || '').toLowerCase();
            if (optTxt2 && targetLower && (optTxt2.indexOf(targetLower) !== -1 || targetLower.indexOf(optTxt2) !== -1)) {
              matchedIdx = o2;
              break;
            }
          }
        }
        if (matchedIdx >= 0) {
          el.selectedIndex = matchedIdx;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          await humanPause(120, 220);
          filledCount += 1;
        } else if (f.required && !unanswerableReason) {
          unanswerableReason = 'لم يتطابق خيار القائمة للسؤال: ' + f.label.slice(0, 70);
        }
      } else if (f.kind === 'combobox') {
        var targetCombo = normalize(ans.value).toLowerCase();
        await humanTap(el);
        await humanPause(300, 500);
        if (el.tagName === 'INPUT') {
          await humanFillInput(el, String(ans.value || ''));
          await humanPause(300, 500);
        }
        var listboxOpts = deepAll('[role="option"], [role="listbox"] li', document).filter(isVisible);
        var bestOpt = null;
        for (var lo = 0; lo < listboxOpts.length; lo++) {
          var loTxt = normalize(listboxOpts[lo].innerText || listboxOpts[lo].textContent || '').toLowerCase();
          if (loTxt === targetCombo) { bestOpt = listboxOpts[lo]; break; }
        }
        if (!bestOpt) {
          for (var lo2 = 0; lo2 < listboxOpts.length; lo2++) {
            var loTxt2 = normalize(listboxOpts[lo2].innerText || listboxOpts[lo2].textContent || '').toLowerCase();
            if (loTxt2 && targetCombo && (loTxt2.indexOf(targetCombo) !== -1 || targetCombo.indexOf(loTxt2) !== -1)) {
              bestOpt = listboxOpts[lo2];
              break;
            }
          }
        }
        if (bestOpt) {
          await humanTap(bestOpt);
          filledCount += 1;
        } else if (el.tagName === 'INPUT' && normalize(el.value || '')) {
          filledCount += 1;
        } else if (f.required && !unanswerableReason) {
          unanswerableReason = 'لم يتطابق خيار القائمة للسؤال: ' + f.label.slice(0, 70);
        }
      } else if (f.kind === 'radio') {
        var targetRadio = normalize(ans.value).toLowerCase();
        var radios = Array.prototype.slice.call(el.querySelectorAll('input[type="radio"]'));
        var ariaRadios = radios.length === 0 ? Array.prototype.slice.call(el.querySelectorAll('[role="radio"]')) : [];
        var chosen = null;
        for (var r = 0; r < radios.length; r++) {
          var rLabel = labelForControl(el, radios[r]).toLowerCase();
          var rVal = normalize(radios[r].value || '').toLowerCase();
          if (rLabel === targetRadio || rVal === targetRadio) {
            chosen = radios[r];
            break;
          }
        }
        if (!chosen) {
          for (var r2 = 0; r2 < radios.length; r2++) {
            var rLabel2 = labelForControl(el, radios[r2]).toLowerCase();
            if (rLabel2 && targetRadio && (rLabel2.indexOf(targetRadio) !== -1 || targetRadio.indexOf(rLabel2) !== -1)) {
              chosen = radios[r2];
              break;
            }
          }
        }
        if (chosen) {
          var assocLabel = chosen.id ? el.querySelector('label[for="' + chosen.id.replace(/"/g, '\\\\"') + '"]') : chosen.closest('label');
          await humanTap(assocLabel || chosen);
          if (!chosen.checked) {
            chosen.checked = true;
            chosen.dispatchEvent(new Event('change', { bubbles: true }));
          }
          filledCount += 1;
        } else if (ariaRadios.length > 0) {
          var chosenAria = null;
          for (var ar = 0; ar < ariaRadios.length; ar++) {
            var arTxt = normalize(ariaRadios[ar].innerText || ariaRadios[ar].getAttribute('aria-label') || '').toLowerCase();
            if (arTxt === targetRadio || (arTxt && targetRadio && (arTxt.indexOf(targetRadio) !== -1 || targetRadio.indexOf(arTxt) !== -1))) {
              chosenAria = ariaRadios[ar];
              break;
            }
          }
          if (chosenAria) {
            await humanTap(chosenAria);
            filledCount += 1;
          } else if (f.required && !unanswerableReason) {
            unanswerableReason = 'لم يتطابق خيار السؤال: ' + f.label.slice(0, 70);
          }
        } else if (f.required && !unanswerableReason) {
          unanswerableReason = 'لم يتطابق خيار السؤال: ' + f.label.slice(0, 70);
        }
      } else if (f.kind === 'checkbox') {
        var isNative = el.tagName === 'INPUT';
        var alreadyChecked = isNative ? el.checked : el.getAttribute('aria-checked') === 'true';
        if (String(ans.value).toLowerCase() === 'true' && !alreadyChecked) {
          await humanTap(el.closest('label') || el);
          if (isNative && !el.checked) {
            el.checked = true;
            el.dispatchEvent(new Event('change', { bubbles: true }));
          }
          filledCount += 1;
        }
      }
    }

    return { filledCount: filledCount, unanswerableReason: unanswerableReason };
  }
`;

/**
 * Injected into LinkedIn Jobs search results page (Mobile Web + Desktop Web).
 * Polls until SPA cards finish rendering, scrolls lightly to load cards, and extracts
 * jobs across 3 resilient layers.
 */
export function buildExtractJobsScript(fallbackCity: string): string {
  const cityLiteral = JSON.stringify(fallbackCity);
  return `(async function() {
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

  function hasSecurityChallenge() {
    var href = (window.location.href || '').toLowerCase();
    var bodyText = ((document.body && document.body.innerText) || '').toLowerCase();
    var urlHit = /checkpoint|challenge|security-verification|captcha|restricted/.test(href);
    var textHit = /security verification|unusual activity|verify your identity|account has been restricted|let's do a quick security check|تحقق أمني|تم تقييد|نشاط غير معتاد|أثبت أنك لست روبوت/.test(bodyText);
    return urlHit || textHit;
  }

  function extractJobIdFromString(str) {
    if (!str) return null;
    var s = String(str);
    var m1 = s.match(/\\/jobs\\/view\\/(?:[^/?#]*-)?(\\d{6,})/);
    if (m1) return m1[1];
    var m2 = s.match(/currentJobId=(\\d{6,})/);
    if (m2) return m2[1];
    var m3 = s.match(/jobPosting:(\\d{6,})/);
    if (m3) return m3[1];
    var m4 = s.match(/job[_-]?id["'=: ]+(\\d{6,})/i);
    if (m4) return m4[1];
    return null;
  }

  function isNoiseLine(line) {
    return /^(التقدم السهل|التقديم السهل|easy apply|تم التقدم|تم التقديم|applied|مروّج|مروج|promoted|جديد|new|منذ\\s|\\d+\\s*(d|w|h|m|mo|day|week|hour|month)|جارٍ|جاري|actively reviewing|be an early applicant|كن من أوائل|توصيل سريع|×|x)$/i.test(line)
      || /التقدم السهل|التقديم السهل|easy apply|مراجعة المتقدمين|actively reviewing|منذ\\s+\\d|ago$/i.test(line);
  }

  function cleanJobTitle(raw) {
    var s = normalize(raw);
    if (!s) return '';
    s = s
      .replace(/\\(\\s*(?:وظيفة تم التحقق منها|تم التحقق منها|verified job|with verification)\\s*\\)/gi, ' ')
      .replace(/وظيفة تم التحقق منها/g, ' ')
      .replace(/\\b(?:verified job|with verification)\\b/gi, ' ')
      .replace(/\\s+/g, ' ')
      .trim();
    var dupMatch = s.match(/^(.{3,}?)\\s*\\1$/i);
    if (dupMatch) {
      s = dupMatch[1].trim();
    }
    return s;
  }

  function parseCardDetails(container, fallbackTitle, fallbackCity) {
    var rawText = (container && container.innerText) || '';
    var alreadyApplied = /تم التقدم|تم التقديم|\\bapplied\\b/i.test(rawText);
    var lines = rawText
      .split('\\n')
      .map(function(s) { return normalize(s); })
      .filter(function(s) { return s.length >= 2 && s !== '×' && s !== '✕'; });

    var meaningful = lines.filter(function(l) { return !isNoiseLine(l); });

    var title = cleanJobTitle(fallbackTitle);
    if ((!title || title.length < 3 || isNoiseLine(title)) && meaningful.length >= 1) {
      title = cleanJobTitle(meaningful[0]);
    }
    if (!title || title.length < 2) {
      title = 'وظيفة على لنكد إن';
    }

    var company = 'شركة على لنكد إن';
    for (var i = 0; i < meaningful.length; i++) {
      var cleanedLine = cleanJobTitle(meaningful[i]);
      if (cleanedLine && cleanedLine !== title && cleanedLine.length <= 80) {
        company = meaningful[i];
        break;
      }
    }

    var city = fallbackCity;
    for (var j = 0; j < meaningful.length; j++) {
      var candidate = meaningful[j];
      var cleanedCandidate = cleanJobTitle(candidate);
      if (cleanedCandidate && cleanedCandidate !== title && candidate !== company && candidate.length <= 70) {
        city = candidate;
        break;
      }
    }

    return {
      title: title.slice(0, 120),
      company: company.slice(0, 90),
      city: city.slice(0, 80),
      alreadyApplied: alreadyApplied
    };
  }

  function scanJobs() {
    var seen = {};
    var jobs = [];

    function pushJob(jobId, container, fallbackTitle, cardIndex) {
      if (!jobId || seen[jobId]) return;
      seen[jobId] = true;
      var details = parseCardDetails(container, fallbackTitle, ${cityLiteral});
      jobs.push({
        jobExternalId: jobId,
        title: details.title,
        company: details.company,
        city: details.city,
        jobUrl: /^\\d+$/.test(jobId) ? ('https://www.linkedin.com/jobs/view/' + jobId + '/') : '',
        alreadyApplied: details.alreadyApplied,
        cardIndex: typeof cardIndex === 'number' ? cardIndex : undefined
      });
    }

    // Layer 0: new /jobs/search-results/ UI: no links, hashed classes, id lives in componentkey
    var keyed = Array.prototype.slice.call(
      document.querySelectorAll('[componentkey^="job-card-component-ref-"]')
    );
    for (var q = 0; q < keyed.length; q++) {
      var keyMatch = String(keyed[q].getAttribute('componentkey')).match(/(\\d{6,})/);
      if (!keyMatch) continue;
      var p = keyed[q].querySelector('p, strong, h3');
      pushJob(keyMatch[1], keyed[q], p ? p.innerText : '');
      if (jobs.length >= 25) return jobs;
    }

    // Layer 1: Anchor links (handles /jobs/view/123, /jobs/view/slug-123, currentJobId=123)
    var links = Array.prototype.slice.call(
      document.querySelectorAll('a[href*="/jobs/view/"], a[href*="currentJobId="], a[href*="jobPosting"]')
    );
    for (var i = 0; i < links.length; i++) {
      var a = links[i];
      var jobId = extractJobIdFromString(a.getAttribute('href') || a.href || '');
      if (!jobId) continue;
      var card = a.closest('li') || a.closest('[role="listitem"]') || a.closest('article') || a.parentElement;
      var fallbackTitle = a.getAttribute('aria-label') || a.innerText || '';
      pushJob(jobId, card, fallbackTitle);
      if (jobs.length >= 25) return jobs;
    }

    // Layer 2: Data attributes used heavily on LinkedIn Mobile & Desktop SPA
    var dataNodes = Array.prototype.slice.call(
      document.querySelectorAll('[data-job-id], [data-occludable-job-id], [data-entity-urn*="jobPosting"], [data-urn*="jobPosting"]')
    );
    for (var k = 0; k < dataNodes.length; k++) {
      var node = dataNodes[k];
      var idFromAttr =
        node.getAttribute('data-job-id') ||
        node.getAttribute('data-occludable-job-id') ||
        extractJobIdFromString(node.getAttribute('data-entity-urn') || node.getAttribute('data-urn') || '');
      var cleanId = idFromAttr && String(idFromAttr).match(/(\\d{6,})/);
      if (!cleanId) continue;
      var heading = node.querySelector('h1, h2, h3, h4, strong, a');
      var titleText = heading ? (heading.innerText || heading.textContent || '') : '';
      pushJob(cleanId[1], node, titleText);
      if (jobs.length >= 25) return jobs;
    }

    return jobs;
  }

  post({ type: 'SCRIPT_PROGRESS', message: 'جاري قراءة قائمة الوظائف من صفحة لنكد إن...' });

  var found = [];
  for (var attempt = 0; attempt < 20; attempt++) {
    if (hasSecurityChallenge()) {
      post({ type: 'SECURITY_STOP', reason: 'ظهر تحقق أمني أو كابتشا أو رسالة تقييد في صفحة البحث' });
      return;
    }

    found = scanJobs();
    if (found.length > 0) {
      await sleep(1000);
      var refreshed = scanJobs();
      if (refreshed.length >= found.length) found = refreshed;
      break;
    }

    if (attempt === 4 || attempt === 9) {
      try { window.scrollBy(0, 420); } catch (e) {}
    }
    await sleep(650);
  }

  try { window.scrollTo(0, 0); } catch (e) {}

  post({ type: 'SCRIPT_DEBUG', step: 'extract.result', data: {
    url: location.pathname + location.search.slice(0, 120),
    found: found.length,
    componentkey: document.querySelectorAll('[componentkey^="job-card-component-ref-"]').length,
    viewLinks: document.querySelectorAll('a[href*="/jobs/view/"]').length,
    dataJobId: document.querySelectorAll('[data-job-id], [data-occludable-job-id]').length,
    textStart: found.length ? undefined : normalize((document.body && document.body.innerText) || '').slice(0, 200)
  } });

  post({
    type: 'JOBS_EXTRACTED',
    jobs: found,
    debugNote: found.length === 0 ? 'لم تُرصد بطاقات وظائف بعد انتظار تحميل الصفحة' : undefined
  });
})();
true;`;
}

/**
 * Clicks a tagged mobile job card (Layer 3 fallback) when a search result card
 * had no direct href/data-job-id in the DOM.
 */
export function buildClickCardIndexScript(cardIndex: number): string {
  return `(function() {
  var el = document.querySelector('[data-sai-card-index="${Math.floor(cardIndex)}"]');
  if (el) {
    el.scrollIntoView({ behavior: 'instant', block: 'center' });
    var clickable = el.querySelector('a, button:not([aria-label*="dismiss" i]):not([aria-label*="إغلاق"]), h3, h2, strong') || el;
    clickable.click();
  }
})();
true;`;
}

/**
 * Injected into an individual LinkedIn job page (/jobs/view/<id>/ or opened card).
 * Uses the AI Form Agent to read and answer Easy Apply screening questions automatically
 * when aiFormAgentEnabled is true, while maintaining strict security stops and CV fidelity.
 */
export function buildProcessCurrentJobScript(options: {
  dryRun: boolean;
  aiFormAgentEnabled: boolean;
  excludedKeywords: string[];
  knownTitle?: string;
  knownCompany?: string;
  runId: string;
}): string {
  const dryRunLiteral = JSON.stringify(Boolean(options.dryRun));
  const aiEnabledLiteral = JSON.stringify(Boolean(options.aiFormAgentEnabled));
  const excludedLiteral = JSON.stringify(options.excludedKeywords);
  const knownTitleLiteral = JSON.stringify(options.knownTitle || '');
  const knownCompanyLiteral = JSON.stringify(options.knownCompany || '');

  return `(async function() {
  var DRY_RUN = ${dryRunLiteral};
  var AI_ENABLED = ${aiEnabledLiteral};
  var EXCLUDED = ${excludedLiteral};
  var KNOWN_TITLE = ${knownTitleLiteral};
  var KNOWN_COMPANY = ${knownCompanyLiteral};
  var RUN_ID = ${JSON.stringify(options.runId)};

  if (window.__SAI_RUN__ === RUN_ID) return;
  window.__SAI_RUN__ = RUN_ID;
  window.__SAI_ABORT__ = false;

  ${SHARED_FORM_DOM_HELPERS}

  var rawPost = post;
  post = function(payload) { payload.runId = RUN_ID; rawPost(payload); };
  var heartbeat = setInterval(function() { post({ type: 'SCRIPT_HEARTBEAT' }); }, 3000);
  dbg('process.start', { path: location.pathname, search: location.search.slice(0, 80) });

  function currentJobIdFromUrl() {
    var href = window.location.href || '';
    var m = href.match(/\\/jobs\\/view\\/(?:[^/?#]*-)?(\\d{6,})/) || href.match(/currentJobId=(\\d{6,})/);
    return m ? m[1] : undefined;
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

  function isFilterChip(el) {
    if (!el) return false;
    if (el.getAttribute('aria-pressed') !== null || el.getAttribute('aria-checked') !== null) {
      return true;
    }
    if (el.closest('nav, [role="tablist"], [role="menubar"]')) {
      return true;
    }
    return false;
  }

  function findActionElement(root, pattern, includeLinks) {
    var scope = root || document;
    var selector = includeLinks ? 'button, a, [role="button"]' : 'button, [role="button"]';
    var items = deepAll(selector, scope);
    for (var i = 0; i < items.length; i++) {
      var el = items[i];
      if (!isVisible(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
      // Never treat a whole job card (which contains the words "Easy Apply") as the button
      if (el.closest('[componentkey^="job-card-component-ref-"], [data-job-id], [data-occludable-job-id]') && scope === document) continue;
      if (scope === document && (isFilterChip(el) || el.closest('[role="radiogroup"], [role="toolbar"]') || el.getAttribute('role') === 'radio')) continue;
      var label = cleanLabel(el.getAttribute('aria-label') || '');
      var text = cleanLabel(el.innerText || el.textContent || '');
      if ((label.length <= 120 && pattern.test(label)) || (text.length <= 45 && pattern.test(text))) {
        return el;
      }
    }
    return null;
  }

  function findEasyApply() {
    var links = deepAll('a[href*="openSDUIApplyFlow"], a[href*="/apply/"][href*="/jobs/view/"]').filter(isVisible);
    if (links.length) return links[0];
    return findActionElement(document, /easy apply|التقدم السهل|التقديم السهل|تقدم سهل|تقديم سهل/i, true);
  }

  async function dismissModalSafely() {
    var closeBtn = findActionElement(document, /^(dismiss|close|done|إغلاق|اغلاق|تم)$/i, false) ||
      findActionElement(document, /dismiss|close modal|إغلاق|اغلاق/i, false);
    if (closeBtn) {
      await humanTap(closeBtn);
      await humanPause(550, 850);
      var discardBtn = findActionElement(document, /^(discard|تجاهل|حذف المسودة|حذف)$/i, false) ||
        findActionElement(document, /discard|تجاهل/i, false);
      if (discardBtn) {
        await humanTap(discardBtn);
        await humanPause(400, 650);
      }
    }
  }

  function getActiveApplyContainer() {
    var nextPattern = /submit|إرسال|تقديم الطلب|review|مراجعة|next|التالي|متابعة|continue/i;
    var dialogs = deepAll('dialog[open], [role="dialog"], [aria-modal="true"]').filter(isVisible);
    for (var d = 0; d < dialogs.length; d++) {
      if (dialogs[d].querySelector('input, select, textarea') || findActionElement(dialogs[d], nextPattern, false)) return dialogs[d];
    }
    var forms = deepAll('form').filter(isVisible);
    for (var i = 0; i < forms.length; i++) {
      if (findActionElement(forms[i], nextPattern, false)) return forms[i];
    }
    if (/\\/apply\\b|openSDUIApplyFlow/i.test(window.location.href || '')) {
      return document.querySelector('main') || document.body;
    }
    return null;
  }

  function findAppliedMarker() {
    if ((location.pathname || '').indexOf('/jobs/view/') === -1) return false;
    return deepAll('span, p, div, h2, h3').some(function(el) {
      if (el.children.length > 3 || !isVisible(el)) return false;
      if (el.closest('[componentkey^="job-card-component-ref-"], [data-job-id], [data-occludable-job-id], li, [role="listitem"], aside, [class*="similar" i], [class*="related" i], [aria-label*="similar" i], [aria-label*="مشابهة"]')) return false;
      var section = el.closest('section, ul');
      if (section) {
        var sectionHeading = section.querySelector('h2, h3');
        var secTxt = cleanLabel((sectionHeading && sectionHeading.textContent) || section.getAttribute('aria-label') || '');
        if (/similar|people also viewed|more jobs|jobs you may|وظائف مشابهة|شاهد الأشخاص|المزيد من الوظائف|قد تعجبك/i.test(secTxt)) {
          return false;
        }
      }
      var t = cleanLabel(el.textContent || '');
      return t.length < 60 && /^(تم التقدم|تم التقديم|تقدمت لهذه الوظيفة|applied( \\d|$| on)|application (submitted|sent))/i.test(t);
    });
  }

  function findVisibleValidationAlert(container) {
    if (!container) return null;
    var alerts = Array.prototype.slice.call(container.querySelectorAll('[role="alert"], [aria-invalid="true"]'));
    for (var i = 0; i < alerts.length; i++) {
      var al = alerts[i];
      if (!isVisible(al)) continue;
      var txt = normalize(al.innerText || '');
      if (al.getAttribute('role') === 'alert' && txt.length > 3) {
        return txt.slice(0, 90);
      }
      if (al.getAttribute('aria-invalid') === 'true') {
        return labelForControl(container, al) || 'حقل إلزامي بدون إجابة صالحة';
      }
    }
    return null;
  }

  try {
    post({ type: 'SCRIPT_PROGRESS', message: 'جاري فتح تفاصيل الوظيفة وفحص زر التقديم...' });

    if ((location.pathname || '').indexOf('/jobs/view/') === -1) {
      post({
        type: 'JOB_FAILED',
        reason: 'الصفحة المفتوحة ليست صفحة الوظيفة: ' + (location.pathname || '/'),
        resolvedJobId: currentJobIdFromUrl()
      });
      return;
    }

    var easyApplyBtn = null;
    var externalApplyBtn = null;
    var alreadyAppliedHit = false;

    for (var w = 0; w < 18; w++) {
      var secErr = detectSecurityIssue();
      if (secErr) {
        post({ type: 'SECURITY_STOP', reason: secErr });
        return;
      }

      if ((location.pathname || '').indexOf('/jobs/view/') === -1) {
        post({
          type: 'JOB_FAILED',
          reason: 'الصفحة المفتوحة ليست صفحة الوظيفة: ' + (location.pathname || '/'),
          resolvedJobId: currentJobIdFromUrl()
        });
        return;
      }

      if (getActiveApplyContainer()) break; // modal already open (resumed run)

      easyApplyBtn = findEasyApply();
      if (easyApplyBtn) break;

      if (findAppliedMarker()) {
        alreadyAppliedHit = true;
        break;
      }

      externalApplyBtn = findActionElement(
        document,
        /^(apply|apply now|تقدم|تقدم الآن|التقدم|التقديم)$/i,
        true
      ) || findActionElement(
        document,
        /apply on company|التقدم على موقع|تقدم عبر موقع/i,
        true
      );
      if (externalApplyBtn && w >= 5) break;

      await sleep(550);
    }

    var resolvedJobId = currentJobIdFromUrl();
    if ((location.pathname || '').indexOf('/jobs/view/') === -1) {
      post({
        type: 'JOB_FAILED',
        reason: 'الصفحة المفتوحة ليست صفحة الوظيفة: ' + (location.pathname || '/'),
        resolvedJobId: resolvedJobId
      });
      return;
    }

    var alreadyOpen = getActiveApplyContainer();
    dbg('process.detect', {
      easyApply: !!easyApplyBtn, external: !!externalApplyBtn, applied: alreadyAppliedHit, modalOpen: !!alreadyOpen,
      buttons: easyApplyBtn ? undefined : deepAll('button, a[href*="apply"]').filter(isVisible)
        .map(function(b) { return cleanLabel(b.getAttribute('aria-label') || b.innerText || '').slice(0, 40); })
        .filter(Boolean).slice(0, 15)
    });
    var h1El = document.querySelector('h1');
    var headingTitle = normalize((h1El && h1El.innerText) || KNOWN_TITLE || '');
    var lowerTitle = headingTitle.toLowerCase();

    for (var e = 0; e < EXCLUDED.length; e++) {
      var kw = String(EXCLUDED[e] || '').trim();
      if (kw && lowerTitle.indexOf(kw.toLowerCase()) !== -1) {
        post({
          type: 'JOB_SKIPPED',
          reason: 'تم التخطي لوجود كلمة مستبعدة في المسمى: «' + kw + '»',
          resolvedJobId: resolvedJobId
        });
        return;
      }
    }

    if (alreadyAppliedHit) {
      post({
        type: 'JOB_SKIPPED',
        reason: 'سبق التقديم على هذه الوظيفة في حسابك',
        resolvedJobId: resolvedJobId
      });
      return;
    }

    if (!easyApplyBtn && !alreadyOpen) {
      if (externalApplyBtn) {
        var extHref = externalApplyBtn.getAttribute('href') || '';
        post({
          type: 'JOB_EXTERNAL_APPLY',
          reason: 'تقديم خارجي عبر موقع الشركة — اضغط «افتح الوظيفة» ثم «عبّئ النموذج (AI)» لإكماله',
          externalUrl: extHref && /^https?:\\/\\//i.test(extHref) ? extHref : undefined,
          resolvedJobId: resolvedJobId
        });
        return;
      }
      post({
        type: 'JOB_SKIPPED',
        reason: 'لا يوجد زر «التقدم السهل» متاح لهذه الوظيفة حالياً',
        resolvedJobId: resolvedJobId
      });
      return;
    }

    var pageContextSnapshot = extractPageContext(document.body);
    post({ type: 'SCRIPT_PROGRESS', message: 'جاري ضغط زر «التقدم السهل»...' });
    if (!alreadyOpen) {
      await humanPause(650, 1250);
      await humanTap(easyApplyBtn);
    }

    var container = null;
    for (var openWait = 0; openWait < 12; openWait++) {
      await sleep(500);
      var openSec = detectSecurityIssue();
      if (openSec) {
        post({ type: 'SECURITY_STOP', reason: openSec });
        return;
      }
      container = getActiveApplyContainer();
      if (container) break;
    }

    dbg('modal.wait', {
      found: !!container, path: location.pathname,
      dialogs: deepAll('dialog, [role="dialog"]').length,
      interop: !!document.querySelector('#interop-outlet')
    });

    if (!container) {
      post({
        type: 'JOB_FAILED',
        reason: 'تم ضغط «التقدم السهل» ولم تُفتح نافذة النموذج',
        resolvedJobId: resolvedJobId
      });
      return;
    }

    var aiAnswersUsedCount = 0;

    for (var step = 1; step <= 8; step++) {
      var stepSec = detectSecurityIssue();
      if (stepSec) {
        await dismissModalSafely();
        post({ type: 'SECURITY_STOP', reason: stepSec });
        return;
      }

      container = getActiveApplyContainer();
      if (!container) {
        var afterCloseText = cleanLabel(deepText(document.body));
        if (/تم إرسال طلبك|تم التقدم|application sent|application submitted/i.test(afterCloseText)) {
          post({
            type: 'JOB_APPLIED',
            reason: aiAnswersUsedCount > 0
              ? ('تم التقديم بنجاح بعد إجابة الوكيل الذكي على ' + aiAnswersUsedCount + ' حقول من سيرتك')
              : 'تم التقديم بنجاح بسيرتك المحفوظة في لنكد إن',
            resolvedJobId: resolvedJobId
          });
          return;
        }
        post({
          type: 'JOB_FAILED',
          reason: 'أُغلقت نافذة التقديم بشكل غير متوقع قبل الإرسال',
          resolvedJobId: resolvedJobId
        });
        return;
      }

      // 1. Scan unanswered questions in this step
      var unansweredFields = scanUnansweredFields(container, false);
      dbg('form.step', { step: step, fields: unansweredFields.map(function(f) { return f.kind + ':' + f.label.slice(0, 40); }) });
      if (unansweredFields.length > 0) {
        if (!AI_ENABLED) {
          await dismissModalSafely();
          post({
            type: 'JOB_MANUAL_REQUIRED',
            reason: 'تحتاج تدخل يدوي: ' + unansweredFields[0].label.slice(0, 70),
            resolvedJobId: resolvedJobId
          });
          return;
        }

        post({
          type: 'SCRIPT_PROGRESS',
          message: 'الوكيل الذكي يقرأ ' + unansweredFields.length + ' أسئلة ويجهّز الإجابات من سيرتك...'
        });

        var agentResp = await requestAnswersFromNativeAgent(
          headingTitle || KNOWN_TITLE,
          KNOWN_COMPANY,
          unansweredFields,
          pageContextSnapshot
        );

        var appliedRes = await applyAnswersToContainer(container, unansweredFields, agentResp.answers);
        aiAnswersUsedCount += appliedRes.filledCount;
        await humanPause(450, 800);

        if (appliedRes.unanswerableReason) {
          await dismissModalSafely();
          post({
            type: 'JOB_MANUAL_REQUIRED',
            reason: 'تحتاج تدخل يدوي: ' + appliedRes.unanswerableReason,
            resolvedJobId: resolvedJobId
          });
          return;
        }
      }

      // 2. Check for Submit button (Arabic + English)
      var submitBtn = findActionElement(
        container,
        /submit application|إرسال الطلب|إرسال طلب|تقديم الطلب|إرسال التقديم|^إرسال$|^submit$/i,
        false
      );
      if (submitBtn) {
        if (DRY_RUN) {
          await dismissModalSafely();
          post({
            type: 'JOB_DRY_RUN_OK',
            reason: aiAnswersUsedCount > 0
              ? ('نجحت التجربة — أجاب الوكيل الذكي على ' + aiAnswersUsedCount + ' أسئلة ووصل لزر الإرسال (لم يتم الإرسال)')
              : 'نجحت التجربة — النموذج جاهز بسيرتك المحفوظة بدون أسئلة إضافية (لم يتم الإرسال)',
            resolvedJobId: resolvedJobId
          });
          return;
        }

        post({ type: 'SCRIPT_PROGRESS', message: 'جاري إرسال الطلب بسيرتك المحفوظة...' });
        await humanPause(650, 1250);
        dbg('submit.click');
        await humanTap(submitBtn);
        var confirmed = false;

        for (var confirmWait = 0; confirmWait < 10; confirmWait++) {
          await sleep(500);
          var afterSec = detectSecurityIssue();
          if (afterSec) {
            post({ type: 'SECURITY_STOP', reason: afterSec });
            return;
          }
          var bodyNow = cleanLabel(deepText(document.body));
          if (/تم إرسال طلبك|تم إرسال الطلب|application (was )?sent|application submitted/i.test(bodyNow) || findAppliedMarker()) {
            confirmed = true;
            break;
          }
        }

        dbg('submit.confirm', { confirmed: confirmed });
        await dismissModalSafely();
        if (!confirmed) {
          post({ type: 'JOB_MANUAL_REQUIRED', reason: 'ضغطنا إرسال ولم يظهر تأكيد — تحقق من الوظيفة يدوياً', resolvedJobId: resolvedJobId });
          return;
        }
        post({
          type: 'JOB_APPLIED',
          reason: aiAnswersUsedCount > 0
            ? ('تم التقديم بنجاح (أجاب الوكيل الذكي على ' + aiAnswersUsedCount + ' أسئلة من سيرتك)')
            : 'تم التقديم بنجاح بسيرتك المحفوظة في لنكد إن بدون أي تعديل',
          resolvedJobId: resolvedJobId
        });
        return;
      }

      // 3. Advance to Review / Next / Continue step
      var nextBtn = findActionElement(
        container,
        /review your application|review|مراجعة الطلب|مراجعة|continue to next step|continue|next|التالي|متابعة/i,
        false
      );
      if (!nextBtn) {
        await dismissModalSafely();
        post({
          type: 'JOB_MANUAL_REQUIRED',
          reason: 'تحتاج تدخل يدوي: خطوة غير قياسية داخل نموذج التقديم',
          resolvedJobId: resolvedJobId
        });
        return;
      }

      post({ type: 'SCRIPT_PROGRESS', message: 'الخطوة ' + step + ': جاري الانتقال للتالي / المراجعة...' });
      var beforeFingerprint = normalize(container.innerText || '').slice(0, 300);
      await humanPause(450, 900);
      await humanTap(nextBtn);
      await humanPause(1300, 1900);

      // If LinkedIn surfaced a validation error on an unlabelled field, let AI try once more!
      var updatedContainer = getActiveApplyContainer();
      if (updatedContainer) {
        var alertMsg = findVisibleValidationAlert(updatedContainer);
        if (alertMsg && AI_ENABLED) {
          var retryFields = scanUnansweredFields(updatedContainer, true);
          if (retryFields.length > 0) {
            post({ type: 'SCRIPT_PROGRESS', message: 'الوكيل الذكي يكمّل الحقول المتبقية...' });
            var retryResp = await requestAnswersFromNativeAgent(
              headingTitle || KNOWN_TITLE,
              KNOWN_COMPANY,
              retryFields,
              pageContextSnapshot
            );
            var retryApplied = await applyAnswersToContainer(updatedContainer, retryFields, retryResp.answers);
            aiAnswersUsedCount += retryApplied.filledCount;
            await humanPause(450, 800);
            if (!retryApplied.unanswerableReason && retryApplied.filledCount > 0) {
              var retryNext = findActionElement(
                updatedContainer,
                /review your application|review|مراجعة الطلب|مراجعة|continue to next step|continue|next|التالي|متابعة/i,
                false
              );
              if (retryNext) {
                await humanTap(retryNext);
                await humanPause(1200, 1800);
              }
            }
          }
        }

        var finalContainer = getActiveApplyContainer();
        if (finalContainer) {
          var stillAlert = findVisibleValidationAlert(finalContainer);
          var afterFingerprint = normalize(finalContainer.innerText || '').slice(0, 300);
          if (stillAlert || afterFingerprint === beforeFingerprint) {
            await dismissModalSafely();
            post({
              type: 'JOB_MANUAL_REQUIRED',
              reason: 'تحتاج تدخل يدوي: ' + (stillAlert || 'توقف النموذج عند سؤال يتطلب إجابتك'),
              resolvedJobId: resolvedJobId
            });
            return;
          }
        }
      }
    }

    await dismissModalSafely();
    post({
      type: 'JOB_MANUAL_REQUIRED',
      reason: 'تحتاج تدخل يدوي: النموذج أطول من الخطوات القياسية',
      resolvedJobId: resolvedJobId
    });
  } catch (err) {
    if (err && err.message === 'SAI_ABORTED') return;
    dbg('process.error', { message: String((err && err.message) || err), stack: String((err && err.stack) || '').slice(0, 300) });
    try { await dismissModalSafely(); } catch (e) {}
    post({
      type: 'JOB_FAILED',
      reason: 'تعذر معالجة النموذج: ' + (err && err.message ? err.message : 'خطأ غير متوقع')
    });
  } finally {
    clearInterval(heartbeat);
  }
})();
true;`;
}

/**
 * On-demand 1-tap AI Form Agent filler for ANY manual or external company
 * job application form currently open inside the WebView.
 * Reads all visible empty fields, asks the AI Form Agent grounded in the user's CV,
 * fills them automatically, and leaves final review/Submit to the user!
 */
export function buildFillCurrentPageFormScript(): string {
  return `(async function() {
  ${SHARED_FORM_DOM_HELPERS}

  try {
    window.__SAI_ABORT__ = false;
    var root = deepAll('dialog[open], [role="dialog"], [aria-modal="true"]').filter(isVisible)[0] ||
      document.querySelector('form') ||
      document.querySelector('main') ||
      document.body;

    var fields = scanUnansweredFields(root, true);
    if (fields.length === 0) {
      post({
        type: 'PAGE_FORM_FILLED',
        filledCount: 0,
        skippedCount: 0,
        summary: 'لم تُرصد حقول فارغة للتعبئة في الصفحة الحالية.'
      });
      return;
    }

    var pageTitle = normalize(
      (document.querySelector('h1') && document.querySelector('h1').innerText) ||
      document.title ||
      'طلب توظيف'
    ).slice(0, 120);

    post({
      type: 'SCRIPT_PROGRESS',
      message: 'الوكيل الذكي يقرأ ' + fields.length + ' حقول في النموذج الحالي...'
    });

    var pageContext = extractPageContext(document.body);
    var agentResp = await requestAnswersFromNativeAgent(pageTitle, window.location.hostname || '', fields, pageContext);
    var res = await applyAnswersToContainer(root, fields, agentResp.answers);
    var skipped = Math.max(0, fields.length - res.filledCount);
    var agentNote = agentResp.errorNote ? (' — ' + agentResp.errorNote) : '';

    post({
      type: 'PAGE_FORM_FILLED',
      filledCount: res.filledCount,
      skippedCount: skipped,
      summary: res.filledCount > 0
        ? ('عبّأ الوكيل الذكي ' + res.filledCount + ' حقول بنجاح' + (skipped > 0 ? (' (وبقي ' + skipped + ' تحتاج مراجعتك)') : ' — راجع النموذج واضغط إرسال!') + agentNote)
        : ((res.unanswerableReason || 'لم يتمكن الوكيل من تعبئة هذه الحقول تلقائياً.') + agentNote)
    });
  } catch (err) {
    post({
      type: 'PAGE_FORM_FILLED',
      filledCount: 0,
      skippedCount: 0,
      summary: 'تعذر قراءة حقول الصفحة الحالية.'
    });
  }
})();
true;`;
}

/** Polled after navigation. Works for both full page loads and SPA pushState route changes. */
export function buildPageProbeScript(token: string, expect: string): string {
  return `(function() {
  var href = location.href;
  var expect = ${JSON.stringify(expect)};
  var stale = window.__SAI_NAV__ === ${JSON.stringify(token)} && href === window.__SAI_NAV_FROM__;
  var hasContent = !!document.querySelector('[componentkey], [data-job-id], a[href*="/jobs/view/"], h1, main');
  window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({
    type: 'PAGE_PROBE',
    token: ${JSON.stringify(token)},
    href: href,
    stale: stale,
    ready: document.readyState !== 'loading' && hasContent && (!expect || href.indexOf(expect) !== -1),
    size: ((document.body && document.body.innerText) || '').length
  }));
})();
true;`;
}
