import {ENGINE_RUNTIME} from './engines';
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
  published?: number;
  cardIndex?: number;
}

export type ScriptBridgeMessage =
  | {type:'EMAIL_GATE';runId:string;href:string;token:string}
  | {type:'RESUME_REQUEST';runId:string;href:string;token:string}
  | {type:'SCREEN_JOB';runId:string;href:string;token:string;title:string;description:string}
  | { type: 'SCRIPT_PROGRESS'; message: string; runId?: string }
  | { type: 'SCRIPT_DEBUG'; step: string; data?: unknown; runId?: string }
  | { type: 'SCRIPT_HEARTBEAT'; runId?: string }
  | { type: 'EXTERNAL_ROUTE'; runId: string; from: string; href: string }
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
      profileOnly?: boolean;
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
  | { type: 'JOBS_EXTRACTED'; jobs: DiscoveredJob[]; ownProfile?: string; debugNote?: string }
  | { type: 'JOB_APPLIED'; reason: string; resolvedJobId?: string; externalUrl?: string }
  | { type: 'JOB_DRY_RUN_OK'; reason: string; resolvedJobId?: string; externalUrl?: string }
  | {
      type: 'JOB_MANUAL_REQUIRED';
      reason: string;
      resolvedJobId?: string;
      externalUrl?: string;
      questionLabel?: string;
      errorCode?: string;
    }
  | {
      type: 'JOB_EXTERNAL_APPLY';
      reason: string;
      externalUrl?: string;
      autoExternal?: boolean;
      resolvedJobId?: string;
    }
  | { type: 'JOB_SKIPPED'; reason: string; resolvedJobId?: string }
  | {
      type: 'JOB_FAILED';
      reason: string;
      resolvedJobId?: string;
      externalUrl?: string;
      questionLabel?: string;
      errorCode?: string;
    }
  | { type: 'SECURITY_STOP'; reason: string }
  | { type: 'CAPTCHA_DETECTED'; url?: string; timestamp?: number }
  | { type: 'OTP_REQUIRED'; label?: string; runId?: string }
  | { type: 'OTP_FILLED'; runId?: string }
  | {
      type: 'ACTIVE_FORM_PROBE';
      token: string;
      hasOpenModal: boolean;
      isExternalSite: boolean;
      hasActiveForm: boolean;
      href: string;
    };

/**
 * Builds LinkedIn Jobs search URL.
 * When easyApplyOnly is true (default), includes f_AL=true.
 */
