import * as XLSX from 'xlsx';
import { EXPENSE_CODE_LABELS, KindergartenInfo, MONTHS_UZ } from './bogchalar';
import { colIndexToLetter, SmetaWorkbookInfo } from './smetaEngine';
import { parseOrgNumberFromName } from './smetaDistribution';
import { aggregateGaznaMatrix, GaznaDocView } from './gaznaViewHelpers';
import { patchSmetaWorkbookBuffer } from './xlsmPatcher';

export type MttSmetaMatchStatus =
  | 'matched'
  | 'mismatch'
  | 'missing_in_smeta'
  | 'missing_in_registry'
  | 'sheet_missing'
  | 'unmapped_org';

export interface MttSmetaComparisonRow {
  key: string; // `${sheet}|${bogchaNum ?? organization}|${monthIdx}`
  sheet: string;
  title: string;
  organization: string;
  bogchaNum: number | null;
  monthIdx: number; // 1..12
  monthName: string;
  registryDelta: number; // Sum of UzASBO Smetalar reestri MTT deltas
  smetaDelta: number; // Value currently in Excel Smeta (Delta or Plus - Minus)
  diff: number; // registryDelta - smetaDelta
  status: MttSmetaMatchStatus;
  docRefs: string[]; // e.g. ["№360 (Reestr №367)"]
}

export interface MttSmetaComparisonSummary {
  hasSmeta: boolean;
  hasOrgData: boolean;
  rows: MttSmetaComparisonRow[];
  totalPairs: number;
  matchedCount: number;
  mismatchCount: number;
  missingInSmetaCount: number;
  missingInRegistryCount: number;
  sheetMissingCount: number;
  unmappedOrgCount: number;
  totalRegistryDelta: number;
  totalSmetaDelta: number;
  totalDiff: number;
  affectedBogchaNums: number[];
  /** Lookup map keyed by `${sheet}|${bogchaNum}|${monthIdx}` for fast inline badges */
  byKey: Record<string, MttSmetaComparisonRow>;
}

export interface CompareRegistryMttOptions {
  sheetFilter?: string; // 'ALL' or exact sheet e.g. '42 22 000'
  monthFilter?: number | 'ALL'; // 1..12 or 'ALL'
}

export interface ExportGaznaExcelOptions {
  year: number;
  docs: GaznaDocView[];
  sheetFilter?: string;
  monthFilter?: number | 'ALL';
  /** Optional Economist-only Smeta MTT comparison summary; NEVER pass for Accountant role */
  comparison?: MttSmetaComparisonSummary | null;
  /** Optional label when exporting a single selected document */
  singleDocMode?: boolean;
}

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

function readSmetaCellDelta(
  smetaInfo: SmetaWorkbookInfo | null,
  sheet: string,
  bogchaNum: number,
  monthIdx: number
): { existsSheet: boolean; existsRow: boolean; delta: number } {
  const layout = smetaInfo?.layouts?.[sheet];
  if (!layout) {
    return { existsSheet: false, existsRow: false, delta: 0 };
  }
  if (layout.rowMap[bogchaNum] === undefined) {
    return { existsSheet: true, existsRow: false, delta: 0 };
  }
  const hasDeltaKey = layout.existingValues[`Delta:${bogchaNum}:${monthIdx}`] !== undefined;
  const raw = hasDeltaKey
    ? layout.existingValues[`Delta:${bogchaNum}:${monthIdx}`]
    : (layout.existingValues[`Plus:${bogchaNum}:${monthIdx}`] ?? 0) -
      (layout.existingValues[`Minus:${bogchaNum}:${monthIdx}`] ?? 0);
  return {
    existsSheet: true,
    existsRow: true,
    delta: round2(raw),
  };
}

function formatDocRef(doc: GaznaDocView): string {
  const numPart = doc.docNumber ? `№${doc.docNumber}` : doc.treasBudgetId || doc.id;
  if (doc.registryDocNumber) {
    return `${numPart} (Reestr №${doc.registryDocNumber})`;
  }
  return numPart;
}

