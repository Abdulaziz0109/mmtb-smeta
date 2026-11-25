import { KindergartenInfo, MONTHS_UZ } from './bogchalar';
import {
  codeToSheetName,
  parseDateMonth,
  parseNumber,
  SmetaChangeEntry,
  SmetaWorkbookInfo,
} from './smetaEngine';

export const DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT = '100022860182067091100072035';
export const DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT_ID = 647224;
export const DEFAULT_MARKAZ_SALARY_ACCOUNT = '100010860182067091100072001';

export interface BudgetOrgAllocation {
  organization: string; // e.g. "5-сон МТМ"
  organizationId?: string;
  bogchaNum?: number | null;
  monthlyDeltas: Record<number, number>; // 1..12 -> official signed delta
  annualTotal: number;
}

export interface BudgetChangeLine {
  sheet: string; // "42 52 110"
  rawCode: string; // "4252110"
  title: string;
  monthlyDeltas: Record<number, number>; // 1..12 -> official signed delta
  annualTotal: number;
  /** Per-kindergarten 12-month breakdown from UzASBO Smetalar reestri (BudgetRegistery/GetTable) */
  orgAllocations?: BudgetOrgAllocation[];
}

export interface BudgetChangeDoc {
  id: string;
  docNumber: string;
  docOn: string;
  signDate?: string;
  docMonth: number; // 1..12
  treasBudgetId: string;
  budgetType: string;
  status: string;
  docSum: number;
  settlementAccount: string;
  lines: BudgetChangeLine[];
  source: 'uzasbo_json' | 'manual' | 'demo';
  /** Economist or auto-synced Smetalar reestri marks documents already entered in UzASBO */
  alreadyEntered?: boolean;
  /** Matched Smetalar reestri (BudgetRegistery) document ID, e.g. "3304984" */
  registryDocId?: string;
  /** Matched Smetalar reestri document number, e.g. "367" */
  registryDocNumber?: string;
  /** Matched Smetalar reestri status, e.g. "To'langan" */
  registryStatus?: string;
}

export interface MarkazPaymentRegistryRow {
  id: string;
  docNumber: string;
  docOn: string;
  acceptionOn: string;
  monthIdx: number;
  docSum: number;
  expenseCode: string | null;
  contractorPayee: string;
  contractorInn: string;
  contract: string;
  details: string;
  status: string;
  treasStatus: string;
}

export interface OfficialModdaMonthTarget {
  key: string; // `${sheet}|${monthIdx}`
  sheet: string;
  rawCode: string;
  title: string;
  monthIdx: number;
  minAllowedMonth: number; // Earliest official change month for this modda
  officialDelta: number;
  docIds: string[];
  docRefs: string[];
}

export interface MttRedistributionPlan {
  key: string; // `${sheet}|${monthIdx}`
  sheet: string;
  monthIdx: number;
  officialDelta: number;
  allocations: Record<number, number>; // bogchaNum -> signed delta
  applied: boolean;
}

export interface DistributionBalanceCheck {
  officialDelta: number;
  allocatedSum: number;
  diff: number; // officialDelta - allocatedSum (must be 0)
  isBalanced: boolean;
  nonZeroCount: number;
}

export interface SmartAllocationSuggestion {
  bogchaNum: number;
  suggestedDelta: number;
  reason: string;
  priority: 'high' | 'medium' | 'low';
}

export interface SmetaDeltaComparison {
  smetaExistingDelta: number;
  nonZeroMttCount: number;
  unenteredDelta: number; // officialDelta - smetaExistingDelta
  status: 'entered' | 'partial' | 'unentered';
}

export interface RegistryMatchInfo {
  treasBudgetId: string;
  asboTreasBudgetId?: string;
  registryDocId?: string;
  registryDocNumber?: string;
  registryStatus?: string;
  detailLines?: BudgetChangeLine[];
}

export interface ParsedMarkazBundle {
  accountCode: string;
  accountId: number | null;
  exportedAt: string | null;
  endDate: string | null;
  hasForma2: boolean;
  forma2Raw: unknown;
  forma2Count: number;
  budgetDocs: BudgetChangeDoc[];
  paymentRegistryRows: MarkazPaymentRegistryRow[];
  hasRegistryMatch?: boolean;
  enteredRegistryCount?: number;
}

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

const MONTH_FIELD_CANDIDATES: Array<{ monthIdx: number; keys: string[] }> = [
  { monthIdx: 1, keys: ['month1', 'month01', 'month_1', 'january', 'januarysum', 'jan', 'm1', 'm01', 'sum1', 'yanvar', 'январь'] },
  { monthIdx: 2, keys: ['month2', 'month02', 'month_2', 'february', 'februarysum', 'feb', 'm2', 'm02', 'sum2', 'fevral', 'февраль'] },
  { monthIdx: 3, keys: ['month3', 'month03', 'month_3', 'march', 'marchsum', 'mar', 'm3', 'm03', 'sum3', 'mart', 'март'] },
  { monthIdx: 4, keys: ['month4', 'month04', 'month_4', 'april', 'aprilsum', 'apr', 'm4', 'm04', 'sum4', 'aprel', 'апрель'] },
  { monthIdx: 5, keys: ['month5', 'month05', 'month_5', 'may', 'maysum', 'm5', 'm05', 'sum5', 'май'] },
  { monthIdx: 6, keys: ['month6', 'month06', 'month_6', 'june', 'junesum', 'jun', 'm6', 'm06', 'sum6', 'iyun', 'июнь'] },
  { monthIdx: 7, keys: ['month7', 'month07', 'month_7', 'july', 'julysum', 'jul', 'm7', 'm07', 'sum7', 'iyul', 'июль'] },
  { monthIdx: 8, keys: ['month8', 'month08', 'month_8', 'august', 'augustsum', 'aug', 'm8', 'm08', 'sum8', 'avgust', 'август'] },
  { monthIdx: 9, keys: ['month9', 'month09', 'month_9', 'september', 'septembersum', 'sep', 'm9', 'm09', 'sum9', 'sentyabr', 'сентябрь'] },
  { monthIdx: 10, keys: ['month10', 'month_10', 'october', 'octobersum', 'oct', 'm10', 'sum10', 'oktyabr', 'октябрь'] },
  { monthIdx: 11, keys: ['month11', 'month_11', 'november', 'novembersum', 'nov', 'm11', 'sum11', 'noyabr', 'ноябрь'] },
  { monthIdx: 12, keys: ['month12', 'month_12', 'december', 'decembersum', 'dec', 'm12', 'sum12', 'dekabr', 'декабр', 'декабрь'] },
];

/**
 * Extracts a numeric amount from a raw UzASBO cell value, supporting plain numbers,
 * formatted strings ("-520 337,00"), AND nested UzASBO objects such as `{ sum: -520337 }`
 * (returned by `BudgetRegistery/GetTable` and certain `TreasBudget/Get/{id}` payloads).
 */
export function extractNumericCell(val: unknown): number {
  if (val === null || val === undefined) return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') return parseNumber(val);
  if (typeof val === 'object' && !Array.isArray(val)) {
    const o = val as Record<string, unknown>;
    for (const k of [
      'sum',
      'Sum',
      'amount',
      'Amount',
      'value',
      'Value',
      'delta',
      'Delta',
      'totalSum',
      'TotalSum',
      'changeSum',
      'planSum',
      'budgetSum',
      'summa',
    ]) {
      if (o[k] !== undefined && o[k] !== null) {
        return extractNumericCell(o[k]);
      }
    }
  }
  return 0;
}

/**
 * Extracts kindergarten number (1..99) from Uzbek/Cyrillic UzASBO organization names
 * such as "5-сон МТМ", "5-son MTM", "2- МТМ", "12-DMTT".
 */
export function parseOrgNumberFromName(name: string): number | null {
  const s = String(name || '').trim();
  if (!s) return null;
  const lead = s.match(/^\s*(\d{1,3})\s*[-–—]?\s*(?:сон|son|мтм|mtm|дмтт|dmtt|мтт|mtt)/i);
  if (lead) return Number(lead[1]);
  const anyNum = s.match(/(?:^|\s)(\d{1,3})\s*[-–—]?\s*(?:сон|son|мтм|mtm|дмтт|dmtt|мтт|mtt)/i);
  if (anyNum) return Number(anyNum[1]);
  return null;
}

