import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import {
  buildDefaultTreasuryAccountGroups,
  buildTreasuryAccountLookup,
  DEFAULT_BOGCHALAR,
  DEFAULT_CLASSIFICATION_RULES,
  TreasuryAccountGroup,
} from './bogchalar';
import {
  buildSheetLedgerData,
  codeToSheetName,
  computeSheetVisualDirectives,
  computeSmetaUpdate,
  extractEmbeddedSorovnomalarFromJson,
  inspectSmetaWorkbook,
  normStr,
  parseDateMonth,
  parseForma2AndReconcile,
  parseForma2JsonAndReconcile,
  parseNumber,
  parsePaymentOrdersJsonPayload,
  parseSorovnomaWorkbook,
  selectSorovnomaRowsForMonth,
} from './smetaEngine';
import {
  generateBookmarkletUrl,
  generateF12ConsoleScript,
  generateMarkazBookmarkletUrl,
  generateMarkazF12ConsoleScript,
} from './uzasboScripts';
import {
  aggregateOfficialDeltas,
  autoDistributeProportionally,
  buildDeltaSmetaChanges,
  buildSmartAllocationSuggestions,
  compareOfficialVsSmetaExistingDelta,
  getEligibleMonthsForCode,
  parseMarkazBundleJson,
  validateDistributionBalance,
} from './smetaDistribution';
import {
  applyWorksheetVisualsXml,
  exportAccountantQoldiqExcel,
  exportNextYearForecastExcel,
  patchSmetaWorkbookBuffer,
  patchWorksheetXml,
} from './xlsmPatcher';
import {
  createDemoForma2Buffer,
  createDemoPaymentOrdersJson,
  createDemoPrevYearSmetaBuffer,
  createDemoSmetaBuffer,
  createDemoSorovnomaBuffers,
} from './demoGenerator';
import {
  computeNextYearForecast,
  DEFAULT_FORECAST_SETTINGS,
  distributeMonthlySmeta,
} from './forecastEngine';
import {
  buildNextYearSmetaSnapshotFromForecast,
  parseArchiveBackup,
  serializeArchiveBackup,
  YearArchiveStore,
} from './yearArchive';

test('normalization, dates, and numbers handle Uzbek/UzASBO formats accurately', () => {
  assert.equal(normStr("To‘langan"), "to'langan");
  assert.equal(normStr("Oʻtkazilgan"), "o'tkazilgan");
  assert.equal(parseNumber('14 364 000,50'), 14364000.5);
  assert.equal(parseNumber('3,126,796.90'), 3126796.9);
  assert.equal(parseDateMonth('02.02.2026'), 2);
  assert.equal(parseDateMonth('2/2/2026'), 2);
  assert.equal(parseDateMonth('3/31/2026'), 3);
  assert.equal(parseDateMonth('2026-11-19'), 11);
  assert.equal(codeToSheetName('4225000'), '42 25 000');
});

test('PaymentOrder JSON uses acceptionOn month, includes To\'langan/O\'tkazilgan only, and detects unrecognized rows', () => {
  const demo = createDemoPaymentOrdersJson();
  const { records } = parsePaymentOrdersJsonPayload(
    demo.fileName,
    demo.payload,
    DEFAULT_BOGCHALAR,
    DEFAULT_CLASSIFICATION_RULES
  );

  // Pending "Yuborilgan" (id 1108) must be excluded
  assert.equal(records.some((r) => r.docNumber === '000108'), false);
  // Cross-month Gaz (docOn 28.01, acceptionOn 02.02) must land in February (2)
  const febGaz = records.find((r) => r.docNumber === '000015');
  assert.ok(febGaz);
  assert.equal(febGaz.monthIdx, 2);
  assert.equal(febGaz.expenseCode, '42 22 000');

  // Unrecognized SOVUQ BULOQ 2018 (docNumber 000106) must have expenseCode === null
  const unrec = records.find((r) => r.docNumber === '000106');
  assert.ok(unrec);
  assert.equal(unrec.expenseCode, null);
  assert.equal(unrec.docSum, 3126796.9);
});

test('Sorovnoma parser handles shifting columns, Avans deduction, 4711120, 4111230, and 4121100', () => {
  const demos = createDemoSorovnomaBuffers();
  const parsed = demos
    .map((d) => parseSorovnomaWorkbook(d.fileName, d.buffer, DEFAULT_BOGCHALAR, 'Dekabr'))
    .filter((x): x is NonNullable<typeof x> => x !== null);

  assert.equal(parsed.length, 3);

  // 1-MTT Oylik (Oct -> Nov targetMonth=11)
  const mtt1 = parsed.find((p) => p.bogchaNum === 1 && !p.isAvans);
  assert.ok(mtt1);
  assert.equal(mtt1.targetMonth, 11);
  assert.equal(mtt1.values.find((v) => v.sheet === '41 11 100' && v.colKey === 'Oylik')?.amount, 161982440);
  assert.equal(mtt1.values.find((v) => v.sheet === '41 11 230')?.amount, 7468681);
  assert.equal(mtt1.values.find((v) => v.sheet === '41 21 100')?.amount, 42362780);

  // 5-MTT Oylik (Oct -> Nov targetMonth=11, 62,159,852 - 3,350,000 = 58,809,852)
  const mtt5Oylik = parsed.find((p) => p.bogchaNum === 5 && !p.isAvans);
  assert.ok(mtt5Oylik);
  assert.equal(mtt5Oylik.targetMonth, 11);
  assert.equal(mtt5Oylik.values.find((v) => v.sheet === '41 11 100' && v.colKey === 'Oylik')?.amount, 58809852);
  assert.equal(mtt5Oylik.values.find((v) => v.sheet === '41 11 100' && v.colKey === '47 11 120')?.amount, 218654);
  assert.equal(mtt5Oylik.values.find((v) => v.sheet === '41 11 230')?.amount, 9879178);
  assert.equal(mtt5Oylik.values.find((v) => v.sheet === '41 21 100')?.amount, 18009758);

  // 5-MTT Avans (Nov -> Nov targetMonth=11)
  const mtt5Avans = parsed.find((p) => p.bogchaNum === 5 && p.isAvans);
  assert.ok(mtt5Avans);
  assert.equal(mtt5Avans.targetMonth, 11);
  assert.equal(mtt5Avans.values.find((v) => v.sheet === '41 11 100' && v.colKey === 'Avans')?.amount, 4100000);
});

test('Smeta update computes exact diffs, past-month audit, new sheet cloning, and Forma №2 sverka', () => {
  const smetaDemo = createDemoSmetaBuffer();
  const smetaInfo = inspectSmetaWorkbook(smetaDemo.fileName, smetaDemo.buffer);
  assert.equal(smetaInfo.hasTemplateSheet1, true);
  assert.equal(Object.keys(smetaInfo.layouts['42 21 000'].rowMap).length, 32);

  const payDemo = createDemoPaymentOrdersJson();
  const { records } = parsePaymentOrdersJsonPayload(
    payDemo.fileName,
    payDemo.payload,
    DEFAULT_BOGCHALAR,
    DEFAULT_CLASSIFICATION_RULES
  );
  const sorovnomalar = createDemoSorovnomaBuffers()
    .map((d) => parseSorovnomaWorkbook(d.fileName, d.buffer, DEFAULT_BOGCHALAR, 'Dekabr'))
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const unrec = records.find((r) => r.expenseCode === null)!;
  const result = computeSmetaUpdate(
    smetaInfo,
    [11],
    records,
    sorovnomalar,
    { [unrec.id]: '42 52 110' },
    true
  );

  assert.equal(result.unrecognizedCount, 0);
  // New expense sheet "43 54 920" should be scheduled for cloning from sheet "1"
  assert.deepEqual(result.sheetsToCreate, ['43 54 920']);
  // Past-month audit catches September 42 52 110 discrepancy (1,500,000 vs 759,000 = -741,000)
  assert.equal(result.pastDiffs.length, 1);
  assert.equal(result.pastDiffs[0].sheet, '42 52 110');
  assert.equal(result.pastDiffs[0].diff, -741000);

  // Forma №2 reconciliation
  const f2Demo = createDemoForma2Buffer();
  const f2Rows = parseForma2AndReconcile(f2Demo.buffer, smetaInfo, 11, result.changes);
  const elektr = f2Rows.find((r) => r.code === '42 21 000');
  assert.ok(elektr);
  assert.equal(elektr.status, 'match');
  const mat = f2Rows.find((r) => r.code === '42 52 110');
  assert.ok(mat);
  assert.equal(mat.status, 'diff');
  const missing = f2Rows.find((r) => r.code === '43 54 920');
  assert.ok(missing);
  assert.equal(missing.status, 'missing_sheet');
});

