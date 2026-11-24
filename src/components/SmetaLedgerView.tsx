import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Database,
  Eye,
  EyeOff,
  RefreshCw,
  Search,
} from 'lucide-react';
import {
  AccountantAccountGroupOption,
  filterSheetsByAccountGroup,
  getDefaultAccountantAccountGroups,
} from '../lib/accountantSnapshot';
import { EXPENSE_CODES, KindergartenInfo, MONTHS_UZ } from '../lib/bogchalar';
import { copyTextToClipboard, formatMoneyForClipboard } from '../lib/copyMoney';
import { formatUpdatedAtUz } from '../lib/dateFormat';
import {
  buildSheetLedgerData,
  formatMoney,
  SheetColumnDef,
  SheetVisualDirective,
  SmetaChangeEntry,
  SmetaWorkbookInfo,
} from '../lib/smetaEngine';

export type AppRole = 'economist' | 'accountant';

export interface AccountantExportSelectionPayload {
  selectedMonths: number[];
  selectedSheets: string[];
}

interface SmetaLedgerViewProps {
  role: AppRole;
  smetaInfo: SmetaWorkbookInfo | null;
  pendingChanges: SmetaChangeEntry[];
  bogchalar: KindergartenInfo[];
  accountGroups?: AccountantAccountGroupOption[];
  activeMonth: number;
  visualDirectives: Record<string, SheetVisualDirective>;
  lastUpdatedAt?: string | null;
  onAccountantSelectionChange?: (selection: AccountantExportSelectionPayload) => void;
  onRefreshAccountant?: () => void;
  onLoadDemo: () => void;
}

const EXPENSE_TITLE_MAP = new Map(EXPENSE_CODES.map((c) => [c.code, c.title]));
const MONTHS_SHORT_UZ = ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'Iyun', 'Iyul', 'Avg', 'Sen', 'Okt', 'Noy', 'Dek'];
const ALL_12_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const LS_ACC_UI_STATE = 'mmtb_acc_ledger_ui_v1';
const LS_ECO_UI_STATE = 'mmtb_eco_ledger_ui_v1';

function getCurrentCalendarMonth(): number {
  const m = new Date().getMonth() + 1;
  return Math.max(1, Math.min(12, m));
}

function readJsonStorage<T>(key: string): Partial<T> | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Partial<T>) : null;
  } catch {
    return null;
  }
}

function formatAccountShortLabel(group: AccountantAccountGroupOption): string {
  const digits = String(group.centralAccountCode || '').replace(/\D/g, '');
  const tail = digits.length >= 5 ? digits.slice(-5) : digits;
  const cleanName = group.name.replace(/\s*\([^)]*\)\s*/g, '').trim();
  return tail ? `${cleanName} (${tail})` : cleanName;
}