function extractMonthlyDeltasFromRow(obj: Record<string, unknown>): Record<number, number> {
  const monthly: Record<number, number> = {};

  if (obj.monthlyDeltas && typeof obj.monthlyDeltas === 'object' && !Array.isArray(obj.monthlyDeltas)) {
    for (const [k, v] of Object.entries(obj.monthlyDeltas as Record<string, unknown>)) {
      const m = Number(k);
      const val = round2(extractNumericCell(v));
      if (m >= 1 && m <= 12 && Math.abs(val) > 0.001) {
        monthly[m] = val;
      }
    }
    if (Object.keys(monthly).length > 0) return monthly;
  }

  const arr = obj.months ?? obj.monthValues;
  if (Array.isArray(arr)) {
    arr.forEach((item, idx) => {
      if (typeof item === 'number' || typeof item === 'string') {
        const val = round2(extractNumericCell(item));
        if (idx < 12 && Math.abs(val) > 0.001) monthly[idx + 1] = val;
      } else if (item && typeof item === 'object') {
        const mo = item as Record<string, unknown>;
        const mIdx = Number(mo.month ?? mo.monthId ?? mo.monthNumber ?? idx + 1);
        const val = round2(extractNumericCell(mo.amount ?? mo.sum ?? mo.delta ?? mo.value ?? mo));
        if (mIdx >= 1 && mIdx <= 12 && Math.abs(val) > 0.001) monthly[mIdx] = val;
      }
    });
    if (Object.keys(monthly).length > 0) return monthly;
  }

  // Exact match for TreasBudget/Get/{id}, BudgetRegistery/Get/{id}, & BudgetRegistery/GetTable
  // Supports both plain numbers (`november: -520337`) AND nested objects (`november: { sum: -520337 }`)
  const lowerMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(obj)) {
    lowerMap.set(k.toLowerCase(), v);
  }
  for (const cand of MONTH_FIELD_CANDIDATES) {
    for (const key of cand.keys) {
      if (lowerMap.has(key)) {
        const val = round2(extractNumericCell(lowerMap.get(key)));
        if (Math.abs(val) > 0.001) {
          monthly[cand.monthIdx] = val;
        }
        break;
      }
    }
  }

  if (Object.keys(monthly).length === 0 && (obj.monthIdx || obj.month)) {
    const mIdx = Number(obj.monthIdx ?? obj.month);
    const val = round2(
      extractNumericCell(obj.delta ?? obj.amount ?? obj.sum ?? obj.docSum ?? obj.totalSum ?? 0)
    );
    if (mIdx >= 1 && mIdx <= 12 && Math.abs(val) > 0.001) {
      monthly[mIdx] = val;
    }
  }

  return monthly;
}

/**
 * Parses UzASBO `POST /api/fin/BudgetRegistery/GetTable` response into a sorted list of
 * per-kindergarten (`organization`, e.g. "5-сон МТМ") 12-month delta rows.
 */
export function parseBudgetRegisteryOrgTable(rawTable: unknown): BudgetOrgAllocation[] {
  let rows: unknown[] = [];
  if (Array.isArray(rawTable)) {
    rows = rawTable;
  } else if (rawTable && typeof rawTable === 'object') {
    const o = rawTable as Record<string, unknown>;
    const cand = o.rows ?? o.data ?? o.tables ?? o.items ?? o.result ?? o.list;
    if (Array.isArray(cand)) {
      rows = cand;
    } else if (cand && typeof cand === 'object') {
      const inner = cand as Record<string, unknown>;
      const nested = inner.rows ?? inner.data ?? inner.tables ?? inner.items;
      if (Array.isArray(nested)) rows = nested;
    }
  }

  const byOrg = new Map<string, BudgetOrgAllocation>();
  for (const entry of rows) {
    if (!entry || typeof entry !== 'object') continue;
    const r = entry as Record<string, unknown>;
    const orgName = String(
      r.organization ??
        r.organizationName ??
        r.orgName ??
        r.name ??
        r.shortName ??
        r.title ??
        ''
    ).trim();
    if (!orgName) continue;

    const monthlyDeltas = extractMonthlyDeltasFromRow(r);
    const monthsSum = round2(Object.values(monthlyDeltas).reduce((acc, v) => acc + v, 0));
    const explicitTotal = round2(extractNumericCell(r.totalSum ?? r.annualTotal ?? r.sum ?? 0));
    const hasNonZeroMonths = Object.keys(monthlyDeltas).length > 0;
    if (!hasNonZeroMonths && Math.abs(explicitTotal) < 0.005) continue;

    const annualTotal = hasNonZeroMonths ? monthsSum : explicitTotal;
    const organizationId =
      r.organizationId !== undefined && r.organizationId !== null
        ? String(r.organizationId).trim()
        : r.orgId !== undefined && r.orgId !== null
          ? String(r.orgId).trim()
          : undefined;
    const bogchaNum = parseOrgNumberFromName(orgName);

    const key = orgName.toLowerCase();
    const prev = byOrg.get(key);
    if (!prev) {
      byOrg.set(key, {
        organization: orgName,
        ...(organizationId ? { organizationId } : {}),
        bogchaNum,
        monthlyDeltas,
        annualTotal,
      });
    } else {
      for (const [mStr, val] of Object.entries(monthlyDeltas)) {
        const m = Number(mStr);
        prev.monthlyDeltas[m] = round2((prev.monthlyDeltas[m] ?? 0) + val);
        if (Math.abs(prev.monthlyDeltas[m]) < 0.005) delete prev.monthlyDeltas[m];
      }
      prev.annualTotal = round2(
        Object.values(prev.monthlyDeltas).reduce((acc, v) => acc + v, 0)
      );
    }
  }

  return Array.from(byOrg.values()).sort((a, b) => {
    const an = a.bogchaNum ?? Number.MAX_SAFE_INTEGER;
    const bn = b.bogchaNum ?? Number.MAX_SAFE_INTEGER;
    if (an !== bn) return an - bn;
    return a.organization.localeCompare(b.organization, undefined, { numeric: true });
  });
}

function extractExpenseCode7(r: Record<string, unknown>): string {
  for (const cand of [
    r.rawCode,
    r.itemOfExpenseCode,
    r.expenseCode,
    r.code,
    r.sheet,
    r.itemOfExpense,
    r.itemOfExpenseName,
  ]) {
    if (cand === undefined || cand === null) continue;
    const str = String(cand).trim();
    if (!str) continue;
    const spaced = str.match(/(?:^|\D)(\d{2})\s*(\d{2})\s*(\d{3})(?!\d)/);
    if (spaced) {
      const code = `${spaced[1]}${spaced[2]}${spaced[3]}`;
      if (!code.endsWith('0000')) return code;
    }
    const digits = str.replace(/\D/g, '');
    if (digits.length === 7 && !digits.endsWith('0000')) return digits;
  }
  return '';
}

function collectCandidateRowArrays(rawDoc: Record<string, unknown>): unknown[][] {
  const result: unknown[][] = [];
  const seen = new Set<unknown>();
  const pushArr = (arr: unknown) => {
    if (Array.isArray(arr) && arr.length > 0 && !seen.has(arr)) {
      seen.add(arr);
      result.push(arr);
    }
  };

  const detail = rawDoc.detail;
  if (Array.isArray(detail)) pushArr(detail);

  const dObj =
    detail && typeof detail === 'object' && !Array.isArray(detail)
      ? (detail as Record<string, unknown>)
      : undefined;
  const dData =
    dObj?.data && typeof dObj.data === 'object' && !Array.isArray(dObj.data)
      ? (dObj.data as Record<string, unknown>)
      : undefined;
  const dRes =
    dObj?.result && typeof dObj.result === 'object' && !Array.isArray(dObj.result)
      ? (dObj.result as Record<string, unknown>)
      : undefined;

  for (const cand of [
    rawDoc.lines,
    rawDoc.tables,
    rawDoc.items,
    rawDoc.details,
    rawDoc.budgetTables,
    rawDoc.budgetRegisteryTables,
    rawDoc.treasBudgetTables,
    rawDoc.itemOfExpenses,
    rawDoc.rows,
    dObj?.tables,
    dObj?.table,
    dObj?.items,
    dObj?.budgetTables,
    dObj?.budgetRegisteryTables,
    dObj?.treasBudgetTables,
    dObj?.itemOfExpenses,
    dObj?.rows,
    dObj?.data,
    dObj?.result,
    dData?.tables,
    dData?.rows,
    dData?.items,
    dRes?.tables,
    dRes?.rows,
    dRes?.items,
  ]) {
    pushArr(cand);
  }

  // Deep fallback scan inside detail (up to depth 3) for any unknown UzASBO wrapper key
  const scan = (node: unknown, depth: number) => {
    if (!node || typeof node !== 'object' || depth > 3) return;
    if (Array.isArray(node)) {
      pushArr(node);
      return;
    }
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (k === 'orgTables') continue;
      if (Array.isArray(v)) {
        pushArr(v);
      } else if (v && typeof v === 'object') {
        scan(v, depth + 1);
      }
    }
  };
  if (dObj) scan(dObj, 1);

  return result;
}

