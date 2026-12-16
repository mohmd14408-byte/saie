import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { WebView } from 'react-native-webview';
import TouchSynth, { TS_DELIVERY } from '@/modules/touch-synth/src';

interface LogEntry {
  id: string;
  time: string;
  kind: 'info' | 'trusted' | 'untrusted' | 'error';
  text: string;
}

interface TargetRect {
  left: number;
  top: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

const TEST_HTML = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <style>
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      background: #f1f5f9;
      font-family: -apple-system, BlinkMacSystemFont, sans-serif;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 10px;
    }
    #target-btn {
      width: 240px;
      height: 68px;
      border-radius: 14px;
      border: 2px solid #047857;
      background: #059669;
      color: #ffffff;
      font-size: 17px;
      font-weight: 700;
      cursor: pointer;
    }
    #target-btn:active {
      background: #047857;
      transform: scale(0.98);
    }
    #last-status {
      font-size: 13px;
      color: #334155;
      font-weight: 600;
      direction: ltr;
    }
  </style>
</head>
<body>
  <button id="target-btn" type="button">زر الاختبار (Target)</button>
  <div id="last-status">Waiting for tap...</div>
  <script>
    (function() {
      var btn = document.getElementById('target-btn');
      var statusEl = document.getElementById('last-status');
      var events = ['touchstart', 'touchend', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click'];

      function send(obj) {
        try {
          window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(obj));
        } catch (e) {}
      }

      events.forEach(function(type) {
        btn.addEventListener(type, function(e) {
          var trusted = Boolean(e.isTrusted);
          var x = typeof e.clientX === 'number' ? Math.round(e.clientX) : (e.touches && e.touches[0] ? Math.round(e.touches[0].clientX) : -1);
          var y = typeof e.clientY === 'number' ? Math.round(e.clientY) : (e.touches && e.touches[0] ? Math.round(e.touches[0].clientY) : -1);
          statusEl.textContent = type + ' -> isTrusted=' + trusted;
          send({
            type: 'EVENT',
            eventType: type,
            isTrusted: trusted,
            x: x,
            y: y,
            pointerType: e.pointerType || ''
          });
        }, false);
      });

      window.__REPORT_TARGET_RECT__ = function() {
        var r = btn.getBoundingClientRect();
        send({
          type: 'TARGET_RECT',
          left: r.left,
          top: r.top,
          width: r.width,
          height: r.height,
          cx: r.left + r.width / 2,
          cy: r.top + r.height / 2
        });
      };

      window.__TRIGGER_JS_CLICK__ = function() {
        btn.click();
      };

      setTimeout(window.__REPORT_TARGET_RECT__, 150);
    })();
  </script>
