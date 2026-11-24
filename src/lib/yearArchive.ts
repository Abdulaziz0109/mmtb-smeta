import {
  ClassificationRule,
  KindergartenInfo,
  MONTHS_UZ,
} from './bogchalar';
import {
  SheetColumnDef,
  SheetMonthCols,
  SmetaChangeEntry,
  SmetaSheetLayout,
  SmetaWorkbookInfo,
} from './smetaEngine';
import { FullYearForecast } from './forecastEngine';
import type { BudgetChangeDoc } from './smetaDistribution';

export interface FiscalYearRecord {
  year: number;
  status: 'active' | 'archived' | 'forecast_draft';
  activeMonth: number;
  savedAt: string;
  smetaInfo: SmetaWorkbookInfo;
  pendingChanges: SmetaChangeEntry[];
  budgetDocs?: BudgetChangeDoc[];
  note?: string;
}

export interface YearArchiveStore {
  version: 2;
  activeYear: number;
  years: Record<number, FiscalYearRecord>;
}

export interface FullArchiveBackupPayload {
  app: 'MMTB_SMETA_ARCHIVE';
  version: 2;
  exportedAt: string;
  activeYear: number;
  years: Record<number, FiscalYearRecord>;
  bogchalar?: KindergartenInfo[];
  rules?: ClassificationRule[];
}

export const STORAGE_KEY_YEAR_ARCHIVE = 'mmtb_smeta_years_archive_v2';
const LEGACY_SNAPSHOT_KEY = 'mmtb_smeta_snapshot_v1';

export function detectYearFromFileName(fileName: string, fallback = 2026): number {
  const m = fileName.match(/\b(20\d{2})\b/);
  if (m) {
    const y = parseInt(m[1], 10);
    if (y >= 2020 && y <= 2050) return y;
  }
  return fallback;
}

export function loadYearArchive(defaultYear = 2026): YearArchiveStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_YEAR_ARCHIVE);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<YearArchiveStore>;
      if (parsed && typeof parsed === 'object' && parsed.years && typeof parsed.years === 'object') {
        const cleanYears: Record<number, FiscalYearRecord> = {};
        for (const [k, v] of Object.entries(parsed.years)) {
          const y = Number(k);
          if (Number.isFinite(y) && v && v.smetaInfo && Array.isArray(v.smetaInfo.sheetNames)) {
            cleanYears[y] = {
              year: y,
              status: v.status || 'active',
              activeMonth: typeof v.activeMonth === 'number' ? v.activeMonth : 11,
              savedAt: v.savedAt || new Date().toISOString(),
              smetaInfo: v.smetaInfo,
              pendingChanges: Array.isArray(v.pendingChanges) ? v.pendingChanges : [],
              ...(Array.isArray(v.budgetDocs) ? { budgetDocs: v.budgetDocs } : {}),
              note: v.note,
            };
          }
        }
        const activeYear =
          typeof parsed.activeYear === 'number' && Number.isFinite(parsed.activeYear)
            ? parsed.activeYear
            : defaultYear;
        return { version: 2, activeYear, years: cleanYears };
      }
    }

    // Automatic migration from legacy v1 single-year snapshot
    const legacyRaw = localStorage.getItem(LEGACY_SNAPSHOT_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as SmetaWorkbookInfo;
      if (legacy && Array.isArray(legacy.sheetNames) && legacy.layouts) {
        const y = detectYearFromFileName(legacy.fileName, defaultYear);
        return {
          version: 2,
          activeYear: y,
          years: {
            [y]: {
              year: y,
              status: 'active',
              activeMonth: 11,
              savedAt: new Date().toISOString(),
              smetaInfo: legacy,
              pendingChanges: [],
              note: 'Avvalgi versiyadan ko‘chirilgan',
            },
          },
        };
      }
    }
  } catch {
    // Ignore storage errors
  }

  return { version: 2, activeYear: defaultYear, years: {} };
}

