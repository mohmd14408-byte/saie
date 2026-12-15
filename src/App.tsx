import { useEffect, useMemo, useState } from 'react';
import { Compass, Loader2, Moon, RefreshCw, Sun } from 'lucide-react';
import { ExpoIosStudioView } from './components/ExpoIosStudioView';
import { HistoryLogView } from './components/HistoryLogView';
import { JobDetailSheet } from './components/JobDetailSheet';
import { MorningSummaryView } from './components/MorningSummaryView';
import { ResumeAndAgentView } from './components/ResumeAndAgentView';
import { SearchSettingsView } from './components/SearchSettingsView';
import { DesktopSidebar, MobileBottomNav, NAV_ITEMS } from './components/Sidebar';
import {
  DEFAULT_CONFIG,
  DEFAULT_FIXED_RESUME,
  normalizeDedupeKey,
  todayIsoDate,
} from './data/masarDefaults';
import { runMorningWebScan } from './services/api';
import type {
  AppTab,
  ApplicationLogEntry,
  AutoApplyConfig,
  FixedResumeFile,
  MorningRunReport,
} from './types';

const STORAGE_KEYS = {
  resume: 'masar_v6_resume',
  config: 'masar_v6_config',
  history: 'masar_v6_history',
  report: 'masar_v6_latest_report',
  theme: 'masar_theme_v1',
};

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorage<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota overflow silently; state stays live in memory
  }
}

function loadInitialResume(): FixedResumeFile {
  const stored = readStorage<FixedResumeFile | null>(STORAGE_KEYS.resume, null);
  if (!stored || !stored.fileUrl || stored.fileUrl.startsWith('blob:')) {
    return DEFAULT_FIXED_RESUME;
  }
  return { ...stored, locked: true };
}