function extractLinesFromDocObject(
  rawDoc: Record<string, unknown>,
  orgTablesMap?: Record<string, unknown>
): BudgetChangeLine[] {
  const candidates = collectCandidateRowArrays(rawDoc);
  const effectiveOrgTables: Record<string, unknown> | undefined =
    orgTablesMap ??
    (rawDoc.orgTables && typeof rawDoc.orgTables === 'object' && !Array.isArray(rawDoc.orgTables)
      ? (rawDoc.orgTables as Record<string, unknown>)
      : undefined);

  const byCode = new Map<string, BudgetChangeLine>();

  for (const cand of candidates) {
    for (const row of cand) {
      if (!row || typeof row !== 'object') continue;
      const r = row as Record<string, unknown>;
      const rawCode = extractExpenseCode7(r);
      if (rawCode.length !== 7 || rawCode.endsWith('0000')) continue;
      const sheet = codeToSheetName(rawCode);
      const title = String(
        r.itemOfExpenseName ?? r.itemOfExpense ?? r.title ?? r.name ?? ''
      ).trim();
      const monthlyDeltas = extractMonthlyDeltasFromRow(r);
      const explicitTotal = round2(extractNumericCell(r.totalSum ?? r.annualTotal ?? 0));
      if (Object.keys(monthlyDeltas).length === 0 && Math.abs(explicitTotal) < 0.005) continue;

      const orgRaw =
        r.orgAllocations ??
        r.organizations ??
        r.orgTable ??
        effectiveOrgTables?.[rawCode] ??
        effectiveOrgTables?.[sheet];
      const orgAllocations = orgRaw ? parseBudgetRegisteryOrgTable(orgRaw) : [];

      const existing = byCode.get(sheet);
      if (!existing) {
        const annualTotal =
          Object.keys(monthlyDeltas).length > 0
            ? round2(Object.values(monthlyDeltas).reduce((acc, v) => acc + v, 0))
            : explicitTotal;
        byCode.set(sheet, {
          sheet,
          rawCode,
          title,
          monthlyDeltas,
          annualTotal,
          ...(orgAllocations.length > 0 ? { orgAllocations } : {}),
        });
      } else {
        for (const [mStr, val] of Object.entries(monthlyDeltas)) {
          const m = Number(mStr);
          existing.monthlyDeltas[m] = round2((existing.monthlyDeltas[m] ?? 0) + val);
          if (Math.abs(existing.monthlyDeltas[m]) < 0.005) {
            delete existing.monthlyDeltas[m];
          }
        }
        existing.annualTotal = round2(
          Object.values(existing.monthlyDeltas).reduce((acc, v) => acc + v, 0)
        );
        if (!existing.title && title) existing.title = title;
        if (orgAllocations.length > 0 && (!existing.orgAllocations || existing.orgAllocations.length === 0)) {
          existing.orgAllocations = orgAllocations;
        }
      }
    }
    if (byCode.size > 0) break;
  }

  return Array.from(byCode.values()).sort((a, b) => a.sheet.localeCompare(b.sheet));
}

/**
 * Parses both verified UzASBO Markaz budget document endpoints:
 * - `TreasBudget/GetList` + `TreasBudget/Get/{id}` (`id`, `dateOn`, `signDate`, `totalSum`, `budgetType`, `treasId`, `treasStatus`, `tables`)
 * - `BudgetRegistery/GetList` (`id`, `docNumber`, `docOn`, `docSum`, `budgetType`, `status`, `treasBudgetId`)
 */
export function parseBudgetRegisteryDocs(
  rawList: unknown,
  source: BudgetChangeDoc['source'] = 'uzasbo_json',
  defaultAccount = DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT
): BudgetChangeDoc[] {
  const arr = Array.isArray(rawList)
    ? rawList
    : rawList && typeof rawList === 'object' && Array.isArray((rawList as Record<string, unknown>).rows)
      ? ((rawList as Record<string, unknown>).rows as unknown[])
      : rawList && typeof rawList === 'object' && Array.isArray((rawList as Record<string, unknown>).tables)
        ? [rawList] // Single `TreasBudget/Get/{id}` document response
        : [];

  const docs: BudgetChangeDoc[] = [];
  for (let i = 0; i < arr.length; i++) {
    const item = arr[i];
    if (!item || typeof item !== 'object') continue;
    const rawObj = item as Record<string, unknown>;
    const headerObj =
      rawObj.header && typeof rawObj.header === 'object'
        ? (rawObj.header as Record<string, unknown>)
        : rawObj;
    const r: Record<string, unknown> = { ...headerObj, ...rawObj };
    const docOn = String(
      headerObj.dateOn ?? headerObj.docOn ?? headerObj.signDate ?? headerObj.date ?? headerObj.treasDate ?? r.dateOn ?? r.docOn ?? ''
    ).trim();
    const signDate =
      typeof headerObj.signDate === 'string' && headerObj.signDate.trim()
        ? headerObj.signDate.trim()
        : undefined;
    const docMonth = parseDateMonth(docOn) ?? Number(headerObj.docMonth ?? r.docMonth ?? 11);
    const id = String(
      headerObj.id ?? headerObj.treasId ?? headerObj.treasBudgetId ?? r.id ?? `doc-${i + 1}`
    );
    const treasBudgetId = String(
      headerObj.treasId ?? headerObj.treasBudgetId ?? headerObj.id ?? r.treasId ?? r.treasBudgetId ?? ''
    );
    const docNumber = String(headerObj.docNumber ?? treasBudgetId ?? `${i + 1}`);
    const budgetType = String(headerObj.budgetType ?? r.budgetType ?? 'Документ на изменение').trim();
    const status = String(headerObj.treasStatus ?? headerObj.status ?? r.treasStatus ?? r.status ?? 'Принят к исполнению').trim();
    const docSum = round2(parseNumber(headerObj.totalSum ?? headerObj.docSum ?? headerObj.sum ?? r.totalSum ?? r.docSum ?? 0));
    const settlementAccount = String(
      headerObj.settlementAccountCode ?? headerObj.orgSettlementAccount ?? headerObj.settlementAccount ?? defaultAccount
    ).trim();

    const lines = extractLinesFromDocObject(r);

    docs.push({
      id,
      docNumber,
      docOn: docOn || `18.${String(docMonth).padStart(2, '0')}.2026`,
      signDate,
      docMonth: Math.max(1, Math.min(12, docMonth)),
      treasBudgetId,
      budgetType,
      status,
      docSum,
      settlementAccount,
      lines,
      source,
      alreadyEntered: Boolean(r.alreadyEntered),
      ...(typeof r.registryDocId === 'string' && r.registryDocId ? { registryDocId: r.registryDocId } : {}),
      ...(typeof r.registryDocNumber === 'string' && r.registryDocNumber
        ? { registryDocNumber: r.registryDocNumber }
        : {}),
      ...(typeof r.registryStatus === 'string' && r.registryStatus ? { registryStatus: r.registryStatus } : {}),
    });
  }

  return docs;
}

