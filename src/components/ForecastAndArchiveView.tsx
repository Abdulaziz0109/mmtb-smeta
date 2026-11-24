import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CalendarPlus,
  Database,
  Download,
  Minus,
  Search,
  Upload,
} from 'lucide-react';
import { EXPENSE_CODE_LABELS, MONTHS_UZ } from '../lib/bogchalar';
import {
  ForecastAction,
  ForecastSettings,
  FullYearForecast,
} from '../lib/forecastEngine';
import { formatMoney } from '../lib/smetaEngine';
import { FiscalYearRecord } from '../lib/yearArchive';

interface Props {
  activeYear: number;
  forecast: FullYearForecast | null;
  settings: ForecastSettings;
  onChangeSettings: (patch: Partial<ForecastSettings>) => void;
  archiveYears: FiscalYearRecord[];
  priorYearAvailable: number | null;
  isExportingForecast: boolean;
  onExportForecastExcel: () => void;
  onTransitionToNextYear: () => void;
  onSelectYear: (year: number) => void;
  onOpenEmptyYear: (year: number) => void;
  onBackupArchiveJson: () => void;
  onRestoreArchiveJson: (file: File) => void;
  onLoadDemo: () => void;
}

type ForecastSubTab = 'codes' | 'mtt' | 'monthly';

function ActionVerdict({ action }: { action: ForecastAction }) {
  if (action === 'increase') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 whitespace-nowrap">
        <ArrowUpRight className="w-3.5 h-3.5 text-amber-600 shrink-0" />
        Ko‘paytirish
      </span>
    );
  }
  if (action === 'decrease') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 whitespace-nowrap">
        <ArrowDownRight className="w-3.5 h-3.5 text-teal-600 shrink-0" />
        Kamaytirish
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 whitespace-nowrap">
      <Minus className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      Me’yorda
    </span>
  );
}