test('OOXML surgical patcher preserves xl/vbaProject.bin, formulas, clones template sheet 1, and writes updated values', async () => {
  const smetaDemo = createDemoSmetaBuffer();
  // Inject a fake VBA macro binary into the demo zip to simulate a real .xlsm file
  const baseZip = await JSZip.loadAsync(smetaDemo.buffer);
  baseZip.file('xl/vbaProject.bin', new Uint8Array([0xde, 0xad, 0xbe, 0xef]));
  const xlsmBuf = (await baseZip.generateAsync({ type: 'arraybuffer' })) as ArrayBuffer;

  const smetaInfo = inspectSmetaWorkbook('Smeta.xlsm', xlsmBuf);
  const payDemo = createDemoPaymentOrdersJson();
  const { records } = parsePaymentOrdersJsonPayload(
    payDemo.fileName,
    payDemo.payload,
    DEFAULT_BOGCHALAR,
    DEFAULT_CLASSIFICATION_RULES
  );
  const sorovnomalar = createDemoSorovnomaBuffers()
    .map((d) => parseSorovnomaWorkbook(d.fileName, d.buffer, DEFAULT_BOGCHALAR, 'Dekabr'))
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const result = computeSmetaUpdate(smetaInfo, [11], records, sorovnomalar, {}, true);
  const patchedBytes = await patchSmetaWorkbookBuffer(xlsmBuf, result.changes, result.sheetsToCreate);

  // Verify VBA binary is still intact bit-for-bit!
  const outZip = await JSZip.loadAsync(patchedBytes);
  const vba = await outZip.file('xl/vbaProject.bin')?.async('uint8array');
  assert.ok(vba);
  assert.deepEqual(Array.from(vba), [0xde, 0xad, 0xbe, 0xef]);

  // Verify fullCalcOnLoad="1" is set
  const wbXml = await outZip.file('xl/workbook.xml')?.async('string');
  assert.ok(wbXml && wbXml.includes('fullCalcOnLoad="1"'));

  // Verify XLSX can read back patched values & cloned sheet "43 54 920"
  const outWb = XLSX.read(patchedBytes, { type: 'array' });
  assert.ok(outWb.SheetNames.includes('43 54 920'));
  const reInspected = inspectSmetaWorkbook('Yangilangan_Smeta.xlsm', patchedBytes.buffer as ArrayBuffer);
  assert.equal(reInspected.layouts['42 21 000'].existingValues['Kassa:1:11'], 4650000);
  assert.equal(reInspected.layouts['41 11 100'].existingValues['Oylik:5:11'], 58809852);
  assert.equal(reInspected.layouts['43 54 920'].existingValues['Kassa:1:11'], 12500000);
});

test('patchWorksheetXml preserves style attribute s="..." on existing cells', () => {
  const xml = '<worksheet><sheetData><row r="7"><c r="A7"><v>5</v></c><c r="C7" s="14" t="s"><v>0</v></c></row></sheetData></worksheet>';
  const patched = patchWorksheetXml(xml, [{ row: 7, col: 3, value: 58809852 }]);
  assert.ok(patched.includes('<c r="C7" s="14"><v>58809852</v></c>'));
});

test('selectSorovnomaRowsForMonth enforces 20th-day cutoff and Avans vs Oylik rules', () => {
  const rows = [
    // Late Oct Oylik (28.10) -> must land in Noyabr (11)
    { id: 101, docOn: '28.10.2026', monthOn: '', requestReceivingCashTypeName: 'Иш ҳақи' },
    // Early Nov Oylik (05.11, monthOn 01.10) -> must land in Noyabr (11)
    { id: 102, docOn: '05.11.2026', monthOn: '01.10.2026', requestReceivingCashTypeName: 'Иш ҳақи' },
    // Mid Nov Avans (16.11) -> must land in Noyabr (11)
    { id: 103, docOn: '16.11.2026', monthOn: '01.11.2026', requestReceivingCashTypeName: 'Аванс' },
    // Late Nov Oylik (25.11, no monthOn) -> must NOT appear in Noyabr, MUST appear in Dekabr (12)
    { id: 104, docOn: '25.11.2026', monthOn: '', requestReceivingCashTypeName: 'Иш ҳақи' },
    // Early Dec Oylik (03.12, monthOn 01.11) -> must appear in Dekabr (12)
    { id: 105, docOn: '03.12.2026', monthOn: '01.11.2026', requestReceivingCashTypeName: 'Иш ҳақи' },
    // Dec Oylik (26.12, monthOn 01.12) -> Dekabr only if decPolicy === 'Dekabr'
    { id: 106, docOn: '26.12.2026', monthOn: '01.12.2026', requestReceivingCashTypeName: 'Иш ҳақи' },
  ];

  const nov = selectSorovnomaRowsForMonth(rows, 11, 'Dekabr').map((r) => r.id);
  assert.deepEqual(nov, [101, 102, 103]);

  const decInclude = selectSorovnomaRowsForMonth(rows, 12, 'Dekabr').map((r) => r.id);
  assert.deepEqual(decInclude, [104, 105, 106]);

  const decSkip = selectSorovnomaRowsForMonth(rows, 12, 'Skip').map((r) => r.id);
  assert.deepEqual(decSkip, [104, 105]);
});

test('extractEmbeddedSorovnomalarFromJson decodes base64 PrintAsExcel files inside unified JSON bundle', () => {
  const demos = createDemoSorovnomaBuffers();
  const bundle = {
    year: 2026,
    kindergartens: {},
    sorovnomaFiles: demos.map((d, idx) => ({
      bogchaNum: idx === 0 ? 1 : 5,
      id: 4706200 + idx,
      fileName: d.fileName,
      base64: Buffer.from(new Uint8Array(d.buffer)).toString('base64'),
    })),
  };

  const extracted = extractEmbeddedSorovnomalarFromJson(bundle, DEFAULT_BOGCHALAR, 'Dekabr');
  assert.equal(extracted.length, 3);
  const mtt5Oylik = extracted.find((x) => x.bogchaNum === 5 && !x.isAvans);
  assert.ok(mtt5Oylik);
  assert.equal(mtt5Oylik.values.find((v) => v.sheet === '41 11 100' && v.colKey === 'Oylik')?.amount, 58809852);
  assert.equal(mtt5Oylik.values.find((v) => v.sheet === '41 21 100')?.amount, 18009758);
});

