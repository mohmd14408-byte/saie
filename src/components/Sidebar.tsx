import {
  ClipboardList,
  Compass,
  FileCheck2,
  Lock,
  SlidersHorizontal,
  Smartphone,
  Sunrise,
} from 'lucide-react';
import type { AppTab, FixedResumeFile } from '../types';

export const NAV_ITEMS: Array<{
  id: AppTab;
  label: string;
  shortLabel: string;
  icon: typeof Sunrise;
}> = [
  {
    id: 'ios',
    label: 'تطبيق iOS (Expo)',
    shortLabel: 'iOS',
    icon: Smartphone,
  },
  {
    id: 'summary',
    label: 'ملخص الصباح',
    shortLabel: 'الصباح',
    icon: Sunrise,
  },
  {
    id: 'history',
    label: 'سجل التقديم',
    shortLabel: 'السجل',
    icon: ClipboardList,
  },
  {
    id: 'settings',
    label: 'الإعدادات',
    shortLabel: 'الإعدادات',
    icon: SlidersHorizontal,
  },
  {
    id: 'agent',
    label: 'سيرتي وChrome',
    shortLabel: 'سيرتي',
    icon: FileCheck2,
  },
];

interface NavigationProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  historyCount: number;
  failedTodayCount: number;
  resume: FixedResumeFile;
}

export function DesktopSidebar({
  activeTab,
  onSelectTab,
  historyCount,
  failedTodayCount,
  resume,
}: NavigationProps) {
  return (
    <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:right-0 z-30 bg-slate-900 text-slate-100 border-l border-slate-800">
      {/* Brand Header */}
      <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-800">
        <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
          <Compass className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <div className="text-base font-bold text-white leading-tight">مسار</div>
          <div className="text-[11px] text-slate-400 truncate">
            التقديم الصباحي الذكي
          </div>
        </div>
      </div>

      {/* 4 Clean Primary Tabs */}
      <nav className="flex-1 px-3 py-5 space-y-1.5" aria-label="التنقل الرئيسي">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center justify-between gap-2 text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-emerald-600 text-white font-semibold'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>

              {item.id === 'history' && historyCount > 0 && (
                <span
                  className={`text-xs font-mono tabular-nums ${
                    isActive ? 'text-emerald-100' : 'text-slate-400'
                  }`}
                >
                  {historyCount}
                </span>
              )}

              {item.id === 'summary' && failedTodayCount > 0 && (
                <span
                  className={`text-xs font-mono tabular-nums ${
                    isActive ? 'text-amber-100' : 'text-amber-400'
                  }`}
                >
                  {failedTodayCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Locked CV Footer Status */}
      <div className="p-4 border-t border-slate-800">
        <button
          type="button"
          onClick={() => onSelectTab('agent')}
          className="w-full text-right p-3 rounded-xl bg-slate-800/70 hover:bg-slate-800 border border-slate-700/70 transition-colors"
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>السيرة الثابتة جاهزة</span>
          </div>
          <div
            className="mt-1 text-xs text-slate-300 truncate"
            dir="ltr"
            title={resume.fileName}
          >
            {resume.fileName}
          </div>
        </button>
      </div>
    </aside>
  );
}

interface MobileBottomNavProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  historyCount: number;
}

export function MobileBottomNav({
  activeTab,
  onSelectTab,
  historyCount,
}: MobileBottomNavProps) {
  return (
    <nav
      aria-label="شريط التنقل السُفلي"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 px-1"
    >
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const isActive = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectTab(item.id)}
            aria-current={isActive ? 'page' : undefined}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors ${
              isActive
                ? 'text-emerald-700 dark:text-emerald-400 font-bold'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <span className="relative">
              <Icon className="w-5 h-5" />
              {item.id === 'history' && historyCount > 0 && (
                <span className="sr-only">({historyCount})</span>
              )}
            </span>
            <span className="text-[11px] leading-none whitespace-nowrap">
              {item.shortLabel}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
