import * as XLSX from 'xlsx';
import { DEFAULT_BOGCHALAR, MONTHS_UZ } from './bogchalar';
import { colIndexToLetter } from './smetaEngine';

function buildStandardSheet(
  isSalary4111100: boolean,
  initialBudgetPerRow: number,
  seedKassa: Record<string, number> // `${bogchaNum}:${monthIdx}:${colKey}` -> amount
): XLSX.WorkSheet {
  const rows: (string | number | null)[][] = [];
  const row1: (string | number | null)[] = ['№'];
  const row2: (string | number | null)[] = ['MTT'];

  // Build 12 month column blocks
  // Normal sheet: Smeta | +/- (+) | +/- (-) | Kassa | Qoldiq  (5 cols per month)
  // 41 11 100 sheet: Smeta | +/- | 41 11 100 - avans | 47 11 120 | Avans | Qoldiq (6 cols per month)
  const monthStartCols: number[] = [];
  for (let m = 0; m < 12; m++) {
    monthStartCols.push(row1.length + 1); // 1-indexed
    if (isSalary4111100) {
      row1.push(MONTHS_UZ[m], null, null, null, null, null);
      row2.push('Smeta', '+/-', '41 11 100 - avans', '47 11 120', 'Avans', 'Qoldiq');
    } else {
      row1.push(MONTHS_UZ[m], null, null, null, null);
      row2.push('Smeta', '+', '-', 'Kassa', 'Qoldiq');
    }
  }
  rows.push(row1, row2);

  // 32 kindergarten rows (1..35 skipping 19, 31, 32)
  const qoldiqSumsByMonth = new Array(12).fill(0);
  const bogchaRows = DEFAULT_BOGCHALAR.map((b) => b.num);

  for (let idx = 0; idx < bogchaRows.length; idx++) {
    const bNum = bogchaRows[idx];
    const r: (string | number | null)[] = [bNum];
    let runningBalance = initialBudgetPerRow;

    for (let m = 1; m <= 12; m++) {
      if (isSalary4111100) {
        const oylik = seedKassa[`${bNum}:${m}:Oylik`] ?? 0;
        const c47 = seedKassa[`${bNum}:${m}:47 11 120`] ?? 0;
        const avans = seedKassa[`${bNum}:${m}:Avans`] ?? 0;
        const qoldiq = Math.round((runningBalance - oylik - c47 - avans) * 100) / 100;
        r.push(runningBalance, 0, oylik, c47, avans, qoldiq);
        runningBalance = qoldiq;
        qoldiqSumsByMonth[m - 1] += qoldiq;
      } else {
        const plus = seedKassa[`${bNum}:${m}:Plus`] ?? 0;
        const minus = seedKassa[`${bNum}:${m}:Minus`] ?? 0;
        const kassa = seedKassa[`${bNum}:${m}:Kassa`] ?? 0;
        const qoldiq = Math.round((runningBalance + plus - minus - kassa) * 100) / 100;
        r.push(runningBalance, plus, minus, kassa, qoldiq);
        runningBalance = qoldiq;
        qoldiqSumsByMonth[m - 1] += qoldiq;
      }
    }
    rows.push(r);
  }

  // Row 35: Jami
  const jamiRow: (string | number | null)[] = ['Jami'];
  for (let m = 0; m < 12; m++) {
    if (isSalary4111100) {
      jamiRow.push(0, 0, 0, 0, 0, Math.round(qoldiqSumsByMonth[m] * 100) / 100);
    } else {
      jamiRow.push(0, 0, 0, 0, Math.round(qoldiqSumsByMonth[m] * 100) / 100);
    }
  }
  rows.push(jamiRow);

  const ws = XLSX.utils.aoa_to_sheet(rows);
  // Add real SUM formulas on the Jami row for Qoldiq columns while keeping cached value v
  const jamiRowIdx = bogchaRows.length + 3; // 1-indexed (2 headers + 32 rows + 1)
  for (let m = 0; m < 12; m++) {
    const qCol = monthStartCols[m] + (isSalary4111100 ? 5 : 4);
    const colL = colIndexToLetter(qCol);
    const cellRef = `${colL}${jamiRowIdx}`;
    ws[cellRef] = {
      t: 'n',
      v: Math.round(qoldiqSumsByMonth[m] * 100) / 100,
      f: `SUM(${colL}3:${colL}${jamiRowIdx - 1})`,
    };
  }

  return ws;
}

