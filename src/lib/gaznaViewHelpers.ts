import { EXPENSE_CODE_LABELS } from './bogchalar';
import { BudgetChangeDoc, BudgetOrgAllocation } from './smetaDistribution';

export interface GaznaDocLineView {
  sheet: string; // e.g. "42 52 110"
  rawCode: string; // e.g. "4252110"
  title: string;
  monthlyDeltas: Record<number, number>; // 1..12
  annualTotal: number;
  orgAllocations?: BudgetOrgAllocation[];
}

/**
 * Sanitized read-only representation of an official UzASBO G'azna-klient (TreasBudget)
 * document safe to share with both Economist and Accountant roles.
 * Strictly excludes Economist-only workflow flags (`alreadyEntered`, redistribution plans, etc.).
 */
export interface GaznaDocView {
  id: string;
  docNumber: string;
  docOn: string;
  signDate?: string;
  docMonth: number;
  treasBudgetId: string;
  budgetType: string;
  status: string;
  docSum: number;
  settlementAccount: string;
  enteredInRegistry: boolean;
  registryDocId?: string;
  registryDocNumber?: string;
  registryStatus?: string;
  lines: GaznaDocLineView[];
}

export interface GaznaDocFilter {
  accountCode?: string; // 'ALL' or 27-digit account code
  budgetType?: string; // 'ALL' or specific budgetType
  sheet?: string; // 'ALL' or exact expense code sheet e.g. "42 21 000"
  month?: number | 'ALL'; // 1..12 or 'ALL'
  entryState?: 'ALL' | 'entered' | 'pending';
  query?: string;
}

export interface GaznaAggregatedDocEntry {
  docId: string;
  docNumber: string;
  docOn: string;
  signDate?: string;
  treasBudgetId: string;
  budgetType: string;
  status: string;
  settlementAccount: string;
  months: Record<number, number>; // 1..12
  annualTotal: number;
}

export interface GaznaAggregatedRow {
  sheet: string;
  rawCode: string;
  title: string;
  months: Record<number, number>; // 1..12
  annualTotal: number;
  docCount: number;
  entries: GaznaAggregatedDocEntry[];
}

export interface GaznaAggregatedMatrix {
  rows: GaznaAggregatedRow[];
  totalsByMonth: Record<number, number>; // 1..12
  grandTotal: number;
}

export interface GaznaExpenseOption {
  sheet: string;
  title: string;
  docCount: number;
}

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

/**
 * Parses DD.MM.YYYY or YYYY-MM-DD into a sortable integer YYYYMMDD (0 if invalid).
 */
export function parseDocDateSortKey(dateStr?: string): number {
  if (!dateStr) return 0;
  const s = dateStr.trim();
  const dmy = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (dmy) {
    return Number(dmy[3]) * 10000 + Number(dmy[2]) * 100 + Number(dmy[1]);
  }
  const ymd = s.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
  if (ymd) {
    return Number(ymd[1]) * 10000 + Number(ymd[2]) * 100 + Number(ymd[3]);
  }
  return 0;
}

/**
 * Projects Economist's BudgetChangeDoc[] into a strictly sanitized, newest-first
 * GaznaDocView[] array suitable for publishing to the Accountant portal.
 */
