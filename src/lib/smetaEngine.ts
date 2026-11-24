import * as XLSX from 'xlsx';
import {
  ClassificationRule,
  KindergartenInfo,
  MONTHS_UZ,
} from './bogchalar';

export interface PaymentOrderRow {
  id: string;
  bogchaNum: number;
  docNumber: string;
  docOn: string;
  acceptionOn: string;
  monthIdx: number; // 1..12 from acceptionOn (Қабул санаси)
  docSum: number;
  payee: string;
  details: string;
  status: string;
  expenseCode: string | null; // Formatted "42 21 000" or null if unrecognized
  source: 'json' | 'excel';
  multiCodes?: string[];
}

export interface SorovnomaParsed {
  id: string;
  fileName: string;
  bogchaNum: number;
  isAvans: boolean;
  docDate: string;
  periodMonth: number; // 1..12
  targetMonth: number; // 1..12 or 13 (skip)
  values: Array<{
    sheet: string;
    colKey: 'Avans' | 'Oylik' | '47 11 120' | 'Kassa';
    amount: number;
  }>;
  breakdown: {
    nach4111100: number;
    avansDeducted: number;
    code4711120: number;
    code4111230: number;
    code4121100: number;
  };
}

export interface SheetColumnDef {
  col: number; // 1-indexed Excel column
  label: string; // Exact Row 2 header text
  role: 'smeta' | 'plus' | 'minus' | 'delta' | 'avans' | 'oylik' | 'c4711120' | 'kassa' | 'qoldiq' | 'other';
}

export interface SheetMonthCols {
  startCol: number; // 1-indexed first column of month block
  endCol: number; // 1-indexed last column of month block
  columns: SheetColumnDef[]; // Every column inside this month in exact Excel order
  Smeta?: number;
  Plus?: number;
  Minus?: number;
  Delta?: number;
  Kassa?: number; // 1-indexed Excel column
  Avans?: number;
  Oylik?: number;
  '47 11 120'?: number;
  Qoldiq?: number;
}

export interface SmetaSheetLayout {
  sheetName: string;
  rowMap: Record<number, number>; // bogchaNum -> 1-indexed row
  leadingCols: SheetColumnDef[]; // Optional columns before Yanvar (e.g., Yillik Smeta)
  monthCols: Record<number, SheetMonthCols>; // monthIdx (1..12) -> col indices
  jamiRow: number;
  existingValues: Record<string, number>; // `${colKey}:${bogchaNum}:${monthIdx}` -> number
  rawCells: Record<string, number>; // Sparse non-zero values keyed `${bogchaNum}:${col}` (1-indexed col)
  existingQoldiqByMonth: Record<number, number>; // monthIdx -> Jami Qoldiq
}

export interface SmetaWorkbookInfo {
  fileName: string;
  sheetNames: string[];
  hasTemplateSheet1: boolean;
  layouts: Record<string, SmetaSheetLayout>;
}

export interface SmetaChangeEntry {
  sheet: string;
  monthIdx: number;
  monthName: string;
  bogchaNum: number;
  colKey: 'Kassa' | 'Avans' | 'Oylik' | '47 11 120' | 'Delta' | 'Plus' | 'Minus';
  row: number;
  col: number;
  oldVal: number;
  newVal: number;
  delta: number;
}

export interface PastMonthDiff {
  sheet: string;
  monthIdx: number;
  monthName: string;
  bogchaNum: number;
  excelVal: number;
  uzasboVal: number;
  diff: number;
}

export interface Forma2Row {
  code: string; // "42 21 000"
  title: string;
  forma2Budget?: number;
  forma2Financing?: number;
  forma2Contract?: number;
  forma2Kassa: number;
  forma2Qoldiq: number;
  smetaQoldiq: number | null;
  projectedSmetaQoldiq: number | null;
  diff: number | null;
  status: 'match' | 'diff' | 'missing_sheet';
}

const MONTH_NAME_TO_IDX: Record<string, number> = Object.fromEntries(
  MONTHS_UZ.map((m, i) => [m.toLowerCase(), i + 1])
);

const RU_MONTHS: Record<string, number> = {
  январ: 1,
  феврал: 2,
  март: 3,
  апрел: 4,
  май: 5,
  мая: 5,
  июн: 6,
  июл: 7,
  август: 8,
  сентябр: 9,
  октябр: 10,
  ноябр: 11,
  декабр: 12,
  yanvar: 1,
  fevral: 2,
  mart: 3,
  aprel: 4,
  may: 5,
  iyun: 6,
  iyul: 7,
  avgust: 8,
  sentyabr: 9,
  oktyabr: 10,
  noyabr: 11,
  dekabr: 12,
};

const PAID_STATUSES = new Set(["to'langan", "o'tkazilgan", 'оплачен', 'проведен']);

