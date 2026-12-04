import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardCheck,
  Database,
  Download,
  FileJson,
  RefreshCw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { EXPENSE_CODE_LABELS, KindergartenInfo, MONTHS_UZ } from '../lib/bogchalar';
import { formatMoney, SmetaWorkbookInfo } from '../lib/smetaEngine';
import { AccountantAccountGroupOption } from '../lib/accountantSnapshot';
import { copyTextToClipboard, formatMoneyForClipboard } from '../lib/copyMoney';
import {
  extractEnteredRegistryMatches,
  parseOrgNumberFromName,
  RegistryMatchInfo,
} from '../lib/smetaDistribution';
import {
  aggregateGaznaMatrix,
  collectGaznaExpenseOptions,
  filterGaznaDocs,
  GaznaDocView,
} from '../lib/gaznaViewHelpers';
import {
  compareRegistryMttWithSmeta,
  exportGaznaSmetaExcel,
} from '../lib/gaznaExportAndCompare';
import { AppRole } from './SmetaLedgerView';
import { GaznaMttComparePanel } from './GaznaMttComparePanel';

const SHORT_MONTHS = [
  'Yan',
  'Fev',
  'Mar',
  'Apr',
  'May',
  'Iyun',
  'Iyul',
  'Avg',
  'Sen',
  'Okt',
  'Noy',
  'Dek',
];

interface GaznaSmetaViewProps {
  role: AppRole;
  year: number;
  docs: GaznaDocView[];
  accountGroups?: AccountantAccountGroupOption[];
  /** Economist-only loaded Excel Smeta workbook for automatic Reestr MTT comparison */
  smetaInfo?: SmetaWorkbookInfo | null;
  /** Economist-only kindergartens registry for automatic Reestr MTT comparison */
  bogchalar?: KindergartenInfo[];
  syncConnected?: boolean;
  syncWatching?: boolean;
  isSyncScanning?: boolean;
  onSyncNow?: () => void;
  onOpenExtension?: () => void;
  onImportMarkazJson?: (file: File) => void;
  onToggleDocEntered?: (docId: string) => void;
  onApplyRegistryMatches?: (
    matches: Map<string, RegistryMatchInfo>,
    markUnmatchedAsPending: boolean
  ) => void;
  onLoadDemo?: () => void;
  onOpenDistribution?: () => void;
  onRefreshAccountant?: () => void;
}

function formatSignedMoney(val: number): string {
  if (!Number.isFinite(val) || Math.abs(val) < 0.005) return '0';
  return val > 0 ? `+${formatMoney(val)}` : formatMoney(val);
}

function moneyToneClass(val: number): string {
  if (val > 0.005) return 'text-emerald-700';
  if (val < -0.005) return 'text-red-600';
  return 'text-slate-400';
}