export function createDemoSmetaBuffer(): { fileName: string; buffer: ArrayBuffer } {
  const wb = XLSX.utils.book_new();

  // Seed historical months (Jan..Oct) matching conversation numbers
  const seed4111100: Record<string, number> = {
    '5:10:Avans': 3350000,
  };
  const seed4221: Record<string, number> = {
    '1:1:Kassa': 4200000,
    '1:2:Kassa': 4150000,
    '1:10:Kassa': 3800000,
  };
  const seed4222: Record<string, number> = {
    '1:2:Kassa': 17640000, // 14 364 000 + 3 276 000
    // Seed realistic November Reestr vs Smeta demo comparison against doc #360 (-5M / -6M / -4M):
    // 1-MTT matches (-5M), 5-MTT has a -1.5M mismatch (-4.5M in Smeta), 9-MTT is missing in Smeta
    '1:11:Minus': 5000000,
    '5:11:Minus': 4500000,
  };
  const seed4224: Record<string, number> = {
    '1:3:Kassa': 830000, // 415 000 + 415 000
  };
  const seed4225: Record<string, number> = {
    '1:10:Kassa': 1050000,
  };
  const seed4252110: Record<string, number> = {
    // Deliberate past-month discrepancy: Excel has 1,500,000 in September for 1-MTT, UzASBO has 759,000 (canceled doc!)
    '1:9:Kassa': 1500000,
  };
  const seed4252200: Record<string, number> = {
    '1:6:Kassa': 19996250,
  };
  const seed4252300: Record<string, number> = {
    '1:10:Kassa': 32400000,
    '5:10:Kassa': 21800000,
  };
  const seed4292200: Record<string, number> = {
    '1:10:Kassa': 450000,
  };
  const seed4299990: Record<string, number> = {
    '1:10:Kassa': 374000,
  };

  XLSX.utils.book_append_sheet(wb, buildStandardSheet(true, 1800000000, seed4111100), '41 11 100');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 250000000, {}), '41 11 230');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 480000000, {}), '41 21 100');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 60000000, seed4221), '42 21 000');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 80000000, seed4222), '42 22 000');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 15000000, seed4224), '42 24 000');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 18000000, seed4225), '42 25 000');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 45000000, seed4252110), '42 52 110');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 35000000, seed4252200), '42 52 200');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 420000000, seed4252300), '42 52 300');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 8000000, seed4292200), '42 92 200');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 25000000, seed4299990), '42 99 990');
  // Template sheet "1" for automatic cloning of new expense codes
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 0, {}), '1');

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return { fileName: 'Amaldagi_Smeta_2026_Namuna.xlsx', buffer: out };
}

