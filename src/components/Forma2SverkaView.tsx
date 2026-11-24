import React, { useMemo, useRef, useState } from 'react';
import { CheckCircle2, Database, Download, FileSpreadsheet, AlertCircle } from 'lucide-react';
import { MONTHS_UZ } from '../lib/bogchalar';
import { Forma2Row, formatMoney, SmetaWorkbookInfo } from '../lib/smetaEngine';
import { exportForma2ReportExcel } from '../lib/xlsmPatcher';

interface Forma2SverkaViewProps {
  smetaInfo: SmetaWorkbookInfo | null;
  forma2FileName: string | null;
  checkMonth: number;
  rows: Forma2Row[];
  onChangeCheckMonth: (m: number) => void;
  onUploadForma2: (file: File) => void;
  onLoadDemo: () => void;
}

export const Forma2SverkaView: React.FC<Forma2SverkaViewProps> = ({
  smetaInfo,
  forma2FileName,
  checkMonth,
  rows,
  onChangeCheckMonth,
  onUploadForma2,
  onLoadDemo,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState<'all' | 'diff' | 'match' | 'missing_sheet'>('all');

  const stats = useMemo(() => {
    const match = rows.filter((r) => r.status === 'match').length;
    const diff = rows.filter((r) => r.status === 'diff').length;
    const missing = rows.filter((r) => r.status === 'missing_sheet').length;
    return { total: rows.length, match, diff, missing };
  }, [rows]);

  const filtered = useMemo(() => {
    if (filter === 'all') return rows;
    if (filter === 'diff') return rows.filter((r) => r.status === 'diff' || r.status === 'missing_sheet');
    return rows.filter((r) => r.status === filter);
  }, [rows, filter]);

  const handleExportReport = () => {
    if (rows.length === 0) return;
    const bytes = exportForma2ReportExcel(rows, MONTHS_UZ[checkMonth - 1]);
    const blob = new Blob([bytes.buffer as ArrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Forma2_Sverka_${MONTHS_UZ[checkMonth - 1]}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.xls,.json"
        aria-label="Forma №2 faylini yuklash"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUploadForma2(f);
          e.target.value = '';
        }}
      />

      {/* Header Control Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h1 className="text-lg font-semibold text-slate-900">
            Forma №2 bilan umumiy qoldiqni solishtirish (Sverka)
          </h1>
          <p className="text-xs text-slate-500 leading-relaxed">
            Markaziy g‘azna hisobi (<span className="font-mono whitespace-nowrap">...72035</span>) bo‘yicha <span className="font-medium text-slate-700">Остаток по смете</span> ustuni Smeta faylidagi barcha moddalarning <span className="font-medium text-slate-700">Jami Qoldiq</span> qatori bilan tekshiriladi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <label htmlFor="sverka-month-select" className="text-xs text-slate-500 whitespace-nowrap">
              Tekshiruv oyi:
            </label>
            <select
              id="sverka-month-select"
              value={checkMonth}
              onChange={(e) => onChangeCheckMonth(Number(e.target.value))}
              className="px-2.5 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-teal-600"
            >
              {MONTHS_UZ.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-teal-700" />
            {forma2FileName ? 'Boshqa Forma №2 yuklash' : 'Forma №2 (.xlsx / .json) yuklash'}
          </button>

          {rows.length > 0 && (
            <button
              type="button"
              onClick={handleExportReport}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Sverkani Excelga yuklash
            </button>
          )}
        </div>
      </section>

      {rows.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
          <div className="space-y-1 max-w-md mx-auto">
            <h2 className="text-base font-semibold text-slate-900">Forma №2 fayli hali yuklanmagan</h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              UzASBO Markaz profilidan olingan <span className="font-mono whitespace-nowrap">uzasbo_markaz_*.json</span> yoki <span className="font-mono whitespace-nowrap">Форма №2 (.xlsx)</span> faylini yuklang — JSON fayl yuklanganda G‘azna-klient smeta o‘zgarishlari ham birga ochiladi.
            </p>
          </div>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Forma №2 (.xlsx / .json) tanlash
            </button>
            <button
              type="button"
              onClick={onLoadDemo}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              <Database className="w-4 h-4 text-teal-700" />
              Namuna bilan sinash
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* Summary Strip */}
          <section className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <div className="p-5">
              <p className="text-xs text-slate-500">Jami tekshirilgan moddalar</p>
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">{stats.total}</p>
              <p className="text-xs text-slate-500 mt-1 truncate">{forma2FileName}</p>
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-500">100% mos tushgan</p>
              <p className="text-2xl font-semibold font-mono tabular-nums text-emerald-700 mt-1">{stats.match}</p>
              <p className="text-xs text-slate-500 mt-1">1 so‘mgacha aniq</p>
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-500">Farq aniqlangan</p>
              <p className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${stats.diff > 0 ? 'text-red-600' : 'text-slate-900'}`}>
                {stats.diff}
              </p>
              <p className="text-xs text-slate-500 mt-1">Qayta tekshirish talab etiladi</p>
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-500">Smetada varag‘i yo‘q</p>
              <p className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${stats.missing > 0 ? 'text-amber-600' : 'text-slate-900'}`}>
                {stats.missing}
              </p>
              <p className="text-xs text-slate-500 mt-1">Yangi modda qo‘shish kerak</p>
            </div>
          </section>

          {/* Table with Filter Controls */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start" role="group" aria-label="Sverka holati filtri">
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    filter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Barchasi ({stats.total})
                </button>
                <button
                  type="button"
                  onClick={() => setFilter('diff')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    filter === 'diff' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Faqat farq borlar ({stats.diff + stats.missing})
                </button>
                <button
                  type="button"
                  onClick={() => setFilter('match')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    filter === 'match' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Mos ({stats.match})
                </button>
              </div>
              {!smetaInfo && (
                <p className="text-xs text-amber-700">
                  Smeta fayli yuklanmagan — faqat Forma №2 ma’lumotlari ko‘rsatilmoqda.
                </p>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50">
                    <th className="py-2.5 px-4">Modda</th>
                    <th className="py-2.5 px-4">Nomi</th>
                    {rows.some((r) => r.forma2Contract !== undefined) && (
                      <th className="py-2.5 px-4 text-right">Shartnoma</th>
                    )}
                    <th className="py-2.5 px-4 text-right">Forma №2 Kassa</th>
                    <th className="py-2.5 px-4 text-right">Forma №2 Qoldiq</th>
                    <th className="py-2.5 px-4 text-right">Smeta Qoldiq (yangilangan)</th>
                    <th className="py-2.5 px-4 text-right">Farq</th>
                    <th className="py-2.5 px-4">Holat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filtered.map((r) => (
                    <tr key={r.code} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {r.code}
                      </td>
                      <td className="py-3 px-4 text-slate-700 max-w-xs truncate" title={r.title}>
                        {r.title || '—'}
                      </td>
                      {rows.some((x) => x.forma2Contract !== undefined) && (
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {r.forma2Contract !== undefined ? formatMoney(r.forma2Contract) : '—'}
                        </td>
                      )}
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {formatMoney(r.forma2Kassa)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {formatMoney(r.forma2Qoldiq)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {r.projectedSmetaQoldiq !== null ? formatMoney(r.projectedSmetaQoldiq) : '—'}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                          r.status === 'match'
                            ? 'text-emerald-700'
                            : r.status === 'diff'
                              ? 'text-red-600'
                              : 'text-amber-700'
                        }`}
                      >
                        {r.diff !== null ? (r.diff > 0 ? `+${formatMoney(r.diff)}` : formatMoney(r.diff)) : '—'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {r.status === 'match' && (
                          <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            100% mos
                          </span>
                        )}
                        {r.status === 'diff' && (
                          <span className="inline-flex items-center gap-1.5 text-red-600 font-medium">
                            <AlertCircle className="w-3.5 h-3.5" />
                            Farq bor
                          </span>
                        )}
                        {r.status === 'missing_sheet' && (
                          <span className="inline-flex items-center gap-1.5 text-amber-700 font-medium">
                            <AlertCircle className="w-3.5 h-3.5" />
                            Varaq yo‘q
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
};