/**
 * Extracts entered Kazna-Klient smeta IDs (`treasBudgetId`, e.g. "301517331") from:
 * 1. UzASBO `BudgetRegistery/GetList` JSON (rows, nested children/subRows, or `enteredTreasBudgetIds` array)
 * 2. Plain text / TSV copied directly from UzASBO Markaz → Hujjat → Smetalar reestri table
 * Returns a Map keyed by normalized numeric Kazna-Klient smeta ID.
 */
export function extractEnteredRegistryMatches(
  rawInput: unknown,
  knownDocs?: Array<{ id: string; treasBudgetId: string }>
): Map<string, RegistryMatchInfo> {
  const matches = new Map<string, RegistryMatchInfo>();

  const registerId = (
    rawTreasId: unknown,
    meta?: {
      asboTreasBudgetId?: string;
      registryDocId?: string;
      registryDocNumber?: string;
      registryStatus?: string;
      detailLines?: BudgetChangeLine[];
    }
  ) => {
    const clean = String(rawTreasId ?? '').replace(/\D/g, '').trim();
    if (!clean || clean === '0' || clean.length < 5 || clean.length > 14) return;
    const prev = matches.get(clean);
    const detailLines =
      meta?.detailLines && meta.detailLines.length > 0 ? meta.detailLines : prev?.detailLines;
    matches.set(clean, {
      treasBudgetId: clean,
      asboTreasBudgetId: meta?.asboTreasBudgetId || prev?.asboTreasBudgetId,
      registryDocId: meta?.registryDocId || prev?.registryDocId,
      registryDocNumber: meta?.registryDocNumber || prev?.registryDocNumber,
      registryStatus: meta?.registryStatus || prev?.registryStatus,
      ...(detailLines && detailLines.length > 0 ? { detailLines } : {}),
    });
  };

  const walkObject = (node: unknown) => {
    if (!node) return;
    if (Array.isArray(node)) {
      for (const item of node) {
        if (typeof item === 'string' || typeof item === 'number') {
          registerId(item);
        } else {
          walkObject(item);
        }
      }
      return;
    }
    if (typeof node !== 'object') return;
    const obj = node as Record<string, unknown>;
    const detailObj =
      obj.detail && typeof obj.detail === 'object' && !Array.isArray(obj.detail)
        ? (obj.detail as Record<string, unknown>)
        : undefined;

    const tid =
      obj.treasBudgetId ??
      detailObj?.treasBudgetId ??
      obj.treasId ??
      detailObj?.treasId ??
      obj.treasuryBudgetId ??
      obj.gaznaBudgetId ??
      obj.kaznaBudgetId ??
      obj.kaznaClientBudgetId;
    const asboTid =
      obj.asboTreasBudgetId ??
      detailObj?.asboTreasBudgetId ??
      obj.asboTreasId ??
      detailObj?.asboTreasId;

    const hasTid = tid !== undefined && tid !== null && String(tid).trim() !== '' && String(tid).trim() !== '0';
    const hasAsboTid =
      asboTid !== undefined && asboTid !== null && String(asboTid).trim() !== '' && String(asboTid).trim() !== '0';

    if (hasTid || hasAsboTid) {
      const detailLines = extractLinesFromDocObject(obj);
      const cleanAsbo = hasAsboTid ? String(asboTid).replace(/\D/g, '').trim() : undefined;
      const meta = {
        asboTreasBudgetId: cleanAsbo,
        registryDocId:
          obj.id !== undefined
            ? String(obj.id).trim()
            : detailObj?.id !== undefined
              ? String(detailObj.id).trim()
              : undefined,
        registryDocNumber:
          obj.docNumber !== undefined && String(obj.docNumber).trim()
            ? String(obj.docNumber).trim()
            : detailObj?.docNumber !== undefined && String(detailObj.docNumber).trim()
              ? String(detailObj.docNumber).trim()
              : undefined,
        registryStatus:
          typeof obj.status === 'string' && obj.status.trim()
            ? obj.status.trim()
            : typeof obj.statusName === 'string' && obj.statusName.trim()
              ? obj.statusName.trim()
              : typeof obj.state === 'string' && obj.state.trim()
                ? obj.state.trim()
                : typeof detailObj?.status === 'string' && detailObj.status.trim()
                  ? detailObj.status.trim()
                  : undefined,
        detailLines,
      };
      if (hasTid) registerId(tid, meta);
      if (hasAsboTid) registerId(asboTid, meta);
    }

    for (const key of ['enteredTreasBudgetIds', 'budgetRegistery', 'rows', 'data', 'items', 'children', 'subRows', 'childList']) {
      if (obj[key]) walkObject(obj[key]);
    }
  };

  if (typeof rawInput === 'string') {
    const trimmed = rawInput.trim();
    if (!trimmed) return matches;
    // Try JSON first in case user pasted BudgetRegistery JSON directly
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        walkObject(parsed);
        if (matches.size > 0) return matches;
      } catch {
        // Fall through to tabular text extraction
      }
    }

    const knownIdSet = new Set<string>();
    if (Array.isArray(knownDocs)) {
      for (const d of knownDocs) {
        const t = String(d.treasBudgetId || '').replace(/\D/g, '');
        const i = String(d.id || '').replace(/\D/g, '');
        if (t && t !== '0') knownIdSet.add(t);
        if (i && i !== '0') knownIdSet.add(i);
      }
    }

    const lines = trimmed.split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim()) continue;
      // Parse UzASBO Smetalar reestri tabular row:
      // [ID] [Year] [DocNumber] [Date] ... [Kazna-Klient smeta ID si]
      const cols = line
        .split(/\t+/)
        .map((c) => c.trim())
        .filter(Boolean);
      let rowDocId: string | undefined;
      let rowDocNum: string | undefined;
      let rowStatus: string | undefined;
      if (cols.length >= 4 && /^\d{5,9}$/.test(cols[0]) && /^20\d{2}$/.test(cols[1])) {
        rowDocId = cols[0];
        rowDocNum = cols[2];
        const statusCol = cols.find((c) => /to['‘’`]?langan|tasdiqlangan|qabul|принят|утверж/i.test(c));
        if (statusCol) rowStatus = statusCol;
      } else {
        const spaceHead = line.trim().match(/^(\d{5,9})\s+(20\d{2})\s+(\S+)/);
        if (spaceHead) {
          rowDocId = spaceHead[1];
          rowDocNum = spaceHead[3];
        }
      }

      // Extract standalone numeric tokens (avoiding 27-digit treasury accounts and decimal money amounts)
      const tokens = line.match(/(?<![\d.,])\d{6,12}(?![\d.,])/g) || [];
      for (const tok of tokens) {
        if (tok === rowDocId) continue;
        // Skip 7-digit expense codes (41xxxxx..49xxxxx) unless explicitly in knownIdSet
        const looksLikeExpenseCode = /^4[1-9]\d{5}$/.test(tok);
        const isKnown = knownIdSet.size > 0 && knownIdSet.has(tok);
        const isLikelyGaznaId = !looksLikeExpenseCode && tok.length >= 8 && tok.length <= 12;
        if (isKnown || isLikelyGaznaId) {
          registerId(tok, {
            registryDocId: rowDocId,
            registryDocNumber: rowDocNum,
            registryStatus: rowStatus,
          });
        }
      }
    }
    return matches;
  }

  walkObject(rawInput);
  return matches;
}

export function parsePaymentRegistryRows(rawList: unknown): MarkazPaymentRegistryRow[] {
  const arr = Array.isArray(rawList)
    ? rawList
    : rawList && typeof rawList === 'object' && Array.isArray((rawList as Record<string, unknown>).rows)
      ? ((rawList as Record<string, unknown>).rows as unknown[])
      : [];

  const rows: MarkazPaymentRegistryRow[] = [];
  for (let i = 0; i < arr.length; i++) {
    const entry = arr[i];
    if (!entry || typeof entry !== 'object') continue;
    const r = entry as Record<string, unknown>;
    const rawCode = String(r.itemOfExpenseCode ?? '').replace(/\D/g, '');
    const expenseCode = rawCode.length === 7 ? codeToSheetName(rawCode) : null;
    const docOn = String(r.docOn ?? '').trim();
    const acceptionOn = String(r.acceptionOn ?? docOn).trim();
    const monthIdx = parseDateMonth(acceptionOn) ?? parseDateMonth(docOn) ?? 11;

    rows.push({
      id: String(r.id ?? `pr-${i + 1}`),
      docNumber: String(r.docNumber ?? ''),
      docOn,
      acceptionOn,
      monthIdx,
      docSum: round2(parseNumber(r.docSum ?? 0)),
      expenseCode,
      contractorPayee: String(r.contractorPayee ?? r.payee ?? '').trim(),
      contractorInn: String(r.contractorInn ?? '').trim(),
      contract: String(r.contract ?? '').trim(),
      details: String(r.details ?? '').trim(),
      status: String(r.status ?? '').trim(),
      treasStatus: String(r.treasStatus ?? '').trim(),
    });
  }

  return rows;
}

