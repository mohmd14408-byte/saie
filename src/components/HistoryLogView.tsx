import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  Plus,
  Search,
  Upload,
} from 'lucide-react';
import {
  exportHistoryToCsv,
  formatShortDate,
  normalizeDedupeKey,
  todayIsoDate,
} from '../data/masarDefaults';
import type { ApplicationLogEntry, LogStatus } from '../types';

interface HistoryLogViewProps {
  entries: ApplicationLogEntry[];
  onSelectEntry: (entry: ApplicationLogEntry) => void;
  onAddManualEntry: (entry: ApplicationLogEntry) => void;
  onImportReportEntries: (entries: ApplicationLogEntry[]) => number;
}

type FilterOption = 'all' | LogStatus;

const FILTERS: Array<{ id: FilterOption; label: string }> = [
  { id: 'all', label: 'الكل' },
  { id: 'applied', label: 'تم التقديم' },
  { id: 'ready', label: 'جاهز للتأكيد' },
  { id: 'failed', label: 'فشل / مستبعد' },
];

export function HistoryLogView({
  entries,
  onSelectEntry,
  onAddManualEntry,
  onImportReportEntries,
}: HistoryLogViewProps) {
  const [filter, setFilter] = useState<FilterOption>('all');
  const [query, setQuery] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualCompany, setManualCompany] = useState('');
  const [manualPlatform, setManualPlatform] = useState('LinkedIn');
  const [manualError, setManualError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((e) => {
      if (filter !== 'all' && e.status !== filter) return false;
      if (!q) return true;
      return (
        e.title.toLowerCase().includes(q) ||
        e.company.toLowerCase().includes(q) ||
        e.platform.toLowerCase().includes(q) ||
        (e.failureReason || '').toLowerCase().includes(q)
      );
    });
  }, [entries, filter, query]);

  const handleManualAdd = (ev: React.FormEvent) => {
    ev.preventDefault();
    const title = manualTitle.trim();
    const company = manualCompany.trim();
    if (!title || !company) {
      setManualError('أدخل اسم الوظيفة واسم الشركة.');
      return;
    }
    const dedupeKey = normalizeDedupeKey(company, title);
    if (entries.some((e) => e.dedupeKey === dedupeKey && e.status === 'applied')) {
      setManualError('هذه الوظيفة مسجلة مسبقاً في السجل (تم منع التكرار).');
      return;
    }
    setManualError(null);
    onAddManualEntry({
      id: `manual_${Date.now()}`,
      dedupeKey,
      title,
      company,
      companySizeLabel: 'الرياض',
      city: 'الرياض',
      platform: manualPlatform,
      applyUrl: '',
      contactEmail: '',
      requiresCvUpload: true,
      date: todayIsoDate(),
      timestamp: new Date().toISOString(),
      status: 'applied',
    });
    setManualTitle('');
    setManualCompany('');
    setShowAddForm(false);
  };

  const handleImportJson = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const rawList = Array.isArray(data)
        ? data
        : Array.isArray(data?.entries)
        ? data.entries
        : [];
      const added = onImportReportEntries(rawList);
      setImportNotice(`تم استيراد ${added} سجل جديد من تقرير وكيل Chrome بنجاح.`);
      window.setTimeout(() => setImportNotice(null), 3500);
    } catch {
      setImportNotice('تعذر قراءة ملف التقرير. تأكد من اختيار ملف morning-report.json.');
    } finally {
      if (importInputRef.current) importInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            سجل التقديم ومنع التكرار
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            يُحفظ هنا كل تقديم (اسم الوظيفة، الشركة، التاريخ) لضمان عدم تكرار التقديم على نفس الوظيفة أبداً.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportJson}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl transition-colors whitespace-nowrap"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>تسجيل تقديم</span>
          </button>

          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>استيراد تقرير Chrome</span>
          </button>

          {entries.length > 0 && (
            <button
              type="button"
              onClick={() => exportHistoryToCsv(entries)}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>CSV</span>
            </button>
          )}
        </div>
      </div>

      {importNotice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300">
          {importNotice}
        </div>
      )}

      {/* Optional Manual Log Form (to record jobs applied outside so Masar never duplicates them) */}
      {showAddForm && (
        <form
          onSubmit={handleManualAdd}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
        >
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            إضافة وظيفة سبق التقديم عليها (لمنع تكرارها صباحاً)
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={manualTitle}
              onChange={(e) => setManualTitle(e.target.value)}
              placeholder="اسم الوظيفة (مثال: HR Coordinator)"
              className="h-11 px-3 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            />
            <input
              type="text"
              value={manualCompany}
              onChange={(e) => setManualCompany(e.target.value)}
              placeholder="اسم الشركة"
              className="h-11 px-3 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            />
            <select
              value={manualPlatform}
              onChange={(e) => setManualPlatform(e.target.value)}
              className="h-11 px-3 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            >
              <option value="LinkedIn">LinkedIn</option>
              <option value="Bayt">Bayt</option>
              <option value="Jadarat">Jadarat</option>
              <option value="إيميل مباشر">إيميل مباشر</option>
              <option value="موقع الشركة">موقع الشركة</option>
            </select>
          </div>
          {manualError && (
            <div className="text-xs text-red-600 dark:text-red-400">{manualError}</div>
          )}
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="min-h-[44px] px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl"
            >
              حفظ في السجل
            </button>
            <button
              type="button"
              onClick={() => {
                setShowAddForm(false);
                setManualError(null);
              }}
              className="min-h-[44px] px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl"
            >
              إلغاء
            </button>
          </div>
        </form>
      )}

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/75 dark:bg-slate-800 rounded-xl self-start">
          {FILTERS.map((f) => {
            const active = filter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-72">
          <Search
            className="h-4 w-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="بحث باسم الوظيفة أو الشركة..."
            className="w-full h-11 pr-10 pl-3 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-300 dark:border-slate-700 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          />
        </div>
      </div>

      {/* Empty State */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl py-14 px-6 text-center space-y-2">
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {entries.length === 0
              ? 'السجل فارغ حالياً'
              : 'لا توجد نتائج مطابقة للبحث الحالي'}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {entries.length === 0
              ? 'ستظهر هنا كل وظيفة يتم فحصها أو التقديم عليها تلقائياً مع الشركة والتاريخ لمنع التكرار.'
              : 'جرّب تغيير كلمة البحث أو اختيار «الكل» من التصفية.'}
          </p>
        </div>
      ) : (
        <>
          {/* Mobile Touch List (< lg) */}
          <div className="lg:hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
            {filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectEntry(item)}
                className="w-full min-h-[64px] p-4 text-right flex items-start justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {item.title}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {item.company}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{item.platform}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{formatShortDate(item.date)}</span>
                  </div>
                  {item.status === 'failed' && item.failureReason && (
                    <div className="text-xs text-red-600 dark:text-red-400 line-clamp-1">
                      {item.failureReason}
                    </div>
                  )}
                </div>

                <div className="shrink-0 pt-0.5">
                  {item.status === 'applied' && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>تم</span>
                    </span>
                  )}
                  {item.status === 'ready' && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                      <Clock className="h-4 w-4" aria-hidden="true" />
                      <span>جاهز</span>
                    </span>
                  )}
                  {item.status === 'failed' && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-400">
                      <AlertCircle className="h-4 w-4" aria-hidden="true" />
                      <span>فشل</span>
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>

          {/* Desktop High-Density Table (>= lg) */}
          <div className="hidden lg:block bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4 font-medium">اسم الوظيفة</th>
                    <th className="py-3 px-4 font-medium">الشركة</th>
                    <th className="py-3 px-4 font-medium">المنصة</th>
                    <th className="py-3 px-4 font-medium">التاريخ</th>
                    <th className="py-3 px-4 font-medium">الحالة والسبب</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {filtered.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => onSelectEntry(item)}
                      className="cursor-pointer hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3.5 px-4 font-semibold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </td>
                      <td className="py-3.5 px-4 text-slate-700 dark:text-slate-300">
                        {item.company}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {item.platform}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap">
                        {formatShortDate(item.date)}
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        {item.status === 'applied' && (
                          <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>تم التقديم</span>
                          </span>
                        )}
                        {item.status === 'ready' && (
                          <span className="inline-flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-400">
                            <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>جاهز للتأكيد</span>
                          </span>
                        )}
                        {item.status === 'failed' && (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1.5 font-medium text-red-600 dark:text-red-400">
                              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>فشل / مستبعد</span>
                            </span>
                            {item.failureReason && (
                              <div className="text-slate-500 dark:text-slate-400 max-w-sm truncate">
                                {item.failureReason}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
