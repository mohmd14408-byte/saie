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
      type: 'NATIVE_TAP_REQUEST';
      requestId: string;
      x: number;
      y: number;
      runId?: string;
    }
  | {
      type: 'PAGE_FORM_FILLED';
      filledCount: number;
      skippedCount: number;
      summary: string;
    }
  | { type: 'JOBS_EXTRACTED'; jobs: DiscoveredJob[]; debugNote?: string }
  | { type: 'JOB_APPLIED'; reason: string; resolvedJobId?: string; externalUrl?: string }
  | { type: 'JOB_DRY_RUN_OK'; reason: string; resolvedJobId?: string; externalUrl?: string }
  | { type: 'JOB_MANUAL_REQUIRED'; reason: string; resolvedJobId?: string; externalUrl?: string }
  | {
      type: 'JOB_EXTERNAL_APPLY';
      reason: string;
      externalUrl?: string;
      autoExternal?: boolean;
      resolvedJobId?: string;
    }
  | { type: 'JOB_SKIPPED'; reason: string; resolvedJobId?: string }
  | { type: 'JOB_FAILED'; reason: string; resolvedJobId?: string; externalUrl?: string }
  | { type: 'SECURITY_STOP'; reason: string }
  | { type: 'CAPTCHA_DETECTED'; url?: string; timestamp?: number }
  | { type: 'OTP_REQUIRED'; label?: string; runId?: string }
  | { type: 'OTP_FILLED'; runId?: string };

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
 * Picks a random non-linear human-like delay in seconds within [min, max] (default 45–120s).
 */
