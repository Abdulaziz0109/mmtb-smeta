export interface KindergartenInfo {
  num: number;
  name: string;
  inn: string;
  acc22: string; // IV guruh (Mahalliy byudjet 100022...)
  acc10: string; // I-II guruh Ish haqi (Respublika byudjeti 100010...)
}

export interface ClassificationRule {
  id: string;
  keyword: string;
  field: 'both' | 'payee' | 'details';
  expenseCode: string; // Masalan "42 21 000"
  note?: string;
}

export interface ExpenseCodeMeta {
  code: string;
  title: string;
  group: 'I-II' | 'IV';
}

export interface TreasuryAccountGroup {
  id: string;
  name: string;
  description?: string;
  centralAccountCode: string; // Markaz asosiy shaxsiy hisob raqami (27 raqam)
  centralAccountId: number | null; // Ixtiyoriy zaxira orgSettlementAccountId (GetAsSelectList dan avtomat ham topiladi)
  kindergartenAccounts: Record<number, string>; // bogchaNum -> 27 raqamli X/R
  isDefault?: boolean;
}

export const MONTHS_UZ = [
  'Yanvar',
  'Fevral',
  'Mart',
  'Aprel',
  'May',
  'Iyun',
  'Iyul',
  'Avgust',
  'Sentyabr',
  'Oktyabr',
  'Noyabr',
  'Dekabr',
] as const;

export const DEFAULT_BOGCHALAR: KindergartenInfo[] = [
  { num: 1, name: '1-son MTT', inn: '203473909', acc22: '100022860182067091100072002', acc10: '100010860182067091100072002' },
  { num: 2, name: '2-son MTT', inn: '207026139', acc22: '100022860182067091100072003', acc10: '100010860182067091100072003' },
  { num: 3, name: '3-son MTT', inn: '207050498', acc22: '100022860182067091100072004', acc10: '100010860182067091100072012' },
  { num: 4, name: '4-son MTT', inn: '207056251', acc22: '100022860182067091100072005', acc10: '100010860182067091100072013' },
  { num: 5, name: '5-son MTT', inn: '207055364', acc22: '100022860182067091100072006', acc10: '100010860182067091100072014' },
  { num: 6, name: '6-son MTT', inn: '206528004', acc22: '100022860182067091100072007', acc10: '100010860182067091100072015' },
  { num: 7, name: '7-son MTT', inn: '207055371', acc22: '100022860182067091100072008', acc10: '100010860182067091100072016' },
  { num: 8, name: '8-son MTT', inn: '207026146', acc22: '100022860182067091100072009', acc10: '100010860182067091100072017' },
  { num: 9, name: '9-son MTT', inn: '203336680', acc22: '100022860182067091100072010', acc10: '100010860182067091100072018' },
  { num: 10, name: '10-son MTT', inn: '207028364', acc22: '100022860182067091100072011', acc10: '100010860182067091100072019' },
  { num: 11, name: '11-son MTT', inn: '207076401', acc22: '100022860182067091100072012', acc10: '100010860182067091100072020' },
  { num: 12, name: '12-son MTT', inn: '207076425', acc22: '100022860182067091100072013', acc10: '100010860182067091100072021' },
  { num: 13, name: '13-son MTT', inn: '207055356', acc22: '100022860182067091100072014', acc10: '100010860182067091100072022' },
  { num: 14, name: '14-son MTT', inn: '207079642', acc22: '100022860182067091100072015', acc10: '100010860182067091100072023' },
  { num: 15, name: '15-son MTT', inn: '207277863', acc22: '100022860182067091100072016', acc10: '100010860182067091100072024' },
  { num: 16, name: '16-son MTT', inn: '207079674', acc22: '100022860182067091100072017', acc10: '100010860182067091100072025' },
  { num: 17, name: '17-son MTT', inn: '207076393', acc22: '100022860182067091100072018', acc10: '100010860182067091100072026' },
  { num: 18, name: '18-son MTT', inn: '207277870', acc22: '100022860182067091100072019', acc10: '100010860182067091100072027' },
  { num: 20, name: '20-son MTT', inn: '207076433', acc22: '100022860182067091100072020', acc10: '100010860182067091100072028' },
  { num: 21, name: '21-son MTT', inn: '207277894', acc22: '100022860182067091100072021', acc10: '100010860182067091100072029' },
  { num: 22, name: '22-son MTT', inn: '207079634', acc22: '100022860182067091100072022', acc10: '100010860182067091100072030' },
  { num: 23, name: '23-son MTT', inn: '207054666', acc22: '100022860182067091100072023', acc10: '100010860182067091100072031' },
  { num: 24, name: '24-son MTT', inn: '207079659', acc22: '100022860182067091100072024', acc10: '100010860182067091100072032' },
  { num: 25, name: '25-son MTT', inn: '207277855', acc22: '100022860182067091100072032', acc10: '100010860182067091100072040' },
  { num: 26, name: '26-son MTT', inn: '207277903', acc22: '100022860182067091100072025', acc10: '100010860182067091100072033' },
  { num: 27, name: '27-son MTT', inn: '207292363', acc22: '100022860182067091100072026', acc10: '100010860182067091100072034' },
  { num: 28, name: '28-son MTT', inn: '207292370', acc22: '100022860182067091100072027', acc10: '100010860182067091100072035' },
  { num: 29, name: '29-son MTT', inn: '207321001', acc22: '100022860182067091100072028', acc10: '100010860182067091100072036' },
  { num: 30, name: '30-son MTT', inn: '310815142', acc22: '100022860182067091100072031', acc10: '100010860182067091100072039' },
  { num: 33, name: '33-son MTT', inn: '312388705', acc22: '100022860182067091100072034', acc10: '100010860182067091100072041' },
  { num: 34, name: '34-son MTT', inn: '207328370', acc22: '100022860182067091100072029', acc10: '100010860182067091100072037' },
  { num: 35, name: '35-son MTT', inn: '310014736', acc22: '100022860182067091100072030', acc10: '100010860182067091100072038' },
];