export function sanitizeGaznaDocsForAccountant(docs: BudgetChangeDoc[]): GaznaDocView[] {
  const sanitized: GaznaDocView[] = docs.map((d) => {
    const cleanLines: GaznaDocLineView[] = (Array.isArray(d.lines) ? d.lines : []).map((l) => {
      const cleanMonths: Record<number, number> = {};
      let sum = 0;
      for (const [mStr, rawVal] of Object.entries(l.monthlyDeltas || {})) {
        const m = Number(mStr);
        const val = round2(Number(rawVal) || 0);
        if (m >= 1 && m <= 12 && Math.abs(val) >= 0.005) {
          cleanMonths[m] = val;
          sum = round2(sum + val);
        }
      }
      const cleanOrgs: BudgetOrgAllocation[] = (Array.isArray(l.orgAllocations) ? l.orgAllocations : [])
        .map((org) => {
          const cleanOrgMonths: Record<number, number> = {};
          let oSum = 0;
          for (const [mStr, rawVal] of Object.entries(org.monthlyDeltas || {})) {
            const m = Number(mStr);
            const val = round2(Number(rawVal) || 0);
            if (m >= 1 && m <= 12 && Math.abs(val) >= 0.005) {
              cleanOrgMonths[m] = val;
              oSum = round2(oSum + val);
            }
          }
          return {
            organization: String(org.organization || '').trim(),
            ...(org.organizationId ? { organizationId: String(org.organizationId) } : {}),
            ...(org.bogchaNum !== undefined ? { bogchaNum: org.bogchaNum } : {}),
            monthlyDeltas: cleanOrgMonths,
            annualTotal: Number.isFinite(org.annualTotal) ? round2(org.annualTotal) : oSum,
          };
        })
        .filter((o) => o.organization.length > 0);

      return {
        sheet: String(l.sheet || ''),
        rawCode: String(l.rawCode || '').replace(/\D/g, ''),
        title: String(l.title || EXPENSE_CODE_LABELS[l.sheet] || '').trim(),
        monthlyDeltas: cleanMonths,
        annualTotal: Number.isFinite(l.annualTotal) ? round2(l.annualTotal) : sum,
        ...(cleanOrgs.length > 0 ? { orgAllocations: cleanOrgs } : {}),
      };
    });

    const linesSum = round2(cleanLines.reduce((acc, l) => acc + l.annualTotal, 0));
    const headerSum = round2(Number(d.docSum) || 0);
    const effectiveDocSum = cleanLines.length > 0 ? linesSum : headerSum;

    return {
      id: String(d.id || ''),
      docNumber: String(d.docNumber || ''),
      docOn: String(d.docOn || ''),
      ...(d.signDate ? { signDate: String(d.signDate) } : {}),
      docMonth: Math.max(1, Math.min(12, Number(d.docMonth) || 1)),
      treasBudgetId: String(d.treasBudgetId || ''),
      budgetType: String(d.budgetType || 'Документ на изменение'),
      status: String(d.status || ''),
      docSum: effectiveDocSum,
      settlementAccount: String(d.settlementAccount || ''),
      enteredInRegistry: Boolean(d.alreadyEntered),
      ...(d.registryDocId ? { registryDocId: String(d.registryDocId) } : {}),
      ...(d.registryDocNumber ? { registryDocNumber: String(d.registryDocNumber) } : {}),
      ...(d.registryStatus ? { registryStatus: String(d.registryStatus) } : {}),
      lines: cleanLines,
    };
  });

  return sanitized.sort((a, b) => {
    const dateDiff =
      parseDocDateSortKey(b.docOn || b.signDate) - parseDocDateSortKey(a.docOn || a.signDate);
    if (dateDiff !== 0) return dateDiff;
    return b.id.localeCompare(a.id, undefined, { numeric: true });
  });
}

export function collectGaznaExpenseOptions(docs: GaznaDocView[]): GaznaExpenseOption[] {
  const map = new Map<string, { sheet: string; title: string; docIds: Set<string> }>();
  for (const doc of docs) {
    for (const line of doc.lines) {
      if (!line.sheet) continue;
      let bucket = map.get(line.sheet);
      if (!bucket) {
        bucket = {
          sheet: line.sheet,
          title: line.title || EXPENSE_CODE_LABELS[line.sheet] || '',
          docIds: new Set<string>(),
        };
        map.set(line.sheet, bucket);
      }
      if (!bucket.title && line.title) bucket.title = line.title;
      bucket.docIds.add(doc.id);
    }
  }
  return Array.from(map.values())
    .map((b) => ({
      sheet: b.sheet,
      title: b.title || EXPENSE_CODE_LABELS[b.sheet] || '',
      docCount: b.docIds.size,
    }))
    .sort((a, b) => a.sheet.localeCompare(b.sheet));
}

export function filterGaznaDocs(docs: GaznaDocView[], filter: GaznaDocFilter): GaznaDocView[] {
  const acc = filter.accountCode && filter.accountCode !== 'ALL' ? filter.accountCode.replace(/\D/g, '') : '';
  const type = filter.budgetType && filter.budgetType !== 'ALL' ? filter.budgetType : '';
  const sheet = filter.sheet && filter.sheet !== 'ALL' ? filter.sheet : '';
  const month =
    typeof filter.month === 'number' && filter.month >= 1 && filter.month <= 12
      ? filter.month
      : null;
  const entryState = filter.entryState && filter.entryState !== 'ALL' ? filter.entryState : '';
  const q = (filter.query || '').trim().toLowerCase();
  const qDigits = q.replace(/\D/g, '');

  return docs.filter((doc) => {
    if (acc) {
      const docAcc = doc.settlementAccount.replace(/\D/g, '');
      if (docAcc !== acc) return false;
    }
    if (type && doc.budgetType !== type) {
      return false;
    }
    if (entryState === 'entered' && !doc.enteredInRegistry) {
      return false;
    }
    if (entryState === 'pending' && doc.enteredInRegistry) {
      return false;
    }
    if (sheet || month !== null) {
      const hasMatchingLine = doc.lines.some((line) => {
        if (sheet && line.sheet !== sheet) return false;
        if (month !== null && Math.abs(line.monthlyDeltas[month] ?? 0) < 0.005) return false;
        return true;
      });
      if (!hasMatchingLine) return false;
    }
    if (!q) return true;

    if (
      doc.id.toLowerCase().includes(q) ||
      doc.docNumber.toLowerCase().includes(q) ||
      doc.treasBudgetId.toLowerCase().includes(q) ||
      doc.docOn.toLowerCase().includes(q) ||
      (doc.signDate && doc.signDate.toLowerCase().includes(q)) ||
      (doc.registryDocId && doc.registryDocId.toLowerCase().includes(q)) ||
      (doc.registryDocNumber && doc.registryDocNumber.toLowerCase().includes(q)) ||
      doc.budgetType.toLowerCase().includes(q) ||
      doc.status.toLowerCase().includes(q) ||
      doc.settlementAccount.toLowerCase().includes(q)
    ) {
      return true;
    }

    return doc.lines.some((line) => {
      if (line.sheet.toLowerCase().includes(q) || line.title.toLowerCase().includes(q)) return true;
      if (qDigits.length >= 2 && line.rawCode.includes(qDigits)) return true;
      if (
        Array.isArray(line.orgAllocations) &&
        line.orgAllocations.some((o) => o.organization.toLowerCase().includes(q))
      ) {
        return true;
      }
      return false;
    });
  });
}