export function createDemoSorovnomaBuffers(): Array<{ fileName: string; buffer: ArrayBuffer }> {
  // 1) 1-MTT Oylik (05.11.2026 za Oktyabr, no Avans deduction -> shifts cols)
  const wb1 = XLSX.utils.book_new();
  const rows1 = [
    ['ЗАЯВКА № 61'],
    ['Дата', '05.11.2026'],
    [''],
    ['за Октябрь(2026) месяц', null, '1-сон МТМ', '100010860182067091100072002'],
    [''],
    [''],
    [''],
    [''],
    [''],
    [''],
    ['Наименование', 'Код экономической классификации', 'Начисленная заработная плата', 'Удержания', 'Удержания', 'К выдаче', 'Отчисления с начисленной заработной платы (25%)'],
    ['', '', 'всего', 'Подоходный', 'Профсоюз', 'всего к выдаче', 'всего'],
    ['1', '2', '3', '4', '5', '6', '7'],
    ['Основная зарплата', '4111100', 161982440, 19437892, 1619824, 140924724, 0],
    ['Надбавки', '4111230', 7468681, 896241, 0, 6572440, 0],
    ['Соц. налог 25%', '4121100', 0, 0, 0, 0, 42362780],
    ['Всего', '', 169451121, 20334133, 1619824, 147497164, 42362780],
  ];
  XLSX.utils.book_append_sheet(wb1, XLSX.utils.aoa_to_sheet(rows1), 'Заявка');

  // 2) 5-MTT Oylik (05.11.2026 za Oktyabr, WITH Avans deduction 3,350,000 and 4711120 = 218,654 -> extra shifted columns!)
  const wb5Oylik = XLSX.utils.book_new();
  const rows5 = [
    ['ЗАЯВКА № 105'],
    ['Дата', '05.11.2026'],
    [''],
    ['за Октябрь(2026) месяц', null, '5-сон МТМ', '100010860182067091100072014'],
    [''],
    [''],
    [''],
    [''],
    [''],
    [''],
    ['Наименование', 'Код экономической классификации', 'Начисленная заработная плата', 'Удержания', 'Удержания', 'Удержания', 'Удержания', 'К выдаче', 'Отчисления (25%)'],
    ['', '', 'всего', 'Подоходный', 'ИНПС', 'Аванс', 'Контракт', 'всего к выдаче', 'всего'],
    ['1', '2', '3', '4', '5', '6', '7', '8', '9'],
    ['Основная зарплата', '4111100', 62159852, 7459182, 62159, 3350000, 0, 51288511, 0],
    ['Надбавки', '4111230', 9879178, 1185501, 0, 0, 4395656, 4298021, 0],
    ['Соц. налог 25%', '4121100', 0, 0, 0, 0, 0, 0, 18009758],
    ['Льготная (4711120)', '4711120', 218654, 0, 0, 0, 0, 218654, 0],
    ['Всего', '', 72257684, 8644683, 62159, 3350000, 4395656, 55805186, 18009758],
  ];
  XLSX.utils.book_append_sheet(wb5Oylik, XLSX.utils.aoa_to_sheet(rows5), 'Заявка');

  // 3) 5-MTT Noyabr Avans (16.11.2026 za Noyabr, NO Uderjaniya)
  const wb5Avans = XLSX.utils.book_new();
  const rows5Av = [
    ['ЗАЯВКА № 118'],
    ['Дата', '16.11.2026'],
    [''],
    ['за Ноябрь(2026) месяц', null, '5-сон МТМ', '100010860182067091100072014'],
    [''],
    [''],
    [''],
    [''],
    [''],
    [''],
    ['Наименование', 'Код экономической классификации', 'Начисленная заработная плата', 'К выдаче'],
    ['', '', 'всего', 'всего к выдаче'],
    ['1', '2', '3', '4'],
    ['Аванс за Ноябрь', '4111100', 4100000, 4100000],
    ['Всего', '', 4100000, 4100000],
  ];
  XLSX.utils.book_append_sheet(wb5Avans, XLSX.utils.aoa_to_sheet(rows5Av), 'Заявка');

  return [
    { fileName: '1_MTT_Oylik_Okt_Noyabr.xlsx', buffer: XLSX.write(wb1, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer },
    { fileName: '5_MTT_Oylik_Okt_Noyabr.xlsx', buffer: XLSX.write(wb5Oylik, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer },
    { fileName: '5_MTT_Avans_Noyabr.xlsx', buffer: XLSX.write(wb5Avans, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer },
  ];
}

export function createDemoPaymentOrdersJson(): { fileName: string; payload: unknown } {
  return {
    fileName: 'uzasbo_32_mtt_2026_namuna.json',
    payload: {
      exportedAt: '2026-11-23T09:00:00Z',
      year: 2026,
      kindergartens: {
        '1': [
          // Historical months (Jan..Oct) so audit checks pass except Sept 42 52 110
          { id: 1001, docNumber: '000001', docOn: '20.01.2026', acceptionOn: '22.01.2026', docSum: 4200000, itemOfExpenseCode: '4221000', payee: 'IQTISODIYOT VA MOLIYA VAZIRLIGI', details: 'Svet yanvar', status: "To'langan", payerSettlementAccount: '100022860182067091100072002' },
          { id: 1002, docNumber: '000014', docOn: '18.02.2026', acceptionOn: '20.02.2026', docSum: 4150000, itemOfExpenseCode: '4221000', payee: 'IQTISODIYOT VA MOLIYA VAZIRLIGI', details: 'Svet fevral', status: "To'langan", payerSettlementAccount: '100022860182067091100072002' },
          { id: 1003, docNumber: '000015', docOn: '28.01.2026', acceptionOn: '02.02.2026', docSum: 14364000, itemOfExpenseCode: '4222000', payee: 'IQTISODIYOT VA MOLIYA VAZIRLIGI', details: 'Tabbiy gaz yanvar (fevralda qabul qilingan)', status: "To'langan", payerSettlementAccount: '100022860182067091100072002' },
          { id: 1004, docNumber: '000019', docOn: '15.02.2026', acceptionOn: '18.02.2026', docSum: 3276000, itemOfExpenseCode: '4222000', payee: 'IQTISODIYOT VA MOLIYA VAZIRLIGI', details: 'Tabbiy gaz fevral', status: "To'langan", payerSettlementAccount: '100022860182067091100072002' },
          { id: 1005, docNumber: '000030', docOn: '04.02.2026', acceptionOn: '31.03.2026', docSum: 415000, itemOfExpenseCode: '4224000', payee: 'SAMARQAND SUV TAMINOTI', details: 'Ichimlik suvi', status: "To'langan", payerSettlementAccount: '100022860182067091100072002' },
          { id: 1006, docNumber: '000031', docOn: '25.03.2026', acceptionOn: '31.03.2026', docSum: 415000, itemOfExpenseCode: '4224000', payee: 'SAMARQAND SUV TAMINOTI', details: 'Ichimlik suvi mart', status: "To'langan", payerSettlementAccount: '100022860182067091100072002' },
          { id: 1007, docNumber: '000055', docOn: '14.06.2026', acceptionOn: '15.06.2026', docSum: 19996250, itemOfExpenseCode: '4252200', payee: 'SAMARQAND TEKSTIL MCHJ', details: 'Matras va choyshablar', status: "O'tkazilgan", payerSettlementAccount: '100022860182067091100072002' },
          // Deliberate past-month difference in Sept (Excel has 1,500,000, UzASBO now has 759,000)
          { id: 1008, docNumber: '000078', docOn: '12.09.2026', acceptionOn: '15.09.2026', docSum: 759000, itemOfExpenseCode: '4252110', payee: 'SHARQ KITOB SAVDO', details: 'Bolalar kitoblari', status: "O'tkazilgan", payerSettlementAccount: '100022860182067091100072002' },
          { id: 1009, docNumber: '000090', docOn: '15.10.2026', acceptionOn: '17.10.2026', docSum: 3800000, itemOfExpenseCode: '4221000', payee: 'IQTISODIYOT VA MOLIYA VAZIRLIGI', details: 'Svet oktyabr', status: "To'langan", payerSettlementAccount: '100022860182067091100072002' },
          { id: 1010, docNumber: '000091', docOn: '16.10.2026', acceptionOn: '18.10.2026', docSum: 1050000, itemOfExpenseCode: '4225000', payee: 'TOZA XUDUD DUK', details: 'Chiqindi oktyabr', status: "To'langan", payerSettlementAccount: '100022860182067091100072002' },
          { id: 1011, docNumber: '000092', docOn: '20.10.2026', acceptionOn: '22.10.2026', docSum: 32400000, itemOfExpenseCode: '4252300', payee: 'LAZZAT LUKS MCHJ', details: 'Oziq-ovqat autsorsingi oktyabr', status: "To'langan", payerSettlementAccount: '100022860182067091100072002' },
          { id: 1012, docNumber: '000093', docOn: '21.10.2026', acceptionOn: '22.10.2026', docSum: 450000, itemOfExpenseCode: '4292200', payee: "O'ZBEKTELEKOM AK", details: 'Internet oktyabr', status: "To'langan", payerSettlementAccount: '100022860182067091100072002' },
          { id: 1013, docNumber: '000094', docOn: '25.10.2026', acceptionOn: '27.10.2026', docSum: 374000, itemOfExpenseCode: '4299990', payee: 'DAVLAT XIZMATLARI', details: 'Komissiya to‘lovi', status: "O'tkazilgan", payerSettlementAccount: '100022860182067091100072002' },

          // NOVEMBER (Target month!)
          { id: 1101, docNumber: '000101', docOn: '04.11.2026', acceptionOn: '06.11.2026', docSum: 4650000, itemOfExpenseCode: '4221000', payee: 'IQTISODIYOT VA MOLIYA VAZIRLIGI', details: 'Svet noyabr', status: "To'langan", payerSettlementAccount: '100022860182067091100072002' },
          { id: 1102, docNumber: '000102', docOn: '30.10.2026', acceptionOn: '03.11.2026', docSum: 11420000, itemOfExpenseCode: '4222000', payee: 'IQTISODIYOT VA MOLIYA VAZIRLIGI', details: 'Tabbiy gaz (oktyabr hujjati, noyabrda o‘tgan)', status: "To'langan", payerSettlementAccount: '100022860182067091100072002' },
          { id: 1103, docNumber: '000103', docOn: '10.11.2026', acceptionOn: '12.11.2026', docSum: 1050000, itemOfExpenseCode: '4225000', payee: 'TOZA XUDUD DUK', details: 'Chiqindi noyabr', status: "To'langan", payerSettlementAccount: '100022860182067091100072002' },
          { id: 1104, docNumber: '000104', docOn: '14.11.2026', acceptionOn: '16.11.2026', docSum: 34800000, itemOfExpenseCode: '4252300', payee: 'LAZZAT LUKS MCHJ', details: 'Oziq-ovqat autsorsingi noyabr', status: "To'langan", payerSettlementAccount: '100022860182067091100072002' },
          { id: 1105, docNumber: '000105', docOn: '15.11.2026', acceptionOn: '17.11.2026', docSum: 450000, itemOfExpenseCode: '4292200', payee: "O'ZBEKTELEKOM AK", details: 'Internet noyabr', status: "To'langan", payerSettlementAccount: '100022860182067091100072002' },
          // Unrecognized one-time payment without expense code (simulates Excel export row needing classification)
          { id: 1106, docNumber: '000106', docOn: '06.11.2026', acceptionOn: '06.11.2026', docSum: 3126796.9, itemOfExpenseCode: '', payee: 'SOVUQ BULOQ 2018 MCHJ', details: 'Shartnoma №44 bo‘yicha xo‘jalik mahsuloti', status: "To'langan", payerSettlementAccount: '100022860182067091100072002' },
          // New expense code not yet in Smeta sheets (43 54 920)
          { id: 1107, docNumber: '000107', docOn: '18.11.2026', acceptionOn: '19.11.2026', docSum: 12500000, itemOfExpenseCode: '4354920', payee: 'TEXNO SERVIS PLUS MCHJ', details: 'Monoblok kompyuter xaridi', status: "O'tkazilgan", payerSettlementAccount: '100022860182067091100072002' },
          // Pending status ("Yuborilgan") - MUST be ignored!
          { id: 1108, docNumber: '000108', docOn: '22.11.2026', acceptionOn: '22.11.2026', docSum: 8900000, itemOfExpenseCode: '4252110', payee: 'QURILISH MOLLARI BAZASI', details: 'Hali to‘lanmagan hujjat', status: 'Yuborilgan', payerSettlementAccount: '100022860182067091100072002' },
        ],
        '5': [
          { id: 5001, docNumber: '000080', docOn: '20.10.2026', acceptionOn: '22.10.2026', docSum: 21800000, itemOfExpenseCode: '4252300', payee: 'LAZZAT LUKS MCHJ', details: 'Oziq-ovqat oktyabr', status: "To'langan", payerSettlementAccount: '100022860182067091100072006' },
          { id: 5101, docNumber: '000110', docOn: '07.11.2026', acceptionOn: '09.11.2026', docSum: 3180000, itemOfExpenseCode: '4221000', payee: 'IQTISODIYOT VA MOLIYA VAZIRLIGI', details: 'Svet noyabr', status: "To'langan", payerSettlementAccount: '100022860182067091100072006' },
          { id: 5102, docNumber: '000111', docOn: '12.11.2026', acceptionOn: '14.11.2026', docSum: 22950000, itemOfExpenseCode: '4252300', payee: 'LAZZAT LUKS MCHJ', details: 'Oziq-ovqat noyabr', status: "To'langan", payerSettlementAccount: '100022860182067091100072006' },
          { id: 5103, docNumber: '000112', docOn: '18.11.2026', acceptionOn: '19.11.2026', docSum: 1478000, itemOfExpenseCode: '4299990', payee: 'LOYIHA EKSPERTIZA DUK', details: 'Davlat ekspertizasi xizmati', status: "O'tkazilgan", payerSettlementAccount: '100022860182067091100072006' },
        ],
        '12': [
          { id: 12101, docNumber: '000045', docOn: '11.11.2026', acceptionOn: '13.11.2026', docSum: 2940000, itemOfExpenseCode: '4221000', payee: 'IQTISODIYOT VA MOLIYA VAZIRLIGI', details: 'Svet noyabr', status: "To'langan", payerSettlementAccount: '100022860182067091100072013' },
          { id: 12102, docNumber: '000046', docOn: '14.11.2026', acceptionOn: '15.11.2026', docSum: 11044491, itemOfExpenseCode: '4299990', payee: 'KO‘MIR TRANSPORT MCHJ', details: 'Ko‘mir tashish xizmati', status: "O'tkazilgan", payerSettlementAccount: '100022860182067091100072013' },
        ],
      },
    },
  };
}

export function createDemoForma2Buffer(): { fileName: string; buffer: ArrayBuffer } {
  const wb = XLSX.utils.book_new();
  // Exact balances matching our 32-row demo Smeta after November cash is deducted,
  // PLUS 1 real discrepancy on 42 52 110 (741,000 difference from September) and 1 missing sheet (43 54 920)
  const rows = [
    ['Отчет об исполнении сметы расходов (Форма №2)'],
    ['с 01.01.2026 по 23.11.2026', 'Казначейский лицевой счет: 100022860182067091100072035'],
    [''],
    ['Наименование', 'Код расходов', 'Утверждено по смете', 'Кассовые расходы', 'Остаток по смете'],
    ['Электр энергияси', '4221000', 1920000000, 22920000, 1897080000], // 32*60M - (4.2+4.15+3.8+4.65+3.18+2.94)M = 1,897,080,000 (100% MATCH!)
    ['Табиий газ', '4222000', 2560000000, 29060000, 2530940000], // 32*80M - (17.64+11.42)M = 2,530,940,000 (100% MATCH!)
    ['Ичимлик суви', '4224000', 480000000, 830000, 479170000], // 32*15M - 0.83M = 479,170,000 (100% MATCH!)
    ['Чиқинди хизмати', '4225000', 576000000, 2100000, 573900000], // 32*18M - 2.1M = 573,900,000 (100% MATCH!)
    ['Хўжалик ва қурилиш моллари', '4252110', 1440000000, 3885796.9, 1436114203.1], // Diff of 741,000 vs Smeta (from Sept canceled doc)
    ['Юмшоқ инвентарь', '4252200', 1120000000, 19996250, 1100003750], // 100% MATCH!
    ['Озиқ-овқат ва аутсорсинг', '4252300', 13440000000, 111950000, 13328050000], // 100% MATCH!
    ['Интернет ва алоқа', '4292200', 256000000, 900000, 255100000], // 100% MATCH!
    ['Бошқа хизматлар', '4299990', 800000000, 12896491, 787103509], // 100% MATCH!
    ['Компьютер техникаси (янги модда)', '4354920', 15000000, 12500000, 2500000], // Missing sheet in original Smeta!
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Форма №2');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return { fileName: 'Forma_N2_Markaz_Noyabr_2026.xlsx', buffer: out };
}

/**
 * Generates a realistic completed previous-year (2025) archived Smeta workbook
 * across all 32 kindergartens so the economist can test multi-year archive switching
 * and YoY-aware next-year (2027) Smeta forecasting immediately.
 */
export function createDemoPrevYearSmetaBuffer(year = 2025): { fileName: string; buffer: ArrayBuffer } {
  const wb = XLSX.utils.book_new();
  const bogchaNums = DEFAULT_BOGCHALAR.map((b) => b.num);

  const winterWeights = [0.17, 0.16, 0.12, 0.05, 0.02, 0.01, 0.01, 0.01, 0.02, 0.08, 0.16, 0.19];
  const powerWeights = [0.10, 0.095, 0.085, 0.075, 0.07, 0.075, 0.08, 0.075, 0.075, 0.085, 0.095, 0.10];
  const foodWeights = [0.08, 0.08, 0.085, 0.085, 0.09, 0.075, 0.07, 0.075, 0.09, 0.09, 0.09, 0.09];
  const evenWeights = Array.from({ length: 12 }, () => 1 / 12);

  // Deterministic execution factor per kindergarten:
  // High-demand MTTs (1, 5, 7, 12, 20, 28) run at ~96-102% -> need MORE Smeta!
  // Low-utilization MTTs (3, 8, 15, 22, 30) run at ~48-62% -> can REDUCE Smeta!
  // Others run in balanced 78-88% zone.
  const execProfile = (bNum: number, codeShift: number): number => {
    if ([1, 5, 7, 12, 20, 28].includes(bNum)) return 0.96 + ((bNum + codeShift) % 5) * 0.012;
    if ([3, 8, 15, 22, 30].includes(bNum)) return 0.48 + ((bNum + codeShift) % 5) * 0.028;
    return 0.78 + ((bNum + codeShift) % 7) * 0.015;
  };

  const buildYearSeed = (
    annualBudget: number,
    weights: number[],
    codeShift: number,
    isSalary4111100: boolean
  ): Record<string, number> => {
    const seed: Record<string, number> = {};
    for (const bNum of bogchaNums) {
      const targetSpend = annualBudget * execProfile(bNum, codeShift);
      for (let m = 1; m <= 12; m++) {
        const monthly = Math.round((targetSpend * weights[m - 1]) / 10000) * 10000;
        if (isSalary4111100) {
          const avans = Math.round((monthly * 0.35) / 10000) * 10000;
          const oylik = Math.max(0, monthly - avans);
          seed[`${bNum}:${m}:Avans`] = avans;
          seed[`${bNum}:${m}:Oylik`] = oylik;
        } else {
          seed[`${bNum}:${m}:Kassa`] = monthly;
        }
      }
    }
    return seed;
  };

  XLSX.utils.book_append_sheet(wb, buildStandardSheet(true, 1650000000, buildYearSeed(1650000000, evenWeights, 1, true)), '41 11 100');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 225000000, buildYearSeed(225000000, evenWeights, 2, false)), '41 11 230');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 440000000, buildYearSeed(440000000, evenWeights, 3, false)), '41 21 100');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 54000000, buildYearSeed(54000000, powerWeights, 4, false)), '42 21 000');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 72000000, buildYearSeed(72000000, winterWeights, 5, false)), '42 22 000');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 13500000, buildYearSeed(13500000, evenWeights, 6, false)), '42 24 000');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 16000000, buildYearSeed(16000000, evenWeights, 7, false)), '42 25 000');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 42000000, buildYearSeed(42000000, evenWeights, 8, false)), '42 52 110');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 32000000, buildYearSeed(32000000, evenWeights, 9, false)), '42 52 200');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 385000000, buildYearSeed(385000000, foodWeights, 10, false)), '42 52 300');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 7500000, buildYearSeed(7500000, evenWeights, 11, false)), '42 92 200');
  XLSX.utils.book_append_sheet(wb, buildStandardSheet(false, 22000000, buildYearSeed(22000000, evenWeights, 12, false)), '42 99 990');

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return { fileName: `Amaldagi_Smeta_${year}_Arxiv.xlsx`, buffer: out };
}