</body>
</html>`;

function nowStamp(): string {
  const d = new Date();
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

export default function TestTouchScreen() {
  const webViewRef = useRef<WebView | null>(null);
  const webViewWrapRef = useRef<View | null>(null);
  const targetRectRef = useRef<TargetRect | null>(null);
  const pendingTapOptionsRef = useRef<number | null>(null);

  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [nativeAvailable, setNativeAvailable] = useState<boolean>(false);
  const [diagSummary, setDiagSummary] = useState<string>('جاري الفحص...');

  const addLog = useCallback((kind: LogEntry['kind'], text: string) => {
    setLogs((prev) => [
      {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        time: nowStamp(),
        kind,
        text,
      },
      ...prev.slice(0, 119),
    ]);
  }, []);

  const runDiagnostics = useCallback(() => {
    const available = TouchSynth.isAvailable();
    setNativeAvailable(available);
    if (!available) {
      setDiagSummary('Native module غير مرتبط');
      addLog('error', 'TouchSynth.isAvailable() = false (أعد بناء IPA عبر GitHub Actions)');
      return;
    }
    const diag = TouchSynth.getRuntimeDiagnostics();
    if (!diag) {
      setDiagSummary('متاح (تعذر قراءة diagnostics)');
      addLog('error', 'getRuntimeDiagnostics() returned null');
      return;
    }
    const entries = Object.entries(diag);
    const failed = entries.filter(([, ok]) => !ok).map(([k]) => k);
    const summary =
      failed.length === 0
        ? `OK (${entries.length}/${entries.length} UIKit checks passed)`
        : `WARN: ${failed.length} failed (${failed.join(', ')})`;
    setDiagSummary(summary);
    addLog(failed.length === 0 ? 'trusted' : 'error', `Diagnostics: ${summary}`);
  }, [addLog]);

  useEffect(() => {
    runDiagnostics();
  }, [runDiagnostics]);

  const executeNativeTapWithRect = useCallback(
    (rect: TargetRect, deliveryOptions: number) => {
      const wrap = webViewWrapRef.current;
      if (!wrap || typeof wrap.measureInWindow !== 'function') {
        addLog('error', 'measureInWindow غير متاح على حاوية WebView');
        return;
      }
      wrap.measureInWindow(async (wx, wy, ww, wh) => {
        const screenX = Math.round((wx + rect.cx) * 10) / 10;
        const screenY = Math.round((wy + rect.cy) * 10) / 10;
        const modeLabel =
          deliveryOptions === TS_DELIVERY.SEND_EVENT_ONLY
            ? 'SEND_EVENT_ONLY'
            : deliveryOptions === TS_DELIVERY.SEND_EVENT_NO_DIRECT
              ? 'NO_DIRECT'
              : 'ALL';

        addLog(
          'info',
          `TouchSynth.tap(${screenX}, ${screenY}) [${modeLabel}] | webView=(${Math.round(wx)},${Math.round(wy)},${Math.round(ww)}x${Math.round(wh)}) btn=(${Math.round(rect.cx)},${Math.round(rect.cy)})`
        );

        const res = await TouchSynth.tap(screenX, screenY, 55, deliveryOptions);
        if (res.ok) {
          addLog('info', `TouchSynth.tap() returned finished=true [${modeLabel}]`);
        } else {
          addLog(
            'error',
            `TouchSynth.tap() failed: ${res.error || 'finished=false'}`
          );
        }
      });
    },
    [addLog]
  );

  const handleWebViewMessage = useCallback(
    (raw: string) => {
      try {
        const msg = JSON.parse(raw);
        if (msg.type === 'TARGET_RECT') {
          const rect: TargetRect = {
            left: Number(msg.left) || 0,
            top: Number(msg.top) || 0,
            width: Number(msg.width) || 0,
            height: Number(msg.height) || 0,
            cx: Number(msg.cx) || 0,
            cy: Number(msg.cy) || 0,
          };
          targetRectRef.current = rect;
          if (pendingTapOptionsRef.current !== null) {
            const opts = pendingTapOptionsRef.current;
            pendingTapOptionsRef.current = null;
            executeNativeTapWithRect(rect, opts);
          }
          return;
        }
        if (msg.type === 'EVENT') {
          const trusted = Boolean(msg.isTrusted);
          const extra = msg.pointerType ? ` ptr=${msg.pointerType}` : '';
          addLog(
            trusted ? 'trusted' : 'untrusted',
            `DOM ${msg.eventType}: isTrusted=${String(trusted)} (${msg.x},${msg.y})${extra}`
          );
        }
      } catch (e) {
        addLog('error', `WebView msg parse error: ${String(e)}`);
      }
    },
    [addLog, executeNativeTapWithRect]
  );

  const triggerJsClick = () => {
    addLog('info', '--- Test 1: JS element.click() ---');
    webViewRef.current?.injectJavaScript('window.__TRIGGER_JS_CLICK__ && window.__TRIGGER_JS_CLICK__(); true;');
  };

  const triggerTouchSynthTap = (deliveryOptions: number, label: string) => {
    addLog('info', `--- Test 2 (${label}): TouchSynth.tap() ---`);
    if (!TouchSynth.isAvailable()) {
      addLog('error', 'TouchSynth غير متاح في هذه النسخة');
      return;
    }
    pendingTapOptionsRef.current = deliveryOptions;
    webViewRef.current?.injectJavaScript('window.__REPORT_TARGET_RECT__ && window.__REPORT_TARGET_RECT__(); true;');
  };

  return (
    <View style={styles.screen}>
      {/* Status Banner */}
      <View
        style={[
          styles.statusBanner,
          nativeAvailable ? styles.statusOk : styles.statusErr,
        ]}
      >
        <Text style={styles.statusTitle}>
          TouchSynth Native: {nativeAvailable ? 'AVAILABLE' : 'NOT LINKED'}
        </Text>
        <Text style={styles.statusSub} numberOfLines={2}>
          {diagSummary}
        </Text>
      </View>

      {/* WKWebView Test Area */}
      <View ref={webViewWrapRef} collapsable={false} style={styles.webViewBox}>
        <WebView
          ref={webViewRef}
          originWhitelist={['*']}
          source={{ html: TEST_HTML }}
          scrollEnabled={false}
          onMessage={(e) => {
            if (e.nativeEvent?.data) {
              handleWebViewMessage(e.nativeEvent.data);
            }
          }}
        />
      </View>

      {/* Test Action Buttons */}
      <View style={styles.controls}>
        <Pressable
          onPress={triggerJsClick}
          style={[styles.btn, styles.btnSecondary]}
        >
          <Text style={styles.btnSecondaryText}>
            Test 1: JS element.click()
          </Text>
        </Pressable>

        <Pressable
          onPress={() => triggerTouchSynthTap(0, 'All')}
          style={[styles.btn, styles.btnPrimary]}
        >
          <Text style={styles.btnPrimaryText}>
            Test 2: TouchSynth.tap() [All]
          </Text>
        </Pressable>

        <View style={styles.rowBtns}>
          <Pressable
            onPress={() =>
              triggerTouchSynthTap(TS_DELIVERY.SEND_EVENT_ONLY, 'sendEvent')
            }
            style={[styles.btn, styles.btnAlt, styles.flex1]}
          >
            <Text style={styles.btnAltText}>TouchSynth (sendEvent)</Text>
          </Pressable>

          <Pressable
            onPress={runDiagnostics}
            style={[styles.btn, styles.btnOutline]}
          >
            <Text style={styles.btnOutlineText}>Diag</Text>
          </Pressable>

          <Pressable
            onPress={() => setLogs([])}
            style={[styles.btn, styles.btnOutline]}
          >
            <Text style={styles.btnOutlineText}>مسح</Text>
          </Pressable>
        </View>
      </View>

      {/* Live Event Results Log */}
      <ScrollView
        style={styles.logBox}
        contentContainerStyle={styles.logContent}
      >
        {logs.length === 0 ? (
          <Text style={styles.emptyLog}>
            جرّب الضغط بإصبعك على الزر الأخضر، ثم اضغط Test 1 و Test 2 لمقارنة قيمة isTrusted.
          </Text>
        ) : (
          logs.map((entry) => (
            <View
              key={entry.id}
              style={[
                styles.logRow,
                entry.kind === 'trusted' && styles.logTrusted,
                entry.kind === 'untrusted' && styles.logUntrusted,
                entry.kind === 'error' && styles.logError,
              ]}
            >
              <Text style={styles.logTime}>{entry.time}</Text>
              <Text style={styles.logText}>{entry.text}</Text>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#f8fafc',
    padding: 12,
    gap: 10,
  },
  statusBanner: {
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    gap: 2,
  },
  statusOk: {
    backgroundColor: '#ecfdf5',
    borderColor: '#a7f3d0',
  },
  statusErr: {
    backgroundColor: '#fef2f2',
    borderColor: '#fecaca',
  },
  statusTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  statusSub: {
    fontSize: 11,
    color: '#334155',
  },
  webViewBox: {
    height: 150,
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#f1f5f9',
  },
  controls: {
    gap: 8,
  },
  rowBtns: {
    flexDirection: 'row',
    gap: 8,
  },
  flex1: {
    flex: 1,
  },
  btn: {
    minHeight: 42,
    borderRadius: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimary: {
    backgroundColor: '#059669',
  },
  btnPrimaryText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  btnSecondary: {
    backgroundColor: '#0f172a',
  },
  btnSecondaryText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  btnAlt: {
    backgroundColor: '#1d4ed8',
  },
  btnAltText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  btnOutline: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  btnOutlineText: {
    color: '#0f172a',
    fontSize: 12,
    fontWeight: '700',
  },
  logBox: {
    flex: 1,
    backgroundColor: '#0f172a',
    borderRadius: 12,
  },
  logContent: {
    padding: 10,
    gap: 6,
  },
  emptyLog: {
    color: '#94a3b8',
    fontSize: 12,
    textAlign: 'right',
    lineHeight: 20,
  },
  logRow: {
    flexDirection: 'row',
    gap: 8,
    padding: 6,
    borderRadius: 6,
    backgroundColor: '#1e293b',
  },
  logTrusted: {
    backgroundColor: '#064e3b',
  },
  logUntrusted: {
    backgroundColor: '#7f1d1d',
  },
  logError: {
    backgroundColor: '#7c2d12',
  },
  logTime: {
    color: '#94a3b8',
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  logText: {
    flex: 1,
    color: '#f8fafc',
    fontSize: 11,
    fontFamily: 'Courier',
  },
});