/**
 * Aggregates all lines across the provided G'azna documents into a single
 * UzASBO-style (Expense Code × 12 Months) summary matrix with column totals
 * and expandable per-document breakdown entries for each expense code.
 */
export function aggregateGaznaMatrix(
  docs: GaznaDocView[],
  sheetFilter?: string,
  monthFilter?: number | 'ALL'
): GaznaAggregatedMatrix {
  const targetSheet = sheetFilter && sheetFilter !== 'ALL' ? sheetFilter : '';
  const targetMonth =
    typeof monthFilter === 'number' && monthFilter >= 1 && monthFilter <= 12
      ? monthFilter
      : null;
  const bySheet = new Map<
    string,
    {
      sheet: string;
      rawCode: string;
      title: string;
      months: Record<number, number>;
      docIds: Set<string>;
      entries: GaznaAggregatedDocEntry[];
    }
  >();

  for (const doc of docs) {
    for (const line of doc.lines) {
      if (!line.sheet) continue;
      if (targetSheet && line.sheet !== targetSheet) continue;
      if (targetMonth !== null && Math.abs(line.monthlyDeltas[targetMonth] ?? 0) < 0.005) continue;
      let bucket = bySheet.get(line.sheet);
      if (!bucket) {
        bucket = {
          sheet: line.sheet,
          rawCode: line.rawCode,
          title: line.title || EXPENSE_CODE_LABELS[line.sheet] || '',
          months: {},
          docIds: new Set<string>(),
          entries: [],
        };
        bySheet.set(line.sheet, bucket);
      }
      if (!bucket.title && line.title) bucket.title = line.title;
      bucket.docIds.add(doc.id);

      const entryMonths: Record<number, number> = {};
      for (const [mStr, val] of Object.entries(line.monthlyDeltas)) {
        const m = Number(mStr);
        if (m < 1 || m > 12) continue;
        entryMonths[m] = round2((entryMonths[m] ?? 0) + val);
        bucket.months[m] = round2((bucket.months[m] ?? 0) + val);
        if (Math.abs(bucket.months[m]) < 0.005) {
          delete bucket.months[m];
        }
      }

      bucket.entries.push({
        docId: doc.id,
        docNumber: doc.docNumber,
        docOn: doc.docOn,
        ...(doc.signDate ? { signDate: doc.signDate } : {}),
        treasBudgetId: doc.treasBudgetId,
        budgetType: doc.budgetType,
        status: doc.status,
        settlementAccount: doc.settlementAccount,
        months: entryMonths,
        annualTotal: round2(line.annualTotal),
      });
    }
  }

  const totalsByMonth: Record<number, number> = {};
  for (let m = 1; m <= 12; m++) totalsByMonth[m] = 0;

  let grandTotal = 0;
  const rows: GaznaAggregatedRow[] = Array.from(bySheet.values())
    .map((b) => {
      let annualTotal = 0;
      for (let m = 1; m <= 12; m++) {
        const v = b.months[m] ?? 0;
        if (Math.abs(v) >= 0.005) {
          annualTotal = round2(annualTotal + v);
          totalsByMonth[m] = round2(totalsByMonth[m] + v);
        }
      }
      grandTotal = round2(grandTotal + annualTotal);
      return {
        sheet: b.sheet,
        rawCode: b.rawCode,
        title: b.title || EXPENSE_CODE_LABELS[b.sheet] || '',
        months: b.months,
        annualTotal,
        docCount: b.docIds.size,
        entries: b.entries,
      };
    })
    .sort((a, b) => a.sheet.localeCompare(b.sheet));

  return { rows, totalsByMonth, grandTotal };
}
