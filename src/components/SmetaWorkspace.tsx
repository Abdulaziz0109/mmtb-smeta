import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Database,
  FileSpreadsheet,
  FileText,
  FolderSync,
  FolderUp,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
} from 'lucide-react';
import {
  ClassificationRule,
  EXPENSE_CODES,
  MONTHS_UZ,
} from '../lib/bogchalar';
import {
  formatMoney,
  PastMonthDiff,
  PaymentOrderRow,
  SmetaChangeEntry,
  SmetaWorkbookInfo,
  SorovnomaParsed,
} from '../lib/smetaEngine';

interface SmetaWorkspaceProps {
  activeYear?: number;
  smetaInfo: SmetaWorkbookInfo | null;
  paymentRecords: PaymentOrderRow[];
  paymentWarnings: string[];
  sorovnomalar: SorovnomaParsed[];
  targetMonths: number[];
  decPolicy: 'Dekabr' | 'Skip';
  createMissingSheets: boolean;
  autoSkritPastMonths: boolean;
  skritSummary: { collapsedCount: number; yellowErrorCount: number };
  manualAssignments: Record<string, string>;
  changes: SmetaChangeEntry[];
  pastDiffs: PastMonthDiff[];
  sheetsToCreate: string[];
  totalNewCash: number;
  unrecognizedPayments: PaymentOrderRow[];
  syncConnected?: boolean;
  syncWatching?: boolean;
  syncFolderLabel?: string | null;
  isSyncScanning?: boolean;
  lastSyncCheckAt?: string | null;
  onSyncNow?: () => void;
  onOpenExtension?: () => void;
  onUploadSmeta: (file: File) => void;
  onUploadPayments: (files: FileList) => void;
  onUploadSorovnomalar: (files: FileList) => void;
  onToggleMonth: (m: number) => void;
  onChangeDecPolicy: (p: 'Dekabr' | 'Skip') => void;
  onToggleCreateMissing: (val: boolean) => void;
  onToggleAutoSkrit: (val: boolean) => void;
  onAssignPayment: (paymentId: string, expenseCode: string, saveRule?: Omit<ClassificationRule, 'id'>) => void;
  onLoadDemo: () => void;
  onClearWorkspace: () => void;
}