function loadInitialConfig(): AutoApplyConfig {
  const stored = readStorage<Partial<AutoApplyConfig> | null>(
    STORAGE_KEYS.config,
    null
  );
  if (!stored) return DEFAULT_CONFIG;
  return {
    ...DEFAULT_CONFIG,
    ...stored,
    quickAnswers: {
      ...DEFAULT_CONFIG.quickAnswers,
      ...(stored.quickAnswers || {}),
    },
  };
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('ios');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEYS.theme);
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const [resume, setResume] = useState<FixedResumeFile>(loadInitialResume);
  const [config, setConfig] = useState<AutoApplyConfig>(loadInitialConfig);
  const [history, setHistory] = useState<ApplicationLogEntry[]>(() =>
    readStorage<ApplicationLogEntry[]>(STORAGE_KEYS.history, [])
  );
  const [latestReport, setLatestReport] = useState<MorningRunReport | null>(() =>
    readStorage<MorningRunReport | null>(STORAGE_KEYS.report, null)
  );

  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  // Sync Tailwind v4 dark class
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem(STORAGE_KEYS.theme, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.resume, resume);
  }, [resume]);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.config, config);
  }, [config]);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.history, history);
  }, [history]);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.report, latestReport);
  }, [latestReport]);

  const selectedEntry = useMemo(
    () => history.find((e) => e.id === selectedEntryId) ?? null,
    [history, selectedEntryId]
  );

  const failedTodayCount = useMemo(() => {
    const today = todayIsoDate();
    return history.filter((e) => e.date === today && e.status === 'failed')
      .length;
  }, [history]);

  const activeNavMeta =
    NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];

  const handleRunMorningScan = async () => {
    if (isScanning) return;
    setIsScanning(true);
    setScanError(null);
    setActiveTab('summary');

    try {
      const existingKeys = history.map((h) => h.dedupeKey);
      const { entries: freshEntries, report } = await runMorningWebScan(
        config,
        existingKeys
      );

      setHistory((prev) => {
        const seen = new Set(prev.map((p) => p.dedupeKey));
        const uniqueFresh = freshEntries.filter((item) => {
          const key = item.dedupeKey || normalizeDedupeKey(item.company, item.title);
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        return [...uniqueFresh, ...prev];
      });
      setLatestReport(report);
    } catch (err) {
      setScanError(
        err instanceof Error
          ? err.message
          : 'تعذر تشغيل الفحص الصباحي الآن، يرجى المحاولة بعد لحظات.'
      );
    } finally {
      setIsScanning(false);
    }
  };

  const handleMarkApplied = (id: string) => {
    setHistory((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, status: 'applied', failureReason: undefined }
          : item
      )
    );
  };

  const handleMarkFailed = (id: string, reason: string) => {
    setHistory((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, status: 'failed', failureReason: reason }
          : item
      )
    );
  };

  const handleDeleteEntry = (id: string) => {
    setHistory((prev) => prev.filter((item) => item.id !== id));
    if (selectedEntryId === id) setSelectedEntryId(null);
  };

  const handleAddManualEntry = (entry: ApplicationLogEntry) => {
    setHistory((prev) => {
      if (prev.some((item) => item.dedupeKey === entry.dedupeKey)) {
        return prev;
      }
      return [entry, ...prev];
    });
  };

  const handleImportReportEntries = (incoming: ApplicationLogEntry[]): number => {
    let added = 0;
    setHistory((prev) => {
      const seen = new Set(prev.map((p) => p.dedupeKey));
      const toAdd: ApplicationLogEntry[] = [];
      for (const item of incoming) {
        const key =
          item.dedupeKey || normalizeDedupeKey(item.company, item.title);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        toAdd.push({ ...item, dedupeKey: key });
      }
      added = toAdd.length;
      return [...toAdd, ...prev];
    });
    return added;
  };

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans antialiased"
    >
      {/* Desktop Fixed Sidebar (RTL Right) */}
      <DesktopSidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        historyCount={history.length}
        failedTodayCount={failedTodayCount}
        resume={resume}
      />

      {/* Main Content Shell */}
      <div className="lg:pr-64 min-h-screen flex flex-col">
        {/* Compact Responsive Top Bar (56px mobile / 64px desktop) */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
          {/* Start: Brand (Mobile) or Breadcrumb (Desktop) */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="lg:hidden w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Compass className="w-4 h-4" />
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <span className="lg:hidden font-bold text-slate-900 dark:text-white text-sm">
                مسار
              </span>
              <span className="lg:hidden text-slate-300 dark:text-slate-700">
                /
              </span>
              <span className="text-sm lg:text-base font-bold text-slate-800 dark:text-slate-100 truncate">
                {activeNavMeta.label}
              </span>
            </div>
          </div>

          {/* End: Theme Toggle + Desktop Morning Scan CTA */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
              }
              aria-label={
                theme === 'dark'
                  ? 'التبديل إلى الوضع النهاري'
                  : 'التبديل إلى الوضع الليلي'
              }
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              disabled={isScanning}
              onClick={handleRunMorningScan}
              className="hidden sm:inline-flex min-h-[44px] items-center gap-2 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              {isScanning ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جاري الفحص...</span>
                </>
              ) : (
                <>
                  <RefreshCw className="w-4 h-4" />
                  <span>فحص الصباح الآن</span>
                </>
              )}
            </button>
          </div>
        </header>

        {/* Active View Area (extra bottom padding on mobile for thumb bar) */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 pb-24 lg:pb-10">
          {activeTab === 'ios' && <ExpoIosStudioView />}

          {activeTab === 'summary' && (
            <MorningSummaryView
              config={config}
              resume={resume}
              entries={history}
              latestReport={latestReport}
              isScanning={isScanning}
              scanError={scanError}
              onRunMorningScan={handleRunMorningScan}
              onSelectEntry={(entry) => setSelectedEntryId(entry.id)}
              onMarkApplied={handleMarkApplied}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'history' && (
            <HistoryLogView
              entries={history}
              onSelectEntry={(entry) => setSelectedEntryId(entry.id)}
              onAddManualEntry={handleAddManualEntry}
              onImportReportEntries={handleImportReportEntries}
            />
          )}

          {activeTab === 'settings' && (
            <SearchSettingsView
              config={config}
              onChangeConfig={setConfig}
            />
          )}

          {activeTab === 'agent' && (
            <ResumeAndAgentView
              resume={resume}
              config={config}
              history={history}
              onReplaceResume={setResume}
            />
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Thumb Bar (4 Tabs) */}
      <MobileBottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        historyCount={history.length}
      />

      {/* Responsive Job Detail Bottom Sheet / Side Drawer */}
      <JobDetailSheet
        entry={selectedEntry}
        config={config}
        onClose={() => setSelectedEntryId(null)}
        onMarkApplied={handleMarkApplied}
        onMarkFailed={handleMarkFailed}
        onDelete={handleDeleteEntry}
      />
    </div>
  );
}