export const EXPENSE_CODES: ExpenseCodeMeta[] = [
  { code: '41 11 100', title: 'Asosiy ish haqi va avans', group: 'I-II' },
  { code: '41 11 230', title: 'Qo‘shimcha to‘lovlar va ustamalar', group: 'I-II' },
  { code: '41 21 100', title: 'Ijtimoiy soliq (25%)', group: 'I-II' },
  { code: '42 21 000', title: 'Elektr energiyasi', group: 'IV' },
  { code: '42 22 000', title: 'Tabiiy gaz', group: 'IV' },
  { code: '42 24 000', title: 'Ichimlik suvi va kanalizatsiya', group: 'IV' },
  { code: '42 25 000', title: 'Chiqindi olib chiqish (Toza hudud)', group: 'IV' },
  { code: '42 34 940', title: 'Axborot tizimlari xizmati', group: 'IV' },
  { code: '42 52 110', title: 'Xo‘jalik, qurilish va o‘quv materiallari', group: 'IV' },
  { code: '42 52 200', title: 'Yumshoq inventar va jihozlar (matras, choyshab)', group: 'IV' },
  { code: '42 52 300', title: 'Oziq-ovqat va autsorsing', group: 'IV' },
  { code: '42 92 200', title: 'Internet va aloqa xizmatlari', group: 'IV' },
  { code: '42 99 990', title: 'Boshqa tovar va xizmatlar (ekspertiza, komissiya)', group: 'IV' },
  { code: '43 54 910', title: 'Asosiy vositalar va uskunalar', group: 'IV' },
  { code: '43 54 920', title: 'Kompyuter va orgtexnika', group: 'IV' },
  { code: '43 54 930', title: 'Mebel va jihozlar', group: 'IV' },
  { code: '43 54 970', title: 'Boshqa asosiy vositalar', group: 'IV' },
  { code: '48 21 110', title: 'Davlat boji va yig‘imlar', group: 'IV' },
  { code: '48 21 140', title: 'Jarima va penyalar', group: 'IV' },
  { code: '48 21 190', title: 'Boshqa joriy xarajatlar', group: 'IV' },
];

export const EXPENSE_CODE_LABELS: Record<string, string> = Object.fromEntries(
  EXPENSE_CODES.map((e) => [e.code, e.title])
);