export function buildLinkedInEasyApplySearchUrl(
  jobTitle: string,
  city: string,
  easyApplyOnly = true,
  offset = 0
): string {
  const params = new URLSearchParams({
    keywords: jobTitle.trim(),
    location: city.trim(),
    sortBy: 'DD',
  });
  if (offset > 0) params.set('start', String(Math.floor(offset)));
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
const BLOCK_CHECK = String.raw`function applicationBlock(text) {
  const t = text.replace(/[٠-٩]/g, c => String(c.charCodeAt(0)-1632)).replace(/\s+/g,' ');
  if (/too many (?:verification |login |code |submission )?(?:attempts|requests)|maximum (?:number of )?(?:attempts|requests)|rate limit(?:ed| exceeded)|try again in \d+ (?:minute|second|hour)|محاولات كثيرة|تجاوزت (?:الحد|عدد المحاولات)|حاول مرة أخرى بعد/i.test(t)) {
    const delay=t.match(/(?:again in|after|بعد) *(\d+) *(second|minute|hour|day|ثاني|دقيق|ساع|يوم)/i);
    const seconds=delay ? Number(delay[1]) * (/day|يوم/i.test(delay[2]) ? 86400 : /hour|ساع/i.test(delay[2]) ? 3600 : /minute|دقيق/i.test(delay[2]) ? 60 : 1) : 1800;
    const minutes=Math.max(1,Math.ceil(seconds/60));
    return {errorCode:'RATE_LIMIT',minutes,reason:'بلغ الموقع حد المحاولات. أوقفت المحاولة لمدة '+minutes+' دقيقة'};
  }
  if (/(?:failed|unable|could not|cannot|couldn't|error) (?:to )?send(?:ing)? (?:you |a |the |your )*(?:verification |security |one.time )?(?:code|otp)|(?:code|otp) (?:was not sent|could not be sent|expired)|(?:تعذر|فشل|لم يتم) [إا]رسال (?:رمز|كود)|انتهت صلاحية الرمز/i.test(t))
    return {errorCode:'OTP_NOT_SENT',minutes:30,reason:'تعذر إرسال رمز التحقق أو انتهت صلاحيته. لم يُطلب رمز آخر'};
  if (/service (?:temporarily )?unavailable|server (?:is )?busy|experiencing (?:unusually )?high (?:traffic|demand)|please try again later|ضغط كبير على|الخدمة غير متاحة مؤقت/i.test(t))
    return {errorCode:'SITE_BUSY',minutes:15,reason:'الموقع مشغول أو غير متاح مؤقتاً'};
  return null;
}`;

const SHARED_FORM_DOM_HELPERS = `
  var applicationBlock = (${BLOCK_CHECK});
  function post(payload) {
    try {
      window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    } catch (e) {}
  }


  function askApp(payload) {
    return new Promise(function(resolve){
      var token='sai_'+Date.now()+'_'+Math.random().toString(36).slice(2);
      function reply(id,data) {
        if(id!==token) return;
        clearTimeout(timer);
        if(window.__saiReply===reply) delete window.__saiReply;
        resolve(scriptExpired() ? '' : data);
      }
      var timer=setTimeout(function(){reply(token,'');},8000);
      window.__saiReply=reply;
      post(Object.assign(payload,{token:token,href:location.href}));
    });
  }
  function ignoreControl(el) {
    if (!el || el.closest('[inert],[hidden]') || (el.tabIndex===-1 && el.closest('[aria-hidden="true"]'))) return true;
    var labels=Array.from(el.labels||[]).map(function(l){return l.textContent;});
    return /honeypot|hp_field|bot[-_]?trap|do[-_ ]?not[-_ ]?fill/i.test(
      [el.name,el.id,el.getAttribute('aria-label'),el.placeholder].concat(labels).join(' '));
  }
  var externalPage;
  function scriptExpired() {
    return window.__SAI_ABORT__ || (typeof RUN_ID !== 'undefined' && window.__SAI_RUN__ !== RUN_ID) ||
      (typeof externalPage !== 'undefined' && (externalPage !== window.__SAI_PAGE__ || externalPage.url !== location.href));
  }

  function sleep(ms) {
    return new Promise(function(resolve, reject) {
      setTimeout(function() {
        if (scriptExpired()) reject(new Error('SAI_ABORTED')); else resolve();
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

  function getOpenEasyApplyModal() {
    var modals = deepAll('.jobs-easy-apply-modal, [role="dialog"], dialog[open], [aria-modal="true"]', document);
    for (var i = 0; i < modals.length; i++) {
      var m = modals[i];
      if (!isVisible(m)) continue;
      if (
        (m.classList && m.classList.contains('jobs-easy-apply-modal')) ||
        m.querySelector('input, select, textarea, [role="radio"], [role="combobox"]') ||
        /apply|submit|review|next|تقديم|تقدم|إرسال|التالي|مراجعة/i.test(cleanLabel(m.innerText || m.textContent || ''))
      ) {
        return m;
      }
    }
    return null;
  }

  function findScrollableModalContainer(el, modal) {
    if (!modal) return null;
    try {
      var explicit = modal.querySelector('.jobs-easy-apply-modal__content, .artdeco-modal__content');
      if (explicit && explicit.scrollHeight > explicit.clientHeight + 4) {
        return explicit;
      }
    } catch (e) {}

    var cur = el;
    while (cur && cur !== modal && cur !== document.body && cur !== document.documentElement) {
      try {
        var st = getComputedStyle(cur);
        var ovY = st && st.overflowY;
        if ((ovY === 'auto' || ovY === 'scroll' || ovY === 'overlay') && cur.scrollHeight > cur.clientHeight + 4) {
          return cur;
        }
      } catch (e) {}
      cur = cur.parentElement;
    }

    try {
      var modalSt = getComputedStyle(modal);
      if (
        modalSt &&
        (modalSt.overflowY === 'auto' || modalSt.overflowY === 'scroll' || modalSt.overflowY === 'overlay') &&
        modal.scrollHeight > modal.clientHeight + 4
      ) {
        return modal;
      }
      var allDesc = modal.querySelectorAll('div, section, form');
      for (var d = 0; d < allDesc.length; d++) {
        var node = allDesc[d];
        var dSt = getComputedStyle(node);
        if (
          dSt &&
          (dSt.overflowY === 'auto' || dSt.overflowY === 'scroll' || dSt.overflowY === 'overlay') &&
          node.scrollHeight > node.clientHeight + 10
        ) {
          return node;
        }
      }
    } catch (e) {}

    return modal;
  }

  /**
   * WKWebView-safe scrolling helper:
   * - When an Easy Apply modal is open: NEVER calls window.scrollTo/scrollBy or animated smooth scrolling.
   *   Adjusts ONLY the modal's internal scrollable container.scrollTop instantaneously, and ONLY if el is outside its visible frame.
   * - Outside an Easy Apply modal: scrolls instantaneously ONLY if el is outside the visible viewport, then waits 150ms.
   */
  async function scrollInsideModalSafely(el) {
    if (!el) return;
    var modal = getOpenEasyApplyModal();
    if (modal) {
      var scrollBox = findScrollableModalContainer(el, modal);
      if (!scrollBox) return;
      try {
        var elRect = el.getBoundingClientRect();
        var boxRect = scrollBox.getBoundingClientRect();
        var topMargin = 20;
        var bottomMargin = 24;
        var isOutsideBox =
          elRect.top < boxRect.top + topMargin ||
          elRect.bottom > boxRect.bottom - bottomMargin;
        if (isOutsideBox && scrollBox.scrollHeight > scrollBox.clientHeight + 4) {
          var delta = (elRect.top - boxRect.top) - Math.max(24, (boxRect.height - elRect.height) * 0.35);
          var nextTop = Math.max(0, Math.min(scrollBox.scrollHeight - scrollBox.clientHeight, Math.round(scrollBox.scrollTop + delta)));
          if (Math.abs(nextTop - scrollBox.scrollTop) > 4) {
            scrollBox.scrollTop = nextTop;
            await sleep(150);
          }
        }
      } catch (e) {}
      return;
    }

    // Outside Easy Apply modal (job page or external company portal): instant scroll only if offscreen
    try {
      var r = el.getBoundingClientRect();
      var vh = window.innerHeight || 852;
      if (r.top < 40 || r.bottom > vh - 60) {
        el.scrollIntoView({ behavior: 'auto', block: 'center' });
        await sleep(150);
      }
    } catch (e) {}
  }

  /**
   * Resets Easy Apply modal scroll to top on every new step, waits 300ms,
   * and verifies the modal did not turn visually blank on iOS WKWebView.
   */
  async function resetModalScrollAndCheckBlank(modal) {
    if (!modal) return { blank: false };
    var scrollBox = findScrollableModalContainer(modal, modal) || modal;
    try {
      scrollBox.scrollTop = 0;
    } catch (e) {}
    await sleep(300);

    function isModalVisuallyBlank() {
      try {
        var mRect = modal.getBoundingClientRect();
        var bRect = scrollBox.getBoundingClientRect();
        var txtLen = cleanLabel(deepText(modal)).length;
        var hasControls = modal.querySelectorAll('input, select, textarea, button, [role="button"], [role="radio"]').length > 0;
        if (mRect.height < 40 || bRect.height < 30 || scrollBox.scrollHeight < 30) return true;
        if (txtLen === 0 && !hasControls) return true;
        return false;
      } catch (e) {
        return false;
      }
    }

    if (isModalVisuallyBlank()) {
      dbg('modal.repaint_recover', { stepReset: true });
      try {
        var prevTransform = scrollBox.style.transform || '';
        scrollBox.style.transform = 'translateZ(0)';
        void scrollBox.offsetHeight;
        await sleep(220);
        scrollBox.style.transform = prevTransform;
      } catch (e) {}
      if (isModalVisuallyBlank()) {
        dbg('modal.blank_confirmed', { scrollHeight: scrollBox.scrollHeight });
        return { blank: true };
      }
    }
    return { blank: false };
  }

  async function warmupHumanBehavior() {
    if (window.__SAI_WARMED_UP__) return;
    if (getOpenEasyApplyModal()) return;
    window.__SAI_WARMED_UP__ = true;

    var scrolls = 2 + Math.floor(Math.random() * 2);
    for (var i = 0; i < scrolls; i++) {
      if (getOpenEasyApplyModal()) return;
      var dy = (Math.random() - 0.5) * 320;
      try { window.scrollBy(0, dy); } catch (e) {}
      await sleep(250 + Math.random() * 350);
    }

    var moves = 2 + Math.floor(Math.random() * 3);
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
      await sleep(120 + Math.random() * 180);
    }

    await sleep(300);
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
    if (scriptExpired()) throw new Error('SAI_ABORTED');
    if (!el) return false;

    var style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    var rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;

    await scrollInsideModalSafely(el);
    await sleep(160 + Math.random() * 140);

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


  function profileKind(label) {
    var name = normalize(label || '').replace(/[*:：]/g, '').replace(/[(](required|optional|مطلوب|اختياري)[)]/gi, '').trim();
    if (/^(?:(?:current|your|home) )?(?:location|city|city of residence|city of residency|المدينة|الموقع|مكان الإقامة|مدينة الإقامة)(?:$|[ (،,])/i.test(name) &&
        !/relocat|preferred|website|url|code|work location/i.test(name)) return 'location';
    if (/^(?:your |select |please select )?(?:(?:current |residence )?country(?: of (?:residence|residency)| you live in| of current residence)?|country [(]region[)]|بلد الاقامة|الدولة الحالية|دولة الاقامة|بلد السكن)$/i.test(name)) return 'country';
    if (/^(?:country(?: of residence|[ ]?[/][ ]?region)?|current country|الدولة|البلد|بلد الإقامة|دولة الإقامة|الدولة[/]المنطقة|البلد[/]المنطقة)$/i.test(name)) return 'country';
    if (!/company|employ|following|experience|years|worked/i.test(name) &&
        /linkedin|ل[ي]?نكد[ ]?[إأا]ن/i.test(name) &&
        (/^(?:your )?(?:linkedin|لينكد إن|لنكد إن)(?:$|[ (])/i.test(name) ||
          /\\blink\\b|url|profile|رابط|حساب|ملف شخصي/i.test(name))) return 'linkedin';
    return '';
  }

  function isProfileField(field) {
    var kind = profileKind(field.label);
    return kind === 'country' || kind === 'linkedin' || kind === 'location';
  }

  function saudiOption(value) {
    var text = normalize(value || '');
    return /^(sa|sau|ksa|682)$/i.test(text) ||
      /^(?:🇸🇦 *)?(?:kingdom of )?(?:saudi arabia|(?:المملكة العربية )?السعودي[ةه])(?: *[-(]? *(?:[+]966|sa|ksa)[)]?)?$|^[+]966$/i.test(text.replace(/[\\u200e\\u200f]/g, '').trim());
  }

  function countryForForm(el, field, fallback) {
    // A local form can use a different language from the surrounding careers site.
    var root = el && el.closest && el.closest('[lang], [dir]');
    var html = document.documentElement;
    var lang = (root && root.lang) || '';
    var dir = (root && root.dir) || '';
    if (/[ء-ي]/.test(field.label)) return 'السعودية';
    if (/country/i.test(field.label)) return 'Saudi Arabia';
    if (/^ar/i.test(lang) || dir === 'rtl') return 'السعودية';
    if (lang) return 'Saudi Arabia';
    if (/^ar/i.test(html.lang) || html.dir === 'rtl') return 'السعودية';
    if (html.lang || /country/i.test(field.label)) return 'Saudi Arabia';
    return fallback === 'السعودية' ? fallback : 'Saudi Arabia';
  }

  function locationShell(input) {
    return input.closest('.select__control, [class*="-control"], [role="combobox"]:not(input), .basic-typeahead, .form-group, .field, .jobs-easy-apply-form-element, [data-test-form-element]') || input.parentElement;
  }

  function locationError(input) {
    var root = input.getRootNode();
    var ids = [input.getAttribute('aria-errormessage'), input.getAttribute('aria-describedby')].filter(Boolean).join(' ').split(/\\s+/);
    var invalid = input.getAttribute('aria-invalid') === 'true';
    var rejected = /please enter a valid|invalid (?:answer|city|location)|select (?:a|an) (?:valid |suggested )?(?:location|city|option) from|not a valid|no matching (?:city|location)|أدخل إجابة صالحة|إجابة غير صالحة|اختر من القائمة|الرجاء اختيار المدينة/i;
    var check = function(node) {
      if (!node || !isVisible(node)) return '';
      var msg = cleanLabel(node.innerText || node.textContent || '');
      if (!msg) return '';
      var explicit = node.matches('[role="alert"], .field-error, .artdeco-inline-feedback--error, [class*="error-message"], [class*="invalid-feedback"]');
      return rejected.test(msg) || (explicit && /required|invalid|please select|error|مطلوب|غير صالح/i.test(msg)) ||
        (invalid && node.id && node.id === input.getAttribute('aria-errormessage')) ? msg.slice(0, 120) : '';
    };
    for (var i = 0; i < ids.length; i++) {
      if (!ids[i]) continue;
      var err = check((root.getElementById && root.getElementById(ids[i])) || document.getElementById(ids[i]));
      if (err) return err;
    }
    var shell = locationShell(input);
    if (shell && shell.querySelectorAll('input:not([type="hidden"]), select, textarea').length <= 1) {
      var notices = shell.querySelectorAll('[role="alert"], [class*="error" i], [class*="invalid" i], .artdeco-inline-feedback, small, span');
      for (var j = 0; j < notices.length; j++) {
        var message = check(notices[j]);
        if (message) return message;
      }
      if (rejected.test(shell.innerText || '')) return 'لم يقبل النموذج قيمة حقل المدينة';
    }
    if (input.validity && !input.validity.valid && (input.value || input.validity.customError)) {
      return input.validationMessage || 'صيغة المدينة غير مقبولة';
    }
    return invalid ? 'حقل المدينة مرفوض من الموقع' : '';
  }

  function invalidLocation(input) {
    return Boolean(locationError(input));
  }

  function hasLocationSuggestions(input) {
    return input.dataset.saiLocationOptions === '1' ||
      Boolean(input.closest('[role="combobox"]')) ||
      input.getAttribute('aria-haspopup') === 'listbox' ||
      ['aria-autocomplete', 'aria-controls', 'aria-owns'].some(function(attr) {
        var val = (input.getAttribute(attr) || '').trim();
        return val !== '' && (attr !== 'aria-autocomplete' || !/^(none|off)$/i.test(val));
      });
  }

  var rawCity=typeof SAI_CITY==='string' && SAI_CITY.trim() || 'Riyadh';
  var cityNames=[['الرياض','Riyadh'],['جدة','Jeddah'],['الدمام','Dammam'],['الخبر','Khobar'],['مكة','Makkah'],['المدينة المنورة','Madinah']].find(function(pair){
    return pair.some(function(v){return v.toLowerCase()===rawCity.toLowerCase();});
  }) || [rawCity,rawCity];
  function cityMatches(text) {
    var place=normalize(text).toLowerCase();
    return cityNames.some(function(v){ return (' '+place.replace(/[^a-z0-9ء-ي]+/g,' ')+' ').includes(' '+v.toLowerCase()+' '); });
  }
  function selectedLocation(input) {
    var shell = locationShell(input);
    if (!shell) return false;
    var item = shell.querySelector('.select__single-value, [class*="singleValue"], [data-selected="true"], .artdeco-typeahead__pill, [class*="selected-value"]');
    return Boolean(item && isVisible(item) && cityMatches(item.textContent));
  }

  async function chooseLocation(input) {
    await scrollInsideModalSafely(input);
    var cityPattern = {test:cityMatches};
    var selector = '[role="option"], [role="listbox"] li, .basic-typeahead__selectable, .search-typeahead-v2__hit, .select__option, [data-option-index], [class$="-option"], .pac-item';
    function options() {
      var owner = input.closest('[role="combobox"]');
      var ids = [input, owner].filter(Boolean).map(function(node) {
        return [node.getAttribute('aria-controls'), node.getAttribute('aria-owns')].filter(Boolean).join(' ');
      }).join(' ').trim().split(/\\s+/);
      var tree = input.getRootNode();
      var roots = ids.filter(Boolean).map(function(id) {
        return (tree.getElementById && tree.getElementById(id)) || document.getElementById(id);
      }).filter(Boolean);
      function visibleOptions(scope) {
        return deepAll(selector, scope).filter(function(o) {
          return isVisible(o) && o.getAttribute('aria-disabled') !== 'true' && !o.disabled && normalize(o.textContent);
        });
      }
      var linked = roots.flatMap(visibleOptions);
      if (linked.length) return linked;
      var shell = locationShell(input);
      var local = shell && shell.querySelectorAll('input:not([type="hidden"]), select, textarea').length <= 1 ? visibleOptions(shell) : [];
      // A list belonging to another control must not invalidate a plain City field.
      var candidates = local.length ? local : visibleOptions(document);
      return candidates.filter(function(o) {
        var list = o.closest('[role="listbox"]');
        if (list && list.id && ids.indexOf(list.id) < 0) {
          var claimed = deepAll('[aria-controls], [aria-owns]', document).some(function(node) {
            return node !== input && node !== owner &&
              ((node.getAttribute('aria-controls') || '') + ' ' + (node.getAttribute('aria-owns') || '')).split(/\\s+/).includes(list.id);
          });
          if (claimed) return false;
        }
        if (list && list.getAttribute('aria-label') && !/city|location|المدينة|الموقع/i.test(list.getAttribute('aria-label')) && !cityPattern.test(o.textContent)) return false;
        return cityPattern.test(o.textContent) || (local.length && hasLocationSuggestions(input));
      });
    }
    function key(type, name) {
      input.dispatchEvent(new KeyboardEvent(type, { key: name, code: name, bubbles: true, cancelable: true }));
    }
    function focus() {
      if (document.activeElement === input) input.dispatchEvent(new FocusEvent('focus'));
      else input.focus({ preventScroll: true });
    }
    async function commit(option) {
      input.dispatchEvent(new Event('change', { bubbles: true }));
      if (document.activeElement === input) input.blur();
      else input.dispatchEvent(new FocusEvent('blur'));
      // Controlled fields may clear the query and render the selected city in a sibling.
      for (var i = 0; i < 12; i++) {
        await sleep(100);
        if (i < 5 || invalidLocation(input)) continue;
        if (selectedLocation(input)) return true;
        if (!input.isConnected) return false;
        var selected = option && option.getAttribute('aria-selected') === 'true';
        if (selected) return true;
        if (option && option.isConnected && isVisible(option) && input.getAttribute('aria-expanded') !== 'false') continue;
        if (cityPattern.test(input.value)) return true;
      }
      return false;
    }
    var arabic = Boolean(input.closest('[dir="rtl"]')) || /^ar/i.test((input.closest('[lang]') || document.documentElement).lang || '') ||
      /[ء-ي]/.test(labelForControl(input)) || options().some(function(o) { return /[ء-ي]/.test(o.textContent); });
    if (!input.dataset.saiFirstCity) input.dataset.saiFirstCity = arabic ? cityNames[0] : cityNames[1];
    arabic = input.dataset.saiFirstCity === cityNames[0];
    while (Number(input.dataset.saiLocationTries || 0) < 2) {
      var attempt = Number(input.dataset.saiLocationTries || 0) + 1;
      input.dataset.saiLocationTries = String(attempt);
      var query = attempt === 1 ? (arabic ? cityNames[0] : cityNames[1]) : (arabic ? cityNames[1] : cityNames[0]);
      dbg('city.try', { attempt: attempt, language: /[ء-ي]/.test(query) ? 'ar' : 'en' });
      focus();
      if (input.value && input.value !== query) setNativeInputValue(input, '', true);
      key('keydown', query.slice(-1));
      setNativeInputValue(input, query, true);
      key('keyup', query.slice(-1));
      var deadline = Date.now() + 2500;
      var match = null;
      var sawChoices = false;
      do {
        var list = options();
        if (list.length) {
          input.dataset.saiLocationOptions = '1';
          sawChoices = true;
        }
        match = list.find(function(o) { return cityPattern.test(o.textContent); });
        if (match) break;
        await sleep(100);
      } while (Date.now() < deadline);
      if (!match && !sawChoices && !input.dataset.saiLocationOptions) {
        if (await commit(null)) {
          dbg('city.accepted', { mode: 'text', attempt: attempt });
          return true;
        }
      } else if (match) {
        ['pointerdown', 'mousedown', 'mouseup', 'click'].forEach(function(type) {
          var EventClass = type === 'pointerdown' && window.PointerEvent || MouseEvent;
          match.dispatchEvent(new EventClass(type, { bubbles: true, cancelable: true, view: window, pointerType: 'mouse' }));
        });
        await sleep(120);
        if (await commit(match)) {
          dbg('city.accepted', { mode: 'option', attempt: attempt });
          return true;
        }
        if (input.isConnected && !invalidLocation(input)) {
          focus();
          if (!input.value) setNativeInputValue(input, query, true);
          await sleep(200);
          var first = options()[0];
          if (first && cityPattern.test(first.textContent)) {
            key('keydown', 'ArrowDown'); key('keyup', 'ArrowDown');
            var activeId = input.getAttribute('aria-activedescendant');
            var active = activeId ? document.getElementById(activeId) : first;
            if (active && cityPattern.test(active.textContent)) {
              key('keydown', 'Enter'); key('keyup', 'Enter');
              if (await commit(first)) return true;
            }
          }
        }
      }
      dbg('city.rejected', { attempt: attempt, reason: locationError(input) || (sawChoices ? 'لم يثبت اختيار المدينة من القائمة' : 'الموقع أزال النص') });
      if (!input.isConnected) break;
    }
    return false;
  }
  function optionKey(value) {
    return normalize(value || '').replace(/^[*]+|[*]+$/g, '').trim().toLowerCase();
  }

  function uniqueOption(items, text, value) {
    var key = optionKey(value);
    if (!key) return null;
    var matches = items.filter(function(item) {
      return !item.disabled && item.getAttribute('aria-disabled') !== 'true' && optionKey(text(item)) === key;
    });
    return matches.length === 1 ? matches[0] : null;
  }

  async function applyComboboxAnswer(el, value, isSaudiCountry) {
    if (!el || !value) return false;
    try {
      post({ type: 'SCRIPT_HEARTBEAT' });
      await scrollInsideModalSafely(el);
      await sleep(120 + Math.random() * 80);
      // React-Select v5 (Greenhouse Country / Location) often requires clicking .select__control wrapper to open the menu
      var selectShell = el.closest && el.closest('.select__control, [class*="select__control" i], [class*="select-shell" i]');
      if (selectShell && selectShell !== el && isVisible(selectShell)) {
        try { selectShell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); } catch (e) {}
        try { selectShell.click(); } catch (e) {}
        await sleep(120);
      }
      try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) {} }
      await sleep(100 + Math.random() * 60);
      try { el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); } catch (e) {}
      el.click();
      await sleep(250 + Math.random() * 140);

      var optionSel = (isSaudiCountry ? '.iti__country, [data-country-code], .country-list .country, ' : '') + '[role="option"], [role="listbox"] li, .basic-typeahead__selectable, .search-typeahead-v2__hit, [role="menuitem"], .select__option, [class*="select__option" i], [class*="option" i][id*="option" i], [class*="listbox" i] li, li[data-value], [data-option-index]';
      var normalized = String(value).trim().toLowerCase();
      var primaryToken = normalized.split(/[,،(]/)[0].trim();

      function getVisibleOptions() {
        var listId = el.getAttribute('aria-controls') || el.getAttribute('aria-owns');
        var listEl = listId ? document.getElementById(listId) : null;
        var options = Array.prototype.slice.call((listEl || document).querySelectorAll(optionSel)).filter(isVisible);
        if (options.length === 0) {
          options = deepAll(optionSel, listEl || document).filter(isVisible);
        }
        return options;
      }

      function findMatchingOption() {
        var options = getVisibleOptions();
        if (isSaudiCountry) {
          return options.find(function(o) {
            return saudiOption(o.textContent) || saudiOption(o.getAttribute('data-value')) || saudiOption(o.getAttribute('data-country-code'));
          }) || null;
        }
        return uniqueOption(options, function(o) { return o.textContent; }, value);
      }

      var target = findMatchingOption();

      // React-Select & Greenhouse async autocomplete (Country, Location/City) do NOT render options until typed WITHOUT blur — poll up to 2000ms for async geocoder!
      if (!target) {
        var typeInput = el.tagName === 'INPUT' ? el : (el.querySelector && el.querySelector('input'));
        if (isSaudiCountry && !typeInput) {
          var popup = document.getElementById(el.getAttribute('aria-controls') || '');
          if (popup) typeInput = popup.querySelector('input');
        }
        if (typeInput && isVisible(typeInput)) {
          try { typeInput.focus({ preventScroll: true }); } catch (e) {}
          var queryText = primaryToken.length >= 3 ? String(value).split(/[,،]/)[0].trim() : String(value).trim();
          setNativeInputValue(typeInput, queryText);
          try { typeInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true })); } catch (e) {}
          try { typeInput.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true })); } catch (e) {}
          for (var poll = 0; poll < 10; poll++) {
            await sleep(250);
            target = findMatchingOption();
            if (target) break;
          }
        }
      }

      if (!target && isSaudiCountry) {
        for (var late=0; late<5 && !target; late++) { await sleep(200); target=findMatchingOption(); }
      }
      if (!target) {
        try { el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); } catch (e) {}
        return false;
      }

      try {
        await scrollInsideModalSafely(target);
        await sleep(80 + Math.random() * 60);
        if (isSaudiCountry && typeof PointerEvent === 'function') target.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true}));
        // React-Select listens to mousedown on options before click
        try { target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); } catch (e) {}
        try { target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true })); } catch (e) {}
        target.click();
        await sleep(160 + Math.random() * 100);
        if (isSaudiCountry && el.isConnected) {
          if (el.getAttribute('aria-invalid') === 'true') return false;
          if (el.getAttribute('aria-expanded') === 'true' && target.isConnected &&
              isVisible(target) && target.getAttribute('aria-selected') !== 'true') return false;
          if (document.activeElement === el) el.blur();
        }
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

    // 3. label[for="..."] (Shadow DOM safe via el.getRootNode())
    if (el.id) {
      try {
        var escapedId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(el.id) : el.id.replace(/"/g, '\\\\"');
        var elRoot = el.getRootNode ? el.getRootNode() : document;
        var lbl = (elRoot && elRoot.querySelector ? elRoot.querySelector('label[for="' + escapedId + '"]') : null) ||
          (container && container.querySelector ? container.querySelector('label[for="' + escapedId + '"]') : null) ||
          document.querySelector('label[for="' + escapedId + '"]');
        if (lbl && lbl.textContent && lbl.textContent.trim()) return normalize(lbl.textContent).slice(0, 260);
      } catch (e) {}
    }

    // 4. Parent <label> or sibling <label> (very common for LinkedIn radio circles)
    var parentLabel = el.closest ? el.closest('label') : null;
    if (parentLabel && parentLabel.textContent) {
      var pTxt = normalize(parentLabel.textContent);
      if (pTxt.length > 0 && pTxt.length < 200) return pTxt;
    }
    if (el.type === 'radio' || el.type === 'checkbox') {
      var nextSib = el.nextElementSibling;
      if (nextSib && (nextSib.tagName === 'LABEL' || nextSib.tagName === 'SPAN')) {
        var nsTxt = normalize(nextSib.innerText || nextSib.textContent || '');
        if (nsTxt.length > 0 && nsTxt.length < 120) return nsTxt;
      }
      var optWrap = el.closest && el.closest('[data-test-text-selectable-option], .fb-text-selectable__option');
      if (optWrap) {
        var owTxt = normalize(optWrap.innerText || optWrap.textContent || '');
        if (owTxt.length > 0 && owTxt.length < 120) return owTxt;
      }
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
        return normalize(legend.textContent).slice(0, 150);
      }
      var cTxt = normalize(groupContainer.textContent || '').slice(0, 150);
      if (cTxt) return cTxt;
    }

    // 8. previousElementSibling loop
    var prev = el.previousElementSibling;
    while (prev) {
      if (prev.tagName === 'LABEL' || (prev.classList && prev.classList.contains('label'))) {
        var prevTxt = normalize(prev.textContent || '');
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

  function setNativeInputValue(el, value, inputOnly) {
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
    if (!inputOnly) el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  async function humanFillInput(el, value) {
    await scrollInsideModalSafely(el);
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
    if (/postal|zip|country\\s*code|phone\\s*code|dial\\s*code|area\\s*code|promo|coupon|referral|salary|experience/i.test(check)) {
      return false;
    }
    if (/verification\\s*code|security\\s*code|confirmation\\s*code|one[- ]?time|passcode|\\botp\\b|\\bota\\b|\\b2fa\\b|enter.*code|sent.*code|email\\s*code|sms\\s*code|security[-_]?input|رمز\\s*التحقق|كود\\s*التحقق|رمز\\s*الأمان|رمز\\s*الامان|رمز\\s*التفعيل|أدخل\\s*الرمز|ادخل\\s*الرمز|كود\\s*التأكيد|الرمز\\s*المرسل/i.test(check)) {
      return true;
    }
    // Check enclosing form/dialog/section (NOT immediate <div>, because Greenhouse wraps each 1-char OTP box in its own <div>!)
    var blockWrap = (el.closest && el.closest('form, [role="dialog"], section, fieldset, main')) || document.body;
    if (blockWrap && el.maxLength === 1) {
      var singleBoxes = blockWrap.querySelectorAll('input[maxlength="1"]');
      if (singleBoxes.length >= 4 && singleBoxes.length <= 10) {
        var wrapTxt = normalize(blockWrap.innerText || '').toLowerCase().slice(0, 700);
        if (/code|otp|ota|verify|verification|security|confirm|email|sms|رمز|كود|تحقق|ارسلنا|أرسلنا/.test(wrapTxt)) return true;
      }
    }
    // Single-box unnamed/numeric code input right below "Enter the verification/security code sent to..."
    var nearWrap = el.closest && el.closest('fieldset, .field, .form-group, [role="dialog"], section, form');
    if (nearWrap && (el.maxLength >= 4 && el.maxLength <= 10 || el.getAttribute('inputmode') === 'numeric')) {
      var nearTxt = normalize(nearWrap.innerText || '').toLowerCase().slice(0, 400);
      if (/sent.*code|enter.*verification|enter.*security\\s*code|one[- ]?time\\s*code|رمز\\s*التحقق|تم\\s*إرسال\\s*رمز|ارسلنا\\s*لك\\s*رمز|أرسلنا\\s*لك\\s*رمز/.test(nearTxt)) {
        return true;
      }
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

  function rejectMissingOtp(scope) {
    var text = String((scope && scope.innerText) || (scope && scope.body && scope.body.innerText) || '').slice(0,16000);
    var stop = applicationBlock(text);
    if (stop) {
      post(Object.assign({ type:'JOB_FAILED', externalUrl:location.href },stop));
      throw new Error('SAI_ABORTED');
    }
    if (/enter (?:the |your |a )?(?:verification|security|one.time) code|we (?:have )?sent (?:you )?a (?:verification |security )?code|أدخل رمز التحقق|أرسلنا (?:لك )?رمز/i.test(text) &&
        !scope.querySelector('input[autocomplete="one-time-code"],input[name*="otp" i],input[name*="code" i]') &&
        !scope.querySelector('input:not([type="hidden"])')) {
      post({type:'OTP_REQUIRED',label:'OTP'});
      throw new Error('SAI_ABORTED');
    }
    var boxes = findEmptyOtpInputs(scope);
    if (!boxes.length) return;
    var label = labelForControl(scope, boxes[0]) || 'OTP';
    post({ type: 'OTP_REQUIRED', label: label.slice(0, 80) });
    throw new Error('SAI_ABORTED');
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

  var fieldSequence = 0;
  function scanUnansweredFields(container, includeOptionalText) {
    var scope = container || document;
    var fields = [];
    var seen = new Set();


    function nextId() {
      return 'sai_f_' + (++fieldSequence);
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
      if (ignoreControl(el) || seen.has(el)) continue;
      if (!isVisible(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
      if (el.readOnly && el.getAttribute('role') !== 'combobox' && el.getAttribute('aria-haspopup') !== 'listbox') continue;

      var role = el.getAttribute('role') || '';
      var isCombobox = role === 'combobox' || el.getAttribute('aria-haspopup') === 'listbox' || role === 'listbox';
      var fieldLabel = labelForControl(scope, el);
      if (typeof engine!=='undefined' && engine && (!fieldLabel || fieldLabel===el.name || fieldLabel===el.id || fieldLabel===el.placeholder)) {
        fieldLabel=engine.label(el)||fieldLabel;
      }
      fieldLabel=fieldLabel||el.placeholder||el.name||'';
      if (el.tagName === 'INPUT' && el.closest('[role="combobox"]') && !profileKind(fieldLabel)) {
        var parentCombo = el.parentElement && el.parentElement.closest('[role="combobox"]');
        if (parentCombo && profileKind(labelForControl(scope, parentCombo))) fieldLabel = labelForControl(scope, parentCombo);
      }
      if (/honeypot|hp_field|bot[-_]?trap|do[-_ ]?not[-_ ]?fill/i.test(fieldLabel)) continue;
      var profile = profileKind(fieldLabel);
      if (profile === 'country' && el.tagName !== 'SELECT' &&
          (el.getAttribute('aria-autocomplete') === 'list' || el.getAttribute('aria-controls') ||
           el.closest('.select__control, .iti__selected-country'))) isCombobox = true;
      var notice = /notice period|(?:مدة|فترة) ال[اإ]شعار/i.test(fieldLabel);
      var retryLocation = false;
      if (profile === 'location' && el.tagName === 'INPUT') {
        isCombobox = isCombobox || hasLocationSuggestions(el);
        retryLocation = invalidLocation(el);
        if (!retryLocation && (selectedLocation(el) || normalize(el.value))) continue;
        if (retryLocation || !normalize(el.value)) delete el.dataset.saiFilled;
      }

      if (el.tagName === 'SELECT') {
        var selectedOpt = el.options && el.selectedIndex >= 0 ? el.options[el.selectedIndex] : null;
        var selVal = normalize(el.value || '');
        var selText = normalize(selectedOpt ? selectedOpt.text : '');
        var isPlaceholder = !selVal || /^(select an option|select|اختر|اختيار|choose|--)/i.test(selText) ||
          (profile === 'country' && (profileKind(selText) === 'country' || /^(please select|يرجى اختيار)/i.test(selText)));
        if (!isPlaceholder && !el.dataset.saiFilled) continue;
        if (el.dataset.saiFilled) continue;

        var selLbl = fieldLabel || 'قائمة اختيار';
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
        if ((profile === 'location' || profile === 'country') && el.tagName !== 'INPUT' && el.querySelector('input:not([type="hidden"])')) continue;
        var comboVal = normalize(el.value || el.innerText || '');
        var comboPlaceholder = !comboVal || (profile === 'country' && el.getAttribute('aria-invalid') === 'true') || /^(select an option|select|please select|choose|اختر|اختيار|--)/i.test(comboVal) ||
          (profile === 'country' && (profileKind(comboVal) === 'country' || /^يرجى اختيار/.test(comboVal)));
        if (!comboPlaceholder && !retryLocation) continue;
        var comboLbl = fieldLabel;
        if (!comboLbl) continue;
        var comboReq = isControlRequired(el, comboLbl);
        if (!comboReq && !includeOptionalText && !profile) continue;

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

        var staleNotice = notice && /^(immediate(?:ly)?|فوري|فوراً)$/i.test(normalize(el.value));
        var retryText = (notice || profile === 'linkedin') &&
          (staleNotice || el.getAttribute('aria-invalid') === 'true' || !normalize(el.value));
        if (retryText) {
          delete el.dataset.saiFilled;
        }
        if (!retryLocation && !retryText && normalize(el.value)) continue;
        if (el.dataset.saiFilled) continue;
      } else if (el.isContentEditable || role === 'textbox') {
        if (el.textContent && el.textContent.trim().length > 0 && !el.dataset.saiFilled) continue;
        if (el.dataset.saiFilled) continue;
      }

      var lbl = fieldLabel;
      if (!lbl) continue;
      if (isOtpInput(el, lbl)) continue;
      var req = isControlRequired(el, lbl);
      if (!req && !includeOptionalText && !profile) continue;

      seen.add(el);
      var fid = nextId();
      el.setAttribute('data-sai-field-id', fid);
      var inputType = (el.getAttribute('type') || '').toLowerCase();
      var kind = el.tagName === 'TEXTAREA'
        ? 'textarea'
        : (el.isContentEditable || role === 'textbox'
          ? 'text'
          : (inputType === 'number' || el.getAttribute('inputmode') === 'numeric' || el.getAttribute('inputmode') === 'decimal' ? 'number' : 'text'));
      if (notice && /in days|بالأيام|بالايام|decimal number/i.test(lbl + ' ' + (extractFieldErrorText(el) || ''))) kind = 'number';
      fields.push({
        id: fid,
        kind: kind,
        label: lbl,
        required: req,
        sectionHeading: extractFieldSectionHeading(el),
        limits:{min:el.getAttribute('min'),max:el.getAttribute('max'),maxLength:el.maxLength>0?el.maxLength:null,lang:(el.closest('[lang]')||document.documentElement).lang},
        errorText: extractFieldErrorText(el)
      });
    }

    function getAssociatedRadioLabel(rEl, containerScope) {
      if (!rEl) return null;
      if (rEl.id) {
        try {
          var esc = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(rEl.id) : rEl.id.replace(/"/g, '\\\\"');
          var rRoot = rEl.getRootNode ? rEl.getRootNode() : document;
          var found = (rRoot && rRoot.querySelector ? rRoot.querySelector('label[for="' + esc + '"]') : null) ||
            (containerScope && containerScope.querySelector ? containerScope.querySelector('label[for="' + esc + '"]') : null) ||
            document.querySelector('label[for="' + esc + '"]');
          if (found) return found;
        } catch (e) {}
      }
      return (rEl.closest && rEl.closest('label')) || null;
    }

    function extractRadioGroupQuestion(grp, radios, optionTexts) {
      var optLowers = (optionTexts || []).map(function(o) { return normalize(o).toLowerCase(); });
      function isOptionNoise(txt) {
        var t = normalize(txt).replace(/[*]+/g, '').trim();
        if (t.length < 4) return true;
        if (/^(required|optional|مطلوب|اختياري|yes|no|نعم|لا)$/i.test(t)) return true;
        if (optLowers.some(function(o) { return o && o === t.toLowerCase(); })) return true;
        return false;
      }
      function dedupeText(raw) {
        var t = normalize(raw);
        var half = Math.floor(t.length / 2);
        if (t.length >= 12 && t.slice(0, half).trim() === t.slice(half).trim()) {
          return t.slice(0, half).trim();
        }
        return t;
      }
      // 1. <legend> inside fieldset (LinkedIn Easy Apply places the real question inside <legend>)
      var legendEl = grp.querySelector('legend');
      if (legendEl) {
        var ariaHiddenSpan = legendEl.querySelector('[aria-hidden="true"]');
        var legTxt = dedupeText((ariaHiddenSpan && ariaHiddenSpan.innerText) || legendEl.innerText || legendEl.textContent || '');
        if (!isOptionNoise(legTxt)) return legTxt.slice(0, 260);
      }
      // 2. aria-labelledby / aria-label on the group
      var grpLabelledBy = grp.getAttribute && grp.getAttribute('aria-labelledby');
      if (grpLabelledBy) {
        var gRoot = grp.getRootNode ? grp.getRootNode() : document;
        var gParts = grpLabelledBy.split(/\\s+/);
        var gCombined = [];
        for (var gp = 0; gp < gParts.length; gp++) {
          var gRef = (gRoot && gRoot.getElementById ? gRoot.getElementById(gParts[gp]) : null) || document.getElementById(gParts[gp]);
          if (gRef && gRef.textContent) gCombined.push(normalize(gRef.textContent));
        }
        var gLbTxt = dedupeText(gCombined.join(' '));
        if (!isOptionNoise(gLbTxt)) return gLbTxt.slice(0, 260);
      }
      var grpAria = normalize((grp.getAttribute && grp.getAttribute('aria-label')) || '');
      if (!isOptionNoise(grpAria)) return grpAria.slice(0, 260);

      // 3. Scan headings/labels/paragraphs inside grp (skipping anything holding a radio or matching an option text!)
      var radioLabels = (radios || []).map(function(r) { return getAssociatedRadioLabel(r, grp); }).filter(Boolean);
      var cands = grp.querySelectorAll('h2, h3, h4, p, [class*="title" i], [class*="question" i], [class*="label" i], label, span, div');
      for (var cIdx = 0; cIdx < cands.length; cIdx++) {
        var cand = cands[cIdx];
        if (!isVisible(cand)) continue;
        if ((radios || []).some(function(r) { return cand === r || cand.contains(r); })) continue;
        if (radioLabels.some(function(rl) { return rl === cand || rl.contains(cand); })) continue;
        if (cand.querySelector && cand.querySelector('[role="radio"]')) continue;
        var cTxt = dedupeText(cand.innerText || cand.textContent || '');
        if (!isOptionNoise(cTxt) && cTxt.length <= 260) return cTxt;
      }

      // 4. Fallback: check previousElementSibling or parent container heading above the radio group
      var prevSib = grp.previousElementSibling;
      while (prevSib) {
        if (isVisible(prevSib)) {
          var psTxt = dedupeText(prevSib.innerText || prevSib.textContent || '');
          if (!isOptionNoise(psTxt) && psTxt.length <= 260) return psTxt;
        }
        prevSib = prevSib.previousElementSibling;
      }
      return '';
    }

    // 2A. Radio groups inside <fieldset> or [role="radiogroup"]
    var coveredRadios = new Set();
    var coveredAriaRadios = new Set();
    var groups = deepAll('fieldset, [role="radiogroup"]', scope);
    for (var k = 0; k < groups.length; k++) {
      var grp = groups[k];
      if (ignoreControl(grp) || !isVisible(grp)) continue;
      var radios = Array.prototype.slice.call(grp.querySelectorAll('input[type="radio"]'));
      var ariaRadios = radios.length === 0 ? Array.prototype.slice.call(grp.querySelectorAll('[role="radio"]')) : [];
      radios=radios.filter(function(r){return !ignoreControl(r);});
      ariaRadios=ariaRadios.filter(function(r){return !ignoreControl(r);});
      if (radios.length === 0 && ariaRadios.length === 0) continue;
      radios.forEach(function(r) { coveredRadios.add(r); });
      ariaRadios.forEach(function(r) { coveredAriaRadios.add(r); });
      if (radios.some(function(r) { return r.checked; })) continue;
      if (ariaRadios.some(function(r) { return r.getAttribute('aria-checked') === 'true'; })) continue;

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

      var qLabel = extractRadioGroupQuestion(grp, radios, radioOptions) || 'سؤال اختيار متعدد';

      var rfid = nextId();
      grp.setAttribute('data-sai-field-id', rfid);
      radios.forEach(function(r) { r.setAttribute('data-sai-radio-group', rfid); });
      ariaRadios.forEach(function(r) { r.setAttribute('data-sai-aria-radio-group', rfid); });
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

    // 2B. Standalone Yes/No & radio groups NOT inside <fieldset> or [role="radiogroup"] (including unnamed React radios!)
    var allRadios = deepAll('input[type="radio"]', scope);
    var looseGroups = {};
    var looseOrder = [];
    var unnamedWrapList = [];
    for (var lr = 0; lr < allRadios.length; lr++) {
      var rEl = allRadios[lr];
      if (ignoreControl(rEl) || coveredRadios.has(rEl) || rEl.disabled) continue;
      var rAssoc = getAssociatedRadioLabel(rEl, scope);
      var rVisWrap = rEl.closest && rEl.closest('label, [data-test-text-selectable-option], .fb-text-selectable__option, div');
      if (!isVisible(rEl) && !isVisible(rAssoc) && !isVisible(rEl.parentElement) && !isVisible(rVisWrap)) continue;
      var gKey = '';
      if (rEl.name) {
        gKey = 'name:' + rEl.name;
      } else {
        var uWrap = (rEl.closest && rEl.closest('[role="group"], [class*="question" i], [class*="field" i], .form-group, section, li')) ||
          (rEl.parentElement && rEl.parentElement.parentElement) || rEl.parentElement;
        var uIdx = unnamedWrapList.indexOf(uWrap);
        if (uIdx === -1) {
          unnamedWrapList.push(uWrap);
          uIdx = unnamedWrapList.length - 1;
        }
        gKey = 'wrap:' + uIdx;
      }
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

      var gLabel = extractRadioGroupQuestion(questionWrap, gRadios, gOpts);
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

    // 2B-2. Standalone [role="radio"] circles NOT inside [role="radiogroup"]
    var allAriaRadios = deepAll('[role="radio"]', scope).filter(function(ar) { return !ignoreControl(ar) && !coveredAriaRadios.has(ar) && isVisible(ar); });
    var looseAriaWraps = [];
    var looseAriaGroups = [];
    for (var la = 0; la < allAriaRadios.length; la++) {
      var aEl = allAriaRadios[la];
      var aWrap = (aEl.closest && aEl.closest('[role="group"], [class*="question" i], [class*="field" i], .form-group, section, li')) ||
        (aEl.parentElement && aEl.parentElement.parentElement) || aEl.parentElement;
      var aIdx = looseAriaWraps.indexOf(aWrap);
      if (aIdx === -1) {
        looseAriaWraps.push(aWrap);
        looseAriaGroups.push([aEl]);
      } else {
        looseAriaGroups[aIdx].push(aEl);
      }
    }
    for (var lag = 0; lag < looseAriaGroups.length; lag++) {
      var agList = looseAriaGroups[lag];
      if (agList.length < 2) continue;
      if (agList.some(function(r) { return r.getAttribute('aria-checked') === 'true'; })) continue;
      var agWrap = looseAriaWraps[lag] || agList[0].parentElement || document.body;
      var agOpts = agList.map(function(r) { return normalize(r.innerText || r.getAttribute('aria-label') || ''); }).filter(Boolean);
      if (agOpts.length < 2) continue;
      var agLabel = extractRadioGroupQuestion(agWrap, [], agOpts);
      if (!agLabel) continue;
      var agfid = nextId();
      agWrap.setAttribute('data-sai-field-id', agfid);
      agList.forEach(function(r) { r.setAttribute('data-sai-aria-radio-group', agfid); });
      fields.push({
        id: agfid,
        kind: 'radio',
        label: agLabel.slice(0, 260),
        required: true,
        options: agOpts.slice(0, 20),
        sectionHeading: extractFieldSectionHeading(agWrap),
        errorText: extractFieldErrorText(agWrap)
      });
    }

    // 2C. Yes / No toggle button pairs (modern ATS & LinkedIn segmented buttons without <input type="radio">)
    var toggleContainers = deepAll('div, fieldset, [role="group"]', scope);
    var seenToggleBtns = new Set();
    for (var tc = 0; tc < toggleContainers.length; tc++) {
      var tWrap = toggleContainers[tc];
      if (!isVisible(tWrap) || tWrap.querySelector('input[type="radio"]')) continue;
      var directBtns = Array.prototype.slice.call(tWrap.children).filter(function(ch) {
        return (ch.tagName === 'BUTTON' || ch.getAttribute('role') === 'button') && !ignoreControl(ch) && isVisible(ch) && !seenToggleBtns.has(ch);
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
      var tLabel = extractRadioGroupQuestion(tQuestionWrap, [], bTexts);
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
      if(ignoreControl(cb)) continue;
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
    fields = fields.filter(function(f) {
      var field = findFieldElement(document, f.id);
      return !(field && field.tagName === 'INPUT' && profileKind(f.label) === 'location');
    });
    if (!fields.length) {
      return Promise.resolve({ answers: [], errorNote: '' });
    }
    return new Promise(function(resolve) {
      var reqId = 'req_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
      window.__SAI_PENDING_AGENT__ = window.__SAI_PENDING_AGENT__ || {};
      var timer = setTimeout(function() {
        delete window.__SAI_PENDING_AGENT__[reqId];
        dbg('agent.timeout', { requestId: reqId });
        resolve({ answers: [], errorNote: 'انتهت مهلة استجابة الوكيل الذكي' });
      }, 105000); // Two Groq calls, two Gemini attempts and retry delay.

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
        profileOnly: typeof AI_ENABLED !== 'undefined' && !AI_ENABLED,
        requestId: reqId,
        jobTitle: jobTitle,
        company: company,
        pageContext: pageContext || '',
        fields: fields.map(function(field) {
          var kind = profileKind(field.label);
          var label = kind === 'linkedin' ? 'LinkedIn profile URL' : kind === 'country' ? 'Country of residence' : field.label;
          return Object.assign({}, field, { label: label });
        })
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
    var missingReasons = [];
    var unanswerableReason = null;
    var failedQuestionLabel = null;

    async function paceBetweenQuestions() {
      await sleep(250 + Math.floor(Math.random() * 150));
      var node=findFieldElement(container,f.id);
      var rejected=node && (node.getAttribute('aria-invalid')==='true' || node.validity && !node.validity.valid);
      dbg(rejected?'field.rejected':'field.accepted',{id:f.id,kind:f.kind,label:f.label});
    }

    for (var j = 0; j < fields.length; j++) {
      if (scriptExpired()) throw new Error('SAI_ABORTED');
      post({ type: 'SCRIPT_HEARTBEAT' });
      var f = fields[j];
      var ans = answerMap[f.id];
      var kind = profileKind(f.label);
      var target = findFieldElement(container, f.id);
      var locationInput = kind === 'location' && target &&
        (target.tagName === 'INPUT' ? target : target.querySelector && target.querySelector('input:not([type=hidden])'));
      if (locationInput) {
        if (await chooseLocation(locationInput)) {
          locationInput.dataset.saiFilled = '1';
          target.dataset.saiFilled = '1';
          filledCount += 1;
          await paceBetweenQuestions();
        } else {
          var cityFailure = locationError(locationInput) || (locationInput.isConnected
            ? 'تعذر اعتماد المدينة بعد محاولتين' : 'أعاد الموقع إنشاء حقل المدينة أثناء التعديل');
          if (f.required || invalidLocation(locationInput)) {
            if (!unanswerableReason) {
              unanswerableReason = f.label + ' — ' + cityFailure;
              failedQuestionLabel = f.label;
            }
          }
        }
        continue;
      }
      if (kind === 'linkedin' && ans && ans.canAnswer) {
        var link = String(ans.value || '').trim();
        if (!/^https?:[/][/]/i.test(link)) link = 'https://' + link;
        if (/^https?:[/][/]([a-z0-9-]+[.])*linkedin[.]com[/]in[/][^/?# ]+/i.test(link)) {
          ans = Object.assign({}, ans, { value: link });
        } else {
          ans = { canAnswer: false, skipReason: 'لم يتوفر رابط حساب LinkedIn صالح' };
        }
      }
      var isSaudiCountry = kind === 'country' && ans && ans.canAnswer && saudiOption(ans.value);
      if (isSaudiCountry) {
        ans = Object.assign({}, ans, { value: countryForForm(target, f, ans.value) });
      }
      if (!ans || !ans.canAnswer) {
        if (f.required) {
          var missing = (ans && ans.skipReason) || ('لا توجد إجابة للسؤال: ' + f.label.slice(0, 80));
          if (!unanswerableReason) {
            unanswerableReason = missing;
            failedQuestionLabel = f.label.slice(0, 100);
          } else if (missing !== unanswerableReason && missingReasons.indexOf(missing) === -1) missingReasons.push(missing);
        }
        continue;
      }

      var el = findFieldElement(container, f.id);
      if (!el) continue;

      if (f.kind === 'combobox') {
        var comboOk = await applyComboboxAnswer(el, ans.value, isSaudiCountry);
        if (!comboOk && isSaudiCountry) {
          var otherLanguage = ans.value === 'السعودية' ? 'Saudi Arabia' : 'السعودية';
          comboOk = await applyComboboxAnswer(el, otherLanguage, true);
        }
        if (!comboOk && kind !== 'country' && !f.options?.length && !hasLocationSuggestions(el) && el.tagName === 'INPUT') {
          // Last-resort direct text entry for free-text combobox inputs
          await humanFillInput(el, String(ans.value || ''));
          comboOk = Boolean(normalize(el.value || ''));
        }
        if (comboOk) {
          el.dataset.saiFilled = '1';
          filledCount += 1;
          await paceBetweenQuestions();
        } else if (f.required && !unanswerableReason) {
          unanswerableReason = 'لم يتطابق خيار القائمة للسؤال: ' + f.label.slice(0, 80);
          failedQuestionLabel = f.label.slice(0, 100);
        }
        continue;
      }

      if (f.kind === 'select') {
        await scrollInsideModalSafely(el);
        var choices = Array.prototype.slice.call(el.options || []);
        var opt = isSaudiCountry ? choices.find(function(o) {
          return !o.disabled && (saudiOption(o.textContent) || saudiOption(o.value));
        }) : uniqueOption(choices, function(o) { return o.textContent; }, ans.value);
        if (opt) {
          el.value = opt.value;
          el.dispatchEvent(new Event('change', { bubbles: true }));
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dataset.saiFilled = '1';
          filledCount += 1;
          await paceBetweenQuestions();
        } else if (f.required && !unanswerableReason) {
          unanswerableReason = 'لم يتطابق خيار القائمة للسؤال: ' + f.label.slice(0, 80);
          failedQuestionLabel = f.label.slice(0, 100);
        }
        continue;
      }

      if (f.kind === 'text' || f.kind === 'textarea' || f.kind === 'number') {
        var cleanVal = String(ans.value == null ? '' : ans.value).trim();
        if (!cleanVal || (f.kind === 'number' && !/^-?[0-9]+(?:[.][0-9]+)?$/.test(cleanVal))) {
          if (f.required && !unanswerableReason) {
            unanswerableReason = 'قيمة غير صالحة للحقل: ' + f.label.slice(0, 80);
            failedQuestionLabel = f.label.slice(0, 100);
          }
          continue;
        }
        var checkText = kind === 'linkedin' || /notice period|(?:مدة|فترة) ال[اإ]شعار/i.test(f.label);
        if (checkText && Number(el.dataset.saiTextTries || 0) >= 2) {
          if (f.required && !unanswerableReason) {
            failedQuestionLabel = f.label.slice(0, 100);
            unanswerableReason = failedQuestionLabel + ' — ' + (extractFieldErrorText(el) || 'لم يقبل الحقل الإجابة بعد محاولتين');
          }
          continue;
        }
        if (checkText) el.dataset.saiTextTries = String(Number(el.dataset.saiTextTries || 0) + 1);
        if (el.isContentEditable) {
          await scrollInsideModalSafely(el);
          el.textContent = cleanVal;
          el.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
          await humanFillInput(el, cleanVal);
        }
        el.dataset.saiFilled = '1';
        filledCount += 1;
        await paceBetweenQuestions();
        continue;
      }

      if (f.kind === 'radio') {
        var targetRadio = normalize(ans.value).toLowerCase();
        var taggedRadios = deepAll('[data-sai-radio-group="' + f.id.replace(/"/g, '\\\\"') + '"]', container || document);
        var radios = taggedRadios.length > 0 ? taggedRadios : Array.prototype.slice.call(el.querySelectorAll('input[type="radio"]'));
        var toggleBtns = deepAll('[data-sai-toggle-group="' + f.id.replace(/"/g, '\\\\"') + '"]', container || document);
        var taggedAria = deepAll('[data-sai-aria-radio-group="' + f.id.replace(/"/g, '\\\\"') + '"]', container || document);
        var ariaRadios = taggedAria.length > 0 ? taggedAria : ((radios.length === 0 && toggleBtns.length === 0) ? Array.prototype.slice.call(el.querySelectorAll('[role="radio"]')) : []);
        var chosen = uniqueOption(radios, function(radio) {
          return labelForControl(el, radio) || radio.value;
        }, targetRadio);
        if (chosen) {
          var assocLabel = null;
          if (chosen.id) {
            try {
              var escRadioId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(chosen.id) : chosen.id.replace(/"/g, '\\\\"');
              var chosenRoot = chosen.getRootNode ? chosen.getRootNode() : document;
              assocLabel = (chosenRoot && chosenRoot.querySelector ? chosenRoot.querySelector('label[for="' + escRadioId + '"]') : null) ||
                el.querySelector('label[for="' + escRadioId + '"]') ||
                document.querySelector('label[for="' + escRadioId + '"]');
            } catch (e) {}
          }
          if (!assocLabel && chosen.closest) assocLabel = chosen.closest('label');
          var optContainer = chosen.closest && chosen.closest('[data-test-text-selectable-option], .fb-text-selectable__option');
          // Tap the radio circle element itself FIRST when visible so frameworks that bind directly to <input type="radio"> register it immediately
          var primaryTapTarget = isVisible(chosen)
            ? chosen
            : ((assocLabel && isVisible(assocLabel))
              ? assocLabel
              : ((optContainer && isVisible(optContainer)) ? optContainer : (chosen.parentElement || chosen)));
          await humanTap(primaryTapTarget);
          await sleep(140);
          if (!chosen.checked && assocLabel && primaryTapTarget !== assocLabel) {
            if (isVisible(assocLabel)) {
              await humanTap(assocLabel);
              await sleep(120);
            } else {
              try { assocLabel.click(); } catch (e) {}
              await sleep(100);
            }
          }
          if (!chosen.checked && optContainer && isVisible(optContainer) && primaryTapTarget !== optContainer) {
            await humanTap(optContainer);
            await sleep(100);
          }
          if (!chosen.checked) {
            // React/Ember controlled radio fallback using native prototype setter + click/input/change
            try {
              var chkDesc = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'checked');
              if (chkDesc && chkDesc.set) chkDesc.set.call(chosen, true);
              else chosen.checked = true;
            } catch (e) { chosen.checked = true; }
            try { chosen.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); } catch (e) {}
            try { chosen.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
            try { chosen.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
            if (assocLabel && !chosen.checked) {
              try { assocLabel.click(); } catch (e) {}
            }
          }
          el.dataset.saiFilled = '1';
          filledCount += 1;
          await paceBetweenQuestions();
        } else if (toggleBtns.length > 0) {
          var chosenToggle = uniqueOption(toggleBtns, function(btn) {
            return cleanLabel(btn.innerText || btn.textContent || '');
          }, targetRadio);
          if (chosenToggle) {
            await humanTap(chosenToggle);
            el.dataset.saiFilled = '1';
            filledCount += 1;
            await paceBetweenQuestions();
          } else if (f.required && !unanswerableReason) {
            unanswerableReason = 'لم يتطابق خيار السؤال: ' + f.label.slice(0, 80);
            failedQuestionLabel = f.label.slice(0, 100);
          }
        } else if (ariaRadios.length > 0) {
          var chosenAria = uniqueOption(ariaRadios, function(btn) {
            return btn.innerText || btn.getAttribute('aria-label') || '';
          }, targetRadio);
          if (chosenAria) {
            await humanTap(chosenAria);
            el.dataset.saiFilled = '1';
            filledCount += 1;
            await paceBetweenQuestions();
          } else if (f.required && !unanswerableReason) {
            unanswerableReason = 'لم يتطابق خيار السؤال: ' + f.label.slice(0, 80);
            failedQuestionLabel = f.label.slice(0, 100);
          }
        } else if (f.required && !unanswerableReason) {
          unanswerableReason = 'لم يتطابق خيار السؤال: ' + f.label.slice(0, 80);
          failedQuestionLabel = f.label.slice(0, 100);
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
          await paceBetweenQuestions();
        }
      }
    }

    return {
      filledCount: filledCount,
      unanswerableReason: missingReasons.length ? [unanswerableReason].concat(missingReasons).join(' • ') : unanswerableReason,
      failedQuestionLabel: failedQuestionLabel
    };
  }
`;

/**
 * Injected into LinkedIn Jobs search results page (Mobile Web + Desktop Web).
 * Polls until SPA cards finish rendering, scrolls lightly to load cards, and extracts
 * jobs across 3 resilient layers.
 */
export function buildExtractJobsScript(
  fallbackCity: string,
  easyApplyOnly = true,
  offset = 0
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
    return /^(التقدم السهل|التقديم السهل|التقديم السريع|التقدم السريع|تقديم سريع|تقدم سريع|التقديم الفوري|تقديم فوري|easy apply|quick apply|instant apply|تم التقدم|تم التقديم|تم [إا]رسال السيرة الذاتية|applied|مروّج|مروج|promoted|جديد|new|منذ\\s|\\d+\\s*(d|w|h|m|mo|day|week|hour|month)|جارٍ|جاري|actively reviewing|be an early applicant|كن من أوائل|توصيل سريع|×|x)$/i.test(line)
      || /التقدم السهل|التقديم السهل|التقديم السريع|التقدم السريع|التقديم الفوري|easy apply|quick apply|instant apply|مراجعة المتقدمين|actively reviewing|منذ\\s+\\d|ago$/i.test(line);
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
    var alreadyApplied = /تم التقدم|تم التقديم|تم [إا]رسال السيرة الذاتية|\\bapplied\\b/i.test(rawText);
    var isEasyApply = /التقدم السهل|التقديم السهل|تقدم سهل|التقديم السريع|التقدم السريع|تقديم سريع|تقدم سريع|التقديم الفوري|تقديم فوري|easy apply|quick apply|instant apply/i.test(rawText);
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

    var org = container && container.querySelector && container.querySelector('.job-card-container__primary-description, .artdeco-entity-lockup__subtitle, .job-card-container__company-name, a[href*="/company/"]');
    var named = normalize(org && org.innerText || '');
    var company = named && named.length <= 90 && named !== title ? named : 'شركة على لنكد إن';
    for (var i = 0; company === 'شركة على لنكد إن' && i < meaningful.length; i++) {
      var cleanedLine = cleanJobTitle(meaningful[i]);
      if (cleanedLine && cleanedLine !== title && cleanedLine !== fallbackCity && cleanedLine.length <= 80 && !/^(Riyadh|الرياض|Saudi Arabia|السعودية)(?:$|[,، ])/i.test(cleanedLine)) {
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
      try {
        if (!document.querySelector('[role="dialog"], .jobs-easy-apply-modal')) {
          window.scrollBy(0, 420);
        }
      } catch (e) {}
    }
    await sleep(650);
  }

  if (EASY_APPLY_ONLY && found.length > 0) {
    var easyOnlyList = found.filter(function(j) { return j.isEasyApply; });
    if (easyOnlyList.length > 0) {
      found = easyOnlyList;
    }
  }

  try {
    if (!document.querySelector('[role="dialog"], .jobs-easy-apply-modal')) {
      window.scrollTo(0, 0);
    }
  } catch (e) {}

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
    ownProfile: (function(){
      var links=Array.from(document.querySelectorAll('nav a[href*="/in/"], header a[href*="/in/"], .global-nav__me a[href*="/in/"]')).filter(function(a){
        return /^(?:view my profile|my profile|عرض ملفي الشخصي|ملفي الشخصي)$/i.test(normalize(a.getAttribute('aria-label') || a.innerText));
      });
      return links.length === 1 ? links[0].href : '';
    })(),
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
  smartFilter?: boolean;
  manualTapToAvoidCaptcha?: boolean; // Ignored during autonomous runs.
  includeExternalJobs?: boolean;
  excludedKeywords: string[];
  city?: string;
  knownTitle?: string;
  knownCompany?: string;
  runId: string;
}): string {
  const dryRunLiteral = JSON.stringify(Boolean(options.dryRun));
  const aiEnabledLiteral = JSON.stringify(Boolean(options.aiFormAgentEnabled));
  const allowExternalLiteral = JSON.stringify(Boolean(options.includeExternalJobs));
  const excludedLiteral = JSON.stringify(options.excludedKeywords);
  const knownTitleLiteral = JSON.stringify(options.knownTitle || '');
  const knownCompanyLiteral = JSON.stringify(options.knownCompany || '');

  return `(async function() {
  var DRY_RUN = ${dryRunLiteral};
  var AI_ENABLED = ${aiEnabledLiteral};
  var ALLOW_EXTERNAL = ${allowExternalLiteral};
  var EXCLUDED = ${excludedLiteral};
  var SAI_CITY = ${JSON.stringify(options.city||"Riyadh")};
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

  function isInsideJobListCard(el) {
    if (!el || !el.closest) return false;
    if (el.closest('[componentkey^="job-card-component-ref-"], [data-occludable-job-id], li[data-job-id], [role="listitem"][data-job-id]')) {
      return true;
    }
    // Only treat [data-job-id] as a card when nested inside a list/aside (NEVER reject main job detail header!)
    var jobIdHost = el.closest('[data-job-id]');
    if (jobIdHost && (jobIdHost.closest('ul, ol, aside') || jobIdHost.getAttribute('role') === 'listitem')) {
      return true;
    }
    return false;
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
      // Never treat a job card in a list as the active Apply button
      if (scope === document && isInsideJobListCard(el)) continue;
      if (scope === document && (isFilterChip(el) || el.closest('[role="radiogroup"]') || el.getAttribute('role') === 'radio')) continue;
      var label = cleanLabel(el.getAttribute('aria-label') || '');
      var text = cleanLabel(el.innerText || el.textContent || el.value || '');
      if ((label.length <= 140 && pattern.test(label)) || (text.length <= 100 && pattern.test(text))) {
        return el;
      }
    }
    return null;
  }

  function findEasyApply() {
    var easyRe = /easy apply|quick apply|1-click apply|instant apply|fast apply|التقدم السهل|التقديم السهل|تقدم سهل|تقديم سهل|التقديم السريع|التقدم السريع|تقديم سريع|تقدم سريع|التقديم الفوري|التقدم الفوري|تقديم فوري|تقدم فوري|تقدم بسهولة|تقديم بسهولة/i;

    // 1. Direct LinkedIn SDUI / Easy Apply / Quick Apply links
    var links = deepAll('a[href*="openSDUIApplyFlow"], a[href*="/apply/"][href*="/jobs/view/"]').filter(function(a) {
      if (!isVisible(a) || isInsideJobListCard(a)) return false;
      var href = String(a.getAttribute('href') || a.href || '');
      var label = cleanLabel(a.getAttribute('aria-label') || '');
      var text = cleanLabel(a.innerText || a.textContent || '');
      // Never treat external/offsite apply links ("التقدم ↗" / openOffsiteApply) as Easy Apply
      if (/offsite|external/i.test(href) && !easyRe.test(label) && !easyRe.test(text)) return false;
      if (easyRe.test(label) || easyRe.test(text)) return true;
      if (a.getAttribute('target') === '_blank') return false;
      if (/openSDUIApplyFlow/i.test(href) && !/^(التقدم|تقدم|apply|apply now)$/i.test(text)) return true;
      return false;
    });
    if (links.length) return links[0];

    // 2. LinkedIn dedicated Easy Apply / Quick Apply button classes & data hooks (works inside role="toolbar" and main [data-job-id]!)
    var dedicated = deepAll('button.jobs-apply-button, [data-live-test-job-apply-button], [id*="jobs-apply-button" i], button[aria-label*="Easy Apply" i], button[aria-label*="Quick Apply" i], button[aria-label*="التقديم السريع"], button[aria-label*="التقدم السريع"], button[aria-label*="التقدم السهل"], button[aria-label*="التقديم السهل"]').filter(function(el) {
      if (!isVisible(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
      if (isInsideJobListCard(el) || isFilterChip(el)) return false;
      var label = cleanLabel(el.getAttribute('aria-label') || '');
      var text = cleanLabel(el.innerText || el.textContent || '');
      return easyRe.test(label) || easyRe.test(text);
    });
    if (dedicated.length) return dedicated[0];

    // 3. Broad button/link match across document (allows text up to 120 chars & role="toolbar" action bars)
    return findActionElement(document, easyRe, true);
  }

  function findExternalApply() {
    var easyRe = /easy apply|quick apply|1-click apply|instant apply|fast apply|التقدم السهل|التقديم السهل|تقدم سهل|تقديم سهل|التقديم السريع|التقدم السريع|تقديم سريع|تقدم سريع|التقديم الفوري|التقدم الفوري|تقديم فوري|تقدم فوري|تقدم بسهولة|تقديم بسهولة/i;
    var extLinks = deepAll('a[href*="offsite" i], a[href*="externalApply" i], a[href*="openOffsiteApply" i]').filter(function(a) {
      if (!isVisible(a)) return false;
      if (isInsideJobListCard(a) || a.closest('nav, footer')) return false;
      var txt = cleanLabel((a.getAttribute('aria-label') || '') + ' ' + (a.innerText || a.textContent || ''));
      return !easyRe.test(txt);
    });
    if (extLinks.length) return extLinks[0];

    var candidates = deepAll('button, a, [role="button"]', document);
    for (var i = 0; i < candidates.length; i++) {
      var el = candidates[i];
      if (!isVisible(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
      if (isInsideJobListCard(el) || el.closest('nav, footer, [role="tablist"], [role="menubar"]')) continue;
      if (isFilterChip(el)) continue;
      var label = cleanLabel(el.getAttribute('aria-label') || '').replace(/[\\u2190-\\u21FF\\u2B00-\\u2BFF↗↘→←]/g, '').trim();
      var text = cleanLabel(el.innerText || el.textContent || '').replace(/[\\u2190-\\u21FF\\u2B00-\\u2BFF↗↘→←]/g, '').trim();
      if (easyRe.test(label) || easyRe.test(text)) continue;
      if (text.length <= 45 && /^(apply|apply now|apply externally|تقدم|تقدم الآن|تقدم الان|التقدم|التقديم|التقدم الآن|التقدم الان|التقديم الآن|التقديم الان)$/i.test(text)) {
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
    var nextPattern = /submit|إرسال|(?:تقديم|[إا]رسال)\\s+(?:ال)?[اإ]ستمارة|تقديم الطلب|review|مراجعة|next|التالي|متابعة|continue/i;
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
    return deepAll('span, p, div, h2, h3, a, button').some(function(el) {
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
      return t.length < 60 && /^(تم التقدم|تم التقديم|تم [إا]رسال السيرة الذاتية|تقدمت لهذه الوظيفة|applied( \\d|$| on)|application (submitted|sent))/i.test(t);
    });
  }

  function findVisibleValidationAlert(container) {
    if (!container) return null;
    var cityControls = deepAll('input:not([type="hidden"])', container).filter(isVisible);
    for (var c = 0; c < cityControls.length; c++) {
      var city = cityControls[c];
      if (profileKind(labelForControl(container, city)) === 'location' && invalidLocation(city)) {
        return locationError(city);
      }
    }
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

    await sleep(400);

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

    if (${JSON.stringify(Boolean(options.smartFilter))} && !alreadyOpen) {
      var description=document.querySelector('.jobs-description__content, .jobs-box__html-content, #job-details, [data-testid="job-description"], .show-more-less-html__markup, [class*="job-description"]');
      var excerpt=(description && description.innerText) || '';
      if(!excerpt) {
        var main=document.querySelector('main') || document.body;
        excerpt=(main.innerText.split(/about the job|job description|وصف الوظيفة|نبذة عن الوظيفة|عن هذه الوظيفة/i)[1] || '');
      }
      var mismatch=await askApp({type:'SCREEN_JOB',title:KNOWN_TITLE || headingTitle,description:excerpt.trim().slice(0,500)});
      if(scriptExpired()) return;
      if(mismatch) {post({type:'JOB_SKIPPED',reason:'فلتر الوظيفة — '+mismatch,resolvedJobId:resolvedJobId}); return;}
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
            reason: 'تقديم خارجي عبر موقع الشركة — فعّل «التقديم التلقائي على الوظائف الخارجية» من الإعدادات',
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
    var easySubmitPattern = /submit application|submit for apply|submit my application|submit & apply|submit and apply|submit registration|complete registration|confirm registration|complete application|confirm application|register & apply|save & submit|submit form|send application|إرسال الطلب|ارسال الطلب|إرسال طلب التوظيف|إرسال طلب|ارسال طلب|(?:تقديم|[إا]رسال)\\s+(?:ال)?[اإ]ستمارة|تقديم الطلب|تقديم طلب|إرسال التقديم|تأكيد وإرسال|تاكيد وارسال|تأكيد التسجيل|تاكيد التسجيل|إتمام التسجيل|اتمام التسجيل|تسجيل الطلب|حفظ وإرسال|تأكيد التقديم|إتمام التقديم|تأكيد الطلب|إنهاء التقديم|^إرسال$|^ارسال$|^تقديم$|^تسجيل$|^submit$|^finish$/i;
    var easyNextPattern = /review your application|review|مراجعة الطلب|مراجعة|continue to next step|continue|next|التالي|متابعة/i;
    var easyConfirmPattern = /تم (?:تقديم|[إا]رسال) (?:ال)?[اإ]ستمار(?:ة|تك)|تم إرسال طلبك|تم ارسال طلبك|تم إرسال الطلب|تم ارسال الطلب|تم التقدم للوظيفة|تم التقديم بنجاح|application (was )?sent|application submitted|your application was sent|thanks for applying|thank you for applying/i;

    async function findEasySubmitButton(scope) {
      var btn = findActionElement(scope, easySubmitPattern, false) ||
        findActionElement(scope, easySubmitPattern, true) ||
        findActionElement(document, /submit application|submit for apply|submit registration|إرسال الطلب|ارسال الطلب|(?:تقديم|[إا]رسال)\\s+(?:ال)?[اإ]ستمارة|تقديم الطلب|تأكيد التسجيل|إتمام التقديم/i, true);
      if (btn) return btn;
      // Scroll ONLY the modal's internal scrollable container instantaneously (NEVER window.scrollTo when Easy Apply modal is open!)
      var activeModal = getOpenEasyApplyModal();
      if (activeModal) {
        var modalScrollBox = findScrollableModalContainer(scope || activeModal, activeModal);
        try {
          if (modalScrollBox && modalScrollBox.scrollHeight > modalScrollBox.clientHeight + 10) {
            modalScrollBox.scrollTop = modalScrollBox.scrollHeight;
            await sleep(150);
          }
        } catch (e) {}
      } else {
        try { if (scope && scope.scrollHeight > scope.clientHeight + 20) scope.scrollTop = scope.scrollHeight; } catch (e) {}
        await sleep(150);
      }
      btn = findActionElement(scope, easySubmitPattern, false) ||
        findActionElement(scope, easySubmitPattern, true) ||
        findActionElement(document, /submit application|submit for apply|submit registration|إرسال الطلب|ارسال الطلب|(?:تقديم|[إا]رسال)\\s+(?:ال)?[اإ]ستمارة|تقديم الطلب|تأكيد التسجيل|إتمام التقديم/i, true);
      if (btn) return btn;
      // If a matching Submit button exists but is momentarily disabled right after last field blur, blur active element and wait up to 1.2s
      var allBtns = deepAll('button, [role="button"], input[type="submit"]', scope || document);
      var maybeDisabled = allBtns.find(function(b) {
        if (!isVisible(b)) return false;
        var bt = cleanLabel((b.getAttribute('aria-label') || '') + ' ' + (b.innerText || b.textContent || b.value || ''));
        return easySubmitPattern.test(bt);
      });
      if (maybeDisabled) {
        try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) {}
        for (var dw = 0; dw < 4; dw++) {
          await sleep(300);
          if (!maybeDisabled.disabled && maybeDisabled.getAttribute('aria-disabled') !== 'true') {
            return maybeDisabled;
          }
        }
      }
      return null;
    }

    for (var step = 1; step <= 14; step++) {
      post({ type: 'SCRIPT_HEARTBEAT' });
      var stepSec = detectSecurityIssue();
      if (stepSec) {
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
          type: 'JOB_MANUAL_REQUIRED',
          reason: 'اختفت نافذة التقديم قبل تأكيد الإرسال',
          resolvedJobId: resolvedJobId
        });
        return;
      }

      // Reset modal scroll to top on every new step + verify modal did not turn visually blank on WKWebView
      if (step > 1) {
        var stepModalCheck = await resetModalScrollAndCheckBlank(container);
        if (stepModalCheck.blank) {
          // A one-button review step can be shorter than the blank-screen height threshold.
          // Keep the full paint recovery, then confirm the live button is actually on screen.
          var liveReview = getActiveApplyContainer();
          var reviewButton = liveReview && findActionElement(liveReview, easySubmitPattern, false);
          if (reviewButton && isVisible(reviewButton) && !reviewButton.disabled &&
              liveReview.getBoundingClientRect().height < 40) {
            var box = reviewButton.getBoundingClientRect();
            var hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
            if (hit && (hit === reviewButton || reviewButton.contains(hit))) {
              container = liveReview;
              stepModalCheck = { blank: false };
            }
          }
        }
        if (stepModalCheck.blank) {
          post({
            type: 'JOB_MANUAL_REQUIRED',
            reason: 'ظهرت شاشة بيضاء داخل نافذة التقديم السريع في الخطوة ' + step + '',
            resolvedJobId: resolvedJobId
          });
          return;
        }
      }

      rejectMissingOtp(container);

      // 1. Scan unanswered questions in this step (including standalone Yes/No radios & toggles)
      var unansweredFields = scanUnansweredFields(container, false);
      dbg('form.step', { step: step, fields: unansweredFields.map(function(f) { return f.kind + ':' + f.label.slice(0, 40); }) });
      var stepUnanswerable = null;
      var stepFailedQuestion = null;
      if (unansweredFields.length > 0) {
        if (!AI_ENABLED && !unansweredFields.some(isProfileField)) {
          post({
            type: 'JOB_MANUAL_REQUIRED',
            reason: 'تعذر إكمال التقديم: ' + unansweredFields[0].label.slice(0, 80),
            questionLabel: unansweredFields[0].label.slice(0, 100),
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
        stepUnanswerable = appliedRes.unanswerableReason || null;
        stepFailedQuestion = appliedRes.failedQuestionLabel || null;
        if (agentResp.errorNote && !stepUnanswerable && scanUnansweredFields(container, false).length > 0) {
          stepUnanswerable = agentResp.errorNote;
        }
        await humanPause(300, 500);

        // If some fields filled and an unanswerable remained, re-scan once to verify if anything genuinely required is still blank
        if (stepUnanswerable) {
          var stillEmpty = scanUnansweredFields(container, false);
          if (stillEmpty.length === 0) {
            stepUnanswerable = null;
            stepFailedQuestion = null;
          } else if (!stepFailedQuestion) {
            stepFailedQuestion = stillEmpty[0].label.slice(0, 100);
          }
        }
      }

      // 2. Always check for final Submit button BEFORE deciding to leave — NEVER move on without pressing Submit when ready!
      var submitBtn = await findEasySubmitButton(container);
      if (submitBtn) {
        if (stepUnanswerable && scanUnansweredFields(container, false).length > 0) {
          post({
            type: 'JOB_MANUAL_REQUIRED',
            reason: 'تعذر استكمال الحقول قبل الإرسال: ' + stepUnanswerable,
            questionLabel: stepFailedQuestion || undefined,
            resolvedJobId: resolvedJobId
          });
          return;
        }

        var invalidControl = deepAll('input:invalid, select:invalid, textarea:invalid, [aria-invalid="true"]', container).filter(isVisible)[0];
        if (invalidControl) {
          post({ type: 'JOB_FAILED', errorCode: 'INVALID_FIELD', resolvedJobId: resolvedJobId,
            questionLabel: labelForControl(container, invalidControl),
            reason: extractFieldErrorText(invalidControl) || invalidControl.validationMessage || 'رفض النموذج قيمة الحقل' });
          return;
        }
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
        var submitClicked = false;
        for (var submitTry = 1; submitTry <= 1; submitTry++) {
          var liveContainer = getActiveApplyContainer();
          if (!liveContainer) break;
          var activeSubmit = await findEasySubmitButton(liveContainer);
          if (!activeSubmit) break;
          post({ type: 'SCRIPT_PROGRESS', message: 'جاري الضغط على زر إرسال الطلب (Submit)...' });
          await humanPause(550, 950);
          if (!activeSubmit.isConnected || activeSubmit.disabled || activeSubmit.getAttribute('aria-disabled') === 'true' || !isVisible(activeSubmit)) {
            var freshScope = getActiveApplyContainer();
            activeSubmit = freshScope && await findEasySubmitButton(freshScope);
            if (!activeSubmit) break;
          }
          rejectMissingOtp(document);
          if (scriptExpired() || window.__SAI_SUBMITTED_RUN__ === RUN_ID) return;
          window.__SAI_SUBMITTED_RUN__ = RUN_ID;
          dbg('submit.click', { attempt: submitTry });
          await humanTap(activeSubmit);
          submitClicked = true;
          await sleep(800 + Math.random() * 400);
          if (detectCaptcha()) {
            window.ReactNativeWebView.postMessage(JSON.stringify({
              type: 'CAPTCHA_DETECTED',
              url: location.href,
              timestamp: Date.now()
            }));
            return;
          }

          for (var confirmWait = 0; confirmWait < 30; confirmWait++) {
            await sleep(500);
            rejectMissingOtp(document);
            if (confirmWait % 6 === 0) post({ type: 'SCRIPT_HEARTBEAT' });
            var afterSec = detectSecurityIssue();
            if (afterSec) {
              post({ type: 'SECURITY_STOP', reason: afterSec });
              return;
            }
            var bodyNow = cleanLabel(deepText(document.body));
            if (easyConfirmPattern.test(bodyNow) || findAppliedMarker()) {
              confirmed = true;
              break;
            }
          }
        }

        dbg('submit.confirm', { clicked: submitClicked, confirmed: confirmed });
        if (!submitClicked || !confirmed) {
          post({
            type: 'JOB_MANUAL_REQUIRED',
            reason: 'لم يظهر تأكيد الإرسال بعد الضغط على زر التقديم',
            resolvedJobId: resolvedJobId
          });
          return;
        }
        await dismissModalSafely();
        post({
          type: 'JOB_APPLIED',
          reason: aiAnswersUsedCount > 0
            ? ('تم التقديم بنجاح (أجاب الوكيل الذكي على ' + aiAnswersUsedCount + ' أسئلة من سيرتك)')
            : 'تم التقديم بنجاح بسيرتك المحفوظة في لنكد إن بدون أي تعديل',
          resolvedJobId: resolvedJobId
        });
        return;
      }

      // Report the blocked step so the runner can close it and continue.
      if (stepUnanswerable && scanUnansweredFields(container, false).length > 0) {
        post({
          type: 'JOB_MANUAL_REQUIRED',
          reason: 'تعذر إكمال التقديم: ' + stepUnanswerable,
          questionLabel: stepFailedQuestion || undefined,
          resolvedJobId: resolvedJobId
        });
        return;
      }

      // 3. Advance to Review / Next / Continue step
      var nextBtn = findActionElement(container, easyNextPattern, false) ||
        findActionElement(container, easyNextPattern, true);
      if (!nextBtn) {
        // Re-check Submit after scrolling the modal.
        var lateSubmit = await findEasySubmitButton(container);
        if (lateSubmit) continue;
        post({
          type: 'JOB_MANUAL_REQUIRED',
          reason: 'تعذر إكمال التقديم: خطوة غير قياسية داخل نموذج التقديم',
          resolvedJobId: resolvedJobId
        });
        return;
      }

      post({ type: 'SCRIPT_PROGRESS', message: 'الخطوة ' + step + ': جاري الانتقال للتالي / المراجعة...' });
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
      await humanPause(600, 1000);

      // If LinkedIn surfaced a validation error, OTP, or missed Yes/No radio, solve it before moving on!
      var updatedContainer = getActiveApplyContainer();
      for (var aw = 0; aw < 20; aw++) {
        if (updatedContainer && (findVisibleValidationAlert(updatedContainer) ||
          normalize(updatedContainer.innerText) !== beforeFingerprint ||
          findActionElement(updatedContainer, easySubmitPattern, false))) break;
        await sleep(300);
        updatedContainer = getActiveApplyContainer();
      }
      if (updatedContainer) {
        rejectMissingOtp(updatedContainer);
        var alertMsg = findVisibleValidationAlert(updatedContainer);
        if (alertMsg) {
          var retryFields = scanUnansweredFields(updatedContainer, true).filter(function(f) {
            return AI_ENABLED || isProfileField(f);
          });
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
            if (retryApplied.filledCount > 0) {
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
                await humanPause(600, 1000);
              }
            }
          }
        }

        var finalContainer = getActiveApplyContainer();
        if (finalContainer) {
          // If Submit button is now visible on this step (e.g. Review step), proceed immediately to press Submit!
          if (await findEasySubmitButton(finalContainer)) {
            continue;
          }
          rejectMissingOtp(finalContainer);
          var stillAlert = findVisibleValidationAlert(finalContainer);
          var afterFingerprint = normalize(finalContainer.innerText || '');
          if (stillAlert || afterFingerprint === beforeFingerprint) {
            post({
              type: 'JOB_MANUAL_REQUIRED',
              reason: 'تعذر إكمال التقديم: ' + (stillAlert || 'توقف النموذج عند سؤال لم يقبل الإجابة'),
              questionLabel: stillAlert || undefined,
              resolvedJobId: resolvedJobId
            });
            return;
          }
        }
      }
    }

    // Never close/discard the filled modal if max steps reached
    post({
      type: 'JOB_MANUAL_REQUIRED',
      reason: 'تعذر إكمال التقديم: النموذج أطول من الخطوات القياسية',
      resolvedJobId: resolvedJobId
    });
  } catch (err) {
    if (err && err.message === 'SAI_ABORTED') return;
    dbg('process.error', { message: String((err && err.message) || err), stack: String((err && err.stack) || '').slice(0, 300) });
    post({
      type: 'JOB_MANUAL_REQUIRED',
      reason: 'خطأ داخل النموذج: ' + (err && err.message ? err.message : 'خطأ غير متوقع'),
      resolvedJobId: resolvedJobId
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
export function buildFillCurrentPageFormScript(city='Riyadh'): string {
  return `(async function() {
  var RUN_ID;
  var SAI_CITY = ${JSON.stringify(typeof city==='string'?city:'Riyadh')};
  var AI_ENABLED = true;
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
  city?: string;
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
  var SAI_CITY = ${JSON.stringify(options.city||"Riyadh")};
  var KNOWN_TITLE = ${knownTitleLiteral};
  var KNOWN_COMPANY = ${knownCompanyLiteral};
  var RESOLVED_JOB_ID = ${resolvedJobIdLiteral} || undefined;
  var RUN_ID = ${runIdLiteral};

  var previousPage = window.__SAI_PAGE__;
  if (previousPage && previousPage.id === RUN_ID && previousPage.url === location.href) return;
  externalPage = window.__SAI_PAGE__ = { id: RUN_ID, url: location.href };
  window.__SAI_RUN__ = RUN_ID;
  window.__SAI_ABORT__ = false;

  ${SHARED_FORM_DOM_HELPERS}

  var rawPost = post;
  post = function(payload) {
    if (scriptExpired()) return;
    payload.runId = RUN_ID;
    rawPost(payload);
  };
  var heartbeat = setInterval(function() { post({ type: 'SCRIPT_HEARTBEAT' }); }, 3000);
  dbg('external.start', { host: location.hostname, path: location.pathname.slice(0, 80) });

  ${ENGINE_RUNTIME}
  dbg('external.engine',{name:engine.name});
  function findExtButton(root, pattern, includeLinks, allowRegister) {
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
      if (/^(sign in|log in|login|create account|تسجيل الدخول|إنشاء حساب|انشاء حساب|بحث|search|back|cancel|رجوع|إلغاء|الغاء)$/i.test(text)) continue;
      if (!allowRegister && /^(register|تسجيل)$/i.test(text)) continue;
      if ((label.length <= 130 && pattern.test(label)) || (text.length <= 80 && pattern.test(text))) {
        return el;
      }
    }
    return null;
  }

  function pickBestFormContainer() {
    var dialogs = deepAll('dialog[open], [role="dialog"], [aria-modal="true"]').filter(isVisible);
    for (var d = 0; d < dialogs.length; d++) {
      if (dialogs[d].querySelector('input:not([type="hidden"]), select, textarea, [role="combobox"], [role="radio"]')) {
        return dialogs[d];
      }
    }
    var specific=engine.scope();
    if(specific && specific.querySelector('input:not([type=hidden]),textarea,select,button[type=submit]')) return specific;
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
    if (bestForm && (bestScore >= 2 || findExtButton(bestForm, extNextExactRe, true) ||
        findExtButton(bestForm, extSubmitExactRe, true))) return bestForm;
    return document.querySelector('main') || document.body;
  }

  var extFinalRe = /^(submit|submit application|submit my application|submit form|send application|finish application|complete application|إرسال الطلب|ارسال الطلب|(?:تقديم|[إا]رسال)\\s+(?:ال)?[اإ]ستمارة|تقديم الطلب|إرسال|ارسال|تأكيد وإرسال)$/i;

  function findNext(scope) {
    var own = engine.next(scope) || findExtButton(scope, extNextExactRe, true, false);
    if (own) return own;
    var outside = findExtButton(document, extNextExactRe, false, false);
    if (!outside || outside.closest('nav, [aria-roledescription="carousel"], [class*="carousel" i]')) return null;
    if (outside.form && scope.tagName === 'FORM' && outside.form !== scope) return null;
    return outside;
  }

  function hasApplicationUI(scope) {
    var inputs = deepAll('input:not([type="hidden"]):not([type="search"]):not([type="button"]):not([type="submit"]), textarea, select, [role="combobox"]', scope)
      .filter(function(el) { return isVisible(el) && !el.closest('[role="search"], nav, footer'); });
    if (inputs.length || findExtButton(scope, extFinalRe, false)) return true;
    return Boolean(findNext(scope) && (scope.tagName === 'FORM' || scope.getAttribute('role') === 'dialog'));
  }

  function externalFingerprint(scope) {
    var title = deepAll('h1, h2, h3, legend, [aria-current="step"]', scope).filter(isVisible)
      .map(function(node) { return cleanLabel(node.innerText).slice(0, 60); }).slice(0, 3).join('|');
    return (title + '|' + deepAll('input:not([type="hidden"]), select, textarea, button, [role="combobox"], [role="button"]', scope)
      .filter(isVisible).map(function(node) {
        return [node.tagName, node.type, node.name, labelForControl(scope, node) || node.innerText || ''].join(':');
      }).join('|')).slice(0, 1200);
  }

  function currentValidation(scope) {
    var siteError=engine.error(scope);
    if(siteError) return siteError;
    var items = deepAll('[aria-invalid="true"], [role="alert"], .field-error, .invalid-feedback, input:invalid, select:invalid, textarea:invalid', scope).filter(isVisible);
    for (var i = 0; i < items.length; i++) {
      var node = items[i];
      if(ignoreControl(node)) continue;
      if (node.matches('input, select, textarea')) {
        var label = labelForControl(scope, node);
        var detail = node.validationMessage || extractFieldErrorText(node) || '';
        return cleanLabel([label, detail].filter(Boolean).join(' — ')).slice(0, 160) || 'رفض الموقع قيمة حقل إلزامي';
      }
      var message = cleanLabel(node.innerText);
      if (message && /error|invalid|required|please enter|please select|مطلوب|خطأ|صالح|يرجى/i.test(message)) return message.slice(0, 160);
    }
    return '';
  }

  async function waitForExternalUI(allowLanding) {
    var deadline = Date.now() + 12000;
    do {
      var scope = pickBestFormContainer();
      if (hasApplicationUI(scope) || hasLoginWall() || hasSuccessConfirmation() || detectCaptcha()) return;
      if (allowLanding && findExtButton(document, extCtaExactRe, true)) return;
      rejectMissingOtp(document);
      await sleep(300);
    } while (Date.now() < deadline);
  }

  async function waitForExternalAction(previous, key) {
    var deadline = Date.now() + 9000;
    do {
      var scope = pickBestFormContainer();
      rejectMissingOtp(document);
      if (scope !== previous || externalFingerprint(scope) !== key || hasSuccessConfirmation() || detectCaptcha() || hasLoginWall()) return 'changed';
      if (findNext(scope) || findExtButton(scope, extSubmitExactRe, false, true) || findExtButton(document, extFinalRe, false)) return 'ready';
      await sleep(250);
    } while (Date.now() < deadline);
    return 'unavailable';
  }

  async function waitForChange(before, button) {
    var deadline = Date.now() + 12500;
    await sleep(450);
    do {
      rejectMissingOtp(document);
      var scope = pickBestFormContainer();
      if (hasSuccessConfirmation() || hasLoginWall() || detectCaptcha()) return 'changed';
      if (externalFingerprint(scope) !== before && hasApplicationUI(scope)) {
        await sleep(350);
        return 'changed';
      }
      var error = currentValidation(scope);
      if (error) {
        dbg('external.validation', { message: error });
        return 'validation';
      }
      await sleep(300);
    } while (Date.now() < deadline);
    if (!button.isConnected || button.disabled || button.getAttribute('aria-disabled') === 'true') return 'loading';
    return 'unchanged';
  }

  function hasLoginWall() {
    var pwInputs = deepAll('input[type="password"]', document).filter(isVisible);
    if (pwInputs.length === 0) return false;
    var allInputs = deepAll('input:not([type="hidden"]):not([type="password"]):not([type="checkbox"]):not([type="submit"]):not([type="button"]), textarea, select', document).filter(isVisible);
    return allInputs.length <= 4;
  }


  function skipFilePicker(f) {
    // Styled file pickers often hide the native control behind a visible label.
    if(f.disabled || f.closest('[inert]') || /honeypot|hp_field|bot[-_]?trap|do[-_ ]?not[-_ ]?fill/i.test([f.id,f.name,f.getAttribute('aria-label')].join(' '))) return true;
    return !isVisible(f) && !Array.from(f.labels||[]).some(isVisible) &&
      !isVisible(f.closest('label,.field,.form-group,[class*="upload" i],[class*="resume" i],fieldset') || f.parentElement);
  }
  var fileAttempts=new Map();
  async function attachResume(scope) {
    if (DRY_RUN || location.protocol!=='https:' || scriptExpired()) return '';
    var inputs=deepAll('input[type="file"]',scope).filter(function(f){
      if(skipFilePicker(f) || f.files.length || f.dataset.saiResume) return false;
      var wrap=f.closest('label,.field,.form-group,[class*="upload" i],[class*="resume" i],fieldset') || f.parentElement;

      var box=wrap && !wrap.matches('body,main,form') && wrap.querySelectorAll('input[type=file]').length===1 ? cleanLabel(wrap.innerText):'';
      if(/remove file|delete file|حذف الملف|[^\\s,.]+\\.pdf\\b/i.test(box)) return false;
      var direct=[f.name,f.id,f.getAttribute('aria-label'),Array.from(f.labels||[]).map(function(l){return l.innerText;}).join(' ')].join(' ');
      var label=direct+' '+box.slice(0,180);
      if(engine.resume(f)) { label+=' resume'; direct+=' resume'; }
      if(!isVisible(f) && !/r[eé]sum[eé]|cv|سير/i.test(direct) && !f.closest('[class*="resume" i], [class*="upload" i]')) return false;
      return /r[eé]sum[eé]|(?:^|[^a-z])cv(?:[^a-z]|$)|curriculum vitae|سير(?:ة|تك)\\s*(?:ال)?ذاتي/i.test(label)
        && !/cover.?letter|passport|certificate|photo|portfolio|transcript|identity|شهادة|صورة|جواز|خطاب/i.test(label)
        && (!f.accept || /pdf|application\\/\\*|\\*\\/\\*/i.test(f.accept));
    });
    if(inputs.length!==1) return '';
    var input=inputs[0],key=input.name||input.id||'resume';
    if(fileAttempts.has(key)) return fileAttempts.get(key);
    var problem='تعذر إرفاق السيرة في هذا الموقع';
    fileAttempts.set(key,problem);
    var data=await askApp({type:'RESUME_REQUEST'});
    if(!data) {
      problem='أضف ملف PDF واسم الموقع '+location.hostname+' إلى المواقع المسموح لها في الإعدادات';
      fileAttempts.set(key,problem);
      return problem;
    }
    if(scriptExpired() || !input.isConnected || input.files.length) return '';
    for(var attempt=0;attempt<2;attempt++) {
      if(scriptExpired() || !input.isConnected) break;
      try {
        var bytes=Uint8Array.from(atob(data),function(c){return c.charCodeAt(0);});
        var dt=new DataTransfer();
        dt.items.add(new File([bytes],'Resume.pdf',{type:'application/pdf'}));
        input.files=dt.files;
        if(!input.files.length) continue;
        input.dataset.saiResume='1';
        input.dispatchEvent(new Event('input',{bubbles:true}));
        input.dispatchEvent(new Event('change',{bubbles:true}));
        await sleep(900);
        var deadline=Date.now()+12000;
        var area=input.closest('label,.field,.form-group,[class*="upload" i],[class*="resume" i]') || input.parentElement;
        var busy='[aria-busy="true"],progress:not([value]),[role="progressbar"]:not([aria-valuenow="100"])';
        while(area && area.isConnected && Date.now()<deadline && area.querySelector(busy)) await sleep(350);
        var failure='';
        if (area && area.isConnected && area.querySelector(busy)) failure='لم يكتمل رفع السيرة في المهلة المحددة';
        if (area && /upload failed|file too large|unsupported file|فشل رفع|حجم الملف كبير/i.test(area.innerText)) failure='رفض الموقع رفع السيرة';
        if (input.isConnected && !input.files.length && !/remove file|resume[.]pdf|حذف الملف/i.test(area && area.innerText || '')) failure='لم يثبت إرفاق السيرة في النموذج';
        if (failure) {post({type:'JOB_FAILED',errorCode:'RESUME_UPLOAD',reason:failure});throw Error('SAI_ABORTED');}
        if(input.isConnected && input.getAttribute('aria-invalid')==='true') {post({type:'JOB_FAILED',errorCode:'RESUME_UPLOAD',reason:'رفض الموقع ملف السيرة الذاتية'});throw Error('SAI_ABORTED');}
        fileAttempts.set(key,'');
        post({type:'SCRIPT_PROGRESS',message:'أُرفق ملف السيرة في نموذج الشركة، جارٍ فحص الحقول'});
        return '';
      } catch(e) { if(e.message==='SAI_ABORTED') throw e; if(input.dataset.saiResume) break; }
    }
    return problem;
  }

  function hasRequiredEmptyFileUpload(scope) {
    var files = deepAll('input[type="file"]', scope || document);
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      if (skipFilePicker(f) || (f.files && f.files.length > 0)) continue;
      var wrap = f.closest('label, .field, .form-group, [class*="upload" i], [class*="resume" i], fieldset') || f.parentElement;
      var local = wrap && !wrap.matches('form,main,body') && wrap.querySelectorAll('input,textarea,select').length === 1;
      var wrapTxt = local ? normalize(wrap.innerText || wrap.textContent || '') : '';
      var linked = Array.from(f.labels || []).map(function(l) { return l.innerText || l.textContent; }).join(' ');
      var lbl = cleanLabel(linked || f.getAttribute('aria-label') || (local ? wrapTxt : ''));
      var mandatory = f.required || f.getAttribute('aria-required') === 'true';
      if (!mandatory && /optional|not required|اختياري|غير مطلوب/i.test(lbl)) continue;
      // A list of accepted file extensions is not an uploaded file.
      if (!mandatory && /remove file|delete file|حذف الملف|[^\\s,.]+\\.(pdf|docx?|rtf)\\b/i.test(wrapTxt)) continue;
      var req = mandatory || isControlRequired(f, lbl);
      var visibleContainer = isVisible(f) || isVisible(wrap) || Array.from(f.labels||[]).some(isVisible);
      if (req && visibleContainer) return true;
    }
    return false;
  }

  function hasSuccessConfirmation() {
    if(engine.confirmed()) return true;
    var txt = cleanLabel(deepText(document.body)).slice(0, 4000);
    if (/thank you for applying|thanks for applying|application (?:has been |was )?(?:successfully )?(?:received|submitted|sent)|we('ve| have) received your application|you have successfully applied|تم تقديم طلبك بنجاح|تم استلام طلبك|تم (?:تقديم|[إا]رسال) (?:ال)?[اإ]ستمار(?:ة|تك)|تم إرسال طلبك|تم ارسال طلبك|شكراً لتقديمك|شكرا لتقديمك|تم التقديم بنجاح/i.test(txt)) {
      return true;
    }
    return false;
  }

  function dismissCookieBanner() {
    var cookieBtn = findExtButton(
      document,
      /^(accept all cookies|allow all cookies|accept all|accept cookies|accept|agree|i accept|allow all|got it|قبول الكل|موافق|أوافق|اوافق)$/i,
      false
    );
    if (cookieBtn) {
      try { cookieBtn.click(); } catch (e) {}
    }
  }

  var extCtaExactRe = /^(apply|apply now|apply for this job|apply for job|apply for position|apply for this position|apply to job|apply to this job|apply manually|start application|apply online|quick apply|easy apply|fast apply|instant apply|one-click apply|submit for apply|تقدم|تقدم الآن|تقدم الان|التقدم للوظيفة|التقديم للوظيفة|تقديم للوظيفة|التقدم|التقديم|التقديم السريع|التقدم السريع|تقديم سريع|تقدم سريع|التقديم الفوري|تقديم فوري|قدّم الآن|تقديم الآن|تقديم الان|ابدأ التقديم)$/i;
  var extCtaLooseRe = /apply for this|apply for job|apply for position|apply to this|apply now|apply manually|start application|quick apply|fast apply|instant apply|submit for apply|التقدم للوظيفة|التقديم للوظيفة|تقدم لهذه الوظيفة|ابدأ التقديم|التقديم السريع|التقدم السريع|تقديم سريع/i;

  var extSubmitExactRe = /^(submit|submit application|submit for apply|submit & apply|submit and apply|submit registration|complete registration|confirm registration|register & apply|register and apply|save & submit|save and submit|submit my application|submit form|submit resume|submit cv|confirm & submit|confirm and submit|confirm & apply|apply|apply now|apply for this job|send application|send my application|complete application|finish|finish application|register|إرسال الطلب|ارسال الطلب|إرسال طلب|ارسال طلب|إرسال|ارسال|(?:تقديم|[إا]رسال)\\s+(?:ال)?[اإ]ستمارة|تقديم الطلب|تقديم طلب|تقديم|تأكيد وإرسال|تاكيد وارسال|تأكيد التسجيل|تاكيد التسجيل|إتمام التسجيل|اتمام التسجيل|تسجيل الطلب|تسجيل|حفظ وإرسال|إرسال التسجيل|إتمام التقديم|إتمام الطلب|تأكيد التقديم)$/i;
  var extSubmitLooseRe = /submit application|submit for apply|submit & apply|submit and apply|submit registration|complete registration|confirm registration|register & apply|register and apply|save & submit|submit my application|send application|send my application|confirm & submit|confirm and submit|complete application|إرسال الطلب|ارسال الطلب|(?:تقديم|[إا]رسال)\\s+(?:ال)?[اإ]ستمارة|تقديم الطلب|تأكيد وإرسال|تأكيد التسجيل|تاكيد التسجيل|إتمام التسجيل|تسجيل الطلب|حفظ وإرسال|إتمام التقديم/i;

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

    rejectMissingOtp(document);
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

    // Let a delayed application mount. A sticky Apply link can still be visible above a live form.
    await waitForExternalUI(true);
    rejectMissingOtp(document);
    var initialScope = pickBestFormContainer();
    var initialFields = scanUnansweredFields(initialScope, true);
    var formActive = hasApplicationUI(initialScope);
    if (!formActive && initialFields.length <= 2 && !hasLoginWall()) {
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
        dbg('external.cta_click', { path: location.pathname, text: cleanLabel(ctaBtn.innerText || ctaBtn.getAttribute('aria-label') || '').slice(0, 50) });
        await sleep(100);
        await humanTap(ctaBtn);
        await sleep(2400);

        // Handle secondary Workday/ATS modal asking "Apply Manually" vs "Autofill with Resume"
        var manualChoice = findExtButton(
          document,
          /apply manually|continue without|apply without|التقديم يدوياً|متابعة بدون/i,
          true
        );
        if (manualChoice && !hasApplicationUI(pickBestFormContainer())) {
          dbg('external.manual_choice_click');
          await humanTap(manualChoice);
          await sleep(2400);
        }
        await waitForExternalUI(false);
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

    rejectMissingOtp(document);
    if (hasLoginWall()) {
      post({
        type: 'JOB_MANUAL_REQUIRED',
        reason: 'موقع الشركة يطلب تسجيل دخول أو إنشاء حساب',
        externalUrl: location.href,
        resolvedJobId: RESOLVED_JOB_ID
      });
      return;
    }

    var totalFilled = 0;
    var nextTries = new Map();
    var revisitedFields = new Set();
    var lastUnanswerable = null;
    var pageTitle = normalize(
      (document.querySelector('h1') && document.querySelector('h1').innerText) ||
      document.title ||
      KNOWN_TITLE ||
      'طلب توظيف خارجي'
    ).slice(0, 120);

    externalSteps: for (var step = 1; step <= 10; step++) {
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
          reason: 'موقع الشركة يطلب تسجيل دخول أو إنشاء حساب',
          externalUrl: location.href,
          resolvedJobId: RESOLVED_JOB_ID
        });
        return;
      }

      var container = pickBestFormContainer();

      rejectMissingOtp(document);

      var resumeIssue=await attachResume(container);
      if(scriptExpired()) return;
      if(!container.isConnected || pickBestFormContainer()!==container) continue;
      lastUnanswerable = null;
      var fields = scanUnansweredFields(container, true);
      var stepKey = externalFingerprint(container);
      var invalid = deepAll('[aria-invalid="true"], [role="alert"], .field-error', container).filter(isVisible)[0];
      var validation = invalid && (extractFieldErrorText(invalid) || normalize(invalid.innerText) || labelForControl(container, invalid));
      dbg('external.step', { fields: stepKey, path: location.pathname, validation: (validation || '').slice(0, 150) });
      await sleep(100);

      if (fields.length > 0 && (AI_ENABLED || fields.some(isProfileField))) {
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
        if (agentResp.errorNote && !lastUnanswerable && scanUnansweredFields(container, false).length > 0) {
          lastUnanswerable = agentResp.errorNote;
        }
        await humanPause(350, 600);
      }

      var needsResumeFile = false;

      var allowRegSubmit = totalFilled > 0 || fields.length > 0;
      async function findExtSubmitButton(scope) {
        var b = engine.submit(scope) || findExtButton(scope, extSubmitExactRe, false, allowRegSubmit) ||
          findExtButton(scope, extSubmitLooseRe, true, allowRegSubmit) ||
          findExtButton(document, extSubmitLooseRe, false, allowRegSubmit) ||
          findExtButton(document, extFinalRe, false, allowRegSubmit);
        if (b) return b;
        var extModal = getOpenEasyApplyModal();
        if (extModal) {
          var extScrollBox = findScrollableModalContainer(scope || extModal, extModal);
          try {
            if (extScrollBox && extScrollBox.scrollHeight > extScrollBox.clientHeight + 10) {
              extScrollBox.scrollTop = extScrollBox.scrollHeight;
              await sleep(150);
            }
          } catch (e) {}
        } else {
          try { if (scope && scope.scrollHeight > scope.clientHeight + 20) scope.scrollTop = scope.scrollHeight; } catch (e) {}
          try { window.scrollTo(0, document.body.scrollHeight || 9999); } catch (e) {}
          await sleep(180);
        }
        b = engine.submit(scope) || findExtButton(scope, extSubmitExactRe, false, allowRegSubmit) ||
          findExtButton(scope, extSubmitLooseRe, true, allowRegSubmit) ||
          findExtButton(document, extSubmitLooseRe, false, allowRegSubmit) ||
          findExtButton(document, extFinalRe, false, allowRegSubmit);
        if (b) return b;
        // Wait briefly if Submit button is momentarily disabled right after final input blur
        var allExtBtns = deepAll('button, [role="button"], input[type="submit"]', scope || document);
        var maybeDis = allExtBtns.find(function(x) {
          if (!isVisible(x)) return false;
          var xt = cleanLabel((x.getAttribute('aria-label') || '') + ' ' + (x.innerText || x.textContent || x.value || ''));
          return extSubmitExactRe.test(xt) || extSubmitLooseRe.test(xt);
        });
        if (maybeDis) {
          try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) {}
          for (var edw = 0; edw < 4; edw++) {
            await sleep(300);
            if (!maybeDis.disabled && maybeDis.getAttribute('aria-disabled') !== 'true') {
              return maybeDis;
            }
          }
        }
        return null;
      }

      var nextBtn = findNext(container);
      var submitBtn = nextBtn ? null : await findExtSubmitButton(container);
      if (!submitBtn && !nextBtn) {
        var rendered = await waitForExternalAction(container, stepKey);
        if (rendered === 'changed') continue;
        nextBtn = findNext(container);
        submitBtn = nextBtn ? null : await findExtSubmitButton(container);
      }

      if (!container.isConnected || pickBestFormContainer() !== container) continue;
      // A previous answer can reveal required follow-up questions without a navigation.
      var pending = scanUnansweredFields(container, false).filter(function(f) { return f.required; });
      var added = pending.filter(function(f) {
        return !fields.some(function(old) { return old.label === f.label && old.kind === f.kind; });
      });
      var pendingKey = added.map(function(f) { return f.kind + ':' + f.label; }).join('|');
      if (AI_ENABLED && pendingKey && !revisitedFields.has(pendingKey)) {
        revisitedFields.add(pendingKey);
        continue;
      }
      needsResumeFile = hasRequiredEmptyFileUpload(container);
      if(needsResumeFile && resumeIssue) {
        post({type:'JOB_FAILED',reason:resumeIssue,externalUrl:location.href,resolvedJobId:RESOLVED_JOB_ID});return;
      }
      if (lastUnanswerable && pending.length) {
        if (needsResumeFile) lastUnanswerable += ' • يوجد مرفق إلزامي فارغ في موقع الشركة';
        post({ type: 'JOB_FAILED', reason: lastUnanswerable, externalUrl: location.href,
          questionLabel: appliedRes && appliedRes.failedQuestionLabel, resolvedJobId: RESOLVED_JOB_ID });
        return;
      }
      // A form's own navigation wins over sticky Apply links from the job description.
      if (submitBtn) {
        if (needsResumeFile) {
          post({
            type: 'JOB_MANUAL_REQUIRED',
            reason: totalFilled > 0
              ? ('عبّأ الوكيل ' + totalFilled + ' حقول في موقع الشركة — بقي مرفق إلزامي في موقع الشركة، ولم يُرسل الطلب')
              : 'موقع الشركة يطلب رفع ملف إلزامي',
            externalUrl: location.href,
            resolvedJobId: RESOLVED_JOB_ID
          });
          return;
        }


        var blocked = currentValidation(container);
        if (blocked) {
          post({type: 'JOB_FAILED', reason: blocked, errorCode: 'INVALID_FIELD', externalUrl: location.href, resolvedJobId: RESOLVED_JOB_ID});
          return;
        }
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

        var confirmed = false;
        for (var extSubTry = 1; extSubTry <= 1; extSubTry++) {
          var currentScope = pickBestFormContainer();
          var liveSubmit = await findExtSubmitButton(currentScope);
          if (!liveSubmit) break;
          post({ type: 'SCRIPT_PROGRESS', message: 'جاري الضغط على زر إرسال الطلب (Submit) في موقع الشركة...' });
          await humanPause(550, 950);
          if (scriptExpired()) return;
          if (!liveSubmit.isConnected || liveSubmit.disabled || liveSubmit.getAttribute('aria-disabled') === 'true' ||
              currentScope !== pickBestFormContainer() || findNext(currentScope) || hasRequiredEmptyFileUpload(currentScope)) {
            continue externalSteps;
          }
          rejectMissingOtp(document);
          if (scriptExpired() || window.__SAI_SUBMITTED_RUN__ === RUN_ID) return;
          window.__SAI_SUBMITTED_RUN__ = RUN_ID;
          dbg('submit.click', { external: true, attempt: extSubTry, btnText: cleanLabel(liveSubmit.innerText || liveSubmit.value || '').slice(0, 40) });
          await humanTap(liveSubmit);

          for (var cw = 0; cw < 28; cw++) {
            await sleep(550);
            if (cw % 5 === 0) post({ type: 'SCRIPT_HEARTBEAT' });
            if (detectCaptcha()) {
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'CAPTCHA_DETECTED',
                url: location.href,
                timestamp: Date.now()
              }));
              return;
            }
            rejectMissingOtp(document);
            var errorAfterClick=engine.error(pickBestFormContainer());
            if(errorAfterClick) {
              post({type:'JOB_FAILED',errorCode:'SITE_VALIDATION',reason:errorAfterClick,resolvedJobId:RESOLVED_JOB_ID});
              return;
            }
            if (hasSuccessConfirmation()) {
              confirmed = true;
              break;
            }
            rejectMissingOtp(document);
          }
          if (confirmed) break;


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
            ? ('عبّأ الوكيل ' + totalFilled + ' حقول وضغط إرسال في موقع الشركة — لم يتم تأكيد الإرسال')
            : 'لم يظهر تأكيد الإرسال في موقع الشركة',
          externalUrl: location.href,
          resolvedJobId: RESOLVED_JOB_ID
        });
        return;
      }

      if (nextBtn) {
        if (needsResumeFile && step === 1 && totalFilled === 0) {
          post({
            type: 'JOB_MANUAL_REQUIRED',
            reason: 'موقع الشركة يطلب رفع ملف إلزامي قبل المتابعة',
            externalUrl: location.href,
            resolvedJobId: RESOLVED_JOB_ID
          });
          return;
        }
        post({ type: 'SCRIPT_PROGRESS', message: 'الانتقال للخطوة التالية في موقع الشركة...' });
        var beforeFp = externalFingerprint(container);
        await humanPause(450, 850);
        if (!nextBtn.isConnected || nextBtn.disabled || nextBtn.getAttribute('aria-disabled') === 'true') continue;
        var tries = nextTries.get(beforeFp) || 0;
        if (tries >= 2) {
          post({ type: 'JOB_FAILED', errorCode: 'STEP_REPEAT', reason: currentValidation(container) ||
            'لم تتغير خطوة موقع الشركة بعد محاولتين', externalUrl: location.href, resolvedJobId: RESOLVED_JOB_ID });
          return;
        }
        nextTries.set(beforeFp, tries + 1);
        rejectMissingOtp(document);
        var buttonText = cleanLabel(nextBtn.innerText || nextBtn.value || '');
        var emailGate = !!container.querySelector('input[type="email"],input[autocomplete="email"],input[name*="email" i],input[aria-label*="email" i]') &&
          !container.querySelector('input[type="file"],input[type="password"],textarea') &&
          deepAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="submit"]):not([type="button"])',container).filter(isVisible).length <= 2;
        if (/resend|send again|إعادة إرسال|اعادة ارسال/i.test(buttonText)) {
          post({type:'OTP_REQUIRED',label:'OTP'});
          return;
        }
        if (emailGate || /send (?:code|otp)|إرسال الرمز/i.test(buttonText)) {
          if (DRY_RUN) {
            post({type:'JOB_MANUAL_REQUIRED',reason:'توقفت التجربة قبل إرسال البريد أو طلب رمز تحقق'});
            return;
          }
          if (await askApp({type:'EMAIL_GATE'}) !== 'ok') {
            post({type:'JOB_FAILED',errorCode:'GATE_REPEAT',reason:'تعذر تأكيد خطوة البريد أو سبق طلب رمز. لن نكرر الطلب'});
            return;
          }
        }
        dbg('external.next', { path: location.pathname, fields: beforeFp });
        await sleep(100);
        if (scriptExpired()) return;
        rejectMissingOtp(document);
        await humanTap(nextBtn);
        var transition = await waitForChange(beforeFp, nextBtn);
        rejectMissingOtp(document);
        if (transition !== 'changed' && needsResumeFile) {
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

      var block = currentValidation(container);
      if (block) {
        post({ type: 'JOB_FAILED', errorCode: 'FORM_VALIDATION', reason: block, externalUrl: location.href, resolvedJobId: RESOLVED_JOB_ID });
        return;
      }
      break;
    }

    post({
      type: 'JOB_MANUAL_REQUIRED',
      reason: step > 10 ? 'بلغ النموذج الخارجي الحد الأقصى للخطوات' : totalFilled > 0
        ? ('عبّأ الوكيل ' + totalFilled + ' حقول في موقع الشركة — لم يُعثر على زر المتابعة أو الإرسال')
        : 'تم فتح موقع الشركة الخارجي ولم يُرصد نموذج قياسي',
      externalUrl: location.href,
      resolvedJobId: RESOLVED_JOB_ID
    });
  } catch (err) {
    if (err && err.message === 'SAI_ABORTED') return;
    dbg('external.error', { message: String((err && err.message) || err) });
    post({
      type: 'JOB_MANUAL_REQUIRED',
      reason: 'تعذر إكمال التقديم الخارجي: ' + (err && err.message ? err.message : 'تغيرت الصفحة'),
      externalUrl: location.href,
      resolvedJobId: RESOLVED_JOB_ID
    });
  } finally {
    clearInterval(heartbeat);
    // WKWebView can miss pushState/replaceState updates in a single-page form.
    if (!window.__SAI_ABORT__ && window.__SAI_PAGE__ === externalPage && externalPage.url !== location.href) {
      rawPost({ type: 'EXTERNAL_ROUTE', runId: RUN_ID, from: externalPage.url, href: location.href });
    }
  }
})();
true;`;
}

/**
 * Lightweight post-submit confirmation check injected if clicking Submit caused a full-page
 * navigation (e.g. redirecting to /thanks "Thanks for applying") that tore down the prior script.
 */
export function buildConfirmSubmittedScript(runId?: string): string {
  return `(function() {
  var id = ${JSON.stringify(runId || '')};
  var url = location.href;
  ${ENGINE_RUNTIME}
  var checkKey = id + '|' + url;
  if (window.__SAI_CONFIRMING__ === checkKey) return;
  window.__SAI_CONFIRMING__ = checkKey;
  var polls = 0;
  function check() {
    if (window.__SAI_ABORT__ || location.href !== url || window.__SAI_CONFIRMING__ !== checkKey) return;
    var txt = String((document.body && (document.body.innerText || document.body.textContent)) || '').replace(/\\s+/g, ' ').trim().slice(0, 4000);
    var stop = (${BLOCK_CHECK})(txt);
    if (stop) {
      window.ReactNativeWebView.postMessage(JSON.stringify(Object.assign({type:'JOB_FAILED',runId:id,externalUrl:url},stop)));
      return;
    }
    var confirmed = engine.confirmed() || /تم [إا]رسال السيرة الذاتية|thank you for applying|thanks for applying|application (?:has been |was )?(?:successfully )?(?:received|submitted|sent)|we('ve| have) received your application|you have successfully applied|تم تقديم طلبك بنجاح|تم استلام طلبك|تم (?:تقديم|[إا]رسال) (?:ال)?[اإ]ستمار(?:ة|تك)|تم إرسال طلبك|تم إرسال الطلب|تم ارسال الطلب|تم ارسال طلبك|شكرا لتقديمك|شكراً لتقديمك|تم التقديم بنجاح/i.test(txt);
    var otp = document.querySelector('input[autocomplete="one-time-code"],input[name*="otp" i],input[name*="verificationCode" i]');
    if (otp && !otp.value && otp.getClientRects().length) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'OTP_REQUIRED', runId: ${JSON.stringify(runId || '')}, label: 'OTP' }));
      return;
    }
    if (!confirmed && ++polls < 30) {
      setTimeout(check, 500);
      return;
    }
    window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({
      runId: id,
      type: confirmed ? 'JOB_APPLIED' : 'JOB_MANUAL_REQUIRED',
      reason: confirmed
        ? 'تم تأكيد إرسال الطلب بنجاح بعد انتقال الصفحة'
        : 'انتقلت الصفحة بعد الإرسال — لم يتم تأكيد الإرسال',
      externalUrl: location.href
    }));
  }
  check();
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

