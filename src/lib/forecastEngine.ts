import { EXPENSE_CODE_LABELS, KindergartenInfo, MONTHS_UZ } from './bogchalar';
import {
  buildSheetLedgerData,
  SmetaChangeEntry,
  SmetaWorkbookInfo,
} from './smetaEngine';

export type ForecastAction = 'increase' | 'decrease' | 'maintain';

export interface ForecastSettings {
  targetYear: number;
  completedMonths: number; // 1..12
  salaryIndexPct: number; // Group I-II (41 xx xxx)
  utilityIndexPct: number; // Utilities (42 21..42 25)
  otherIndexPct: number; // Food, inventory, other IV group
  reservePct: number; // General safety reserve %
  reallocateMode: 'actual_based' | 'keep_total';
  roundingUnit: 1000 | 100000 | 1000000;
  usePriorYearTrend: boolean;
}

export const DEFAULT_FORECAST_SETTINGS: Omit<ForecastSettings, 'targetYear' | 'completedMonths'> = {
  salaryIndexPct: 10,
  utilityIndexPct: 12,
  otherIndexPct: 8,
  reservePct: 3,
  reallocateMode: 'actual_based',
  roundingUnit: 100000,
  usePriorYearTrend: true,
};

export interface KindergartenForecastRow {
  sheetName: string;
  bogchaNum: number;
  currentAnnualSmeta: number;
  ytdKassa: number;
  projectedYearEndKassa: number;
  priorYearKassa: number | null;
  yearEndQoldiq: number;
  executionPct: number;
  recommendedAnnualSmeta: number;
  changeAmount: number;
  changePct: number;
  action: ForecastAction;
  reason: string;
  monthlySmeta: Record<number, number>; // 1..12 strictly summing to recommendedAnnualSmeta
}

export interface ExpenseCodeForecastSummary {
  sheetName: string;
  label: string;
  group: 'salary' | 'utility' | 'other';
  appliedIndexPct: number;
  currentAnnualSmeta: number;
  ytdKassa: number;
  projectedYearEndKassa: number;
  priorYearKassa: number | null;
  executionPct: number;
  recommendedAnnualSmeta: number;
  changeAmount: number;
  changePct: number;
  action: ForecastAction;
  reason: string;
  increaseMttCount: number;
  decreaseMttCount: number;
  maintainMttCount: number;
  monthlyTotals: Record<number, number>; // 1..12
  rows: KindergartenForecastRow[];
}

export interface FullYearForecast {
  baseYear: number;
  targetYear: number;
  priorYearUsed: number | null;
  settings: ForecastSettings;
  totalCurrentSmeta: number;
  totalProjectedKassa: number;
  totalRecommendedSmeta: number;
  totalChangeAmount: number;
  totalChangePct: number;
  overallExecutionPct: number;
  increaseCodesCount: number;
  decreaseCodesCount: number;
  maintainCodesCount: number;
  increaseMttTotal: number;
  decreaseMttTotal: number;
  monthlyGrandTotals: Record<number, number>; // 1..12
  byCode: ExpenseCodeForecastSummary[];
}

// Realistic Uzbekistan MMTB monthly seasonality weights (each array sums to 1.0)
const SEASONALITY_PROFILES: Record<string, number[]> = {
  // Natural gas / heating: heavy winter Nov-Mar, minimal May-Sep
  '42 22 000': [0.17, 0.16, 0.12, 0.05, 0.02, 0.01, 0.01, 0.01, 0.02, 0.08, 0.16, 0.19],
  // Electricity: winter heating + summer cooling peaks
  '42 21 000': [0.10, 0.095, 0.085, 0.075, 0.07, 0.075, 0.08, 0.075, 0.075, 0.085, 0.095, 0.10],
  // Food / outsourcing: slight dip during summer vacation months
  '42 52 300': [0.08, 0.08, 0.085, 0.085, 0.09, 0.075, 0.07, 0.075, 0.09, 0.09, 0.09, 0.09],
  // Salaries & social tax: steady across year with mild Q4/Dec uptick
  salary: [0.08, 0.08, 0.082, 0.082, 0.083, 0.083, 0.082, 0.082, 0.084, 0.085, 0.087, 0.09],
  // Even baseline
  even: Array.from({ length: 12 }, () => 1 / 12),
};

