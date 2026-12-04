import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Database,
  FileJson,
  Lightbulb,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { KindergartenInfo, MONTHS_UZ, TreasuryAccountGroup } from '../lib/bogchalar';
import { codeToSheetName, formatMoney, parseNumber, SmetaWorkbookInfo } from '../lib/smetaEngine';
import {
  aggregateOfficialDeltas,
  autoDistributeProportionally,
  BudgetChangeDoc,
  buildSmartAllocationSuggestions,
  compareOfficialVsSmetaExistingDelta,
  DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT,
  getEligibleMonthsForCode,
  MttRedistributionPlan,
  validateDistributionBalance,
} from '../lib/smetaDistribution';

interface BudgetChangesViewProps {
  smetaInfo: SmetaWorkbookInfo | null;
  bogchalar: KindergartenInfo[];
  accountGroups: TreasuryAccountGroup[];
  docs: BudgetChangeDoc[];
  plans: Record<string, MttRedistributionPlan>;
  paymentRegistryCount?: number;
  syncConnected?: boolean;
  syncWatching?: boolean;
  isSyncScanning?: boolean;
  onSyncNow?: () => void;
  onOpenExtension?: () => void;
  onImportMarkazJson: (file: File) => void;
  onAddManualDoc: (doc: BudgetChangeDoc) => void;
  onToggleDocEntered: (docId: string) => void;
  onDeleteDoc: (docId: string) => void;
  onUpsertPlan: (plan: MttRedistributionPlan) => void;
  onLoadDemo: () => void;
}

const SHORT_MONTHS = ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'Iyun', 'Iyul', 'Avg', 'Sen', 'Okt', 'Noy', 'Dek'];