/**
 * Lightweight live check used by RunContext's watchdog so a global timeout NEVER aborts,
 * reloads, or skips while an Easy Apply modal or external company career form is open.
 */
export function buildActiveFormProbeScript(token: string): string {
  return `(function() {
  var href = String(location.href || '');
  var host = String(location.hostname || '').toLowerCase();
  var isLinkedIn = /(^|\\.)linkedin\\.com$/i.test(host);
  var modal = document.querySelector('.jobs-easy-apply-modal, [role="dialog"], dialog[open], [aria-modal="true"]');
  var hasOpenModal = false;
  if (modal) {
    try {
      var r = modal.getBoundingClientRect();
      hasOpenModal = r.width > 40 && r.height > 40;
    } catch (e) {}
  }
  var hasFormInputs = document.querySelectorAll('form, input:not([type="hidden"]), textarea, select, [role="combobox"], [role="radio"]').length > 0;
  window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({
    type: 'ACTIVE_FORM_PROBE',
    token: ${JSON.stringify(token)},
    hasOpenModal: hasOpenModal,
    isExternalSite: !isLinkedIn && /^https?:\\/\\//i.test(href),
    hasActiveForm: hasOpenModal || (!isLinkedIn && hasFormInputs),
    href: href
  }));
})();
true;`;
}