export function classifyExpenseGroup(sheetName: string): 'salary' | 'utility' | 'other' {
  if (sheetName.startsWith('41 ')) return 'salary';
  if (/^42\s2[1-9]\s/.test(sheetName)) return 'utility';
  return 'other';
}

function getBaseSeasonalityWeights(sheetName: string): number[] {
  if (SEASONALITY_PROFILES[sheetName]) return SEASONALITY_PROFILES[sheetName];
  if (sheetName.startsWith('41 ')) return SEASONALITY_PROFILES.salary;
  return SEASONALITY_PROFILES.even;
}

function normalizeWeights(weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + (b > 0 ? b : 0), 0);
  if (sum <= 0) return SEASONALITY_PROFILES.even;
  return weights.map((w) => (w > 0 ? w : 0) / sum);
}

function roundToUnit(amount: number, unit: number): number {
  if (amount <= 0) return 0;
  if (unit <= 1) return Math.round(amount);
  const rounded = Math.round(amount / unit) * unit;
  // Avoid accidentally rounding a small positive need down to 0
  if (rounded === 0 && amount > 0) {
    return Math.min(unit, Math.ceil(amount / 1000) * 1000);
  }
  return rounded;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Distributes an annual Smeta total across 12 months using normalized seasonality weights,
 * ensuring the 12 monthly cells sum EXACTLY to `annualTotal` with zero rounding drift.
 */
export function distributeMonthlySmeta(
  annualTotal: number,
  weights: number[],
  roundingUnit: number
): Record<number, number> {
  const result: Record<number, number> = {};
  if (annualTotal <= 0) {
    for (let m = 1; m <= 12; m++) result[m] = 0;
    return result;
  }

  const norm = normalizeWeights(weights);
  // Use finer step for monthly slices if annualTotal is relatively small
  const monthUnit = annualTotal < roundingUnit * 15 ? Math.min(roundingUnit, 10000) : roundingUnit;

  let allocated = 0;
  for (let m = 1; m <= 11; m++) {
    const raw = annualTotal * norm[m - 1];
    const val = Math.max(0, Math.round(raw / monthUnit) * monthUnit);
    result[m] = val;
    allocated += val;
  }

  // Month 12 absorbs exact rounding difference; if negative due to over-rounding, rebalance from peak month
  let m12 = Math.round((annualTotal - allocated) * 100) / 100;
  if (m12 < 0) {
    let deficit = -m12;
    m12 = 0;
    // Trim from largest months in reverse
    const order = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
    for (const m of order) {
      if (deficit <= 0) break;
      const take = Math.min(result[m], deficit);
      result[m] = Math.round((result[m] - take) * 100) / 100;
      deficit = Math.round((deficit - take) * 100) / 100;
    }
  }
  result[12] = m12;
  return result;
}

/**
 * Extracts annual budget and monthly cash for a single kindergarten row on a sheet,
 * automatically handling both MMTB running-balance sheets (Smeta_m == Qoldiq_{m-1})
 * and monthly-slice Smeta sheets.
 */
function extractAnnualMetricsFromRow(months: Record<number, { smeta: number; delta: number; kassa: number; qoldiq: number }>) {
  let totalDelta = 0;
  let totalKassaAll = 0;
  const kassaByMonth: number[] = [];
  let sumSmetaAll = 0;
  let runningMatches = 0;
  let checkedTransitions = 0;

  for (let m = 1; m <= 12; m++) {
    const cell = months[m] || { smeta: 0, delta: 0, kassa: 0, qoldiq: 0 };
    totalDelta += cell.delta;
    totalKassaAll += cell.kassa;
    sumSmetaAll += cell.smeta;
    kassaByMonth.push(cell.kassa);
    if (m >= 2) {
      const prev = months[m - 1];
      if (prev && (prev.qoldiq !== 0 || cell.smeta !== 0)) {
        checkedTransitions += 1;
        if (Math.abs(cell.smeta - prev.qoldiq) <= 1.5) {
          runningMatches += 1;
        }
      }
    }
  }

  const isRunningBalance = checkedTransitions === 0 || runningMatches / checkedTransitions >= 0.5;
  const smeta1 = months[1]?.smeta ?? 0;
  const qoldiq12 = months[12]?.qoldiq ?? 0;

  const currentAnnualSmeta = isRunningBalance
    ? Math.max(0, Math.round((smeta1 + totalDelta) * 100) / 100)
    : Math.max(0, Math.round((sumSmetaAll + totalDelta) * 100) / 100);

  return {
    currentAnnualSmeta,
    totalDelta: Math.round(totalDelta * 100) / 100,
    totalKassaAll: Math.round(totalKassaAll * 100) / 100,
    qoldiq12: Math.round(qoldiq12 * 100) / 100,
    kassaByMonth,
  };
}

/**
 * Computes a complete, deterministic next-year Smeta forecast across all expense codes
 * and all 32 kindergartens, producing actionable "Ko'paytirish" / "Kamaytirish" / "Me'yorda"
 * guidance and exact 12-month Smeta allocations (1 column per month).
 */
export function computeNextYearForecast(
  baseSmeta: SmetaWorkbookInfo,
  basePendingChanges: SmetaChangeEntry[],
  bogchalar: KindergartenInfo[],
  baseYear: number,
  settings: ForecastSettings,
  priorYearData?: { year: number; smetaInfo: SmetaWorkbookInfo; pendingChanges?: SmetaChangeEntry[] } | null
): FullYearForecast {
  const expenseSheets = baseSmeta.sheetNames.filter((n) => /^\d{2}\s\d{2}\s\d{3}$/.test(n));
  const completed = clamp(Math.round(settings.completedMonths), 1, 12);

  interface RawCalcItem {
    sheetName: string;
    bogchaNum: number;
    group: 'salary' | 'utility' | 'other';
    appliedIndexPct: number;
    currentAnnualSmeta: number;
    ytdKassa: number;
    projectedYearEndKassa: number;
    priorYearKassa: number | null;
    yearEndQoldiq: number;
    executionPct: number;
    hadPositiveAdjustment: boolean;
    rawRecommended: number;
    effectiveWeights: number[];
  }

  const rawBySheet = new Map<string, RawCalcItem[]>();
  const allRawItems: RawCalcItem[] = [];

  for (const sheetName of expenseSheets) {
    const ledger = buildSheetLedgerData(baseSmeta, sheetName, basePendingChanges, bogchalar);
    if (!ledger) continue;

    const priorLedger =
      priorYearData?.smetaInfo && settings.usePriorYearTrend
        ? buildSheetLedgerData(
            priorYearData.smetaInfo,
            sheetName,
            priorYearData.pendingChanges ?? [],
            bogchalar
          )
        : null;
    const priorRowMap = new Map<number, (typeof ledger.rows)[number]>();
    if (priorLedger) {
      for (const pr of priorLedger.rows) priorRowMap.set(pr.bogchaNum, pr);
    }

    const group = classifyExpenseGroup(sheetName);
    const appliedIndexPct =
      group === 'salary'
        ? settings.salaryIndexPct
        : group === 'utility'
          ? settings.utilityIndexPct
          : settings.otherIndexPct;
    const baseWeights = getBaseSeasonalityWeights(sheetName);

    const sheetItems: RawCalcItem[] = [];

    for (const row of ledger.rows) {
      const m = extractAnnualMetricsFromRow(row.months);
      const ytdKassa = Math.round(
        m.kassaByMonth.slice(0, completed).reduce((a, b) => a + b, 0) * 100
      ) / 100;

      // Prior year data for same (sheet, bogchaNum)
      let priorYearKassa: number | null = null;
      let priorWeights: number[] | null = null;
      const priorRow = priorRowMap.get(row.bogchaNum);
      if (priorRow) {
        const pm = extractAnnualMetricsFromRow(priorRow.months);
        if (pm.totalKassaAll > 0) {
          priorYearKassa = pm.totalKassaAll;
          priorWeights = normalizeWeights(pm.kassaByMonth);
        }
      }

      // Effective seasonality weights: blend prior year actual monthly pattern + domain seasonality
      const effectiveWeights = priorWeights
        ? normalizeWeights(baseWeights.map((bw, idx) => 0.35 * bw + 0.65 * priorWeights![idx]))
        : baseWeights;

      // Annualize YTD cash execution using effective seasonality share of completed months
      let projectedYearEndKassa: number;
      if (completed >= 12) {
        projectedYearEndKassa = m.totalKassaAll;
      } else {
        const completedWeight = effectiveWeights.slice(0, completed).reduce((a, b) => a + b, 0);
        const annualizedFromYtd = completedWeight > 0 ? ytdKassa / completedWeight : ytdKassa;
        // Include any already-recorded cash in future months if larger
        projectedYearEndKassa = Math.max(annualizedFromYtd, m.totalKassaAll);
      }

      // If current year had zero recorded payments so far on a partial year, but prior year had active spend,
      // reference prior year's full actual execution so kindergartens without current-year imports aren't artificially halved
      if (projectedYearEndKassa === 0 && priorYearKassa && priorYearKassa > 0 && settings.usePriorYearTrend) {
        projectedYearEndKassa = Math.round(priorYearKassa * 100) / 100;
      }

      projectedYearEndKassa = Math.round(projectedYearEndKassa * 100) / 100;

      const executionPct =
        m.currentAnnualSmeta > 0
          ? Math.round((projectedYearEndKassa / m.currentAnnualSmeta) * 1000) / 10
          : projectedYearEndKassa > 0
            ? 150
            : 0;

      const growthFactor = 1 + (appliedIndexPct + settings.reservePct) / 100;
      let trendBoost = 1;
      if (priorYearKassa && priorYearKassa > 0 && projectedYearEndKassa > 0 && settings.usePriorYearTrend) {
        const yoyRatio = clamp(projectedYearEndKassa / priorYearKassa, 0.85, 1.25);
        // Blend 25% of observed YoY drift
        trendBoost = 1 + (yoyRatio - 1) * 0.25;
      }

      let rawRecommended = 0;
      const hadPositiveAdjustment = m.totalDelta > 0;

      if (projectedYearEndKassa > 0) {
        const demandBased = projectedYearEndKassa * growthFactor * trendBoost;
        if (executionPct >= 92 || m.qoldiq12 <= 0 || hadPositiveAdjustment) {
          // High execution / deficit risk: ensure clear upward headroom
          const deficitBuffer = executionPct >= 98 ? 1.04 : 1.0;
          const minUpward = m.currentAnnualSmeta * (1 + Math.max(appliedIndexPct, 6) / 100);
          rawRecommended = Math.max(demandBased * deficitBuffer, minUpward);
        } else if (executionPct < 70) {
          // Low execution / surplus: trim unused excess down toward actual run-rate + buffer
          rawRecommended = Math.min(m.currentAnnualSmeta * 0.92, demandBased);
        } else {
          // Balanced execution (70%..92%): indexed actual demand
          rawRecommended = demandBased;
        }
      } else if (m.currentAnnualSmeta > 0) {
        // Zero execution all year -> keep only a 20% contingency reserve so excess is freed up
        rawRecommended = m.currentAnnualSmeta * 0.2;
      }

      const item: RawCalcItem = {
        sheetName,
        bogchaNum: row.bogchaNum,
        group,
        appliedIndexPct,
        currentAnnualSmeta: m.currentAnnualSmeta,
        ytdKassa,
        projectedYearEndKassa,
        priorYearKassa,
        yearEndQoldiq: m.qoldiq12,
        executionPct,
        hadPositiveAdjustment,
        rawRecommended,
        effectiveWeights,
      };
      sheetItems.push(item);
      allRawItems.push(item);
    }

    rawBySheet.set(sheetName, sheetItems);
  }

  // Optional 'keep_total' budget-envelope mode: preserve district total budget (+ weighted avg index)
  // while shifting surplus from under-executing kindergartens to over-executing ones
  let envelopeScale = 1;
  if (settings.reallocateMode === 'keep_total') {
    const sumCurrent = allRawItems.reduce((a, x) => a + x.currentAnnualSmeta, 0);
    const sumIndexedCurrent = allRawItems.reduce(
      (a, x) => a + x.currentAnnualSmeta * (1 + x.appliedIndexPct / 100),
      0
    );
    const sumRawRec = allRawItems.reduce((a, x) => a + x.rawRecommended, 0);
    if (sumCurrent > 0 && sumRawRec > 0) {
      envelopeScale = sumIndexedCurrent / sumRawRec;
    }
  }

  const byCode: ExpenseCodeForecastSummary[] = [];
  const monthlyGrandTotals: Record<number, number> = {};
  for (let m = 1; m <= 12; m++) monthlyGrandTotals[m] = 0;

  let totalCurrentSmeta = 0;
  let totalProjectedKassa = 0;
  let totalRecommendedSmeta = 0;
  let increaseMttTotal = 0;
  let decreaseMttTotal = 0;

  for (const sheetName of expenseSheets) {
    const items = rawBySheet.get(sheetName);
    if (!items || items.length === 0) continue;

    const monthlyTotals: Record<number, number> = {};
    for (let m = 1; m <= 12; m++) monthlyTotals[m] = 0;

    let codeCurrent = 0;
    let codeYtd = 0;
    let codeProjected = 0;
    let codePriorSum = 0;
    let codeHasPrior = false;
    let codeRec = 0;
    let incCount = 0;
    let decCount = 0;
    let mainCount = 0;

    const rows: KindergartenForecastRow[] = items.map((it) => {
      const scaled = it.rawRecommended * envelopeScale;
      const recommendedAnnualSmeta = roundToUnit(scaled, settings.roundingUnit);
      const changeAmount = Math.round((recommendedAnnualSmeta - it.currentAnnualSmeta) * 100) / 100;
      const changePct =
        it.currentAnnualSmeta > 0
          ? Math.round((changeAmount / it.currentAnnualSmeta) * 1000) / 10
          : recommendedAnnualSmeta > 0
            ? 100
            : 0;

      let action: ForecastAction = 'maintain';
      let reason = '';

      if (it.currentAnnualSmeta === 0 && recommendedAnnualSmeta > 0) {
        action = 'increase';
        reason = 'Joriy yilda smeta rejalashtirilmagan, lekin fakt xarajat qilingan — yangi limit ochish kerak.';
      } else if (changePct >= 8 || it.executionPct >= 92 || it.yearEndQoldiq <= 0) {
        action = 'increase';
        if (it.yearEndQoldiq <= 0) {
          reason = `Ijro ${it.executionPct}% — qoldiq tugagan, keyingi yilda defitsit bo‘lmasligi uchun oshirish zarur.`;
        } else if (it.hadPositiveAdjustment) {
          reason = `Yil davomida qo‘shimcha (+) smeta kiritilgan, ijro ${it.executionPct}% — yuqoriroq reja kerak.`;
        } else {
          reason = `Yuqori ijro (${it.executionPct}%) + ${it.appliedIndexPct}% indeksatsiya hisobiga oshirish tavsiya etiladi.`;
        }
      } else if (changePct <= -8 || it.executionPct < 65) {
        action = 'decrease';
        if (it.ytdKassa === 0 && it.projectedYearEndKassa === 0) {
          reason = 'Yil davomida kassa xarajati qilinmagan — faqat 20% zaxira qoldirib, ortiqcha limitni kamaytirish mumkin.';
        } else {
          reason = `Past ijro (${it.executionPct}%) — ishlatilmayotgan qoldiqni kamaytirib, ehtiyoj yuqori MTTga yo‘naltirish mumkin.`;
        }
      } else {
        action = 'maintain';
        reason = `Barqaror ijro (${it.executionPct}%) — ${it.appliedIndexPct}% indeksatsiya bilan saqlash maqsadga muvofiq.`;
      }

      if (action === 'increase') {
        incCount += 1;
        increaseMttTotal += 1;
      } else if (action === 'decrease') {
        decCount += 1;
        decreaseMttTotal += 1;
      } else {
        mainCount += 1;
      }

      const monthlySmeta = distributeMonthlySmeta(
        recommendedAnnualSmeta,
        it.effectiveWeights,
        settings.roundingUnit
      );

      for (let m = 1; m <= 12; m++) {
        monthlyTotals[m] = Math.round((monthlyTotals[m] + monthlySmeta[m]) * 100) / 100;
        monthlyGrandTotals[m] = Math.round((monthlyGrandTotals[m] + monthlySmeta[m]) * 100) / 100;
      }

      codeCurrent += it.currentAnnualSmeta;
      codeYtd += it.ytdKassa;
      codeProjected += it.projectedYearEndKassa;
      if (it.priorYearKassa !== null) {
        codeHasPrior = true;
        codePriorSum += it.priorYearKassa;
      }
      codeRec += recommendedAnnualSmeta;

      return {
        sheetName: it.sheetName,
        bogchaNum: it.bogchaNum,
        currentAnnualSmeta: it.currentAnnualSmeta,
        ytdKassa: it.ytdKassa,
        projectedYearEndKassa: it.projectedYearEndKassa,
        priorYearKassa: it.priorYearKassa,
        yearEndQoldiq: it.yearEndQoldiq,
        executionPct: it.executionPct,
        recommendedAnnualSmeta,
        changeAmount,
        changePct,
        action,
        reason,
        monthlySmeta,
      };
    });

    codeCurrent = Math.round(codeCurrent * 100) / 100;
    codeYtd = Math.round(codeYtd * 100) / 100;
    codeProjected = Math.round(codeProjected * 100) / 100;
    codeRec = Math.round(codeRec * 100) / 100;

    const codeChange = Math.round((codeRec - codeCurrent) * 100) / 100;
    const codeChangePct =
      codeCurrent > 0 ? Math.round((codeChange / codeCurrent) * 1000) / 10 : codeRec > 0 ? 100 : 0;
    const codeExecPct =
      codeCurrent > 0 ? Math.round((codeProjected / codeCurrent) * 1000) / 10 : 0;

    let codeAction: ForecastAction = 'maintain';
    let codeReason = '';
    if (codeChangePct >= 8 || codeExecPct >= 92) {
      codeAction = 'increase';
      codeReason = `${incCount} ta bog‘chada ehtiyoj yuqori (o‘rtacha ijro ${codeExecPct}%) — smetani +${codeChangePct}% oshirish tavsiya etiladi.`;
    } else if (codeChangePct <= -8 || codeExecPct < 65) {
      codeAction = 'decrease';
      codeReason = `${decCount} ta bog‘chada katta qoldiq qolmoqda (ijro ${codeExecPct}%) — limitni ${codeChangePct}% optimallashtirish mumkin.`;
    } else {
      codeAction = 'maintain';
      codeReason = `Modda bo‘yicha ijro muvozanatli (${codeExecPct}%) — indeksatsiya doirasida rejalashtirish yetarli.`;
    }

    totalCurrentSmeta += codeCurrent;
    totalProjectedKassa += codeProjected;
    totalRecommendedSmeta += codeRec;

    byCode.push({
      sheetName,
      label: EXPENSE_CODE_LABELS[sheetName] || 'Xarajat moddasi',
      group: items[0].group,
      appliedIndexPct: items[0].appliedIndexPct,
      currentAnnualSmeta: codeCurrent,
      ytdKassa: codeYtd,
      projectedYearEndKassa: codeProjected,
      priorYearKassa: codeHasPrior ? Math.round(codePriorSum * 100) / 100 : null,
      executionPct: codeExecPct,
      recommendedAnnualSmeta: codeRec,
      changeAmount: codeChange,
      changePct: codeChangePct,
      action: codeAction,
      reason: codeReason,
      increaseMttCount: incCount,
      decreaseMttCount: decCount,
      maintainMttCount: mainCount,
      monthlyTotals,
      rows,
    });
  }

  totalCurrentSmeta = Math.round(totalCurrentSmeta * 100) / 100;
  totalProjectedKassa = Math.round(totalProjectedKassa * 100) / 100;
  totalRecommendedSmeta = Math.round(totalRecommendedSmeta * 100) / 100;
  const totalChangeAmount = Math.round((totalRecommendedSmeta - totalCurrentSmeta) * 100) / 100;
  const totalChangePct =
    totalCurrentSmeta > 0 ? Math.round((totalChangeAmount / totalCurrentSmeta) * 1000) / 10 : 0;
  const overallExecutionPct =
    totalCurrentSmeta > 0 ? Math.round((totalProjectedKassa / totalCurrentSmeta) * 1000) / 10 : 0;

  return {
    baseYear,
    targetYear: settings.targetYear,
    priorYearUsed:
      priorYearData?.smetaInfo && settings.usePriorYearTrend ? priorYearData.year : null,
    settings,
    totalCurrentSmeta,
    totalProjectedKassa,
    totalRecommendedSmeta,
    totalChangeAmount,
    totalChangePct,
    overallExecutionPct,
    increaseCodesCount: byCode.filter((c) => c.action === 'increase').length,
    decreaseCodesCount: byCode.filter((c) => c.action === 'decrease').length,
    maintainCodesCount: byCode.filter((c) => c.action === 'maintain').length,
    increaseMttTotal,
    decreaseMttTotal,
    monthlyGrandTotals,
    byCode,
  };
}

/**
 * Helper label for months array re-export convenience.
 */
export { MONTHS_UZ };