/**
 * Parses Markaz UzASBO JSON payloads:
 * - Combined `uzasbo_markaz_*.json` bundle (Forma №2 + TreasBudget/GetList+Get/{id} + PaymentRegistry/GetList)
 * - Standalone `GetReportFormN2` JSON response
 * - Standalone `TreasBudget/GetList`, single `TreasBudget/Get/{id}`, or `BudgetRegistery/GetList` JSON
 * - Standalone `PaymentRegistry/GetList` JSON
 */
export function parseMarkazBundleJson(rawJson: unknown): ParsedMarkazBundle {
  const empty: ParsedMarkazBundle = {
    accountCode: DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT,
    accountId: DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT_ID,
    exportedAt: null,
    endDate: null,
    hasForma2: false,
    forma2Raw: null,
    forma2Count: 0,
    budgetDocs: [],
    paymentRegistryRows: [],
  };

  if (!rawJson || typeof rawJson !== 'object') return empty;

  if (Array.isArray(rawJson)) {
    const first = rawJson[0] as Record<string, unknown> | undefined;
    if (first && ('itemOfExpenseCode' in first && ('restAmount' in first || 'budgetAmount' in first))) {
      return {
        ...empty,
        hasForma2: true,
        forma2Raw: rawJson,
        forma2Count: rawJson.length,
      };
    }
    if (first && ('contractorPayee' in first || 'acceptionOn' in first)) {
      return {
        ...empty,
        paymentRegistryRows: parsePaymentRegistryRows(rawJson),
      };
    }
    if (first && ('treasId' in first || 'treasBudgetId' in first || 'budgetType' in first || 'lines' in first || 'tables' in first)) {
      return {
        ...empty,
        budgetDocs: parseBudgetRegisteryDocs(rawJson, 'uzasbo_json'),
      };
    }
    return empty;
  }

  const obj = rawJson as Record<string, unknown>;
  const accountCode = String(
    obj.settlementAccount ??
      obj.settlementAccountCode ??
      (obj.account as Record<string, unknown> | undefined)?.code ??
      DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT
  );
  const rawAccId =
    obj.orgSettlementAccountId ??
    obj.settlementAccountId ??
    (obj.account as Record<string, unknown> | undefined)?.id ??
    null;
  const accountId = rawAccId !== null && Number.isFinite(Number(rawAccId)) ? Number(rawAccId) : null;
  const exportedAt = typeof obj.exportedAt === 'string' ? obj.exportedAt : null;
  const endDate = typeof obj.endDate === 'string' ? obj.endDate : null;

  // Detect single TreasBudget/Get/{id} payload (has `tables` array directly)
  if (Array.isArray(obj.tables) && !obj.forma2Rows && !obj.treasBudgets && !obj.budgetRegistery) {
    return {
      ...empty,
      accountCode,
      accountId,
      budgetDocs: parseBudgetRegisteryDocs([obj], 'uzasbo_json', accountCode),
    };
  }

  // Detect Forma №2 payload
  let forma2Raw: unknown = null;
  let forma2Count = 0;
  if (Array.isArray(obj.forma2Rows)) {
    forma2Raw = obj.forma2Rows;
    forma2Count = obj.forma2Rows.length;
  } else if (obj.forma2 && typeof obj.forma2 === 'object') {
    const f2Obj = obj.forma2 as Record<string, unknown>;
    const rows = Array.isArray(f2Obj.rows) ? f2Obj.rows : Array.isArray(obj.forma2) ? obj.forma2 : [];
    if (rows.length > 0) {
      forma2Raw = rows;
      forma2Count = rows.length;
    }
  } else if (Array.isArray(obj.rows) && obj.rows.length > 0) {
    const first = obj.rows[0] as Record<string, unknown>;
    if (first && ('itemOfExpenseCode' in first && ('restAmount' in first || 'budgetAmount' in first))) {
      forma2Raw = obj.rows;
      forma2Count = obj.rows.length;
    }
  }

  // Detect TreasBudget / BudgetRegistery payload
  let budgetDocs: BudgetChangeDoc[] = [];
  let hasRegistryMatch = false;
  let enteredRegistryCount = 0;

  if (obj.treasBudgets) {
    budgetDocs = parseBudgetRegisteryDocs(obj.treasBudgets, 'uzasbo_json', accountCode);
    if (obj.budgetRegistery || obj.enteredTreasBudgetIds) {
      const regMatches = extractEnteredRegistryMatches(
        {
          budgetRegistery: obj.budgetRegistery,
          enteredTreasBudgetIds: obj.enteredTreasBudgetIds,
        },
        budgetDocs
      );
      const hasRegRows =
        (Array.isArray(obj.budgetRegistery) && obj.budgetRegistery.length > 0) ||
        (Array.isArray(obj.enteredTreasBudgetIds) && obj.enteredTreasBudgetIds.length > 0);
      if (hasRegRows || regMatches.size > 0) {
        hasRegistryMatch = true;
        budgetDocs = budgetDocs.map((doc) => {
          const cleanTid = String(doc.treasBudgetId || '').replace(/\D/g, '');
          const cleanId = String(doc.id || '').replace(/\D/g, '');
          const match = (cleanTid && regMatches.get(cleanTid)) || (cleanId && regMatches.get(cleanId)) || null;
          if (match) {
            enteredRegistryCount += 1;
            let mergedLines = doc.lines;
            if (match.detailLines && match.detailLines.length > 0) {
              if (mergedLines.length === 0) {
                mergedLines = match.detailLines;
              } else {
                const regLineBySheet = new Map(match.detailLines.map((l) => [l.sheet, l]));
                mergedLines = mergedLines.map((line) => {
                  const rl = regLineBySheet.get(line.sheet);
                  if (rl?.orgAllocations && rl.orgAllocations.length > 0) {
                    return {
                      ...line,
                      title: line.title || rl.title,
                      orgAllocations: rl.orgAllocations,
                    };
                  }
                  return line;
                });
              }
            }
            return {
              ...doc,
              lines: mergedLines,
              alreadyEntered: true,
              registryDocId: match.registryDocId || doc.registryDocId,
              registryDocNumber: match.registryDocNumber || doc.registryDocNumber,
              registryStatus: match.registryStatus || doc.registryStatus,
            };
          }
          return {
            ...doc,
            alreadyEntered: false,
          };
        });
      }
    }
  } else if (obj.budgetRegistery) {
    budgetDocs = parseBudgetRegisteryDocs(obj.budgetRegistery, 'uzasbo_json', accountCode);
  } else if (Array.isArray(obj.budgetDocs)) {
    budgetDocs = parseBudgetRegisteryDocs(obj.budgetDocs, 'uzasbo_json', accountCode);
  } else if (Array.isArray(obj.rows) && obj.rows.length > 0 && !forma2Raw) {
    const first = obj.rows[0] as Record<string, unknown>;
    if (first && ('treasId' in first || 'treasBudgetId' in first || 'budgetType' in first)) {
      budgetDocs = parseBudgetRegisteryDocs(obj.rows, 'uzasbo_json', accountCode);
    }
  }

  // Detect PaymentRegistry/GetList payload
  let paymentRegistryRows: MarkazPaymentRegistryRow[] = [];
  if (obj.paymentRegistryRows || obj.paymentRegistry) {
    paymentRegistryRows = parsePaymentRegistryRows(obj.paymentRegistryRows ?? obj.paymentRegistry);
  } else if (Array.isArray(obj.rows) && obj.rows.length > 0 && !forma2Raw && budgetDocs.length === 0) {
    const first = obj.rows[0] as Record<string, unknown>;
    if (first && ('contractorPayee' in first || 'acceptionOn' in first)) {
      paymentRegistryRows = parsePaymentRegistryRows(obj.rows);
    }
  }

  return {
    accountCode,
    accountId,
    exportedAt,
    endDate,
    hasForma2: forma2Count > 0,
    forma2Raw,
    forma2Count,
    budgetDocs,
    paymentRegistryRows,
    ...(hasRegistryMatch ? { hasRegistryMatch, enteredRegistryCount } : {}),
  };
}