test('generateF12ConsoleScript and generateBookmarkletUrl compile and discover nested GetAuthInfo orgs end-to-end', async () => {
  const scriptNov = generateF12ConsoleScript(DEFAULT_BOGCHALAR, 2026, '30.11.2026', true, 11);
  assert.ok(scriptNov.includes('pageSize: 100'));
  assert.ok(scriptNov.includes('const TARGET_MONTH = 11;'));
  assert.ok(scriptNov.includes('function matchesTargetMonth'));
  assert.ok(scriptNov.includes('PrintAsExcel?id='));
  assert.ok(scriptNov.includes('const MONTH_TAG = "Noyabr";'));

  const scriptAll = generateF12ConsoleScript(DEFAULT_BOGCHALAR, 2026, '31.12.2026', true, 'all');
  assert.ok(scriptAll.includes('const TARGET_MONTH = "all";'));
  assert.ok(scriptAll.includes('const MONTH_TAG = "Yillik";'));

  // Validate bookmarklet compiles with zero syntax errors
  const bm = generateBookmarkletUrl(DEFAULT_BOGCHALAR, 2026, '30.11.2026', true, 11);
  assert.ok(bm.startsWith('javascript:void('));
  assert.doesNotThrow(() => new Function(bm.slice('javascript:'.length)));

  // Execute the generated script against a realistic nested GetAuthInfo (where scalar keys precede organizations!)
  const subset = DEFAULT_BOGCHALAR.slice(0, 2); // 1-MTT and 2-MTT
  const runnable = generateF12ConsoleScript(subset, 2026, '30.11.2026', true, 11).replace(/setTimeout\(r,\s*\d+\)/g, 'setTimeout(r, 0)');
  let downloadedName = '';
  let downloadedBlob: Blob | null = null;

  const mockFetch = async (url: string) => {
    if (url.includes('GetAuthInfo')) {
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            id: 999,
            userName: 'economist',
            currentOrg: { id: 10, name: 'MMTB' },
            userOrganizations: [
              { organizationId: 101, organizationInn: subset[0].inn, shortName: '1-MTT' },
              { value: 102, text: `${subset[1].inn} - 2-son DMTT` },
            ],
          }),
      };
    }
    if (url.includes('SetOrganization')) {
      return { ok: true, status: 200, text: async () => '' };
    }
    if (url.includes('GetAsSelectList')) {
      return { ok: true, status: 200, text: async () => JSON.stringify([{ value: 5001, code: subset[0].acc22 }]) };
    }
    if (url.includes('PaymentOrder/GetList')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ total: 1, rows: [{ id: 1, docSum: 500000 }] }) };
    }
    if (url.includes('RequestReceivingCash/GetList')) {
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            rows: [
              { id: 777, docOn: '28.10.2026', monthOn: '01.10.2026', requestReceivingCashTypeName: 'Иш ҳақи' },
              { id: 778, docOn: '25.11.2026', monthOn: '01.11.2026', requestReceivingCashTypeName: 'Иш ҳақи' },
            ],
          }),
      };
    }
    if (url.includes('PrintAsExcel')) {
      return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([80, 75, 3, 4]).buffer };
    }
    return { ok: false, status: 404, text: async () => '' };
  };

  const mockStorage = { getItem: () => null };
  const mockDoc = {
    createElement: () => ({
      href: '',
      download: '',
      click() {
        downloadedName = this.download;
      },
    }),
  };
  const mockUrl = {
    createObjectURL: (b: Blob) => {
      downloadedBlob = b;
      return 'blob:mock';
    },
  };
  const mockConsole = { log: () => {}, error: () => {} };

  const fn = new Function(
    'fetch',
    'localStorage',
    'sessionStorage',
    'document',
    'URL',
    'console',
    `return ${runnable.replace(/^\/\/.*\n/gm, '')}`
  );
  await fn(mockFetch, mockStorage, mockStorage, mockDoc, mockUrl, mockConsole);

  assert.equal(downloadedName, 'uzasbo_32_mtt_2026_Noyabr.json');
  assert.ok(downloadedBlob);
  const jsonOut = JSON.parse(await (downloadedBlob as Blob).text());
  // Both kindergartens (1 and 2) MUST be found despite scalar keys appearing before userOrganizations!
  assert.deepEqual(Object.keys(jsonOut.kindergartens).sort(), ['1', '2']);
  // Only 28.10 (id 777) matches Noyabr; 25.11 (id 778) must be excluded for Noyabr!
  assert.equal(jsonOut.sorovnomaFiles.length, 2);
  assert.ok(jsonOut.sorovnomaFiles.every((f: { id: number }) => f.id === 777));
});

test('patchWorksheetXml NEVER corrupts self-closing styled cells or swallows adjacent formula cells', () => {
  // Real-world Excel pattern: empty styled Kassa cell D7 is self-closing, followed immediately by formula Qoldiq cell E7!
  const xml =
    '<worksheet><sheetData><row r="7">' +
    '<c r="C7" s="14"><v>60000000</v></c>' +
    '<c r="D7" s="14"/>' +
    '<c r="E7" s="14"><f>C7-D7</f><v>60000000</v></c>' +
    '</row></sheetData></worksheet>';

  const patched = patchWorksheetXml(xml, [{ row: 7, col: 4, value: 4650000 }]);

  // Must preserve s="14" on D7, emit valid XML (NO stray "/" before "<v>"), and preserve E7 formula untouched!
  assert.ok(patched.includes('<c r="D7" s="14"><v>4650000</v></c>'), patched);
  assert.ok(patched.includes('<c r="E7" s="14"><f>C7-D7</f><v>60000000</v></c>'), patched);
  assert.equal(patched.includes('/<v>'), false);
});

test('patchSmetaWorkbookBuffer emits valid <calcPr>, collapses matched past months (skrit), and marks error tabs YELLOW', async () => {
  const smetaDemo = createDemoSmetaBuffer();
  const smetaInfo = inspectSmetaWorkbook(smetaDemo.fileName, smetaDemo.buffer);
  const payDemo = createDemoPaymentOrdersJson();
  const { records } = parsePaymentOrdersJsonPayload(
    payDemo.fileName,
    payDemo.payload,
    DEFAULT_BOGCHALAR,
    DEFAULT_CLASSIFICATION_RULES
  );
  const unrec = records.find((r) => r.expenseCode === null)!;
  const result = computeSmetaUpdate(smetaInfo, [11], records, [], { [unrec.id]: '42 52 110' }, true);
  const f2Rows = parseForma2AndReconcile(createDemoForma2Buffer().buffer, smetaInfo, 11, result.changes);

  const directives = computeSheetVisualDirectives(smetaInfo, 11, f2Rows, result.pastDiffs, true);
  assert.equal(directives['42 21 000'].status, 'match');
  assert.equal(directives['42 21 000'].collapsePastMonths, true);
  assert.equal(directives['42 21 000'].tabColorRgb, null);

  assert.equal(directives['42 52 110'].status, 'error');
  assert.equal(directives['42 52 110'].collapsePastMonths, false);
  assert.equal(directives['42 52 110'].tabColorRgb, 'FFFFD966');

  const patchedBytes = await patchSmetaWorkbookBuffer(
    smetaDemo.buffer,
    result.changes,
    result.sheetsToCreate,
    directives
  );

  const zip = await JSZip.loadAsync(patchedBytes);
  const wbXml = (await zip.file('xl/workbook.xml')?.async('string')) || '';
  // Strictly NO corrupted "<calcPr ... / fullCalcOnLoad"
  assert.equal(/<calcPr[^>]*\/\s+fullCalcOnLoad/.test(wbXml), false, wbXml);
  assert.ok(wbXml.includes('fullCalcOnLoad="1"'));

  // Check sheet XML for 42 21 000 (sheet4.xml) has hidden="1" outlineLevel="1" and NO yellow tab
  const ws4221 = (await zip.file('xl/worksheets/sheet4.xml')?.async('string')) || '';
  assert.ok(ws4221.includes('hidden="1"'), '42 21 000 should collapse past months');
  assert.ok(ws4221.includes('outlineLevel="1"'), '42 21 000 should set outlineLevel="1"');
  assert.equal(ws4221.includes('FFFFD966'), false, 'Matched sheet must not be yellow');

  // Check sheet XML for 42 52 110 (sheet8.xml) has YELLOW tabColor inside <sheetPr> as first child and NOT collapsed
  const ws4252110 = (await zip.file('xl/worksheets/sheet8.xml')?.async('string')) || '';
  assert.ok(ws4252110.includes('<sheetPr><tabColor rgb="FFFFD966"/>'), 'Error sheet must have yellow tabColor first inside sheetPr');
  assert.equal(ws4252110.includes('hidden="1"'), false, 'Error sheet must stay unhidden for inspection');
});