export function normStr(val: unknown): string {
  if (val === null || val === undefined) return '';
  let s = String(val).trim().toLowerCase();
  s = s.replace(/[‘’`ʻʼ]/g, "'");
  return s.replace(/\s+/g, ' ');
}

export function parseNumber(val: unknown): number {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  let s = String(val).replace(/\u00a0/g, '').replace(/\s+/g, '').trim();
  if (!s || s === '-') return 0;
  if (s.includes(',') && s.includes('.')) {
    s = s.replace(/,/g, '');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

export function parseDateParts(val: unknown): { day: number; month: number; year: number } | null {
  if (val === null || val === undefined || val === '') return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return { day: val.getDate(), month: val.getMonth() + 1, year: val.getFullYear() };
  }
  if (typeof val === 'number' && val > 25000 && val < 70000) {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed && parsed.m >= 1 && parsed.m <= 12) {
      return { day: parsed.d, month: parsed.m, year: parsed.y };
    }
  }
  const s = String(val).trim();
  if (!s) return null;

  // DD.MM.YYYY
  let m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (m) {
    const day = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    const year = parseInt(m[3], 10);
    return month >= 1 && month <= 12 ? { day, month, year } : null;
  }
  // YYYY-MM-DD
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) {
    const year = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    const day = parseInt(m[3], 10);
    return month >= 1 && month <= 12 ? { day, month, year } : null;
  }
  // M/D/YYYY (UzASBO Excel export format e.g. 2/2/2026 or 3/31/2026)
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) {
    const first = parseInt(m[1], 10);
    const second = parseInt(m[2], 10);
    const year = parseInt(m[3], 10);
    if (first > 12 && second <= 12) return { day: first, month: second, year };
    return first >= 1 && first <= 12 ? { day: second, month: first, year } : null;
  }
  return null;
}

export function parseDateMonth(val: unknown): number | null {
  return parseDateParts(val)?.month ?? null;
}

export interface RawSorovnomaListRow {
  id: number | string;
  docNumber?: string;
  docOn?: string;
  monthOn?: string;
  requestReceivingCashTypeName?: string;
  docSum?: number;
}

/**
 * Filters full-year RequestReceivingCash/GetList rows for a target budget month (1..12)
 * using the economist's exact 20th-day rule:
 * - Avans -> belongs to its own month (monthOn or docOn month == targetMonth)
 * - Oylik -> belongs to the next month if sent on/after the 20th or for (targetMonth - 1),
 *            or to targetMonth if sent before the 20th of targetMonth.
 */
export function selectSorovnomaRowsForMonth(
  rows: RawSorovnomaListRow[],
  targetMonth: number | 'all',
  decPolicy: 'Dekabr' | 'Skip' = 'Dekabr'
): RawSorovnomaListRow[] {
  if (targetMonth === 'all') return rows;

  return rows.filter((r) => {
    const typeNorm = normStr(r.requestReceivingCashTypeName);
    const isAvans = typeNorm.includes('аванс') || typeNorm.includes('avans');
    const mParts = parseDateParts(r.monthOn);
    const dParts = parseDateParts(r.docOn);

    if (isAvans) {
      const m = mParts?.month ?? dParts?.month;
      return m === targetMonth;
    }

    // Oylik (Ish haqi)
    if (mParts) {
      if (mParts.month < 12) {
        return mParts.month + 1 === targetMonth;
      }
      // December salary
      return targetMonth === 12 && decPolicy === 'Dekabr';
    }

    if (dParts) {
      // Sent on or after day 20 -> goes to next month (except Dec if Dekabr policy)
      if (dParts.day >= 20) {
        const computedTarget = dParts.month < 12 ? dParts.month + 1 : decPolicy === 'Dekabr' ? 12 : 13;
        return computedTarget === targetMonth;
      }
      // Sent before day 20 -> goes to same month
      return dParts.month === targetMonth;
    }

    return false;
  });
}

export function codeToSheetName(code: string): string {
  const digits = String(code || '').replace(/\D/g, '');
  if (digits.length === 7) {
    return `${digits.slice(0, 2)} ${digits.slice(2, 4)} ${digits.slice(4)}`;
  }
  return String(code || '').trim();
}

export function formatMoney(amount: number): string {
  const rounded = Math.round(amount * 100) / 100;
  const isWhole = Math.abs(rounded - Math.round(rounded)) < 0.005;
  const fixed = isWhole ? Math.round(rounded).toString() : rounded.toFixed(2);
  const [intPart, decPart] = fixed.split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return decPart ? `${formattedInt}.${decPart}` : formattedInt;
}

export function colIndexToLetter(col: number): string {
  let temp = col;
  let letter = '';
  while (temp > 0) {
    const rem = (temp - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    temp = Math.floor((temp - 1) / 26);
  }
  return letter;
}

export function classifyPayment(
  payee: string,
  details: string,
  rules: ClassificationRule[]
): string | null {
  const p = normStr(payee);
  const d = normStr(details);
  for (const rule of rules) {
    const kw = normStr(rule.keyword);
    if (!kw) continue;
    if (rule.field === 'payee' && p.includes(kw)) return rule.expenseCode;
    if (rule.field === 'details' && d.includes(kw)) return rule.expenseCode;
    if (rule.field === 'both' && (p.includes(kw) || d.includes(kw))) return rule.expenseCode;
  }
  return null;
}

export function buildAccountMaps(
  bogchalar: KindergartenInfo[],
  extraAccToNum?: Record<string, number>
) {
  const accToNum: Record<string, number> = {};
  const innToNum: Record<string, number> = {};
  for (const b of bogchalar) {
    accToNum[b.acc22.replace(/\D/g, '')] = b.num;
    accToNum[b.acc10.replace(/\D/g, '')] = b.num;
    innToNum[b.inn.replace(/\D/g, '')] = b.num;
  }
  if (extraAccToNum) {
    for (const [acc, num] of Object.entries(extraAccToNum)) {
      const digits = acc.replace(/\D/g, '');
      if (digits && Number.isFinite(num)) accToNum[digits] = num;
    }
  }
  return { accToNum, innToNum };
}

export function parsePaymentOrdersJsonPayload(
  fileName: string,
  rawJson: unknown,
  bogchalar: KindergartenInfo[],
  rules: ClassificationRule[],
  extraAccToNum?: Record<string, number>
): { records: PaymentOrderRow[]; warnings: string[] } {
  const records: PaymentOrderRow[] = [];
  const warnings: string[] = [];
  const { accToNum, innToNum } = buildAccountMaps(bogchalar, extraAccToNum);

  // Supports either:
  // 1) Bundle format: { kindergartens: { "1": [...rows], "5": [...rows] } }
  // 2) Single kindergarten array: [...rows] where fileName is "1.json" or row has organizationInn/payerSettlementAccount
  const batches: Array<{ defaultNum: number | null; rows: Record<string, unknown>[] }> = [];

  if (rawJson && typeof rawJson === 'object' && !Array.isArray(rawJson)) {
    const obj = rawJson as Record<string, unknown>;
    if (obj.kindergartens && typeof obj.kindergartens === 'object') {
      for (const [k, v] of Object.entries(obj.kindergartens as Record<string, unknown>)) {
        if (Array.isArray(v)) {
          const n = parseInt(k, 10);
          batches.push({ defaultNum: Number.isFinite(n) ? n : null, rows: v as Record<string, unknown>[] });
        }
      }
    } else if (Array.isArray(obj.rows)) {
      const m = fileName.match(/(\d+)/);
      batches.push({ defaultNum: m ? parseInt(m[1], 10) : null, rows: obj.rows as Record<string, unknown>[] });
    }
  } else if (Array.isArray(rawJson)) {
    const m = fileName.match(/^(\d+)/);
    batches.push({ defaultNum: m ? parseInt(m[1], 10) : null, rows: rawJson as Record<string, unknown>[] });
  }

  for (const batch of batches) {
    batch.rows.forEach((r, idx) => {
      const status = String(r.status || '').trim();
      if (!PAID_STATUSES.has(normStr(status))) return;

      const acceptionOn = String(r.acceptionOn || '').trim();
      const monthIdx = parseDateMonth(acceptionOn);
      if (!monthIdx) return;

      let bogchaNum = batch.defaultNum;
      const payerAcc = String(r.payerSettlementAccount || '').replace(/\D/g, '');
      const orgInn = String(r.organizationInn || '').replace(/\D/g, '');
      if (payerAcc && accToNum[payerAcc]) bogchaNum = accToNum[payerAcc];
      else if (orgInn && innToNum[orgInn]) bogchaNum = innToNum[orgInn];
      if (!bogchaNum) return;

      const codesArr = Array.isArray(r.itemOfExpenseCodes)
        ? (r.itemOfExpenseCodes as unknown[]).map((x) => String(x || '').trim()).filter(Boolean)
        : [];
      const uniqueCodes = Array.from(new Set(codesArr));
      let code = String(r.itemOfExpenseCode || '').trim();
      if (!code && uniqueCodes.length > 0) code = uniqueCodes[0];

      const docSum = parseNumber(r.docSum);
      const docNumber = String(r.docNumber || '').trim();
      const payee = String(r.payee || '').trim();
      const details = String(r.details || '').trim();

      if (uniqueCodes.length > 1) {
        warnings.push(
          `${bogchaNum}-MTT, hujjat №${docNumber} (${acceptionOn}): 1 ta hujjatda bir nechta modda mavjud (${uniqueCodes.join(', ')}), summa ${formatMoney(docSum)} so‘m`
        );
      }

      const expenseCode = code
        ? codeToSheetName(code)
        : classifyPayment(payee, details, rules);

      records.push({
        id: `json-${bogchaNum}-${r.id ?? idx}-${docNumber}`,
        bogchaNum,
        docNumber,
        docOn: String(r.docOn || ''),
        acceptionOn,
        monthIdx,
        docSum,
        payee,
        details,
        status,
        expenseCode,
        source: 'json',
        multiCodes: uniqueCodes.length > 1 ? uniqueCodes : undefined,
      });
    });
  }

  return { records, warnings };
}

export function parsePaymentOrdersExcel(
  fileName: string,
  buffer: ArrayBuffer,
  bogchalar: KindergartenInfo[],
  rules: ClassificationRule[],
  extraAccToNum?: Record<string, number>
): { records: PaymentOrderRow[]; warnings: string[] } {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false });
  const records: PaymentOrderRow[] = [];
  const warnings: string[] = [];
  const { accToNum } = buildAccountMaps(bogchalar, extraAccToNum);

  const fileNumMatch = fileName.match(/^(\d+)\./);
  const fallbackNum = fileNumMatch ? parseInt(fileNumMatch[1], 10) : null;

  const sheetName = wb.SheetNames.find((n) => n.toLowerCase().includes('лист2')) || wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];
  if (!ws) return { records, warnings };

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true });
  if (matrix.length < 2) return { records, warnings };

  // Find header row dynamically
  let headerRowIdx = 0;
  let colDocNum = 1;
  let colDocOn = 2;
  let colSum = 3;
  let colAcc = 4;
  let colPayee = 5;
  let colDetails = 7;
  let colAccept = 8;
  let colStatus = 9;
  let colExpense = -1;

  for (let r = 0; r < Math.min(10, matrix.length); r++) {
    const row = matrix[r] || [];
    const normalized = row.map((cell) => normStr(cell));
    const hasAccept = normalized.some((t) => t.includes('қабул') || t.includes('qabul') || t.includes('принят'));
    const hasSum = normalized.some((t) => t.includes('сумма') || t.includes('summa'));
    if (hasAccept || hasSum) {
      headerRowIdx = r;
      normalized.forEach((h, c) => {
        if (h.includes('рақам') || h.includes('raqam') || h.includes('номер')) colDocNum = c;
        else if (h === 'сана' || h === 'sana' || h === 'дата') colDocOn = c;
        else if (h.includes('сумма') || h.includes('summa')) colSum = c;
        else if (h.includes('ҳисоб') || h.includes('hisob') || h.includes('счет')) colAcc = c;
        else if (h.includes('контрагент') || h.includes('kontragent') || h.includes('получат')) colPayee = c;
        else if (h.includes('изоҳ') || h.includes('izoh') || h.includes('назначен') || h.includes('тафсил')) colDetails = c;
        else if (h.includes('қабул') || h.includes('qabul')) colAccept = c;
        else if (h === 'ҳолати' || h === 'holati' || h === 'статус') colStatus = c;
        else if (h.includes('модда') || h.includes('modda') || h.includes('статья')) colExpense = c;
      });
      break;
    }
  }

  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!row || row.length === 0) continue;
    const status = String(row[colStatus] ?? '').trim();
    if (!PAID_STATUSES.has(normStr(status))) continue;

    const rawAccept = row[colAccept];
    const monthIdx = parseDateMonth(rawAccept);
    if (!monthIdx) continue;

    const accDigits = String(row[colAcc] ?? '').replace(/\D/g, '');
    const bogchaNum = (accDigits && accToNum[accDigits]) || fallbackNum;
    if (!bogchaNum) continue;

    const docSum = parseNumber(row[colSum]);
    if (docSum === 0) continue;

    const payee = String(row[colPayee] ?? '').trim();
    const details = String(row[colDetails] ?? '').trim();
    const rawExp = colExpense >= 0 ? String(row[colExpense] ?? '').trim() : '';
    const expenseCode = rawExp
      ? codeToSheetName(rawExp)
      : classifyPayment(payee, details, rules);

    records.push({
      id: `xlsx-${fileName}-${r}`,
      bogchaNum,
      docNumber: String(row[colDocNum] ?? '').trim(),
      docOn: String(row[colDocOn] ?? '').trim(),
      acceptionOn: String(rawAccept ?? '').trim(),
      monthIdx,
      docSum,
      payee,
      details,
      status,
      expenseCode,
      source: 'excel',
    });
  }

  return { records, warnings };
}

export function parseSorovnomaWorkbook(
  fileName: string,
  buffer: ArrayBuffer,
  bogchalar: KindergartenInfo[],
  decPolicy: 'Dekabr' | 'Skip' = 'Dekabr'
): SorovnomaParsed | null {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false });
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws) return null;

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true });
  const { accToNum } = buildAccountMaps(bogchalar);

  let bogchaNum: number | null = null;
  let docDate = '';
  let periodMonth: number | null = null;

  // 1. Scan top 16 rows for kindergarten number, treasury account, docDate, periodMonth
  for (let r = 0; r < Math.min(16, matrix.length); r++) {
    const row = matrix[r] || [];
    for (let c = 0; c < Math.min(18, row.length); c++) {
      const val = row[c];
      if (val === null || val === undefined || val === '') continue;
      const sv = String(val).trim();
      const digits = sv.replace(/\D/g, '');
      if (digits && accToNum[digits]) {
        bogchaNum = accToNum[digits];
      }
      if (bogchaNum === null) {
        const m = sv.toLowerCase().match(/^(\d+)\s*-\s*(?:сон|mtt|мтм|мтт)/);
        if (m) bogchaNum = parseInt(m[1], 10);
      }
      if (!docDate && /^\d{2}\.\d{2}\.\d{4}$/.test(sv)) {
        docDate = sv;
      }
      const low = sv.toLowerCase();
      if (low.includes('за ') || low.includes('месяц') || low.includes('oy')) {
        for (const [kw, idx] of Object.entries(RU_MONTHS)) {
          if (low.includes(kw)) {
            periodMonth = idx;
            break;
          }
        }
      }
    }
  }

  if (bogchaNum === null) {
    const fm = fileName.match(/^(\d+)_/);
    if (fm) bogchaNum = parseInt(fm[1], 10);
  }
  if (bogchaNum === null) return null;

  // 2. Locate table header row ("Код экономической классификации")
  let headerRow = -1;
  for (let r = 8; r < Math.min(25, matrix.length); r++) {
    const rowTxt = (matrix[r] || []).map(normStr).join(' ');
    if (rowTxt.includes('код экономи') || rowTxt.includes('iqtisodiy tasnif')) {
      headerRow = r;
      break;
    }
  }
  if (headerRow < 0) return null;

  // Find column numbering row ("1", "2", "3"...)
  let numRow = headerRow + 2;
  for (let r = headerRow + 1; r < Math.min(headerRow + 5, matrix.length); r++) {
    const row = matrix[r] || [];
    if (String(row[0] ?? '').trim() === '1' && String(row[1] ?? '').trim() === '2') {
      numRow = r;
      break;
    }
  }

  // Build column map across headerRow..numRow-1
  let maxCols = 0;
  for (let r = headerRow; r <= numRow; r++) {
    maxCols = Math.max(maxCols, (matrix[r] || []).length);
  }

  let colCode = 1;
  let colNach = -1;
  let colAvans = -1;
  let colOtch = -1;
  let hasUderj = false;

  for (let c = 0; c < maxCols; c++) {
    const parts: string[] = [];
    for (let r = headerRow; r < numRow; r++) {
      parts.push(normStr((matrix[r] || [])[c]));
    }
    const joined = parts.join(' ').trim();
    const last = parts[parts.length - 1] || '';

    if (joined.includes('код экономи') || joined.includes('iqtisodiy tasnif')) {
      colCode = c;
    }
    if (joined.includes('удерж')) {
      hasUderj = true;
    }
    if (
      colNach < 0 &&
      (last === 'всего' || joined.includes('начисленная')) &&
      !joined.includes('удерж') &&
      !joined.includes('выдач') &&
      !joined.includes('отчислен')
    ) {
      colNach = c;
    }
    if (last === 'аванс' || joined === 'аванс' || last === 'avans') {
      colAvans = c;
    }
    if (joined.includes('отчислен') || joined.includes('25%')) {
      colOtch = c;
    }
  }

  if (colNach < 0) colNach = 2; // Standard column C (0-indexed 2)

  const byCode: Record<string, { nach: number; avans: number; otch: number }> = {};
  for (let r = numRow + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const c0 = normStr(row[0]);
    if (c0.includes('всего') || c0.includes('примечан') || c0.includes('жами')) break;
    const rawCode = String(row[colCode] ?? '').replace(/\D/g, '');
    if (!rawCode) continue;
    byCode[rawCode] = {
      nach: parseNumber(row[colNach]),
      avans: colAvans >= 0 ? parseNumber(row[colAvans]) : 0,
      otch: colOtch >= 0 ? parseNumber(row[colOtch]) : 0,
    };
  }

  const isAvans = !hasUderj && (!byCode['4121100'] || byCode['4121100'].otch === 0);
  const docParts = parseDateParts(docDate);

  let targetMonth: number;
  if (periodMonth !== null) {
    if (isAvans) {
      targetMonth = periodMonth;
    } else if (periodMonth < 12) {
      targetMonth = periodMonth + 1;
    } else {
      targetMonth = decPolicy === 'Dekabr' ? 12 : 13;
    }
  } else if (docParts) {
    periodMonth = docParts.month;
    if (isAvans) {
      targetMonth = docParts.month;
    } else if (docParts.day >= 20) {
      targetMonth = docParts.month < 12 ? docParts.month + 1 : decPolicy === 'Dekabr' ? 12 : 13;
    } else {
      targetMonth = docParts.month;
    }
  } else {
    periodMonth = 1;
    targetMonth = 1;
  }

  const values: SorovnomaParsed['values'] = [];
  const nach4111100 = byCode['4111100']?.nach ?? 0;
  const avansDeducted = byCode['4111100']?.avans ?? 0;
  const code4711120 = byCode['4711120']?.nach ?? 0;
  const code4111230 = byCode['4111230']?.nach ?? 0;
  const code4121100 = byCode['4121100']?.otch ?? 0;

  if (isAvans) {
    if (nach4111100 > 0) {
      values.push({ sheet: '41 11 100', colKey: 'Avans', amount: nach4111100 });
    }
  } else {
    if (byCode['4111100']) {
      values.push({
        sheet: '41 11 100',
        colKey: 'Oylik',
        amount: Math.round((nach4111100 - avansDeducted) * 100) / 100,
      });
    }
    if (code4711120 > 0) {
      values.push({ sheet: '41 11 100', colKey: '47 11 120', amount: code4711120 });
    }
    if (code4111230 > 0) {
      values.push({ sheet: '41 11 230', colKey: 'Kassa', amount: code4111230 });
    }
    if (code4121100 > 0) {
      values.push({ sheet: '41 21 100', colKey: 'Kassa', amount: code4121100 });
    }
  }

  return {
    id: `req-${bogchaNum}-${isAvans ? 'avans' : 'oylik'}-${periodMonth}-${fileName}`,
    fileName,
    bogchaNum,
    isAvans,
    docDate,
    periodMonth,
    targetMonth,
    values,
    breakdown: {
      nach4111100,
      avansDeducted,
      code4711120,
      code4111230,
      code4121100,
    },
  };
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Extracts and parses embedded base64 So'rovnoma Excel files from a unified F12 JSON bundle
 * (`sorovnomaFiles: [{ fileName, base64, bogchaNum }]`).
 */
export function extractEmbeddedSorovnomalarFromJson(
  rawJson: unknown,
  bogchalar: KindergartenInfo[],
  decPolicy: 'Dekabr' | 'Skip' = 'Dekabr'
): SorovnomaParsed[] {
  if (!rawJson || typeof rawJson !== 'object' || Array.isArray(rawJson)) return [];
  const obj = rawJson as Record<string, unknown>;
  if (!Array.isArray(obj.sorovnomaFiles)) return [];

  const results: SorovnomaParsed[] = [];
  for (const item of obj.sorovnomaFiles as Array<Record<string, unknown>>) {
    const b64 = typeof item.base64 === 'string' ? item.base64 : '';
    const fileName = typeof item.fileName === 'string' ? item.fileName : `${item.bogchaNum || 0}_sorovnoma.xlsx`;
    if (!b64) continue;
    try {
      const buf = base64ToArrayBuffer(b64);
      const parsed = parseSorovnomaWorkbook(fileName, buf, bogchalar, decPolicy);
      if (parsed) results.push(parsed);
    } catch {
      // Skip corrupted embedded file
    }
  }
  return results;
}

export function inspectSmetaWorkbook(fileName: string, buffer: ArrayBuffer): SmetaWorkbookInfo {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false });
  const layouts: Record<string, SmetaSheetLayout> = {};

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true });
    if (matrix.length < 3) continue;

    const rowMap: Record<number, number> = {};
    let jamiRow = 35;

    for (let r = 2; r < Math.min(45, matrix.length); r++) {
      const v0 = (matrix[r] || [])[0];
      if (v0 === null || v0 === undefined) continue;
      if (typeof v0 === 'number' && v0 >= 1 && v0 <= 35 && Number.isInteger(v0)) {
        rowMap[v0] = r + 1; // 1-indexed Excel row
      } else if (typeof v0 === 'string') {
        const trimmed = v0.trim();
        if (/^\d+$/.test(trimmed)) {
          const n = parseInt(trimmed, 10);
          if (n >= 1 && n <= 35) rowMap[n] = r + 1;
        } else if (normStr(trimmed) === 'jami') {
          jamiRow = r + 1;
        }
      }
    }

    // Detect month headers in row 0 (Excel Row 1)
    const row1 = matrix[0] || [];
    const row2 = matrix[1] || [];
    const maxCols = Math.max(row1.length, row2.length);
    const monthStarts: Array<{ monthIdx: number; startCol: number }> = [];

    for (let c = 1; c < maxCols; c++) {
      const mName = normStr(row1[c]);
      if (MONTH_NAME_TO_IDX[mName]) {
        monthStarts.push({ monthIdx: MONTH_NAME_TO_IDX[mName], startCol: c + 1 }); // 1-indexed
      }
    }

    // Capture any leading columns between Col 1 (MTT №) and the first month (e.g., Yillik Smeta)
    const leadingCols: SheetColumnDef[] = [];
    const firstMonthStart = monthStarts[0]?.startCol ?? 2;
    for (let c = 2; c < firstMonthStart; c++) {
      const label = String(row2[c - 1] ?? row1[c - 1] ?? '').trim();
      if (!label) continue;
      const h = normStr(label);
      const role: SheetColumnDef['role'] =
        h.includes('smeta') || h.includes('reja') ? 'smeta' : 'other';
      leadingCols.push({ col: c, label, role });
    }

    const monthCols: Record<number, SheetMonthCols> = {};
    for (let i = 0; i < monthStarts.length; i++) {
      const { monthIdx, startCol } = monthStarts[i];
      const endCol = i + 1 < monthStarts.length ? monthStarts[i + 1].startCol - 1 : maxCols;
      const cols: SheetMonthCols = { startCol, endCol, columns: [] };
      for (let c = startCol; c <= endCol; c++) {
        const rawLabel = String(row2[c - 1] ?? '').trim();
        const h2 = normStr(rawLabel);
        let role: SheetColumnDef['role'] = 'other';

        if ((h2 === 'smeta' || h2 === 'reja' || h2.includes('smeta')) && !cols.Smeta) {
          cols.Smeta = c;
          role = 'smeta';
        } else if (h2 === '+/-' || h2.includes("o'zgarish") || h2.includes('ozgarish')) {
          cols.Delta = c;
          role = 'delta';
        } else if (h2 === '+') {
          cols.Plus = c;
          role = 'plus';
        } else if (h2 === '-') {
          cols.Minus = c;
          role = 'minus';
        } else if (h2 === 'kassa' && !cols.Kassa) {
          cols.Kassa = c;
          role = 'kassa';
        } else if (h2 === 'avans' && !cols.Avans) {
          cols.Avans = c;
          role = 'avans';
        } else if (h2 === '47 11 120') {
          cols['47 11 120'] = c;
          role = 'c4711120';
        } else if (h2.includes('41 11 100') && !cols.Oylik) {
          cols.Oylik = c;
          role = 'oylik';
        } else if (h2 === 'qoldiq') {
          cols.Qoldiq = c;
          role = 'qoldiq';
        }

        if (rawLabel || role !== 'other') {
          cols.columns.push({
            col: c,
            label: rawLabel || colIndexToLetter(c),
            role,
          });
        }
      }
      monthCols[monthIdx] = cols;
    }

    // Extract existing cell values, sparse rawCells for ALL Excel columns, and Jami Qoldiq
    const existingValues: Record<string, number> = {};
    const rawCells: Record<string, number> = {};
    const existingQoldiqByMonth: Record<number, number> = {};

    for (const [bStr, rNum] of Object.entries(rowMap)) {
      const rowArr = matrix[rNum - 1] || [];
      for (const lc of leadingCols) {
        const val = parseNumber(rowArr[lc.col - 1]);
        if (val !== 0) rawCells[`${bStr}:${lc.col}`] = val;
      }
    }

    for (const [mStr, cols] of Object.entries(monthCols)) {
      const mIdx = Number(mStr);
      if (cols.Qoldiq) {
        const jRowArr = matrix[jamiRow - 1] || [];
        existingQoldiqByMonth[mIdx] = parseNumber(jRowArr[cols.Qoldiq - 1]);
      }
      for (const [bStr, rNum] of Object.entries(rowMap)) {
        const rowArr = matrix[rNum - 1] || [];
        for (const colDef of cols.columns) {
          const val = parseNumber(rowArr[colDef.col - 1]);
          if (val !== 0) rawCells[`${bStr}:${colDef.col}`] = val;
        }
        (['Smeta', 'Plus', 'Minus', 'Delta', 'Kassa', 'Avans', 'Oylik', '47 11 120', 'Qoldiq'] as const).forEach((key) => {
          const colIdx = cols[key];
          if (colIdx) {
            existingValues[`${key}:${bStr}:${mIdx}`] = parseNumber(rowArr[colIdx - 1]);
          }
        });
      }
    }

    layouts[sheetName] = {
      sheetName,
      rowMap,
      leadingCols,
      monthCols,
      jamiRow,
      existingValues,
      rawCells,
      existingQoldiqByMonth,
    };
  }

  return {
    fileName,
    sheetNames: wb.SheetNames,
    hasTemplateSheet1: wb.SheetNames.includes('1'),
    layouts,
  };
}

export function computeSmetaUpdate(
  smetaInfo: SmetaWorkbookInfo,
  targetMonths: number[],
  paymentRecords: PaymentOrderRow[],
  sorovnomalar: SorovnomaParsed[],
  manualAssignments: Record<string, string>,
  createMissingSheets: boolean
): {
  changes: SmetaChangeEntry[];
  pastDiffs: PastMonthDiff[];
  sheetsToCreate: string[];
  totalNewCash: number;
  unrecognizedCount: number;
} {
  // 1. Aggregate Group IV payments by (sheet, bogchaNum, monthIdx)
  const payTotals = new Map<string, number>();
  const neededSheets = new Set<string>();
  let unrecognizedCount = 0;

  for (const r of paymentRecords) {
    const code = manualAssignments[r.id] || r.expenseCode;
    if (!code) {
      unrecognizedCount += 1;
      continue;
    }
    neededSheets.add(code);
    const key = `${code}|${r.bogchaNum}|${r.monthIdx}`;
    payTotals.set(key, (payTotals.get(key) || 0) + r.docSum);
  }

  // 2. Aggregate Sorovnoma salary records
  const salaryTotals = new Map<string, number>();
  for (const s of sorovnomalar) {
    if (!targetMonths.includes(s.targetMonth)) continue;
    for (const v of s.values) {
      neededSheets.add(v.sheet);
      const key = `${v.sheet}|${v.colKey}|${s.bogchaNum}|${s.targetMonth}`;
      salaryTotals.set(key, (salaryTotals.get(key) || 0) + v.amount);
    }
  }

  // 3. Identify new sheets to clone from template "1"
  const sheetsToCreate: string[] = [];
  const effectiveLayouts: Record<string, SmetaSheetLayout> = { ...smetaInfo.layouts };
  const templateLayout = smetaInfo.layouts['1'];

  if (createMissingSheets && templateLayout) {
    for (const sh of Array.from(neededSheets).sort()) {
      if (!effectiveLayouts[sh] && /^\d{2}\s\d{2}\s\d{3}$/.test(sh)) {
        sheetsToCreate.push(sh);
        effectiveLayouts[sh] = {
          ...templateLayout,
          sheetName: sh,
          existingValues: {},
          existingQoldiqByMonth: {},
        };
      }
    }
  }

  const changes: SmetaChangeEntry[] = [];

  // Apply Group IV cash changes for targetMonths
  for (const [key, rawSum] of payTotals.entries()) {
    const [sheet, bStr, mStr] = key.split('|');
    const bogchaNum = Number(bStr);
    const monthIdx = Number(mStr);
    if (!targetMonths.includes(monthIdx)) continue;
    const layout = effectiveLayouts[sheet];
    if (!layout) continue;
    const row = layout.rowMap[bogchaNum];
    const col = layout.monthCols[monthIdx]?.Kassa;
    if (!row || !col) continue;

    const newVal = Math.round(rawSum * 100) / 100;
    const oldVal = layout.existingValues[`Kassa:${bogchaNum}:${monthIdx}`] ?? 0;
    changes.push({
      sheet,
      monthIdx,
      monthName: MONTHS_UZ[monthIdx - 1],
      bogchaNum,
      colKey: 'Kassa',
      row,
      col,
      oldVal,
      newVal,
      delta: Math.round((newVal - oldVal) * 100) / 100,
    });
  }

  // Apply Salary changes for targetMonths
  for (const [key, rawSum] of salaryTotals.entries()) {
    const [sheet, colKey, bStr, mStr] = key.split('|') as [
      string,
      'Avans' | 'Oylik' | '47 11 120' | 'Kassa',
      string,
      string,
    ];
    const bogchaNum = Number(bStr);
    const monthIdx = Number(mStr);
    const layout = effectiveLayouts[sheet];
    if (!layout) continue;
    const row = layout.rowMap[bogchaNum];
    const col = layout.monthCols[monthIdx]?.[colKey];
    if (!row || !col) continue;

    const newVal = Math.round(rawSum * 100) / 100;
    const oldVal = layout.existingValues[`${colKey}:${bogchaNum}:${monthIdx}`] ?? 0;
    changes.push({
      sheet,
      monthIdx,
      monthName: MONTHS_UZ[monthIdx - 1],
      bogchaNum,
      colKey,
      row,
      col,
      oldVal,
      newVal,
      delta: Math.round((newVal - oldVal) * 100) / 100,
    });
  }

  changes.sort((a, b) =>
    a.sheet.localeCompare(b.sheet) || a.monthIdx - b.monthIdx || a.bogchaNum - b.bogchaNum
  );

  // 4. Audit past months (1 .. min(targetMonths) - 1) for canceled/shifted payments
  const pastDiffs: PastMonthDiff[] = [];
  if (targetMonths.length > 0 && paymentRecords.length > 0) {
    const minTarget = Math.min(...targetMonths);
    const coveredBogchalar = new Set(paymentRecords.map((r) => r.bogchaNum));

    for (const sheet of smetaInfo.sheetNames) {
      if (!/^\d{2}\s\d{2}\s\d{3}$/.test(sheet) || sheet.startsWith('41 ')) continue;
      const layout = smetaInfo.layouts[sheet];
      if (!layout) continue;
      for (let mIdx = 1; mIdx < minTarget; mIdx++) {
        if (!layout.monthCols[mIdx]?.Kassa) continue;
        for (const bStr of Object.keys(layout.rowMap)) {
          const bNum = Number(bStr);
          if (!coveredBogchalar.has(bNum)) continue;
          const excelVal = Math.round((layout.existingValues[`Kassa:${bNum}:${mIdx}`] ?? 0) * 100) / 100;
          const uzasboVal = Math.round((payTotals.get(`${sheet}|${bNum}|${mIdx}`) ?? 0) * 100) / 100;
          if (Math.abs(excelVal - uzasboVal) > 1.0) {
            pastDiffs.push({
              sheet,
              monthIdx: mIdx,
              monthName: MONTHS_UZ[mIdx - 1],
              bogchaNum: bNum,
              excelVal,
              uzasboVal,
              diff: Math.round((uzasboVal - excelVal) * 100) / 100,
            });
          }
        }
      }
    }
  }

  const totalNewCash = Math.round(changes.reduce((acc, c) => acc + c.newVal, 0) * 100) / 100;

  return {
    changes,
    pastDiffs,
    sheetsToCreate,
    totalNewCash,
    unrecognizedCount,
  };
}

export function getChangeQoldiqImpact(ch: Pick<SmetaChangeEntry, 'colKey' | 'delta'>): number {
  if (ch.colKey === 'Delta' || ch.colKey === 'Plus') {
    return ch.delta;
  }
  // Kassa, Avans, Oylik, 47 11 120, and Minus column all reduce Qoldiq when increased
  return -ch.delta;
}

function isBudgetChangeCol(colKey: SmetaChangeEntry['colKey']): boolean {
  return colKey === 'Delta' || colKey === 'Plus' || colKey === 'Minus';
}

function buildPendingQoldiqImpactBySheet(
  pendingChanges: SmetaChangeEntry[],
  checkMonth: number
): Map<string, number> {
  const impactBySheet = new Map<string, number>();
  for (const ch of pendingChanges) {
    if (ch.monthIdx <= checkMonth) {
      impactBySheet.set(
        ch.sheet,
        (impactBySheet.get(ch.sheet) || 0) + getChangeQoldiqImpact(ch)
      );
    }
  }
  return impactBySheet;
}

function isHierarchyParentCode(code7: string, allCodes: Set<string>): boolean {
  if (code7.endsWith('0000')) return true;
  // Determine significant prefix before trailing zeros (e.g. 4252100 -> "42521", 4232000 -> "4232")
  const trimmed = code7.replace(/0+$/, '');
  if (trimmed.length >= 7 || trimmed.length < 3) return false;
  for (const other of allCodes) {
    if (other !== code7 && other.startsWith(trimmed)) {
      return true;
    }
  }
  return false;
}

function reconcileForma2Item(
  item: {
    sheetCode: string;
    title: string;
    forma2Budget?: number;
    forma2Financing?: number;
    forma2Contract?: number;
    forma2Kassa: number;
    forma2Qoldiq: number;
  },
  smetaInfo: SmetaWorkbookInfo | null,
  checkMonth: number,
  impactBySheet: Map<string, number>
): Forma2Row {
  let smetaQoldiq: number | null = null;
  let projectedSmetaQoldiq: number | null = null;
  let diff: number | null = null;
  let status: Forma2Row['status'] = 'missing_sheet';

  if (smetaInfo && smetaInfo.layouts[item.sheetCode]) {
    const rawQoldiq = smetaInfo.layouts[item.sheetCode].existingQoldiqByMonth[checkMonth];
    if (rawQoldiq !== undefined) {
      smetaQoldiq = Math.round(rawQoldiq * 100) / 100;
      const qoldiqImpact = impactBySheet.get(item.sheetCode) || 0;
      projectedSmetaQoldiq = Math.round((smetaQoldiq + qoldiqImpact) * 100) / 100;
      diff = Math.round((projectedSmetaQoldiq - item.forma2Qoldiq) * 100) / 100;
      status = Math.abs(diff) <= 1.0 ? 'match' : 'diff';
    }
  }

  return {
    code: item.sheetCode,
    title: item.title,
    ...(item.forma2Budget !== undefined ? { forma2Budget: item.forma2Budget } : {}),
    ...(item.forma2Financing !== undefined ? { forma2Financing: item.forma2Financing } : {}),
    ...(item.forma2Contract !== undefined ? { forma2Contract: item.forma2Contract } : {}),
    forma2Kassa: item.forma2Kassa,
    forma2Qoldiq: item.forma2Qoldiq,
    smetaQoldiq,
    projectedSmetaQoldiq,
    diff,
    status,
  };
}

export function parseForma2AndReconcile(
  forma2Buffer: ArrayBuffer,
  smetaInfo: SmetaWorkbookInfo | null,
  checkMonth: number,
  pendingChanges: SmetaChangeEntry[] = []
): Forma2Row[] {
  const wb = XLSX.read(forma2Buffer, { type: 'array', cellDates: false });
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws) return [];

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true });
  let headerRow = -1;
  let colTitle = 0;
  let colCode = 1;
  let colBudget = -1;
  let colContract = -1;
  let colKassa = -1;
  let colOst = -1;

  for (let r = 0; r < Math.min(18, matrix.length); r++) {
    const row = (matrix[r] || []).map(normStr);
    if (
      row.some(
        (h) =>
          h.includes('код расходов') ||
          h.includes('xarajat kodi') ||
          h.includes('статьи расходов(код)') ||
          h.includes('статья расходов(код)')
      )
    ) {
      headerRow = r;
      row.forEach((h, c) => {
        if (h.includes('наименование') || h.includes('nomi')) colTitle = c;
        else if (h.includes('код расходов') || h.includes('xarajat kodi') || h.includes('(код)')) colCode = c;
        else if (h.includes('утверждено') || h.includes('определенный план') || h === 'smeta') colBudget = c;
        else if (h.includes('договор') || h.includes('shartnoma')) colContract = c;
        else if (h.includes('кассовый расход') || h.includes('кассовые расход') || h === 'kassa') colKassa = c;
        else if (h.includes('остаток по смете') || h.includes('smeta qold')) colOst = c;
      });
      break;
    }
  }

  if (headerRow < 0) return [];

  const rawItems: Array<{
    rawCode: string;
    sheetCode: string;
    title: string;
    forma2Budget?: number;
    forma2Contract?: number;
    forma2Kassa: number;
    forma2Qoldiq: number;
  }> = [];

  for (let r = headerRow + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const rawCode = String(row[colCode] ?? '').replace(/\D/g, '');
    if (rawCode.length !== 7 || rawCode.endsWith('0000')) continue;
    rawItems.push({
      rawCode,
      sheetCode: codeToSheetName(rawCode),
      title: String(row[colTitle] ?? '').trim(),
      forma2Budget: colBudget >= 0 ? parseNumber(row[colBudget]) : undefined,
      forma2Contract: colContract >= 0 ? parseNumber(row[colContract]) : undefined,
      forma2Kassa: colKassa >= 0 ? parseNumber(row[colKassa]) : 0,
      forma2Qoldiq: colOst >= 0 ? parseNumber(row[colOst]) : 0,
    });
  }

  const allCodes = new Set(rawItems.map((i) => i.rawCode));
  const impactBySheet = buildPendingQoldiqImpactBySheet(pendingChanges, checkMonth);

  const rows: Forma2Row[] = [];
  for (const item of rawItems) {
    if (isHierarchyParentCode(item.rawCode, allCodes) && !smetaInfo?.layouts[item.sheetCode]) {
      continue;
    }
    rows.push(reconcileForma2Item(item, smetaInfo, checkMonth, impactBySheet));
  }

  return rows;
}

/**
 * Reconciles Forma №2 JSON straight from UzASBO Markaz API (`POST /api/fin-r/Report/GetReportFormN2`)
 * or from our bundled `uzasbo_markaz_*.json` export.
 */
export function parseForma2JsonAndReconcile(
  rawJson: unknown,
  smetaInfo: SmetaWorkbookInfo | null,
  checkMonth: number,
  pendingChanges: SmetaChangeEntry[] = []
): Forma2Row[] {
  if (!rawJson || typeof rawJson !== 'object') return [];

  let list: unknown[] = [];
  if (Array.isArray(rawJson)) {
    list = rawJson;
  } else {
    const obj = rawJson as Record<string, unknown>;
    if (Array.isArray(obj.forma2Rows)) list = obj.forma2Rows;
    else if (obj.forma2 && typeof obj.forma2 === 'object' && Array.isArray((obj.forma2 as Record<string, unknown>).rows)) {
      list = (obj.forma2 as Record<string, unknown>).rows as unknown[];
    } else if (Array.isArray(obj.forma2)) {
      list = obj.forma2;
    } else if (Array.isArray(obj.rows)) {
      list = obj.rows;
    } else if (Array.isArray(obj.data)) {
      list = obj.data;
    }
  }

  if (list.length === 0) return [];

  const rawItems: Array<{
    rawCode: string;
    sheetCode: string;
    title: string;
    forma2Budget: number;
    forma2Financing: number;
    forma2Contract: number;
    forma2Kassa: number;
    forma2Qoldiq: number;
  }> = [];

  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const r = entry as Record<string, unknown>;
    const rawCode = String(
      r.itemOfExpenseCode ?? r.expenseCode ?? r.code ?? ''
    ).replace(/\D/g, '');
    if (rawCode.length !== 7 || rawCode.endsWith('0000')) continue;

    rawItems.push({
      rawCode,
      sheetCode: codeToSheetName(rawCode),
      title: String(r.itemOfExpenseName ?? r.title ?? r.name ?? '').trim(),
      forma2Budget: parseNumber(r.budgetAmount ?? r.planAmount ?? 0),
      forma2Financing: parseNumber(r.financingAmount ?? 0),
      forma2Contract: parseNumber(r.contractRegistrationAmount ?? r.contractAmount ?? 0),
      forma2Kassa: parseNumber(r.cashExpenseAmount ?? r.kassaAmount ?? 0),
      forma2Qoldiq: parseNumber(r.restAmount ?? r.qoldiqAmount ?? 0),
    });
  }

  const allCodes = new Set(rawItems.map((i) => i.rawCode));
  const impactBySheet = buildPendingQoldiqImpactBySheet(pendingChanges, checkMonth);

  const rows: Forma2Row[] = [];
  for (const item of rawItems) {
    // Skip UzASBO green summary parent rows (e.g. 4232000 when 4232200 is present) unless Smeta has that exact sheet
    if (isHierarchyParentCode(item.rawCode, allCodes) && !smetaInfo?.layouts[item.sheetCode]) {
      continue;
    }
    rows.push(reconcileForma2Item(item, smetaInfo, checkMonth, impactBySheet));
  }

  return rows;
}

export interface LedgerMonthCell {
  smeta: number;
  delta: number;
  kassa: number;
  qoldiq: number;
  changed: boolean;
}

export interface LedgerKindergartenRow {
  bogchaNum: number;
  months: Record<number, LedgerMonthCell>; // 1..12
  byCol: Record<number, { value: number; changed: boolean }>; // Every 1-indexed Excel column
}

export interface SheetLedgerSummary {
  sheetName: string;
  leadingCols: SheetColumnDef[];
  columnsByMonth: Record<number, SheetColumnDef[]>;
  rows: LedgerKindergartenRow[];
  totalsByCol: Record<number, number>;
  totalsByMonth: Record<number, { smeta: number; delta: number; kassa: number; qoldiq: number }>;
}

/**
 * Builds live Smeta/O'zgarish/Kassa/Avans/Oylik/Qoldiq table data for a single expense code sheet,
 * exposing EVERY exact column from the workbook and applying pending changes live.
 */
export function buildSheetLedgerData(
  smetaInfo: SmetaWorkbookInfo,
  sheetName: string,
  pendingChanges: SmetaChangeEntry[],
  bogchalar: KindergartenInfo[]
): SheetLedgerSummary | null {
  const layout = smetaInfo.layouts[sheetName];
  if (!layout) return null;

  const rawCells = layout.rawCells || {};
  const leadingCols = layout.leadingCols || [];

  // Map pending changes per (bogchaNum, monthIdx) split by cash vs budget delta, and per exact (bogchaNum, col)
  const cashDeltaByBM = new Map<string, number>();
  const budgetDeltaByBM = new Map<string, number>();
  const changeByBC = new Map<string, SmetaChangeEntry>();
  for (const ch of pendingChanges) {
    if (ch.sheet !== sheetName) continue;
    const key = `${ch.bogchaNum}:${ch.monthIdx}`;
    if (isBudgetChangeCol(ch.colKey)) {
      const signedBudgetDelta = ch.colKey === 'Minus' ? -ch.delta : ch.delta;
      budgetDeltaByBM.set(key, (budgetDeltaByBM.get(key) || 0) + signedBudgetDelta);
    } else {
      cashDeltaByBM.set(key, (cashDeltaByBM.get(key) || 0) + ch.delta);
    }
    changeByBC.set(`${ch.bogchaNum}:${ch.col}`, ch);
  }

  const orderedNums = bogchalar
    .map((b) => b.num)
    .filter((n) => layout.rowMap[n] !== undefined);
  const fallbackNums = Object.keys(layout.rowMap)
    .map(Number)
    .sort((a, b) => a - b);
  const nums = orderedNums.length > 0 ? orderedNums : fallbackNums;

  const columnsByMonth: Record<number, SheetColumnDef[]> = {};
  const totalsByCol: Record<number, number> = {};
  const totalsByMonth: Record<number, { smeta: number; delta: number; kassa: number; qoldiq: number }> = {};

  for (const lc of leadingCols) {
    totalsByCol[lc.col] = 0;
  }

  for (let m = 1; m <= 12; m++) {
    const mc = layout.monthCols[m];
    const cols = mc?.columns ?? [];
    columnsByMonth[m] = cols;
    for (const c of cols) {
      totalsByCol[c.col] = 0;
    }
    totalsByMonth[m] = { smeta: 0, delta: 0, kassa: 0, qoldiq: 0 };
  }

  const rows: LedgerKindergartenRow[] = nums.map((bogchaNum) => {
    const months: Record<number, LedgerMonthCell> = {};
    const byCol: Record<number, { value: number; changed: boolean }> = {};
    let cumulativeQoldiqShift = 0;

    for (const lc of leadingCols) {
      const val = Math.round((rawCells[`${bogchaNum}:${lc.col}`] ?? 0) * 100) / 100;
      byCol[lc.col] = { value: val, changed: false };
      totalsByCol[lc.col] = Math.round(((totalsByCol[lc.col] ?? 0) + val) * 100) / 100;
    }

    for (let m = 1; m <= 12; m++) {
      const baseSmeta = layout.existingValues[`Smeta:${bogchaNum}:${m}`] ?? 0;
      const baseDelta =
        layout.existingValues[`Delta:${bogchaNum}:${m}`] ??
        (layout.existingValues[`Plus:${bogchaNum}:${m}`] ?? 0) -
          (layout.existingValues[`Minus:${bogchaNum}:${m}`] ?? 0);

      const isSalary4111100 = Boolean(layout.monthCols[m]?.Oylik || layout.monthCols[m]?.Avans);
      const baseKassa = isSalary4111100
        ? (layout.existingValues[`Oylik:${bogchaNum}:${m}`] ?? 0) +
          (layout.existingValues[`Avans:${bogchaNum}:${m}`] ?? 0) +
          (layout.existingValues[`47 11 120:${bogchaNum}:${m}`] ?? 0)
        : layout.existingValues[`Kassa:${bogchaNum}:${m}`] ?? 0;

      const baseQoldiq = layout.existingValues[`Qoldiq:${bogchaNum}:${m}`] ?? 0;

      const key = `${bogchaNum}:${m}`;
      const monthCashDelta = cashDeltaByBM.get(key) ?? 0;
      const monthBudgetDelta = budgetDeltaByBM.get(key) ?? 0;
      const monthNetShift = Math.round((monthBudgetDelta - monthCashDelta) * 100) / 100;
      cumulativeQoldiqShift = Math.round((cumulativeQoldiqShift + monthNetShift) * 100) / 100;

      const effectiveDelta = Math.round((baseDelta + monthBudgetDelta) * 100) / 100;
      const effectiveKassa = Math.round((baseKassa + monthCashDelta) * 100) / 100;
      const effectiveQoldiq = Math.round((baseQoldiq + cumulativeQoldiqShift) * 100) / 100;

      months[m] = {
        smeta: Math.round(baseSmeta * 100) / 100,
        delta: effectiveDelta,
        kassa: effectiveKassa,
        qoldiq: effectiveQoldiq,
        changed: Math.abs(monthCashDelta) > 0.005 || Math.abs(monthBudgetDelta) > 0.005,
      };

      for (const colDef of columnsByMonth[m]) {
        const ch = changeByBC.get(`${bogchaNum}:${colDef.col}`);
        let val = rawCells[`${bogchaNum}:${colDef.col}`] ?? 0;
        let changed = false;

        if (ch) {
          val = ch.newVal;
          changed = Math.abs(ch.delta) > 0.005;
        } else if (colDef.role === 'qoldiq') {
          val = effectiveQoldiq;
          changed = Math.abs(cumulativeQoldiqShift) > 0.005;
        }
        val = Math.round(val * 100) / 100;
        byCol[colDef.col] = { value: val, changed };
        totalsByCol[colDef.col] = Math.round(((totalsByCol[colDef.col] ?? 0) + val) * 100) / 100;
      }

      totalsByMonth[m].smeta = Math.round((totalsByMonth[m].smeta + baseSmeta) * 100) / 100;
      totalsByMonth[m].delta = Math.round((totalsByMonth[m].delta + effectiveDelta) * 100) / 100;
      totalsByMonth[m].kassa = Math.round((totalsByMonth[m].kassa + effectiveKassa) * 100) / 100;
      totalsByMonth[m].qoldiq = Math.round((totalsByMonth[m].qoldiq + effectiveQoldiq) * 100) / 100;
    }

    return { bogchaNum, months, byCol };
  });

  return { sheetName, leadingCols, columnsByMonth, rows, totalsByCol, totalsByMonth };
}

export interface SheetVisualDirective {
  sheetName: string;
  status: 'match' | 'error' | 'unchecked';
  reason: string;
  collapsePastMonths: boolean;
  hideCols: Array<{ start: number; end: number }>;
  unhideCols: Array<{ start: number; end: number }>;
  tabColorRgb: string | null; // "FFFFD966" for yellow error highlight, null to clear
}

/**
 * Determines for each expense sheet in Smeta whether months 1..(activeMonth-1) should be
 * collapsed (skrit) and whether the sheet tab should be highlighted YELLOW (FFFFD966) due to
 * a Forma №2 balance discrepancy or past-month audit mismatch.
 */
export function computeSheetVisualDirectives(
  smetaInfo: SmetaWorkbookInfo | null,
  activeMonth: number,
  forma2Rows: Forma2Row[],
  pastDiffs: PastMonthDiff[],
  enableAutoSkrit: boolean
): Record<string, SheetVisualDirective> {
  const directives: Record<string, SheetVisualDirective> = {};
  if (!smetaInfo) return directives;

  const forma2ByCode = new Map<string, Forma2Row>();
  for (const r of forma2Rows) {
    forma2ByCode.set(r.code, r);
  }
  const pastDiffSheets = new Set(pastDiffs.map((d) => d.sheet));
  const hasForma2 = forma2Rows.length > 0;

  for (const sheetName of smetaInfo.sheetNames) {
    if (!/^\d{2}\s\d{2}\s\d{3}$/.test(sheetName)) continue;
    const layout = smetaInfo.layouts[sheetName];
    if (!layout) continue;

    const f2 = forma2ByCode.get(sheetName);
    const hasPastAuditDiff = pastDiffSheets.has(sheetName);
    const hasForma2Diff = f2?.status === 'diff';

    let status: SheetVisualDirective['status'] = 'unchecked';
    let reason = 'Forma №2 yuklanmagan';
    if (hasForma2Diff) {
      status = 'error';
      reason = `Forma №2 bilan farq: ${formatMoney(f2?.diff ?? 0)} so‘m`;
    } else if (hasPastAuditDiff) {
      status = 'error';
      reason = 'O‘tgan oylar auditida tafovut aniqlandi';
    } else if (f2?.status === 'match') {
      status = 'match';
      reason = 'Forma №2 qoldig‘iga 100% mos';
    } else if (!hasForma2) {
      status = 'unchecked';
      reason = 'Oldingi oylar tekshiruvdan o‘tgan';
    } else {
      // Sheet exists in Smeta but not listed in Forma №2 (e.g. 41 11 100 when Forma №2 only had Group IV)
      status = 'unchecked';
      reason = 'Forma №2 da bu modda yo‘q';
    }

    const hideCols: Array<{ start: number; end: number }> = [];
    const unhideCols: Array<{ start: number; end: number }> = [];

    // Collapse months 1..(activeMonth-1) when enableAutoSkrit is on AND sheet has NO error
    // (Specifically: when Forma №2 is loaded, collapse matched sheets; when Forma №2 is absent, collapse clean sheets)
    const shouldCollapse =
      enableAutoSkrit &&
      activeMonth > 1 &&
      status !== 'error' &&
      (hasForma2 ? status === 'match' || !f2 : true);

    for (let m = 1; m <= 12; m++) {
      const mc = layout.monthCols[m];
      if (!mc || !mc.startCol || !mc.endCol) continue;
      if (m < activeMonth) {
        if (shouldCollapse) {
          hideCols.push({ start: mc.startCol, end: mc.endCol });
        } else {
          unhideCols.push({ start: mc.startCol, end: mc.endCol });
        }
      } else {
        unhideCols.push({ start: mc.startCol, end: mc.endCol });
      }
    }

    directives[sheetName] = {
      sheetName,
      status,
      reason,
      collapsePastMonths: shouldCollapse,
      hideCols,
      unhideCols,
      tabColorRgb: status === 'error' ? 'FFFFD966' : null,
    };
  }

  return directives;
}