export const DEFAULT_CLASSIFICATION_RULES: ClassificationRule[] = [
  { id: 'r-svet', keyword: 'svet', field: 'details', expenseCode: '42 21 000', note: 'Elektr energiyasi izohi' },
  { id: 'r-elektr', keyword: 'elektr', field: 'both', expenseCode: '42 21 000', note: 'Elektr ta’minoti' },
  { id: 'r-gaz1', keyword: 'tabbiy gaz', field: 'details', expenseCode: '42 22 000', note: 'Tabiiy gaz izohi' },
  { id: 'r-gaz2', keyword: 'tabiiy gaz', field: 'both', expenseCode: '42 22 000', note: 'Tabiiy gaz ta’minoti' },
  { id: 'r-gaz3', keyword: 'hududgaz', field: 'payee', expenseCode: '42 22 000', note: 'Hududgaz kontragenti' },
  { id: 'r-suv', keyword: 'suv taminoti', field: 'payee', expenseCode: '42 24 000', note: 'Suv ta’minoti kontragenti' },
  { id: 'r-chiqindi1', keyword: 'toza xudud', field: 'payee', expenseCode: '42 25 000', note: 'Toza hudud DUK' },
  { id: 'r-chiqindi2', keyword: 'toza hudud', field: 'both', expenseCode: '42 25 000', note: 'Chiqindi xizmati' },
  { id: 'r-chiqindi3', keyword: 'musur', field: 'details', expenseCode: '42 25 000', note: 'Chiqindi izohi' },
  { id: 'r-lazzat', keyword: 'lazzat luks', field: 'payee', expenseCode: '42 52 300', note: 'Oziq-ovqat autsorsingi' },
  { id: 'r-ovqat', keyword: 'oziq-ovqat', field: 'details', expenseCode: '42 52 300', note: 'Oziq-ovqat xaridi' },
  { id: 'r-telecom', keyword: "o'zbektelekom", field: 'payee', expenseCode: '42 92 200', note: 'Internet va aloqa' },
  { id: 'r-unicon', keyword: 'unicon-soft', field: 'payee', expenseCode: '42 92 200', note: 'Elektron hujjat / aloqa' },
  { id: 'r-internet', keyword: 'internet', field: 'details', expenseCode: '42 92 200', note: 'Internet to‘lovi' },
  { id: 'r-matras', keyword: 'matras', field: 'details', expenseCode: '42 52 200', note: 'Yumshoq inventar' },
  { id: 'r-kitob', keyword: 'kitob', field: 'details', expenseCode: '42 52 110', note: 'O‘quv adabiyotlari' },
  { id: 'r-qurilish', keyword: 'qurilish', field: 'details', expenseCode: '42 52 110', note: 'Qurilish mollari' },
  { id: 'r-komissiya', keyword: 'komissiya', field: 'details', expenseCode: '42 99 990', note: 'Bank / xizmat komissiyasi' },
  { id: 'r-ekspertiza', keyword: 'ekspertiza', field: 'details', expenseCode: '42 99 990', note: 'Ekspertiza xizmati' },
];

export function buildDefaultTreasuryAccountGroups(
  bogchalar: KindergartenInfo[] = DEFAULT_BOGCHALAR
): TreasuryAccountGroup[] {
  const acc22Map: Record<number, string> = {};
  const acc10Map: Record<number, string> = {};
  for (const b of bogchalar) {
    acc22Map[b.num] = b.acc22;
    acc10Map[b.num] = b.acc10;
  }

  return [
    {
      id: 'mahalliy-100022',
      name: 'Mahalliy budjet (IV guruh)',
      description: 'Kommunal, oziq-ovqat, xo‘jalik va joriy xarajatlar (100022...)',
      centralAccountCode: '100022860182067091100072035',
      centralAccountId: 647224,
      kindergartenAccounts: acc22Map,
      isDefault: true,
    },
    {
      id: 'respublika-100010',
      name: 'Respublika / Ish haqi (I–II guruh)',
      description: 'Asosiy ish haqi, avans va ijtimoiy soliq (100010...)',
      centralAccountCode: '100010860182067091100072001',
      centralAccountId: null,
      kindergartenAccounts: acc10Map,
      isDefault: true,
    },
  ];
}

/**
 * Builds a flat 27-digit account -> kindergarten number lookup across all TreasuryAccountGroups.
 */
export function buildTreasuryAccountLookup(
  groups: TreasuryAccountGroup[]
): Record<string, number> {
  const lookup: Record<string, number> = {};
  for (const g of groups) {
    if (!g.kindergartenAccounts) continue;
    for (const [numStr, acc] of Object.entries(g.kindergartenAccounts)) {
      const digits = String(acc || '').replace(/\D/g, '');
      const bNum = Number(numStr);
      if (digits.length >= 10 && Number.isFinite(bNum)) {
        lookup[digits] = bNum;
      }
    }
  }
  return lookup;
}