/**
 * Aggregates official G'azna-klient deltas across official documents per (modda, month).
 * By default (`excludeEntered = true`), documents marked by the economist as `alreadyEntered`
 * (allaqachon Smetada terilgan) are excluded from pending redistribution targets!
 */
export function aggregateOfficialDeltas(
  docs: BudgetChangeDoc[],
  options: { excludeEntered?: boolean } = {}
): OfficialModdaMonthTarget[] {
  const excludeEntered = options.excludeEntered ?? true;
  const activeDocs = excludeEntered ? docs.filter((d) => !d.alreadyEntered) : docs;

  const minMonthBySheet = new Map<string, number>();
  const titleBySheet = new Map<string, string>();
  const rawCodeBySheet = new Map<string, string>();

  const aggMap = new Map<
    string,
    {
      sheet: string;
      rawCode: string;
      title: string;
      monthIdx: number;
      officialDelta: number;
      docIds: Set<string>;
      docRefs: Set<string>;
    }
  >();

  for (const doc of activeDocs) {
    for (const line of doc.lines) {
      if (line.title && !titleBySheet.has(line.sheet)) titleBySheet.set(line.sheet, line.title);
      rawCodeBySheet.set(line.sheet, line.rawCode);

      for (const [mStr, rawVal] of Object.entries(line.monthlyDeltas)) {
        const monthIdx = Number(mStr);
        const val = round2(rawVal);
        if (monthIdx < 1 || monthIdx > 12) continue;

        const prevMin = minMonthBySheet.get(line.sheet);
        if (prevMin === undefined || monthIdx < prevMin) {
          minMonthBySheet.set(line.sheet, monthIdx);
        }

        const key = `${line.sheet}|${monthIdx}`;
        let bucket = aggMap.get(key);
        if (!bucket) {
          bucket = {
            sheet: line.sheet,
            rawCode: line.rawCode,
            title: line.title || titleBySheet.get(line.sheet) || '',
            monthIdx,
            officialDelta: 0,
            docIds: new Set<string>(),
            docRefs: new Set<string>(),
          };
          aggMap.set(key, bucket);
        }
        bucket.officialDelta = round2(bucket.officialDelta + val);
        bucket.docIds.add(doc.id);
        bucket.docRefs.add(doc.treasBudgetId || doc.docNumber);
      }
    }
  }

  return Array.from(aggMap.values())
    .map((b) => ({
      key: `${b.sheet}|${b.monthIdx}`,
      sheet: b.sheet,
      rawCode: b.rawCode,
      title: b.title || titleBySheet.get(b.sheet) || '',
      monthIdx: b.monthIdx,
      minAllowedMonth: minMonthBySheet.get(b.sheet) ?? b.monthIdx,
      officialDelta: b.officialDelta,
      docIds: Array.from(b.docIds),
      docRefs: Array.from(b.docRefs),
    }))
    .sort((a, b) => a.sheet.localeCompare(b.sheet) || a.monthIdx - b.monthIdx);
}

/**
 * Returns the eligible redistribution months (`minMonth .. 12`) for a given modda
 * based on active (unentered) official G'azna-klient documents ("shu va undan keyingi oylar").
 */
export function getEligibleMonthsForCode(
  docs: BudgetChangeDoc[],
  sheet: string,
  excludeEntered = true
): number[] {
  const activeDocs = excludeEntered ? docs.filter((d) => !d.alreadyEntered) : docs;
  let minMonth = 13;
  for (const doc of activeDocs) {
    for (const line of doc.lines) {
      if (line.sheet !== sheet) continue;
      for (const mStr of Object.keys(line.monthlyDeltas)) {
        const m = Number(mStr);
        if (m >= 1 && m <= 12 && m < minMonth) minMonth = m;
      }
    }
  }
  if (minMonth > 12) return [];
  const res: number[] = [];
  for (let m = minMonth; m <= 12; m++) res.push(m);
  return res;
}

/**
 * Compares official G'azna-klient total delta for `(sheet, monthIdx)` against
 * changes ALREADY present in the uploaded Smeta workbook (`Delta` or `Plus - Minus` columns)
 * so the economist immediately sees whether it has already been entered (`Terilgan`) or not (`Terilmagan`).
 */
export function compareOfficialVsSmetaExistingDelta(
  smetaInfo: SmetaWorkbookInfo | null,
  sheet: string,
  monthIdx: number,
  officialDelta: number,
  bogchalar: KindergartenInfo[]
): SmetaDeltaComparison {
  const target = round2(officialDelta);
  const layout = smetaInfo?.layouts[sheet];
  if (!layout) {
    return {
      smetaExistingDelta: 0,
      nonZeroMttCount: 0,
      unenteredDelta: target,
      status: Math.abs(target) < 0.01 ? 'entered' : 'unentered',
    };
  }

  let smetaExistingDelta = 0;
  let nonZeroMttCount = 0;
  for (const b of bogchalar) {
    if (layout.rowMap[b.num] === undefined) continue;
    const d =
      layout.existingValues[`Delta:${b.num}:${monthIdx}`] !== undefined
        ? layout.existingValues[`Delta:${b.num}:${monthIdx}`]
        : (layout.existingValues[`Plus:${b.num}:${monthIdx}`] ?? 0) -
          (layout.existingValues[`Minus:${b.num}:${monthIdx}`] ?? 0);
    if (Math.abs(d) >= 0.01) {
      nonZeroMttCount++;
      smetaExistingDelta += d;
    }
  }
  smetaExistingDelta = round2(smetaExistingDelta);
  const unenteredDelta = round2(target - smetaExistingDelta);

  let status: SmetaDeltaComparison['status'] = 'unentered';
  if (Math.abs(unenteredDelta) < 1) {
    status = 'entered';
  } else if (Math.abs(smetaExistingDelta) >= 1) {
    status = 'partial';
  }

  return {
    smetaExistingDelta,
    nonZeroMttCount,
    unenteredDelta,
    status,
  };
}

/**
 * Strictly validates the core treasury invariant:
 * Sum of 32 MTT redistributions MUST equal the official G'azna-klient delta (diff === 0).
 */
export function validateDistributionBalance(
  officialDelta: number,
  allocations: Record<number, number>
): DistributionBalanceCheck {
  const target = round2(officialDelta);
  let allocatedSum = 0;
  let nonZeroCount = 0;

  for (const raw of Object.values(allocations)) {
    const val = round2(raw);
    if (Math.abs(val) >= 0.01) {
      nonZeroCount++;
      allocatedSum += val;
    }
  }
  allocatedSum = round2(allocatedSum);
  const diff = round2(target - allocatedSum);

  return {
    officialDelta: target,
    allocatedSum,
    diff,
    isBalanced: Math.abs(diff) < 0.01,
    nonZeroCount,
  };
}

/**
 * Generates transparent, advisory-only 32-MTT allocation SUGGESTIONS (`Takliflar`)
 * without EVER mutating or auto-applying changes to Smeta!
 *
 * - For `targetDelta > 0` (qo‘shish): prioritizes MTTs with deficit (`Qoldiq < 0`) first,
 *   then MTTs with lowest remaining Qoldiq buffer (`Ehtiyoj yuqori`).
 * - For `targetDelta < 0` (kamaytirish): suggests taking ONLY from MTTs with highest safe
 *   surplus Qoldiq (`Bo‘sh qoldiq yuqori`), capped so no MTT is pushed into negative Qoldiq.
 * - For `targetDelta === 0` (ichki qayta taqsimot): if deficits exist, suggests shifting
 *   surplus from the highest-Qoldiq MTT(s) to cover deficit MTT(s) with exact net sum `0`.
 */