export const GaznaSmetaView: React.FC<GaznaSmetaViewProps> = ({
  role,
  year,
  docs,
  accountGroups = [],
  smetaInfo = null,
  bogchalar = [],
  syncConnected = false,
  syncWatching = false,
  isSyncScanning = false,
  onSyncNow,
  onOpenExtension,
  onImportMarkazJson,
  onToggleDocEntered,
  onApplyRegistryMatches,
  onLoadDemo,
  onOpenDistribution,
  onRefreshAccountant,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const registryFileRef = useRef<HTMLInputElement>(null);

  const [viewMode, setViewMode] = useState<'docs' | 'summary' | 'compare'>('docs');
  const [accountFilter, setAccountFilter] = useState<string>('ALL');
  const [sheetFilter, setSheetFilter] = useState<string>('ALL');
  const [monthFilter, setMonthFilter] = useState<'ALL' | number>('ALL');
  const [entryStateFilter, setEntryStateFilter] = useState<'ALL' | 'entered' | 'pending'>('ALL');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [expandedDocIds, setExpandedDocIds] = useState<Set<string>>(() => new Set());
  const [expandedLineOrgs, setExpandedLineOrgs] = useState<Set<string>>(() => new Set());
  const [expandedSheets, setExpandedSheets] = useState<Set<string>>(() => new Set());
  const [copiedCellKey, setCopiedCellKey] = useState<string | null>(null);
  const [copiedTextToast, setCopiedTextToast] = useState<string | null>(null);
  const [exportingExcel, setExportingExcel] = useState<boolean>(false);
  const [exportToast, setExportToast] = useState<string | null>(null);
  const [showManualTools, setShowManualTools] = useState<boolean>(false);
  const [showRegistryDrawer, setShowRegistryDrawer] = useState<boolean>(false);
  const [registryInputText, setRegistryInputText] = useState<string>('');
  const [markUnmatchedPending, setMarkUnmatchedPending] = useState<boolean>(true);

  const accountOptions = useMemo(() => {
    const map = new Map<string, { code: string; label: string }>();
    for (const g of accountGroups) {
      const digits = String(g.centralAccountCode || '').replace(/\D/g, '');
      if (digits) {
        map.set(digits, {
          code: digits,
          label: `${g.name} (…${digits.slice(-6)})`,
        });
      }
    }
    for (const d of docs) {
      const digits = String(d.settlementAccount || '').replace(/\D/g, '');
      if (digits && !map.has(digits)) {
        map.set(digits, {
          code: digits,
          label: `${digits.slice(0, 6)}…${digits.slice(-6)}`,
        });
      }
    }
    return Array.from(map.values());
  }, [accountGroups, docs]);

  const budgetTypeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const d of docs) {
      if (d.budgetType) set.add(d.budgetType);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [docs]);

  const expenseOptions = useMemo(() => collectGaznaExpenseOptions(docs), [docs]);

  const entryCounts = useMemo(() => {
    let entered = 0;
    for (const d of docs) {
      if (d.enteredInRegistry) entered++;
    }
    return { entered, pending: docs.length - entered };
  }, [docs]);

  const filteredDocs = useMemo(
    () =>
      filterGaznaDocs(docs, {
        accountCode: accountFilter,
        budgetType: typeFilter,
        sheet: sheetFilter,
        month: monthFilter,
        entryState: entryStateFilter,
        query: searchQuery,
      }),
    [docs, accountFilter, typeFilter, sheetFilter, monthFilter, entryStateFilter, searchQuery]
  );

  const docById = useMemo(() => new Map(docs.map((d) => [d.id, d])), [docs]);

  const registryPreview = useMemo(() => {
    if (!registryInputText.trim()) {
      return { matches: new Map<string, RegistryMatchInfo>(), matchedDocs: [] as GaznaDocView[] };
    }
    const matches = extractEnteredRegistryMatches(registryInputText, docs);
    const matchedDocs = docs.filter((d) => {
      const tid = String(d.treasBudgetId || '').replace(/\D/g, '');
      const id = String(d.id || '').replace(/\D/g, '');
      return (tid && matches.has(tid)) || (id && matches.has(id));
    });
    return { matches, matchedDocs };
  }, [registryInputText, docs]);

  // Auto-select first matching document so UzASBO 12-month matrix is immediately visible
  useEffect(() => {
    if (filteredDocs.length === 0) {
      setSelectedDocId('');
      return;
    }
    if (!selectedDocId || !filteredDocs.some((d) => d.id === selectedDocId)) {
      setSelectedDocId(filteredDocs[0].id);
    }
  }, [filteredDocs, selectedDocId]);

  const selectedDoc = useMemo(
    () => filteredDocs.find((d) => d.id === selectedDocId) ?? filteredDocs[0] ?? null,
    [filteredDocs, selectedDocId]
  );

  const visibleSelectedLines = useMemo(() => {
    if (!selectedDoc) return [];
    return selectedDoc.lines.filter((l) => {
      if (sheetFilter !== 'ALL' && l.sheet !== sheetFilter) return false;
      if (monthFilter !== 'ALL' && Math.abs(l.monthlyDeltas[monthFilter] ?? 0) < 0.005) return false;
      return true;
    });
  }, [selectedDoc, sheetFilter, monthFilter]);

  const selectedDocTotals = useMemo(() => {
    const totals: Record<number, number> = {};
    for (let m = 1; m <= 12; m++) totals[m] = 0;
    let annual = 0;
    for (const line of visibleSelectedLines) {
      annual = Math.round((annual + line.annualTotal) * 100) / 100;
      for (let m = 1; m <= 12; m++) {
        const v = line.monthlyDeltas[m] ?? 0;
        if (Math.abs(v) >= 0.005) {
          totals[m] = Math.round((totals[m] + v) * 100) / 100;
        }
      }
    }
    return { byMonth: totals, annual };
  }, [visibleSelectedLines]);

  const aggregated = useMemo(
    () => aggregateGaznaMatrix(filteredDocs, sheetFilter, monthFilter),
    [filteredDocs, sheetFilter, monthFilter]
  );

  // Economist-only automatic comparison of UzASBO Smetalar reestri MTT breakdown vs loaded Excel Smeta
  const mttComparison = useMemo(() => {
    if (role !== 'economist') return null;
    return compareRegistryMttWithSmeta(filteredDocs, smetaInfo, bogchalar, {
      sheetFilter,
      monthFilter,
    });
  }, [role, filteredDocs, smetaInfo, bogchalar, sheetFilter, monthFilter]);

  // Safety guard: never allow Accountant into the Economist-only compare view
  const effectiveViewMode: 'docs' | 'summary' | 'compare' =
    role !== 'economist' && viewMode === 'compare' ? 'docs' : viewMode;

  const filteredDocsTotalSum = useMemo(() => {
    if (monthFilter !== 'ALL') {
      return aggregated.totalsByMonth[monthFilter] ?? 0;
    }
    if (sheetFilter !== 'ALL') {
      return aggregated.grandTotal;
    }
    return Math.round(filteredDocs.reduce((acc, d) => acc + d.docSum, 0) * 100) / 100;
  }, [filteredDocs, sheetFilter, monthFilter, aggregated.grandTotal, aggregated.totalsByMonth]);

  const allDocsExpanded =
    filteredDocs.length > 0 && filteredDocs.every((d) => expandedDocIds.has(d.id));

  const allSheetsExpanded =
    aggregated.rows.length > 0 && aggregated.rows.every((r) => expandedSheets.has(r.sheet));

  const toggleDocExpanded = (docId: string) => {
    setExpandedDocIds((prev) => {
      const next = new Set(prev);
      if (next.has(docId)) next.delete(docId);
      else next.add(docId);
      return next;
    });
  };

  const toggleLineOrgs = (lineKey: string) => {
    setExpandedLineOrgs((prev) => {
      const next = new Set(prev);
      if (next.has(lineKey)) next.delete(lineKey);
      else next.add(lineKey);
      return next;
    });
  };

  const selectedDocOrgKeys = useMemo(() => {
    if (!selectedDoc) return [] as string[];
    return visibleSelectedLines
      .filter((l) => (l.orgAllocations?.length ?? 0) > 0)
      .map((l) => `${selectedDoc.id}:${l.sheet}`);
  }, [selectedDoc, visibleSelectedLines]);

  const allSelectedOrgsExpanded =
    selectedDocOrgKeys.length > 0 && selectedDocOrgKeys.every((k) => expandedLineOrgs.has(k));

  const toggleAllSelectedOrgs = () => {
    if (selectedDocOrgKeys.length === 0) return;
    setExpandedLineOrgs((prev) => {
      const next = new Set(prev);
      if (allSelectedOrgsExpanded) {
        for (const k of selectedDocOrgKeys) next.delete(k);
      } else {
        for (const k of selectedDocOrgKeys) next.add(k);
      }
      return next;
    });
  };

  const toggleAllDocsExpanded = () => {
    if (allDocsExpanded) {
      setExpandedDocIds(new Set());
    } else {
      setExpandedDocIds(new Set(filteredDocs.map((d) => d.id)));
    }
  };

  const toggleSheetExpanded = (sheet: string) => {
    setExpandedSheets((prev) => {
      const next = new Set(prev);
      if (next.has(sheet)) next.delete(sheet);
      else next.add(sheet);
      return next;
    });
  };

  const toggleAllSheetsExpanded = () => {
    if (allSheetsExpanded) {
      setExpandedSheets(new Set());
    } else {
      setExpandedSheets(new Set(aggregated.rows.map((r) => r.sheet)));
    }
  };

  const handleCopyAmount = async (cellKey: string, val: number) => {
    if (!Number.isFinite(val) || Math.abs(val) < 0.005) return;
    const text = formatMoneyForClipboard(val);
    const ok = await copyTextToClipboard(text);
    if (!ok) return;
    setCopiedCellKey(cellKey);
    setCopiedTextToast(text);
    window.setTimeout(() => {
      setCopiedCellKey((prev) => (prev === cellKey ? null : prev));
    }, 1200);
    window.setTimeout(() => {
      setCopiedTextToast((prev) => (prev === text ? null : prev));
    }, 1800);
  };

  const handleExportExcel = async (targetDocs: GaznaDocView[], singleDocMode = false) => {
    if (exportingExcel || targetDocs.length === 0) return;
    setExportingExcel(true);
    try {
      const bytes = await exportGaznaSmetaExcel({
        year,
        docs: targetDocs,
        sheetFilter,
        monthFilter,
        comparison: !singleDocMode && role === 'economist' ? mttComparison : null,
        singleDocMode,
      });
      const blob = new Blob([bytes as unknown as BlobPart], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const refSlug =
        singleDocMode && targetDocs[0]
          ? String(targetDocs[0].treasBudgetId || targetDocs[0].docNumber || targetDocs[0].id).replace(
              /[^a-zA-Z0-9_-]/g,
              ''
            )
          : '';
      const fileName = singleDocMode
        ? `Gazna_hujjat_${refSlug || 'detail'}_${year}.xlsx`
        : `Gazna_smetalari_MTT_${year}.xlsx`;
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setExportToast(fileName);
      window.setTimeout(() => {
        setExportToast((prev) => (prev === fileName ? null : prev));
      }, 2600);
    } finally {
      setExportingExcel(false);
    }
  };

  /**
   * For Economist role when Smeta is loaded, looks up whether a specific MTT row
   * inside a modda matches or differs from the Excel Smeta across its non-zero months.
   */
  const getOrgInlineSmetaBadge = (
    sheet: string,
    orgName: string,
    bogchaNum: number | null | undefined,
    monthlyDeltas: Record<number, number>
  ): { kind: 'matched' | 'diff'; label: string; title: string } | null => {
    if (role !== 'economist' || !mttComparison?.hasSmeta) return null;
    const num =
      typeof bogchaNum === 'number' && Number.isFinite(bogchaNum)
        ? bogchaNum
        : parseOrgNumberFromName(orgName);
    if (num === null) return null;

    let diffSum = 0;
    let hasAnyDiff = false;
    let checkedMonths = 0;
    for (const [mStr, val] of Object.entries(monthlyDeltas || {})) {
      const m = Number(mStr);
      if (m < 1 || m > 12 || Math.abs(val) < 0.005) continue;
      const cmpRow = mttComparison.byKey[`${sheet}|${num}|${m}`];
      if (!cmpRow) continue;
      checkedMonths++;
      if (cmpRow.status !== 'matched') {
        hasAnyDiff = true;
        diffSum = Math.round((diffSum + cmpRow.diff) * 100) / 100;
      }
    }
    if (checkedMonths === 0) return null;
    if (!hasAnyDiff) {
      return {
        kind: 'matched',
        label: 'Smetada mos',
        title: 'Reestrdagi summa Excel Smeta bilan to‘liq mos',
      };
    }
    return {
      kind: 'diff',
      label: `Farq: ${formatSignedMoney(diffSum)}`,
      title: 'Excel Smeta bilan farq aniqlandi — batafsil ko‘rish uchun bosing',
    };
  };

  const renderMoneyCell = (cellKey: string, val: number, bold = false) => {
    const hasVal = Math.abs(val) >= 0.005;
    if (!hasVal) {
      return <span className="text-slate-300 select-none">—</span>;
    }
    const isCopied = copiedCellKey === cellKey;
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          void handleCopyAmount(cellKey, val);
        }}
        title="Nusxalash uchun bosing"
        className={`inline-flex items-center justify-end gap-1 font-mono tabular-nums transition-colors cursor-pointer hover:underline ${
          bold ? 'font-semibold' : 'font-medium'
        } ${isCopied ? 'text-teal-700' : moneyToneClass(val)}`}
      >
        {isCopied && <Check className="w-3 h-3 shrink-0" />}
        <span>{formatSignedMoney(val)}</span>
      </button>
    );
  };

  return (
    <div className="space-y-3.5">
      {role === 'economist' && onImportMarkazJson && (
        <input
          ref={fileInputRef}
          type="file"
          accept=".json"
          aria-label="Markaz UzASBO JSON faylini yuklash"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImportMarkazJson(f);
            e.target.value = '';
          }}
        />
      )}

      {/* Top Section Header & Mode Switcher */}
      <section className="bg-white border border-[#DCE3EE] rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="space-y-0.5 min-w-[210px] flex-1">
          <h1 className="text-[14.5px] font-semibold text-[#0B1B34] tracking-tight whitespace-nowrap">
            G‘azna-klient smeta o‘zgarishlari ({year}-yil)
          </h1>
          {exportToast ? (
            <p className="text-[11.5px] font-medium text-emerald-700 font-mono truncate">
              Excel yuklandi: {exportToast}
            </p>
          ) : copiedTextToast ? (
            <p className="text-[11.5px] font-medium text-emerald-700 font-mono tabular-nums truncate">
              Nusxalandi: {copiedTextToast}
            </p>
          ) : (
            <p className="text-[11.5px] text-slate-500 truncate">
              UzASBO «G‘azna smetalari» hujjatlari va 12 oylik xarajat moddalari · Istalgan summani bosib nusxalang
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex items-center p-0.5 bg-[#F1F4F9] border border-[#DCE3EE] rounded-md"
            role="tablist"
            aria-label="Ko‘rinish rejimi"
          >
            <button
              type="button"
              role="tab"
              aria-selected={effectiveViewMode === 'docs'}
              onClick={() => setViewMode('docs')}
              className={`px-2 py-1 text-[11.5px] font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                effectiveViewMode === 'docs'
                  ? 'bg-[#0F294A] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Hujjatlar
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={effectiveViewMode === 'summary'}
              onClick={() => setViewMode('summary')}
              className={`px-2 py-1 text-[11.5px] font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                effectiveViewMode === 'summary'
                  ? 'bg-[#0F294A] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Modda yig‘ma
            </button>
            {role === 'economist' && (
              <button
                type="button"
                role="tab"
                aria-selected={effectiveViewMode === 'compare'}
                onClick={() => setViewMode('compare')}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11.5px] font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                  effectiveViewMode === 'compare'
                    ? 'bg-[#0F294A] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>Smeta solishtirish</span>
                {mttComparison && mttComparison.hasSmeta && mttComparison.mismatchCount > 0 && (
                  <span
                    className={`font-mono text-[10px] font-semibold px-1 rounded ${
                      effectiveViewMode === 'compare'
                        ? 'bg-red-500 text-white'
                        : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {mttComparison.mismatchCount}
                  </span>
                )}
              </button>
            )}
          </div>

          {role === 'economist' && onSyncNow && (
            <button
              type="button"
              onClick={onSyncNow}
              disabled={isSyncScanning}
              title={syncWatching ? 'Avto-kuzatish faol — hozir tekshirish' : 'Sinxron papkani tekshirish'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11.5px] font-medium text-[#0B1B34] bg-[#F4F6FA] hover:bg-[#E7EDF6] border border-[#DCE3EE] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#0F294A] shrink-0 ${isSyncScanning ? 'animate-spin' : ''}`} />
              <span>{syncConnected ? 'Sinxron' : 'Extension'}</span>
            </button>
          )}

          {role === 'economist' && (onImportMarkazJson || onApplyRegistryMatches) && (
            <button
              type="button"
              aria-expanded={showManualTools}
              onClick={() => setShowManualTools((prev) => !prev)}
              className={`inline-flex items-center gap-1 px-2 py-1.5 text-[11.5px] font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                showManualTools || showRegistryDrawer
                  ? 'text-[#0B1B34] bg-[#EEF4FF] border-[#93B4E8]'
                  : 'text-slate-600 bg-white hover:bg-[#F4F6FA] border-[#DCE3EE]'
              }`}
            >
              <span>Qo‘lda (zaxira)</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showManualTools ? 'rotate-180' : ''}`} />
            </button>
          )}
        </div>
      </section>

      {/* Quiet Collapsible Economist Fallback Bar — Manual JSON / Registry Paste */}
      {role === 'economist' && showManualTools && (
        <section
          aria-label="Qo‘lda zaxira amallari"
          className="bg-white border border-[#DCE3EE] rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
        >
          <p className="text-[11.5px] text-slate-500">
            Ma’lumotlar odatda Chrome Extension orqali avtomatik keladi. Zaxira holatda qo‘lda yuklash yoki reestrdan tekshirish:
          </p>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onApplyRegistryMatches && docs.length > 0 && (
              <button
                type="button"
                onClick={() => setShowRegistryDrawer((prev) => !prev)}
                aria-expanded={showRegistryDrawer}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11.5px] font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                  showRegistryDrawer
                    ? 'text-[#0B1B34] bg-[#EEF4FF] border-[#93B4E8]'
                    : 'text-[#0B1B34] bg-[#F8FAFC] hover:bg-[#EEF4FF] border-[#DCE3EE]'
                }`}
              >
                <ClipboardCheck className="w-3.5 h-3.5 text-[#0F294A] shrink-0" />
                <span>Reestrdan tekshirish</span>
              </button>
            )}
            {onImportMarkazJson && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11.5px] font-medium text-[#0B1B34] bg-[#F8FAFC] hover:bg-[#EEF4FF] border border-[#DCE3EE] rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                <FileJson className="w-3.5 h-3.5 text-[#0F294A] shrink-0" />
                <span>Markaz JSON yuklash</span>
              </button>
            )}
            {onOpenExtension && (
              <button
                type="button"
                onClick={onOpenExtension}
                className="inline-flex items-center gap-1 px-2 py-1.5 text-[11.5px] font-medium text-slate-600 hover:text-[#0B1B34] whitespace-nowrap cursor-pointer"
              >
                Extension sozlamasi →
              </button>
            )}
          </div>
        </section>
      )}

      {/* Economist-only inline Smetalar reestri matcher drawer */}
      {role === 'economist' && onApplyRegistryMatches && showRegistryDrawer && docs.length > 0 && (
        <section
          aria-label="Smetalar reestridan terilgan hujjatlarni aniqlash"
          className="bg-white border border-teal-200 rounded-xl p-5 space-y-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-slate-900">
                Smetalar reestridan «Terilgan» hujjatlarni aniqlash
              </h2>
              <p className="text-xs text-slate-500">
                UzASBO «Smetalar reestri» sahifasidagi qatorlarni nusxalab quyiga tashlang (yoki reestr JSON faylini tanlang) — «Kazna-Klient smeta ID si» bo‘yicha terilgan va terilmaganlar avtomatik ajratiladi.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={registryFileRef}
                type="file"
                accept=".json,.txt,.csv,.tsv"
                aria-label="Smetalar reestri faylini tanlash"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    const txt = await f.text();
                    setRegistryInputText(txt);
                  }
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => registryFileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-teal-700" />
                <span>Fayldan o‘qish</span>
              </button>
              <button
                type="button"
                aria-label="Tekshirish oynasini yopish"
                onClick={() => setShowRegistryDrawer(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <textarea
            rows={4}
            aria-label="Smetalar reestri nusxasi yoki JSON"
            value={registryInputText}
            onChange={(e) => setRegistryInputText(e.target.value)}
            placeholder="Masalan: UzASBO «Smetalar reestri» jadvalidan Ctrl+C qilib bu yerga Ctrl+V qiling (3304984  2026  367  21.10.2026 ... 301517331)..."
            className="w-full p-3 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-teal-600"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={markUnmatchedPending}
                  onChange={(e) => setMarkUnmatchedPending(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>Ro‘yxatda uchramaganlarini «Terilmagan» qilish</span>
              </label>

              {registryInputText.trim() && (
                <span className="font-mono text-slate-600">
                  Topildi:{' '}
                  <strong className="text-emerald-700">
                    {registryPreview.matchedDocs.length} ta
                  </strong>{' '}
                  G‘azna hujjati mos keldi ({registryPreview.matches.size} ta ID o‘qildi)
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setRegistryInputText('');
                  setShowRegistryDrawer(false);
                }}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors cursor-pointer"
              >
                Bekor qilish
              </button>
              <button
                type="button"
                disabled={registryPreview.matches.size === 0}
                onClick={() => {
                  onApplyRegistryMatches(registryPreview.matches, markUnmatchedPending);
                  setRegistryInputText('');
                  setShowRegistryDrawer(false);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 rounded-lg transition-colors cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Terilganlarni belgilash</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {docs.length === 0 ? (
        <section className="bg-white border border-[#DCE3EE] rounded-lg p-8 lg:p-10 text-center space-y-4">
          <div className="space-y-1.5 max-w-xl mx-auto">
            <h2 className="text-base font-semibold text-[#0B1B34]">
              {role === 'accountant'
                ? `${year}-yil uchun G‘azna-klient smetalari hali kiritilmagan`
                : `${year}-yil G‘azna-klient smetalari Chrome Extension orqali avtomatik keladi`}
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              {role === 'accountant'
                ? 'Iqtisodchi UzASBO Markaz ma’lumotlarini sinxronlagach, barcha G‘azna smeta hujjatlari va 12 oylik o‘zgarishlar bu yerda avtomatik ko‘rinadi.'
                : 'UzASBO Markaz profilida kengaytmaning «1. Markazni yuklash» tugmasini bossangiz, barcha G‘azna hujjatlari va Smetalar reestri MTT taqsimoti avtomatik shu yerga hamda Buxgalter kabinetiga tushadi.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {role === 'accountant' && onRefreshAccountant && (
              <button
                type="button"
                onClick={onRefreshAccountant}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0F294A] hover:bg-[#163A66] rounded-md transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Yangilash</span>
              </button>
            )}
            {role === 'economist' && onSyncNow && (
              <button
                type="button"
                onClick={onSyncNow}
                disabled={isSyncScanning}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0F294A] hover:bg-[#163A66] rounded-md transition-colors cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncScanning ? 'animate-spin' : ''}`} />
                <span>{syncConnected ? 'Sinxron papkani tekshirish' : 'Extension sozlamasiga o‘tish'}</span>
              </button>
            )}
            {role === 'economist' && onLoadDemo && (
              <button
                type="button"
                onClick={onLoadDemo}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#0B1B34] bg-[#F4F6FA] hover:bg-[#E7EDF6] border border-[#DCE3EE] rounded-md transition-colors cursor-pointer"
              >
                <Database className="w-3.5 h-3.5 text-[#0F294A]" />
                <span>Namuna bilan sinash</span>
              </button>
            )}
          </div>
          {role === 'economist' && onImportMarkazJson && (
            <div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="text-[11.5px] text-slate-500 hover:text-[#0F294A] underline underline-offset-2 cursor-pointer"
              >
                yoki Markaz JSON faylini qo‘lda tanlash (zaxira)
              </button>
            </div>
          )}
        </section>
      ) : (
        <>
          {/* Guaranteed Single-Row Compact Filter Bar on Laptop (1280px+) */}
          <section
            aria-label="G‘azna hujjatlarini filtrlash"
            className="bg-white border border-[#DCE3EE] rounded-lg px-3 py-2 flex flex-wrap xl:flex-nowrap items-center justify-between gap-2"
          >
            <div className="flex flex-wrap lg:flex-nowrap items-center gap-1.5 flex-1 min-w-0">
              <div className="relative flex-1 min-w-[140px] max-w-[210px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  aria-label="Hujjat, modda yoki MTT bo‘yicha qidirish"
                  placeholder="ID, modda, MTT..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-7 pr-6 py-1.5 text-[11.5px] bg-[#F8FAFC] border border-[#DCE3EE] rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#0F294A]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Qidiruvni tozalash"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {accountOptions.length > 0 && (
                <select
                  aria-label="Hisob raqam bo‘yicha filtr"
                  value={accountFilter}
                  onChange={(e) => setAccountFilter(e.target.value)}
                  className="px-2 py-1.5 text-[11.5px] font-medium bg-[#F8FAFC] border border-[#DCE3EE] rounded-md text-slate-800 max-w-[148px] focus:outline-none focus:bg-white focus:border-[#0F294A] cursor-pointer"
                >
                  <option value="ALL">Barcha X/R</option>
                  {accountOptions.map((acc) => (
                    <option key={acc.code} value={acc.code}>
                      {acc.label}
                    </option>
                  ))}
                </select>
              )}

              {expenseOptions.length > 0 && (
                <select
                  aria-label="Xarajat moddasi bo‘yicha filtr"
                  value={sheetFilter}
                  onChange={(e) => setSheetFilter(e.target.value)}
                  className="px-2 py-1.5 text-[11.5px] font-medium bg-[#F8FAFC] border border-[#DCE3EE] rounded-md text-slate-800 max-w-[165px] focus:outline-none focus:bg-white focus:border-[#0F294A] cursor-pointer"
                >
                  <option value="ALL">Moddalar ({expenseOptions.length})</option>
                  {expenseOptions.map((opt) => (
                    <option key={opt.sheet} value={opt.sheet}>
                      {opt.sheet}
                      {opt.title ? ` — ${opt.title}` : ''} ({opt.docCount})
                    </option>
                  ))}
                </select>
              )}

              <select
                aria-label="Oy bo‘yicha filtr"
                value={monthFilter === 'ALL' ? 'ALL' : String(monthFilter)}
                onChange={(e) =>
                  setMonthFilter(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))
                }
                className="px-2 py-1.5 text-[11.5px] font-medium bg-[#F8FAFC] border border-[#DCE3EE] rounded-md text-slate-800 focus:outline-none focus:bg-white focus:border-[#0F294A] cursor-pointer"
              >
                <option value="ALL">Barcha oylar</option>
                {MONTHS_UZ.map((mName, idx) => (
                  <option key={idx + 1} value={String(idx + 1)}>
                    {mName}
                  </option>
                ))}
              </select>

              <select
                aria-label="Reestr holati bo‘yicha filtr"
                value={entryStateFilter}
                onChange={(e) =>
                  setEntryStateFilter(e.target.value as 'ALL' | 'entered' | 'pending')
                }
                className="px-2 py-1.5 text-[11.5px] font-medium bg-[#F8FAFC] border border-[#DCE3EE] rounded-md text-slate-800 focus:outline-none focus:bg-white focus:border-[#0F294A] cursor-pointer"
              >
                <option value="ALL">Holatlar ({docs.length})</option>
                <option value="entered">Terilgan ({entryCounts.entered})</option>
                <option value="pending">Terilmagan ({entryCounts.pending})</option>
              </select>

              {budgetTypeOptions.length > 1 && (
                <select
                  aria-label="Hujjat turi bo‘yicha filtr"
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value)}
                  className="px-2 py-1.5 text-[11.5px] font-medium bg-[#F8FAFC] border border-[#DCE3EE] rounded-md text-slate-800 max-w-[130px] focus:outline-none focus:bg-white focus:border-[#0F294A] cursor-pointer"
                >
                  <option value="ALL">Barcha turlar</option>
                  {budgetTypeOptions.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-[11.5px] text-slate-500 whitespace-nowrap shrink-0">
              <span className="font-mono font-semibold text-[#0B1B34] tabular-nums">
                {filteredDocs.length} ta
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-emerald-700">
                Terilgan: {entryCounts.entered}
              </span>
              <span aria-hidden="true">/</span>
              <span className="font-mono tabular-nums text-amber-700">
                Terilmagan: {entryCounts.pending}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {monthFilter !== 'ALL' ? `${SHORT_MONTHS[monthFilter - 1]}:` : 'Jami:'}{' '}
                <span className={`font-mono font-semibold tabular-nums ${moneyToneClass(filteredDocsTotalSum)}`}>
                  {formatSignedMoney(filteredDocsTotalSum)}
                </span>
              </span>
            </div>
          </section>

          {filteredDocs.length === 0 ? (
            <section className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-900">
                Filtr bo‘yicha G‘azna hujjati topilmadi
              </p>
              <button
                type="button"
                onClick={() => {
                  setAccountFilter('ALL');
                  setSheetFilter('ALL');
                  setMonthFilter('ALL');
                  setEntryStateFilter('ALL');
                  setTypeFilter('ALL');
                  setSearchQuery('');
                }}
                className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
              >
                Barcha filtrlarni tozalash
              </button>
            </section>
          ) : effectiveViewMode === 'compare' && role === 'economist' && mttComparison ? (
            <GaznaMttComparePanel
              year={year}
              comparison={mttComparison}
              exporting={exportingExcel}
              onExportExcel={() => void handleExportExcel(filteredDocs, false)}
              onOpenDistribution={onOpenDistribution}
              renderMoneyCell={renderMoneyCell}
            />
          ) : effectiveViewMode === 'docs' ? (
            <>
              {/* 1. UzASBO-Style G'azna Smetalari Register Table (dense 1280px laptop-fit columns) */}
              <section className="bg-white border border-[#DCE3EE] rounded-lg overflow-hidden">
                <div className="px-4 py-2.5 border-b border-[#DCE3EE] bg-[#F7F9FC] flex flex-wrap items-center justify-between gap-2.5">
                  <div className="space-y-0.5">
                    <h2 className="text-[13.5px] font-semibold text-[#0B1B34]">
                      G‘azna smetalari ro‘yxati (UzASBO)
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Hujjatni qator ichida xarajat moddasi va MTT kesimida yoyishingiz yoki pastda to‘liq ko‘rishingiz mumkin
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={exportingExcel || filteredDocs.length === 0}
                      onClick={() => void handleExportExcel(filteredDocs, false)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-white hover:bg-emerald-50 disabled:opacity-50 border border-emerald-200 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      <span>{exportingExcel ? 'Tayyorlanmoqda...' : 'Excel (.xlsx)'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={toggleAllDocsExpanded}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#0B1B34] bg-white hover:bg-[#EEF4FF] border border-[#DCE3EE] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {allDocsExpanded ? (
                        <>
                          <ChevronsDownUp className="w-3.5 h-3.5 text-[#0F294A] shrink-0" />
                          <span>Barchasini yig‘ish</span>
                        </>
                      ) : (
                        <>
                          <ChevronsUpDown className="w-3.5 h-3.5 text-[#0F294A] shrink-0" />
                          <span>Moddalar bo‘yicha yoyish</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div
                  className={`overflow-x-auto ${
                    expandedDocIds.size > 0 ? '' : 'max-h-[380px] overflow-y-auto'
                  }`}
                >
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 z-10 bg-[#F4F6FA] border-b border-[#D5DDE8]">
                      <tr className="text-[11px] font-semibold text-[#334155]">
                        <th className="py-2 px-2 whitespace-nowrap">ID</th>
                        <th className="py-2 px-1.5 whitespace-nowrap">№</th>
                        <th className="py-2 px-2 whitespace-nowrap">Sana</th>
                        <th className="py-2 px-2 whitespace-nowrap hidden 2xl:table-cell">Tasdiqlangan</th>
                        <th className="py-2 px-2 whitespace-nowrap">Hujjat turi</th>
                        <th className="py-2 px-2 whitespace-nowrap">G‘azna ID</th>
                        <th className="py-2 px-2 whitespace-nowrap">Hisob raqam</th>
                        <th className="py-2 px-2 text-right whitespace-nowrap">
                          {monthFilter !== 'ALL'
                            ? `${SHORT_MONTHS[monthFilter - 1]} summa`
                            : 'Jami summa'}
                        </th>
                        <th className="py-2 px-2 whitespace-nowrap">Holati</th>
                        <th className="py-2 px-2 whitespace-nowrap">Reestrda</th>
                        <th className="py-2 px-2 text-right whitespace-nowrap">Moddalar</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EDF1F7] text-[11.5px]">
                      {filteredDocs.map((doc) => {
                        const isSelected = selectedDoc?.id === doc.id;
                        const isExpanded = expandedDocIds.has(doc.id);
                        const docVisibleLines = doc.lines.filter((l) => {
                          if (sheetFilter !== 'ALL' && l.sheet !== sheetFilter) return false;
                          if (
                            monthFilter !== 'ALL' &&
                            Math.abs(l.monthlyDeltas[monthFilter] ?? 0) < 0.005
                          ) {
                            return false;
                          }
                          return true;
                        });
                        const displayDocSum =
                          monthFilter !== 'ALL'
                            ? Math.round(
                                docVisibleLines.reduce(
                                  (acc, l) => acc + (l.monthlyDeltas[monthFilter] ?? 0),
                                  0
                                ) * 100
                              ) / 100
                            : sheetFilter === 'ALL'
                              ? doc.docSum
                              : Math.round(
                                  docVisibleLines.reduce((acc, l) => acc + l.annualTotal, 0) * 100
                                ) / 100;
                        const statusLower = doc.status.toLowerCase();
                        const statusTone =
                          statusLower.includes('принят') ||
                          statusLower.includes('qabul') ||
                          statusLower.includes('утверж') ||
                          statusLower.includes('tasdiq')
                            ? 'text-emerald-700'
                            : statusLower.includes('отказ') || statusLower.includes('rad')
                              ? 'text-red-600'
                              : 'text-slate-600';
                        const moddaListHint = docVisibleLines.map((l) => l.sheet).join(', ');
                        const registryLabel = doc.enteredInRegistry
                          ? doc.registryDocNumber
                            ? `Terilgan (№${doc.registryDocNumber})`
                            : 'Terilgan'
                          : 'Terilmagan';
                        return (
                          <React.Fragment key={doc.id}>
                            <tr
                              onClick={() => setSelectedDocId(doc.id)}
                              aria-selected={isSelected}
                              className={`transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-[#EEF4FF] text-[#0B1B34]'
                                  : 'hover:bg-[#F7F9FC] text-slate-700'
                              }`}
                            >
                              <td className="py-2 px-2 font-mono whitespace-nowrap">
                                <span className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    aria-expanded={isExpanded}
                                    aria-label={`Hujjat ${doc.docNumber || doc.id} moddalarini ${
                                      isExpanded ? 'yig‘ish' : 'yoyish'
                                    }`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedDocId(doc.id);
                                      toggleDocExpanded(doc.id);
                                    }}
                                    className="p-0.5 -ml-0.5 rounded text-slate-500 hover:text-[#0B1B34] hover:bg-[#DCE7F9] transition-colors cursor-pointer"
                                  >
                                    {isExpanded ? (
                                      <ChevronDown className="w-3.5 h-3.5 text-[#0F294A]" />
                                    ) : (
                                      <ChevronRight className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                  <span
                                    className={
                                      isSelected ? 'font-semibold text-[#0B1B34]' : 'text-slate-600'
                                    }
                                  >
                                    {doc.id}
                                  </span>
                                </span>
                              </td>
                              <td className="py-2 px-1.5 font-mono font-medium text-slate-900 whitespace-nowrap max-w-[78px] truncate" title={doc.docNumber || ''}>
                                {doc.docNumber || '—'}
                              </td>
                              <td className="py-2 px-2 font-mono tabular-nums whitespace-nowrap">
                                {doc.docOn || '—'}
                              </td>
                              <td className="py-2 px-2 font-mono tabular-nums text-slate-500 whitespace-nowrap hidden 2xl:table-cell">
                                {doc.signDate || '—'}
                              </td>
                              <td className="py-2 px-2 font-medium text-slate-800 whitespace-nowrap max-w-[116px] truncate" title={doc.budgetType}>
                                {doc.budgetType}
                              </td>
                              <td className="py-2 px-2 font-mono font-semibold text-[#0F294A] whitespace-nowrap">
                                {doc.treasBudgetId || '—'}
                              </td>
                              <td
                                className="py-2 px-2 font-mono text-[11px] text-slate-600 whitespace-nowrap"
                                title={doc.settlementAccount}
                              >
                                {doc.settlementAccount
                                  ? doc.settlementAccount.length > 10
                                    ? `…${doc.settlementAccount.slice(-6)}`
                                    : doc.settlementAccount
                                  : '—'}
                              </td>
                              <td className="py-2 px-2 text-right whitespace-nowrap">
                                {renderMoneyCell(`docsum:${doc.id}`, displayDocSum, true)}
                              </td>
                              <td className={`py-2 px-2 font-medium whitespace-nowrap max-w-[132px] truncate ${statusTone}`} title={doc.status || ''}>
                                {doc.status || '—'}
                              </td>
                              <td className="py-2 px-2 whitespace-nowrap">
                                {role === 'economist' && onToggleDocEntered ? (
                                  <button
                                    type="button"
                                    aria-pressed={doc.enteredInRegistry}
                                    aria-label={`Hujjat ${doc.treasBudgetId || doc.id}: ${registryLabel}`}
                                    title={
                                      doc.registryDocId
                                        ? `Reestr ID: ${doc.registryDocId}${doc.registryStatus ? ` · ${doc.registryStatus}` : ''} — almashtirish uchun bosing`
                                        : 'Terilgan / Terilmagan holatini almashtirish'
                                    }
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onToggleDocEntered(doc.id);
                                    }}
                                    className={`font-medium hover:underline cursor-pointer ${
                                      doc.enteredInRegistry
                                        ? 'text-emerald-700'
                                        : 'text-amber-700'
                                    }`}
                                  >
                                    {registryLabel}
                                  </button>
                                ) : (
                                  <span
                                    title={
                                      doc.registryDocId
                                        ? `Reestr ID: ${doc.registryDocId}${doc.registryStatus ? ` · ${doc.registryStatus}` : ''}`
                                        : undefined
                                    }
                                    className={`font-medium ${
                                      doc.enteredInRegistry
                                        ? 'text-emerald-700'
                                        : 'text-amber-700'
                                    }`}
                                  >
                                    {registryLabel}
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-2 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  title={moddaListHint || 'Xarajat moddalarini yoyish'}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedDocId(doc.id);
                                    toggleDocExpanded(doc.id);
                                  }}
                                  className="inline-flex items-center gap-0.5 font-mono tabular-nums text-[#0F294A] hover:underline cursor-pointer"
                                >
                                  <span>{docVisibleLines.length} ta</span>
                                  {isExpanded ? (
                                    <ChevronDown className="w-3 h-3 shrink-0" />
                                  ) : (
                                    <ChevronRight className="w-3 h-3 shrink-0" />
                                  )}
                                </button>
                              </td>
                            </tr>

                            {isExpanded && (
                              <tr className="bg-slate-50/80">
                                <td colSpan={11} className="p-0 border-b border-slate-200">
                                  <div className="px-3 py-2.5 pl-6">
                                    {docVisibleLines.length === 0 ? (
                                      <p className="text-[11px] text-slate-500">
                                        Ushbu hujjatda oylik xarajat moddalari ma’lumoti topilmadi.
                                      </p>
                                    ) : (
                                      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
                                        <table className="w-full text-left border-collapse">
                                          <thead>
                                            <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                                              <th className="py-2 px-2.5 whitespace-nowrap border-r border-slate-200">
                                                Modda
                                              </th>
                                              <th className="py-2 px-2.5 min-w-[140px] border-r border-slate-200">
                                                Xarajat moddasi nomi
                                              </th>
                                              <th className="py-2 px-2 text-right whitespace-nowrap border-r border-slate-200 bg-slate-100/60">
                                                Jami
                                              </th>
                                              {SHORT_MONTHS.map((m, idx) => {
                                                const mNum = idx + 1;
                                                const isFocusedMonth = monthFilter === mNum;
                                                return (
                                                  <th
                                                    key={m}
                                                    className={`py-2 px-2 text-right whitespace-nowrap ${
                                                      isFocusedMonth
                                                        ? 'bg-teal-100/70 text-teal-900'
                                                        : ''
                                                    }`}
                                                  >
                                                    {m}
                                                  </th>
                                                );
                                              })}
                                            </tr>
                                          </thead>
                                          <tbody className="divide-y divide-slate-100 text-[11px]">
                                            {docVisibleLines.map((line) => {
                                              const lineOrgKey = `${doc.id}:${line.sheet}`;
                                              const orgs = line.orgAllocations ?? [];
                                              const hasOrgs = orgs.length > 0;
                                              const isOrgOpen = hasOrgs && expandedLineOrgs.has(lineOrgKey);
                                              return (
                                                <React.Fragment key={line.sheet}>
                                                  <tr
                                                    onClick={
                                                      hasOrgs
                                                        ? () => toggleLineOrgs(lineOrgKey)
                                                        : undefined
                                                    }
                                                    className={`transition-colors ${
                                                      hasOrgs ? 'cursor-pointer' : ''
                                                    } ${
                                                      isOrgOpen
                                                        ? 'bg-teal-50/60'
                                                        : 'hover:bg-slate-50/70'
                                                    }`}
                                                  >
                                                    <td className="py-2 px-2.5 font-mono font-semibold text-slate-900 whitespace-nowrap border-r border-slate-200">
                                                      <span className="inline-flex items-center gap-1">
                                                        {hasOrgs ? (
                                                          <button
                                                            type="button"
                                                            aria-expanded={isOrgOpen}
                                                            aria-label={`${doc.treasBudgetId || doc.id} — ${line.sheet} moddasi MTT kesimini ${
                                                              isOrgOpen ? 'yig‘ish' : 'yoyish'
                                                            }`}
                                                            onClick={(e) => {
                                                              e.stopPropagation();
                                                              toggleLineOrgs(lineOrgKey);
                                                            }}
                                                            className="p-0.5 -ml-1 rounded text-slate-500 hover:text-teal-800 hover:bg-teal-100/70 cursor-pointer"
                                                          >
                                                            {isOrgOpen ? (
                                                              <ChevronDown className="w-3 h-3 text-teal-700" />
                                                            ) : (
                                                              <ChevronRight className="w-3 h-3" />
                                                            )}
                                                          </button>
                                                        ) : (
                                                          <span className="w-3 inline-block shrink-0" aria-hidden="true" />
                                                        )}
                                                        <span>{line.sheet}</span>
                                                      </span>
                                                    </td>
                                                    <td className="py-2 px-2.5 text-slate-700 border-r border-slate-200">
                                                      <span>{line.title || EXPENSE_CODE_LABELS[line.sheet] || '—'}</span>
                                                      {hasOrgs && (
                                                        <span className="ml-1.5 font-mono text-[10px] text-teal-700">
                                                          ({orgs.length} MTT)
                                                        </span>
                                                      )}
                                                    </td>
                                                    <td className="py-2 px-2 text-right whitespace-nowrap border-r border-slate-200 bg-slate-50/50">
                                                      {renderMoneyCell(
                                                        `inline:${doc.id}:${line.sheet}:annual`,
                                                        line.annualTotal,
                                                        true
                                                      )}
                                                    </td>
                                                    {SHORT_MONTHS.map((_, idx) => {
                                                      const m = idx + 1;
                                                      const isFocusedMonth = monthFilter === m;
                                                      return (
                                                        <td
                                                          key={m}
                                                          className={`py-2 px-2 text-right whitespace-nowrap ${
                                                            isFocusedMonth ? 'bg-teal-50/70' : ''
                                                          }`}
                                                        >
                                                          {renderMoneyCell(
                                                            `inline:${doc.id}:${line.sheet}:${m}`,
                                                            line.monthlyDeltas[m] ?? 0,
                                                            isFocusedMonth
                                                          )}
                                                        </td>
                                                      );
                                                    })}
                                                  </tr>

                                                  {isOrgOpen &&
                                                    orgs.map((org, orgIdx) => {
                                                      const smetaBadge = getOrgInlineSmetaBadge(
                                                        line.sheet,
                                                        org.organization,
                                                        org.bogchaNum,
                                                        org.monthlyDeltas
                                                      );
                                                      return (
                                                        <tr
                                                          key={`${lineOrgKey}:org:${orgIdx}`}
                                                          className={`text-[11px] ${
                                                            smetaBadge?.kind === 'diff'
                                                              ? 'bg-red-50/45 hover:bg-red-50/75'
                                                              : 'bg-slate-50/90 hover:bg-slate-100/70'
                                                          }`}
                                                        >
                                                          <td className="py-1.5 px-2.5 pl-7 font-mono text-[10px] text-slate-400 whitespace-nowrap border-r border-slate-200">
                                                            MTT
                                                          </td>
                                                          <td className="py-1.5 px-2.5 font-medium text-slate-800 border-r border-slate-200">
                                                            <span>{org.organization}</span>
                                                            {smetaBadge && (
                                                              <button
                                                                type="button"
                                                                title={smetaBadge.title}
                                                                onClick={(e) => {
                                                                  e.stopPropagation();
                                                                  setViewMode('compare');
                                                                }}
                                                                className={`ml-2 font-mono text-[10px] font-semibold hover:underline cursor-pointer ${
                                                                  smetaBadge.kind === 'diff'
                                                                    ? 'text-red-700'
                                                                    : 'text-emerald-700'
                                                                }`}
                                                              >
                                                                [{smetaBadge.label}]
                                                              </button>
                                                            )}
                                                          </td>
                                                          <td className="py-1.5 px-2 text-right whitespace-nowrap border-r border-slate-200 bg-slate-100/40">
                                                            {renderMoneyCell(
                                                              `inline-org:${doc.id}:${line.sheet}:${orgIdx}:annual`,
                                                              org.annualTotal
                                                            )}
                                                          </td>
                                                        {SHORT_MONTHS.map((_, idx) => {
                                                          const m = idx + 1;
                                                          const isFocusedMonth = monthFilter === m;
                                                          return (
                                                            <td
                                                              key={m}
                                                              className={`py-1.5 px-2 text-right whitespace-nowrap ${
                                                                isFocusedMonth ? 'bg-teal-50/70' : ''
                                                              }`}
                                                            >
                                                              {renderMoneyCell(
                                                                `inline-org:${doc.id}:${line.sheet}:${orgIdx}:${m}`,
                                                                org.monthlyDeltas[m] ?? 0,
                                                                isFocusedMonth
                                                              )}
                                                            </td>
                                                          );
                                                        })}
                                                        </tr>
                                                      );
                                                    })}
                                                </React.Fragment>
                                              );
                                            })}
                                          </tbody>
                                        </table>
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* 2. Selected Document UzASBO 12-Month Matrix (TreasBudget/Get/{id}) */}
              {selectedDoc && (
                <section className="bg-white border border-[#DCE3EE] rounded-lg overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-[#DCE3EE] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 bg-[#F7F9FC]">
                    <div className="space-y-0.5 min-w-0">
                      <h2 className="text-[13.5px] font-semibold text-[#0B1B34]">
                        Hujjat tafsiloti: G‘azna ID{' '}
                        <span className="font-mono text-[#0F294A]">
                          {selectedDoc.treasBudgetId || selectedDoc.docNumber || selectedDoc.id}
                        </span>
                      </h2>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                        <span>{selectedDoc.budgetType}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Sana: <span className="font-mono text-slate-700">{selectedDoc.docOn}</span>
                        </span>
                        {selectedDoc.signDate && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              Tasdiqlangan:{' '}
                              <span className="font-mono text-slate-700">{selectedDoc.signDate}</span>
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>
                          X/R:{' '}
                          <span className="font-mono text-slate-700">
                            {selectedDoc.settlementAccount}
                          </span>
                        </span>
                        {selectedDoc.status && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-emerald-700">{selectedDoc.status}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-medium ${
                            selectedDoc.enteredInRegistry ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {selectedDoc.enteredInRegistry
                            ? selectedDoc.registryDocNumber
                              ? `Reestrda: Terilgan (№ ${selectedDoc.registryDocNumber})`
                              : 'Reestrda: Terilgan'
                            : 'Reestrda: Terilmagan'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={exportingExcel}
                        onClick={() => void handleExportExcel([selectedDoc], true)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-white hover:bg-emerald-50 disabled:opacity-50 border border-emerald-200 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        <span>Hujjatni Excel (.xlsx)</span>
                      </button>

                      {selectedDocOrgKeys.length > 0 && (
                        <button
                          type="button"
                          onClick={toggleAllSelectedOrgs}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#0B1B34] bg-white hover:bg-[#EEF4FF] border border-[#DCE3EE] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                        >
                          {allSelectedOrgsExpanded ? (
                            <>
                              <ChevronsDownUp className="w-3.5 h-3.5 text-[#0F294A] shrink-0" />
                              <span>MTT kesimini yig‘ish</span>
                            </>
                          ) : (
                            <>
                              <ChevronsUpDown className="w-3.5 h-3.5 text-[#0F294A] shrink-0" />
                              <span>MTT kesimini yoyish</span>
                            </>
                          )}
                        </button>
                      )}

                      {role === 'economist' && onOpenDistribution && (
                        <button
                          type="button"
                          onClick={onOpenDistribution}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#0F294A] bg-white hover:bg-[#EEF4FF] border border-[#BFD0E8] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <span>32 MTT taqsimotiga o‘tish</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {visibleSelectedLines.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      Ushbu hujjatda oylik modda tafsilotlari bo‘sh (UzASBO’dan faqat sarlavha kelgan bo‘lishi mumkin).
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                            <th className="py-2.5 px-3.5 sticky left-0 z-10 bg-slate-50 whitespace-nowrap border-r border-slate-200">
                              Modda
                            </th>
                            <th className="py-2.5 px-3.5 min-w-[200px] border-r border-slate-200">
                              Xarajat moddasi nomi
                            </th>
                            <th className="py-2.5 px-3 text-right whitespace-nowrap border-r border-slate-200 bg-slate-100/70">
                              Jami (Yillik)
                            </th>
                            {SHORT_MONTHS.map((m, idx) => {
                              const isFocusedMonth = monthFilter === idx + 1;
                              return (
                                <th
                                  key={m}
                                  className={`py-2.5 px-3 text-right whitespace-nowrap ${
                                    isFocusedMonth ? 'bg-teal-100/70 text-teal-900' : ''
                                  }`}
                                >
                                  {m}
                                </th>
                              );
                            })}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {visibleSelectedLines.map((line) => {
                            const lineOrgKey = `${selectedDoc.id}:${line.sheet}`;
                            const orgs = line.orgAllocations ?? [];
                            const hasOrgs = orgs.length > 0;
                            const isOrgOpen = hasOrgs && expandedLineOrgs.has(lineOrgKey);
                            return (
                              <React.Fragment key={line.sheet}>
                                <tr
                                  onClick={hasOrgs ? () => toggleLineOrgs(lineOrgKey) : undefined}
                                  className={`transition-colors ${hasOrgs ? 'cursor-pointer' : ''} ${
                                    isOrgOpen ? 'bg-teal-50/60' : 'hover:bg-slate-50/70'
                                  }`}
                                >
                                  <td
                                    className={`py-2.5 px-3.5 sticky left-0 z-10 font-mono font-semibold text-slate-900 whitespace-nowrap border-r border-slate-200 ${
                                      isOrgOpen ? 'bg-teal-50' : 'bg-white'
                                    }`}
                                  >
                                    <span className="inline-flex items-center gap-1.5">
                                      {hasOrgs ? (
                                        <button
                                          type="button"
                                          aria-expanded={isOrgOpen}
                                          aria-label={`Tafsilot — ${line.sheet} moddasi MTT kesimini ${
                                            isOrgOpen ? 'yig‘ish' : 'yoyish'
                                          }`}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            toggleLineOrgs(lineOrgKey);
                                          }}
                                          className="p-0.5 -ml-1 rounded text-slate-500 hover:text-teal-800 hover:bg-teal-100/70 cursor-pointer"
                                        >
                                          {isOrgOpen ? (
                                            <ChevronDown className="w-3.5 h-3.5 text-teal-700" />
                                          ) : (
                                            <ChevronRight className="w-3.5 h-3.5" />
                                          )}
                                        </button>
                                      ) : (
                                        <span className="w-3.5 inline-block shrink-0" aria-hidden="true" />
                                      )}
                                      <span>{line.sheet}</span>
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3.5 text-slate-700 border-r border-slate-200">
                                    <span>{line.title || EXPENSE_CODE_LABELS[line.sheet] || '—'}</span>
                                    {hasOrgs && (
                                      <span className="ml-2 font-mono text-[11px] text-teal-700">
                                        ({orgs.length} MTT)
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 text-right whitespace-nowrap border-r border-slate-200 bg-slate-50/50">
                                    {renderMoneyCell(
                                      `detail:${selectedDoc.id}:${line.sheet}:annual`,
                                      line.annualTotal,
                                      true
                                    )}
                                  </td>
                                  {SHORT_MONTHS.map((_, idx) => {
                                    const m = idx + 1;
                                    const val = line.monthlyDeltas[m] ?? 0;
                                    const isFocusedMonth = monthFilter === m;
                                    return (
                                      <td
                                        key={m}
                                        className={`py-2.5 px-3 text-right whitespace-nowrap ${
                                          isFocusedMonth ? 'bg-teal-50/70' : ''
                                        }`}
                                      >
                                        {renderMoneyCell(
                                          `detail:${selectedDoc.id}:${line.sheet}:${m}`,
                                          val,
                                          isFocusedMonth
                                        )}
                                      </td>
                                    );
                                  })}
                                </tr>

                                {isOrgOpen &&
                                  orgs.map((org, orgIdx) => {
                                    const smetaBadge = getOrgInlineSmetaBadge(
                                      line.sheet,
                                      org.organization,
                                      org.bogchaNum,
                                      org.monthlyDeltas
                                    );
                                    return (
                                      <tr
                                        key={`${lineOrgKey}:detail-org:${orgIdx}`}
                                        className={`text-[11px] ${
                                          smetaBadge?.kind === 'diff'
                                            ? 'bg-red-50/45 hover:bg-red-50/75'
                                            : 'bg-slate-50/90 hover:bg-slate-100/70'
                                        }`}
                                      >
                                        <td className="py-2 px-3.5 pl-9 sticky left-0 z-10 bg-slate-50 font-mono text-[10px] text-slate-400 whitespace-nowrap border-r border-slate-200">
                                          MTT
                                        </td>
                                        <td className="py-2 px-3.5 font-medium text-slate-800 border-r border-slate-200">
                                          <span>{org.organization}</span>
                                          {smetaBadge && (
                                            <button
                                              type="button"
                                              title={smetaBadge.title}
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setViewMode('compare');
                                              }}
                                              className={`ml-2 font-mono text-[10px] font-semibold hover:underline cursor-pointer ${
                                                smetaBadge.kind === 'diff'
                                                  ? 'text-red-700'
                                                  : 'text-emerald-700'
                                              }`}
                                            >
                                              [{smetaBadge.label}]
                                            </button>
                                          )}
                                        </td>
                                        <td className="py-2 px-3 text-right whitespace-nowrap border-r border-slate-200 bg-slate-100/40">
                                          {renderMoneyCell(
                                            `detail-org:${selectedDoc.id}:${line.sheet}:${orgIdx}:annual`,
                                            org.annualTotal
                                          )}
                                        </td>
                                      {SHORT_MONTHS.map((_, idx) => {
                                        const m = idx + 1;
                                        const isFocusedMonth = monthFilter === m;
                                        return (
                                          <td
                                            key={m}
                                            className={`py-2 px-3 text-right whitespace-nowrap ${
                                              isFocusedMonth ? 'bg-teal-50/70' : ''
                                            }`}
                                          >
                                            {renderMoneyCell(
                                              `detail-org:${selectedDoc.id}:${line.sheet}:${orgIdx}:${m}`,
                                              org.monthlyDeltas[m] ?? 0,
                                              isFocusedMonth
                                            )}
                                          </td>
                                        );
                                      })}
                                      </tr>
                                    );
                                  })}
                              </React.Fragment>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr className="border-t-2 border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900">
                            <td className="py-2.5 px-3.5 sticky left-0 z-10 bg-slate-50 border-r border-slate-200 whitespace-nowrap">
                              JAMI
                            </td>
                            <td className="py-2.5 px-3.5 text-slate-500 font-normal border-r border-slate-200">
                              {visibleSelectedLines.length} ta xarajat moddasi
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap border-r border-slate-200 bg-slate-100/70">
                              {renderMoneyCell(`detail-tot:${selectedDoc.id}:annual`, selectedDocTotals.annual, true)}
                            </td>
                            {SHORT_MONTHS.map((_, idx) => {
                              const m = idx + 1;
                              const isFocusedMonth = monthFilter === m;
                              return (
                                <td
                                  key={m}
                                  className={`py-2.5 px-3 text-right whitespace-nowrap ${
                                    isFocusedMonth ? 'bg-teal-100/60' : ''
                                  }`}
                                >
                                  {renderMoneyCell(
                                    `detail-tot:${selectedDoc.id}:${m}`,
                                    selectedDocTotals.byMonth[m] ?? 0,
                                    true
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}
                </section>
              )}
            </>
          ) : (
            /* Mode 2: Expense-Code Breakdown & Aggregated 12-Month Matrix (expandable per-document rows) */
            <section className="bg-white border border-[#DCE3EE] rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[#DCE3EE] bg-[#F7F9FC] flex flex-wrap items-center justify-between gap-2.5">
                <div className="space-y-0.5">
                  <h2 className="text-[13.5px] font-semibold text-[#0B1B34]">
                    Xarajat moddalari kesimida G‘azna o‘zgarishlari ({filteredDocs.length} ta hujjat)
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Har bir xarajat moddasini bosib, unga ta’sir qilgan barcha G‘azna hujjatlarini 12 oy kesimida ko‘rishingiz mumkin
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={exportingExcel || filteredDocs.length === 0}
                    onClick={() => void handleExportExcel(filteredDocs, false)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-white hover:bg-emerald-50 disabled:opacity-50 border border-emerald-200 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span>{exportingExcel ? 'Tayyorlanmoqda...' : 'Excel (.xlsx)'}</span>
                  </button>

                  {aggregated.rows.length > 0 && (
                    <button
                      type="button"
                      onClick={toggleAllSheetsExpanded}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#0B1B34] bg-white hover:bg-[#EEF4FF] border border-[#DCE3EE] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {allSheetsExpanded ? (
                        <>
                          <ChevronsDownUp className="w-3.5 h-3.5 text-[#0F294A] shrink-0" />
                          <span>Barchasini yig‘ish</span>
                        </>
                      ) : (
                        <>
                          <ChevronsUpDown className="w-3.5 h-3.5 text-[#0F294A] shrink-0" />
                          <span>Hujjatlarni yoyish</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {aggregated.rows.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Tanlangan hujjatlarda oylik modda o‘zgarishlari topilmadi.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                        <th className="py-2.5 px-3.5 sticky left-0 z-10 bg-slate-50 whitespace-nowrap border-r border-slate-200">
                          Modda / G‘azna ID
                        </th>
                        <th className="py-2.5 px-3.5 min-w-[220px] border-r border-slate-200">
                          Xarajat moddasi nomi / Hujjat
                        </th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap border-r border-slate-200">
                          Hujjat
                        </th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap border-r border-slate-200 bg-slate-100/70">
                          Jami (Yillik)
                        </th>
                        {SHORT_MONTHS.map((m, idx) => {
                          const isFocusedMonth = monthFilter === idx + 1;
                          return (
                            <th
                              key={m}
                              className={`py-2.5 px-3 text-right whitespace-nowrap ${
                                isFocusedMonth ? 'bg-teal-100/70 text-teal-900' : ''
                              }`}
                            >
                              {m}
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {aggregated.rows.map((row) => {
                        const isSheetOpen = expandedSheets.has(row.sheet);
                        return (
                          <React.Fragment key={row.sheet}>
                            <tr
                              onClick={() => toggleSheetExpanded(row.sheet)}
                              className={`transition-colors cursor-pointer ${
                                isSheetOpen ? 'bg-teal-50/70' : 'hover:bg-slate-50/80'
                              }`}
                            >
                              <td
                                className={`py-2.5 px-3.5 sticky left-0 z-10 font-mono font-semibold text-slate-900 whitespace-nowrap border-r border-slate-200 ${
                                  isSheetOpen ? 'bg-teal-50' : 'bg-white'
                                }`}
                              >
                                <span className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    aria-expanded={isSheetOpen}
                                    aria-label={`${row.sheet} moddasi hujjatlarini ${
                                      isSheetOpen ? 'yig‘ish' : 'yoyish'
                                    }`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleSheetExpanded(row.sheet);
                                    }}
                                    className="p-0.5 -ml-1 rounded text-slate-500 hover:text-teal-800 cursor-pointer"
                                  >
                                    {isSheetOpen ? (
                                      <ChevronDown className="w-3.5 h-3.5 text-teal-700" />
                                    ) : (
                                      <ChevronRight className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                  <span>{row.sheet}</span>
                                </span>
                              </td>
                              <td className="py-2.5 px-3.5 text-slate-800 font-medium border-r border-slate-200">
                                {row.title || '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-teal-800 whitespace-nowrap border-r border-slate-200">
                                {row.docCount} ta
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap border-r border-slate-200 bg-slate-50/50">
                                {renderMoneyCell(`agg:${row.sheet}:annual`, row.annualTotal, true)}
                              </td>
                              {SHORT_MONTHS.map((_, idx) => {
                                const m = idx + 1;
                                const isFocusedMonth = monthFilter === m;
                                return (
                                  <td
                                    key={m}
                                    className={`py-2.5 px-3 text-right whitespace-nowrap ${
                                      isFocusedMonth ? 'bg-teal-50/70' : ''
                                    }`}
                                  >
                                    {renderMoneyCell(`agg:${row.sheet}:${m}`, row.months[m] ?? 0, true)}
                                  </td>
                                );
                              })}
                            </tr>

                            {isSheetOpen &&
                              row.entries.map((entry) => {
                                const parentDoc = docById.get(entry.docId);
                                const isEntered = parentDoc?.enteredInRegistry ?? false;
                                return (
                                  <tr
                                    key={`${row.sheet}:${entry.docId}`}
                                    className="bg-slate-50/70 hover:bg-slate-100/70 text-[11px]"
                                  >
                                    <td className="py-2 px-3.5 pl-8 sticky left-0 z-10 bg-slate-50 font-mono whitespace-nowrap border-r border-slate-200">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSelectedDocId(entry.docId);
                                          setViewMode('docs');
                                        }}
                                        title="Ushbu hujjatni ro‘yxatda ochish"
                                        className="font-semibold text-teal-800 hover:underline cursor-pointer"
                                      >
                                        {entry.treasBudgetId || entry.docId}
                                      </button>
                                    </td>
                                    <td className="py-2 px-3.5 text-slate-600 border-r border-slate-200">
                                      <span className="font-mono font-medium text-slate-800">
                                        № {entry.docNumber || '—'}
                                      </span>
                                      <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                                      <span className="font-mono tabular-nums">{entry.docOn || '—'}</span>
                                      {entry.settlementAccount && (
                                        <>
                                          <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                                          <span className="font-mono text-slate-500">
                                            …{entry.settlementAccount.slice(-6)}
                                          </span>
                                        </>
                                      )}
                                    </td>
                                    <td className="py-2 px-3 text-right whitespace-nowrap border-r border-slate-200">
                                      <span
                                        className={`font-medium ${
                                          isEntered ? 'text-emerald-700' : 'text-amber-700'
                                        }`}
                                      >
                                        {isEntered ? 'Terilgan' : 'Terilmagan'}
                                      </span>
                                    </td>
                                    <td className="py-2 px-3 text-right whitespace-nowrap border-r border-slate-200 bg-slate-100/40">
                                      {renderMoneyCell(
                                        `agg-entry:${row.sheet}:${entry.docId}:annual`,
                                        entry.annualTotal
                                      )}
                                    </td>
                                    {SHORT_MONTHS.map((_, idx) => {
                                      const m = idx + 1;
                                      const isFocusedMonth = monthFilter === m;
                                      return (
                                        <td
                                          key={m}
                                          className={`py-2 px-3 text-right whitespace-nowrap ${
                                            isFocusedMonth ? 'bg-teal-50/70' : ''
                                          }`}
                                        >
                                          {renderMoneyCell(
                                            `agg-entry:${row.sheet}:${entry.docId}:${m}`,
                                            entry.months[m] ?? 0,
                                            isFocusedMonth
                                          )}
                                        </td>
                                      );
                                    })}
                                  </tr>
                                );
                              })}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900">
                        <td className="py-2.5 px-3.5 sticky left-0 z-10 bg-slate-50 border-r border-slate-200 whitespace-nowrap">
                          JAMI
                        </td>
                        <td className="py-2.5 px-3.5 text-slate-500 font-normal border-r border-slate-200">
                          {aggregated.rows.length} ta modda
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 border-r border-slate-200 whitespace-nowrap">
                          {filteredDocs.length} ta
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap border-r border-slate-200 bg-slate-100/70">
                          {renderMoneyCell('agg-tot:annual', aggregated.grandTotal, true)}
                        </td>
                        {SHORT_MONTHS.map((_, idx) => {
                          const m = idx + 1;
                          const isFocusedMonth = monthFilter === m;
                          return (
                            <td
                              key={m}
                              className={`py-2.5 px-3 text-right whitespace-nowrap ${
                                isFocusedMonth ? 'bg-teal-100/60' : ''
                              }`}
                            >
                              {renderMoneyCell(
                                `agg-tot:${m}`,
                                aggregated.totalsByMonth[m] ?? 0,
                                true
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
};