/**
 * Automatically compares UzASBO «Smetalar reestri» per-kindergarten (MTT) changes
 * (`doc.lines[].orgAllocations`) against the Economist's loaded Excel Smeta workbook
 * (`Delta` or `Plus - Minus` columns) per `(sheet, bogchaNum, monthIdx)`.
 *
 * Highlights exact matches (`matched`), numeric discrepancies (`mismatch`),
 * changes present in UzASBO Reestr but missing in Excel Smeta (`missing_in_smeta`),
 * and changes present in Excel Smeta for an active `(sheet, month)` that do not
 * appear in UzASBO Reestr (`missing_in_registry`).
 */
export function compareRegistryMttWithSmeta(
  docs: GaznaDocView[],
  smetaInfo: SmetaWorkbookInfo | null,
  bogchalar: KindergartenInfo[],
  options: CompareRegistryMttOptions = {}
): MttSmetaComparisonSummary {
  const hasSmeta = Boolean(smetaInfo && Object.keys(smetaInfo.layouts || {}).length > 0);
  const targetSheet = options.sheetFilter && options.sheetFilter !== 'ALL' ? options.sheetFilter : '';
  const targetMonth =
    typeof options.monthFilter === 'number' && options.monthFilter >= 1 && options.monthFilter <= 12
      ? options.monthFilter
      : null;

  const bogchaNameByNum = new Map<number, string>();
  for (const b of bogchalar) {
    bogchaNameByNum.set(b.num, b.name || `${b.num}-son MTM`);
  }

  // 1. Aggregate UzASBO Reestr MTT allocations by (sheet, bogchaNum | unmapped org, monthIdx)
  const regMap = new Map<
    string,
    {
      sheet: string;
      title: string;
      bogchaNum: number | null;
      organization: string;
      monthIdx: number;
      registryDelta: number;
      docRefs: Set<string>;
    }
  >();

  const coveredSheetMonths = new Map<string, { sheet: string; title: string; monthIdx: number }>();
  let hasOrgData = false;

  for (const doc of docs) {
    const refLabel = formatDocRef(doc);
    for (const line of doc.lines) {
      if (!line.sheet) continue;
      if (targetSheet && line.sheet !== targetSheet) continue;
      const orgs = line.orgAllocations;
      if (!Array.isArray(orgs) || orgs.length === 0) continue;
      hasOrgData = true;

      const lineTitle = line.title || EXPENSE_CODE_LABELS[line.sheet] || '';

      for (const org of orgs) {
        const resolvedNum =
          typeof org.bogchaNum === 'number' && Number.isFinite(org.bogchaNum)
            ? org.bogchaNum
            : parseOrgNumberFromName(org.organization);

        for (const [mStr, rawVal] of Object.entries(org.monthlyDeltas || {})) {
          const monthIdx = Number(mStr);
          if (monthIdx < 1 || monthIdx > 12) continue;
          if (targetMonth !== null && monthIdx !== targetMonth) continue;
          const val = round2(Number(rawVal) || 0);
          if (Math.abs(val) < 0.005) continue;

          coveredSheetMonths.set(`${line.sheet}|${monthIdx}`, {
            sheet: line.sheet,
            title: lineTitle,
            monthIdx,
          });

          const orgKey =
            resolvedNum !== null ? String(resolvedNum) : `ORG:${org.organization.trim().toLowerCase()}`;
          const key = `${line.sheet}|${orgKey}|${monthIdx}`;

          let bucket = regMap.get(key);
          if (!bucket) {
            bucket = {
              sheet: line.sheet,
              title: lineTitle,
              bogchaNum: resolvedNum,
              organization: org.organization.trim() || (resolvedNum !== null ? `${resolvedNum}-son MTM` : 'Noma’lum'),
              monthIdx,
              registryDelta: 0,
              docRefs: new Set<string>(),
            };
            regMap.set(key, bucket);
          }
          bucket.registryDelta = round2(bucket.registryDelta + val);
          bucket.docRefs.add(refLabel);
        }
      }
    }
  }

  // 2. Also detect Excel Smeta non-zero deltas for covered (sheet, monthIdx) pairs
  //    where a kindergarten has a change in Excel Smeta that does NOT exist in UzASBO Reestr
  const smetaOnlyBuckets: Array<{
    key: string;
    sheet: string;
    title: string;
    bogchaNum: number;
    organization: string;
    monthIdx: number;
    smetaDelta: number;
  }> = [];

  if (hasSmeta && smetaInfo) {
    for (const { sheet, title, monthIdx } of coveredSheetMonths.values()) {
      const layout = smetaInfo.layouts[sheet];
      if (!layout) continue;
      for (const bNumStr of Object.keys(layout.rowMap)) {
        const bogchaNum = Number(bNumStr);
        if (!Number.isFinite(bogchaNum)) continue;
        const key = `${sheet}|${bogchaNum}|${monthIdx}`;
        if (regMap.has(key)) continue;
        const { delta } = readSmetaCellDelta(smetaInfo, sheet, bogchaNum, monthIdx);
        if (Math.abs(delta) >= 1) {
          smetaOnlyBuckets.push({
            key,
            sheet,
            title,
            bogchaNum,
            organization: bogchaNameByNum.get(bogchaNum) || `${bogchaNum}-son MTM`,
            monthIdx,
            smetaDelta: delta,
          });
        }
      }
    }
  }

  // 3. Build unified comparison rows
  const rows: MttSmetaComparisonRow[] = [];
  const byKey: Record<string, MttSmetaComparisonRow> = {};

  for (const b of regMap.values()) {
    // Skip netted-out zero sums unless Smeta has a non-zero value
    const smetaCheck =
      hasSmeta && b.bogchaNum !== null
        ? readSmetaCellDelta(smetaInfo, b.sheet, b.bogchaNum, b.monthIdx)
        : { existsSheet: false, existsRow: false, delta: 0 };

    if (Math.abs(b.registryDelta) < 0.005 && Math.abs(smetaCheck.delta) < 0.005) {
      continue;
    }

    const smetaDelta = smetaCheck.delta;
    const diff = round2(b.registryDelta - smetaDelta);

    let status: MttSmetaMatchStatus;
    if (b.bogchaNum === null) {
      status = 'unmapped_org';
    } else if (!hasSmeta || !smetaCheck.existsSheet) {
      status = 'sheet_missing';
    } else if (Math.abs(diff) < 1) {
      status = 'matched';
    } else if (Math.abs(smetaDelta) < 1 && Math.abs(b.registryDelta) >= 1) {
      status = 'missing_in_smeta';
    } else if (Math.abs(b.registryDelta) < 1 && Math.abs(smetaDelta) >= 1) {
      status = 'missing_in_registry';
    } else {
      status = 'mismatch';
    }

    const rowKey = `${b.sheet}|${b.bogchaNum ?? b.organization}|${b.monthIdx}`;
    const row: MttSmetaComparisonRow = {
      key: rowKey,
      sheet: b.sheet,
      title: b.title || EXPENSE_CODE_LABELS[b.sheet] || '',
      organization: b.organization,
      bogchaNum: b.bogchaNum,
      monthIdx: b.monthIdx,
      monthName: MONTHS_UZ[b.monthIdx - 1] || `${b.monthIdx}-oy`,
      registryDelta: b.registryDelta,
      smetaDelta,
      diff,
      status,
      docRefs: Array.from(b.docRefs).sort((a, c) => a.localeCompare(c)),
    };
    rows.push(row);
    byKey[rowKey] = row;
  }

  for (const s of smetaOnlyBuckets) {
    const diff = round2(0 - s.smetaDelta);
    const row: MttSmetaComparisonRow = {
      key: s.key,
      sheet: s.sheet,
      title: s.title || EXPENSE_CODE_LABELS[s.sheet] || '',
      organization: s.organization,
      bogchaNum: s.bogchaNum,
      monthIdx: s.monthIdx,
      monthName: MONTHS_UZ[s.monthIdx - 1] || `${s.monthIdx}-oy`,
      registryDelta: 0,
      smetaDelta: s.smetaDelta,
      diff,
      status: 'missing_in_registry',
      docRefs: [],
    };
    rows.push(row);
    byKey[s.key] = row;
  }

  // Sort: mismatches first, then by sheet, month, bogchaNum
  const statusOrder: Record<MttSmetaMatchStatus, number> = {
    mismatch: 0,
    missing_in_smeta: 1,
    missing_in_registry: 2,
    sheet_missing: 3,
    unmapped_org: 4,
    matched: 5,
  };

  rows.sort((a, b) => {
    const sDiff = statusOrder[a.status] - statusOrder[b.status];
    if (sDiff !== 0) return sDiff;
    const sheetDiff = a.sheet.localeCompare(b.sheet);
    if (sheetDiff !== 0) return sheetDiff;
    if (a.monthIdx !== b.monthIdx) return a.monthIdx - b.monthIdx;
    if (a.bogchaNum !== null && b.bogchaNum !== null) return a.bogchaNum - b.bogchaNum;
    if (a.bogchaNum !== null) return -1;
    if (b.bogchaNum !== null) return 1;
    return a.organization.localeCompare(b.organization);
  });

  let matchedCount = 0;
  let mismatchCount = 0;
  let missingInSmetaCount = 0;
  let missingInRegistryCount = 0;
  let sheetMissingCount = 0;
  let unmappedOrgCount = 0;
  let totalRegistryDelta = 0;
  let totalSmetaDelta = 0;
  const affectedSet = new Set<number>();

  for (const r of rows) {
    totalRegistryDelta = round2(totalRegistryDelta + r.registryDelta);
    totalSmetaDelta = round2(totalSmetaDelta + r.smetaDelta);
    if (r.status === 'matched') {
      matchedCount++;
    } else {
      mismatchCount++;
      if (r.status === 'missing_in_smeta') missingInSmetaCount++;
      else if (r.status === 'missing_in_registry') missingInRegistryCount++;
      else if (r.status === 'sheet_missing') sheetMissingCount++;
      else if (r.status === 'unmapped_org') unmappedOrgCount++;
      if (r.bogchaNum !== null) affectedSet.add(r.bogchaNum);
    }
  }

  return {
    hasSmeta,
    hasOrgData,
    rows,
    totalPairs: rows.length,
    matchedCount,
    mismatchCount,
    missingInSmetaCount,
    missingInRegistryCount,
    sheetMissingCount,
    unmappedOrgCount,
    totalRegistryDelta,
    totalSmetaDelta,
    totalDiff: round2(totalRegistryDelta - totalSmetaDelta),
    affectedBogchaNums: Array.from(affectedSet).sort((a, b) => a - b),
    byKey,
  };
}

