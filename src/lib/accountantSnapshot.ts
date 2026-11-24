import {
  buildDefaultTreasuryAccountGroups,
  EXPENSE_CODE_LABELS,
  EXPENSE_CODES,
  KindergartenInfo,
  TreasuryAccountGroup,
} from './bogchalar';
import {
  buildSheetLedgerData,
  SheetColumnDef,
  SheetMonthCols,
  SheetVisualDirective,
  SmetaChangeEntry,
  SmetaSheetLayout,
  SmetaWorkbookInfo,
} from './smetaEngine';
import { BudgetChangeDoc } from './smetaDistribution';
import { GaznaDocView, sanitizeGaznaDocsForAccountant } from './gaznaViewHelpers';

/**
 * Sanitized treasury account metadata exposed to the Accountant (Buxgalter) filter bar.
 * Contains only display label and central account code — zero private financial data.
 */
export interface AccountantAccountGroupOption {
  id: string;
  name: string;
  centralAccountCode: string;
  expenseCodes?: string[];
}

/**
 * Sanitized Qoldiq-only projection published for the Accountant (Buxgalter) role.
 * Strictly strips Smeta, Kassa, Avans, Oylik, +/- adjustments, and payment order details
 * so the Accountant portal NEVER receives or exposes Economist-only financial columns.
 */
export interface AccountantSheetQoldiq {
  sheetName: string;
  title: string;
  status: 'match' | 'error' | 'unchecked';
  reason: string;
  rows: Array<{
    bogchaNum: number;
    qoldiqByMonth: Record<number, number>; // 1..12
  }>;
  totalsByMonth: Record<number, number>; // 1..12
}

export interface AccountantYearQoldiqSnapshot {
  year: number;
  fileName: string;
  activeMonth: number;
  updatedAt: string; // ISO timestamp
  sheets: AccountantSheetQoldiq[];
  accountGroups?: AccountantAccountGroupOption[];
  gaznaDocs?: GaznaDocView[];
}

const SALARY_CODE_SET = new Set(
  EXPENSE_CODES.filter((e) => e.group === 'I-II').map((e) => e.code.replace(/\s+/g, ''))
);

/**
 * Returns true if the expense code belongs to I–II group salary / social accounts (100010...):
 * 41 xx xxx (Ish haqi & ijtimoiy soliq) and 47 xx xxx (Ijtimoiy nafaqalar).
 */
export function isSalaryExpenseCode(code: string): boolean {
  const digits = String(code || '').replace(/\D/g, '');
  if (!digits) return false;
  if (SALARY_CODE_SET.has(digits)) return true;
  return digits.startsWith('41') || digits.startsWith('47');
}

export function getDefaultAccountantAccountGroups(): AccountantAccountGroupOption[] {
  return buildDefaultTreasuryAccountGroups().map((g) => ({
    id: g.id,
    name: g.name,
    centralAccountCode: g.centralAccountCode,
  }));
}

/**
 * Filters expense sheet names (e.g. "41 11 100", "42 21 000") by selected Treasury Account group.
 * - "ALL" returns all sheets unchanged.
 * - Custom groups with explicit `expenseCodes` return only those codes.
 * - 100010 (Respublika / Ish haqi) returns I–II salary/social codes (41..., 47...).
 * - 100022 (Mahalliy budjet IV guruh) returns all non-salary codes (42..., 43..., 48...).
 */
export function filterSheetsByAccountGroup(
  sheetNames: string[],
  accountGroupId: string,
  accountGroups: AccountantAccountGroupOption[]
): string[] {
  if (!accountGroupId || accountGroupId === 'ALL') return sheetNames;
  const group = accountGroups.find((g) => g.id === accountGroupId);
  if (!group) return sheetNames;

  if (Array.isArray(group.expenseCodes) && group.expenseCodes.length > 0) {
    const allowed = new Set(group.expenseCodes.map((c) => c.replace(/\D/g, '')));
    return sheetNames.filter((sh) => allowed.has(sh.replace(/\D/g, '')));
  }

  const accDigits = String(group.centralAccountCode || '').replace(/\D/g, '');
  const idLower = group.id.toLowerCase();
  const isSalaryAccount =
    accDigits.startsWith('100010') ||
    idLower.includes('100010') ||
    idLower.includes('ish-haqi') ||
    idLower.includes('respublika');

  if (isSalaryAccount) {
    return sheetNames.filter((sh) => isSalaryExpenseCode(sh));
  }

  const isLocalIvAccount =
    accDigits.startsWith('100022') ||
    idLower.includes('100022') ||
    idLower.includes('mahalliy');

  if (isLocalIvAccount) {
    return sheetNames.filter((sh) => !isSalaryExpenseCode(sh));
  }

  return sheetNames;
}