export function buildSmartAllocationSuggestions(
  targetDelta: number,
  smetaInfo: SmetaWorkbookInfo | null,
  sheet: string,
  monthIdx: number,
  bogchalar: KindergartenInfo[]
): Record<number, SmartAllocationSuggestion> {
  const target = round2(targetDelta);
  const out: Record<number, SmartAllocationSuggestion> = {};
  if (bogchalar.length === 0) return out;

  const layout = smetaInfo?.layouts[sheet];
  const items = bogchalar
    .filter((b) => !layout || layout.rowMap[b.num] !== undefined)
    .map((b) => {
      const smeta = layout?.existingValues[`Smeta:${b.num}:${monthIdx}`] ?? 0;
      const qoldiq = layout?.existingValues[`Qoldiq:${b.num}:${monthIdx}`] ?? 0;
      const ratio = smeta > 0 ? qoldiq / smeta : 1;
      return { num: b.num, smeta, qoldiq, ratio };
    });

  if (items.length === 0) return out;

  const isWhole = Math.abs(target - Math.round(target)) < 0.001;
  const scale = isWhole ? 1 : 100;

  // Case A: Net zero internal transfer — cover deficit MTTs from highest-surplus MTTs
  if (Math.abs(target) < 0.01) {
    const deficits = items
      .filter((i) => i.qoldiq < -0.01)
      .sort((a, b) => a.qoldiq - b.qoldiq);
    const surpluses = items
      .filter((i) => i.qoldiq > 0.01)
      .sort((a, b) => b.qoldiq - a.qoldiq);

    if (deficits.length === 0 || surpluses.length === 0) return out;

    const totalNeed = round2(deficits.reduce((acc, d) => acc + Math.abs(d.qoldiq), 0));
    const totalAvail = round2(surpluses.reduce((acc, s) => acc + s.qoldiq, 0));
    const transferable = round2(Math.min(totalNeed, totalAvail));
    if (transferable < 0.01) return out;

    let remainGive = transferable;
    for (const d of deficits) {
      if (remainGive < 0.01) break;
      const give = round2(Math.min(Math.abs(d.qoldiq), remainGive));
      if (give >= 0.01) {
        out[d.num] = {
          bogchaNum: d.num,
          suggestedDelta: give,
          reason: 'Kamomadni yopish (qoldiq manfiy)',
          priority: 'high',
        };
        remainGive = round2(remainGive - give);
      }
    }

    let remainTake = round2(transferable - remainGive);
    for (const s of surpluses) {
      if (remainTake < 0.01) break;
      const take = round2(Math.min(s.qoldiq, remainTake));
      if (take >= 0.01) {
        out[s.num] = {
          bogchaNum: s.num,
          suggestedDelta: -take,
          reason: 'Yuqori bo‘sh qoldiqdan o‘tkazish',
          priority: 'medium',
        };
        remainTake = round2(remainTake - take);
      }
    }
    return out;
  }

  // Case B: Reduction (target < 0) — take from highest surplus Qoldiq MTTs without creating deficit
  if (target < 0) {
    const absNeed = round2(Math.abs(target));
    const donors = items
      .filter((i) => i.qoldiq > 0.01)
      .sort((a, b) => b.qoldiq - a.qoldiq || a.num - b.num);

    if (donors.length === 0) return out;

    // Pick top surplus donors (up to 6 or enough to cover safely using <= 50% of each donor's balance where possible)
    let chosen: typeof donors = [];
    let safeCap = 0;
    for (const d of donors) {
      chosen.push(d);
      safeCap += d.qoldiq * 0.5;
      if (safeCap >= absNeed && chosen.length >= Math.min(4, donors.length)) break;
    }
    if (chosen.reduce((a, b) => a + b.qoldiq, 0) < absNeed) {
      chosen = donors;
    }

    const totalDonorBalance = chosen.reduce((acc, d) => acc + d.qoldiq, 0);
    if (totalDonorBalance <= 0) return out;

    const absUnits = Math.round(absNeed * scale);
    const exact = chosen.map((d) => {
      const share = (absUnits * d.qoldiq) / totalDonorBalance;
      const cap = Math.floor(d.qoldiq * scale);
      return { d, exact: Math.min(share, cap), cap };
    });
    const floored = exact.map((e) => Math.floor(e.exact));
    let rem = absUnits - floored.reduce((a, b) => a + b, 0);

    const order = exact
      .map((e, idx) => ({ idx, frac: e.exact - floored[idx], room: e.cap - floored[idx] }))
      .sort((a, b) => b.frac - a.frac || b.room - a.room);

    for (let pass = 0; pass < 3 && rem > 0; pass++) {
      for (const o of order) {
        if (rem <= 0) break;
        const room = exact[o.idx].cap - floored[o.idx];
        if (room > 0) {
          const add = pass === 0 ? 1 : Math.min(rem, room);
          floored[o.idx] += add;
          rem -= add;
        }
      }
    }

    chosen.forEach((d, idx) => {
      const take = round2(floored[idx] / scale);
      if (take >= 0.01) {
        out[d.num] = {
          bogchaNum: d.num,
          suggestedDelta: -take,
          reason: d.ratio >= 0.85 ? 'Bo‘sh qoldiq yuqori (85%+)' : 'Yetarli bo‘sh qoldiq mavjud',
          priority: idx < 2 ? 'high' : 'medium',
        };
      }
    });
    return out;
  }

  // Case C: Addition (target > 0) — cover deficit MTTs first, then highest-need (lowest Qoldiq/Smeta ratio) MTTs
  let remaining = target;
  const deficits = items.filter((i) => i.qoldiq < -0.01).sort((a, b) => a.qoldiq - b.qoldiq);

  for (const d of deficits) {
    if (remaining < 0.01) break;
    const cover = round2(Math.min(Math.abs(d.qoldiq), remaining));
    if (cover >= 0.01) {
      out[d.num] = {
        bogchaNum: d.num,
        suggestedDelta: cover,
        reason: 'Kamomadni yopish (ustuvor)',
        priority: 'high',
      };
      remaining = round2(remaining - cover);
    }
  }

  if (remaining >= 0.01) {
    // Select MTTs with lowest remaining Qoldiq ratio (highest budget consumption)
    const candidates = items
      .filter((i) => !out[i.num])
      .sort((a, b) => a.ratio - b.ratio || a.qoldiq - b.qoldiq || a.num - b.num);
    const activeSet = candidates.length > 0 ? candidates.slice(0, Math.min(8, candidates.length)) : items.slice(0, Math.min(8, items.length));

    const weights = activeSet.map((c) => Math.max(0.05, 1.15 - Math.max(0, Math.min(1, c.ratio))));
    const wSum = weights.reduce((a, b) => a + b, 0);
    const remUnits = Math.round(remaining * scale);
    const exactUnits = weights.map((w) => (remUnits * w) / wSum);
    const floored = exactUnits.map((u) => Math.floor(u));
    let left = remUnits - floored.reduce((a, b) => a + b, 0);

    const order = exactUnits
      .map((u, idx) => ({ idx, frac: u - floored[idx] }))
      .sort((a, b) => b.frac - a.frac);
    for (let i = 0; i < left && i < order.length; i++) {
      floored[order[i].idx] += 1;
    }

    activeSet.forEach((c, idx) => {
      const add = round2(floored[idx] / scale);
      if (add >= 0.01) {
        const prev = out[c.num];
        const pctLeft = Math.round(Math.max(0, Math.min(100, c.ratio * 100)));
        out[c.num] = {
          bogchaNum: c.num,
          suggestedDelta: round2((prev?.suggestedDelta ?? 0) + add),
          reason: prev
            ? prev.reason
            : pctLeft <= 25
              ? `Qoldiq kam (${pctLeft}% qolgan)`
              : `Xarajat faol (${pctLeft}% qoldiq)`,
          priority: pctLeft <= 25 ? 'high' : 'medium',
        };
      }
    });
  }

  return out;
}

/**
 * Automatically distributes `officialDelta` across kindergartens proportionally to their
 * current Smeta, current Qoldiq, or equally — using largest-remainder rounding so that
 * `sum(allocations) === officialDelta` to the exact so'm (or tiyin).
 */