export function pickRandomDelaySeconds(min = 45, max = 120): number {
  const u = Math.random();
  const biased = min + (max - min) * Math.pow(u, 0.7);
  return Math.floor(biased);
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

  function isVisibleCaptchaElement(el) {
    if (!el || !isVisible(el)) return false;
    var rect = el.getBoundingClientRect();
    // Ignore hidden, 0x0, 1x1 tracking/telemetry iframes and tiny invisible reCAPTCHA badges
    if (rect.width < 100 || rect.height < 100) return false;
    var vw = window.innerWidth || 430;
    var vh = window.innerHeight || 932;
    if (rect.bottom <= 0 || rect.right <= 0 || rect.top >= vh || rect.left >= vw) return false;
    return true;
  }

  function detectCaptcha() {
    var path = (location.pathname || '').toLowerCase();
    if (/\\/(checkpoint|challenge|security-verification)\\b/.test(path)) {
      dbg('captcha.match', { reason: 'path', path: path });
      return true;
    }
    var candidates = document.querySelectorAll(
      'iframe[src*="captcha" i], iframe[src*="recaptcha" i], iframe[src*="hcaptcha" i],' +
      'iframe[src*="challenge" i], iframe[src*="arkose" i], iframe[src*="funcaptcha" i],' +
      'form[action*="checkpoint" i],' +
      '[class*="security-challenge" i], [class*="security_verification" i]'
    );
    for (var i = 0; i < candidates.length; i++) {
      var el = candidates[i];
      if (!isVisibleCaptchaElement(el)) continue;
      // Ignore the normal LinkedIn Easy Apply dialog itself
      var src = (el.getAttribute && el.getAttribute('src')) || '';
      var rect = el.getBoundingClientRect();
      dbg('captcha.match', {
        tag: el.tagName,
        id: (el.id || '').slice(0, 40),
        cls: String(el.className || '').slice(0, 60),
        src: src.slice(0, 80),
        w: Math.round(rect.width),
        h: Math.round(rect.height)
      });
      return true;
    }
    return false;
  }

  async function warmupHumanBehavior() {
    if (window.__SAI_WARMED_UP__) return;
    window.__SAI_WARMED_UP__ = true;

    var scrolls = 2 + Math.floor(Math.random() * 3);
    for (var i = 0; i < scrolls; i++) {
      var dy = (Math.random() - 0.5) * 500;
      try { window.scrollBy({ top: dy, behavior: 'smooth' }); } catch (e) {}
      await sleep(350 + Math.random() * 600);
    }

    var moves = 3 + Math.floor(Math.random() * 4);
    for (var j = 0; j < moves; j++) {
      var x = 50 + Math.random() * Math.max(100, (window.innerWidth || 393) - 100);
      var y = 50 + Math.random() * Math.max(100, (window.innerHeight || 852) - 100);
      try {
        if (document.body) {
          document.body.dispatchEvent(new MouseEvent('mousemove', {
            bubbles: true, clientX: x, clientY: y
          }));
        }
      } catch (e) {}
      await sleep(150 + Math.random() * 250);
    }

    await sleep(500 + Math.random() * 800);
  }

  function requestNativeTap(cx, cy) {
    return new Promise(function(resolve) {
      if (!window.ReactNativeWebView || typeof window.ReactNativeWebView.postMessage !== 'function') {
        resolve(false);
        return;
      }
      var reqId = 'tap_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
      window.__SAI_PENDING_TAPS__ = window.__SAI_PENDING_TAPS__ || {};
      var timer = setTimeout(function() {
        delete window.__SAI_PENDING_TAPS__[reqId];
        resolve(false);
      }, 2500);

      window.__SAI_PENDING_TAPS__[reqId] = function(ok) {
        clearTimeout(timer);
        delete window.__SAI_PENDING_TAPS__[reqId];
        resolve(Boolean(ok));
      };

      window.__SAI_RESOLVE_NATIVE_TAP__ = function(id, ok) {
        var fn = window.__SAI_PENDING_TAPS__ && window.__SAI_PENDING_TAPS__[id];
        if (fn) fn(ok);
      };

      post({
        type: 'NATIVE_TAP_REQUEST',
        requestId: reqId,
        x: Math.round(cx * 10) / 10,
        y: Math.round(cy * 10) / 10
      });
    });
  }

  /**
   * Click-verified single-finger iOS Safari tap:
   * 1) Scrolls element into center of viewport.
   * 2) Tries native iOS TouchSynth (isTrusted=true UITouch) while listening for an actual DOM 'click'
   *    on the target element. If TouchSynth lands inside WKWebView with a coordinate offset (e.g. +13pt),
   *    automatically calibrates the offset and retries once natively to hit dead center.
   * 3) GUARANTEED FALLBACK: If native TouchSynth did not actually deliver a 'click' to the target
   *    (e.g. WebKit dropped click or coordinate mismatch), immediately executes the proven full
   *    Hover -> Focus -> TouchEvents -> PointerEvents -> MouseEvents -> el.click() cascade.
   */
  async function humanTap(el) {
    if (!el) return false;

    var style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    var rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;

    try {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (e) {
      try { el.scrollIntoView(true); } catch (e2) {}
    }
    await sleep(450 + Math.random() * 650);

    rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
    var jitterX = (Math.random() - 0.5) * Math.min(rect.width * 0.24, 12);
    var jitterY = (Math.random() - 0.5) * Math.min(rect.height * 0.24, 8);
    var cx = Math.max(rect.left + 4, Math.min(rect.right - 4, rect.left + rect.width / 2 + jitterX));
    var cy = Math.max(rect.top + 4, Math.min(rect.bottom - 4, rect.top + rect.height / 2 + jitterY));

    var vw = window.innerWidth || 430;
    var vh = window.innerHeight || 932;

    if (cx >= 4 && cy >= 4 && cx <= vw - 4 && cy <= vh - 4) {
      var clickTarget = (el.closest && el.closest('button, a, [role="button"], label')) || el;
      var offset = window.__SAI_TAP_OFFSET__ || { dx: 0, dy: 0 };

      async function tryNativeTapOnce(reqX, reqY) {
        var targetClicked = false;
        var winPoint = null;

        function onTargetClick() {
          targetClicked = true;
        }
        function onWinEvent(ev) {
          if (ev && ev.isTrusted) {
            if (typeof ev.clientX === 'number' && typeof ev.clientY === 'number' && (ev.clientX > 0 || ev.clientY > 0)) {
              winPoint = { x: ev.clientX, y: ev.clientY };
            }
            if (ev.type === 'click' && ev.target && (ev.target === clickTarget || ev.target === el || (clickTarget.contains && clickTarget.contains(ev.target)))) {
              targetClicked = true;
            }
          }
        }

        try { clickTarget.addEventListener('click', onTargetClick, true); } catch (e) {}
        try { window.addEventListener('pointerdown', onWinEvent, true); } catch (e) {}
        try { window.addEventListener('click', onWinEvent, true); } catch (e) {}

        var nativeOk = false;
        try {
          nativeOk = await requestNativeTap(reqX, reqY);
          // Give WebKit up to 240ms after touchUp to synthesize and deliver DOM click
          if (nativeOk && !targetClicked) {
            for (var w = 0; w < 8; w++) {
              await sleep(30);
              if (targetClicked || !document.contains(el)) {
                targetClicked = true;
                break;
              }
            }
          }
        } finally {
          try { clickTarget.removeEventListener('click', onTargetClick, true); } catch (e) {}
          try { window.removeEventListener('pointerdown', onWinEvent, true); } catch (e) {}
          try { window.removeEventListener('click', onWinEvent, true); } catch (e) {}
        }

        return { nativeOk: nativeOk, targetClicked: targetClicked, winPoint: winPoint };
      }

      var reqX1 = cx - offset.dx;
      var reqY1 = cy - offset.dy;
      var attempt1 = await tryNativeTapOnce(reqX1, reqY1);

      if (attempt1.winPoint) {
        var errX1 = attempt1.winPoint.x - reqX1;
        var errY1 = attempt1.winPoint.y - reqY1;
        if (Math.abs(errX1) <= 80 && Math.abs(errY1) <= 160) {
          window.__SAI_TAP_OFFSET__ = { dx: errX1, dy: errY1 };
          offset = window.__SAI_TAP_OFFSET__;
        }
      }

      if (attempt1.targetClicked) {
        dbg('tap.native_hit', { x: Math.round(cx), y: Math.round(cy), dx: Math.round(offset.dx), dy: Math.round(offset.dy) });
        return true;
      }

      // If first native tap landed inside WKWebView with a measurable offset, calibrate and retry ONCE natively
      if (attempt1.nativeOk && attempt1.winPoint && (Math.abs(offset.dx) > 2 || Math.abs(offset.dy) > 2)) {
        var reqX2 = cx - offset.dx;
        var reqY2 = cy - offset.dy;
        if (reqX2 >= 4 && reqY2 >= 4 && reqX2 <= vw - 4 && reqY2 <= vh - 4) {
          var attempt2 = await tryNativeTapOnce(reqX2, reqY2);
          if (attempt2.targetClicked) {
            dbg('tap.native_calibrated_hit', { x: Math.round(cx), y: Math.round(cy), dx: Math.round(offset.dx), dy: Math.round(offset.dy) });
            return true;
          }
        }
      }

      dbg('tap.fallback_js', {
        nativeOk: attempt1.nativeOk,
        winPoint: attempt1.winPoint ? (Math.round(attempt1.winPoint.x) + ',' + Math.round(attempt1.winPoint.y)) : 'none',
        target: Math.round(cx) + ',' + Math.round(cy)
      });
    }

    // Guaranteed JS event cascade fallback whenever native TouchSynth did not hit target
    // 1. Hover
    try { el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true, clientX: cx, clientY: cy })); } catch (e) {}
    try { el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientX: cx - 8, clientY: cy - 8 })); } catch (e) {}
    await sleep(60 + Math.random() * 90);
    try { el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientX: cx, clientY: cy })); } catch (e) {}
    await sleep(35 + Math.random() * 50);
    try { el.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false, cancelable: true, clientX: cx, clientY: cy })); } catch (e) {}

    // 2. Focus
    try { el.focus({ preventScroll: true }); } catch (e) {}
    await sleep(25 + Math.random() * 40);

    // 3. TouchEvents
    try {
      if (typeof Touch === 'function' && typeof TouchEvent === 'function') {
        var touchPt = new Touch({ identifier: 1, target: el, clientX: cx, clientY: cy, radiusX: 12, radiusY: 12, force: 1 });
        el.dispatchEvent(new TouchEvent('touchstart', {
          bubbles: true, cancelable: true, composed: true,
          touches: [touchPt], targetTouches: [touchPt], changedTouches: [touchPt]
        }));
        await sleep(50 + Math.random() * 55);
        el.dispatchEvent(new TouchEvent('touchmove', {
          bubbles: true, cancelable: true, composed: true,
          touches: [touchPt], targetTouches: [touchPt], changedTouches: [touchPt]
        }));
        await sleep(15 + Math.random() * 30);
        el.dispatchEvent(new TouchEvent('touchend', {
          bubbles: true, cancelable: true, composed: true,
          touches: [], targetTouches: [], changedTouches: [touchPt]
        }));
        await sleep(30 + Math.random() * 50);
      }
    } catch (e) {}

    // 4. PointerEvents
    try {
      if (typeof PointerEvent === 'function') {
        el.dispatchEvent(new PointerEvent('pointerdown', {
          bubbles: true, cancelable: true, composed: true,
          clientX: cx, clientY: cy,
          pointerId: 1, pointerType: 'touch', isPrimary: true,
          width: 24, height: 24, pressure: 1
        }));
        await sleep(45 + Math.random() * 55);
        el.dispatchEvent(new PointerEvent('pointerup', {
          bubbles: true, cancelable: true, composed: true,
          clientX: cx, clientY: cy,
          pointerId: 1, pointerType: 'touch', isPrimary: true,
          width: 24, height: 24, pressure: 0
        }));
        await sleep(15 + Math.random() * 25);
      }
    } catch (e) {}

    // 5. MouseEvents
    try { el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: cx, clientY: cy })); } catch (e) {}
    await sleep(35 + Math.random() * 45);
    try { el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, clientX: cx, clientY: cy })); } catch (e) {}
    await sleep(15 + Math.random() * 20);

    // 6. Final Click
    el.click();
    return true;
  }

  async function applyComboboxAnswer(el, value) {
    if (!el || !value) return false;
    try {
      try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
      await sleep(120 + Math.random() * 80);
      try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) {} }
      await sleep(120 + Math.random() * 80);
      try { el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); } catch (e) {}
      el.click();
      await sleep(250 + Math.random() * 180);

      var optionSel = '[role="option"], [role="menuitem"], .select__option, [class*="option" i][id*="option" i], [class*="listbox" i] li, li[data-value], [data-option-index]';
      var normalized = String(value).trim().toLowerCase();
      var primaryToken = normalized.split(/[,،(]/)[0].trim();

      function findMatchingOption() {
        var listId = el.getAttribute('aria-controls') || el.getAttribute('aria-owns');
        var listEl = listId ? document.getElementById(listId) : null;
        var options = Array.prototype.slice.call((listEl || document).querySelectorAll(optionSel)).filter(isVisible);
        if (options.length === 0) {
          options = deepAll(optionSel, listEl || document).filter(isVisible);
        }
        var match = options.find(function(o) { return normalize(o.textContent || '').toLowerCase() === normalized; });
        if (!match) match = options.find(function(o) { return normalize(o.textContent || '').toLowerCase().indexOf(normalized) !== -1; });
        if (!match && primaryToken.length >= 3) {
          match = options.find(function(o) { return normalize(o.textContent || '').toLowerCase().indexOf(primaryToken) !== -1; });
        }
        if (!match) match = options.find(function(o) {
          var ot = normalize(o.textContent || '').toLowerCase();
          return ot.length > 2 && normalized.indexOf(ot) !== -1;
        });
        return match || null;
      }

      var target = findMatchingOption();

      // React-Select & Greenhouse async autocomplete (Country, Location/City) do NOT render options until typed WITHOUT blur!
      if (!target) {
        var typeInput = el.tagName === 'INPUT' ? el : (el.querySelector && el.querySelector('input'));
        if (typeInput && isVisible(typeInput)) {
          try { typeInput.focus({ preventScroll: true }); } catch (e) {}
          var queryText = primaryToken.length >= 3 ? String(value).split(/[,،]/)[0].trim() : String(value).trim();
          setNativeInputValue(typeInput, queryText);
          try { typeInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true })); } catch (e) {}
          try { typeInput.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true })); } catch (e) {}
          await sleep(650 + Math.random() * 200);
          target = findMatchingOption();
        }
      }

      if (!target) {
        try { el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); } catch (e) {}
        return false;
      }

      try {
        target.scrollIntoView({ block: 'center' });
        await sleep(80 + Math.random() * 60);
        // React-Select listens to mousedown on options before click
        try { target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); } catch (e) {}
        target.click();
        await sleep(160 + Math.random() * 100);
      } catch (e) {
        return false;
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  function labelForControl(container, el) {
    if (!el) {
      el = container;
      container = document;
    }
    if (!el) return '';

    // 1. aria-label
    var ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel && ariaLabel.trim()) return ariaLabel.trim();

    // 2. aria-labelledby
    var labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      var rootNode = el.getRootNode ? el.getRootNode() : document;
      var parts = labelledBy.split(/\\s+/);
      var combined = [];
      for (var p = 0; p < parts.length; p++) {
        var ref = (rootNode && rootNode.getElementById ? rootNode.getElementById(parts[p]) : null) || document.getElementById(parts[p]);
        if (ref && ref.textContent && ref.textContent.trim()) combined.push(ref.textContent.trim());
      }
      if (combined.length) return combined.join(' ').slice(0, 260);
    }

    // 3. label[for="..."]
    if (el.id) {
      try {
        var escapedId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(el.id) : el.id.replace(/"/g, '\\\\"');
        var lbl = (container && container.querySelector ? container.querySelector('label[for="' + escapedId + '"]') : null) ||
          document.querySelector('label[for="' + escapedId + '"]');
        if (lbl && lbl.textContent && lbl.textContent.trim()) return lbl.textContent.trim().slice(0, 260);
      } catch (e) {}
    }

    // 4. Parent <label>
    var parentLabel = el.closest ? el.closest('label') : null;
    if (parentLabel && parentLabel.textContent) {
      var pTxt = parentLabel.textContent.trim();
      if (pTxt.length > 0 && pTxt.length < 200) return pTxt;
    }

    // 5. placeholder
    var ph = el.getAttribute('placeholder');
    if (ph && ph.trim()) return ph.trim();

    // 6. name / title
    var nm = el.getAttribute('name') || el.getAttribute('title');
    if (nm && nm.trim()) return nm.trim().replace(/[_\\[\\]]/g, ' ');

    // 7. Closest form group / fieldset / question / React-Select wrapper container
    var groupContainer = el.closest ? el.closest('fieldset, [role="group"], .form-group, .field, [class*="question" i], [class*="form-row" i], [class*="select-shell" i], [class*="input-wrapper" i]') : null;
    if (groupContainer) {
      var legend = groupContainer.querySelector('label, legend, .label, [class*="label" i], [class*="question" i]');
      if (legend && legend !== el && legend.textContent && legend.textContent.trim()) {
        return legend.textContent.trim().slice(0, 150);
      }
      var cTxt = (groupContainer.textContent || '').trim().slice(0, 150);
      if (cTxt) return cTxt;
    }

    // 8. previousElementSibling loop
    var prev = el.previousElementSibling;
    while (prev) {
      if (prev.tagName === 'LABEL' || (prev.classList && prev.classList.contains('label'))) {
        var prevTxt = (prev.textContent || '').trim();
        if (prevTxt) return prevTxt.slice(0, 150);
      }
      prev = prev.previousElementSibling;
    }

    return '';
  }

  function isControlRequired(el, labelText) {
    if (el.required) return true;
    if (el.getAttribute('aria-required') === 'true') return true;
    if (el.closest && el.closest('[aria-required="true"]') !== null) return true;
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

  function extractFieldSectionHeading(el) {
    try {
      var section = el.closest && el.closest('section, fieldset, [role="group"], form > div');
      if (section) {
        var h = section.querySelector('h1, h2, h3, h4, legend');
        if (h && h !== el && h.textContent) {
          var t = normalize(h.textContent);
          if (t && t.length <= 120) return t;
        }
      }
    } catch (e) {}
    return undefined;
  }

  function extractFieldErrorText(el) {
    try {
      var errId = el.getAttribute && (el.getAttribute('aria-errormessage') || el.getAttribute('aria-describedby'));
      if (errId) {
        var errEl = document.getElementById(errId.split(/\\s+/)[0]);
        if (errEl && isVisible(errEl)) {
          var et = normalize(errEl.innerText || errEl.textContent || '');
          if (et && /error|required|invalid|enter|valid|مطلوب|خطأ|صحيح/i.test(et)) return et.slice(0, 120);
        }
      }
      var wrap = el.closest && el.closest('.field, .form-group, [class*="field" i], [class*="question" i], fieldset');
      if (wrap) {
        var alertEl = wrap.querySelector('[role="alert"], [class*="error" i], [class*="invalid" i]');
        if (alertEl && isVisible(alertEl)) {
          var at = normalize(alertEl.innerText || alertEl.textContent || '');
          if (at && at.length <= 120) return at;
        }
      }
    } catch (e) {}
    return undefined;
  }

  function isOtpInput(el, lbl) {
    if (!el || el.tagName !== 'INPUT') return false;
    var ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    if (ac === 'one-time-code') return true;
    var check = (
      (lbl || '') + ' ' +
      (el.getAttribute('placeholder') || '') + ' ' +
      (el.getAttribute('name') || '') + ' ' +
      (el.id || '') + ' ' +
      (el.getAttribute('aria-label') || '')
    ).toLowerCase();
    if (/postal|zip|country\\s*code|phone\\s*code|dial\\s*code|area\\s*code|promo|coupon|referral/i.test(check)) {
      return false;
    }
    if (/verification\\s*code|security\\s*code|confirmation\\s*code|one[- ]?time|passcode|\\botp\\b|enter.*code|sent.*code|email\\s*code|sms\\s*code|رمز\\s*التحقق|كود\\s*التحقق|رمز\\s*الأمان|رمز\\s*الامان|رمز\\s*التفعيل|أدخل\\s*الرمز|ادخل\\s*الرمز|كود\\s*التأكيد/i.test(check)) {
      return true;
    }
    var wrap = el.closest && el.closest('div, section, form, fieldset');
    if (wrap && el.maxLength === 1 && wrap.querySelectorAll('input[maxlength="1"]').length >= 4) {
      var wrapTxt = normalize(wrap.innerText || '').toLowerCase().slice(0, 300);
      if (/code|otp|verify|verification|security|رمز|كود|تحقق/.test(wrapTxt)) return true;
    }
    return false;
  }

  function findEmptyOtpInputs(scope) {
    var root = scope || document;
    var inputs = deepAll('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]):not([type="submit"]):not([type="button"]):not([type="file"])', root);
    var otpInputs = [];
    for (var i = 0; i < inputs.length; i++) {
      var inp = inputs[i];
      if (!isVisible(inp) || inp.disabled || inp.readOnly) continue;
      var lbl = labelForControl(root, inp);
      if (isOtpInput(inp, lbl)) {
        otpInputs.push(inp);
      }
    }
    if (otpInputs.length === 0) return [];
    var isMultiBox = otpInputs.length >= 4 && otpInputs.every(function(x) { return x.maxLength === 1; });
    if (isMultiBox) {
      var allFilled = otpInputs.every(function(x) { return normalize(x.value || '').length >= 1; });
      return allFilled ? [] : otpInputs;
    }
    return otpInputs.filter(function(x) { return normalize(x.value || '').length < 4; });
  }

  async function waitForOtpEntry(scope) {
    var otpBoxes = findEmptyOtpInputs(scope);
    if (otpBoxes.length === 0) return false;
    var firstBox = otpBoxes[0];
    var otpLabel = labelForControl(scope || document, firstBox) || 'رمز التحقق (OTP)';
    dbg('otp.wait_start', { boxes: otpBoxes.length, label: otpLabel.slice(0, 60) });
    try {
      firstBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
      firstBox.style.outline = '3px solid #f59e0b';
      firstBox.style.boxShadow = '0 0 0 6px rgba(245,158,11,0.25)';
      firstBox.focus();
      firstBox.click();
    } catch (e) {}
    post({ type: 'OTP_REQUIRED', label: otpLabel.slice(0, 80) });
    post({
      type: 'SCRIPT_PROGRESS',
      message: 'مطلوب رمز التحقق (OTP) — اضغط الكود الظاهر على الكيبورد الآن وسيكمل سعي التقديم تلقائياً...'
    });

    var filled = false;
    for (var tick = 0; tick < 240; tick++) {
      await sleep(500);
      var remaining = findEmptyOtpInputs(scope);
      if (remaining.length === 0) {
        filled = true;
        break;
      }
    }

    try {
      firstBox.style.outline = '';
      firstBox.style.boxShadow = '';
    } catch (e) {}

    if (filled) {
      dbg('otp.filled', { boxes: otpBoxes.length });
      post({ type: 'OTP_FILLED' });
      post({ type: 'SCRIPT_PROGRESS', message: 'تم استلام رمز التحقق — جاري إكمال التقديم والضغط على إرسال...' });
      await sleep(900);
    }
    return filled;
  }

  function findFieldElement(container, fieldId) {
    var scope = container || document;
    var byAttr = deepAll('[data-sai-field-id="' + fieldId.replace(/"/g, '\\\\"') + '"]', scope)[0];
    if (byAttr) return byAttr;
    try {
      var byId = document.getElementById(fieldId);
      if (byId) return byId;
    } catch (e) {}
    return null;
  }

  function scanUnansweredFields(container, includeOptionalText) {
    var scope = container || document;
    var fields = [];
    var seen = new Set();
    var counter = 0;

    function nextId() {
      counter += 1;
      return 'sai_f_' + counter;
    }

    // 1. Inputs, textareas, selects, contenteditable, combobox, textbox, listbox
    var selectors = [
      'input:not([type="hidden"]):not([type="file"]):not([type="search"]):not([type="radio"]):not([type="checkbox"]):not([type="submit"]):not([type="button"]):not([type="image"]):not([type="reset"])',
      'textarea',
      'select',
      '[contenteditable="true"]',
      '[role="combobox"]:not([aria-disabled="true"])',
      'button[aria-haspopup="listbox"]:not([aria-disabled="true"])',
      '[role="textbox"]:not([aria-disabled="true"])',
      '[role="listbox"]'
    ];
    var elements = deepAll(selectors.join(','), scope);

    for (var i = 0; i < elements.length; i++) {
      var el = elements[i];
      if (seen.has(el)) continue;
      if (!isVisible(el) || el.disabled || el.readOnly || el.getAttribute('aria-disabled') === 'true') continue;

      var role = el.getAttribute('role') || '';
      var isCombobox = role === 'combobox' || el.getAttribute('aria-haspopup') === 'listbox' || role === 'listbox';

      if (el.tagName === 'SELECT') {
        var selectedOpt = el.options && el.selectedIndex >= 0 ? el.options[el.selectedIndex] : null;
        var selVal = normalize(el.value || '');
        var selText = normalize(selectedOpt ? selectedOpt.text : '');
        var isPlaceholder = !selVal || /^(select an option|select|اختر|اختيار|choose|--)/i.test(selText);
        if (!isPlaceholder && !el.dataset.saiFilled) continue;
        if (el.dataset.saiFilled) continue;

        var selLbl = labelForControl(scope, el) || 'قائمة اختيار';
        var options = [];
        for (var o = 0; o < el.options.length; o++) {
          var optTxt = normalize(el.options[o].text || '');
          if (optTxt && !/^(select an option|select|اختر|اختيار|choose|--)/i.test(optTxt)) {
            options.push(optTxt);
          }
        }
        if (options.length === 0) continue;

        seen.add(el);
        var sfid = nextId();
        el.setAttribute('data-sai-field-id', sfid);
        fields.push({
          id: sfid,
          kind: 'select',
          label: selLbl,
          required: isControlRequired(el, selLbl) || true,
          options: options.slice(0, 25)
        });
        continue;
      }

      if (isCombobox) {
        if (el.dataset.saiFilled) continue;
        var comboVal = normalize(el.value || el.innerText || '');
        var comboPlaceholder = !comboVal || /^(select an option|select|please select|choose|اختر|اختيار|--)/i.test(comboVal);
        if (!comboPlaceholder) continue;
        var comboLbl = labelForControl(scope, el);
        if (!comboLbl) continue;
        var comboReq = isControlRequired(el, comboLbl);
        if (!comboReq && !includeOptionalText) continue;

        var comboOptions = undefined;
        var listId = el.getAttribute('aria-controls') || el.getAttribute('aria-owns');
        if (listId) {
          var listEl = document.getElementById(listId);
          if (listEl) {
            var parsedOpts = Array.prototype.slice.call(listEl.querySelectorAll('[role="option"]'))
              .map(function(o) { return (o.textContent || '').trim(); })
              .filter(Boolean);
            if (parsedOpts.length > 0) comboOptions = parsedOpts.slice(0, 25);
          }
        }

        seen.add(el);
        var cfid2 = nextId();
        el.setAttribute('data-sai-field-id', cfid2);
        fields.push({
          id: cfid2,
          kind: 'combobox',
          label: comboLbl,
          required: comboReq,
          options: comboOptions
        });
        continue;
      }

      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        if (el.value && el.value.trim().length > 0 && !el.dataset.saiFilled) continue;
        if (el.dataset.saiFilled) continue;
      } else if (el.isContentEditable || role === 'textbox') {
        if (el.textContent && el.textContent.trim().length > 0 && !el.dataset.saiFilled) continue;
        if (el.dataset.saiFilled) continue;
      }

      var lbl = labelForControl(scope, el);
      if (!lbl) continue;
      // Never ask AI to guess an OTP / Verification Code input — waitForOtpEntry handles it with iOS keyboard AutoFill
      if (isOtpInput(el, lbl)) continue;
      var req = isControlRequired(el, lbl);
      if (!req && !includeOptionalText) continue;

      seen.add(el);
      var fid = nextId();
      el.setAttribute('data-sai-field-id', fid);
      var inputType = (el.getAttribute('type') || '').toLowerCase();
      var kind = el.tagName === 'TEXTAREA'
        ? 'textarea'
        : (el.isContentEditable || role === 'textbox'
          ? 'text'
          : (inputType === 'number' || el.getAttribute('inputmode') === 'numeric' || el.getAttribute('inputmode') === 'decimal' ? 'number' : 'text'));
      fields.push({
        id: fid,
        kind: kind,
        label: lbl,
        required: req,
        sectionHeading: extractFieldSectionHeading(el),
        errorText: extractFieldErrorText(el)
      });
    }

    // 2A. Radio groups inside <fieldset> or [role="radiogroup"]
    var coveredRadios = new Set();
    var groups = deepAll('fieldset, [role="radiogroup"]', scope);
    for (var k = 0; k < groups.length; k++) {
      var grp = groups[k];
      if (!isVisible(grp)) continue;
      var radios = Array.prototype.slice.call(grp.querySelectorAll('input[type="radio"]'));
      var ariaRadios = radios.length === 0 ? Array.prototype.slice.call(grp.querySelectorAll('[role="radio"]')) : [];
      if (radios.length === 0 && ariaRadios.length === 0) continue;
      radios.forEach(function(r) { coveredRadios.add(r); });
      if (radios.some(function(r) { return r.checked; })) continue;
      if (ariaRadios.some(function(r) { return r.getAttribute('aria-checked') === 'true'; })) continue;

      var legendEl = grp.querySelector('legend, h2, h3, h4, p, [class*="title" i], [class*="label" i], span');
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
      radios.forEach(function(r) { r.setAttribute('data-sai-radio-group', rfid); });
      fields.push({
        id: rfid,
        kind: 'radio',
        label: qLabel.slice(0, 260),
        required: true,
        options: radioOptions.slice(0, 20),
        sectionHeading: extractFieldSectionHeading(grp),
        errorText: extractFieldErrorText(grp)
      });
    }

    // 2B. Standalone Yes/No & radio groups NOT inside <fieldset> or [role="radiogroup"] (very common in LinkedIn mobile & ATS!)
    var allRadios = deepAll('input[type="radio"]', scope);
    var looseGroups = {};
    var looseOrder = [];
    for (var lr = 0; lr < allRadios.length; lr++) {
      var rEl = allRadios[lr];
      if (coveredRadios.has(rEl) || rEl.disabled) continue;
      var rAssoc = rEl.id ? (function() {
        try {
          var esc = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(rEl.id) : rEl.id.replace(/"/g, '\\\\"');
          return document.querySelector('label[for="' + esc + '"]');
        } catch (e) { return null; }
      })() : rEl.closest('label');
      if (!isVisible(rEl) && !isVisible(rAssoc) && !isVisible(rEl.parentElement)) continue;
      var gKey = rEl.name ? ('name:' + rEl.name) : ('parent:' + (looseOrder.length));
      if (!looseGroups[gKey]) {
        looseGroups[gKey] = [];
        looseOrder.push(gKey);
      }
      looseGroups[gKey].push(rEl);
    }
    for (var lg = 0; lg < looseOrder.length; lg++) {
      var gRadios = looseGroups[looseOrder[lg]];
      if (gRadios.length < 2) continue;
      if (gRadios.some(function(r) { return r.checked; })) continue;

      // Find smallest common ancestor holding all radios in this group
      var commonWrap = gRadios[0].parentElement;
      while (commonWrap && commonWrap !== document.body && !gRadios.every(function(r) { return commonWrap.contains(r); })) {
        commonWrap = commonWrap.parentElement;
      }
      if (!commonWrap) commonWrap = gRadios[0].parentElement || document.body;
      var questionWrap = (commonWrap.closest && commonWrap.closest('[class*="question" i], [class*="field" i], .form-group, section, li')) || commonWrap.parentElement || commonWrap;

      var gOpts = [];
      for (var go = 0; go < gRadios.length; go++) {
        var optTxt2 = labelForControl(commonWrap, gRadios[go]) || normalize(gRadios[go].value || '');
        if (optTxt2) gOpts.push(optTxt2);
      }
      if (gOpts.length === 0) continue;

      // Extract question text cleanly by inspecting header/label elements above the radio circles
      var gLabel = '';
      var candidateLbls = questionWrap.querySelectorAll('legend, h2, h3, h4, p, label, span, div');
      for (var cl = 0; cl < candidateLbls.length; cl++) {
        var cand = candidateLbls[cl];
        if (!isVisible(cand)) continue;
        if (gRadios.some(function(r) { return cand.contains(r); })) continue;
        var ct = normalize(cand.innerText || cand.textContent || '');
        if (ct.length >= 6 && ct.length <= 240 && !gOpts.some(function(o) { return o.toLowerCase() === ct.toLowerCase(); })) {
          gLabel = ct;
          break;
        }
      }
      if (!gLabel) {
        gLabel = normalize(questionWrap.getAttribute('aria-label') || gRadios[0].name || 'سؤال اختيار نعم أو لا').replace(/[_\\[\\]]/g, ' ');
      }

      var lrfid = nextId();
      commonWrap.setAttribute('data-sai-field-id', lrfid);
      gRadios.forEach(function(r) { r.setAttribute('data-sai-radio-group', lrfid); });
      fields.push({
        id: lrfid,
        kind: 'radio',
        label: gLabel.slice(0, 260),
        required: true,
        options: gOpts.slice(0, 20),
        sectionHeading: extractFieldSectionHeading(commonWrap),
        errorText: extractFieldErrorText(questionWrap)
      });
    }

    // 2C. Yes / No toggle button pairs (modern ATS & LinkedIn segmented buttons without <input type="radio">)
    var toggleContainers = deepAll('div, fieldset, [role="group"]', scope);
    var seenToggleBtns = new Set();
    for (var tc = 0; tc < toggleContainers.length; tc++) {
      var tWrap = toggleContainers[tc];
      if (!isVisible(tWrap) || tWrap.querySelector('input[type="radio"]')) continue;
      var directBtns = Array.prototype.slice.call(tWrap.children).filter(function(ch) {
        return (ch.tagName === 'BUTTON' || ch.getAttribute('role') === 'button') && isVisible(ch) && !seenToggleBtns.has(ch);
      });
      if (directBtns.length !== 2) continue;
      var bTexts = directBtns.map(function(b) { return cleanLabel(b.innerText || b.textContent || ''); });
      var isYesNoPair = bTexts.some(function(t) { return /^(yes|نعم)$/i.test(t); }) && bTexts.some(function(t) { return /^(no|لا)$/i.test(t); });
      if (!isYesNoPair) continue;
      var alreadyActive = directBtns.some(function(b) {
        return b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-checked') === 'true' || /selected|active|checked/i.test(String(b.className || ''));
      });
      directBtns.forEach(function(b) { seenToggleBtns.add(b); });
      if (alreadyActive) continue;
      var tQuestionWrap = tWrap.parentElement || tWrap;
      var tLabel = '';
      var tPrev = tWrap.previousElementSibling;
      if (tPrev && isVisible(tPrev)) tLabel = normalize(tPrev.innerText || tPrev.textContent || '');
      if (!tLabel) {
        var tLblEl = tQuestionWrap.querySelector('label, legend, h3, h4, p');
        if (tLblEl && !tWrap.contains(tLblEl)) tLabel = normalize(tLblEl.innerText || tLblEl.textContent || '');
      }
      if (!tLabel || tLabel.length < 4) continue;

      var tfid = nextId();
      tWrap.setAttribute('data-sai-field-id', tfid);
      directBtns.forEach(function(b) { b.setAttribute('data-sai-toggle-group', tfid); });
      fields.push({
        id: tfid,
        kind: 'radio',
        label: tLabel.slice(0, 260),
        required: true,
        options: bTexts,
        sectionHeading: extractFieldSectionHeading(tQuestionWrap),
        errorText: extractFieldErrorText(tQuestionWrap)
      });
    }

    // 3. Required unchecked checkboxes (skips optional "Follow company")
    var checkboxes = deepAll('input[type="checkbox"], [role="checkbox"]', scope);
    for (var c = 0; c < checkboxes.length; c++) {
      var cb = checkboxes[c];
      var isNativeCb = cb.tagName === 'INPUT';
      var isChecked = isNativeCb ? cb.checked : cb.getAttribute('aria-checked') === 'true';
      if (!(isVisible(cb) || isVisible(cb.closest('label') || cb.parentElement)) || cb.disabled || isChecked) continue;
      var cbLbl = labelForControl(scope, cb);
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

    return fields.slice(0, 25);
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

      var el = findFieldElement(container, f.id);
      if (!el) continue;

      if (f.kind === 'combobox') {
        var comboOk = await applyComboboxAnswer(el, ans.value);
        if (!comboOk && el.tagName === 'INPUT') {
          // Last-resort direct text entry for free-text combobox inputs
          await humanFillInput(el, String(ans.value || ''));
          comboOk = Boolean(normalize(el.value || ''));
        }
        if (comboOk) {
          el.dataset.saiFilled = '1';
          filledCount += 1;
        } else if (f.required && !unanswerableReason) {
          unanswerableReason = 'لم يتطابق خيار القائمة للسؤال: ' + f.label.slice(0, 70);
        }
        continue;
      }

      if (f.kind === 'select') {
        var targetLower = String(ans.value || '').trim().toLowerCase();
        var opt = Array.prototype.slice.call(el.options || []).find(function(o) {
          return (o.textContent || '').trim().toLowerCase() === targetLower ||
            (o.value || '').trim().toLowerCase() === targetLower;
        }) || Array.prototype.slice.call(el.options || []).find(function(o) {
          var ot = (o.textContent || '').trim().toLowerCase();
          return ot && targetLower && (ot.indexOf(targetLower) !== -1 || targetLower.indexOf(ot) !== -1);
        });
        if (opt) {
          el.value = opt.value;
          el.dispatchEvent(new Event('change', { bubbles: true }));
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dataset.saiFilled = '1';
          await humanPause(120, 220);
          filledCount += 1;
        } else if (f.required && !unanswerableReason) {
          unanswerableReason = 'لم يتطابق خيار القائمة للسؤال: ' + f.label.slice(0, 70);
        }
        continue;
      }

      if (f.kind === 'text' || f.kind === 'textarea' || f.kind === 'number') {
        var cleanVal = f.kind === 'number'
          ? (String(ans.value || '').replace(/[^\\d.]/g, '') || String(ans.value || ''))
          : String(ans.value || '');
        if (!cleanVal) continue;
        if (el.isContentEditable) {
          el.textContent = cleanVal;
          el.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
          await humanFillInput(el, cleanVal);
        }
        el.dataset.saiFilled = '1';
        filledCount += 1;
        continue;
      }

      if (f.kind === 'radio') {
        var targetRadio = normalize(ans.value).toLowerCase();
        var taggedRadios = deepAll('[data-sai-radio-group="' + f.id.replace(/"/g, '\\\\"') + '"]', container || document);
        var radios = taggedRadios.length > 0 ? taggedRadios : Array.prototype.slice.call(el.querySelectorAll('input[type="radio"]'));
        var toggleBtns = deepAll('[data-sai-toggle-group="' + f.id.replace(/"/g, '\\\\"') + '"]', container || document);
        var ariaRadios = (radios.length === 0 && toggleBtns.length === 0) ? Array.prototype.slice.call(el.querySelectorAll('[role="radio"]')) : [];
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
          var assocLabel = null;
          if (chosen.id) {
            try {
              var escRadioId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(chosen.id) : chosen.id.replace(/"/g, '\\\\"');
              assocLabel = el.querySelector('label[for="' + escRadioId + '"]') || document.querySelector('label[for="' + escRadioId + '"]');
            } catch (e) {}
          }
          if (!assocLabel && chosen.closest) assocLabel = chosen.closest('label');
          var tapTarget = (assocLabel && isVisible(assocLabel)) ? assocLabel : (isVisible(chosen) ? chosen : (chosen.parentElement || chosen));
          await humanTap(tapTarget);
          if (!chosen.checked) {
            chosen.checked = true;
            try { chosen.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
            try { chosen.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
            try { chosen.click(); } catch (e) {}
          }
          el.dataset.saiFilled = '1';
          filledCount += 1;
        } else if (toggleBtns.length > 0) {
          var chosenToggle = null;
          for (var tb = 0; tb < toggleBtns.length; tb++) {
            var tbTxt = cleanLabel(toggleBtns[tb].innerText || toggleBtns[tb].textContent || '').toLowerCase();
            if (tbTxt === targetRadio || (tbTxt && targetRadio && (tbTxt.indexOf(targetRadio) !== -1 || targetRadio.indexOf(tbTxt) !== -1))) {
              chosenToggle = toggleBtns[tb];
              break;
            }
          }
          if (chosenToggle) {
            await humanTap(chosenToggle);
            el.dataset.saiFilled = '1';
            filledCount += 1;
          } else if (f.required && !unanswerableReason) {
            unanswerableReason = 'لم يتطابق خيار السؤال: ' + f.label.slice(0, 70);
          }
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
            el.dataset.saiFilled = '1';
            filledCount += 1;
          } else if (f.required && !unanswerableReason) {
            unanswerableReason = 'لم يتطابق خيار السؤال: ' + f.label.slice(0, 70);
          }
        } else if (f.required && !unanswerableReason) {
          unanswerableReason = 'لم يتطابق خيار السؤال: ' + f.label.slice(0, 70);
        }
        continue;
      }

      if (f.kind === 'checkbox') {
        var isNative = el.tagName === 'INPUT';
        var alreadyChecked = isNative ? el.checked : el.getAttribute('aria-checked') === 'true';
        if (String(ans.value).toLowerCase() === 'true' && !alreadyChecked) {
          await humanTap(el.closest('label') || el);
          if (isNative && !el.checked) {
            el.checked = true;
            el.dispatchEvent(new Event('change', { bubbles: true }));
          }
          el.dataset.saiFilled = '1';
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
export function buildExtractJobsScript(
  fallbackCity: string,
  easyApplyOnly = true
): string {
  const cityLiteral = JSON.stringify(fallbackCity);
  const easyOnlyLiteral = JSON.stringify(Boolean(easyApplyOnly));
  return `(async function() {
  var EASY_APPLY_ONLY = ${easyOnlyLiteral};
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
    var path = (window.location.pathname || '').toLowerCase();
    if (/\\/(checkpoint|challenge|security-verification)\\b/.test(path)) return true;
    var headings = Array.prototype.slice.call(document.querySelectorAll('h1, h2, [role="dialog"]'));
    for (var i = 0; i < headings.length; i++) {
      var txt = ((headings[i].innerText || headings[i].textContent) || '').toLowerCase();
      if (/let's do a quick security check|account has been restricted|temporarily restricted|أثبت أنك لست روبوت|تم تقييد حسابك/.test(txt)) {
        return true;
      }
    }
    return false;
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
    return /^(التقدم السهل|التقديم السهل|التقديم السريع|التقدم السريع|تقديم سريع|تقدم سريع|easy apply|quick apply|تم التقدم|تم التقديم|applied|مروّج|مروج|promoted|جديد|new|منذ\\s|\\d+\\s*(d|w|h|m|mo|day|week|hour|month)|جارٍ|جاري|actively reviewing|be an early applicant|كن من أوائل|توصيل سريع|×|x)$/i.test(line)
      || /التقدم السهل|التقديم السهل|التقديم السريع|التقدم السريع|easy apply|quick apply|مراجعة المتقدمين|actively reviewing|منذ\\s+\\d|ago$/i.test(line);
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
    var isEasyApply = /التقدم السهل|التقديم السهل|تقدم سهل|التقديم السريع|التقدم السريع|تقديم سريع|تقدم سريع|easy apply|quick apply/i.test(rawText);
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
      alreadyApplied: alreadyApplied,
      isEasyApply: isEasyApply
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
        isEasyApply: details.isEasyApply,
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

  // LinkedIn's AI Job Search sometimes ignores f_AL=true in the URL — activate the Easy Apply filter pill if unselected
  if (EASY_APPLY_ONLY) {
    try {
      var filterBtns = Array.prototype.slice.call(document.querySelectorAll('button, [role="button"], [role="checkbox"], [role="switch"]'));
      for (var fb = 0; fb < filterBtns.length; fb++) {
        var chip = filterBtns[fb];
        var chipTxt = normalize(chip.innerText || chip.getAttribute('aria-label') || '');
        if (/^(التقدم السهل|التقديم السهل|التقديم السريع|التقدم السريع|easy apply|quick apply)$/i.test(chipTxt)) {
          var isOn = chip.getAttribute('aria-checked') === 'true' || chip.getAttribute('aria-pressed') === 'true';
          if (!isOn) {
            chip.click();
            await sleep(1800);
          }
          break;
        }
      }
    } catch (e) {}
  }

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

  if (EASY_APPLY_ONLY && found.length > 0) {
    var easyOnlyList = found.filter(function(j) { return j.isEasyApply; });
    if (easyOnlyList.length > 0) {
      found = easyOnlyList;
    }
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
  manualTapToAvoidCaptcha?: boolean;
  includeExternalJobs?: boolean;
  excludedKeywords: string[];
  knownTitle?: string;
  knownCompany?: string;
  runId: string;
}): string {
  const dryRunLiteral = JSON.stringify(Boolean(options.dryRun));
  const aiEnabledLiteral = JSON.stringify(Boolean(options.aiFormAgentEnabled));
  const manualTapLiteral = JSON.stringify(Boolean(options.manualTapToAvoidCaptcha));
  const allowExternalLiteral = JSON.stringify(Boolean(options.includeExternalJobs));
  const excludedLiteral = JSON.stringify(options.excludedKeywords);
  const knownTitleLiteral = JSON.stringify(options.knownTitle || '');
  const knownCompanyLiteral = JSON.stringify(options.knownCompany || '');

  return `(async function() {
  var DRY_RUN = ${dryRunLiteral};
  var AI_ENABLED = ${aiEnabledLiteral};
  var MANUAL_TAP = ${manualTapLiteral};
  var ALLOW_EXTERNAL = ${allowExternalLiteral};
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
    var path = (window.location.pathname || '').toLowerCase();
    if (/\\/(checkpoint|challenge|security-verification)\\b/.test(path)) {
      dbg('security.match', { reason: 'path', path: path });
      return 'تم توجيه الصفحة إلى تحقق أمني أو كابتشا';
    }
    if (detectCaptcha()) {
      return 'ظهر إطار تحقق أمني (كابتشا) داخل الصفحة';
    }
    // Check only visible headings/dialogs (never the job description body text)
    var blocks = deepAll('h1, h2, [role="dialog"], [role="alert"]', document);
    for (var i = 0; i < blocks.length; i++) {
      var blk = blocks[i];
      if (!isVisible(blk)) continue;
      var txt = normalize(blk.innerText || blk.textContent || '').toLowerCase();
      if (txt.length > 600) continue;
      if (/let's do a quick security check|account has been restricted|temporarily restricted|verify your identity to continue|أثبت أنك لست روبوت|تم تقييد حسابك|لنجرِ تحققاً أمنياً سريعاً/.test(txt)) {
        dbg('security.match', { reason: 'heading', text: txt.slice(0, 100) });
        return 'ظهرت رسالة تحقق أمني أو تقييد على الحساب';
      }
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
    var selector = includeLinks
      ? 'button, a, [role="button"], input[type="submit"], input[type="button"]'
      : 'button, [role="button"], input[type="submit"], input[type="button"]';
    var items = deepAll(selector, scope);
    for (var i = 0; i < items.length; i++) {
      var el = items[i];
      if (!isVisible(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
      // Never treat a whole job card (which contains the words "Easy Apply") as the button
      if (el.closest('[componentkey^="job-card-component-ref-"], [data-job-id], [data-occludable-job-id]') && scope === document) continue;
      if (scope === document && (isFilterChip(el) || el.closest('[role="radiogroup"], [role="toolbar"]') || el.getAttribute('role') === 'radio')) continue;
      var label = cleanLabel(el.getAttribute('aria-label') || '');
      var text = cleanLabel(el.innerText || el.textContent || el.value || '');
      if ((label.length <= 120 && pattern.test(label)) || (text.length <= 55 && pattern.test(text))) {
        return el;
      }
    }
    return null;
  }

  function findEasyApply() {
    var easyRe = /easy apply|quick apply|التقدم السهل|التقديم السهل|تقدم سهل|تقديم سهل|التقديم السريع|التقدم السريع|تقديم سريع|تقدم سريع/i;
    var links = deepAll('a[href*="openSDUIApplyFlow"], a[href*="/apply/"][href*="/jobs/view/"]').filter(function(a) {
      if (!isVisible(a)) return false;
      var href = String(a.getAttribute('href') || a.href || '');
      // Never treat external/offsite apply links ("التقدم ↗" / openOffsiteApply) as Easy Apply
      if (/offsite|external/i.test(href) || a.getAttribute('target') === '_blank') return false;
      var label = cleanLabel(a.getAttribute('aria-label') || '');
      var text = cleanLabel(a.innerText || a.textContent || '');
      if (easyRe.test(label) || easyRe.test(text)) return true;
      // Only trust openSDUIApplyFlow without explicit text if it does NOT look like a plain external Apply button
      if (/openSDUIApplyFlow/i.test(href) && !/^(التقدم|تقدم|apply|apply now)$/i.test(text)) return true;
      return false;
    });
    if (links.length) return links[0];
    return findActionElement(document, easyRe, true);
  }

  function findExternalApply() {
    var easyRe = /easy apply|quick apply|التقدم السهل|التقديم السهل|تقدم سهل|تقديم سهل|التقديم السريع|التقدم السريع|تقديم سريع|تقدم سريع/i;
    var extLinks = deepAll('a[href*="offsite" i], a[href*="externalApply" i], a[href*="openOffsiteApply" i]').filter(function(a) {
      if (!isVisible(a)) return false;
      if (a.closest('[componentkey^="job-card-component-ref-"], [data-job-id], [data-occludable-job-id], nav, footer')) return false;
      var txt = cleanLabel((a.getAttribute('aria-label') || '') + ' ' + (a.innerText || a.textContent || ''));
      return !easyRe.test(txt);
    });
    if (extLinks.length) return extLinks[0];

    var candidates = deepAll('button, a, [role="button"]', document);
    for (var i = 0; i < candidates.length; i++) {
      var el = candidates[i];
      if (!isVisible(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
      if (el.closest('[componentkey^="job-card-component-ref-"], [data-job-id], [data-occludable-job-id], nav, footer, [role="tablist"], [role="menubar"]')) continue;
      if (isFilterChip(el)) continue;
      var label = cleanLabel(el.getAttribute('aria-label') || '').replace(/[\\u2190-\\u21FF\\u2B00-\\u2BFF↗↘→←]/g, '').trim();
      var text = cleanLabel(el.innerText || el.textContent || '').replace(/[\\u2190-\\u21FF\\u2B00-\\u2BFF↗↘→←]/g, '').trim();
      if (easyRe.test(label) || easyRe.test(text)) continue;
      if (text.length <= 45 && /^(apply|apply now|apply externally|تقدم|تقدم الآن|التقدم|التقديم|التقدم الآن|التقديم الآن)$/i.test(text)) {
        return el;
      }
      if (label.length <= 140 && (/apply on company|apply externally|external apply|التقدم على موقع|تقدم عبر موقع|التقديم على موقع|التقدم لوظيفة|التقدم للوظيفة/i.test(label))) {
        return el;
      }
    }
    return null;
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

  function showTapPrompt(el, message) {
    try { clearTapPrompt(); } catch (e) {}
    if (el) {
      try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
      el.setAttribute('data-sai-prev-outline', el.style.outline || '');
      el.setAttribute('data-sai-prev-shadow', el.style.boxShadow || '');
      el.setAttribute('data-sai-highlighted', '1');
      el.style.outline = '4px solid #10b981';
      el.style.outlineOffset = '3px';
      el.style.boxShadow = '0 0 0 8px rgba(16,185,129,0.28)';
    }
    var banner = document.createElement('div');
    banner.id = 'sai-manual-tap-banner';
    banner.setAttribute('dir', 'rtl');
    banner.style.cssText = 'position:fixed;bottom:14px;left:12px;right:12px;z-index:2147483647;background:#064e3b;color:#ffffff;padding:12px 14px;border-radius:14px;font-family:-apple-system,sans-serif;font-size:14px;font-weight:700;text-align:center;box-shadow:0 10px 25px rgba(0,0,0,0.35);pointer-events:none;border:2px solid #34d399;';
    banner.textContent = message;
    (document.body || document.documentElement).appendChild(banner);
  }

  function clearTapPrompt() {
    var banner = document.getElementById('sai-manual-tap-banner');
    if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
    var highlighted = deepAll('[data-sai-highlighted="1"]', document);
    for (var i = 0; i < highlighted.length; i++) {
      var h = highlighted[i];
      h.style.outline = h.getAttribute('data-sai-prev-outline') || '';
      h.style.boxShadow = h.getAttribute('data-sai-prev-shadow') || '';
      h.removeAttribute('data-sai-highlighted');
      h.removeAttribute('data-sai-prev-outline');
      h.removeAttribute('data-sai-prev-shadow');
    }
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

    await warmupHumanBehavior();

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

      externalApplyBtn = findExternalApply();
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
        var extAnchor = externalApplyBtn.tagName === 'A'
          ? externalApplyBtn
          : ((externalApplyBtn.querySelector && externalApplyBtn.querySelector('a[href]')) ||
            (externalApplyBtn.closest && externalApplyBtn.closest('a[href]')));
        var extHref = (extAnchor && (extAnchor.href || extAnchor.getAttribute('href'))) ||
          externalApplyBtn.getAttribute('href') || '';
        if (extHref && !/^https?:\\/\\//i.test(extHref)) {
          try { extHref = new URL(extHref, location.href).href; } catch (e) { extHref = ''; }
        }

        if (!ALLOW_EXTERNAL) {
          post({
            type: 'JOB_EXTERNAL_APPLY',
            reason: 'تقديم خارجي عبر موقع الشركة — فعّل «التقديم التلقائي على الوظائف الخارجية» من الإعدادات أو افتحها يدوياً',
            externalUrl: extHref && /^https?:\\/\\//i.test(extHref) ? extHref : undefined,
            autoExternal: false,
            resolvedJobId: resolvedJobId
          });
          return;
        }

        // Automatically tap the external Apply button with native TouchSynth (isTrusted=true) and keep navigation inside this WebView
        try {
          if (externalApplyBtn.removeAttribute) externalApplyBtn.removeAttribute('target');
          if (extAnchor && extAnchor.removeAttribute) extAnchor.removeAttribute('target');
          window.open = function(url) {
            if (url && /^https?:\\/\\//i.test(String(url))) {
              window.location.assign(String(url));
            }
            return window;
          };
        } catch (e) {}

        post({ type: 'SCRIPT_PROGRESS', message: 'جاري ضغط زر «التقدم» الخارجي والانتقال لموقع الشركة...' });
        dbg('external.click', { href: extHref.slice(0, 180), resolvedJobId: resolvedJobId });
        await humanPause(450, 900);
        await humanTap(externalApplyBtn);

        // Wait briefly in case LinkedIn opens a "Continue to company site" interstitial modal before redirecting
        for (var extWait = 0; extWait < 6; extWait++) {
          await sleep(600);
          var modal = deepAll('dialog[open], [role="dialog"], [aria-modal="true"]').filter(isVisible)[0];
          if (modal) {
            var continueBtn = findActionElement(
              modal,
              /^(continue|proceed|apply|go to|متابعة|الانتقال|تقديم|استمرار)$/i,
              true
            ) || findActionElement(modal, /continue to|apply on|المتابعة إلى|الانتقال إلى/i, true);
            if (continueBtn) {
              try { continueBtn.removeAttribute('target'); } catch (e) {}
              var contHref = continueBtn.href || continueBtn.getAttribute('href') || '';
              if (contHref && /^https?:\\/\\//i.test(contHref)) extHref = contHref;
              dbg('external.interstitial_click', { href: extHref.slice(0, 180) });
              await humanTap(continueBtn);
            }
          }
        }

        post({
          type: 'JOB_EXTERNAL_APPLY',
          reason: 'تم ضغط زر التقديم الخارجي — جاري فتح موقع الشركة وتعبئة النموذج...',
          externalUrl: extHref && /^https?:\\/\\//i.test(extHref) ? extHref : undefined,
          autoExternal: true,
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
    var container = alreadyOpen || null;

    if (!alreadyOpen) {
      if (MANUAL_TAP) {
        post({ type: 'SCRIPT_PROGRESS', message: 'اضغط زر «التقدم السهل» المحدد بالأخضر بإصبعك لتجنب الكابتشا...' });
        showTapPrompt(easyApplyBtn, 'اضغط زر «التقدم السهل» المحدد بالأخضر بإصبعك (لتجنب الكابتشا)');
        for (var tapWait = 0; tapWait < 150; tapWait++) {
          await sleep(400);
          var tapSec = detectSecurityIssue();
          if (tapSec) {
            clearTapPrompt();
            post({ type: 'SECURITY_STOP', reason: tapSec });
            return;
          }
          container = getActiveApplyContainer();
          if (container) break;
        }
        clearTapPrompt();
      } else {
        post({ type: 'SCRIPT_PROGRESS', message: 'جاري ضغط زر «التقدم السهل»...' });
        await humanPause(650, 1250);
        await humanTap(easyApplyBtn);
        await sleep(800 + Math.random() * 400);
        if (detectCaptcha()) {
          window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'CAPTCHA_DETECTED',
            url: location.href,
            timestamp: Date.now()
          }));
          return;
        }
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
      }
    }

    dbg('modal.wait', {
      found: !!container, path: location.pathname, manualTap: MANUAL_TAP,
      dialogs: deepAll('dialog, [role="dialog"]').length,
      interop: !!document.querySelector('#interop-outlet')
    });

    if (!container) {
      post({
        type: 'JOB_FAILED',
        reason: MANUAL_TAP
          ? 'انتهى وقت انتظار ضغطتك على زر «التقدم السهل»'
          : 'تم ضغط «التقدم السهل» ولم تُفتح نافذة النموذج',
        resolvedJobId: resolvedJobId
      });
      return;
    }

    var aiAnswersUsedCount = 0;
    var easySubmitPattern = /submit application|submit for apply|submit my application|submit & apply|submit and apply|submit form|send application|إرسال الطلب|إرسال طلب التوظيف|إرسال طلب|تقديم الطلب|تقديم طلب|إرسال التقديم|تأكيد وإرسال|تأكيد الطلب|إنهاء التقديم|^إرسال$|^تقديم$|^submit$/i;
    var easyNextPattern = /review your application|review|مراجعة الطلب|مراجعة|continue to next step|continue|next|التالي|متابعة/i;
    var easyConfirmPattern = /تم إرسال طلبك|تم إرسال الطلب|تم إرسال|تم التقدم|تم التقديم|application (was )?sent|application submitted|your application was sent|thanks for applying/i;

    for (var step = 1; step <= 12; step++) {
      var stepSec = detectSecurityIssue();
      if (stepSec) {
        await dismissModalSafely();
        post({ type: 'SECURITY_STOP', reason: stepSec });
        return;
      }

      container = getActiveApplyContainer();
      if (!container) {
        var afterCloseText = cleanLabel(deepText(document.body));
        if (easyConfirmPattern.test(afterCloseText) || findAppliedMarker()) {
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

      // 0. If an OTP / Verification Code box appeared, focus it & wait for user's iOS keyboard AutoFill tap
      if (findEmptyOtpInputs(container).length > 0) {
        await waitForOtpEntry(container);
      }

      // 1. Scan unanswered questions in this step (including standalone Yes/No radios & toggles)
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

      // 2. Check for Submit button (Arabic + English) inside modal or document footer — scroll bottom if needed
      var submitBtn = findActionElement(container, easySubmitPattern, false) ||
        findActionElement(document, /submit application|submit for apply|إرسال الطلب|تقديم الطلب/i, false);
      if (!submitBtn && container.scrollHeight > container.clientHeight + 40) {
        try { container.scrollTop = container.scrollHeight; } catch (e) {}
        await sleep(350);
        submitBtn = findActionElement(container, easySubmitPattern, false) ||
          findActionElement(document, /submit application|submit for apply|إرسال الطلب|تقديم الطلب/i, false);
      }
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

        var confirmed = false;
        if (MANUAL_TAP) {
          post({ type: 'SCRIPT_PROGRESS', message: 'راجع الإجابات ثم اضغط «إرسال الطلب» المحدد بالأخضر بإصبعك...' });
          showTapPrompt(submitBtn, 'الوكيل أنهى التعبئة — اضغط «إرسال الطلب» بإصبعك الآن');
          dbg('submit.wait_user_tap');
          for (var subTapWait = 0; subTapWait < 150; subTapWait++) {
            await sleep(400);
            var afterTapSec = detectSecurityIssue();
            if (afterTapSec) {
              clearTapPrompt();
              post({ type: 'SECURITY_STOP', reason: afterTapSec });
              return;
            }
            var bodyAfterTap = cleanLabel(deepText(document.body));
            if (easyConfirmPattern.test(bodyAfterTap) || findAppliedMarker()) {
              confirmed = true;
              break;
            }
          }
          clearTapPrompt();
        } else {
          // Try clicking Submit up to 2 times — if first click reveals a missed radio/field or OTP, solve it and re-click Submit!
          for (var submitTry = 1; submitTry <= 2; submitTry++) {
            var activeSubmit = findActionElement(getActiveApplyContainer() || document, easySubmitPattern, false) || submitBtn;
            if (!activeSubmit) break;
            post({ type: 'SCRIPT_PROGRESS', message: 'جاري الضغط على زر إرسال الطلب (Submit)...' });
            await humanPause(550, 1050);
            dbg('submit.click', { attempt: submitTry });
            await humanTap(activeSubmit);
            await sleep(800 + Math.random() * 400);
            if (detectCaptcha()) {
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'CAPTCHA_DETECTED',
                url: location.href,
                timestamp: Date.now()
              }));
              return;
            }

            for (var confirmWait = 0; confirmWait < 18; confirmWait++) {
              await sleep(500);
              var afterSec = detectSecurityIssue();
              if (afterSec) {
                post({ type: 'SECURITY_STOP', reason: afterSec });
                return;
              }
              var bodyNow = cleanLabel(deepText(document.body));
              if (easyConfirmPattern.test(bodyNow) || findAppliedMarker() || !getActiveApplyContainer()) {
                confirmed = true;
                break;
              }
              // Early exit from wait loop if Submit is still on screen with an alert or OTP on attempt 1
              if (submitTry === 1 && confirmWait >= 5) {
                var curModal = getActiveApplyContainer();
                if (curModal && (findEmptyOtpInputs(curModal).length > 0 || findVisibleValidationAlert(curModal))) {
                  break;
                }
              }
            }
            if (confirmed) break;

            // Before giving up on Submit, check if OTP or missed required fields blocked submission!
            var retryModal = getActiveApplyContainer();
            if (retryModal && submitTry === 1) {
              if (findEmptyOtpInputs(retryModal).length > 0) {
                await waitForOtpEntry(retryModal);
                continue;
              }
              var missedAfterSubmit = scanUnansweredFields(retryModal, false);
              if (missedAfterSubmit.length > 0 && AI_ENABLED) {
                post({ type: 'SCRIPT_PROGRESS', message: 'الوكيل الذكي يكمّل حقلاً ناقصاً ثم يضغط إرسال مرة أخرى...' });
                var missedResp = await requestAnswersFromNativeAgent(
                  headingTitle || KNOWN_TITLE,
                  KNOWN_COMPANY,
                  missedAfterSubmit,
                  pageContextSnapshot
                );
                var missedApplied = await applyAnswersToContainer(retryModal, missedAfterSubmit, missedResp.answers);
                aiAnswersUsedCount += missedApplied.filledCount;
                if (missedApplied.filledCount > 0) continue;
              }
            }
            break;
          }
        }

        dbg('submit.confirm', { confirmed: confirmed });
        await dismissModalSafely();
        if (!confirmed) {
          post({ type: 'JOB_MANUAL_REQUIRED', reason: 'لم يظهر تأكيد الإرسال — تحقق من الوظيفة يدوياً', resolvedJobId: resolvedJobId });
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
      var nextBtn = findActionElement(container, easyNextPattern, false);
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
      // Compare FULL normalized modal text (not just first 300 chars, which is static header on Review step!)
      var beforeFingerprint = normalize(container.innerText || '');
      await humanPause(450, 900);
      await humanTap(nextBtn);
      await sleep(900 + Math.random() * 450);
      if (detectCaptcha()) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'CAPTCHA_DETECTED',
          url: location.href,
          timestamp: Date.now()
        }));
        return;
      }
      await humanPause(600, 1100);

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
              var retryNext = findActionElement(updatedContainer, easyNextPattern, false);
              if (retryNext) {
                await humanTap(retryNext);
                await sleep(900 + Math.random() * 450);
                if (detectCaptcha()) {
                  window.ReactNativeWebView.postMessage(JSON.stringify({
                    type: 'CAPTCHA_DETECTED',
                    url: location.href,
                    timestamp: Date.now()
                  }));
                  return;
                }
                await humanPause(600, 1100);
              }
            }
          }
        }

        var finalContainer = getActiveApplyContainer();
        if (finalContainer) {
          // If Submit button is now visible on this step (e.g. Review step), proceed immediately to next iteration!
          if (findActionElement(finalContainer, easySubmitPattern, false)) {
            continue;
          }
          var stillAlert = findVisibleValidationAlert(finalContainer);
          var afterFingerprint = normalize(finalContainer.innerText || '');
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
    try { clearTapPrompt(); } catch (e) {}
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

/**
 * Automated AI Form Agent script for EXTERNAL (non-Easy-Apply) company career portals
 * (Greenhouse, Lever, Personio, Workday, SmartRecruiters, BambooHR, Taleo, custom ATS).
 * - Dismisses cookie banners if blocking
 * - Clicks initial "Apply / Apply Now / التقدم للوظيفة" CTA on external job landing pages via native TouchSynth
 * - Detects login/account walls or mandatory file-upload resume fields cleanly
 * - Walks multi-step forms with AI Form Agent + native TouchSynth taps and submits (unless dryRun)
 */
export function buildAutoFillExternalCareerScript(options: {
  runId: string;
  dryRun: boolean;
  aiFormAgentEnabled: boolean;
  knownTitle?: string;
  knownCompany?: string;
  resolvedJobId?: string;
}): string {
  const dryRunLiteral = JSON.stringify(Boolean(options.dryRun));
  const aiEnabledLiteral = JSON.stringify(Boolean(options.aiFormAgentEnabled));
  const knownTitleLiteral = JSON.stringify(options.knownTitle || '');
  const knownCompanyLiteral = JSON.stringify(options.knownCompany || '');
  const resolvedJobIdLiteral = JSON.stringify(options.resolvedJobId || '');
  const runIdLiteral = JSON.stringify(options.runId);

  return `(async function() {
  var DRY_RUN = ${dryRunLiteral};
  var AI_ENABLED = ${aiEnabledLiteral};
  var KNOWN_TITLE = ${knownTitleLiteral};
  var KNOWN_COMPANY = ${knownCompanyLiteral};
  var RESOLVED_JOB_ID = ${resolvedJobIdLiteral} || undefined;
  var RUN_ID = ${runIdLiteral};

  if (window.__SAI_RUN__ === RUN_ID) return;
  window.__SAI_RUN__ = RUN_ID;
  window.__SAI_ABORT__ = false;

  ${SHARED_FORM_DOM_HELPERS}

  var rawPost = post;
  post = function(payload) { payload.runId = RUN_ID; rawPost(payload); };
  var heartbeat = setInterval(function() { post({ type: 'SCRIPT_HEARTBEAT' }); }, 3000);
  dbg('external.start', { host: location.hostname, path: location.pathname.slice(0, 80) });

  function findExtButton(root, pattern, includeLinks) {
    var scope = root || document;
    var selector = includeLinks
      ? 'button, a, [role="button"], input[type="submit"], input[type="button"]'
      : 'button, [role="button"], input[type="submit"], input[type="button"]';
    var items = deepAll(selector, scope);
    for (var i = 0; i < items.length; i++) {
      var el = items[i];
      if (!isVisible(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
      // Only skip nav and footer (keep <header> because ATS job hero sections put the Apply button inside <header>!)
      if (el.closest('nav, footer') && scope === document) continue;
      var label = cleanLabel(el.getAttribute('aria-label') || '').replace(/[\\u2190-\\u21FF\\u2B00-\\u2BFF↗↘→←]/g, '').trim();
      var text = cleanLabel(el.innerText || el.textContent || el.value || '').replace(/[\\u2190-\\u21FF\\u2B00-\\u2BFF↗↘→←]/g, '').trim();
      var combinedBtn = (label + ' ' + text).trim();
      // Never click "Apply with LinkedIn" / "Autofill with LinkedIn" / OAuth / Dropbox / Google Drive / Locate me buttons!
      if (/with linkedin|using linkedin|from linkedin|autofill with|import.*profile|with indeed|with google|with apple|dropbox|google drive|locate me/i.test(combinedBtn)) continue;
      if (/^(sign in|log in|login|register|create account|تسجيل الدخول|إنشاء حساب|بحث|search|back|cancel|رجوع|إلغاء)$/i.test(text)) continue;
      if ((label.length <= 120 && pattern.test(label)) || (text.length <= 65 && pattern.test(text))) {
        return el;
      }
    }
    return null;
  }

  function pickBestFormContainer() {
    var dialogs = deepAll('dialog[open], [role="dialog"], [aria-modal="true"]').filter(isVisible);
    for (var d = 0; d < dialogs.length; d++) {
      if (scanUnansweredFields(dialogs[d], true).length > 0 || dialogs[d].querySelector('input, select, textarea')) {
        return dialogs[d];
      }
    }
    var forms = deepAll('form').filter(isVisible);
    var bestForm = null;
    var bestScore = 0;
    for (var f = 0; f < forms.length; f++) {
      var role = (forms[f].getAttribute('role') || '').toLowerCase();
      if (role === 'search') continue;
      var score = forms[f].querySelectorAll('input:not([type="hidden"]):not([type="search"]):not([type="submit"]):not([type="button"]), textarea, select, [role="combobox"]').length;
      if (score > bestScore) {
        bestScore = score;
        bestForm = forms[f];
      }
    }
    if (bestForm && bestScore >= 2) return bestForm;
    return document.querySelector('main') || document.body;
  }

  function hasLoginWall() {
    var pwInputs = deepAll('input[type="password"]', document).filter(isVisible);
    if (pwInputs.length === 0) return false;
    var allInputs = deepAll('input:not([type="hidden"]):not([type="password"]):not([type="checkbox"]):not([type="submit"]):not([type="button"]), textarea, select', document).filter(isVisible);
    return allInputs.length <= 4;
  }

  function hasRequiredEmptyFileUpload(scope) {
    var files = deepAll('input[type="file"]', scope || document);
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      if (f.files && f.files.length > 0) continue;
      var wrap = f.closest('label, .field, .form-group, [class*="upload" i], [class*="resume" i], fieldset') || f.parentElement;
      var wrapTxt = wrap ? normalize(wrap.innerText || wrap.textContent || '') : '';
      // If a resume filename is already attached/imported inside this upload box, do not block Submit!
      if (/\\.(pdf|docx?|rtf)\\b|remove file|delete file|حذف الملف/i.test(wrapTxt)) continue;
      var lbl = labelForControl(scope || document, f);
      var req = isControlRequired(f, lbl) || (/resume|cv|سيرة ذاتية/i.test(wrapTxt) && /\\*|required|مطلوب/i.test(wrapTxt));
      var visibleContainer = isVisible(f) || isVisible(wrap);
      if (req && visibleContainer) return true;
    }
    return false;
  }

  function hasSuccessConfirmation() {
    var txt = cleanLabel(deepText(document.body)).slice(0, 4000);
    if (/thank you for applying|thanks for applying|application (has been )?(received|submitted|sent)|we have received your application|we('ve| have) received your|successfully submitted|your application is complete|you have applied|تم استلام طلبك|تم إرسال طلبك|شكراً لتقديمك|تم التقديم بنجاح/i.test(txt)) {
      return true;
    }
    return false;
  }

  function dismissCookieBanner() {
    var cookieBtn = findExtButton(
      document,
      /^(accept all|accept cookies|accept|agree|i accept|allow all|got it|قبول الكل|موافق|أوافق)$/i,
      false
    );
    if (cookieBtn) {
      try { cookieBtn.click(); } catch (e) {}
    }
  }

  var extCtaExactRe = /^(apply|apply now|apply for this job|apply for job|apply for position|apply for this position|apply to job|apply to this job|apply manually|start application|apply online|quick apply|easy apply|submit for apply|تقدم|تقدم الآن|التقدم للوظيفة|التقدم|التقديم|التقديم السريع|التقدم السريع|قدّم الآن|تقديم الآن|ابدأ التقديم)$/i;
  var extCtaLooseRe = /apply for this|apply for job|apply for position|apply to this|apply now|apply manually|start application|submit for apply|التقدم للوظيفة|تقدم لهذه الوظيفة|ابدأ التقديم|التقديم السريع/i;

  var extSubmitExactRe = /^(submit|submit application|submit for apply|submit & apply|submit and apply|submit my application|submit form|submit resume|submit cv|confirm & submit|confirm and submit|apply|apply now|apply for this job|send application|send my application|complete application|finish|finish application|إرسال الطلب|إرسال طلب|إرسال|تقديم الطلب|تقديم طلب|تقديم|تأكيد وإرسال|إتمام الطلب)$/i;
  var extSubmitLooseRe = /submit application|submit for apply|submit & apply|submit and apply|submit my application|send application|send my application|confirm & submit|confirm and submit|complete application|إرسال الطلب|تقديم الطلب|تأكيد وإرسال/i;

  var extNextExactRe = /^(next|next step|continue|save and continue|save & continue|proceed|review|review application|التالي|الخطوة التالية|متابعة|حفظ ومتابعة|مراجعة|مراجعة الطلب)$/i;

  try {
    post({ type: 'SCRIPT_PROGRESS', message: 'جاري فحص صفحة التقديم على موقع الشركة...' });
    await sleep(1400);

    if (detectCaptcha()) {
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'CAPTCHA_DETECTED',
        url: location.href,
        timestamp: Date.now()
      }));
      return;
    }

    dismissCookieBanner();
    await sleep(400);

    if (hasSuccessConfirmation()) {
      post({
        type: 'JOB_APPLIED',
        reason: 'تم تأكيد إرسال الطلب على موقع الشركة',
        externalUrl: location.href,
        resolvedJobId: RESOLVED_JOB_ID
      });
      return;
    }

    // If this is a job description landing page (0–2 stray fields like search/newsletter and no Submit button), click Apply CTA!
    var initialFields = scanUnansweredFields(pickBestFormContainer(), true);
    var alreadyHasSubmit = Boolean(findExtButton(document, extSubmitLooseRe, false));
    if (initialFields.length <= 2 && !alreadyHasSubmit && !hasLoginWall()) {
      var ctaBtn = findExtButton(document, extCtaExactRe, true) ||
        findExtButton(document, extCtaLooseRe, true);
      if (ctaBtn) {
        post({ type: 'SCRIPT_PROGRESS', message: 'جاري ضغط زر «التقديم» داخل موقع الشركة لفتح النموذج...' });
        try {
          ctaBtn.removeAttribute('target');
          window.open = function(url) {
            if (url && /^https?:\\/\\//i.test(String(url))) window.location.assign(String(url));
            return window;
          };
        } catch (e) {}
        dbg('external.cta_click', { text: cleanLabel(ctaBtn.innerText || ctaBtn.getAttribute('aria-label') || '').slice(0, 50) });
        await humanTap(ctaBtn);
        await sleep(2400);

        // Handle secondary Workday/ATS modal asking "Apply Manually" vs "Autofill with Resume"
        var manualChoice = findExtButton(
          document,
          /apply manually|continue without|apply without|التقديم يدوياً|متابعة بدون/i,
          true
        );
        if (manualChoice) {
          dbg('external.manual_choice_click');
          await humanTap(manualChoice);
          await sleep(2400);
        }
      }
    }

    if (detectCaptcha()) {
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'CAPTCHA_DETECTED',
        url: location.href,
        timestamp: Date.now()
      }));
      return;
    }

    if (hasLoginWall()) {
      post({
        type: 'JOB_MANUAL_REQUIRED',
        reason: 'موقع الشركة يطلب تسجيل دخول أو إنشاء حساب — افتح الرابط من السجل لإكماله',
        externalUrl: location.href,
        resolvedJobId: RESOLVED_JOB_ID
      });
      return;
    }

    var totalFilled = 0;
    var lastUnanswerable = null;
    var pageTitle = normalize(
      (document.querySelector('h1') && document.querySelector('h1').innerText) ||
      document.title ||
      KNOWN_TITLE ||
      'طلب توظيف خارجي'
    ).slice(0, 120);

    for (var step = 1; step <= 10; step++) {
      if (detectCaptcha()) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'CAPTCHA_DETECTED',
          url: location.href,
          timestamp: Date.now()
        }));
        return;
      }

      if (hasSuccessConfirmation()) {
        post({
          type: 'JOB_APPLIED',
          reason: totalFilled > 0
            ? ('تم التقديم بنجاح على موقع الشركة (عبّأ الوكيل ' + totalFilled + ' حقول)')
            : 'تم التقديم بنجاح على موقع الشركة',
          externalUrl: location.href,
          resolvedJobId: RESOLVED_JOB_ID
        });
        return;
      }

      if (hasLoginWall()) {
        post({
          type: 'JOB_MANUAL_REQUIRED',
          reason: 'موقع الشركة يطلب تسجيل دخول أو إنشاء حساب — افتح الرابط من السجل لإكماله',
          externalUrl: location.href,
          resolvedJobId: RESOLVED_JOB_ID
        });
        return;
      }

      var container = pickBestFormContainer();

      // If an OTP / Security Code box is already visible (e.g. Greenhouse email verification code), wait for user tap!
      if (findEmptyOtpInputs(container).length > 0 || findEmptyOtpInputs(document).length > 0) {
        await waitForOtpEntry(container);
      }

      var fields = scanUnansweredFields(container, true);
      dbg('external.step', { step: step, fields: fields.length, host: location.hostname });

      if (fields.length > 0 && AI_ENABLED) {
        post({
          type: 'SCRIPT_PROGRESS',
          message: 'الوكيل الذكي يعبّئ ' + fields.length + ' حقول في موقع الشركة (الخطوة ' + step + ')...'
        });
        var pageContext = extractPageContext(document.body);
        var agentResp = await requestAnswersFromNativeAgent(
          KNOWN_TITLE || pageTitle,
          KNOWN_COMPANY || location.hostname || '',
          fields,
          pageContext
        );
        var appliedRes = await applyAnswersToContainer(container, fields, agentResp.answers);
        totalFilled += appliedRes.filledCount;
        lastUnanswerable = appliedRes.unanswerableReason || null;
        await humanPause(450, 850);
      }

      var needsResumeFile = hasRequiredEmptyFileUpload(container);

      var submitBtn = findExtButton(container, extSubmitExactRe, true) ||
        findExtButton(container, extSubmitLooseRe, true) ||
        findExtButton(document, extSubmitLooseRe, true) ||
        findExtButton(document, extSubmitExactRe, true);
      var nextBtn = findExtButton(container, extNextExactRe, false) ||
        findExtButton(document, extNextExactRe, false);

      // Prioritize final Submit whenever Submit is present (never let a stray Next/Review button skip Submit!)
      if (submitBtn) {
        if (DRY_RUN) {
          post({
            type: 'JOB_DRY_RUN_OK',
            reason: totalFilled > 0
              ? ('نجحت التجربة (موقع خارجي) — عبّأ الوكيل ' + totalFilled + ' حقول ووصل لزر الإرسال')
              : 'نجحت التجربة (موقع خارجي) — تم فتح نموذج الشركة والوصول لزر الإرسال',
            externalUrl: location.href,
            resolvedJobId: RESOLVED_JOB_ID
          });
          return;
        }

        if (needsResumeFile) {
          post({
            type: 'JOB_MANUAL_REQUIRED',
            reason: totalFilled > 0
              ? ('عبّأ الوكيل ' + totalFilled + ' حقول في موقع الشركة — بقي رفع ملف السيرة الذاتية (CV) والضغط على إرسال')
              : 'موقع الشركة يطلب رفع ملف السيرة الذاتية (CV) يدوياً ثم الضغط على إرسال',
            externalUrl: location.href,
            resolvedJobId: RESOLVED_JOB_ID
          });
          return;
        }

        // Only block Submit if genuinely REQUIRED fields are still unanswered right now
        var remainingRequired = scanUnansweredFields(container, false);
        if (remainingRequired.length > 0 && lastUnanswerable) {
          post({
            type: 'JOB_MANUAL_REQUIRED',
            reason: 'تقديم خارجي يحتاج مراجعتك: ' + lastUnanswerable,
            externalUrl: location.href,
            resolvedJobId: RESOLVED_JOB_ID
          });
          return;
        }

        // Click Submit (and if Greenhouse/ATS reveals an OTP security code or missed required field, handle it and click Submit again!)
        var confirmed = false;
        for (var extSubTry = 1; extSubTry <= 2; extSubTry++) {
          var liveSubmit = findExtButton(container, extSubmitExactRe, true) ||
            findExtButton(container, extSubmitLooseRe, true) ||
            findExtButton(document, extSubmitLooseRe, true) ||
            submitBtn;
          if (!liveSubmit) break;
          post({ type: 'SCRIPT_PROGRESS', message: 'جاري الضغط على زر إرسال الطلب (Submit) في موقع الشركة...' });
          dbg('submit.click', { external: true, attempt: extSubTry, btnText: cleanLabel(liveSubmit.innerText || liveSubmit.value || '').slice(0, 40) });
          await humanPause(550, 1000);
          await humanTap(liveSubmit);

          for (var cw = 0; cw < 16; cw++) {
            await sleep(550);
            if (detectCaptcha()) {
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'CAPTCHA_DETECTED',
                url: location.href,
                timestamp: Date.now()
              }));
              return;
            }
            if (hasSuccessConfirmation() || /thank|confirm|success|submitted|complete|applied/i.test(location.pathname || '')) {
              confirmed = true;
              break;
            }
            if (extSubTry === 1 && cw >= 4 && (findEmptyOtpInputs(document).length > 0)) {
              break;
            }
          }
          if (confirmed) break;

          // If an OTP / Security Code box appeared after clicking Submit, wait for the user's iOS keyboard code and re-click Submit!
          if (extSubTry === 1 && findEmptyOtpInputs(document).length > 0) {
            var otpEntered = await waitForOtpEntry(document);
            if (otpEntered) continue;
          }

          // If a missed required field (e.g. radio/combobox) surfaced after clicking Submit, fill it and retry Submit once!
          if (extSubTry === 1 && AI_ENABLED) {
            var retryReq = scanUnansweredFields(pickBestFormContainer(), false);
            if (retryReq.length > 0) {
              post({ type: 'SCRIPT_PROGRESS', message: 'الوكيل الذكي يكمّل الحقول المتبقية ثم يضغط Submit مرة أخرى...' });
              var retryAgent = await requestAnswersFromNativeAgent(
                KNOWN_TITLE || pageTitle,
                KNOWN_COMPANY || location.hostname || '',
                retryReq,
                extractPageContext(document.body)
              );
              var retryRes = await applyAnswersToContainer(pickBestFormContainer(), retryReq, retryAgent.answers);
              totalFilled += retryRes.filledCount;
              if (retryRes.filledCount > 0) continue;
            }
          }
          break;
        }

        if (confirmed) {
          post({
            type: 'JOB_APPLIED',
            reason: totalFilled > 0
              ? ('تم التقديم بنجاح على موقع الشركة (عبّأ الوكيل ' + totalFilled + ' حقول)')
              : 'تم التقديم بنجاح على موقع الشركة الخارجي',
            externalUrl: location.href,
            resolvedJobId: RESOLVED_JOB_ID
          });
          return;
        }

        post({
          type: 'JOB_MANUAL_REQUIRED',
          reason: totalFilled > 0
            ? ('عبّأ الوكيل ' + totalFilled + ' حقول وضغط إرسال في موقع الشركة — تحقق من اكتمال الطلب يدوياً')
            : 'لم يظهر تأكيد الإرسال في موقع الشركة — تحقق من الرابط يدوياً',
          externalUrl: location.href,
          resolvedJobId: RESOLVED_JOB_ID
        });
        return;
      }

      if (nextBtn) {
        if (needsResumeFile && step === 1 && totalFilled === 0) {
          post({
            type: 'JOB_MANUAL_REQUIRED',
            reason: 'موقع الشركة يطلب رفع ملف السيرة الذاتية (CV) قبل المتابعة — افتح الرابط من السجل',
            externalUrl: location.href,
            resolvedJobId: RESOLVED_JOB_ID
          });
          return;
        }
        post({ type: 'SCRIPT_PROGRESS', message: 'الانتقال للخطوة التالية في موقع الشركة...' });
        var beforeFp = normalize((container && container.innerText) || '');
        await humanPause(450, 850);
        await humanTap(nextBtn);
        await sleep(1600);
        var afterFp = normalize((document.body && document.body.innerText) || '');
        if (afterFp === beforeFp && needsResumeFile) {
          post({
            type: 'JOB_MANUAL_REQUIRED',
            reason: 'عبّأ الوكيل ' + totalFilled + ' حقول — بقي رفع السيرة الذاتية (CV) للمتابعة',
            externalUrl: location.href,
            resolvedJobId: RESOLVED_JOB_ID
          });
          return;
        }
        continue;
      }

      break;
    }

    post({
      type: 'JOB_MANUAL_REQUIRED',
      reason: totalFilled > 0
        ? ('عبّأ الوكيل ' + totalFilled + ' حقول في موقع الشركة — افتح الرابط لإكمال الخطوة الأخيرة')
        : 'تم فتح موقع الشركة الخارجي ولم يُرصد نموذج قياسي — افتح الرابط من السجل ثم اضغط «عبّئ النموذج (AI)»',
      externalUrl: location.href,
      resolvedJobId: RESOLVED_JOB_ID
    });
  } catch (err) {
    if (err && err.message === 'SAI_ABORTED') return;
    dbg('external.error', { message: String((err && err.message) || err) });
    post({
      type: 'JOB_MANUAL_REQUIRED',
      reason: 'تقديم خارجي يحتاج إكمال يدوي: ' + (err && err.message ? err.message : 'تغيرت الصفحة'),
      externalUrl: location.href,
      resolvedJobId: RESOLVED_JOB_ID
    });
  } finally {
    clearInterval(heartbeat);
  }
})();
true;`;
}

/**
 * Lightweight post-submit confirmation check injected if clicking Submit caused a full-page
 * navigation (e.g. redirecting to /thanks "Thanks for applying") that tore down the prior script.
 */
export function buildConfirmSubmittedScript(): string {
  return `(function() {
  var txt = String((document.body && (document.body.innerText || document.body.textContent)) || '').replace(/\\s+/g, ' ').trim().slice(0, 4000);
  var path = String(location.pathname || '');
  var confirmed = /thank you for applying|thanks for applying|application (has been )?(received|submitted|sent)|we have received your application|we('ve| have) received your|successfully submitted|your application is complete|you have applied|تم استلام طلبك|تم إرسال طلبك|تم إرسال الطلب|شكراً لتقديمك|تم التقديم بنجاح/i.test(txt)
    || /thank|confirm|success|submitted|complete|applied/i.test(path);
  window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({
    type: confirmed ? 'JOB_APPLIED' : 'JOB_MANUAL_REQUIRED',
    reason: confirmed
      ? 'تم تأكيد إرسال الطلب بنجاح بعد انتقال الصفحة'
      : 'انتقلت الصفحة بعد الإرسال — تحقق من اكتمال الطلب يدوياً',
    externalUrl: location.href
  }));
})();
true;`;
}

/** Polled after navigation. Works for both full page loads and SPA pushState route changes. */
export function buildPageProbeScript(token: string, expect: string): string {
  return `(function() {
  var href = location.href;
  var expect = ${JSON.stringify(expect)};
  var stale = window.__SAI_NAV__ === ${JSON.stringify(token)} && href === window.__SAI_NAV_FROM__;
  var hasContent = !!document.querySelector('[componentkey], [data-job-id], a[href*="/jobs/view/"], h1, main, form, input');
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