export function buildAccountantQoldiqSnapshot(
  smetaInfo: SmetaWorkbookInfo | null,
  pendingChanges: SmetaChangeEntry[],
  bogchalar: KindergartenInfo[],
  year: number,
  activeMonth: number,
  visualDirectives: Record<string, SheetVisualDirective>,
  updatedAt: string,
  accountGroups?: TreasuryAccountGroup[],
  budgetDocs?: BudgetChangeDoc[]
): AccountantYearQoldiqSnapshot {
  const expenseSheets = smetaInfo
    ? smetaInfo.sheetNames.filter((n) => /^\d{2}\s\d{2}\s\d{3}$/.test(n))
    : [];
  const sheets: AccountantSheetQoldiq[] = [];

  if (smetaInfo) {
    for (const sh of expenseSheets) {
      const ledger = buildSheetLedgerData(smetaInfo, sh, pendingChanges, bogchalar);
      if (!ledger) continue;
      const dir = visualDirectives[sh];
      const totalsByMonth: Record<number, number> = {};
      for (let m = 1; m <= 12; m++) {
        totalsByMonth[m] = ledger.totalsByMonth[m]?.qoldiq ?? 0;
      }

      sheets.push({
        sheetName: sh,
        title: EXPENSE_CODE_LABELS[sh] || '',
        status: dir?.status ?? 'unchecked',
        reason: dir?.status === 'error' ? 'Qoldiq aniqlashtirilmoqda' : '',
        rows: ledger.rows.map((r) => {
          const qoldiqByMonth: Record<number, number> = {};
          for (let m = 1; m <= 12; m++) {
            qoldiqByMonth[m] = r.months[m]?.qoldiq ?? 0;
          }
          return {
            bogchaNum: r.bogchaNum,
            qoldiqByMonth,
          };
        }),
        totalsByMonth,
      });
    }
  }

  const sanitizedGroups: AccountantAccountGroupOption[] = (
    accountGroups && accountGroups.length > 0
      ? accountGroups
      : buildDefaultTreasuryAccountGroups(bogchalar)
  ).map((g) => ({
    id: g.id,
    name: g.name,
    centralAccountCode: g.centralAccountCode,
  }));

  const gaznaDocs =
    Array.isArray(budgetDocs) && budgetDocs.length > 0
      ? sanitizeGaznaDocsForAccountant(budgetDocs)
      : [];

  return {
    year,
    fileName: smetaInfo?.fileName || '',
    activeMonth,
    updatedAt,
    sheets,
    accountGroups: sanitizedGroups,
    gaznaDocs,
  };
}

/**
 * Reconstructs a minimal Qoldiq-only SmetaWorkbookInfo & visual directives from a sanitized
 * AccountantYearQoldiqSnapshot so SmetaLedgerView (in accountant mode) and exportAccountantQoldiqExcel
 * render and export without ever holding Economist-only columns in client memory.
 */
export function snapshotToQoldiqViewModel(snapshot: AccountantYearQoldiqSnapshot): {
  smetaInfo: SmetaWorkbookInfo;
  visualDirectives: Record<string, SheetVisualDirective>;
} {
  const sheetNames: string[] = [];
  const layouts: Record<string, SmetaSheetLayout> = {};
  const visualDirectives: Record<string, SheetVisualDirective> = {};

  for (const sh of snapshot.sheets) {
    sheetNames.push(sh.sheetName);
    const rowMap: Record<number, number> = {};
    const monthCols: Record<number, SheetMonthCols> = {};
    const existingValues: Record<string, number> = {};
    const rawCells: Record<string, number> = {};
    const existingQoldiqByMonth: Record<number, number> = {};

    sh.rows.forEach((r, idx) => {
      rowMap[r.bogchaNum] = idx + 3;
    });

    for (let m = 1; m <= 12; m++) {
      const col = m + 1; // Col 2..13 = Qoldiq only
      const colDef: SheetColumnDef = { col, label: 'Qoldiq', role: 'qoldiq' };
      monthCols[m] = {
        startCol: col,
        endCol: col,
        columns: [colDef],
        Qoldiq: col,
      };
      existingQoldiqByMonth[m] = sh.totalsByMonth[m] ?? 0;
      for (const r of sh.rows) {
        const q = r.qoldiqByMonth[m] ?? 0;
        existingValues[`Qoldiq:${r.bogchaNum}:${m}`] = q;
        if (q !== 0) rawCells[`${r.bogchaNum}:${col}`] = q;
      }
    }

    layouts[sh.sheetName] = {
      sheetName: sh.sheetName,
      rowMap,
      leadingCols: [],
      monthCols,
      jamiRow: sh.rows.length + 3,
      existingValues,
      rawCells,
      existingQoldiqByMonth,
    };

    visualDirectives[sh.sheetName] = {
      sheetName: sh.sheetName,
      status: sh.status,
      reason: sh.reason,
      collapsePastMonths: snapshot.activeMonth > 1 && sh.status !== 'error',
      hideCols: [],
      unhideCols: [],
      tabColorRgb: sh.status === 'error' ? 'FFFFD966' : null,
    };
  }

  return {
    smetaInfo: {
      fileName: snapshot.fileName,
      sheetNames,
      hasTemplateSheet1: false,
      layouts,
    },
    visualDirectives,
  };
}