export const SmetaLedgerView: React.FC<SmetaLedgerViewProps> = ({
  role,
  smetaInfo,
  pendingChanges,
  bogchalar,
  accountGroups,
  activeMonth,
  visualDirectives,
  lastUpdatedAt,
  onAccountantSelectionChange,
  onRefreshAccountant,
  onLoadDemo,
}) => {
  const isAccountant = role === 'accountant';

  const expenseSheets = useMemo(() => {
    if (!smetaInfo) return [];
    return smetaInfo.sheetNames.filter((n) => /^\d{2}\s\d{2}\s\d{3}$/.test(n));
  }, [smetaInfo]);

  // Economist state (persisted across page refresh)
  const [selectedSheet, setSelectedSheet] = useState<string>(() => {
    const saved = readJsonStorage<{ selectedSheet: string }>(LS_ECO_UI_STATE);
    return typeof saved?.selectedSheet === 'string' ? saved.selectedSheet : '';
  });
  const [showPastMonths, setShowPastMonths] = useState<boolean>(() => {
    const saved = readJsonStorage<{ showPastMonths: boolean }>(LS_ECO_UI_STATE);
    return Boolean(saved?.showPastMonths);
  });
  const [searchQuery, setSearchQuery] = useState<string>(() => {
    const saved = readJsonStorage<{ searchQuery: string }>(
      role === 'accountant' ? LS_ACC_UI_STATE : LS_ECO_UI_STATE
    );
    return typeof saved?.searchQuery === 'string' ? saved.searchQuery : '';
  });

  // Accountant interactive selection state (persisted across page refresh; defaults to ONLY current calendar month)
  const currentCalendarMonth = useMemo(() => getCurrentCalendarMonth(), []);
  const [accSelectedMonths, setAccSelectedMonths] = useState<number[]>(() => {
    const saved = readJsonStorage<{ selectedMonths: number[] }>(LS_ACC_UI_STATE);
    if (Array.isArray(saved?.selectedMonths)) {
      const valid = saved.selectedMonths.filter((m) => Number.isInteger(m) && m >= 1 && m <= 12);
      if (valid.length > 0) return Array.from(new Set(valid)).sort((a, b) => a - b);
    }
    return [getCurrentCalendarMonth()];
  });
  const [accAccountGroupId, setAccAccountGroupId] = useState<string>(() => {
    const saved = readJsonStorage<{ accountGroupId: string }>(LS_ACC_UI_STATE);
    return typeof saved?.accountGroupId === 'string' && saved.accountGroupId.trim()
      ? saved.accountGroupId
      : 'ALL';
  });
  // null means "all sheets within the chosen Hisob raqam selected"
  const [accSelectedSheets, setAccSelectedSheets] = useState<string[] | null>(() => {
    const saved = readJsonStorage<{ selectedSheets: string[] | null }>(LS_ACC_UI_STATE);
    if (Array.isArray(saved?.selectedSheets)) {
      return saved.selectedSheets.filter((s) => typeof s === 'string');
    }
    return null;
  });
  const [accMultiMonthTab, setAccMultiMonthTab] = useState<string>(() => {
    const saved = readJsonStorage<{ multiMonthTab: string }>(LS_ACC_UI_STATE);
    return typeof saved?.multiMonthTab === 'string' && saved.multiMonthTab.trim()
      ? saved.multiMonthTab
      : 'ALL_SUMMARY';
  });

  // Click-to-copy visual feedback state
  const [copiedInfo, setCopiedInfo] = useState<{ cellKey: string; display: string } | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const handleCopyMoney = useCallback(
    (value: number, cellKey: string, event?: React.MouseEvent) => {
      if (event) event.stopPropagation();
      const rawText = formatMoneyForClipboard(value);
      const displayText = formatMoney(value);
      void copyTextToClipboard(rawText);
      setCopiedInfo({ cellKey, display: displayText });
      if (copyTimerRef.current) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedInfo(null);
      }, 1500);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Persist Economist ledger UI state across page refreshes
  useEffect(() => {
    if (isAccountant) return;
    try {
      localStorage.setItem(
        LS_ECO_UI_STATE,
        JSON.stringify({ selectedSheet, showPastMonths, searchQuery })
      );
    } catch {
      // ignore storage quota
    }
  }, [isAccountant, selectedSheet, showPastMonths, searchQuery]);

  // Persist Accountant filter & selection state across page refreshes
  useEffect(() => {
    if (!isAccountant) return;
    try {
      localStorage.setItem(
        LS_ACC_UI_STATE,
        JSON.stringify({
          accountGroupId: accAccountGroupId,
          selectedMonths: accSelectedMonths,
          selectedSheets: accSelectedSheets,
          multiMonthTab: accMultiMonthTab,
          searchQuery,
        })
      );
    } catch {
      // ignore storage quota
    }
  }, [
    isAccountant,
    accAccountGroupId,
    accSelectedMonths,
    accSelectedSheets,
    accMultiMonthTab,
    searchQuery,
  ]);

  const resolvedAccountGroups = useMemo<AccountantAccountGroupOption[]>(
    () => (accountGroups && accountGroups.length > 0 ? accountGroups : getDefaultAccountantAccountGroups()),
    [accountGroups]
  );

  // Keep accAccountGroupId valid if groups change
  useEffect(() => {
    if (accAccountGroupId !== 'ALL' && !resolvedAccountGroups.some((g) => g.id === accAccountGroupId)) {
      setAccAccountGroupId('ALL');
    }
  }, [accAccountGroupId, resolvedAccountGroups]);

  // Moddalar belonging to the currently chosen Hisob raqam
  const scopedAccSheetNames = useMemo(
    () => filterSheetsByAccountGroup(expenseSheets, accAccountGroupId, resolvedAccountGroups),
    [expenseSheets, accAccountGroupId, resolvedAccountGroups]
  );

  // Keep selected sheets synced with available sheets within the selected Hisob raqam
  const effectiveAccSheets = useMemo(() => {
    if (accSelectedSheets === null) return scopedAccSheetNames;
    return scopedAccSheetNames.filter((sh) => accSelectedSheets.includes(sh));
  }, [accSelectedSheets, scopedAccSheetNames]);

  const effectiveAccMonths = useMemo(() => {
    const valid = accSelectedMonths.filter((m) => m >= 1 && m <= 12).sort((a, b) => a - b);
    return valid.length > 0 ? valid : [currentCalendarMonth];
  }, [accSelectedMonths, currentCalendarMonth]);

  // Sync active Accountant selection up to the unified top header bar for Excel export
  useEffect(() => {
    if (!isAccountant || !onAccountantSelectionChange) return;
    onAccountantSelectionChange({
      selectedMonths: effectiveAccMonths,
      selectedSheets: effectiveAccSheets,
    });
  }, [isAccountant, onAccountantSelectionChange, effectiveAccMonths, effectiveAccSheets]);

  const effectiveSheet = useMemo(() => {
    if (selectedSheet === 'ALL_SUMMARY') return 'ALL_SUMMARY';
    if (selectedSheet && expenseSheets.includes(selectedSheet)) return selectedSheet;
    return expenseSheets[0] ?? 'ALL_SUMMARY';
  }, [selectedSheet, expenseSheets]);

  const visibleMonthsEconomist = useMemo(() => {
    if (showPastMonths || activeMonth <= 1) return ALL_12_MONTHS;
    return ALL_12_MONTHS.filter((m) => m >= activeMonth);
  }, [showPastMonths, activeMonth]);

  const hiddenCount = Math.max(0, activeMonth - 1);

  const allLedgers = useMemo(() => {
    if (!smetaInfo) return [];
    const list: Array<{
      sheet: string;
      title: string;
      ledger: NonNullable<ReturnType<typeof buildSheetLedgerData>>;
      directive?: SheetVisualDirective;
    }> = [];
    for (const sh of expenseSheets) {
      const ledger = buildSheetLedgerData(smetaInfo, sh, pendingChanges, bogchalar);
      if (ledger) {
        list.push({
          sheet: sh,
          title: EXPENSE_TITLE_MAP.get(sh) || '',
          ledger,
          directive: visualDirectives[sh],
        });
      }
    }
    return list;
  }, [smetaInfo, expenseSheets, pendingChanges, bogchalar, visualDirectives]);

  const scopedAccLedgers = useMemo(() => {
    const set = new Set(scopedAccSheetNames);
    return allLedgers.filter((item) => set.has(item.sheet));
  }, [allLedgers, scopedAccSheetNames]);

  const selectedAccLedgers = useMemo(() => {
    const set = new Set(effectiveAccSheets);
    return scopedAccLedgers.filter((item) => set.has(item.sheet));
  }, [scopedAccLedgers, effectiveAccSheets]);

  const activeLedgerItem = useMemo(() => {
    if (effectiveSheet === 'ALL_SUMMARY') return null;
    return allLedgers.find((x) => x.sheet === effectiveSheet) ?? null;
  }, [allLedgers, effectiveSheet]);

  const filteredKindergartenRows = useMemo(() => {
    if (!activeLedgerItem) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeLedgerItem.ledger.rows;
    return activeLedgerItem.ledger.rows.filter(
      (r) => String(r.bogchaNum) === q || `${r.bogchaNum}-mtt`.includes(q)
    );
  }, [activeLedgerItem, searchQuery]);

  // Economist summary totals
  const summaryGrandTotals = useMemo(() => {
    const map: Record<number, { smeta: number; delta: number; kassa: number; qoldiq: number }> = {};
    for (let m = 1; m <= 12; m++) {
      let smeta = 0;
      let delta = 0;
      let kassa = 0;
      let qoldiq = 0;
      for (const item of allLedgers) {
        const t = item.ledger.totalsByMonth[m];
        if (!t) continue;
        smeta += t.smeta;
        delta += t.delta;
        kassa += t.kassa;
        qoldiq += t.qoldiq;
      }
      map[m] = {
        smeta: Math.round(smeta * 100) / 100,
        delta: Math.round(delta * 100) / 100,
        kassa: Math.round(kassa * 100) / 100,
        qoldiq: Math.round(qoldiq * 100) / 100,
      };
    }
    return map;
  }, [allLedgers]);

  // Accountant multi-month summary totals across ONLY selected moddalar
  const accSummaryGrandTotals = useMemo(() => {
    const map: Record<number, number> = {};
    for (let m = 1; m <= 12; m++) {
      let qoldiq = 0;
      for (const item of selectedAccLedgers) {
        qoldiq += item.ledger.totalsByMonth[m]?.qoldiq ?? 0;
      }
      map[m] = Math.round(qoldiq * 100) / 100;
    }
    return map;
  }, [selectedAccLedgers]);

  // Accountant 1-month unified matrix (Rows = 32 MTT, Columns = selected moddalar + Jami)
  const accSingleMonthMatrix = useMemo(() => {
    if (!isAccountant || effectiveAccMonths.length !== 1 || selectedAccLedgers.length === 0) {
      return null;
    }
    const monthNum = effectiveAccMonths[0];
    const baseRows = selectedAccLedgers[0].ledger.rows;
    const q = searchQuery.trim().toLowerCase();

    const rows: Array<{
      bogchaNum: number;
      bySheet: Record<string, number>;
      rowTotal: number;
    }> = [];

    const colTotals: Record<string, number> = {};
    for (const item of selectedAccLedgers) colTotals[item.sheet] = 0;
    let grandTotal = 0;

    for (const br of baseRows) {
      if (q && String(br.bogchaNum) !== q && !`${br.bogchaNum}-mtt`.includes(q)) continue;
      const bySheet: Record<string, number> = {};
      let rowTotal = 0;
      for (const item of selectedAccLedgers) {
        const found = item.ledger.rows.find((r) => r.bogchaNum === br.bogchaNum);
        const val = found?.months[monthNum]?.qoldiq ?? 0;
        bySheet[item.sheet] = val;
        colTotals[item.sheet] = Math.round((colTotals[item.sheet] + val) * 100) / 100;
        rowTotal = Math.round((rowTotal + val) * 100) / 100;
      }
      grandTotal = Math.round((grandTotal + rowTotal) * 100) / 100;
      rows.push({ bogchaNum: br.bogchaNum, bySheet, rowTotal });
    }

    return {
      monthNum,
      monthName: MONTHS_UZ[monthNum - 1],
      rows,
      colTotals,
      grandTotal,
    };
  }, [isAccountant, effectiveAccMonths, selectedAccLedgers, searchQuery]);

  // Active sub-tab for Accountant when >1 month & >1 modda selected
  const effectiveAccMultiTab = useMemo(() => {
    if (selectedAccLedgers.length === 1) return selectedAccLedgers[0].sheet;
    if (accMultiMonthTab === 'ALL_SUMMARY') return 'ALL_SUMMARY';
    if (selectedAccLedgers.some((x) => x.sheet === accMultiMonthTab)) return accMultiMonthTab;
    return 'ALL_SUMMARY';
  }, [selectedAccLedgers, accMultiMonthTab]);

  const activeAccMultiLedgerItem = useMemo(() => {
    if (effectiveAccMultiTab === 'ALL_SUMMARY') return null;
    return selectedAccLedgers.find((x) => x.sheet === effectiveAccMultiTab) ?? null;
  }, [selectedAccLedgers, effectiveAccMultiTab]);

  const filteredAccMultiRows = useMemo(() => {
    if (!activeAccMultiLedgerItem) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeAccMultiLedgerItem.ledger.rows;
    return activeAccMultiLedgerItem.ledger.rows.filter(
      (r) => String(r.bogchaNum) === q || `${r.bogchaNum}-mtt`.includes(q)
    );
  }, [activeAccMultiLedgerItem, searchQuery]);

  const errorSheetsCount = useMemo(
    () => Object.values(visualDirectives).filter((d) => d.status === 'error').length,
    [visualDirectives]
  );

  const formattedUpdatedAt = formatUpdatedAtUz(lastUpdatedAt);

  const handleToggleAccMonth = (m: number) => {
    setAccSelectedMonths((prev) => {
      if (prev.includes(m)) {
        // Keep at least 1 month active
        return prev.length > 1 ? prev.filter((x) => x !== m) : prev;
      }
      return [...prev, m].sort((a, b) => a - b);
    });
  };

  const handleSelectAccAccountGroup = (groupId: string) => {
    setAccAccountGroupId(groupId);
    setAccSelectedSheets(null);
    setAccMultiMonthTab('ALL_SUMMARY');
  };

  const handleToggleAccSheet = (sh: string) => {
    setAccSelectedSheets((prev) => {
      const current = prev === null ? scopedAccSheetNames : prev;
      if (current.includes(sh)) {
        return current.filter((x) => x !== sh);
      }
      return [...current, sh];
    });
  };

  if (!smetaInfo || allLedgers.length === 0) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-6">
        <div className="space-y-1.5 max-w-xl">
          <h1 className="text-xl font-semibold text-slate-900">
            {isAccountant ? 'Smeta Qoldiqlari' : 'Smeta hisobi (sayt ichida)'}
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            {isAccountant
              ? 'Hali joriy yil uchun qoldiqlar e’lon qilinmagan. Ma’lumotlar yangilangach, 32 ta bog‘chaning oylar kesimidagi qoldiqlari shu yerda ko‘rinadi.'
              : 'Avval «Smeta va Kassa» bo‘limida Amaldagi Smeta faylini yuklang yoki namuna ma’lumotlarni oching.'}
          </p>
          <div className="inline-flex items-center gap-1.5 text-xs text-slate-500 pt-1">
            <Clock className="w-3.5 h-3.5 text-teal-700 shrink-0" />
            <span>Oxirgi yangilangan:</span>
            <span className="font-mono font-semibold text-slate-800 tabular-nums">{formattedUpdatedAt}</span>
          </div>
        </div>
        {isAccountant ? (
          onRefreshAccountant && (
            <button
              type="button"
              onClick={onRefreshAccountant}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Ma’lumotlarni yangilash
            </button>
          )
        ) : (
          <button
            type="button"
            onClick={onLoadDemo}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Database className="w-4 h-4" />
            Namuna ma’lumotlarni yuklash
          </button>
        )}
      </section>
    );
  }

  const activeMonthName = MONTHS_UZ[activeMonth - 1];

  // =========================================================================
  // ACCOUNTANT (BUXGALTER) CLEAN, FULL-WIDTH HISOB RAQAM + OYLAR + MODDALAR
  // =========================================================================
  if (isAccountant) {
    const isSingleMonth = effectiveAccMonths.length === 1;
    const singleMonthName = MONTHS_UZ[effectiveAccMonths[0] - 1];
    const allScopedSheetsSelected =
      scopedAccLedgers.length > 0 && effectiveAccSheets.length === scopedAccLedgers.length;
    const activeAccountGroup =
      accAccountGroupId === 'ALL'
        ? null
        : resolvedAccountGroups.find((g) => g.id === accAccountGroupId) ?? null;

    return (
      <div className="space-y-4">
        {/* Compact Filter Bar: Hisob raqam + Oylar + Moddalar (wrapped comfortably so all moddalar stay visible!) */}
        <section className="bg-white border border-slate-200 rounded-xl px-4 py-3.5 space-y-3">
          {/* Row 1: Hisob raqam selector */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <span className="text-xs font-semibold text-slate-700 w-24 shrink-0">Hisob raqam</span>
            <div
              className="flex-1 flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Hisob raqamni tanlash"
            >
              <button
                type="button"
                aria-pressed={accAccountGroupId === 'ALL'}
                onClick={() => handleSelectAccAccountGroup('ALL')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  accAccountGroupId === 'ALL'
                    ? 'bg-teal-700 text-white border-teal-700'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                Barchasi ({allLedgers.length})
              </button>
              {resolvedAccountGroups.map((group) => {
                const active = accAccountGroupId === group.id;
                const count = filterSheetsByAccountGroup(
                  expenseSheets,
                  group.id,
                  resolvedAccountGroups
                ).length;
                return (
                  <button
                    key={group.id}
                    type="button"
                    aria-pressed={active}
                    title={`${group.name} — ${group.centralAccountCode}`}
                    onClick={() => handleSelectAccAccountGroup(group.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    {formatAccountShortLabel(group)} · {count}
                  </button>
                );
              })}
            </div>
            {activeAccountGroup && (
              <span className="hidden xl:inline font-mono text-[11px] text-slate-500 whitespace-nowrap shrink-0">
                {activeAccountGroup.centralAccountCode}
              </span>
            )}
          </div>

          <hr className="border-slate-100" />

          {/* Row 2: 12 Months ONLY in ONE horizontal row (default: current calendar month) */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <span className="text-xs font-semibold text-slate-700 w-24 shrink-0">Oylar</span>
            <div
              className="flex-1 flex items-center gap-1 flex-nowrap overflow-x-auto pb-0.5"
              role="group"
              aria-label="Oylarni tanlash"
            >
              {ALL_12_MONTHS.map((m) => {
                const active = effectiveAccMonths.includes(m);
                return (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleToggleAccMonth(m)}
                    title={active ? `${MONTHS_UZ[m - 1]} (ko‘rinmoqda)` : `${MONTHS_UZ[m - 1]} (skrit)`}
                    className={`flex-1 min-w-[44px] px-2 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer text-center ${
                      active
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100 hover:text-slate-800'
                    }`}
                  >
                    {MONTHS_SHORT_UZ[m - 1]}
                  </button>
                );
              })}
            </div>
          </div>

          <hr className="border-slate-100" />

          {/* Row 3: Moddalar — comfortable multi-line wrapped grid so every modda is immediately clickable */}
          <div className="flex flex-col sm:flex-row sm:items-start gap-2">
            <span className="text-xs font-semibold text-slate-700 w-24 shrink-0 sm:pt-1.5">Moddalar</span>
            <div
              className="flex-1 min-w-0 flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Moddalarni tanlash"
            >
              <button
                type="button"
                onClick={() => setAccSelectedSheets(allScopedSheetsSelected ? [] : null)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  allScopedSheetsSelected
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {allScopedSheetsSelected ? 'Tozalash' : 'Hammasi'}
              </button>
              {scopedAccLedgers.length === 0 ? (
                <span className="text-xs text-slate-400 whitespace-nowrap">
                  Bu hisob raqamda moddalar topilmadi
                </span>
              ) : (
                scopedAccLedgers.map((item) => {
                  const isChecked = effectiveAccSheets.includes(item.sheet);
                  const isError = item.directive?.status === 'error';
                  return (
                    <button
                      key={item.sheet}
                      type="button"
                      aria-pressed={isChecked}
                      title={item.title || item.sheet}
                      onClick={() => handleToggleAccSheet(item.sheet)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-mono font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isChecked
                          ? isError
                            ? 'bg-amber-400 text-slate-950 border-amber-500'
                            : 'bg-teal-700 text-white border-teal-700'
                          : isError
                            ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                            : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100 hover:text-slate-800'
                      }`}
                    >
                      {isError && <AlertTriangle className="w-3 h-3 shrink-0" />}
                      <span>{item.sheet}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Crisp 1-line summary */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] text-slate-500">
            <span>
              {selectedAccLedgers.length === 0
                ? 'Kamida bitta modda tanlang.'
                : isSingleMonth
                  ? `${singleMonthName} · ${selectedAccLedgers.length} ta modda — bitta varaqda ko‘rinadi va yuklanadi · Summa ustiga bosib nusxalang`
                  : `${effectiveAccMonths.length} ta oy · ${selectedAccLedgers.length} ta modda — Excelda har bir modda alohida varaqda yuklanadi · Summa ustiga bosib nusxalang`}
            </span>
            <span className="font-mono text-slate-600">
              {effectiveAccMonths.length}/12 oy · {selectedAccLedgers.length}/{scopedAccLedgers.length} modda
            </span>
          </div>
        </section>

        {/* Main Accountant Table */}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {selectedAccLedgers.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm text-slate-600">
                Jadvalni ko‘rish va Excel yuklab olish uchun yuqoridan kerakli moddalarni tanlang.
              </p>
              {scopedAccLedgers.length > 0 && (
                <button
                  type="button"
                  onClick={() => setAccSelectedSheets(null)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                >
                  Barcha moddalarni tanlash
                </button>
              )}
            </div>
          ) : isSingleMonth && accSingleMonthMatrix ? (
            /* CASE A: 1 Month Selected -> Single Unified Matrix (Wide Month Banner on Row 1, Moddalar on Row 2, Bog‘cha on Col 1) */
            <>
              <div className="px-5 py-3 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="text-xs font-medium text-slate-600">
                  <span className="font-semibold text-slate-900">{accSingleMonthMatrix.monthName}</span>
                  {activeAccountGroup && (
                    <>
                      {' · '}
                      <span className="text-teal-800 font-medium">
                        {formatAccountShortLabel(activeAccountGroup)}
                      </span>
                    </>
                  )}
                  {' · '}
                  {selectedAccLedgers.length} ta modda · 32 ta bog‘cha
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="MTT raqami (masalan, 5)..."
                    aria-label="Bog‘cha raqami bo‘yicha qidirish"
                    className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-teal-600 w-52"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-teal-50/70 text-xs font-semibold text-teal-950">
                      <th
                        rowSpan={2}
                        className="py-2.5 px-4 whitespace-nowrap sticky left-0 bg-slate-50 text-slate-700 z-10 border-r border-slate-200"
                      >
                        Bog‘cha
                      </th>
                      <th
                        colSpan={selectedAccLedgers.length + (selectedAccLedgers.length > 1 ? 1 : 0)}
                        className="py-2 px-4 text-center text-sm font-semibold tracking-wide whitespace-nowrap"
                      >
                        {accSingleMonthMatrix.monthName}
                      </th>
                    </tr>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                      {selectedAccLedgers.map((item) => (
                        <th
                          key={item.sheet}
                          title={item.title || item.sheet}
                          className={`py-2 px-4 text-right font-mono whitespace-nowrap border-l border-slate-200 ${
                            item.directive?.status === 'error' ? 'bg-amber-50 text-amber-950' : ''
                          }`}
                        >
                          {item.sheet}
                        </th>
                      ))}
                      {selectedAccLedgers.length > 1 && (
                        <th className="py-2 px-4 text-right font-semibold text-slate-900 whitespace-nowrap border-l border-slate-200 bg-slate-100/70">
                          Jami
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {accSingleMonthMatrix.rows.map((row) => (
                      <tr key={row.bogchaNum} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap sticky left-0 bg-white border-r border-slate-200">
                          {row.bogchaNum}-MTT
                        </td>
                        {selectedAccLedgers.map((item) => {
                          const val = row.bySheet[item.sheet] ?? 0;
                          const ck = `acc1:${row.bogchaNum}:${item.sheet}`;
                          const isCopied = copiedInfo?.cellKey === ck;
                          return (
                            <td
                              key={item.sheet}
                              title="Nusxalash uchun bosing"
                              onClick={(e) => handleCopyMoney(val, ck, e)}
                              className={`py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap border-l border-slate-100 cursor-copy transition-colors hover:bg-teal-50/70 ${
                                isCopied
                                  ? 'ring-2 ring-inset ring-teal-500 bg-teal-50 text-teal-950 font-semibold'
                                  : val < 0
                                    ? 'text-red-600 font-semibold'
                                    : 'text-slate-800'
                              }`}
                            >
                              {formatMoney(val)}
                            </td>
                          );
                        })}
                        {selectedAccLedgers.length > 1 && (
                          <td
                            title="Nusxalash uchun bosing"
                            onClick={(e) => handleCopyMoney(row.rowTotal, `acc1:${row.bogchaNum}:total`, e)}
                            className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap border-l border-slate-200 cursor-copy transition-colors hover:bg-teal-50/70 ${
                              copiedInfo?.cellKey === `acc1:${row.bogchaNum}:total`
                                ? 'ring-2 ring-inset ring-teal-500 bg-teal-50 text-teal-950'
                                : row.rowTotal < 0
                                  ? 'text-red-600 bg-slate-50/60'
                                  : 'text-slate-950 bg-slate-50/60'
                            }`}
                          >
                            {formatMoney(row.rowTotal)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900">
                      <td className="py-3 px-4 sticky left-0 bg-slate-50 border-r border-slate-200 whitespace-nowrap">
                        Jami ({accSingleMonthMatrix.rows.length})
                      </td>
                      {selectedAccLedgers.map((item) => {
                        const val = accSingleMonthMatrix.colTotals[item.sheet] ?? 0;
                        const ck = `acc1:foot:${item.sheet}`;
                        return (
                          <td
                            key={item.sheet}
                            title="Nusxalash uchun bosing"
                            onClick={(e) => handleCopyMoney(val, ck, e)}
                            className={`py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap border-l border-slate-200 cursor-copy transition-colors hover:bg-teal-50/70 ${
                              copiedInfo?.cellKey === ck ? 'ring-2 ring-inset ring-teal-500 bg-teal-50' : ''
                            }`}
                          >
                            {formatMoney(val)}
                          </td>
                        );
                      })}
                      {selectedAccLedgers.length > 1 && (
                        <td
                          title="Nusxalash uchun bosing"
                          onClick={(e) => handleCopyMoney(accSingleMonthMatrix.grandTotal, 'acc1:foot:grand', e)}
                          className={`py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap border-l border-slate-200 bg-teal-50/60 text-teal-950 cursor-copy transition-colors hover:bg-teal-100/70 ${
                            copiedInfo?.cellKey === 'acc1:foot:grand' ? 'ring-2 ring-inset ring-teal-500' : ''
                          }`}
                        >
                          {formatMoney(accSingleMonthMatrix.grandTotal)}
                        </td>
                      )}
                    </tr>
                  </tfoot>
                </table>
              </div>
            </>
          ) : (
            /* CASE B: >1 Month Selected -> Compact dropdown switcher (NO duplicate modda pills!) */
            <>
              <div className="px-5 py-3 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                {selectedAccLedgers.length > 1 ? (
                  <div className="flex items-center gap-2 min-w-0">
                    {effectiveAccMultiTab !== 'ALL_SUMMARY' && (
                      <button
                        type="button"
                        onClick={() => setAccMultiMonthTab('ALL_SUMMARY')}
                        className="px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        ← Umumiy
                      </button>
                    )}
                    <select
                      aria-label="Jadval ko‘rinishini tanlash"
                      value={effectiveAccMultiTab}
                      onChange={(e) => setAccMultiMonthTab(e.target.value)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600 max-w-full sm:max-w-md cursor-pointer"
                    >
                      <option value="ALL_SUMMARY">
                        Jami ({selectedAccLedgers.length} ta modda) — Umumiy jadval
                      </option>
                      {selectedAccLedgers.map((item) => (
                        <option key={item.sheet} value={item.sheet}>
                          {item.sheet}{item.title ? ` — ${item.title}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-slate-900">
                      {selectedAccLedgers[0].sheet}
                    </span>
                    {selectedAccLedgers[0].title && (
                      <span className="text-slate-500">· {selectedAccLedgers[0].title}</span>
                    )}
                  </div>
                )}

                {effectiveAccMultiTab !== 'ALL_SUMMARY' && (
                  <div className="relative shrink-0">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="MTT raqami (masalan, 5)..."
                      aria-label="Bog‘cha raqami bo‘yicha qidirish"
                      className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-teal-600 w-52"
                    />
                  </div>
                )}
              </div>

              {effectiveAccMultiTab === 'ALL_SUMMARY' ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                        <th className="py-2.5 px-4 whitespace-nowrap sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                          Modda
                        </th>
                        <th className="py-2.5 px-4 whitespace-nowrap border-r border-slate-200">Nomi</th>
                        {effectiveAccMonths.map((m) => (
                          <th
                            key={m}
                            className={`py-2.5 px-4 text-right whitespace-nowrap ${
                              m === activeMonth ? 'text-teal-800 bg-teal-50/60' : ''
                            }`}
                          >
                            {MONTHS_UZ[m - 1]}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {selectedAccLedgers.map((item) => {
                        const isError = item.directive?.status === 'error';
                        return (
                          <tr
                            key={item.sheet}
                            onClick={() => setAccMultiMonthTab(item.sheet)}
                            className={`cursor-pointer transition-colors ${
                              isError ? 'bg-amber-50/70 hover:bg-amber-100/70' : 'hover:bg-slate-50'
                            }`}
                          >
                            <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap sticky left-0 bg-inherit border-r border-slate-100">
                              <span className="inline-flex items-center gap-1.5">
                                {isError && <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />}
                                {item.sheet}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-slate-600 max-w-xs truncate border-r border-slate-100">
                              {item.title || '—'}
                              {isError && item.directive?.reason && (
                                <span className="block text-[11px] text-amber-800 font-medium">
                                  {item.directive.reason}
                                </span>
                              )}
                            </td>
                            {effectiveAccMonths.map((m) => {
                              const val = item.ledger.totalsByMonth[m]?.qoldiq ?? 0;
                              const ck = `accsum:${item.sheet}:${m}`;
                              return (
                                <td
                                  key={m}
                                  title="Nusxalash uchun bosing"
                                  onClick={(e) => handleCopyMoney(val, ck, e)}
                                  className={`py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap cursor-copy transition-colors hover:bg-teal-50/70 ${
                                    copiedInfo?.cellKey === ck
                                      ? 'ring-2 ring-inset ring-teal-500 bg-teal-50 text-teal-950 font-semibold'
                                      : val < 0
                                        ? 'text-red-600 font-semibold'
                                        : m === activeMonth
                                          ? 'text-slate-950 font-semibold bg-teal-50/30'
                                          : 'text-slate-700'
                                  }`}
                                >
                                  {formatMoney(val)}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900">
                        <td className="py-3 px-4 sticky left-0 bg-slate-50 border-r border-slate-200">Jami</td>
                        <td className="py-3 px-4 text-slate-500 border-r border-slate-200">
                          {selectedAccLedgers.length} ta modda
                        </td>
                        {effectiveAccMonths.map((m) => {
                          const val = accSummaryGrandTotals[m] ?? 0;
                          const ck = `accsum:foot:${m}`;
                          return (
                            <td
                              key={m}
                              title="Nusxalash uchun bosing"
                              onClick={(e) => handleCopyMoney(val, ck, e)}
                              className={`py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap cursor-copy transition-colors hover:bg-teal-50/70 ${
                                copiedInfo?.cellKey === ck
                                  ? 'ring-2 ring-inset ring-teal-500 bg-teal-50'
                                  : m === activeMonth
                                    ? 'bg-teal-50/60 text-teal-950'
                                    : ''
                              }`}
                            >
                              {formatMoney(val)}
                            </td>
                          );
                        })}
                      </tr>
                    </tfoot>
                  </table>
                </div>
              ) : activeAccMultiLedgerItem ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                        <th className="py-2.5 px-4 whitespace-nowrap sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                          Bog‘cha
                        </th>
                        {effectiveAccMonths.map((m) => (
                          <th
                            key={m}
                            className={`py-2.5 px-4 text-right whitespace-nowrap ${
                              m === activeMonth ? 'text-teal-800 bg-teal-50/60' : ''
                            }`}
                          >
                            {MONTHS_UZ[m - 1]}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {filteredAccMultiRows.map((row) => (
                        <tr key={row.bogchaNum} className="hover:bg-slate-50/80">
                          <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap sticky left-0 bg-white border-r border-slate-200">
                            {row.bogchaNum}-MTT
                          </td>
                          {effectiveAccMonths.map((m) => {
                            const cell = row.months[m];
                            const val = cell?.qoldiq ?? 0;
                            const ck = `accm:${row.bogchaNum}:${m}`;
                            return (
                              <td
                                key={m}
                                title="Nusxalash uchun bosing"
                                onClick={(e) => handleCopyMoney(val, ck, e)}
                                className={`py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap cursor-copy transition-colors hover:bg-teal-50/70 ${
                                  copiedInfo?.cellKey === ck
                                    ? 'ring-2 ring-inset ring-teal-500 bg-teal-50 text-teal-950 font-semibold'
                                    : val < 0
                                      ? 'text-red-600 font-semibold'
                                      : m === activeMonth
                                        ? 'text-slate-950 font-semibold bg-teal-50/20'
                                        : 'text-slate-700'
                                }`}
                              >
                                {formatMoney(val)}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900">
                        <td className="py-3 px-4 sticky left-0 bg-slate-50 border-r border-slate-200">
                          Jami ({filteredAccMultiRows.length})
                        </td>
                        {effectiveAccMonths.map((m) => {
                          const val = activeAccMultiLedgerItem.ledger.totalsByMonth[m]?.qoldiq ?? 0;
                          const ck = `accm:foot:${m}`;
                          return (
                            <td
                              key={m}
                              title="Nusxalash uchun bosing"
                              onClick={(e) => handleCopyMoney(val, ck, e)}
                              className={`py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap cursor-copy transition-colors hover:bg-teal-50/70 ${
                                copiedInfo?.cellKey === ck
                                  ? 'ring-2 ring-inset ring-teal-500 bg-teal-50'
                                  : m === activeMonth
                                    ? 'bg-teal-50/60 text-teal-950'
                                    : ''
                              }`}
                            >
                              {formatMoney(val)}
                            </td>
                          );
                        })}
                      </tr>
                    </tfoot>
                  </table>
                </div>
              ) : null}
            </>
          )}
        </section>

        {copiedInfo && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-5 right-5 z-50 inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium shadow-lg"
          >
            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Nusxalandi:</span>
            <span className="font-mono font-semibold tabular-nums">{copiedInfo.display}</span>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // ECONOMIST (IQTISODCHI) FULL-COLUMN LEDGER VIEW (UNCHANGED)
  // =========================================================================
  const getEconomistColsForMonth = (m: number): SheetColumnDef[] => {
    if (!activeLedgerItem) return [];
    const cols = activeLedgerItem.ledger.columnsByMonth?.[m];
    if (cols && cols.length > 0) return cols;
    return [
      { col: m * 10 + 1, label: 'Smeta', role: 'smeta' },
      { col: m * 10 + 2, label: '+/-', role: 'delta' },
      { col: m * 10 + 3, label: 'Kassa', role: 'kassa' },
      { col: m * 10 + 4, label: 'Qoldiq', role: 'qoldiq' },
    ];
  };

  const readEconomistCell = (
    row: NonNullable<typeof activeLedgerItem>['ledger']['rows'][number],
    m: number,
    colDef: SheetColumnDef
  ): { value: number; changed: boolean } => {
    if (row.byCol && row.byCol[colDef.col] !== undefined) {
      return row.byCol[colDef.col];
    }
    const mc = row.months[m];
    if (!mc) return { value: 0, changed: false };
    if (colDef.role === 'smeta') return { value: mc.smeta, changed: false };
    if (colDef.role === 'delta') return { value: mc.delta, changed: false };
    if (colDef.role === 'kassa') return { value: mc.kassa, changed: mc.changed };
    if (colDef.role === 'qoldiq') return { value: mc.qoldiq, changed: mc.changed };
    return { value: 0, changed: false };
  };

  const readEconomistTotal = (m: number, colDef: SheetColumnDef): number => {
    if (!activeLedgerItem) return 0;
    if (
      activeLedgerItem.ledger.totalsByCol &&
      activeLedgerItem.ledger.totalsByCol[colDef.col] !== undefined
    ) {
      return activeLedgerItem.ledger.totalsByCol[colDef.col];
    }
    const tot = activeLedgerItem.ledger.totalsByMonth[m];
    if (!tot) return 0;
    if (colDef.role === 'smeta') return tot.smeta;
    if (colDef.role === 'delta') return tot.delta;
    if (colDef.role === 'kassa') return tot.kassa;
    if (colDef.role === 'qoldiq') return tot.qoldiq;
    return 0;
  };

  return (
    <div className="space-y-6">
      {/* Header Control Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="whitespace-nowrap">Iqtisodchi ko‘rinishi (to‘liq ustunlar)</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-700 truncate">{smetaInfo.fileName}</span>
          </div>
          <h1 className="text-lg font-semibold text-slate-900">
            To‘liq Smeta Jadvali — {activeMonthName}
          </h1>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border bg-slate-50 border-slate-200 text-slate-700">
              <Clock className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span>Oxirgi yangilangan:</span>
              <span className="font-mono font-semibold tabular-nums">{formattedUpdatedAt}</span>
            </span>
            <span className="text-slate-600">
              Smeta, +/- o‘zgarishlar, Avans, Oylik, Kassa va Qoldiq ustunlari to‘liq ·{' '}
              {errorSheetsCount > 0
                ? `${errorSheetsCount} ta varaqda farq bor (sariq rang)`
                : 'Barcha tekshirilgan moddalar mos'}
              .
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={() => setShowPastMonths((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {showPastMonths ? (
                <EyeOff className="w-3.5 h-3.5 text-slate-500" />
              ) : (
                <Eye className="w-3.5 h-3.5 text-teal-700" />
              )}
              {showPastMonths
                ? `Oldingi ${hiddenCount} oyni skrit qilish`
                : `Oldingi ${hiddenCount} oyni ochish (${MONTHS_UZ[0].slice(0, 3)}–${MONTHS_UZ[activeMonth - 2].slice(0, 3)})`}
            </button>
          )}
        </div>
      </section>

      {/* Sheet Tabs Selector */}
      <section
        className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-1.5"
        role="tablist"
        aria-label="Xarajat moddalari varaqlari"
      >
        <button
          type="button"
          role="tab"
          aria-selected={effectiveSheet === 'ALL_SUMMARY'}
          onClick={() => setSelectedSheet('ALL_SUMMARY')}
          className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
            effectiveSheet === 'ALL_SUMMARY'
              ? 'bg-teal-700 text-white border-teal-700'
              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
          }`}
        >
          Barcha moddalar (Jami)
        </button>

        {allLedgers.map((item) => {
          const isSelected = effectiveSheet === item.sheet;
          const isError = item.directive?.status === 'error';
          return (
            <button
              key={item.sheet}
              type="button"
              role="tab"
              aria-selected={isSelected}
              title={item.directive?.reason || item.title}
              onClick={() => setSelectedSheet(item.sheet)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-mono font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                isSelected
                  ? isError
                    ? 'bg-amber-400 text-slate-950 border-amber-500'
                    : 'bg-teal-700 text-white border-teal-700'
                  : isError
                    ? 'bg-amber-100 text-amber-950 border-amber-300 hover:bg-amber-200'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {isError && <AlertTriangle className="w-3 h-3 shrink-0" />}
              <span>{item.sheet}</span>
            </button>
          );
        })}
      </section>

      {/* Main Ledger Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {effectiveSheet === 'ALL_SUMMARY' ? (
          <>
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Barcha xarajat moddalari — Smeta, O‘zgarish (+/-), Kassa va Qoldiq
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Istalgan modda qatorini bosib 32 ta bog‘cha kesimidagi barcha ustunlarni ko‘ring.
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                    <th
                      rowSpan={2}
                      className="py-2 px-4 whitespace-nowrap sticky left-0 bg-slate-50 z-10 border-r border-slate-200"
                    >
                      Modda
                    </th>
                    <th rowSpan={2} className="py-2 px-4 whitespace-nowrap border-r border-slate-200">
                      Nomi
                    </th>
                    {visibleMonthsEconomist.map((m) => (
                      <th
                        key={m}
                        colSpan={4}
                        className={`py-2 px-3 text-center whitespace-nowrap border-l border-slate-200 ${
                          m === activeMonth ? 'bg-teal-50/70 text-teal-900' : ''
                        }`}
                      >
                        {MONTHS_UZ[m - 1]}
                      </th>
                    ))}
                  </tr>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    {visibleMonthsEconomist.map((m) => (
                      <React.Fragment key={m}>
                        <th className="py-1.5 px-3 text-right whitespace-nowrap border-l border-slate-200">Smeta</th>
                        <th className="py-1.5 px-3 text-right whitespace-nowrap">+/-</th>
                        <th className="py-1.5 px-3 text-right whitespace-nowrap">Kassa</th>
                        <th
                          className={`py-1.5 px-3 text-right whitespace-nowrap font-semibold ${
                            m === activeMonth ? 'text-teal-900 bg-teal-50/40' : 'text-slate-700'
                          }`}
                        >
                          Qoldiq
                        </th>
                      </React.Fragment>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {allLedgers.map((item) => {
                    const isError = item.directive?.status === 'error';
                    return (
                      <tr
                        key={item.sheet}
                        onClick={() => setSelectedSheet(item.sheet)}
                        className={`cursor-pointer transition-colors ${
                          isError ? 'bg-amber-50/70 hover:bg-amber-100/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap sticky left-0 bg-inherit border-r border-slate-100">
                          <span className="inline-flex items-center gap-1.5">
                            {isError && <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />}
                            {item.sheet}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 max-w-xs truncate border-r border-slate-100">
                          {item.title || '—'}
                          {isError && item.directive?.reason && (
                            <span className="block text-[11px] text-amber-800 font-medium">
                              {item.directive.reason}
                            </span>
                          )}
                        </td>
                        {visibleMonthsEconomist.map((m) => {
                          const t = item.ledger.totalsByMonth[m];
                          const smetaVal = t?.smeta ?? 0;
                          const deltaVal = t?.delta ?? 0;
                          const kassaVal = t?.kassa ?? 0;
                          const qoldiqVal = t?.qoldiq ?? 0;
                          return (
                            <React.Fragment key={m}>
                              <td
                                title="Nusxalash uchun bosing"
                                onClick={(e) => handleCopyMoney(smetaVal, `ecosum:${item.sheet}:${m}:s`, e)}
                                className={`py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap border-l border-slate-100 cursor-copy hover:bg-teal-50/70 ${
                                  copiedInfo?.cellKey === `ecosum:${item.sheet}:${m}:s` ? 'ring-2 ring-inset ring-teal-500 bg-teal-50' : ''
                                }`}
                              >
                                {formatMoney(smetaVal)}
                              </td>
                              <td
                                title="Nusxalash uchun bosing"
                                onClick={(e) => handleCopyMoney(deltaVal, `ecosum:${item.sheet}:${m}:d`, e)}
                                className={`py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap cursor-copy hover:bg-teal-50/70 ${
                                  copiedInfo?.cellKey === `ecosum:${item.sheet}:${m}:d` ? 'ring-2 ring-inset ring-teal-500 bg-teal-50' : ''
                                }`}
                              >
                                {formatMoney(deltaVal)}
                              </td>
                              <td
                                title="Nusxalash uchun bosing"
                                onClick={(e) => handleCopyMoney(kassaVal, `ecosum:${item.sheet}:${m}:k`, e)}
                                className={`py-2.5 px-3 text-right font-mono tabular-nums text-teal-800 whitespace-nowrap cursor-copy hover:bg-teal-50/70 ${
                                  copiedInfo?.cellKey === `ecosum:${item.sheet}:${m}:k` ? 'ring-2 ring-inset ring-teal-500 bg-teal-50' : ''
                                }`}
                              >
                                {formatMoney(kassaVal)}
                              </td>
                              <td
                                title="Nusxalash uchun bosing"
                                onClick={(e) => handleCopyMoney(qoldiqVal, `ecosum:${item.sheet}:${m}:q`, e)}
                                className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap cursor-copy hover:bg-teal-50/70 ${
                                  copiedInfo?.cellKey === `ecosum:${item.sheet}:${m}:q`
                                    ? 'ring-2 ring-inset ring-teal-500 bg-teal-50 text-teal-950'
                                    : qoldiqVal < 0
                                      ? 'text-red-600'
                                      : m === activeMonth
                                        ? 'text-slate-950 bg-teal-50/30'
                                        : 'text-slate-900'
                                }`}
                              >
                                {formatMoney(qoldiqVal)}
                              </td>
                            </React.Fragment>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900">
                    <td className="py-3 px-4 sticky left-0 bg-slate-50 border-r border-slate-200">Jami</td>
                    <td className="py-3 px-4 text-slate-500 border-r border-slate-200">{allLedgers.length} ta modda</td>
                    {visibleMonthsEconomist.map((m) => {
                      const gt = summaryGrandTotals[m];
                      return (
                        <React.Fragment key={m}>
                          <td
                            title="Nusxalash uchun bosing"
                            onClick={(e) => handleCopyMoney(gt?.smeta ?? 0, `ecosum:f:${m}:s`, e)}
                            className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap border-l border-slate-200 cursor-copy hover:bg-teal-50/70"
                          >
                            {formatMoney(gt?.smeta ?? 0)}
                          </td>
                          <td
                            title="Nusxalash uchun bosing"
                            onClick={(e) => handleCopyMoney(gt?.delta ?? 0, `ecosum:f:${m}:d`, e)}
                            className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap cursor-copy hover:bg-teal-50/70"
                          >
                            {formatMoney(gt?.delta ?? 0)}
                          </td>
                          <td
                            title="Nusxalash uchun bosing"
                            onClick={(e) => handleCopyMoney(gt?.kassa ?? 0, `ecosum:f:${m}:k`, e)}
                            className="py-3 px-3 text-right font-mono tabular-nums text-teal-900 whitespace-nowrap cursor-copy hover:bg-teal-50/70"
                          >
                            {formatMoney(gt?.kassa ?? 0)}
                          </td>
                          <td
                            title="Nusxalash uchun bosing"
                            onClick={(e) => handleCopyMoney(gt?.qoldiq ?? 0, `ecosum:f:${m}:q`, e)}
                            className={`py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap cursor-copy hover:bg-teal-50/70 ${
                              m === activeMonth ? 'bg-teal-50/60 text-teal-950' : ''
                            }`}
                          >
                            {formatMoney(gt?.qoldiq ?? 0)}
                          </td>
                        </React.Fragment>
                      );
                    })}
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        ) : activeLedgerItem ? (
          <>
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-slate-900 font-mono">
                    {activeLedgerItem.sheet}
                  </h2>
                  {activeLedgerItem.title && (
                    <span className="text-xs text-slate-500">· {activeLedgerItem.title}</span>
                  )}
                </div>
                {activeLedgerItem.directive && (
                  <p
                    className={`text-xs mt-0.5 ${
                      activeLedgerItem.directive.status === 'error'
                        ? 'text-amber-800 font-medium'
                        : 'text-slate-500'
                    }`}
                  >
                    {activeLedgerItem.directive.status === 'error'
                      ? `Diqqat: ${activeLedgerItem.directive.reason} (Excelda bu varaq sariq rangda saqlanadi)`
                      : activeLedgerItem.directive.collapsePastMonths
                        ? `${activeLedgerItem.directive.reason} · Oldingi oylar Excelda skrit qilinadi`
                        : activeLedgerItem.directive.reason}
                  </p>
                )}
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="MTT raqami (masalan, 5)..."
                  aria-label="Bog‘cha raqami bo‘yicha qidirish"
                  className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-teal-600 w-52"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                    <th
                      rowSpan={2}
                      className="py-2 px-4 whitespace-nowrap sticky left-0 bg-slate-50 z-10 border-r border-slate-200"
                    >
                      Bog‘cha
                    </th>
                    {(activeLedgerItem.ledger.leadingCols || []).map((lc) => (
                      <th
                        key={lc.col}
                        rowSpan={2}
                        className="py-2 px-3 text-right whitespace-nowrap border-r border-slate-200 bg-slate-50"
                      >
                        {lc.label}
                      </th>
                    ))}
                    {visibleMonthsEconomist.map((m) => {
                      const cols = getEconomistColsForMonth(m);
                      return (
                        <th
                          key={m}
                          colSpan={cols.length}
                          className={`py-2 px-3 text-center whitespace-nowrap border-l border-slate-200 ${
                            m === activeMonth ? 'bg-teal-50/70 text-teal-900' : ''
                          }`}
                        >
                          {MONTHS_UZ[m - 1]}
                        </th>
                      );
                    })}
                  </tr>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    {visibleMonthsEconomist.map((m) => {
                      const cols = getEconomistColsForMonth(m);
                      return cols.map((colDef, idx) => (
                        <th
                          key={`${m}-${colDef.col}`}
                          className={`py-1.5 px-3 text-right whitespace-nowrap ${
                            idx === 0 ? 'border-l border-slate-200' : ''
                          } ${
                            colDef.role === 'qoldiq'
                              ? m === activeMonth
                                ? 'bg-teal-50/50 text-teal-900 font-semibold'
                                : 'text-slate-700 font-semibold'
                              : colDef.role === 'kassa' ||
                                  colDef.role === 'oylik' ||
                                  colDef.role === 'avans' ||
                                  colDef.role === 'c4711120'
                                ? 'text-slate-700'
                                : ''
                          }`}
                        >
                          {colDef.label}
                        </th>
                      ));
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredKindergartenRows.map((row) => (
                    <tr key={row.bogchaNum} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap sticky left-0 bg-white border-r border-slate-200">
                        {row.bogchaNum}-MTT
                      </td>

                      {(activeLedgerItem.ledger.leadingCols || []).map((lc) => {
                        const val = row.byCol?.[lc.col]?.value ?? 0;
                        const ck = `eco:${row.bogchaNum}:lc:${lc.col}`;
                        return (
                          <td
                            key={lc.col}
                            title="Nusxalash uchun bosing"
                            onClick={(e) => handleCopyMoney(val, ck, e)}
                            className={`py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap border-r border-slate-100 cursor-copy hover:bg-teal-50/70 ${
                              copiedInfo?.cellKey === ck ? 'ring-2 ring-inset ring-teal-500 bg-teal-50' : ''
                            }`}
                          >
                            {formatMoney(val)}
                          </td>
                        );
                      })}

                      {visibleMonthsEconomist.map((m) => {
                        const cols = getEconomistColsForMonth(m);
                        return cols.map((colDef, idx) => {
                          const cell = readEconomistCell(row, m, colDef);
                          const isQoldiq = colDef.role === 'qoldiq';
                          const isDelta =
                            colDef.role === 'delta' || colDef.role === 'plus' || colDef.role === 'minus';
                          const ck = `eco:${row.bogchaNum}:${m}:${colDef.col}`;
                          return (
                            <td
                              key={`${m}-${colDef.col}`}
                              title="Nusxalash uchun bosing"
                              onClick={(e) => handleCopyMoney(cell.value, ck, e)}
                              className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap cursor-copy transition-colors hover:bg-teal-50/70 ${
                                idx === 0 ? 'border-l border-slate-100' : ''
                              } ${
                                copiedInfo?.cellKey === ck
                                  ? 'ring-2 ring-inset ring-teal-500 bg-teal-50 text-teal-950 font-semibold'
                                  : isQoldiq
                                    ? cell.value < 0
                                      ? 'text-red-600 font-semibold'
                                      : m === activeMonth
                                        ? 'text-slate-950 font-semibold bg-teal-50/25'
                                        : 'text-slate-900 font-semibold'
                                    : cell.changed
                                      ? 'text-teal-700 font-semibold bg-teal-50/40'
                                      : isDelta && cell.value !== 0
                                        ? cell.value > 0
                                          ? 'text-emerald-700'
                                          : 'text-red-600'
                                        : 'text-slate-600'
                              }`}
                            >
                              {formatMoney(cell.value)}
                            </td>
                          );
                        });
                      })}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900">
                    <td className="py-3 px-4 sticky left-0 bg-slate-50 border-r border-slate-200">
                      Jami ({filteredKindergartenRows.length})
                    </td>

                    {(activeLedgerItem.ledger.leadingCols || []).map((lc) => {
                      const val = activeLedgerItem.ledger.totalsByCol?.[lc.col] ?? 0;
                      const ck = `eco:foot:lc:${lc.col}`;
                      return (
                        <td
                          key={lc.col}
                          title="Nusxalash uchun bosing"
                          onClick={(e) => handleCopyMoney(val, ck, e)}
                          className={`py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap border-r border-slate-200 cursor-copy hover:bg-teal-50/70 ${
                            copiedInfo?.cellKey === ck ? 'ring-2 ring-inset ring-teal-500 bg-teal-50' : ''
                          }`}
                        >
                          {formatMoney(val)}
                        </td>
                      );
                    })}

                    {visibleMonthsEconomist.map((m) => {
                      const cols = getEconomistColsForMonth(m);
                      return cols.map((colDef, idx) => {
                        const val = readEconomistTotal(m, colDef);
                        const ck = `eco:foot:${m}:${colDef.col}`;
                        return (
                          <td
                            key={`${m}-${colDef.col}`}
                            title="Nusxalash uchun bosing"
                            onClick={(e) => handleCopyMoney(val, ck, e)}
                            className={`py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap cursor-copy hover:bg-teal-50/70 ${
                              idx === 0 ? 'border-l border-slate-200' : ''
                            } ${
                              copiedInfo?.cellKey === ck
                                ? 'ring-2 ring-inset ring-teal-500 bg-teal-50 text-teal-950'
                                : colDef.role === 'qoldiq' && m === activeMonth
                                  ? 'bg-teal-50/60 text-teal-950'
                                  : 'text-slate-800'
                            }`}
                          >
                            {formatMoney(val)}
                          </td>
                        );
                      });
                    })}
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        ) : null}
      </section>

      {copiedInfo && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium shadow-lg"
        >
          <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>Nusxalandi:</span>
          <span className="font-mono font-semibold tabular-nums">{copiedInfo.display}</span>
        </div>
      )}
    </div>
  );
};