test('applyWorksheetVisualsXml splits wide <col min="1" max="60"> preserving column widths and styles', () => {
  const xml =
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<cols><col min="1" max="60" width="14.5" style="7" customWidth="1"/></cols>' +
    '<sheetData/></worksheet>';

  const updated = applyWorksheetVisualsXml(xml, {
    hideCols: [{ start: 2, end: 51 }],
    unhideCols: [{ start: 52, end: 60 }],
    tabColorRgb: null,
  });

  // Col 1 stays unhidden with width="14.5" style="7"
  assert.ok(updated.includes('<col min="1" max="1" width="14.5" style="7" customWidth="1"/>'), updated);
  // Cols 2..51 are hidden with outlineLevel="1" AND preserved width/style
  assert.ok(updated.includes('<col min="2" max="51" width="14.5" style="7" hidden="1" customWidth="1" outlineLevel="1"/>'), updated);
  // Cols 52..60 stay visible with preserved width/style
  assert.ok(updated.includes('<col min="52" max="60" width="14.5" style="7" customWidth="1"/>'), updated);
});

test('exportAccountantQoldiqExcel exports Qoldiq-only sheets with collapsed previous months and live SUM formulas', async () => {
  const smetaDemo = createDemoSmetaBuffer();
  const smetaInfo = inspectSmetaWorkbook(smetaDemo.fileName, smetaDemo.buffer);
  const payDemo = createDemoPaymentOrdersJson();
  const { records } = parsePaymentOrdersJsonPayload(
    payDemo.fileName,
    payDemo.payload,
    DEFAULT_BOGCHALAR,
    DEFAULT_CLASSIFICATION_RULES
  );
  const result = computeSmetaUpdate(smetaInfo, [11], records, [], {}, true);

  // Verify live ledger computes projected November Qoldiq AND exposes ALL exact Excel columns
  // 42 21 000: Smeta, +, -, Kassa, Qoldiq (5 columns)
  const ledger = buildSheetLedgerData(smetaInfo, '42 21 000', result.changes, DEFAULT_BOGCHALAR);
  assert.ok(ledger);
  assert.deepEqual(
    ledger.columnsByMonth[11].map((c) => c.label),
    ['Smeta', '+', '-', 'Kassa', 'Qoldiq']
  );
  const row1 = ledger.rows.find((r) => r.bogchaNum === 1)!;
  assert.equal(row1.months[11].qoldiq, 43200000);
  const kassaCol11 = ledger.columnsByMonth[11].find((c) => c.role === 'kassa')!.col;
  assert.equal(row1.byCol[kassaCol11].value, 4650000);
  assert.equal(row1.byCol[kassaCol11].changed, true);

  // 41 11 100: Smeta, +/-, 41 11 100 - avans, 47 11 120, Avans, Qoldiq (6 columns)
  const ledgerSalary = buildSheetLedgerData(smetaInfo, '41 11 100', result.changes, DEFAULT_BOGCHALAR);
  assert.ok(ledgerSalary);
  assert.deepEqual(
    ledgerSalary.columnsByMonth[11].map((c) => c.label),
    ['Smeta', '+/-', '41 11 100 - avans', '47 11 120', 'Avans', 'Qoldiq']
  );

  const bytes = await exportAccountantQoldiqExcel(smetaInfo, result.changes, DEFAULT_BOGCHALAR, 11, {});
  const wb = XLSX.read(bytes, { type: 'array' });
  assert.equal(wb.SheetNames[0], 'Jami Qoldiqlar');
  assert.ok(wb.SheetNames.includes('42 21 000'));

  // Verify sheet "42 21 000" has ONLY 13 columns (MTT + 12 months Qoldiq), NOT Smeta/Kassa
  const ws = wb.Sheets['42 21 000'];
  const header = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 })[0];
  assert.equal(header.length, 13);
  assert.equal(header[0], 'MTT');
  assert.equal(header[11], 'Noyabr');

  // Verify OOXML actually collapsed columns 2..11 (Yanvar..Oktyabr) with hidden="1"
  const zip = await JSZip.loadAsync(bytes);
  const sheetXml = (await zip.file('xl/worksheets/sheet1.xml')?.async('string')) || '';
  assert.ok(sheetXml.includes('min="2" max="11"') && sheetXml.includes('hidden="1"'), sheetXml);
});

test('computeNextYearForecast detects increase vs decrease kindergartens, respects seasonality, and sums 12 months exactly', () => {
  const prev2025 = createDemoPrevYearSmetaBuffer(2025);
  const info2025 = inspectSmetaWorkbook(prev2025.fileName, prev2025.buffer);

  // Forecast 2026 directly from completed 2025 archive (12 months full execution)
  const forecast = computeNextYearForecast(
    info2025,
    [],
    DEFAULT_BOGCHALAR,
    2025,
    {
      ...DEFAULT_FORECAST_SETTINGS,
      targetYear: 2026,
      completedMonths: 12,
    },
    null
  );

  assert.equal(forecast.baseYear, 2025);
  assert.equal(forecast.targetYear, 2026);
  assert.ok(forecast.byCode.length >= 12);

  // Check electricity (42 21 000): 1-MTT ran at >96% -> MUST be 'increase'; 3-MTT ran at ~50% -> MUST be 'decrease'
  const elec = forecast.byCode.find((c) => c.sheetName === '42 21 000')!;
  assert.ok(elec);
  const mtt1 = elec.rows.find((r) => r.bogchaNum === 1)!;
  const mtt3 = elec.rows.find((r) => r.bogchaNum === 3)!;
  assert.equal(mtt1.action, 'increase');
  assert.ok(mtt1.recommendedAnnualSmeta > mtt1.currentAnnualSmeta);
  assert.equal(mtt3.action, 'decrease');
  assert.ok(mtt3.recommendedAnnualSmeta < mtt3.currentAnnualSmeta);

  // Check natural gas (42 22 000): winter months (Jan + Dec) MUST exceed summer months (Jun + Jul)
  const gas = forecast.byCode.find((c) => c.sheetName === '42 22 000')!;
  assert.ok(gas);
  assert.ok(
    gas.monthlyTotals[1] + gas.monthlyTotals[12] > (gas.monthlyTotals[6] + gas.monthlyTotals[7]) * 4,
    'Gas forecast should allocate significantly more Smeta in winter than summer'
  );

  // Check exact sum invariant: sum(12 months) === recommendedAnnualSmeta for every row & code
  for (const code of forecast.byCode) {
    for (const r of code.rows) {
      const mSum = Object.values(r.monthlySmeta).reduce((a, b) => a + b, 0);
      assert.equal(mSum, r.recommendedAnnualSmeta, `${code.sheetName} ${r.bogchaNum}-MTT monthly sum mismatch`);
    }
    const codeMonthSum = Object.values(code.monthlyTotals).reduce((a, b) => a + b, 0);
    assert.equal(codeMonthSum, code.recommendedAnnualSmeta);
  }

  // Test edge case in distributeMonthlySmeta
  const dist = distributeMonthlySmeta(12300000, [0.1, 0.1, 0.1, 0.08, 0.08, 0.06, 0.06, 0.06, 0.08, 0.08, 0.1, 0.1], 100000);
  const distSum = Object.values(dist).reduce((a, b) => a + b, 0);
  assert.equal(distSum, 12300000);
});