export function saveYearArchive(store: YearArchiveStore): void {
  try {
    localStorage.setItem(STORAGE_KEY_YEAR_ARCHIVE, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors
  }
}

export function serializeArchiveBackup(
  store: YearArchiveStore,
  bogchalar: KindergartenInfo[],
  rules: ClassificationRule[]
): string {
  const payload: FullArchiveBackupPayload = {
    app: 'MMTB_SMETA_ARCHIVE',
    version: 2,
    exportedAt: new Date().toISOString(),
    activeYear: store.activeYear,
    years: store.years,
    bogchalar,
    rules,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseArchiveBackup(jsonText: string): FullArchiveBackupPayload | null {
  try {
    const parsed = JSON.parse(jsonText) as Partial<FullArchiveBackupPayload>;
    if (!parsed || parsed.app !== 'MMTB_SMETA_ARCHIVE' || !parsed.years || typeof parsed.years !== 'object') {
      return null;
    }
    const cleanYears: Record<number, FiscalYearRecord> = {};
    for (const [k, v] of Object.entries(parsed.years)) {
      const y = Number(k);
      if (Number.isFinite(y) && v && v.smetaInfo && Array.isArray(v.smetaInfo.sheetNames)) {
        cleanYears[y] = {
          year: y,
          status: v.status || 'archived',
          activeMonth: typeof v.activeMonth === 'number' ? v.activeMonth : 12,
          savedAt: v.savedAt || new Date().toISOString(),
          smetaInfo: v.smetaInfo,
          pendingChanges: Array.isArray(v.pendingChanges) ? v.pendingChanges : [],
          ...(Array.isArray(v.budgetDocs) ? { budgetDocs: v.budgetDocs } : {}),
          note: v.note,
        };
      }
    }
    if (Object.keys(cleanYears).length === 0) return null;
    return {
      app: 'MMTB_SMETA_ARCHIVE',
      version: 2,
      exportedAt: parsed.exportedAt || new Date().toISOString(),
      activeYear: typeof parsed.activeYear === 'number' ? parsed.activeYear : Math.max(...Object.keys(cleanYears).map(Number)),
      years: cleanYears,
      bogchalar: Array.isArray(parsed.bogchalar) && parsed.bogchalar.length > 0 ? parsed.bogchalar : undefined,
      rules: Array.isArray(parsed.rules) && parsed.rules.length > 0 ? parsed.rules : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Converts a computed next-year forecast into a full SmetaWorkbookInfo snapshot
 * so the economist can immediately transition to `targetYear` (e.g. 2027) while
 * keeping previous years (`2025`, `2026`) safely preserved in the archive!
 */
export function buildNextYearSmetaSnapshotFromForecast(
  forecast: FullYearForecast
): SmetaWorkbookInfo {
  const sheetNames = forecast.byCode.map((c) => c.sheetName);
  const layouts: Record<string, SmetaSheetLayout> = {};

  for (const code of forecast.byCode) {
    const isSalary4111100 = code.sheetName === '41 11 100';
    const rowMap: Record<number, number> = {};
    code.rows.forEach((r, idx) => {
      rowMap[r.bogchaNum] = idx + 3; // Row 1 = Month, Row 2 = Subheader, Rows 3..34 = 32 MTT
    });
    const jamiRow = code.rows.length + 3;

    const monthCols: Record<number, SheetMonthCols> = {};
    const existingValues: Record<string, number> = {};
    const rawCells: Record<string, number> = {};
    const existingQoldiqByMonth: Record<number, number> = {};

    let colCursor = 2;
    for (let m = 1; m <= 12; m++) {
      const startCol = colCursor;
      const columns: SheetColumnDef[] = [];
      let colsObj: SheetMonthCols;

      if (isSalary4111100) {
        columns.push(
          { col: colCursor, label: 'Smeta', role: 'smeta' },
          { col: colCursor + 1, label: '+/-', role: 'delta' },
          { col: colCursor + 2, label: '41 11 100 - avans', role: 'oylik' },
          { col: colCursor + 3, label: '47 11 120', role: 'c4711120' },
          { col: colCursor + 4, label: 'Avans', role: 'avans' },
          { col: colCursor + 5, label: 'Qoldiq', role: 'qoldiq' }
        );
        colsObj = {
          startCol,
          endCol: colCursor + 5,
          columns,
          Smeta: colCursor,
          Delta: colCursor + 1,
          Oylik: colCursor + 2,
          '47 11 120': colCursor + 3,
          Avans: colCursor + 4,
          Qoldiq: colCursor + 5,
        };
        colCursor += 6;
      } else {
        columns.push(
          { col: colCursor, label: 'Smeta', role: 'smeta' },
          { col: colCursor + 1, label: '+', role: 'plus' },
          { col: colCursor + 2, label: '-', role: 'minus' },
          { col: colCursor + 3, label: 'Kassa', role: 'kassa' },
          { col: colCursor + 4, label: 'Qoldiq', role: 'qoldiq' }
        );
        colsObj = {
          startCol,
          endCol: colCursor + 4,
          columns,
          Smeta: colCursor,
          Plus: colCursor + 1,
          Minus: colCursor + 2,
          Kassa: colCursor + 3,
          Qoldiq: colCursor + 4,
        };
        colCursor += 5;
      }

      monthCols[m] = colsObj;

      let monthQoldiqTotal = 0;
      for (const r of code.rows) {
        // Annual Smeta starts cleanly in Yanvar with 0 kassa spent yet, carrying forward through the year
        const annual = r.recommendedAnnualSmeta;
        existingValues[`Smeta:${r.bogchaNum}:${m}`] = annual;
        existingValues[`Qoldiq:${r.bogchaNum}:${m}`] = annual;
        if (annual !== 0) {
          rawCells[`${r.bogchaNum}:${colsObj.Smeta!}`] = annual;
          rawCells[`${r.bogchaNum}:${colsObj.Qoldiq!}`] = annual;
        }
        monthQoldiqTotal += annual;
      }
      existingQoldiqByMonth[m] = Math.round(monthQoldiqTotal * 100) / 100;
    }

    layouts[code.sheetName] = {
      sheetName: code.sheetName,
      rowMap,
      leadingCols: [],
      monthCols,
      jamiRow,
      existingValues,
      rawCells,
      existingQoldiqByMonth,
    };
  }

  return {
    fileName: `Reja_Smeta_${forecast.targetYear}_Prognoz.xlsx`,
    sheetNames,
    hasTemplateSheet1: false,
    layouts,
  };
}

export { MONTHS_UZ };