export function ForecastAndArchiveView({
  activeYear,
  forecast,
  settings,
  onChangeSettings,
  archiveYears,
  priorYearAvailable,
  isExportingForecast,
  onExportForecastExcel,
  onTransitionToNextYear,
  onSelectYear,
  onOpenEmptyYear,
  onBackupArchiveJson,
  onRestoreArchiveJson,
  onLoadDemo,
}: Props) {
  const [subTab, setSubTab] = useState<ForecastSubTab>('codes');
  const [selectedCode, setSelectedCode] = useState<string>('');
  const [actionFilter, setActionFilter] = useState<'all' | ForecastAction>('all');
  const [mttQuery, setMttQuery] = useState('');
  const [monthlySheetKey, setMonthlySheetKey] = useState<string>('ALL_CODES');
  const restoreInputRef = useRef<HTMLInputElement>(null);

  const effectiveSelectedCode = useMemo(() => {
    if (!forecast || forecast.byCode.length === 0) return '';
    if (selectedCode && forecast.byCode.some((c) => c.sheetName === selectedCode)) {
      return selectedCode;
    }
    // Prefer a code with mixed recommendations (like 42 21 000 or first sheet)
    const elec = forecast.byCode.find((c) => c.sheetName === '42 21 000');
    return elec ? elec.sheetName : forecast.byCode[0].sheetName;
  }, [forecast, selectedCode]);

  const activeCodeSummary = useMemo(() => {
    if (!forecast) return null;
    return forecast.byCode.find((c) => c.sheetName === effectiveSelectedCode) ?? null;
  }, [forecast, effectiveSelectedCode]);

  const filteredMttRows = useMemo(() => {
    if (!activeCodeSummary) return [];
    const q = mttQuery.trim().toLowerCase();
    return activeCodeSummary.rows.filter((r) => {
      if (actionFilter !== 'all' && r.action !== actionFilter) return false;
      if (q && !`${r.bogchaNum}-mtt`.includes(q) && !String(r.bogchaNum).includes(q)) return false;
      return true;
    });
  }, [activeCodeSummary, actionFilter, mttQuery]);

  const activeMonthlyCode = useMemo(() => {
    if (!forecast || monthlySheetKey === 'ALL_CODES') return null;
    return forecast.byCode.find((c) => c.sheetName === monthlySheetKey) ?? null;
  }, [forecast, monthlySheetKey]);

  const nextYear = activeYear + 1;
  const hasNextYearInArchive = archiveYears.some((y) => y.year === nextYear);

  if (!forecast || forecast.byCode.length === 0) {
    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-2xl mx-auto">
          <h1 className="text-lg font-semibold text-slate-900">
            Kelasi yil ({nextYear}) Smeta prognozi
          </h1>
          <p className="text-sm text-slate-500 mt-2">
            Keyingi yil uchun qaysi modda va bog‘chalarga ko‘proq yoki kamroq smeta rejalashtirishni
            hisoblash uchun avval {activeYear}-yil smeta faylini yuklang (yoki namuna ma’lumotlarni oching).
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onLoadDemo}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Database className="w-4 h-4" />
              Namuna ma’lumotlarni yuklash (2025 + 2026)
            </button>
            <button
              type="button"
              onClick={() => restoreInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              Arxivdan tiklash (.json)
            </button>
            <input
              ref={restoreInputRef}
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onRestoreArchiveJson(f);
                e.target.value = '';
              }}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Primary Actions */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-xs font-medium text-slate-500">
            Byudjet rejalashtirish · {forecast.baseYear}-yil ijrosi asosida → {forecast.targetYear}-yil
            {forecast.priorYearUsed ? ` (${forecast.priorYearUsed}-yil arxivi bilan)` : ''}
          </div>
          <h1 className="text-xl font-bold text-slate-900 mt-0.5 tracking-tight">
            {forecast.targetYear}-yil uchun Smeta prognozi va qayta taqsimlash
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Har bir xarajat moddasi va 32 ta bog‘cha kesimida fakt kassa ijrosini tahlil qilib, qaysi
            yo‘nalishga ko‘proq yoki kamroq smeta ajratishni hisoblaydi. Excel faylda har oy uchun
            faqat 1 ta «Smeta» ustuni bo‘ladi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onTransitionToNextYear}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <CalendarPlus className="w-4 h-4 text-teal-700 shrink-0" />
            {hasNextYearInArchive
              ? `${nextYear}-yil rejasini yangilash`
              : `${nextYear}-yilga o‘tish`}
          </button>
          <button
            type="button"
            disabled={isExportingForecast}
            onClick={onExportForecastExcel}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <Download className="w-4 h-4 shrink-0" />
            {isExportingForecast
              ? 'Tayyorlanmoqda...'
              : `${forecast.targetYear} Prognoz Excel (1 ustun/oy)`}
          </button>
        </div>
      </div>

      {/* 4 Flat Hairline KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">{forecast.baseYear}-yil joriy Smeta</div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatMoney(forecast.totalCurrentSmeta)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Kutilayotgan ijro: <span className="font-mono font-medium text-slate-700">{forecast.overallExecutionPct}%</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">{forecast.targetYear}-yil tavsiya etilgan Smeta</div>
          <div className="text-lg font-bold font-mono tabular-nums text-teal-800 mt-1">
            {formatMoney(forecast.totalRecommendedSmeta)}
          </div>
          <div
            className={`text-xs font-mono mt-1 ${
              forecast.totalChangeAmount >= 0 ? 'text-amber-700' : 'text-teal-700'
            }`}
          >
            {forecast.totalChangeAmount >= 0 ? '+' : ''}
            {formatMoney(forecast.totalChangeAmount)} ({forecast.totalChangePct >= 0 ? '+' : ''}
            {forecast.totalChangePct}%)
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Ko‘paytirish tavsiya etilgan</div>
          <div className="text-lg font-bold font-mono tabular-nums text-amber-800 mt-1">
            {forecast.increaseCodesCount} ta modda
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Jami <span className="font-mono font-medium text-amber-800">{forecast.increaseMttTotal}</span> ta MTT×modda qatori (yuqori ijro)
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Kamaytirish mumkin</div>
          <div className="text-lg font-bold font-mono tabular-nums text-teal-800 mt-1">
            {forecast.decreaseCodesCount} ta modda
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Jami <span className="font-mono font-medium text-teal-800">{forecast.decreaseMttTotal}</span> ta MTT×modda qatori (ortiqcha qoldiq)
          </div>
        </div>
      </div>

      {/* Forecast Parameters Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">
            Prognoz parametrlari (real vaqtda qayta hisoblaydi)
          </h2>
          {priorYearAvailable && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.usePriorYearTrend}
                onChange={(e) => onChangeSettings({ usePriorYearTrend: e.target.checked })}
                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>{priorYearAvailable}-yil arxivi dinamikasi va mavsumiyligini hisobga olish</span>
            </label>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
          <div>
            <label htmlFor="idx-salary" className="block text-[11px] font-medium text-slate-600 mb-1">
              Ish haqi (41) +%
            </label>
            <input
              id="idx-salary"
              type="number"
              min={-20}
              max={60}
              step={1}
              value={settings.salaryIndexPct}
              onChange={(e) => onChangeSettings({ salaryIndexPct: Number(e.target.value) || 0 })}
              className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>

          <div>
            <label htmlFor="idx-util" className="block text-[11px] font-medium text-slate-600 mb-1">
              Kommunal (42 2x) +%
            </label>
            <input
              id="idx-util"
              type="number"
              min={-20}
              max={60}
              step={1}
              value={settings.utilityIndexPct}
              onChange={(e) => onChangeSettings({ utilityIndexPct: Number(e.target.value) || 0 })}
              className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>

          <div>
            <label htmlFor="idx-other" className="block text-[11px] font-medium text-slate-600 mb-1">
              Oziq-ovqat / IV +%
            </label>
            <input
              id="idx-other"
              type="number"
              min={-20}
              max={60}
              step={1}
              value={settings.otherIndexPct}
              onChange={(e) => onChangeSettings({ otherIndexPct: Number(e.target.value) || 0 })}
              className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>

          <div>
            <label htmlFor="idx-reserve" className="block text-[11px] font-medium text-slate-600 mb-1">
              Zaxira (bufer) +%
            </label>
            <input
              id="idx-reserve"
              type="number"
              min={0}
              max={25}
              step={1}
              value={settings.reservePct}
              onChange={(e) => onChangeSettings({ reservePct: Math.max(0, Number(e.target.value) || 0) })}
              className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>

          <div>
            <label htmlFor="completed-months" className="block text-[11px] font-medium text-slate-600 mb-1">
              Fakt oylar
            </label>
            <select
              id="completed-months"
              value={settings.completedMonths}
              onChange={(e) => onChangeSettings({ completedMonths: Number(e.target.value) })}
              className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-600"
            >
              {MONTHS_UZ.map((mName, idx) => (
                <option key={mName} value={idx + 1}>
                  {idx + 1} oy · {mName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="reallocate-mode" className="block text-[11px] font-medium text-slate-600 mb-1">
              Rejim
            </label>
            <select
              id="reallocate-mode"
              value={settings.reallocateMode}
              onChange={(e) =>
                onChangeSettings({ reallocateMode: e.target.value as ForecastSettings['reallocateMode'] })
              }
              className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-600"
            >
              <option value="actual_based">Fakt ijro asosida</option>
              <option value="keep_total">Limit ichida</option>
            </select>
          </div>

          <div>
            <label htmlFor="rounding-unit" className="block text-[11px] font-medium text-slate-600 mb-1">
              Yaxlitlash
            </label>
            <select
              id="rounding-unit"
              value={settings.roundingUnit}
              onChange={(e) =>
                onChangeSettings({ roundingUnit: Number(e.target.value) as ForecastSettings['roundingUnit'] })
              }
              className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-600"
            >
              <option value={100000}>100 ming so‘m</option>
              <option value={1000000}>1 mln so‘m</option>
              <option value={1000}>1 ming so‘m</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main 3-Tab Forecast Workspace */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 pt-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1" role="tablist" aria-label="Prognoz bo‘limlari">
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'codes'}
              onClick={() => setSubTab('codes')}
              className={`px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                subTab === 'codes'
                  ? 'border-teal-700 text-teal-800'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Moddalar bo‘yicha tavsiya ({forecast.byCode.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'mtt'}
              onClick={() => setSubTab('mtt')}
              className={`px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                subTab === 'mtt'
                  ? 'border-teal-700 text-teal-800'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              32 ta bog‘cha kesimida
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'monthly'}
              onClick={() => setSubTab('monthly')}
              className={`px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                subTab === 'monthly'
                  ? 'border-teal-700 text-teal-800'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Oylar kesimida (1 ustun — Smeta)
            </button>
          </div>
        </div>

        {/* TAB 1: Expense Codes Recommendations */}
        {subTab === 'codes' && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="px-3 py-3 font-semibold whitespace-nowrap">Modda</th>
                  <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">{forecast.baseYear} Smeta</th>
                  <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">Fakt prognoz</th>
                  <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">Ijro</th>
                  <th className="px-3 py-3 font-semibold text-right whitespace-nowrap text-teal-800">
                    {forecast.targetYear} Tavsiya
                  </th>
                  <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">Farq (+/-)</th>
                  <th className="px-3 py-3 font-semibold whitespace-nowrap">Tavsiya</th>
                  <th className="px-3 py-3 font-semibold min-w-[200px]">Sabab / Izoh</th>
                  <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">MTT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {forecast.byCode.map((c) => (
                  <tr key={c.sheetName} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="font-mono font-semibold text-slate-900">{c.sheetName}</div>
                      <div className="text-[11px] text-slate-500 max-w-[160px] truncate" title={c.label}>
                        {c.label}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatMoney(c.currentAnnualSmeta)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatMoney(Math.round(c.projectedYearEndKassa))}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      <span
                        className={
                          c.executionPct >= 92
                            ? 'font-semibold text-amber-800'
                            : c.executionPct < 65
                              ? 'text-teal-700'
                              : 'text-slate-700'
                        }
                      >
                        {c.executionPct}%
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap bg-teal-50/30">
                      {formatMoney(c.recommendedAnnualSmeta)}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                        c.changeAmount > 0
                          ? 'text-amber-800'
                          : c.changeAmount < 0
                            ? 'text-teal-800'
                            : 'text-slate-500'
                      }`}
                    >
                      <div>
                        {c.changeAmount > 0 ? '+' : ''}
                        {formatMoney(c.changeAmount)}
                      </div>
                      <div className="text-[10px]">
                        ({c.changePct > 0 ? '+' : ''}
                        {c.changePct}%)
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <ActionVerdict action={c.action} />
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 text-[11px] leading-snug min-w-[200px]">
                      {c.reason}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCode(c.sheetName);
                          setSubTab('mtt');
                        }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
                      >
                        32 MTT
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t-2 border-slate-200 font-semibold text-slate-900">
                  <td className="px-3 py-3 whitespace-nowrap">Jami</td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatMoney(forecast.totalCurrentSmeta)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatMoney(Math.round(forecast.totalProjectedKassa))}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {forecast.overallExecutionPct}%
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums text-teal-900 whitespace-nowrap">
                    {formatMoney(forecast.totalRecommendedSmeta)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {forecast.totalChangeAmount >= 0 ? '+' : ''}
                    {formatMoney(forecast.totalChangeAmount)} ({forecast.totalChangePct >= 0 ? '+' : ''}
                    {forecast.totalChangePct}%)
                  </td>
                  <td colSpan={3} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* TAB 2: 32 Kindergartens Breakdown */}
        {subTab === 'mtt' && activeCodeSummary && (
          <div>
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5 bg-slate-50/60">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="mtt-code-select" className="text-xs font-medium text-slate-600">
                  Modda:
                </label>
                <select
                  id="mtt-code-select"
                  value={effectiveSelectedCode}
                  onChange={(e) => setSelectedCode(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg bg-white max-w-[260px] focus:outline-none focus:border-teal-600"
                >
                  {forecast.byCode.map((c) => (
                    <option key={c.sheetName} value={c.sheetName}>
                      {c.sheetName} — {EXPENSE_CODE_LABELS[c.sheetName] || c.label}
                    </option>
                  ))}
                </select>

                <div className="flex items-center gap-1 p-0.5 bg-white border border-slate-200 rounded-lg">
                  {(
                    [
                      ['all', `Hammasi (${activeCodeSummary.rows.length})`],
                      ['increase', `Ko‘paytirish (${activeCodeSummary.increaseMttCount})`],
                      ['decrease', `Kamaytirish (${activeCodeSummary.decreaseMttCount})`],
                      ['maintain', `Me’yorda (${activeCodeSummary.maintainMttCount})`],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setActionFilter(val)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        actionFilter === val
                          ? 'bg-teal-700 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={mttQuery}
                  onChange={(e) => setMttQuery(e.target.value)}
                  placeholder="MTT raqami..."
                  aria-label="MTT qidirish"
                  className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white w-44 focus:outline-none focus:border-teal-600"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Bog‘cha</th>
                    <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">{forecast.baseYear} Smeta</th>
                    <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">Yillik fakt</th>
                    <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">Ijro %</th>
                    <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap text-teal-800">
                      {forecast.targetYear} Tavsiya Smeta
                    </th>
                    <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">Farq (+/-)</th>
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Tavsiya</th>
                    <th className="px-4 py-2.5 font-semibold">Sabab</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredMttRows.map((r) => (
                    <tr key={r.bogchaNum} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                        {r.bogchaNum}-MTT
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatMoney(r.currentAnnualSmeta)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatMoney(r.projectedYearEndKassa)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <span
                          className={
                            r.executionPct >= 92
                              ? 'font-semibold text-amber-800'
                              : r.executionPct < 65
                                ? 'text-teal-700'
                                : 'text-slate-700'
                          }
                        >
                          {r.executionPct}%
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap bg-teal-50/30">
                        {formatMoney(r.recommendedAnnualSmeta)}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                          r.changeAmount > 0
                            ? 'text-amber-800'
                            : r.changeAmount < 0
                              ? 'text-teal-800'
                              : 'text-slate-500'
                        }`}
                      >
                        {r.changeAmount > 0 ? '+' : ''}
                        {formatMoney(r.changeAmount)} ({r.changePct > 0 ? '+' : ''}
                        {r.changePct}%)
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <ActionVerdict action={r.action} />
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 leading-snug">{r.reason}</td>
                    </tr>
                  ))}
                  {filteredMttRows.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                        Tanlangan filtr bo‘yicha bog‘cha topilmadi.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: Monthly 1-Column Smeta Preview (Exact mirror of downloaded Excel) */}
        {subTab === 'monthly' && (
          <div>
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMonthlySheetKey('ALL_CODES')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                    monthlySheetKey === 'ALL_CODES'
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Jami Smeta {forecast.targetYear} (Moddalar)
                </button>
                {forecast.byCode.map((c) => (
                  <button
                    key={c.sheetName}
                    type="button"
                    onClick={() => setMonthlySheetKey(c.sheetName)}
                    className={`px-2.5 py-1.5 text-xs font-mono rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                      monthlySheetKey === c.sheetName
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {c.sheetName}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-slate-500">
                Har oy bo‘yicha faqat 1 ta «Smeta» ustuni (Excel bilan 1:1 bir xil)
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-700">
                    <th className="px-3.5 py-2.5 font-semibold sticky left-0 bg-slate-50 z-10 border-r border-slate-200 whitespace-nowrap">
                      {monthlySheetKey === 'ALL_CODES' ? 'Modda' : 'Bog‘cha'}
                    </th>
                    {MONTHS_UZ.map((mName) => (
                      <th
                        key={mName}
                        className="px-3 py-2.5 font-semibold text-right whitespace-nowrap"
                      >
                        <div>{mName}</div>
                        <div className="text-[10px] font-normal text-slate-500">Smeta</div>
                      </th>
                    ))}
                    <th className="px-3.5 py-2.5 font-semibold text-right whitespace-nowrap bg-teal-50/60 text-teal-900 border-l border-slate-200">
                      Yillik Jami
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monthlySheetKey === 'ALL_CODES'
                    ? forecast.byCode.map((c) => (
                        <tr key={c.sheetName} className="hover:bg-slate-50/70">
                          <td className="px-3.5 py-2.5 font-mono font-semibold text-slate-900 sticky left-0 bg-white border-r border-slate-200 whitespace-nowrap">
                            {c.sheetName}
                          </td>
                          {MONTHS_UZ.map((_, idx) => (
                            <td
                              key={idx}
                              className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap"
                            >
                              {formatMoney(c.monthlyTotals[idx + 1] ?? 0)}
                            </td>
                          ))}
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 bg-teal-50/30 border-l border-slate-200 whitespace-nowrap">
                            {formatMoney(c.recommendedAnnualSmeta)}
                          </td>
                        </tr>
                      ))
                    : activeMonthlyCode?.rows.map((r) => (
                        <tr key={r.bogchaNum} className="hover:bg-slate-50/70">
                          <td className="px-3.5 py-2.5 font-medium text-slate-900 sticky left-0 bg-white border-r border-slate-200 whitespace-nowrap">
                            {r.bogchaNum}-MTT
                          </td>
                          {MONTHS_UZ.map((_, idx) => (
                            <td
                              key={idx}
                              className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap"
                            >
                              {formatMoney(r.monthlySmeta[idx + 1] ?? 0)}
                            </td>
                          ))}
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 bg-teal-50/30 border-l border-slate-200 whitespace-nowrap">
                            {formatMoney(r.recommendedAnnualSmeta)}
                          </td>
                        </tr>
                      ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 border-t-2 border-slate-200 font-semibold text-slate-900">
                    <td className="px-3.5 py-2.5 sticky left-0 bg-slate-50 border-r border-slate-200">
                      Jami
                    </td>
                    {MONTHS_UZ.map((_, idx) => {
                      const val =
                        monthlySheetKey === 'ALL_CODES'
                          ? forecast.monthlyGrandTotals[idx + 1] ?? 0
                          : activeMonthlyCode?.monthlyTotals[idx + 1] ?? 0;
                      return (
                        <td
                          key={idx}
                          className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap"
                        >
                          {formatMoney(val)}
                        </td>
                      );
                    })}
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-teal-900 bg-teal-50/60 border-l border-slate-200 whitespace-nowrap">
                      {formatMoney(
                        monthlySheetKey === 'ALL_CODES'
                          ? forecast.totalRecommendedSmeta
                          : activeMonthlyCode?.recommendedAnnualSmeta ?? 0
                      )}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Multi-Year Archive & Backup Panel */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Archive className="w-4 h-4 text-teal-700 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900">
                Yillar arxivi va keyingi yilga o‘tish
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Har bir moliya yili alohida saqlanadi — yangi yilga o‘tilganda oldingi yillar ma’lumoti
              o‘chmaydi. Istalgan payt barcha yillarni bitta zaxira fayl (.json) qilib kompyuterga saqlab qo‘yishingiz mumkin.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenEmptyYear(nextYear)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg whitespace-nowrap cursor-pointer"
            >
              <CalendarPlus className="w-3.5 h-3.5 text-slate-500" />
              {nextYear} bo‘sh yil ochish
            </button>
            <button
              type="button"
              onClick={onBackupArchiveJson}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-teal-700" />
              Arxivni zaxiralash (.json)
            </button>
            <button
              type="button"
              onClick={() => restoreInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-slate-500" />
              Tiklash (.json)
            </button>
            <input
              ref={restoreInputRef}
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onRestoreArchiveJson(f);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {archiveYears.map((rec) => {
            const isCurrent = rec.year === activeYear;
            const expenseCount = rec.smetaInfo.sheetNames.filter((n) => /^\d{2}\s\d{2}\s\d{3}$/.test(n)).length;
            const statusText =
              rec.status === 'forecast_draft'
                ? 'Prognoz rejasi'
                : rec.status === 'archived'
                  ? 'Yopilgan arxiv'
                  : 'Joriy moliya yili';
            return (
              <div
                key={rec.year}
                className={`border rounded-xl p-4 flex flex-col justify-between gap-3 ${
                  isCurrent ? 'border-teal-600 bg-teal-50/30' : 'border-slate-200 bg-white'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-base font-bold font-mono text-slate-900">
                      {rec.year}-yil
                    </span>
                    <span className="text-[11px] font-medium text-slate-500">{statusText}</span>
                  </div>
                  <div className="text-xs font-mono text-slate-600 truncate mt-1">
                    {rec.smetaInfo.fileName}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {expenseCount} ta modda · {MONTHS_UZ[Math.max(0, rec.activeMonth - 1)]} holati
                  </div>
                  {rec.note && <div className="text-[11px] text-slate-500 mt-1">{rec.note}</div>}
                </div>

                <button
                  type="button"
                  disabled={isCurrent}
                  onClick={() => onSelectYear(rec.year)}
                  className={`w-full py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    isCurrent
                      ? 'bg-teal-700 text-white cursor-default'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer'
                  }`}
                >
                  {isCurrent ? 'Hozir ochiq' : `${rec.year}-yilga o‘tish`}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