test('exportNextYearForecastExcel creates 1-column-per-month Smeta sheets with live SUM formulas and fullCalcOnLoad', async () => {
  const prev2025 = createDemoPrevYearSmetaBuffer(2025);
  const info2025 = inspectSmetaWorkbook(prev2025.fileName, prev2025.buffer);
  const smeta2026 = createDemoSmetaBuffer();
  const info2026 = inspectSmetaWorkbook(smeta2026.fileName, smeta2026.buffer);

  const forecast = computeNextYearForecast(
    info2026,
    [],
    DEFAULT_BOGCHALAR,
    2026,
    {
      ...DEFAULT_FORECAST_SETTINGS,
      targetYear: 2027,
      completedMonths: 11,
    },
    { year: 2025, smetaInfo: info2025 }
  );

  assert.equal(forecast.priorYearUsed, 2025);

  const bytes = await exportNextYearForecastExcel(forecast);
  const wb = XLSX.read(bytes, { type: 'array' });
  assert.equal(wb.SheetNames[0], 'Jami Smeta 2027');
  assert.equal(wb.SheetNames[1], 'Tavsiyalar');
  assert.ok(wb.SheetNames.includes('42 21 000'));

  // Verify expense sheet "42 21 000" has strictly 1 column per month ("Smeta") + Yillik Jami (14 cols total)
  const ws = wb.Sheets['42 21 000'];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 });
  assert.equal(matrix[0].length, 14);
  assert.equal(matrix[0][0], 'MTT');
  assert.equal(matrix[0][1], 'Yanvar');
  assert.equal(matrix[0][12], 'Dekabr');
  assert.equal(matrix[0][13], 'Yillik Jami');
  assert.equal(matrix[1][1], 'Smeta');
  assert.equal(matrix[1][12], 'Smeta');
  // Row 3 (1-MTT) must have live =SUM(B3:M3) formula in N3
  assert.equal(ws['N3']?.f, 'SUM(B3:M3)');
  // Bottom Jami row (row 35) must have live =SUM(B3:B34) formula
  assert.equal(ws['B35']?.f, 'SUM(B3:B34)');

  // Verify valid fullCalcOnLoad="1" in OOXML
  const zip = await JSZip.loadAsync(bytes);
  const wbXml = (await zip.file('xl/workbook.xml')?.async('string')) || '';
  assert.ok(wbXml.includes('fullCalcOnLoad="1"'));
});

test('yearArchive backup/restore preserves multiple fiscal years and forecast transition creates valid next-year snapshot', () => {
  const prev2025 = createDemoPrevYearSmetaBuffer(2025);
  const info2025 = inspectSmetaWorkbook(prev2025.fileName, prev2025.buffer);
  const smeta2026 = createDemoSmetaBuffer();
  const info2026 = inspectSmetaWorkbook(smeta2026.fileName, smeta2026.buffer);

  const forecast2027 = computeNextYearForecast(
    info2026,
    [],
    DEFAULT_BOGCHALAR,
    2026,
    { ...DEFAULT_FORECAST_SETTINGS, targetYear: 2027, completedMonths: 11 },
    { year: 2025, smetaInfo: info2025 }
  );
  const snapshot2027 = buildNextYearSmetaSnapshotFromForecast(forecast2027);
  assert.equal(snapshot2027.fileName, 'Reja_Smeta_2027_Prognoz.xlsx');
  assert.ok(snapshot2027.layouts['42 21 000']);
  const elecForecast = forecast2027.byCode.find((c) => c.sheetName === '42 21 000')!;
  const mtt1Forecast = elecForecast.rows.find((r) => r.bogchaNum === 1)!;
  assert.equal(
    snapshot2027.layouts['42 21 000'].existingValues['Smeta:1:1'],
    mtt1Forecast.recommendedAnnualSmeta
  );

  // Round-trip multi-year JSON archive backup
  const store: YearArchiveStore = {
    version: 2,
    activeYear: 2027,
    years: {
      2025: { year: 2025, status: 'archived', activeMonth: 12, savedAt: '2026-01-01T00:00:00Z', smetaInfo: info2025, pendingChanges: [] },
      2026: { year: 2026, status: 'archived', activeMonth: 11, savedAt: '2026-11-23T00:00:00Z', smetaInfo: info2026, pendingChanges: [] },
      2027: { year: 2027, status: 'forecast_draft', activeMonth: 1, savedAt: '2026-11-23T00:00:00Z', smetaInfo: snapshot2027, pendingChanges: [] },
    },
  };
  const json = serializeArchiveBackup(store, DEFAULT_BOGCHALAR, DEFAULT_CLASSIFICATION_RULES);
  const restored = parseArchiveBackup(json);
  assert.ok(restored);
  assert.equal(restored.activeYear, 2027);
  assert.deepEqual(Object.keys(restored.years).sort(), ['2025', '2026', '2027']);
});

test('exportAccountantQoldiqExcel puts 1 month + multiple moddalar on ONE sheet with merged month header and Bogcha + Moddalar layout', async () => {
  const smeta = createDemoSmetaBuffer();
  const info = inspectSmetaWorkbook(smeta.fileName, smeta.buffer);

  const bytes = await exportAccountantQoldiqExcel(
    info,
    [],
    DEFAULT_BOGCHALAR,
    11,
    {},
    '2026-11-23T14:30:00',
    {
      selectedMonths: [11],
      selectedSheets: ['41 11 100', '42 21 000', '42 22 000'],
    }
  );

  const wb = XLSX.read(bytes, { type: 'array' });
  assert.deepEqual(wb.SheetNames, ['Noyabr']);

  const ws = wb.Sheets['Noyabr'];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 });
  // Row 1: wide month title merged across all 5 columns (Bogcha + 3 moddalar + Jami)
  assert.equal(matrix[0][0], 'Noyabr');
  assert.ok(ws['!merges'] && ws['!merges'].length >= 1);
  assert.deepEqual(ws['!merges']![0], { s: { r: 0, c: 0 }, e: { r: 0, c: 4 } });
  // Row 2: Bog‘cha | 41 11 100 | 42 21 000 | 42 22 000 | Jami
  assert.deepEqual(matrix[1], ['Bog‘cha', '41 11 100', '42 21 000', '42 22 000', 'Jami']);
  // Row 3: 1-MTT with live horizontal SUM formula in E3
  assert.equal(matrix[2][0], '1-MTT');
  assert.equal(ws['E3']?.f, 'SUM(B3:D3)');
  // Bottom Jami row (row 35) has live vertical SUM formulas
  assert.equal(matrix[34][0], 'Jami');
  assert.equal(ws['B35']?.f, 'SUM(B3:B34)');
  assert.equal(ws['E35']?.f, 'SUM(E3:E34)');
  // Oxirgi yangilangan footer row is included
  assert.equal(matrix[36][0], 'Oxirgi yangilangan');
});