export function getMttStatusLabelUz(status: MttSmetaMatchStatus): string {
  switch (status) {
    case 'matched':
      return 'Mos';
    case 'mismatch':
      return 'Farq bor';
    case 'missing_in_smeta':
      return 'Smetada yo‘q';
    case 'missing_in_registry':
      return 'Reestrda yo‘q';
    case 'sheet_missing':
      return 'Smeta varag‘i yo‘q';
    case 'unmapped_org':
      return 'MTT aniqlanmadi';
  }
}

/**
 * Generates a clean multi-sheet `.xlsx` workbook for G'azna-klient smeta documents
 * along with full 12-month Modda + MTT (kindergarten) breakdown, aggregated summary,
 * and (for Economist when available) the Reestr MTT ↔ Excel Smeta comparison sheet.
 *
 * Uses live Excel `=SUM(...)` / `=SUMIF(...)` formulas and injects `<calcPr fullCalcOnLoad="1"/>`.
 */
export async function exportGaznaSmetaExcel(
  options: ExportGaznaExcelOptions
): Promise<Uint8Array> {
  const { year, docs, sheetFilter = 'ALL', monthFilter = 'ALL', comparison, singleDocMode } = options;
  const wb = XLSX.utils.book_new();

  const targetSheet = sheetFilter && sheetFilter !== 'ALL' ? sheetFilter : '';
  const targetMonth =
    typeof monthFilter === 'number' && monthFilter >= 1 && monthFilter <= 12
      ? monthFilter
      : null;

  // 1. Sheet: Hujjatlar
  const docsHeader = [
    'ID',
    'Hujjat №',
    'Sana',
    'Tasdiqlangan',
    'Hujjat turi',
    'G‘azna ID',
    'Hisob raqam',
    'Jami summa',
    'Holati',
    'Reestr holati',
    'Reestr №',
    'Moddalar soni',
    'MTT qatorlari',
  ];
  const docsAoa: (string | number)[][] = [docsHeader];

  let totalDocsSum = 0;
  let totalModdaLines = 0;
  let totalMttRows = 0;

  for (const doc of docs) {
    const visibleLines = doc.lines.filter((l) => {
      if (targetSheet && l.sheet !== targetSheet) return false;
      if (targetMonth !== null && Math.abs(l.monthlyDeltas[targetMonth] ?? 0) < 0.005) return false;
      return true;
    });
    const mttCount = visibleLines.reduce((acc, l) => acc + (l.orgAllocations?.length ?? 0), 0);
    const displaySum =
      targetMonth !== null
        ? round2(visibleLines.reduce((acc, l) => acc + (l.monthlyDeltas[targetMonth] ?? 0), 0))
        : targetSheet
          ? round2(visibleLines.reduce((acc, l) => acc + l.annualTotal, 0))
          : round2(doc.docSum);

    totalDocsSum = round2(totalDocsSum + displaySum);
    totalModdaLines += visibleLines.length;
    totalMttRows += mttCount;

    docsAoa.push([
      doc.id,
      doc.docNumber || '',
      doc.docOn || '',
      doc.signDate || '',
      doc.budgetType || '',
      doc.treasBudgetId || '',
      doc.settlementAccount || '',
      displaySum,
      doc.status || '',
      doc.enteredInRegistry ? 'Terilgan' : 'Terilmagan',
      doc.registryDocNumber || '',
      visibleLines.length,
      mttCount,
    ]);
  }

  const docsJamiRowIdx = docsAoa.length + 1; // 1-indexed
  docsAoa.push([
    'Jami',
    `${docs.length} ta`,
    '',
    '',
    '',
    '',
    '',
    totalDocsSum,
    '',
    '',
    '',
    totalModdaLines,
    totalMttRows,
  ]);

  const wsDocs = XLSX.utils.aoa_to_sheet(docsAoa);
  if (docs.length > 0) {
    wsDocs[`H${docsJamiRowIdx}`] = {
      t: 'n',
      v: totalDocsSum,
      f: `SUM(H2:H${docsJamiRowIdx - 1})`,
    };
    wsDocs[`L${docsJamiRowIdx}`] = {
      t: 'n',
      v: totalModdaLines,
      f: `SUM(L2:L${docsJamiRowIdx - 1})`,
    };
    wsDocs[`M${docsJamiRowIdx}`] = {
      t: 'n',
      v: totalMttRows,
      f: `SUM(M2:M${docsJamiRowIdx - 1})`,
    };
  }
  wsDocs['!cols'] = [
    { wch: 11 },
    { wch: 11 },
    { wch: 12 },
    { wch: 13 },
    { wch: 24 },
    { wch: 13 },
    { wch: 29 },
    { wch: 17 },
    { wch: 24 },
    { wch: 13 },
    { wch: 11 },
    { wch: 13 },
    { wch: 13 },
  ];
  if (!singleDocMode) {
    XLSX.utils.book_append_sheet(wb, wsDocs, 'Hujjatlar');
  }

  // 2. Sheet: Modda va MTT kesimi (Hierarchical 12-month detail with Modda + MTT rows)
  const detailHeader = [
    'Hujjat №',
    'Sana',
    'G‘azna ID',
    'Daraja',
    'Modda kodi',
    'Xarajat moddasi / MTT',
    ...MONTHS_UZ,
    'Yillik Jami',
  ];
  const detailAoa: (string | number)[][] = [detailHeader];

  const moddaMonthlyTotals = new Array<number>(12).fill(0);
  let moddaGrandTotal = 0;

  for (const doc of docs) {
    const visibleLines = doc.lines.filter((l) => {
      if (targetSheet && l.sheet !== targetSheet) return false;
      if (targetMonth !== null && Math.abs(l.monthlyDeltas[targetMonth] ?? 0) < 0.005) return false;
      return true;
    });

    for (const line of visibleLines) {
      const mVals = MONTHS_UZ.map((_, idx) => round2(line.monthlyDeltas[idx + 1] ?? 0));
      const rowAnnual = round2(mVals.reduce((a, b) => a + b, 0));
      for (let i = 0; i < 12; i++) {
        moddaMonthlyTotals[i] = round2(moddaMonthlyTotals[i] + mVals[i]);
      }
      moddaGrandTotal = round2(moddaGrandTotal + rowAnnual);

      detailAoa.push([
        doc.docNumber || doc.id,
        doc.docOn || '',
        doc.treasBudgetId || '',
        'Modda',
        line.sheet,
        line.title || EXPENSE_CODE_LABELS[line.sheet] || '',
        ...mVals,
        rowAnnual,
      ]);

      if (Array.isArray(line.orgAllocations) && line.orgAllocations.length > 0) {
        for (const org of line.orgAllocations) {
          const orgMVals = MONTHS_UZ.map((_, idx) => round2(org.monthlyDeltas[idx + 1] ?? 0));
          const orgAnnual = round2(orgMVals.reduce((a, b) => a + b, 0));
          detailAoa.push([
            doc.docNumber || doc.id,
            doc.docOn || '',
            doc.treasBudgetId || '',
            'MTT',
            line.sheet,
            `  ↳ ${org.organization}`,
            ...orgMVals,
            orgAnnual,
          ]);
        }
      }
    }
  }

  const detailDataEndRow = detailAoa.length; // 1-indexed last data row
  const detailJamiRow = detailDataEndRow + 1;
  detailAoa.push([
    'Jami (Moddalar)',
    `${year}-yil`,
    '',
    'Jami',
    '',
    'Faqat «Modda» qatorlari yig‘indisi',
    ...moddaMonthlyTotals,
    moddaGrandTotal,
  ]);

  const wsDetail = XLSX.utils.aoa_to_sheet(detailAoa);
  // Live row-level Yillik Jami (Col S = 19, summing G..R = cols 7..18)
  for (let r = 2; r <= detailDataEndRow; r++) {
    wsDetail[`S${r}`] = {
      t: 'n',
      v: detailAoa[r - 1][18] as number,
      f: `SUM(G${r}:R${r})`,
    };
  }
  // Live bottom totals using SUMIF so Modda + MTT rows are never double-counted
  if (detailDataEndRow >= 2) {
    for (let c = 7; c <= 19; c++) {
      const colL = colIndexToLetter(c);
      wsDetail[`${colL}${detailJamiRow}`] = {
        t: 'n',
        v: detailAoa[detailJamiRow - 1][c - 1] as number,
        f: `SUMIF(D2:D${detailDataEndRow},"Modda",${colL}2:${colL}${detailDataEndRow})`,
      };
    }
  }
  wsDetail['!cols'] = [
    { wch: 11 },
    { wch: 12 },
    { wch: 13 },
    { wch: 9 },
    { wch: 13 },
    { wch: 34 },
    ...MONTHS_UZ.map(() => ({ wch: 14 })),
    { wch: 16 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDetail, 'Modda va MTT kesimi');

  // 3. Sheet: Modda yig'ma (Aggregated Expense Code × 12 Months)
  if (!singleDocMode) {
    const agg = aggregateGaznaMatrix(docs, sheetFilter, monthFilter);
    const aggAoa: (string | number)[][] = [
      ['Modda kodi', 'Xarajat moddasi nomi', 'Hujjatlar', ...MONTHS_UZ, 'Yillik Jami'],
    ];
    for (const row of agg.rows) {
      aggAoa.push([
        row.sheet,
        row.title || EXPENSE_CODE_LABELS[row.sheet] || '',
        row.docCount,
        ...MONTHS_UZ.map((_, idx) => round2(row.months[idx + 1] ?? 0)),
        round2(row.annualTotal),
      ]);
    }
    const aggLastDataRow = aggAoa.length;
    const aggJamiRow = aggLastDataRow + 1;
    aggAoa.push([
      'Jami',
      `${agg.rows.length} ta modda`,
      docs.length,
      ...MONTHS_UZ.map((_, idx) => round2(agg.totalsByMonth[idx + 1] ?? 0)),
      round2(agg.grandTotal),
    ]);

    const wsAgg = XLSX.utils.aoa_to_sheet(aggAoa);
    // Live row-level Yillik Jami (Col P = 16, summing D..O = cols 4..15)
    for (let r = 2; r <= aggLastDataRow; r++) {
      wsAgg[`P${r}`] = {
        t: 'n',
        v: aggAoa[r - 1][15] as number,
        f: `SUM(D${r}:O${r})`,
      };
    }
    if (aggLastDataRow >= 2) {
      for (let c = 4; c <= 16; c++) {
        const colL = colIndexToLetter(c);
        wsAgg[`${colL}${aggJamiRow}`] = {
          t: 'n',
          v: aggAoa[aggJamiRow - 1][c - 1] as number,
          f: `SUM(${colL}2:${colL}${aggLastDataRow})`,
        };
      }
    }
    wsAgg['!cols'] = [
      { wch: 13 },
      { wch: 34 },
      { wch: 10 },
      ...MONTHS_UZ.map(() => ({ wch: 14 })),
      { wch: 16 },
    ];
    XLSX.utils.book_append_sheet(wb, wsAgg, "Modda yig'ma");
  }

  // 4. Optional Economist-only Sheet: MTT Smeta solishtirish
  if (comparison && comparison.rows.length > 0) {
    const cmpAoa: (string | number)[][] = [
      [
        'Modda kodi',
        'Xarajat moddasi',
        'Bog‘cha (MTT)',
        'Oy',
        'Reestr (UzASBO)',
        'Excel Smeta (+/-)',
        'Farq (Reestr - Smeta)',
        'Holat',
        'Hujjatlar',
      ],
    ];
    for (const r of comparison.rows) {
      cmpAoa.push([
        r.sheet,
        r.title,
        r.organization,
        r.monthName,
        r.registryDelta,
        r.smetaDelta,
        r.diff,
        getMttStatusLabelUz(r.status),
        r.docRefs.join(', '),
      ]);
    }
    const cmpEndRow = cmpAoa.length;
    const cmpJamiRow = cmpEndRow + 1;
    cmpAoa.push([
      'Jami',
      `Mos: ${comparison.matchedCount} / Farq: ${comparison.mismatchCount}`,
      comparison.affectedBogchaNums.length > 0
        ? `Farq: ${comparison.affectedBogchaNums.map((n) => `${n}-MTT`).join(', ')}`
        : 'Barchasi mos',
      '',
      comparison.totalRegistryDelta,
      comparison.totalSmetaDelta,
      comparison.totalDiff,
      '',
      '',
    ]);

    const wsCmp = XLSX.utils.aoa_to_sheet(cmpAoa);
    // Live row-level Farq formula: G{r} = E{r} - F{r}
    for (let r = 2; r <= cmpEndRow; r++) {
      wsCmp[`G${r}`] = {
        t: 'n',
        v: cmpAoa[r - 1][6] as number,
        f: `E${r}-F${r}`,
      };
    }
    if (cmpEndRow >= 2) {
      for (const colL of ['E', 'F', 'G'] as const) {
        const colIdx = colL === 'E' ? 4 : colL === 'F' ? 5 : 6;
        wsCmp[`${colL}${cmpJamiRow}`] = {
          t: 'n',
          v: cmpAoa[cmpJamiRow - 1][colIdx] as number,
          f: `SUM(${colL}2:${colL}${cmpEndRow})`,
        };
      }
    }
    wsCmp['!cols'] = [
      { wch: 13 },
      { wch: 30 },
      { wch: 18 },
      { wch: 11 },
      { wch: 17 },
      { wch: 18 },
      { wch: 20 },
      { wch: 16 },
      { wch: 24 },
    ];
    XLSX.utils.book_append_sheet(wb, wsCmp, 'MTT Smeta solishtirish');
  }

  const baseBuf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  // Inject <calcPr fullCalcOnLoad="1"/> so Excel recalculates live formulas cleanly on open
  return patchSmetaWorkbookBuffer(baseBuf, [], [], {});
}