export const BudgetChangesView: React.FC<BudgetChangesViewProps> = ({
  smetaInfo,
  bogchalar,
  accountGroups,
  docs,
  plans,
  paymentRegistryCount = 0,
  syncConnected = false,
  syncWatching = false,
  isSyncScanning = false,
  onSyncNow,
  onOpenExtension,
  onImportMarkazJson,
  onAddManualDoc,
  onToggleDocEntered,
  onDeleteDoc,
  onUpsertPlan,
  onLoadDemo,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Only docs NOT marked as "Terilgan" count toward pending official targets
  const officialTargets = useMemo(
    () => aggregateOfficialDeltas(docs, { excludeEntered: true }),
    [docs]
  );

  const enteredDocsCount = useMemo(
    () => docs.filter((d) => d.alreadyEntered).length,
    [docs]
  );
  const pendingDocsCount = docs.length - enteredDocsCount;

  // Unique modda codes that have at least one unentered official G'azna-klient change
  const moddaList = useMemo(() => {
    const map = new Map<
      string,
      { sheet: string; rawCode: string; title: string; minMonth: number; totalAnnualDelta: number }
    >();
    for (const t of officialTargets) {
      const prev = map.get(t.sheet);
      if (!prev) {
        map.set(t.sheet, {
          sheet: t.sheet,
          rawCode: t.rawCode,
          title: t.title,
          minMonth: t.minAllowedMonth,
          totalAnnualDelta: t.officialDelta,
        });
      } else {
        prev.minMonth = Math.min(prev.minMonth, t.minAllowedMonth);
        prev.totalAnnualDelta = Math.round((prev.totalAnnualDelta + t.officialDelta) * 100) / 100;
        if (!prev.title && t.title) prev.title = t.title;
      }
    }
    return Array.from(map.values()).sort((a, b) => a.sheet.localeCompare(b.sheet));
  }, [officialTargets]);

  const [selectedSheet, setSelectedSheet] = useState<string>('');
  const [selectedMonth, setSelectedMonth] = useState<number>(11);
  const [showAddForm, setShowAddForm] = useState(false);

  // Manual official G'azna-klient doc entry form
  const [manualAccountCode, setManualAccountCode] = useState(
    accountGroups[0]?.centralAccountCode || DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT
  );
  const [manualTreasId, setManualTreasId] = useState('');
  const [manualDocOn, setManualDocOn] = useState('18.11.2026');
  const [manualCode, setManualCode] = useState('42 52 110');
  const [manualMonth, setManualMonth] = useState(11);
  const [manualDeltaStr, setManualDeltaStr] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);

  // Keep selectedSheet valid whenever docs / entered flags change
  useEffect(() => {
    if (moddaList.length === 0) {
      setSelectedSheet('');
      return;
    }
    if (!selectedSheet || !moddaList.some((m) => m.sheet === selectedSheet)) {
      const first = moddaList[0];
      setSelectedSheet(first.sheet);
      setSelectedMonth(first.minMonth);
    }
  }, [moddaList, selectedSheet]);

  const eligibleMonths = useMemo(
    () => (selectedSheet ? getEligibleMonthsForCode(docs, selectedSheet, true) : []),
    [docs, selectedSheet]
  );

  // Keep selectedMonth within eligibleMonths ("shu va undan keyingi oylar")
  useEffect(() => {
    if (eligibleMonths.length > 0 && !eligibleMonths.includes(selectedMonth)) {
      setSelectedMonth(eligibleMonths[0]);
    }
  }, [eligibleMonths, selectedMonth]);

  const targetByKey = useMemo(() => {
    const map = new Map<string, (typeof officialTargets)[number]>();
    for (const t of officialTargets) map.set(t.key, t);
    return map;
  }, [officialTargets]);

  const activePlanKey = selectedSheet ? `${selectedSheet}|${selectedMonth}` : '';
  const activeOfficialTarget = activePlanKey ? targetByKey.get(activePlanKey) : undefined;
  const activeOfficialDelta = activeOfficialTarget?.officialDelta ?? 0;

  // NEVER auto-fill allocations! Default plan always starts empty (`allocations: {}`, `applied: false`)
  const activePlan: MttRedistributionPlan | null = useMemo(() => {
    if (!selectedSheet) return null;
    const existing = plans[activePlanKey];
    if (existing) {
      return {
        ...existing,
        officialDelta: activeOfficialDelta,
      };
    }
    return {
      key: activePlanKey,
      sheet: selectedSheet,
      monthIdx: selectedMonth,
      officialDelta: activeOfficialDelta,
      allocations: {},
      applied: false,
    };
  }, [selectedSheet, selectedMonth, activePlanKey, activeOfficialDelta, plans]);

  const balance = useMemo(() => {
    if (!activePlan) {
      return { officialDelta: 0, allocatedSum: 0, diff: 0, isBalanced: true, nonZeroCount: 0 };
    }
    return validateDistributionBalance(activePlan.officialDelta, activePlan.allocations);
  }, [activePlan]);

  // Compare official G'azna-klient delta against changes ALREADY present in uploaded Smeta workbook
  const smetaComparison = useMemo(() => {
    if (!selectedSheet) return null;
    return compareOfficialVsSmetaExistingDelta(
      smetaInfo,
      selectedSheet,
      selectedMonth,
      activeOfficialDelta,
      bogchalar
    );
  }, [smetaInfo, selectedSheet, selectedMonth, activeOfficialDelta, bogchalar]);

  // Pure advisory-only suggestions (NEVER written to state or Smeta automatically!)
  const suggestions = useMemo(() => {
    if (!selectedSheet) return {};
    return buildSmartAllocationSuggestions(
      activeOfficialDelta,
      smetaInfo,
      selectedSheet,
      selectedMonth,
      bogchalar
    );
  }, [activeOfficialDelta, smetaInfo, selectedSheet, selectedMonth, bogchalar]);

  const suggestionCount = useMemo(() => Object.keys(suggestions).length, [suggestions]);

  const appliedPlansCount = useMemo(() => {
    return Object.values(plans).filter(
      (p) => p.applied && validateDistributionBalance(p.officialDelta, p.allocations).isBalanced
    ).length;
  }, [plans]);

  const activeLayout = selectedSheet && smetaInfo ? smetaInfo.layouts[selectedSheet] : undefined;

  const updateAllocation = (bogchaNum: number, rawValue: string) => {
    if (!activePlan) return;
    const cleaned = rawValue.replace(/\s+/g, '').replace(',', '.');
    const parsed = cleaned === '' || cleaned === '-' ? 0 : Number(cleaned);
    if (!Number.isFinite(parsed)) return;

    const nextAllocs = { ...activePlan.allocations };
    if (Math.abs(parsed) < 0.01) {
      delete nextAllocs[bogchaNum];
    } else {
      nextAllocs[bogchaNum] = Math.round(parsed * 100) / 100;
    }

    const nextCheck = validateDistributionBalance(activePlan.officialDelta, nextAllocs);
    onUpsertPlan({
      ...activePlan,
      allocations: nextAllocs,
      applied: activePlan.applied && nextCheck.isBalanced,
    });
  };

  // Copies a single MTT's advisory suggestion into its editable draft input (applied stays false!)
  const handleAcceptSingleSuggestion = (bogchaNum: number) => {
    if (!activePlan) return;
    const s = suggestions[bogchaNum];
    if (!s) return;
    const nextAllocs = { ...activePlan.allocations, [bogchaNum]: s.suggestedDelta };
    onUpsertPlan({
      ...activePlan,
      allocations: nextAllocs,
      applied: false,
    });
  };

  // Copies ALL advisory suggestions into editable draft inputs ONLY (applied stays false until explicit confirmation!)
  const handleCopyAllSuggestionsToDraft = () => {
    if (!activePlan || suggestionCount === 0) return;
    const draftAllocs: Record<number, number> = {};
    for (const s of Object.values(suggestions)) {
      draftAllocs[s.bogchaNum] = s.suggestedDelta;
    }
    onUpsertPlan({
      ...activePlan,
      allocations: draftAllocs,
      applied: false,
    });
  };

  const handleCloseRemainderOnMtt = (bogchaNum: number) => {
    if (!activePlan || Math.abs(balance.diff) < 0.01) return;
    const cur = activePlan.allocations[bogchaNum] ?? 0;
    const nextVal = Math.round((cur + balance.diff) * 100) / 100;
    const nextAllocs = { ...activePlan.allocations };
    if (Math.abs(nextVal) < 0.01) delete nextAllocs[bogchaNum];
    else nextAllocs[bogchaNum] = nextVal;
    onUpsertPlan({
      ...activePlan,
      allocations: nextAllocs,
      applied: false,
    });
  };

  const handleDraftProportionally = (mode: 'smeta' | 'equal') => {
    if (!activePlan) return;
    const draftAllocs = autoDistributeProportionally(
      activePlan.officialDelta,
      smetaInfo,
      activePlan.sheet,
      activePlan.monthIdx,
      bogchalar,
      mode
    );
    onUpsertPlan({
      ...activePlan,
      allocations: draftAllocs,
      applied: false,
    });
  };

  const handleClearAllocations = () => {
    if (!activePlan) return;
    onUpsertPlan({
      ...activePlan,
      allocations: {},
      applied: false,
    });
  };

  const handleToggleApply = () => {
    if (!activePlan) return;
    if (!activePlan.applied && !balance.isBalanced) return;
    onUpsertPlan({
      ...activePlan,
      applied: !activePlan.applied,
    });
  };

  const handleSubmitManualDoc = (e: React.FormEvent) => {
    e.preventDefault();
    const digits = manualCode.replace(/\D/g, '');
    if (digits.length !== 7) {
      setManualError('Xarajat moddasi 7 ta raqamdan iborat bo‘lishi kerak (masalan: 42 52 110).');
      return;
    }
    const deltaVal = parseNumber(manualDeltaStr);
    if (!Number.isFinite(deltaVal) || Math.abs(deltaVal) < 0.01) {
      setManualError('Rasmiy G‘azna-klient o‘zgarish summasini kiriting (0 dan farqli, + yoki -).');
      return;
    }
    const sheet = codeToSheetName(digits);
    const id = `manual-${Date.now()}`;
    const doc: BudgetChangeDoc = {
      id,
      docNumber: manualTreasId.trim() || `GK-${String(Date.now()).slice(-4)}`,
      docOn: manualDocOn.trim() || `18.${String(manualMonth).padStart(2, '0')}.2026`,
      docMonth: manualMonth,
      treasBudgetId: manualTreasId.trim() || 'Qo‘lda kiritilgan',
      budgetType: 'Документ на изменение',
      status: 'Принят к исполнению',
      docSum: deltaVal,
      settlementAccount: manualAccountCode || DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT,
      source: 'manual',
      alreadyEntered: false,
      lines: [
        {
          sheet,
          rawCode: digits,
          title: '',
          monthlyDeltas: { [manualMonth]: deltaVal },
          annualTotal: deltaVal,
        },
      ],
    };
    onAddManualDoc(doc);
    setSelectedSheet(sheet);
    setSelectedMonth(manualMonth);
    setManualTreasId('');
    setManualDeltaStr('');
    setManualError(null);
    setShowAddForm(false);
  };

  return (
    <div className="space-y-6">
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

      {/* Header Control Bar */}
      <section className="bg-white border border-[#DCE3EE] rounded-lg px-4 py-3 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div className="space-y-0.5 max-w-2xl">
          <h1 className="text-[15px] font-bold text-[#0B1B34]">
            G‘azna-klient smeta o‘zgarishlari va 32 MTT tavsiyaviy taqsimoti
          </h1>
          <p className="text-[11.5px] text-slate-500 leading-relaxed">
            Hujjatlar Chrome Extension orqali avtomatik keladi. Dastur Smetaga o‘zicha kiritmaydi — faqat 32 MTT kesimida <span className="font-medium text-slate-700">tavsiya (Taklif)</span> ko‘rsatadi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onSyncNow && (
            <button
              type="button"
              onClick={onSyncNow}
              disabled={isSyncScanning}
              title={syncWatching ? 'Avto-kuzatish faol' : 'Sinxron papkani tekshirish'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11.5px] font-medium text-[#0B1B34] bg-[#F4F6FA] hover:bg-[#E7EDF6] border border-[#DCE3EE] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#0F294A] ${isSyncScanning ? 'animate-spin' : ''}`} />
              {syncConnected ? 'Sinxron tekshirish' : 'Extension sozlash'}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setShowAddForm((v) => !v);
              setManualError(null);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11.5px] font-medium text-[#0B1B34] bg-white hover:bg-[#F4F6FA] border border-[#DCE3EE] rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            {showAddForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5 text-[#0F294A]" />}
            {showAddForm ? 'Yopish' : 'Qo‘lda hujjat kiritish'}
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11.5px] font-medium text-slate-600 hover:text-[#0B1B34] bg-white hover:bg-[#F4F6FA] border border-[#DCE3EE] rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <FileJson className="w-3.5 h-3.5 text-[#0F294A]" />
            JSON (zaxira)
          </button>
        </div>
      </section>

      {/* Collapsible Manual G'azna-klient Document Form */}
      {showAddForm && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Rasmiy G‘azna-klient o‘zgarish hujjatini qo‘shish
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                UzASBO’dagi «Казначейские сметы» (masalan, ID <span className="font-mono">301573291</span>) hujjatidagi modda, oy va rasmiy summani kiriting.
              </p>
            </div>
            {accountGroups.length > 0 && (
              <div className="flex items-center gap-2">
                <label htmlFor="manual-account-select" className="text-[11px] font-medium text-slate-600 whitespace-nowrap">
                  Hisob raqam:
                </label>
                <select
                  id="manual-account-select"
                  value={manualAccountCode}
                  onChange={(e) => setManualAccountCode(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-600"
                >
                  {accountGroups.map((g) => (
                    <option key={g.id} value={g.centralAccountCode}>
                      {g.name} ({g.centralAccountCode.slice(-5)})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <form onSubmit={handleSubmitManualDoc} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
            <div>
              <label htmlFor="manual-treas-id" className="block text-[11px] font-medium text-slate-600 mb-1">
                G‘azna-klient ID
              </label>
              <input
                id="manual-treas-id"
                type="text"
                placeholder="301573291"
                value={manualTreasId}
                onChange={(e) => setManualTreasId(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label htmlFor="manual-doc-date" className="block text-[11px] font-medium text-slate-600 mb-1">
                Hujjat sanasi
              </label>
              <input
                id="manual-doc-date"
                type="text"
                placeholder="18.11.2026"
                value={manualDocOn}
                onChange={(e) => setManualDocOn(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label htmlFor="manual-modda" className="block text-[11px] font-medium text-slate-600 mb-1">
                Xarajat moddasi
              </label>
              <input
                id="manual-modda"
                type="text"
                list="smeta-sheets-datalist"
                placeholder="42 52 110"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-600"
              />
              <datalist id="smeta-sheets-datalist">
                {(smetaInfo?.sheetNames ?? [])
                  .filter((s) => /^\d{2}\s\d{2}\s\d{3}$/.test(s))
                  .map((s) => (
                    <option key={s} value={s} />
                  ))}
              </datalist>
            </div>

            <div>
              <label htmlFor="manual-month" className="block text-[11px] font-medium text-slate-600 mb-1">
                O‘zgarish oyi
              </label>
              <select
                id="manual-month"
                value={manualMonth}
                onChange={(e) => setManualMonth(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-600"
              >
                {MONTHS_UZ.map((m, i) => (
                  <option key={m} value={i + 1}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="manual-delta" className="block text-[11px] font-medium text-slate-600 mb-1">
                Rasmiy summa (+ / -)
              </label>
              <input
                id="manual-delta"
                type="text"
                placeholder="-520337"
                value={manualDeltaStr}
                onChange={(e) => setManualDeltaStr(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-600"
              />
            </div>

            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Ro‘yxatga qo‘shish
            </button>
          </form>

          {manualError && (
            <p className="text-xs text-red-600 flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{manualError}</span>
            </p>
          )}
        </section>
      )}

      {docs.length === 0 ? (
        <section className="bg-white border border-[#DCE3EE] rounded-lg p-8 lg:p-10 text-center space-y-4">
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h2 className="text-base font-semibold text-[#0B1B34]">
              G‘azna-klient o‘zgarishlari Chrome Extension orqali avtomatik keladi
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              Markaz profilida kengaytma orqali «1. Markazni yuklash» tugmasini bossangiz, barcha G‘azna hujjatlari bu yerga avtomatik tushadi va 32 ta bog‘cha bo‘yicha tavsiyaviy taqsimot tayyorlanadi.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {(onSyncNow || onOpenExtension) && (
              <button
                type="button"
                onClick={onSyncNow ?? onOpenExtension}
                disabled={isSyncScanning}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0F294A] hover:bg-[#163A66] rounded-md transition-colors cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncScanning ? 'animate-spin' : ''}`} />
                {syncConnected ? 'Sinxron papkani tekshirish' : 'Extension sozlamasiga o‘tish'}
              </button>
            )}
            <button
              type="button"
              onClick={onLoadDemo}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#0B1B34] bg-[#F4F6FA] hover:bg-[#E7EDF6] border border-[#DCE3EE] rounded-md transition-colors cursor-pointer"
            >
              <Database className="w-3.5 h-3.5 text-[#0F294A]" />
              Namuna bilan sinash
            </button>
          </div>
          <div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="text-[11.5px] text-slate-500 hover:text-[#0F294A] underline underline-offset-2 cursor-pointer"
            >
              yoki Markaz JSON faylini qo‘lda tanlash (zaxira)
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* Official G'azna-klient Documents Summary Strip with Terilgan / Kutilmoqda toggle */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Rasmiy G‘azna-klient hujjatlari ({docs.length} ta)
                </h2>
                <p className="text-[11px] text-slate-500">
                  Kutilmoqda: <span className="font-mono font-semibold text-slate-900">{pendingDocsCount}</span>
                  {' · '}Terilgan: <span className="font-mono font-semibold text-emerald-700">{enteredDocsCount}</span>
                  {' · '}Tasdiqlangan taqsimotlar: <span className="font-mono font-semibold text-teal-700">{appliedPlansCount}</span>
                  {paymentRegistryCount > 0 && (
                    <>
                      {' · '}Markaz to‘lovlari: <span className="font-mono font-semibold text-slate-800">{paymentRegistryCount} ta</span>
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="py-2 px-4">G‘azna ID / №</th>
                    <th className="py-2 px-4">Sana</th>
                    <th className="py-2 px-4">Holati (Smetada)</th>
                    <th className="py-2 px-4">Modda o‘zgarishlari</th>
                    <th className="py-2 px-4 text-right">Hujjat summasi</th>
                    <th className="py-2 px-4 text-right">Amal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {docs.map((doc) => {
                    const isEntered = Boolean(doc.alreadyEntered);
                    return (
                      <tr
                        key={doc.id}
                        className={isEntered ? 'bg-slate-50/60 text-slate-500' : 'hover:bg-slate-50/70'}
                      >
                        <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                          <div>{doc.treasBudgetId || doc.docNumber}</div>
                          <div className="text-[10px] font-normal text-slate-400">
                            …{doc.settlementAccount.slice(-6)}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">{doc.docOn}</td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onToggleDocEntered(doc.id)}
                            aria-pressed={isEntered}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                              isEntered
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            <Check className={`w-3 h-3 ${isEntered ? 'text-emerald-700' : 'text-slate-300'}`} />
                            {isEntered ? 'Terilgan' : 'Kutilmoqda'}
                          </button>
                        </td>
                        <td className="py-2.5 px-4 text-slate-700">
                          {doc.lines.length === 0 ? (
                            <span className="text-amber-700">
                              Modda tafsiloti biriktirilmagan («G‘azna hujjati kiritish» orqali kiriting)
                            </span>
                          ) : (
                            <div className={`flex flex-wrap gap-x-3 gap-y-1 font-mono text-[11px] ${isEntered ? 'line-through opacity-70' : ''}`}>
                              {doc.lines.map((line) => (
                                <span key={line.sheet} className="whitespace-nowrap">
                                  <span className="font-semibold text-slate-900">{line.sheet}</span>
                                  {' ('}
                                  {Object.entries(line.monthlyDeltas)
                                    .sort((a, b) => Number(a[0]) - Number(b[0]))
                                    .map(
                                      ([m, v]) =>
                                        `${SHORT_MONTHS[Number(m) - 1]}: ${v > 0 ? '+' : ''}${formatMoney(v)}`
                                    )
                                    .join(', ')}
                                  {')'}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                          {doc.docSum > 0 ? `+${formatMoney(doc.docSum)}` : formatMoney(doc.docSum)}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            aria-label={`${doc.treasBudgetId || doc.docNumber} hujjatini o‘chirish`}
                            onClick={() => onDeleteDoc(doc.id)}
                            className="p-1 text-slate-400 hover:text-red-600 rounded transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {moddaList.length === 0 ? (
            <section className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-900">
                Barcha yuklangan G‘azna-klient hujjatlari «Terilgan» deb belgilangan
              </p>
              <p className="text-xs text-slate-500">
                Qayta taqsimot tavsiyalarini ko‘rish uchun yuqoridagi ro‘yxatda kerakli hujjatni «Kutilmoqda» holatiga qaytaring yoki yangi hujjat yuklang.
              </p>
            </section>
          ) : (
            activePlan && (
              /* Interactive Advisory-Only 32-MTT Redistribution Workspace */
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                {/* Top Selector: Modda + Eligible Months ("shu va undan keyingi oylar") */}
                <div className="p-5 border-b border-slate-200 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <label htmlFor="dist-modda-select" className="text-xs font-medium text-slate-600 whitespace-nowrap">
                        Xarajat moddasi:
                      </label>
                      <select
                        id="dist-modda-select"
                        value={selectedSheet}
                        onChange={(e) => setSelectedSheet(e.target.value)}
                        className="px-3 py-2 text-xs font-mono font-semibold bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-600"
                      >
                        {moddaList.map((m) => (
                          <option key={m.sheet} value={m.sheet}>
                            {m.sheet} {m.title ? `— ${m.title}` : ''} ({MONTHS_UZ[m.minMonth - 1]} dan)
                          </option>
                        ))}
                      </select>
                      {!activeLayout && (
                        <span className="text-xs text-amber-700">
                          Smeta faylida «{selectedSheet}» varag‘i hali yo‘q
                        </span>
                      )}
                    </div>

                    {/* Explicit Economist Confirmation Button (strictly disabled unless Farq === 0) */}
                    <button
                      type="button"
                      disabled={!activePlan.applied && !balance.isBalanced}
                      onClick={handleToggleApply}
                      className={`inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                        activePlan.applied
                          ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                          : 'bg-teal-700 hover:bg-teal-800 text-white'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      {activePlan.applied
                        ? 'Tasdiqlangan (Bekor qilish)'
                        : 'Tasdiqlash va Smetaga qo‘llash'}
                    </button>
                  </div>

                  {/* Single-row 12-month bar: earlier months locked, eligible months ("shu va undan keyingi oylar") active */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>Oyni tanlang (faqat kutilayotgan G‘azna o‘zgarishi boshlangan oy va undan keyingi oylar ochiq):</span>
                      <span className="font-mono">
                        Ochiq oylar: {eligibleMonths.map((m) => SHORT_MONTHS[m - 1]).join(', ')}
                      </span>
                    </div>
                    <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5" role="group" aria-label="Qayta taqsimot oylari">
                      {SHORT_MONTHS.map((label, idx) => {
                        const m = idx + 1;
                        const isEligible = eligibleMonths.includes(m);
                        const isSelected = selectedMonth === m;
                        const monthKey = `${selectedSheet}|${m}`;
                        const hasOfficial = targetByKey.has(monthKey);
                        const isApplied = Boolean(plans[monthKey]?.applied);
                        return (
                          <button
                            key={label}
                            type="button"
                            disabled={!isEligible}
                            onClick={() => setSelectedMonth(m)}
                            className={`relative px-2 py-2 text-xs font-medium rounded-lg border transition-colors text-center ${
                              !isEligible
                                ? 'bg-slate-50 border-slate-100 text-slate-300 cursor-not-allowed'
                                : isSelected
                                  ? 'bg-slate-900 border-slate-900 text-white cursor-pointer'
                                  : isApplied
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100 cursor-pointer'
                                    : hasOfficial
                                      ? 'bg-teal-50/70 border-teal-200 text-teal-900 hover:bg-teal-100/70 cursor-pointer'
                                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer'
                            }`}
                          >
                            <div className="flex items-center justify-center gap-1">
                              {!isEligible && <Lock className="w-2.5 h-2.5 shrink-0" />}
                              <span>{label}</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* 3-Column Accounting Invariant KPI Strip */}
                <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/50">
                  <div className="p-4">
                    <p className="text-[11px] font-medium text-slate-500">
                      Rasmiy G‘azna-klient o‘zgarishi ({MONTHS_UZ[selectedMonth - 1]})
                    </p>
                    <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                      {activeOfficialDelta > 0
                        ? `+${formatMoney(activeOfficialDelta)}`
                        : formatMoney(activeOfficialDelta)}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {activeOfficialTarget
                        ? `Hujjat: ${activeOfficialTarget.docRefs.join(', ')}`
                        : 'Ichki qayta taqsimot (jami 0 bo‘lishi shart)'}
                    </p>
                  </div>

                  <div className="p-4">
                    <p className="text-[11px] font-medium text-slate-500">Siz kiritgan 32 MTT taqsimoti</p>
                    <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                      {balance.allocatedSum > 0
                        ? `+${formatMoney(balance.allocatedSum)}`
                        : formatMoney(balance.allocatedSum)}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {balance.nonZeroCount === 0
                        ? 'Hali hech qaysi MTT ga summa kiritilmagan'
                        : `${balance.nonZeroCount} ta bog‘chaga qoralama kiritilgan`}
                    </p>
                  </div>

                  <div className="p-4">
                    <p className="text-[11px] font-medium text-slate-500">Farq (Rasmiy − Taqsimot)</p>
                    <p
                      className={`text-xl font-semibold font-mono tabular-nums mt-1 ${
                        balance.isBalanced ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {balance.diff > 0 ? `+${formatMoney(balance.diff)}` : formatMoney(balance.diff)}
                    </p>
                    <p
                      className={`text-[11px] mt-0.5 font-medium ${
                        balance.isBalanced ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {balance.isBalanced
                        ? '100% mos — Tasdiqlash mumkin'
                        : 'Farq 0 bo‘lmaguncha tasdiqlab bo‘lmaydi'}
                    </p>
                  </div>
                </div>

                {/* Smeta Workbook Comparison Strip (Terilgan / Qisman / Terilmagan) */}
                {smetaComparison && (
                  <div className="px-5 py-2.5 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600">
                      <span>
                        Yuklangan Smetada allaqachon mavjud ({SHORT_MONTHS[selectedMonth - 1]}):{' '}
                        <span className="font-mono font-semibold text-slate-900">
                          {smetaComparison.smetaExistingDelta > 0
                            ? `+${formatMoney(smetaComparison.smetaExistingDelta)}`
                            : formatMoney(smetaComparison.smetaExistingDelta)}
                        </span>
                      </span>
                      <span className="text-slate-300">|</span>
                      <span>
                        Hali terilmagan qoldiq:{' '}
                        <span className="font-mono font-semibold text-slate-900">
                          {smetaComparison.unenteredDelta > 0
                            ? `+${formatMoney(smetaComparison.unenteredDelta)}`
                            : formatMoney(smetaComparison.unenteredDelta)}
                        </span>
                      </span>
                    </div>
                    <span
                      className={`font-medium ${
                        smetaComparison.status === 'entered'
                          ? 'text-emerald-700'
                          : smetaComparison.status === 'partial'
                            ? 'text-amber-700'
                            : 'text-slate-600'
                      }`}
                    >
                      {smetaComparison.status === 'entered'
                        ? 'Smetada to‘liq terilgan ko‘rinadi — yuqorida «Terilgan» deb belgilashingiz mumkin'
                        : smetaComparison.status === 'partial'
                          ? `Smetada qisman terilgan (${smetaComparison.nonZeroMttCount} ta MTT)`
                          : 'Smetada hali terilmagan'}
                    </span>
                  </div>
                )}

                {/* Advisory Draft Action Bar (NEVER auto-applies!) */}
                <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/40">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-slate-600 inline-flex items-center gap-1.5 mr-1">
                      <Lightbulb className="w-3.5 h-3.5 text-teal-700" />
                      Tavsiya (faqat qoralama):
                    </span>
                    <button
                      type="button"
                      disabled={suggestionCount === 0}
                      onClick={handleCopyAllSuggestionsToDraft}
                      className="px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 disabled:opacity-40 border border-teal-200 rounded-md whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                    >
                      Taklifni jadvalga tushirish ({suggestionCount} MTT)
                    </button>
                    <button
                      type="button"
                      disabled={Math.abs(activeOfficialDelta) < 0.01}
                      onClick={() => handleDraftProportionally('smeta')}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 disabled:opacity-40 border border-slate-200 rounded-md whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                    >
                      Smeta nisbatida
                    </button>
                    <button
                      type="button"
                      disabled={Math.abs(activeOfficialDelta) < 0.01}
                      onClick={() => handleDraftProportionally('equal')}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 disabled:opacity-40 border border-slate-200 rounded-md whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                    >
                      32 MTT ga teng
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleClearAllocations}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md whitespace-nowrap cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Nolga tushirish
                  </button>
                </div>

                {/* 32-Kindergarten Redistribution Table with Advisory-Only Taklif Column */}
                <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
                      <tr className="text-[11px] font-medium text-slate-500">
                        <th className="py-2.5 px-4">Bog‘cha</th>
                        <th className="py-2.5 px-4 text-right">Smeta ({SHORT_MONTHS[selectedMonth - 1]})</th>
                        <th className="py-2.5 px-4 text-right">Joriy Qoldiq</th>
                        <th className="py-2.5 px-4">Taklif (Tavsiya)</th>
                        <th className="py-2.5 px-4 text-right w-48">Sizning qaroringiz (+ / −)</th>
                        <th className="py-2.5 px-4 text-right">Yangi Qoldiq</th>
                        <th className="py-2.5 px-4 text-right">Amal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {bogchalar.map((b) => {
                        const curSmeta = activeLayout?.existingValues[`Smeta:${b.num}:${selectedMonth}`] ?? 0;
                        const curQoldiq = activeLayout?.existingValues[`Qoldiq:${b.num}:${selectedMonth}`] ?? 0;
                        const alloc = activePlan.allocations[b.num] ?? 0;
                        const newQoldiq = Math.round((curQoldiq + alloc) * 100) / 100;
                        const sugg = suggestions[b.num];
                        return (
                          <tr
                            key={b.num}
                            className={
                              Math.abs(alloc) >= 0.01
                                ? 'bg-teal-50/30 hover:bg-teal-50/50'
                                : 'hover:bg-slate-50/70'
                            }
                          >
                            <td className="py-2 px-4 font-medium text-slate-900 whitespace-nowrap">
                              {b.num}-MTT
                            </td>
                            <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                              {formatMoney(curSmeta)}
                            </td>
                            <td
                              className={`py-2 px-4 text-right font-mono tabular-nums whitespace-nowrap ${
                                curQoldiq < 0 ? 'text-red-600 font-semibold' : 'text-slate-700'
                              }`}
                            >
                              {formatMoney(curQoldiq)}
                            </td>
                            <td className="py-2 px-4 whitespace-nowrap">
                              {sugg ? (
                                <div className="flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <span
                                      className={`font-mono font-semibold tabular-nums ${
                                        sugg.suggestedDelta > 0 ? 'text-emerald-700' : 'text-amber-800'
                                      }`}
                                    >
                                      {sugg.suggestedDelta > 0
                                        ? `+${formatMoney(sugg.suggestedDelta)}`
                                        : formatMoney(sugg.suggestedDelta)}
                                    </span>
                                    <div className="text-[10px] text-slate-500 truncate max-w-[165px]">
                                      {sugg.reason}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    aria-label={`${b.num}-MTT taklifini olish`}
                                    onClick={() => handleAcceptSingleSuggestion(b.num)}
                                    className="px-2 py-1 text-[11px] font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded transition-colors shrink-0 cursor-pointer"
                                  >
                                    Olish
                                  </button>
                                </div>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                            <td className="py-1.5 px-4 text-right">
                              <input
                                type="number"
                                step="any"
                                aria-label={`${b.num}-MTT uchun o‘zgarish summasi`}
                                value={alloc === 0 ? '' : alloc}
                                placeholder="0"
                                onChange={(e) => updateAllocation(b.num, e.target.value)}
                                className={`w-40 px-2.5 py-1.5 text-right text-xs font-mono tabular-nums border rounded-md focus:outline-none focus:border-teal-600 ${
                                  alloc > 0
                                    ? 'bg-emerald-50/60 border-emerald-300 text-emerald-900 font-semibold'
                                    : alloc < 0
                                      ? 'bg-amber-50/60 border-amber-300 text-amber-900 font-semibold'
                                      : 'bg-white border-slate-200 text-slate-800'
                                }`}
                              />
                            </td>
                            <td
                              className={`py-2 px-4 text-right font-mono tabular-nums whitespace-nowrap ${
                                newQoldiq < 0 ? 'text-red-600 font-semibold' : 'text-slate-900 font-medium'
                              }`}
                            >
                              {formatMoney(newQoldiq)}
                            </td>
                            <td className="py-2 px-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                disabled={balance.isBalanced}
                                onClick={() => handleCloseRemainderOnMtt(b.num)}
                                className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-white hover:bg-slate-100 disabled:opacity-30 border border-slate-200 rounded transition-colors cursor-pointer disabled:cursor-not-allowed"
                              >
                                Farqni yopish
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="sticky bottom-0 bg-slate-100 border-t border-slate-200 text-xs font-semibold">
                      <tr>
                        <td className="py-2.5 px-4 text-slate-900">JAMI ({bogchalar.length} ta MTT)</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {formatMoney(
                            bogchalar.reduce(
                              (acc, b) => acc + (activeLayout?.existingValues[`Smeta:${b.num}:${selectedMonth}`] ?? 0),
                              0
                            )
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {formatMoney(
                            bogchalar.reduce(
                              (acc, b) => acc + (activeLayout?.existingValues[`Qoldiq:${b.num}:${selectedMonth}`] ?? 0),
                              0
                            )
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500">
                          {suggestionCount} ta MTT tavsiya
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono tabular-nums ${
                            balance.isBalanced ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {balance.allocatedSum > 0
                            ? `+${formatMoney(balance.allocatedSum)}`
                            : formatMoney(balance.allocatedSum)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                          {formatMoney(
                            bogchalar.reduce(
                              (acc, b) =>
                                acc +
                                (activeLayout?.existingValues[`Qoldiq:${b.num}:${selectedMonth}`] ?? 0) +
                                (activePlan.allocations[b.num] ?? 0),
                              0
                            )
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-[11px] text-slate-600">
                          {balance.isBalanced ? 'Mos (0)' : `Farq: ${formatMoney(balance.diff)}`}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </section>
            )
          )}
        </>
      )}
    </div>
  );
};