test('exportAccountantQoldiqExcel puts >1 month on separate sheets per selected modda and hides unselected months (skrit)', async () => {
  const smeta = createDemoSmetaBuffer();
  const info = inspectSmetaWorkbook(smeta.fileName, smeta.buffer);

  const bytes = await exportAccountantQoldiqExcel(
    info,
    [],
    DEFAULT_BOGCHALAR,
    11,
    {},
    '2026-11-23T14:30:00',
    {
      selectedMonths: [3, 11],
      selectedSheets: ['41 11 100', '42 21 000'],
    }
  );

  const wb = XLSX.read(bytes, { type: 'array' });
  assert.deepEqual(wb.SheetNames, ['Jami Qoldiqlar', '41 11 100', '42 21 000']);

  // Inspect OOXML <cols> on sheet3 (42 21 000): Mart (col 4) and Noyabr (col 12) visible; unselected months hidden="1"
  const zip = await JSZip.loadAsync(bytes);
  const sheetXml = (await zip.file('xl/worksheets/sheet3.xml')?.async('string')) || '';
  assert.ok(sheetXml.includes('min="2" max="3"') && sheetXml.includes('hidden="1"'), 'Yan-Fev should be hidden');
  assert.ok(sheetXml.includes('min="5" max="11"') && sheetXml.includes('hidden="1"'), 'Apr-Okt should be hidden');
  assert.ok(!/<col[^>]*min="4"[^>]*hidden="1"/.test(sheetXml), 'Mart (col 4) must be visible');
  assert.ok(!/<col[^>]*min="12"[^>]*hidden="1"/.test(sheetXml), 'Noyabr (col 12) must be visible');
});

test('Markaz F12 script & bookmarklet compile cleanly and call verified Markaz endpoints', () => {
  const script = generateMarkazF12ConsoleScript(2026, '23.11.2026', '100022860182067091100072035', 647224, {
    downloadForma2Excel: true,
    includePaymentRegistry: true,
  });
  assert.ok(script.includes('OrganizationSettlementAccount/GetAsSelectList'));
  assert.ok(script.includes('Report/GetReportFormN2'));
  assert.ok(script.includes('Report/PrintReportFormN2'));
  assert.ok(script.includes('treas/TreasBudget/GetList'));
  assert.ok(script.includes('treas/TreasBudget/Get/'));
  assert.ok(script.includes('fin/PaymentRegistry/GetList'));
  assert.ok(script.includes('100022860182067091100072035'));
  assert.ok(script.includes('647224'));
  assert.doesNotThrow(() => new Function(script));

  // Verify salary central account (fallbackAccountId = null) also compiles cleanly
  const salaryScript = generateMarkazF12ConsoleScript(2026, '23.11.2026', '100010860182067091100072001', null);
  assert.ok(salaryScript.includes('100010860182067091100072001'));
  assert.doesNotThrow(() => new Function(salaryScript));

  const bm = generateMarkazBookmarkletUrl(2026, '23.11.2026', '100022860182067091100072035', 647224, {
    downloadForma2Excel: true,
    includePaymentRegistry: true,
  });
  assert.ok(bm.startsWith('javascript:void('));
  assert.doesNotThrow(() => new Function(bm.slice('javascript:'.length)));
});

test('parseForma2JsonAndReconcile parses GetReportFormN2 JSON, skips green parent subtotals, and reflects budget + cash deltas', () => {
  const smeta = createDemoSmetaBuffer();
  const info = inspectSmetaWorkbook(smeta.fileName, smeta.buffer);

  // Simulate real UzASBO Markaz GetReportFormN2 response with green parent subtotals (4200000, 4220000, 4252100)
  const rawForma2Json = {
    total: 5,
    rows: [
      { itemOfExpenseCode: '4200000', itemOfExpenseName: 'РАСХОДЫ ПО ТОВАРАМ И УСЛУГАМ', budgetAmount: 19566286131, cashExpenseAmount: 18757453442.57, restAmount: 808832688.43, contractRegistrationAmount: 0 },
      { itemOfExpenseCode: '4220000', itemOfExpenseName: 'Коммунальные услуги', budgetAmount: 1110685093, cashExpenseAmount: 1052152288, restAmount: 58532805, contractRegistrationAmount: 0 },
      { itemOfExpenseCode: '4221000', itemOfExpenseName: 'Электроэнергия', budgetAmount: 1935000000, financingAmount: 1935000000, cashExpenseAmount: 12150000, restAmount: 1922850000, contractRegistrationAmount: 1850000000 },
      { itemOfExpenseCode: '4252100', itemOfExpenseName: 'Товарно-материальных запасов', budgetAmount: 1439479663, cashExpenseAmount: 1500000, restAmount: 1437979663, contractRegistrationAmount: 0 },
      { itemOfExpenseCode: '4252110', itemOfExpenseName: 'Товарно-материальных запасов (кроме бумаги)', budgetAmount: 1439479663, cashExpenseAmount: 1500000, restAmount: 1437979663, contractRegistrationAmount: 1400000000 },
    ],
  };

  // Without the +15,000,000 budget delta on 42 21 000, Smeta Nov Qoldiq is 1,907,850,000 (diff = -15,000,000)
  const beforeRows = parseForma2JsonAndReconcile(rawForma2Json, info, 11, []);
  // Green hierarchy parents (4200000, 4220000, 4252100) must be filtered out automatically
  assert.deepEqual(
    beforeRows.map((r) => r.code),
    ['42 21 000', '42 52 110']
  );
  const elecBefore = beforeRows.find((r) => r.code === '42 21 000')!;
  assert.equal(elecBefore.forma2Contract, 1850000000);
  assert.equal(elecBefore.diff, -15000000);
  assert.equal(elecBefore.status, 'diff');

  // After applying a balanced +15,000,000 G'azna-klient redistribution on 42 21 000 (Nov), diff becomes 0 (100% match)!
  const allocs = autoDistributeProportionally(15000000, info, '42 21 000', 11, DEFAULT_BOGCHALAR, 'smeta');
  const budgetChanges = buildDeltaSmetaChanges(
    info,
    [{ key: '42 21 000|11', sheet: '42 21 000', monthIdx: 11, officialDelta: 15000000, allocations: allocs, applied: true }],
    DEFAULT_BOGCHALAR
  );
  assert.ok(budgetChanges.length === 32);
  const afterRows = parseForma2JsonAndReconcile(rawForma2Json, info, 11, budgetChanges);
  const elecAfter = afterRows.find((r) => r.code === '42 21 000')!;
  assert.equal(elecAfter.diff, 0);
  assert.equal(elecAfter.status, 'match');
});