export function autoDistributeProportionally(
  officialDelta: number,
  smetaInfo: SmetaWorkbookInfo | null,
  sheet: string,
  monthIdx: number,
  bogchalar: KindergartenInfo[],
  mode: 'smeta' | 'qoldiq' | 'equal' = 'smeta'
): Record<number, number> {
  const target = round2(officialDelta);
  const result: Record<number, number> = {};
  if (Math.abs(target) < 0.01 || bogchalar.length === 0) return result;

  const layout = smetaInfo?.layouts[sheet];
  const nums = bogchalar
    .map((b) => b.num)
    .filter((n) => !layout || layout.rowMap[n] !== undefined);
  if (nums.length === 0) return result;

  const weights = nums.map((bNum) => {
    if (mode === 'equal' || !layout) return 1;
    if (mode === 'qoldiq') {
      const q = layout.existingValues[`Qoldiq:${bNum}:${monthIdx}`] ?? 0;
      return Math.max(0, q);
    }
    const s = layout.existingValues[`Smeta:${bNum}:${monthIdx}`] ?? 0;
    return Math.max(0, s);
  });

  const weightSum = weights.reduce((a, b) => a + b, 0);
  const effectiveWeights = weightSum > 0 ? weights : nums.map(() => 1);
  const effectiveTotal = effectiveWeights.reduce((a, b) => a + b, 0);

  const isWhole = Math.abs(target - Math.round(target)) < 0.001;
  const scale = isWhole ? 1 : 100;
  const sign = target >= 0 ? 1 : -1;
  const absUnits = Math.round(Math.abs(target) * scale);

  const exactUnits = effectiveWeights.map((w) => (absUnits * w) / effectiveTotal);
  const floored = exactUnits.map((u) => Math.floor(u));
  const remainder = absUnits - floored.reduce((a, b) => a + b, 0);

  const order = exactUnits
    .map((u, idx) => ({ idx, frac: u - Math.floor(u), weight: effectiveWeights[idx] }))
    .sort((a, b) => b.frac - a.frac || b.weight - a.weight || a.idx - b.idx);

  for (let i = 0; i < remainder && i < order.length; i++) {
    floored[order[i].idx] += 1;
  }

  nums.forEach((bNum, idx) => {
    const val = round2((sign * floored[idx]) / scale);
    if (Math.abs(val) >= 0.01) {
      result[bNum] = val;
    }
  });

  return result;
}

/**
 * Converts ONLY balanced (`isBalanced === true`) and explicitly confirmed (`applied === true`)
 * MttRedistributionPlans into surgical `SmetaChangeEntry[]` entries targeting
 * `Delta` (+/-) or split `Plus` (+) / `Minus` (-) columns in the Smeta workbook.
 */
export function buildDeltaSmetaChanges(
  smetaInfo: SmetaWorkbookInfo | null,
  plans: MttRedistributionPlan[],
  bogchalar: KindergartenInfo[]
): SmetaChangeEntry[] {
  if (!smetaInfo || plans.length === 0) return [];

  const validBogchalar = new Set(bogchalar.map((b) => b.num));
  const changes: SmetaChangeEntry[] = [];

  for (const plan of plans) {
    if (!plan.applied) continue;
    const check = validateDistributionBalance(plan.officialDelta, plan.allocations);
    if (!check.isBalanced) continue;

    const layout = smetaInfo.layouts[plan.sheet];
    if (!layout) continue;
    const mc = layout.monthCols[plan.monthIdx];
    if (!mc) continue;

    const hasCombinedDelta = mc.Delta !== undefined;
    const hasSplitPlusMinus = mc.Plus !== undefined || mc.Minus !== undefined;
    if (!hasCombinedDelta && !hasSplitPlusMinus) continue;

    for (const [bStr, rawAmt] of Object.entries(plan.allocations)) {
      const bogchaNum = Number(bStr);
      if (!validBogchalar.has(bogchaNum)) continue;
      const amt = round2(rawAmt);
      if (Math.abs(amt) < 0.01) continue;

      const row = layout.rowMap[bogchaNum];
      if (!row) continue;

      if (hasCombinedDelta && mc.Delta !== undefined) {
        const oldVal = round2(layout.existingValues[`Delta:${bogchaNum}:${plan.monthIdx}`] ?? 0);
        const newVal = round2(oldVal + amt);
        changes.push({
          sheet: plan.sheet,
          monthIdx: plan.monthIdx,
          monthName: MONTHS_UZ[plan.monthIdx - 1],
          bogchaNum,
          colKey: 'Delta',
          row,
          col: mc.Delta,
          oldVal,
          newVal,
          delta: amt,
        });
      } else if (amt > 0 && mc.Plus !== undefined) {
        const oldVal = round2(layout.existingValues[`Plus:${bogchaNum}:${plan.monthIdx}`] ?? 0);
        const newVal = round2(oldVal + amt);
        changes.push({
          sheet: plan.sheet,
          monthIdx: plan.monthIdx,
          monthName: MONTHS_UZ[plan.monthIdx - 1],
          bogchaNum,
          colKey: 'Plus',
          row,
          col: mc.Plus,
          oldVal,
          newVal,
          delta: amt,
        });
      } else if (amt < 0 && mc.Minus !== undefined) {
        const mag = round2(Math.abs(amt));
        const oldVal = round2(layout.existingValues[`Minus:${bogchaNum}:${plan.monthIdx}`] ?? 0);
        const newVal = round2(oldVal + mag);
        changes.push({
          sheet: plan.sheet,
          monthIdx: plan.monthIdx,
          monthName: MONTHS_UZ[plan.monthIdx - 1],
          bogchaNum,
          colKey: 'Minus',
          row,
          col: mc.Minus,
          oldVal,
          newVal,
          delta: mag,
        });
      }
    }
  }

  changes.sort(
    (a, b) => a.sheet.localeCompare(b.sheet) || a.monthIdx - b.monthIdx || a.bogchaNum - b.bogchaNum
  );
  return changes;
}

/**
 * Generates realistic demo G'azna-klient TreasBudget documents modeled directly on the
 * user's real UzASBO Markaz screenshots (ID 301573291 on 18.11.2026 & ID 301560473).
 */
export function createDemoBudgetChangeDocs(): BudgetChangeDoc[] {
  return [
    {
      id: '2250355',
      docNumber: '391',
      docOn: '18.11.2026',
      signDate: '18.11.2026',
      docMonth: 11,
      treasBudgetId: '301573291',
      budgetType: 'Документ на изменение',
      status: 'Принят к исполнению',
      docSum: 0,
      settlementAccount: DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT,
      source: 'demo',
      alreadyEntered: false,
      lines: [
        {
          sheet: '42 52 110',
          rawCode: '4252110',
          title: 'Xo‘jalik va tovar-moddiy zahiralar (qog‘ozdan tashqari)',
          monthlyDeltas: { 11: -520337, 12: 520337 },
          annualTotal: 0,
        },
        {
          sheet: '42 21 000',
          rawCode: '4221000',
          title: 'Elektr energiyasi',
          monthlyDeltas: { 11: 15000000 },
          annualTotal: 15000000,
        },
      ],
    },
    {
      id: '2248102',
      docNumber: '360',
      docOn: '12.11.2026',
      signDate: '12.11.2026',
      docMonth: 11,
      treasBudgetId: '301560473',
      budgetType: 'Документ на изменение',
      status: 'Принят к исполнению',
      docSum: -15000000,
      settlementAccount: DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT,
      source: 'demo',
      alreadyEntered: true,
      registryDocId: '3304984',
      registryDocNumber: '367',
      registryStatus: "To'langan",
      lines: [
        {
          sheet: '42 22 000',
          rawCode: '4222000',
          title: 'Tabiiy gaz',
          monthlyDeltas: { 11: -15000000 },
          annualTotal: -15000000,
          orgAllocations: [
            {
              organization: '1-son MTM',
              bogchaNum: 1,
              monthlyDeltas: { 11: -5000000 },
              annualTotal: -5000000,
            },
            {
              organization: '5-son MTM',
              bogchaNum: 5,
              monthlyDeltas: { 11: -6000000 },
              annualTotal: -6000000,
            },
            {
              organization: '9-son MTM',
              bogchaNum: 9,
              monthlyDeltas: { 11: -4000000 },
              annualTotal: -4000000,
            },
          ],
        },
      ],
    },
  ];
}