export const SmetaWorkspace: React.FC<SmetaWorkspaceProps> = ({
  activeYear = 2026,
  smetaInfo,
  paymentRecords,
  paymentWarnings,
  sorovnomalar,
  targetMonths,
  decPolicy,
  createMissingSheets,
  autoSkritPastMonths,
  skritSummary,
  changes,
  pastDiffs,
  sheetsToCreate,
  totalNewCash,
  unrecognizedPayments,
  syncConnected = false,
  syncWatching = false,
  syncFolderLabel = null,
  isSyncScanning = false,
  lastSyncCheckAt = null,
  onSyncNow,
  onOpenExtension,
  onUploadSmeta,
  onUploadPayments,
  onUploadSorovnomalar,
  onToggleMonth,
  onChangeDecPolicy,
  onToggleCreateMissing,
  onToggleAutoSkrit,
  onAssignPayment,
  onLoadDemo,
  onClearWorkspace,
}) => {
  const smetaInputRef = useRef<HTMLInputElement>(null);
  const payInputRef = useRef<HTMLInputElement>(null);
  const reqInputRef = useRef<HTMLInputElement>(null);

  const [resultTab, setResultTab] = useState<'changes' | 'audit' | 'sorovnoma'>('changes');
  const [searchQuery, setSearchQuery] = useState('');
  const [sheetFilter, setSheetFilter] = useState('ALL');
  const [draftCodes, setDraftCodes] = useState<Record<string, string>>({});
  const [saveToDict, setSaveToDict] = useState<Record<string, boolean>>({});
  const [showManualFallback, setShowManualFallback] = useState(false);

  const availableChangeSheets = useMemo(() => {
    return Array.from(new Set(changes.map((c) => c.sheet))).sort();
  }, [changes]);

  const filteredChanges = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return changes.filter((c) => {
      if (sheetFilter !== 'ALL' && c.sheet !== sheetFilter) return false;
      if (!q) return true;
      return (
        c.sheet.toLowerCase().includes(q) ||
        `${c.bogchaNum}-mtt`.includes(q) ||
        String(c.bogchaNum) === q ||
        c.colKey.toLowerCase().includes(q) ||
        c.monthName.toLowerCase().includes(q)
      );
    });
  }, [changes, searchQuery, sheetFilter]);

  const uniqueBogchalarCount = useMemo(() => {
    const set = new Set<number>();
    paymentRecords.forEach((r) => set.add(r.bogchaNum));
    sorovnomalar.forEach((s) => set.add(s.bogchaNum));
    return set.size;
  }, [paymentRecords, sorovnomalar]);

  const isEmpty = !smetaInfo && paymentRecords.length === 0 && sorovnomalar.length === 0;

  return (
    <div className="space-y-4">
      {/* Hidden native file inputs */}
      <input
        ref={smetaInputRef}
        type="file"
        accept=".xlsm,.xlsx"
        aria-label="Asosiy smeta faylini yuklash"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUploadSmeta(f);
          e.target.value = '';
        }}
      />
      <input
        ref={payInputRef}
        type="file"
        accept=".json,.xlsx,.xls"
        multiple
        aria-label="To‘lov hujjatlarini yuklash"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) onUploadPayments(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={reqInputRef}
        type="file"
        accept=".xlsx,.xlsm"
        multiple
        aria-label="Ish haqi so‘rovnomalarini yuklash"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) onUploadSorovnomalar(e.target.files);
          e.target.value = '';
        }}
      />

      {/* 1. Annual Master Smeta Panel — The ONLY file uploaded from laptop (once per fiscal year) */}
      {!smetaInfo ? (
        <section
          aria-label="Yillik asosiy Smeta faylini yuklash"
          className="bg-white border border-[#DCE3EE] rounded-lg p-5 lg:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5"
        >
          <div className="max-w-2xl space-y-1.5">
            <h1 className="text-lg font-bold tracking-tight text-[#0B1B34]">
              {activeYear}-yil uchun asosiy Smeta faylini bir marta yuklang
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              Noutbukdan faqat <span className="font-mono font-medium text-slate-800">{activeYear}-yil .xlsm / .xlsx</span> Smeta faylingizni bir marta yuklaysiz — barcha makroslar va formulalar saqlanadi. UzASBO to‘lovlari, ish haqi so‘rovnomalari, Forma №2 va G‘azna smetalari Chrome Extension orqali avtomatik keladi; yangi yil boshida esa yangi yil Smetasini yuklab davom etasiz.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => smetaInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0F294A] hover:bg-[#163A66] rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Smeta faylini yuklash (.xlsm / .xlsx)
            </button>
            <button
              type="button"
              onClick={onLoadDemo}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#0B1B34] bg-[#F4F6FA] hover:bg-[#E7EDF6] border border-[#DCE3EE] rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <Database className="w-3.5 h-3.5 text-[#0F294A]" />
              Namuna yuklash
            </button>
          </div>
        </section>
      ) : (
        <section
          aria-label="Yuklangan yillik Smeta holati"
          className="bg-white border border-[#DCE3EE] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-md bg-[#EEF4FF] border border-[#DCE3EE] flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4 text-[#0F294A]" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                <span className="font-bold text-[#0B1B34]">{activeYear}-yil Smetasi</span>
                <span className="text-slate-300">·</span>
                <span className="font-mono font-medium text-slate-800 truncate max-w-[320px]" title={smetaInfo.fileName}>
                  {smetaInfo.fileName}
                </span>
                <span className="text-slate-300">·</span>
                <span className="font-mono text-slate-600 tabular-nums">
                  {smetaInfo.sheetNames.length} ta varaq
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Yillik asosiy fayl saqlangan · VBA makroslari va barcha formulalar himoyalangan
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => smetaInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-medium text-[#0B1B34] bg-[#F4F6FA] hover:bg-[#E7EDF6] border border-[#DCE3EE] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#0F294A]" />
            Yangi Smeta yuklash
          </button>
        </section>
      )}

      {/* 2. UzASBO Extension Auto-Sync Status Strip (replaces manual 2-step & 3-step upload prompts) */}
      <section
        aria-label="UzASBO Extension avto-sinxron holati"
        className="bg-white border border-[#DCE3EE] rounded-lg px-4 py-3 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-md bg-[#F4F6FA] border border-[#DCE3EE] flex items-center justify-center shrink-0">
              <FolderSync className="w-4 h-4 text-[#0F294A]" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs">
                <span className="font-semibold text-[#0B1B34]">UzASBO Extension sinxron</span>
                <span className="text-slate-300">|</span>
                <span className="text-slate-600">
                  To‘lovlar:{' '}
                  <strong className={`font-mono tabular-nums ${paymentRecords.length > 0 ? 'text-emerald-700' : 'text-slate-700'}`}>
                    {paymentRecords.length} ta
                  </strong>
                </span>
                <span className="text-slate-300">·</span>
                <span className="text-slate-600">
                  So‘rovnomalar:{' '}
                  <strong className={`font-mono tabular-nums ${sorovnomalar.length > 0 ? 'text-emerald-700' : 'text-slate-700'}`}>
                    {sorovnomalar.length} ta
                  </strong>
                </span>
                <span className="text-slate-300">·</span>
                <span className={`text-[11.5px] font-medium ${syncWatching ? 'text-emerald-700' : 'text-slate-500'}`}>
                  {syncWatching
                    ? 'Avto-kuzatish yoqilgan'
                    : syncFolderLabel
                      ? `Papka ulangan (${syncFolderLabel})`
                      : 'Extension orqali avtomatik keladi'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                32 ta MTT to‘lov hujjatlari (IV guruh) va ish haqi so‘rovnomalari (I–II guruh) Chrome kengaytmasi orqali avtomat tushadi{lastSyncCheckAt ? ` · Oxirgi tekshiruv: ${lastSyncCheckAt}` : ''}.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onSyncNow && (
              <button
                type="button"
                onClick={onSyncNow}
                disabled={isSyncScanning}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11.5px] font-medium text-[#0B1B34] bg-[#F4F6FA] hover:bg-[#E7EDF6] border border-[#DCE3EE] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#0F294A] ${isSyncScanning ? 'animate-spin' : ''}`} />
                {syncConnected ? 'Sinxron tekshirish' : 'Extension sozlash'}
              </button>
            )}

            {onOpenExtension && syncConnected && (
              <button
                type="button"
                onClick={onOpenExtension}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] font-medium text-slate-600 hover:text-[#0B1B34] hover:bg-[#F4F6FA] rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5" />
                Sozlama
              </button>
            )}

            <button
              type="button"
              aria-expanded={showManualFallback}
              onClick={() => setShowManualFallback((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] font-medium text-slate-500 hover:text-[#0B1B34] hover:bg-[#F4F6FA] rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>Qo‘lda (zaxira)</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showManualFallback ? 'rotate-180' : ''}`} />
            </button>
          </div>
        </div>

        {/* Quiet Collapsible Fallback Drawer — only opened when user explicitly wants manual file selection */}
        {showManualFallback && (
          <div className="pt-2.5 border-t border-[#E6ECF4] flex flex-wrap items-center justify-between gap-2.5">
            <p className="text-[11px] text-slate-500">
              Faqat kengaytma ishlamagan zaxira holatda fayllarni qo‘lda tanlash:
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => payInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11.5px] font-medium text-slate-700 bg-[#F8FAFC] hover:bg-[#EEF4FF] border border-[#DCE3EE] rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                <FolderUp className="w-3.5 h-3.5 text-[#0F294A]" />
                To‘lov fayli (.json / .xlsx)
              </button>
              <button
                type="button"
                onClick={() => reqInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11.5px] font-medium text-slate-700 bg-[#F8FAFC] hover:bg-[#EEF4FF] border border-[#DCE3EE] rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-[#0F294A]" />
                So‘rovnoma (.xlsx)
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Month & Rule Controls Strip */}
      <section className="bg-white border border-[#DCE3EE] rounded-lg p-4 lg:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#0B1B34]">Qaysi oy(lar) kassasi yangilansin?</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Faqat belgilangan oylardagi Kassa, Avans va Oylik kataklari yangilanadi; oldingi oylar va +/- ustunlarga tegilmaydi.
            </p>
          </div>
          {!isEmpty && (
            <button
              type="button"
              onClick={onClearWorkspace}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-[#F4F6FA] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Tozalash
            </button>
          )}
        </div>

        {/* Interactive Month Toggle Buttons */}
        <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-12 gap-1.5" role="group" aria-label="Oylarni tanlash">
          {MONTHS_UZ.map((mName, idx) => {
            const mNum = idx + 1;
            const active = targetMonths.includes(mNum);
            return (
              <button
                key={mName}
                type="button"
                aria-pressed={active}
                onClick={() => onToggleMonth(mNum)}
                className={`px-2 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#0F294A] text-white border-[#0F294A]'
                    : 'bg-white text-slate-700 border-[#DCE3EE] hover:bg-[#F4F6FA]'
                }`}
              >
                {mName}
              </button>
            );
          })}
        </div>

        <div className="pt-4 border-t border-slate-100 flex flex-col gap-3 text-sm">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={createMissingSheets}
                onChange={(e) => onToggleCreateMissing(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>Yangi modda chiqsa, «1» andoza varag‘idan avtomatik nusxa ochish</span>
            </label>

            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={autoSkritPastMonths}
                onChange={(e) => onToggleAutoSkrit(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>2-shaklga mos oldingi oylarni skrit qilish (xato varaqlar sariq rangda)</span>
            </label>

            <div className="flex items-center gap-2 text-xs text-slate-700">
              <label htmlFor="dec-policy-select" className="text-slate-500">
                Dekabr oyligi qoidasi:
              </label>
              <select
                id="dec-policy-select"
                value={decPolicy}
                onChange={(e) => onChangeDecPolicy(e.target.value as 'Dekabr' | 'Skip')}
                className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-teal-600"
              >
                <option value="Dekabr">Dekabr oyiga yozish</option>
                <option value="Skip">O‘tkazib yuborish (qo‘lda kiritaman)</option>
              </select>
            </div>
          </div>

          {smetaInfo && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                {changes.length > 0 ? (
                  <span className="text-emerald-700 font-medium">
                    {changes.length} ta katak yozishga tayyor · Dizayn, formulalar va makroslar 100% saqlanadi
                  </span>
                ) : (
                  <span>Tanlangan oy uchun yangilanadigan katak yo‘q (skrit va ranglar qo‘llanilishi mumkin)</span>
                )}
              </span>
              {autoSkritPastMonths && (
                <span className="text-slate-600">
                  {skritSummary.collapsedCount} ta varaqda oldingi oylar skrit qilinadi
                  {skritSummary.yellowErrorCount > 0 && (
                    <span className="text-amber-700 font-medium">
                      {' '}· {skritSummary.yellowErrorCount} ta xatoli varaq sariq rangga bo‘yaladi
                    </span>
                  )}
                </span>
              )}
            </div>
          )}
        </div>
      </section>

      {/* KPI Metrics Strip (Flat grid with hairline dividers) */}
      {!isEmpty && (
        <section
          aria-label="Hisob-kitob ko‘rsatkichlari"
          className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200"
        >
          <div className="p-5">
            <p className="text-xs text-slate-500">Yangilanadigan kataklar</p>
            <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
              {changes.length}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {uniqueBogchalarCount} ta MTT · {availableChangeSheets.length} ta modda
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs text-slate-500">Tanlangan oy jami kassasi</p>
            <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
              {formatMoney(totalNewCash)}
            </p>
            <p className="text-xs text-slate-500 mt-1">so‘m (to‘langan + o‘tkazilgan)</p>
          </div>
          <div className="p-5">
            <p className="text-xs text-slate-500">Aniqlanmagan to‘lovlar</p>
            <p
              className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${
                unrecognizedPayments.length > 0 ? 'text-amber-600' : 'text-emerald-700'
              }`}
            >
              {unrecognizedPayments.length}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {unrecognizedPayments.length > 0 ? 'Moddasini tanlash kerak' : 'Barcha to‘lovlar tasniflangan'}
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs text-slate-500">O‘tgan oylar auditi</p>
            <p
              className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${
                pastDiffs.length > 0 ? 'text-red-600' : 'text-emerald-700'
              }`}
            >
              {pastDiffs.length}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {pastDiffs.length > 0 ? 'O‘zgargan/bekor hujjat bor' : 'Oldingi oylar 100% mos'}
            </p>
          </div>
        </section>
      )}

      {/* Alerts: New sheets to create & Multi-code warnings */}
      {(sheetsToCreate.length > 0 || paymentWarnings.length > 0) && (
        <section className="space-y-3">
          {sheetsToCreate.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-900 leading-relaxed">
                <span className="font-semibold">Yangi modda varag‘i ochiladi:</span>{' '}
                <span className="font-mono">{sheetsToCreate.join(', ')}</span> — Smetada mavjud emasligi sababli «1» andoza varag‘idan nusxa olinib avtomatik qo‘shiladi.
              </div>
            </div>
          )}
          {paymentWarnings.map((w, i) => (
            <div key={i} className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <p className="text-xs text-amber-900">{w}</p>
            </div>
          ))}
        </section>
      )}

      {/* Unrecognized Payments Inline Resolver */}
      {unrecognizedPayments.length > 0 && (
        <section
          aria-label="Aniqlanmagan to‘lovlarni tasniflash"
          className="bg-white border border-amber-300 rounded-xl overflow-hidden"
        >
          <div className="px-5 py-4 bg-amber-50/70 border-b border-amber-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Aniqlanmagan to‘lovlar ({unrecognizedPayments.length} ta) — moddasini tanlang
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Quyidagi to‘lov hujjatlarida modda kodi ko‘rsatilmagan. Moddasini tanlab tasdiqlang — lug‘atga saqlasangiz keyingi oylarda avtomatik taniladi.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50">
                  <th className="py-2.5 px-4">MTT · Sana</th>
                  <th className="py-2.5 px-4">Kontragent va Izoh</th>
                  <th className="py-2.5 px-4 text-right">Summa (so‘m)</th>
                  <th className="py-2.5 px-4">Xarajat moddasi</th>
                  <th className="py-2.5 px-4 text-right">Amal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {unrecognizedPayments.map((p) => {
                  const chosen = draftCodes[p.id] || '42 52 110';
                  const remember = saveToDict[p.id] ?? true;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/60">
                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <div className="font-medium text-slate-900">{p.bogchaNum}-MTT</div>
                        <div className="text-xs text-slate-500 font-mono">{p.acceptionOn}</div>
                      </td>
                      <td className="py-3 px-4 align-top max-w-md">
                        <div className="font-medium text-slate-900 text-xs">{p.payee || 'Kontragent ko‘rsatilmagan'}</div>
                        <div className="text-xs text-slate-500 mt-0.5">{p.details}</div>
                        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 mt-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={remember}
                            onChange={(e) => setSaveToDict((prev) => ({ ...prev, [p.id]: e.target.checked }))}
                            className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700"
                          />
                          <span>Kontragentni lug‘atga saqlash</span>
                        </label>
                      </td>
                      <td className="py-3 px-4 align-top text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {formatMoney(p.docSum)}
                      </td>
                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <select
                          aria-label={`${p.payee} uchun xarajat moddasi`}
                          value={chosen}
                          onChange={(e) => setDraftCodes((prev) => ({ ...prev, [p.id]: e.target.value }))}
                          className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-teal-600"
                        >
                          {EXPENSE_CODES.filter((ec) => ec.group === 'IV').map((ec) => (
                            <option key={ec.code} value={ec.code}>
                              {ec.code} — {ec.title}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            const rule =
                              remember && p.payee
                                ? {
                                    keyword: p.payee.trim(),
                                    field: 'payee' as const,
                                    expenseCode: chosen,
                                    note: 'Foydalanuvchi tomonidan tasdiqlangan',
                                  }
                                : undefined;
                            onAssignPayment(p.id, chosen, rule);
                          }}
                          className="px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
                        >
                          Tasdiqlash
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Results Area: Tabbed Diff Table, Past-Month Audit, and Sorovnoma Breakdown */}
      {!isEmpty && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            {/* Segmented Tab Control */}
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={resultTab === 'changes'}
                onClick={() => setResultTab('changes')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  resultTab === 'changes'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Kiritiladigan o‘zgarishlar ({changes.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={resultTab === 'audit'}
                onClick={() => setResultTab('audit')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  resultTab === 'audit'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                O‘tgan oylar auditi ({pastDiffs.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={resultTab === 'sorovnoma'}
                onClick={() => setResultTab('sorovnoma')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  resultTab === 'sorovnoma'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                So‘rovnomalar tafsiloti ({sorovnomalar.length})
              </button>
            </div>

            {resultTab === 'changes' && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="MTT yoki modda qidirish..."
                    aria-label="O‘zgarishlardan qidirish"
                    className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-teal-600 w-52"
                  />
                </div>
                <select
                  aria-label="Modda bo‘yicha filtr"
                  value={sheetFilter}
                  onChange={(e) => setSheetFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-teal-600"
                >
                  <option value="ALL">Barcha moddalar</option>
                  {availableChangeSheets.map((sh) => (
                    <option key={sh} value={sh}>
                      {sh}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Tab 1: Changes Diff Table */}
          {resultTab === 'changes' && (
            <div className="overflow-x-auto">
              {filteredChanges.length === 0 ? (
                <div className="py-12 px-6 text-center text-sm text-slate-500">
                  {smetaInfo
                    ? 'Tanlangan oy(lar) uchun yangilanadigan kassa qiymatlari topilmadi.'
                    : 'O‘zgarishlarni ko‘rish uchun 1-qadamda Amaldagi Smeta faylini yuklang.'}
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50">
                      <th className="py-2.5 px-4">Modda</th>
                      <th className="py-2.5 px-4">Oy</th>
                      <th className="py-2.5 px-4">Bog‘cha</th>
                      <th className="py-2.5 px-4">Ustun</th>
                      <th className="py-2.5 px-4 text-right">Eski qiymat</th>
                      <th className="py-2.5 px-4 text-right">Yangi qiymat</th>
                      <th className="py-2.5 px-4 text-right">Farq</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredChanges.map((ch, idx) => (
                      <tr key={`${ch.sheet}-${ch.bogchaNum}-${ch.colKey}-${ch.monthIdx}-${idx}`} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                          {ch.sheet}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">{ch.monthName}</td>
                        <td className="py-2.5 px-4 text-slate-900 font-medium whitespace-nowrap">
                          {ch.bogchaNum}-MTT
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">{ch.colKey}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {formatMoney(ch.oldVal)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                          {formatMoney(ch.newVal)}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap ${
                            ch.delta > 0
                              ? 'text-teal-700'
                              : ch.delta < 0
                                ? 'text-red-600'
                                : 'text-slate-400'
                          }`}
                        >
                          {ch.delta > 0 ? `+${formatMoney(ch.delta)}` : formatMoney(ch.delta)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* Tab 2: Past Month Audit */}
          {resultTab === 'audit' && (
            <div className="overflow-x-auto">
              {pastDiffs.length === 0 ? (
                <div className="py-12 px-6 flex flex-col items-center justify-center gap-2 text-center">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                  <p className="text-sm font-medium text-slate-900">
                    Oldingi oylar kassalari UzASBO bilan 100% mos
                  </p>
                  <p className="text-xs text-slate-500">
                    Oldingi oylarda bekor qilingan yoki boshqa oyga surilgan to‘lov hujjatlari aniqlanmadi.
                  </p>
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50">
                      <th className="py-2.5 px-4">Modda</th>
                      <th className="py-2.5 px-4">Oy</th>
                      <th className="py-2.5 px-4">Bog‘cha</th>
                      <th className="py-2.5 px-4 text-right">Smeta Excelda</th>
                      <th className="py-2.5 px-4 text-right">UzASBOda (Yillik)</th>
                      <th className="py-2.5 px-4 text-right">Farq</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {pastDiffs.map((d, idx) => (
                      <tr key={idx} className="hover:bg-red-50/40">
                        <td className="py-2.5 px-4 font-mono font-medium text-slate-900">{d.sheet}</td>
                        <td className="py-2.5 px-4 text-slate-700">{d.monthName}</td>
                        <td className="py-2.5 px-4 font-medium text-slate-900">{d.bogchaNum}-MTT</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {formatMoney(d.excelVal)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                          {formatMoney(d.uzasboVal)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-red-600">
                          {d.diff > 0 ? `+${formatMoney(d.diff)}` : formatMoney(d.diff)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* Tab 3: Sorovnoma Breakdown */}
          {resultTab === 'sorovnoma' && (
            <div className="overflow-x-auto">
              {sorovnomalar.length === 0 ? (
                <div className="py-12 px-6 text-center text-sm text-slate-500">
                  Hali ish haqi so‘rovnomalari yuklanmagan.
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50">
                      <th className="py-2.5 px-4">MTT · Turi</th>
                      <th className="py-2.5 px-4">Sana · Maqsad oy</th>
                      <th className="py-2.5 px-4 text-right">41 11 100 (Jami)</th>
                      <th className="py-2.5 px-4 text-right">Avans ayirmasi</th>
                      <th className="py-2.5 px-4 text-right">47 11 120</th>
                      <th className="py-2.5 px-4 text-right">41 11 230</th>
                      <th className="py-2.5 px-4 text-right">41 21 100 (25%)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {sorovnomalar.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span className="font-medium text-slate-900">{s.bogchaNum}-MTT</span>
                          <span className="text-slate-400 mx-1.5">·</span>
                          <span className={s.isAvans ? 'text-amber-700 font-medium' : 'text-teal-700 font-medium'}>
                            {s.isAvans ? 'Avans' : 'Oylik ish haqi'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap text-slate-600">
                          <span className="font-mono">{s.docDate || '—'}</span>
                          <span className="text-slate-400 mx-1.5">→</span>
                          <span className="font-medium text-slate-900">
                            {s.targetMonth <= 12 ? MONTHS_UZ[s.targetMonth - 1] : 'O‘tkazib yuborildi'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                          {formatMoney(s.breakdown.nach4111100)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                          {s.breakdown.avansDeducted > 0 ? `-${formatMoney(s.breakdown.avansDeducted)}` : '0'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {formatMoney(s.breakdown.code4711120)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {formatMoney(s.breakdown.code4111230)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900 font-medium">
                          {formatMoney(s.breakdown.code4121100)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