test('Markaz bundle parser + G\'azna-klient redistribution enforces Farq===0 invariant, eligible months, ledger & Excel patching', async () => {
  const smeta = createDemoSmetaBuffer();
  const info = inspectSmetaWorkbook(smeta.fileName, smeta.buffer);

  const mockMarkazBundle = {
    type: 'uzasbo_markaz_bundle',
    settlementAccount: '100022860182067091100072035',
    orgSettlementAccountId: 647224,
    forma2Rows: [
      { itemOfExpenseCode: '4252110', itemOfExpenseName: 'TMZ', budgetAmount: 1439479663, cashExpenseAmount: 1500000, restAmount: 1437979663, contractRegistrationAmount: 1000000 },
    ],
    budgetRegistery: [
      {
        id: 3393157,
        docNumber: '391',
        docOn: '18.11.2026',
        docSum: 0,
        orgSettlementAccount: '100022860182067091100072035',
        budgetType: 'Документ на изменение',
        status: 'Оплачен',
        treasBudgetId: 301573291,
        detail: {
          tables: [
            { itemOfExpenseCode: '4252110', itemOfExpenseName: 'TMZ', month11: -520337, month12: 520337 },
          ],
        },
      },
    ],
  };

  const parsed = parseMarkazBundleJson(mockMarkazBundle);
  assert.equal(parsed.hasForma2, true);
  assert.equal(parsed.budgetDocs.length, 1);
  assert.equal(parsed.budgetDocs[0].treasBudgetId, '301573291');

  // Eligible months for 42 52 110 must ONLY be [11, 12] ("shu va undan keyingi oylar")
  assert.deepEqual(getEligibleMonthsForCode(parsed.budgetDocs, '42 52 110'), [11, 12]);

  const targets = aggregateOfficialDeltas(parsed.budgetDocs);
  assert.equal(targets.length, 2);
  assert.equal(targets[0].monthIdx, 11);
  assert.equal(targets[0].officialDelta, -520337);

  // Strict treasury invariant: unbalanced plan MUST emit 0 Smeta changes even if applied=true
  const unbalancedCheck = validateDistributionBalance(-520337, { 1: -500000 });
  assert.equal(unbalancedCheck.isBalanced, false);
  assert.equal(unbalancedCheck.diff, -20337);
  const rejectedChanges = buildDeltaSmetaChanges(
    info,
    [{ key: '42 52 110|11', sheet: '42 52 110', monthIdx: 11, officialDelta: -520337, allocations: { 1: -500000 }, applied: true }],
    DEFAULT_BOGCHALAR
  );
  assert.equal(rejectedChanges.length, 0);

  // Proportional distribution sums to EXACT -520,337 (diff === 0)
  const exactAllocs = autoDistributeProportionally(-520337, info, '42 52 110', 11, DEFAULT_BOGCHALAR, 'qoldiq');
  const balancedCheck = validateDistributionBalance(-520337, exactAllocs);
  assert.equal(balancedCheck.isBalanced, true);
  assert.equal(balancedCheck.diff, 0);

  // Internal redistribution (officialDelta = -520,337 with both + and - across MTTs)
  const mixedAllocs: Record<number, number> = { 1: -1020337, 5: 500000 };
  assert.equal(validateDistributionBalance(-520337, mixedAllocs).isBalanced, true);

  const deltaChanges = buildDeltaSmetaChanges(
    info,
    [{ key: '42 52 110|11', sheet: '42 52 110', monthIdx: 11, officialDelta: -520337, allocations: mixedAllocs, applied: true }],
    DEFAULT_BOGCHALAR
  );
  // 1-MTT gets Minus = 1,020,337; 5-MTT gets Plus = 500,000
  assert.equal(deltaChanges.length, 2);
  assert.equal(deltaChanges.find((c) => c.bogchaNum === 1)?.colKey, 'Minus');
  assert.equal(deltaChanges.find((c) => c.bogchaNum === 1)?.newVal, 1020337);
  assert.equal(deltaChanges.find((c) => c.bogchaNum === 5)?.colKey, 'Plus');
  assert.equal(deltaChanges.find((c) => c.bogchaNum === 5)?.newVal, 500000);

  // Live ledger reflects Minus on 1-MTT (Qoldiq decreases by 1,020,337 in Nov & Dec) and Plus on 5-MTT (+500,000)
  const ledgerBefore = buildSheetLedgerData(info, '42 52 110', [], DEFAULT_BOGCHALAR)!;
  const ledgerAfter = buildSheetLedgerData(info, '42 52 110', deltaChanges, DEFAULT_BOGCHALAR)!;
  const row1Before = ledgerBefore.rows.find((r) => r.bogchaNum === 1)!;
  const row1After = ledgerAfter.rows.find((r) => r.bogchaNum === 1)!;
  const row5Before = ledgerBefore.rows.find((r) => r.bogchaNum === 5)!;
  const row5After = ledgerAfter.rows.find((r) => r.bogchaNum === 5)!;

  assert.equal(row1After.months[11].qoldiq - row1Before.months[11].qoldiq, -1020337);
  assert.equal(row1After.months[12].qoldiq - row1Before.months[12].qoldiq, -1020337);
  assert.equal(row5After.months[11].qoldiq - row5Before.months[11].qoldiq, 500000);
  // Net total Qoldiq shift across all 32 MTTs equals exact official G'azna-klient delta (-520,337)
  assert.equal(
    ledgerAfter.totalsByMonth[11].qoldiq - ledgerBefore.totalsByMonth[11].qoldiq,
    -520337
  );

  // Surgical Excel patch writes Plus & Minus cells while preserving Jami SUM formulas
  const patchedBytes = await patchSmetaWorkbookBuffer(smeta.buffer, deltaChanges, [], {});
  const patchedWb = XLSX.read(patchedBytes, { type: 'array' });
  const ws = patchedWb.Sheets['42 52 110'];
  const minusChange = deltaChanges.find((c) => c.bogchaNum === 1)!;
  const plusChange = deltaChanges.find((c) => c.bogchaNum === 5)!;
  const minusCellRef = XLSX.utils.encode_cell({ r: minusChange.row - 1, c: minusChange.col - 1 });
  const plusCellRef = XLSX.utils.encode_cell({ r: plusChange.row - 1, c: plusChange.col - 1 });
  assert.equal(ws[minusCellRef]?.v, 1020337);
  assert.equal(ws[plusCellRef]?.v, 500000);
});

test('parseMarkazBundleJson parses TreasBudget/GetList + Get/{id} (january..december) & PaymentRegistry/GetList', () => {
  const rawBundle = {
    type: 'uzasbo_markaz_bundle',
    settlementAccount: '100022860182067091100072035',
    orgSettlementAccountId: 647224,
    forma2Rows: [
      { itemOfExpenseCode: '4252110', itemOfExpenseName: 'TMZ', budgetAmount: 282185140, cashExpenseAmount: 242882727, restAmount: 39302413, contractRegistrationAmount: 242882727 },
    ],
    treasBudgets: [
      {
        id: 2250355,
        dateOn: '18.11.2026',
        signDate: '18.11.2026',
        totalSum: 0,
        budgetType: 'Документ на изменение',
        treasId: 301573291,
        treasStatus: 'Принят к исполнению',
        tables: [
          {
            itemOfExpenseCode: '4252110',
            itemOfExpense: 'Товарно-материальных запасов',
            january: 0, february: 0, march: 0, april: 0, may: 0, june: 0,
            july: 0, august: 0, september: 0, october: 0,
            november: -520337, december: 520337, totalSum: 0,
          },
        ],
      },
    ],
    paymentRegistryRows: [
      {
        id: 3090158,
        docNumber: '2841507910',
        docOn: '18.11.2026',
        acceptionOn: '18.11.2026',
        docSum: 1200000,
        itemOfExpenseCode: '4821140',
        contractorPayee: 'RAQAMLI TRANSFORMATSIYA MARKAZI',
        contractorInn: '307654321',
        contract: '12/2026',
        details: 'Xizmat haqi',
        status: 'Оплачен',
        treasStatus: 'Оплачен',
      },
    ],
  };

  const parsed = parseMarkazBundleJson(rawBundle);
  assert.equal(parsed.budgetDocs.length, 1);
  assert.equal(parsed.budgetDocs[0].treasBudgetId, '301573291');
  assert.equal(parsed.budgetDocs[0].lines.length, 1);
  assert.equal(parsed.budgetDocs[0].lines[0].monthlyDeltas[11], -520337);
  assert.equal(parsed.budgetDocs[0].lines[0].monthlyDeltas[12], 520337);
  assert.equal(parsed.paymentRegistryRows.length, 1);
  assert.equal(parsed.paymentRegistryRows[0].expenseCode, '48 21 140');
  assert.equal(parsed.paymentRegistryRows[0].docSum, 1200000);
});

