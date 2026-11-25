import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
} from 'lucide-react';
import {
  getMttStatusLabelUz,
  MttSmetaComparisonSummary,
  MttSmetaMatchStatus,
} from '../lib/gaznaExportAndCompare';

interface GaznaMttComparePanelProps {
  year: number;
  comparison: MttSmetaComparisonSummary;
  exporting: boolean;
  onExportExcel: () => void;
  onOpenDistribution?: () => void;
  renderMoneyCell: (cellKey: string, val: number, bold?: boolean) => React.ReactNode;
}

function statusToneClass(status: MttSmetaMatchStatus): string {
  switch (status) {
    case 'matched':
      return 'text-emerald-700';
    case 'mismatch':
      return 'text-red-700';
    case 'missing_in_smeta':
      return 'text-amber-700';
    case 'missing_in_registry':
      return 'text-orange-700';
    case 'sheet_missing':
    case 'unmapped_org':
      return 'text-slate-600';
  }
}

export const GaznaMttComparePanel: React.FC<GaznaMttComparePanelProps> = ({
  year,
  comparison,
  exporting,
  onExportExcel,
  onOpenDistribution,
  renderMoneyCell,
}) => {
  const [onlyDiffs, setOnlyDiffs] = useState<boolean>(false);

  const displayedRows = useMemo(() => {
    if (!onlyDiffs) return comparison.rows;
    return comparison.rows.filter((r) => r.status !== 'matched');
  }, [comparison.rows, onlyDiffs]);

  const affectedLabel = useMemo(() => {
    if (comparison.affectedBogchaNums.length === 0) {
      return comparison.totalPairs > 0 && comparison.hasSmeta ? 'Barchasi mos' : '—';
    }
    const list = comparison.affectedBogchaNums.map((n) => `${n}-MTT`);
    if (list.length <= 6) return list.join(', ');
    return `${list.slice(0, 6).join(', ')} (+${list.length - 6})`;
  }, [comparison.affectedBogchaNums, comparison.totalPairs, comparison.hasSmeta]);

  return (
    <section
      aria-label="Reestrdagi MTT taqsimotini Smeta bilan solishtirish"
      className="bg-white border border-[#DCE3EE] rounded-lg overflow-hidden"
    >
      {/* Header Toolbar */}
      <div className="px-4 py-2.5 border-b border-[#DCE3EE] bg-[#F7F9FC] flex flex-wrap xl:flex-nowrap items-center justify-between gap-2.5">
        <div className="space-y-0.5 flex-1 min-w-0">
          <h2 className="text-[13.5px] font-semibold text-[#0B1B34] truncate">
            Reestr MTT taqsimoti ↔ Excel Smeta solishtirish ({year}-yil)
          </h2>
          <p className="text-[11px] text-slate-500 truncate">
            UzASBO «Smetalar reestri»dagi bog‘chalar kesimi Excel Smetadagi o‘zgarishlar (+/-) bilan avtomatik tekshiriladi
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {comparison.rows.length > 0 && (
            <div
              className="inline-flex items-center p-0.5 bg-[#EDF1F7] border border-[#DCE3EE] rounded-md"
              role="group"
              aria-label="Farqlar filtri"
            >
              <button
                type="button"
                aria-pressed={!onlyDiffs}
                onClick={() => setOnlyDiffs(false)}
                className={`px-2 py-1 text-[11.5px] font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                  !onlyDiffs ? 'bg-[#0F294A] text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Barchasi ({comparison.totalPairs})
              </button>
              <button
                type="button"
                aria-pressed={onlyDiffs}
                onClick={() => setOnlyDiffs(true)}
                className={`px-2 py-1 text-[11.5px] font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                  onlyDiffs ? 'bg-red-700 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Faqat farqlar ({comparison.mismatchCount})
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={exporting || comparison.rows.length === 0}
            onClick={onExportExcel}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-white hover:bg-emerald-50 disabled:opacity-50 border border-emerald-200 rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span>{exporting ? 'Tayyorlanmoqda...' : 'Excel (.xlsx)'}</span>
          </button>

          {onOpenDistribution && (
            <button
              type="button"
              onClick={onOpenDistribution}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#0F294A] bg-white hover:bg-[#EEF4FF] border border-[#BFD0E8] rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>32 MTT taqsimoti</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          )}
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#E5ECF6] border-b border-[#DCE3EE] bg-white">
        <div className="px-4 py-2.5">
          <div className="text-[10.5px] font-medium text-slate-500">Tekshirilgan qatorlar</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="font-mono text-sm font-semibold text-[#0B1B34] tabular-nums">
              {comparison.totalPairs} ta
            </span>
            <span className="text-[11px] font-medium text-emerald-700 font-mono tabular-nums">
              Mos: {comparison.matchedCount}
            </span>
          </div>
        </div>

        <div className="px-4 py-2.5">
          <div className="text-[10.5px] font-medium text-slate-500">Farq aniqlanganlar</div>
          <div className="mt-0.5 flex items-center gap-1.5">
            {comparison.mismatchCount > 0 ? (
              <>
                <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                <span className="font-mono text-sm font-semibold text-red-700 tabular-nums">
                  {comparison.mismatchCount} ta qator
                </span>
              </>
            ) : comparison.totalPairs > 0 && comparison.hasSmeta ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="font-mono text-sm font-semibold text-emerald-700">
                  0 ta farq
                </span>
              </>
            ) : (
              <span className="font-mono text-sm text-slate-400">—</span>
            )}
          </div>
        </div>

        <div className="px-4 py-2.5">
          <div className="text-[10.5px] font-medium text-slate-500">Farq chiqqan bog‘chalar</div>
          <div
            className={`mt-0.5 text-xs font-mono font-semibold truncate ${
              comparison.affectedBogchaNums.length > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
            title={comparison.affectedBogchaNums.map((n) => `${n}-MTT`).join(', ')}
          >
            {affectedLabel}
          </div>
        </div>

        <div className="px-4 py-2.5">
          <div className="text-[10.5px] font-medium text-slate-500">Jami farq (Reestr − Smeta)</div>
          <div className="mt-0.5 text-sm">
            {renderMoneyCell('cmp-kpi:total-diff', comparison.totalDiff, true)}
          </div>
        </div>
      </div>

      {/* Guidance alerts when Smeta or Reestr MTT data is absent */}
      {!comparison.hasOrgData ? (
        <div className="p-8 text-center space-y-1.5">
          <FileSpreadsheet className="w-6 h-6 text-slate-400 mx-auto" />
          <p className="text-xs font-medium text-slate-700">
            Hujjatlarda UzASBO «Smetalar reestri» bog‘chalar kesimi topilmadi
          </p>
          <p className="text-[11px] text-slate-500 max-w-lg mx-auto">
            Chrome Extension (v2.4+) orqali Markaz ma’lumotlarini tortganingizda har bir moddaning bog‘chalar (MTT) kesimi avtomatik keladi va bu yerda Excel Smetangiz bilan darhol solishtiriladi.
          </p>
        </div>
      ) : (
        <>
          {!comparison.hasSmeta && (
            <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-[11.5px] text-amber-900 flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span>
                Excel Smeta fayli hali yuklanmagan — «Smeta va Kassa» bo‘limida Smeta faylingizni yuklasangiz, quyidagi Reestr MTT summalari bilan farqlar avtomatik hisoblanadi.
              </span>
            </div>
          )}

          {displayedRows.length === 0 ? (
            <div className="p-8 text-center space-y-1">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
              <p className="text-xs font-medium text-emerald-800">
                Tanlangan filtr bo‘yicha farq topilmadi — barcha bog‘chalar Excel Smeta bilan mos!
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-[#F4F6FA] border-b border-[#D5DDE8]">
                  <tr className="text-[11px] font-semibold text-[#334155]">
                    <th className="py-2 px-3 whitespace-nowrap">Modda</th>
                    <th className="py-2 px-3 min-w-[150px]">Xarajat moddasi</th>
                    <th className="py-2 px-3 whitespace-nowrap">Bog‘cha (MTT)</th>
                    <th className="py-2 px-2.5 whitespace-nowrap">Oy</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Reestr (UzASBO)</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Excel Smeta (+/-)</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Farq</th>
                    <th className="py-2 px-3 whitespace-nowrap">Holat</th>
                    <th className="py-2 px-3 whitespace-nowrap">Hujjat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1F7] text-[11.5px]">
                  {displayedRows.map((row) => {
                    const isDiff = row.status !== 'matched';
                    const rowBg =
                      row.status === 'mismatch'
                        ? 'bg-red-50/45 hover:bg-red-50/80'
                        : row.status === 'missing_in_smeta' || row.status === 'missing_in_registry'
                          ? 'bg-amber-50/45 hover:bg-amber-50/80'
                          : 'hover:bg-[#F7F9FC]';
                    return (
                      <tr key={row.key} className={`transition-colors ${rowBg}`}>
                        <td className="py-2 px-3 font-mono font-semibold text-[#0B1B34] whitespace-nowrap">
                          {row.sheet}
                        </td>
                        <td className="py-2 px-3 text-slate-700 max-w-[200px] truncate" title={row.title}>
                          {row.title || '—'}
                        </td>
                        <td className="py-2 px-3 font-medium text-[#0B1B34] whitespace-nowrap">
                          {row.organization}
                        </td>
                        <td className="py-2 px-2.5 font-mono text-slate-600 whitespace-nowrap">
                          {row.monthName}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          {renderMoneyCell(`cmp-reg:${row.key}`, row.registryDelta)}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          {renderMoneyCell(`cmp-smeta:${row.key}`, row.smetaDelta)}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          {isDiff ? (
                            renderMoneyCell(`cmp-diff:${row.key}`, row.diff, true)
                          ) : (
                            <span className="font-mono text-emerald-700 font-medium tabular-nums">0</span>
                          )}
                        </td>
                        <td className={`py-2 px-3 font-semibold whitespace-nowrap ${statusToneClass(row.status)}`}>
                          {getMttStatusLabelUz(row.status)}
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          {row.docRefs.length > 0 ? row.docRefs.join(', ') : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-[#D5DDE8] bg-[#F4F6FA] text-xs font-semibold text-[#0B1B34]">
                    <td className="py-2 px-3 whitespace-nowrap" colSpan={4}>
                      JAMI ({displayedRows.length} ta qator)
                    </td>
                    <td className="py-2 px-3 text-right whitespace-nowrap">
                      {renderMoneyCell('cmp-tot:reg', comparison.totalRegistryDelta, true)}
                    </td>
                    <td className="py-2 px-3 text-right whitespace-nowrap">
                      {renderMoneyCell('cmp-tot:smeta', comparison.totalSmetaDelta, true)}
                    </td>
                    <td className="py-2 px-3 text-right whitespace-nowrap">
                      {renderMoneyCell('cmp-tot:diff', comparison.totalDiff, true)}
                    </td>
                    <td colSpan={2} className="py-2 px-3 text-[11px] font-medium text-slate-600">
                      Mos: {comparison.matchedCount} · Farq: {comparison.mismatchCount}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
};