test('Terilgan (alreadyEntered) docs are excluded from pending targets and compareOfficialVsSmetaExistingDelta detects entered vs unentered', () => {
  const smeta = createDemoSmetaBuffer();
  const info = inspectSmetaWorkbook(smeta.fileName, smeta.buffer);

  const docs = [
    {
      id: 'd1', docNumber: '391', docOn: '18.11.2026', docMonth: 11, treasBudgetId: '301573291',
      budgetType: 'Документ на изменение', status: 'Принят к исполнению', docSum: 10000000,
      settlementAccount: '100022860182067091100072035', source: 'uzasbo_json' as const, alreadyEntered: true,
      lines: [{ sheet: '42 21 000', rawCode: '4221000', title: 'Elektr', monthlyDeltas: { 11: 10000000 }, annualTotal: 10000000 }],
    },
    {
      id: 'd2', docNumber: '392', docOn: '19.11.2026', docMonth: 11, treasBudgetId: '301573292',
      budgetType: 'Документ на изменение', status: 'Принят к исполнению', docSum: 5000000,
      settlementAccount: '100022860182067091100072035', source: 'uzasbo_json' as const, alreadyEntered: false,
      lines: [{ sheet: '42 21 000', rawCode: '4221000', title: 'Elektr', monthlyDeltas: { 11: 5000000 }, annualTotal: 5000000 }],
    },
  ];

  // With excludeEntered=true (default), ONLY d2 (+5,000,000) is pending!
  const pending = aggregateOfficialDeltas(docs, { excludeEntered: true });
  assert.equal(pending.length, 1);
  assert.equal(pending[0].officialDelta, 5000000);

  // Smeta has 0 existing Delta on 42 21 000 Nov -> unenteredDelta = 5,000,000
  const cmpUnentered = compareOfficialVsSmetaExistingDelta(info, '42 21 000', 11, 5000000, DEFAULT_BOGCHALAR);
  assert.equal(cmpUnentered.status, 'unentered');
  assert.equal(cmpUnentered.unenteredDelta, 5000000);

  // Simulate economist already having +5,000,000 in Smeta Plus column -> status = 'entered'
  info.layouts['42 21 000'].existingValues['Plus:1:11'] = 5000000;
  const cmpEntered = compareOfficialVsSmetaExistingDelta(info, '42 21 000', 11, 5000000, DEFAULT_BOGCHALAR);
  assert.equal(cmpEntered.status, 'entered');
  assert.equal(cmpEntered.unenteredDelta, 0);
});

test('buildSmartAllocationSuggestions prioritizes deficit MTTs for +, safe surplus MTTs for -, and exact zero-sum transfers without mutating Smeta', () => {
  const smeta = createDemoSmetaBuffer();
  const info = inspectSmetaWorkbook(smeta.fileName, smeta.buffer);

  // Create a clear deficit on 2-MTT (-3,000,000) and large surplus on 1-MTT (+80,000,000)
  info.layouts['42 21 000'].existingValues['Qoldiq:2:11'] = -3000000;
  info.layouts['42 21 000'].existingValues['Qoldiq:1:11'] = 80000000;

  // 1) Positive delta (+10,000,000): 2-MTT MUST be suggested first to cover its -3,000,000 deficit; exact sum === +10,000,000
  const posSugg = buildSmartAllocationSuggestions(10000000, info, '42 21 000', 11, DEFAULT_BOGCHALAR);
  assert.equal(posSugg[2]?.suggestedDelta, 3000000);
  const posSum = Object.values(posSugg).reduce((a, b) => a + b.suggestedDelta, 0);
  assert.equal(posSum, 10000000);

  // 2) Negative delta (-15,000,000): MUST NOT take from deficit 2-MTT; exact sum === -15,000,000; no donor pushed negative
  const negSugg = buildSmartAllocationSuggestions(-15000000, info, '42 21 000', 11, DEFAULT_BOGCHALAR);
  assert.equal(negSugg[2], undefined);
  const negSum = Object.values(negSugg).reduce((a, b) => a + b.suggestedDelta, 0);
  assert.equal(negSum, -15000000);
  for (const s of Object.values(negSugg)) {
    const q = info.layouts['42 21 000'].existingValues[`Qoldiq:${s.bogchaNum}:11`] ?? 0;
    assert.ok(q + s.suggestedDelta >= -0.01, `${s.bogchaNum}-MTT should not be pushed negative`);
  }

  // 3) Zero-sum internal transfer: shifts +3,000,000 to deficit 2-MTT from surplus 1-MTT with exact net sum 0
  const zeroSugg = buildSmartAllocationSuggestions(0, info, '42 21 000', 11, DEFAULT_BOGCHALAR);
  assert.equal(zeroSugg[2]?.suggestedDelta, 3000000);
  assert.equal(zeroSugg[1]?.suggestedDelta, -3000000);
  const zeroSum = Object.values(zeroSugg).reduce((a, b) => a + b.suggestedDelta, 0);
  assert.equal(zeroSum, 0);
});

test('Extensible TreasuryAccountGroups resolve custom 3rd account payments and 32-MTT script overrides', () => {
  const defaults = buildDefaultTreasuryAccountGroups(DEFAULT_BOGCHALAR);
  assert.equal(defaults.length, 2);
  assert.equal(defaults[0].centralAccountCode, '100022860182067091100072035');
  assert.equal(defaults[1].centralAccountCode, '100010860182067091100072001');

  const customGroup: TreasuryAccountGroup = {
    id: 'rivoj-4001',
    name: 'Rivojlantirish 4001',
    centralAccountCode: '400122860182067091100072001',
    centralAccountId: null,
    kindergartenAccounts: {
      5: '400122860182067091100072006',
    },
  };

  const lookup = buildTreasuryAccountLookup([...defaults, customGroup]);
  assert.equal(lookup['400122860182067091100072006'], 5);

  // Payment JSON using the custom 4001... account without defaultNum resolves to 5-MTT!
  const parsed = parsePaymentOrdersJsonPayload(
    'custom.json',
    [
      {
        id: 901,
        docNumber: '901',
        docOn: '15.11.2026',
        acceptionOn: '15.11.2026',
        docSum: 750000,
        payerSettlementAccount: '400122860182067091100072006',
        itemOfExpenseCode: '4252110',
        payee: 'Test Kontragent',
        details: 'Xo‘jalik mollari',
        status: 'Оплачен',
      },
    ],
    DEFAULT_BOGCHALAR,
    DEFAULT_CLASSIFICATION_RULES,
    lookup
  );
  assert.equal(parsed.records.length, 1);
  assert.equal(parsed.records[0].bogchaNum, 5);
  assert.equal(parsed.records[0].expenseCode, '42 52 110');

  // 32-MTT script with custom group accountOverrideMap includes custom 4001 account and compiles cleanly
  const mttScript = generateF12ConsoleScript(
    DEFAULT_BOGCHALAR,
    2026,
    '30.11.2026',
    false,
    11,
    customGroup.kindergartenAccounts,
    customGroup.name
  );
  assert.ok(mttScript.includes('400122860182067091100072006'));
  assert.ok(mttScript.includes('FALLBACK_ACC_PREFIX = "400122"'));
  assert.doesNotThrow(() => new Function(mttScript));
});





