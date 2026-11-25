import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { buildDefaultTreasuryAccountGroups, DEFAULT_BOGCHALAR } from './bogchalar';
import {
  buildExtensionTextFiles,
  DEFAULT_SYNC_FOLDER_NAME,
  generateChromeExtensionZip,
  sanitizeSyncSubfolderName,
} from './uzasboExtension';
import {
  classifyIncomingFile,
  filterNewSyncCandidates,
  isIgnoredTempFileName,
  makeFileSignature,
} from './syncFolderClassifier';
import {
  ensureLocalSyncFolder,
  getOrCreateExtensionDropToken,
  isAllowedSyncFileName,
  listLocalSyncFolder,
  readLocalSyncFile,
  resolveSafeSyncFilePath,
  verifyExtensionDropToken,
  writeLocalSyncFile,
} from '../../server/syncFolder';
import { parseMarkazBundleJson } from './smetaDistribution';
import {
  filterSheetsByAccountGroup,
  getDefaultAccountantAccountGroups,
  isSalaryExpenseCode,
} from './accountantSnapshot';

test('buildExtensionTextFiles & generateChromeExtensionZip produce valid MV3 Chrome/Edge extension with PNG icons', async () => {
  const groups = [
    ...buildDefaultTreasuryAccountGroups(DEFAULT_BOGCHALAR),
    {
      id: 'custom-4001',
      name: 'Rivojlantirish 4001',
      centralAccountCode: '400122860182067091100072001',
      centralAccountId: null,
      kindergartenAccounts: { 1: '400122860182067091100072002' },
    },
  ];

  const cfg = {
    syncFolderName: 'MMTB_UzASBO_Sync',
    year: 2026,
    endDate: '30.11.2026',
    targetMonth: 11 as const,
    includeSorovnoma: true,
    includePaymentRegistry: true,
    downloadForma2Excel: true,
    defaultGroupId: 'custom-4001',
    accountGroups: groups,
    bogchalar: DEFAULT_BOGCHALAR,
  };

  const files = buildExtensionTextFiles({
    ...cfg,
    buildId: 'abc123def456',
    dropToken: 'tok_test_drop_secret_0123456789',
  });
  const manifest = JSON.parse(files['manifest.json']);
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, '2.4.0');
  assert.ok(manifest.permissions.includes('downloads'));
  assert.ok(manifest.permissions.includes('scripting'));
  assert.ok(manifest.permissions.includes('tabs'));
  assert.deepEqual(manifest.host_permissions, [
    'https://uzasbo.uz/*',
    'http://localhost:3000/*',
    'http://127.0.0.1:3000/*',
  ]);
  // Verify intrusive uzasbo.uz floating badge (content_scripts / content.js) is completely removed
  assert.equal(manifest.content_scripts, undefined);
  assert.equal(files['content.js'], undefined);

  // Verify ALL JS files parse cleanly without syntax errors
  assert.doesNotThrow(() => new Function(files['background.js']));
  assert.doesNotThrow(() => new Function(files['config.js']));
  assert.doesNotThrow(() => new Function(files['fsStore.js']));
  assert.doesNotThrow(() => new Function(files['folder.js']));
  assert.doesNotThrow(() => new Function(files['popup.js']));

  // Verify v2.2 2-button popup, live progress bar + cancel, and local server auto-update reload hook exist
  assert.ok(files['popup.html'].includes('1. Markazni yuklash'));
  assert.ok(files['popup.html'].includes('2. 32 ta MTT ni yuklash'));
  assert.ok(files['popup.html'].includes('progressFill'));
  assert.ok(files['popup.html'].includes('progressPct'));
  assert.ok(files['popup.html'].includes('Bekor qilish'));
  assert.ok(files['folder.js'].includes('showDirectoryPicker'));
  assert.ok(files['fsStore.js'].includes('writeFileToHandle'));
  assert.ok(files['config.js'].includes('abc123def456'));
  assert.ok(files['config.js'].includes('tok_test_drop_secret_0123456789'));
  assert.ok(files['popup.js'].includes('/api/extension/version'));
  assert.ok(files['popup.js'].includes('chrome.runtime.reload'));
  assert.ok(files['popup.js'].includes('MMTB_START_JOB'));
  assert.ok(files['popup.js'].includes('MMTB_CANCEL_JOB'));
  assert.ok(files['popup.js'].includes('chrome.storage.onChanged'));

  // Verify custom group + all verified Markaz AND 32-MTT APIs live in background.js (survives tab switches!)
  assert.ok(files['config.js'].includes('400122860182067091100072001'));
  assert.ok(files['background.js'].includes('/api/adm/OrganizationSettlementAccount/GetAsSelectList'));
  assert.ok(files['background.js'].includes('/api/fin-r/Report/GetReportFormN2'));
  assert.ok(files['background.js'].includes('/api/fin-r/Report/PrintReportFormN2'));
  assert.ok(files['background.js'].includes('/api/treas/TreasBudget/GetList'));
  assert.ok(files['background.js'].includes('/api/treas/TreasBudget/Get/'));
  assert.ok(files['background.js'].includes('/api/fin/BudgetRegistery/GetList'));
  assert.ok(files['background.js'].includes('/api/fin/BudgetRegistery/Get/'));
  assert.ok(files['background.js'].includes('/api/fin/BudgetRegistery/GetTable'));
  assert.ok(files['background.js'].includes('ownerId'));
  assert.ok(files['background.js'].includes('/api/fin/PaymentRegistry/GetList'));
  assert.ok(files['background.js'].includes('/api/adm/Account/GetAuthInfo'));
  assert.ok(files['background.js'].includes('/api/idm/Account/SetOrganization'));
  assert.ok(files['background.js'].includes('/api/fin/PaymentOrder/GetList'));
  assert.ok(files['background.js'].includes('/api/salary/RequestReceivingCash/GetList'));
  assert.ok(files['background.js'].includes('/api/salary/RequestReceivingCash/PrintAsExcel'));
  assert.ok(files['background.js'].includes('/api/extension/drop-file'));
  assert.ok(files['background.js'].includes('chrome.action.setBadgeText'));

  // Verify subfolder sanitizer removes traversal/invalid chars
  assert.equal(sanitizeSyncSubfolderName('../MMTB:Sync\\Test'), 'MMTB_Sync_Test');
  assert.equal(sanitizeSyncSubfolderName('   '), DEFAULT_SYNC_FOLDER_NAME);

  // Verify ZIP unpacks cleanly without content.js and with valid PNG icons
  const zipBytes = await generateChromeExtensionZip(cfg);
  const unpacked = await JSZip.loadAsync(zipBytes);
  assert.ok(unpacked.file('MMTB_UzASBO_Extension/manifest.json'));
  assert.ok(unpacked.file('MMTB_UzASBO_Extension/popup.html'));
  assert.ok(unpacked.file('MMTB_UzASBO_Extension/folder.html'));
  assert.ok(unpacked.file('MMTB_UzASBO_Extension/folder.js'));
  assert.ok(unpacked.file('MMTB_UzASBO_Extension/fsStore.js'));
  assert.ok(unpacked.file('MMTB_UzASBO_Extension/background.js'));
  assert.equal(unpacked.file('MMTB_UzASBO_Extension/content.js'), null);
  const icon48 = await unpacked.file('MMTB_UzASBO_Extension/icons/icon48.png')!.async('uint8array');
  assert.equal(icon48[0], 137);
  assert.equal(icon48[1], 80); // P
  assert.equal(icon48[2], 78); // N
  assert.equal(icon48[3], 71); // G

  // Verify unpacked folder exporter writes deterministic buildId, persists dropToken, and removes legacy content.js
  const { exportUnpackedExtension } = await import('../../scripts/export-extension');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mmtb-ext-export-'));
  try {
    const extDir = path.join(tmpRoot, 'MMTB_UzASBO_Extension');
    fs.mkdirSync(extDir, { recursive: true });
    fs.writeFileSync(path.join(extDir, 'content.js'), '// legacy badge');
    const r1 = exportUnpackedExtension(tmpRoot);
    const r2 = exportUnpackedExtension(tmpRoot);
    assert.equal(r1.version, '2.4.0');
    assert.equal(r1.buildId.length, 12);
    assert.equal(r1.buildId, r2.buildId);
    assert.equal(fs.existsSync(path.join(extDir, 'content.js')), false);
    assert.equal(fs.existsSync(path.join(extDir, 'version.json')), true);
    assert.equal(fs.existsSync(path.join(extDir, 'icons', 'icon48.png')), true);
    assert.equal(fs.existsSync(path.join(tmpRoot, '.data', 'ext-drop-token.txt')), true);
    const exportedConfig = fs.readFileSync(path.join(extDir, 'config.js'), 'utf8');
    const persistedToken = fs.readFileSync(path.join(tmpRoot, '.data', 'ext-drop-token.txt'), 'utf8').trim();
    assert.ok(persistedToken.length >= 32);
    assert.ok(exportedConfig.includes(persistedToken));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('syncFolderClassifier accurately classifies incoming UzASBO files, ignores temp files, and deduplicates', () => {
  assert.equal(isIgnoredTempFileName('~$smeta.xlsx'), true);
  assert.equal(isIgnoredTempFileName('uzasbo_markaz.json.crdownload'), true);
  assert.equal(isIgnoredTempFileName('.DS_Store'), true);
  assert.equal(isIgnoredTempFileName('notes.txt'), true);
  assert.equal(isIgnoredTempFileName('uzasbo_markaz_72035.json'), false);

  assert.equal(
    classifyIncomingFile('any_name.json', { type: 'uzasbo_markaz_bundle', forma2: { rows: [] } }),
    'markaz_bundle'
  );
  assert.equal(
    classifyIncomingFile('any_name.json', { type: 'uzasbo_32_mtt_bundle', rows: [], sorovnomalar: [] }),
    'mtt32_payments'
  );
  assert.equal(classifyIncomingFile('EReportForma2_2026.xlsm'), 'forma2_excel');
  assert.equal(classifyIncomingFile('sorovnoma_1_MTT_901.xlsx'), 'sorovnoma_excel');
  assert.equal(classifyIncomingFile('Smeta_DMTT_2026.xlsm'), 'smeta_excel');
  assert.equal(classifyIncomingFile('random_photo.png'), 'ignored');

  const processed = new Set<string>([makeFileSignature('old.json', 100, 1000)]);
  const candidates = [
    { name: 'old.json', size: 100, lastModified: 1000, signature: makeFileSignature('old.json', 100, 1000) },
    { name: 'newer.json', size: 200, lastModified: 3000, signature: makeFileSignature('newer.json', 200, 3000) },
    { name: 'middle.json', size: 150, lastModified: 2000, signature: makeFileSignature('middle.json', 150, 2000) },
    { name: 'downloading.json.crdownload', size: 50, lastModified: 4000, signature: 'dl' },
  ];
  const filtered = filterNewSyncCandidates(candidates, processed);
  assert.deepEqual(
    filtered.map((f) => f.name),
    ['middle.json', 'newer.json']
  );
});

test('server/syncFolder enforces path traversal protection, allowed extensions, and reads local folder cleanly', () => {
  // Security validation
  assert.equal(isAllowedSyncFileName('uzasbo_markaz.json'), true);
  assert.equal(isAllowedSyncFileName('EReportForma2.xlsm'), true);
  assert.equal(isAllowedSyncFileName('../secret.json'), false);
  assert.equal(isAllowedSyncFileName('sub/file.json'), false);
  assert.equal(isAllowedSyncFileName('sub\\file.json'), false);
  assert.equal(isAllowedSyncFileName('.env'), false);
  assert.equal(isAllowedSyncFileName('~$temp.xlsx'), false);
  assert.equal(isAllowedSyncFileName('script.sh'), false);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmtb-sync-test-'));
  try {
    assert.equal(resolveSafeSyncFilePath(tmpDir, '../outside.json'), null);
    assert.ok(resolveSafeSyncFilePath(tmpDir, 'valid.json')?.startsWith(path.resolve(tmpDir)));

    const sub = path.join(tmpDir, 'MMTB_UzASBO_Sync');
    assert.equal(listLocalSyncFolder(sub).exists, false);

    const created = ensureLocalSyncFolder(sub);
    assert.equal(created.exists, true);
    assert.equal(created.files.length, 0);

    fs.writeFileSync(path.join(sub, 'uzasbo_markaz_test.json'), JSON.stringify({ type: 'uzasbo_markaz_bundle' }));
    fs.writeFileSync(path.join(sub, 'ignore_me.txt'), 'not allowed');
    fs.writeFileSync(path.join(sub, '~$lock.xlsx'), 'temp lock');

    const listed = listLocalSyncFolder(sub);
    assert.equal(listed.files.length, 1);
    assert.equal(listed.files[0].name, 'uzasbo_markaz_test.json');

    const readOk = readLocalSyncFile(sub, 'uzasbo_markaz_test.json');
    assert.equal(readOk.ok, true);
    if (readOk.ok) {
      assert.ok(readOk.buffer.toString('utf8').includes('uzasbo_markaz_bundle'));
    }

    const readBad = readLocalSyncFile(sub, '../etc/passwd');
    assert.equal(readBad.ok, false);

    // Direct atomic write via extension drop endpoint helper
    const payload = Buffer.from(JSON.stringify({ type: 'uzasbo_32_mtt_bundle', kindergartens: [] }), 'utf8');
    const writeOk = writeLocalSyncFile(sub, 'uzasbo_32_mtt_2026_11.json', payload);
    assert.equal(writeOk.ok, true);
    if (writeOk.ok) {
      assert.equal(writeOk.bytes, payload.byteLength);
      assert.equal(fs.existsSync(path.join(sub, 'uzasbo_32_mtt_2026_11.json')), true);
    }

    const writeTraversal = writeLocalSyncFile(sub, '../evil.json', payload);
    assert.equal(writeTraversal.ok, false);
    const writeBadExt = writeLocalSyncFile(sub, 'malware.exe', payload);
    assert.equal(writeBadExt.ok, false);

    // Extension drop token creation and constant-time verification
    const dataDir = path.join(tmpDir, '.data');
    const tokenA = getOrCreateExtensionDropToken(dataDir);
    const tokenB = getOrCreateExtensionDropToken(dataDir);
    assert.equal(tokenA, tokenB);
    assert.ok(tokenA.length >= 32);
    assert.equal(verifyExtensionDropToken(dataDir, tokenA), true);
    assert.equal(verifyExtensionDropToken(dataDir, 'wrong-token'), false);
    assert.equal(verifyExtensionDropToken(dataDir, ''), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('parseMarkazBundleJson preserves exact TreasBudget ID for both flat and header+detail payloads', () => {
  const bundle = parseMarkazBundleJson({
    type: 'uzasbo_markaz_bundle',
    year: 2026,
    treasBudgets: [
      {
        header: { id: 9901234, dateOn: '23.11.2026', totalSum: 5000000 },
        detail: { tables: [{ itemOfExpenseCode: '4221000', november: 5000000 }] },
      },
      {
        id: 9905678,
        dateOn: '24.11.2026',
        totalSum: -2000000,
        detail: { tables: [{ itemOfExpenseCode: '4222000', november: -2000000 }] },
      },
    ],
  });
  assert.equal(bundle.budgetDocs.length, 2);
  assert.equal(bundle.budgetDocs[0].id, '9901234');
  assert.equal(bundle.budgetDocs[0].treasBudgetId, '9901234');
  assert.equal(bundle.budgetDocs[0].lines[0].monthlyDeltas[11], 5000000);
  assert.equal(bundle.budgetDocs[1].id, '9905678');
  assert.equal(bundle.budgetDocs[1].lines[0].monthlyDeltas[11], -2000000);
});

test('filterSheetsByAccountGroup accurately scopes moddalar by Hisob raqam (100010 vs 100022 vs custom)', () => {
  const sheets = [
    '41 11 100',
    '41 11 230',
    '41 21 100',
    '47 11 120',
    '42 21 000',
    '42 22 000',
    '42 52 300',
    '43 54 970',
    '48 21 140',
  ];
  const groups = [
    ...getDefaultAccountantAccountGroups(),
    {
      id: 'custom-4001',
      name: 'Rivojlantirish',
      centralAccountCode: '400122860182067091100072099',
      expenseCodes: ['43 54 970', '48 21 140'],
    },
  ];

  assert.equal(isSalaryExpenseCode('41 11 100'), true);
  assert.equal(isSalaryExpenseCode('47 11 120'), true);
  assert.equal(isSalaryExpenseCode('42 21 000'), false);

  assert.deepEqual(filterSheetsByAccountGroup(sheets, 'ALL', groups), sheets);
  assert.deepEqual(filterSheetsByAccountGroup(sheets, 'respublika-100010', groups), [
    '41 11 100',
    '41 11 230',
    '41 21 100',
    '47 11 120',
  ]);
  assert.deepEqual(filterSheetsByAccountGroup(sheets, 'mahalliy-100022', groups), [
    '42 21 000',
    '42 22 000',
    '42 52 300',
    '43 54 970',
    '48 21 140',
  ]);
  assert.deepEqual(filterSheetsByAccountGroup(sheets, 'custom-4001', groups), [
    '43 54 970',
    '48 21 140',
  ]);
});

test('formatMoneyForClipboard formats integers, decimals, negatives, and edge cases cleanly for spreadsheets', async () => {
  const { formatMoneyForClipboard } = await import('./copyMoney');
  assert.equal(formatMoneyForClipboard(0), '0');
  assert.equal(formatMoneyForClipboard(-0), '0');
  assert.equal(formatMoneyForClipboard(0.0001), '0');
  assert.equal(formatMoneyForClipboard(1250000), '1250000');
  assert.equal(formatMoneyForClipboard(-450000), '-450000');
  assert.equal(formatMoneyForClipboard(123456.78), '123456.78');
  assert.equal(formatMoneyForClipboard(123456.7), '123456.7');
  assert.equal(formatMoneyForClipboard(Number.NaN), '0');
});

test('gaznaViewHelpers sanitizes, filters, and aggregates G‘azna smeta documents cleanly', async () => {
  const {
    sanitizeGaznaDocsForAccountant,
    filterGaznaDocs,
    aggregateGaznaMatrix,
    collectGaznaExpenseOptions,
    parseDocDateSortKey,
  } = await import('./gaznaViewHelpers');
  const { createDemoBudgetChangeDocs } = await import('./smetaDistribution');

  const rawDocs = createDemoBudgetChangeDocs();
  // Mark one Economist-only field to verify it is stripped
  rawDocs[0].alreadyEntered = true;

  const sanitized = sanitizeGaznaDocsForAccountant(rawDocs);
  assert.equal(sanitized.length, rawDocs.length);
  for (const d of sanitized) {
    assert.equal('alreadyEntered' in d, false);
    assert.equal('source' in d, false);
    assert.ok(d.lines.every((l) => l.title.length > 0));
  }
  // Sorted newest-first chronologically (DD.MM.YYYY -> YYYYMMDD)
  for (let i = 1; i < sanitized.length; i++) {
    assert.ok(
      parseDocDateSortKey(sanitized[i - 1].docOn) >= parseDocDateSortKey(sanitized[i].docOn)
    );
  }

  // Expense code options & filtering by sheet
  const expOpts = collectGaznaExpenseOptions(sanitized);
  assert.ok(expOpts.length >= 2);
  const targetSheet = expOpts[0].sheet;
  const bySheet = filterGaznaDocs(sanitized, { sheet: targetSheet });
  assert.ok(bySheet.length >= 1);
  assert.ok(bySheet.every((d) => d.lines.some((l) => l.sheet === targetSheet)));

  // Filter by settlementAccount
  const firstAcc = sanitized[0].settlementAccount;
  const byAcc = filterGaznaDocs(sanitized, { accountCode: firstAcc });
  assert.ok(byAcc.length >= 1);
  assert.ok(byAcc.every((d) => d.settlementAccount === firstAcc));

  // Filter by query matching modda code or G'azna ID
  const firstGaznaId = sanitized[0].treasBudgetId || sanitized[0].id;
  const byId = filterGaznaDocs(sanitized, { query: firstGaznaId });
  assert.ok(byId.some((d) => d.id === sanitized[0].id));

  // Aggregate matrix sums match total of all docs & include per-doc breakdown entries
  const matrix = aggregateGaznaMatrix(sanitized);
  assert.ok(matrix.rows.length > 0);
  for (const r of matrix.rows) {
    assert.ok(r.entries.length >= 1);
    const entrySum = r.entries.reduce((s, e) => s + e.annualTotal, 0);
    assert.ok(Math.abs(entrySum - r.annualTotal) < 0.01);
  }
  const scopedMatrix = aggregateGaznaMatrix(bySheet, targetSheet);
  assert.equal(scopedMatrix.rows.length, 1);
  assert.equal(scopedMatrix.rows[0].sheet, targetSheet);

  const expectedTotal = sanitized.reduce(
    (sum, d) => sum + d.lines.reduce((ls, l) => ls + l.annualTotal, 0),
    0
  );
  assert.ok(Math.abs(matrix.grandTotal - expectedTotal) < 0.01);
  const sumOfMonthTotals = Object.values(matrix.totalsByMonth).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sumOfMonthTotals - matrix.grandTotal) < 0.01);
});

test('buildAccountantQoldiqSnapshot publishes sanitized gaznaDocs even when smetaInfo is null', async () => {
  const { buildAccountantQoldiqSnapshot } = await import('./accountantSnapshot');
  const { createDemoBudgetChangeDocs } = await import('./smetaDistribution');
  const { DEFAULT_BOGCHALAR } = await import('./bogchalar');

  const docs = createDemoBudgetChangeDocs();
  docs[0].alreadyEntered = true;

  const snap = buildAccountantQoldiqSnapshot(
    null,
    [],
    DEFAULT_BOGCHALAR,
    2026,
    11,
    {},
    '2026-11-24T12:00:00.000Z',
    undefined,
    docs
  );
  assert.equal(snap.year, 2026);
  assert.equal(snap.sheets.length, 0);
  assert.ok(Array.isArray(snap.gaznaDocs));
  assert.equal(snap.gaznaDocs!.length, docs.length);
  assert.equal('alreadyEntered' in snap.gaznaDocs![0], false);
  assert.equal(snap.gaznaDocs![0].enteredInRegistry, true);
});

test('extractEnteredRegistryMatches & parseMarkazBundleJson auto-detect Terilgan vs Terilmagan from UzASBO Smetalar reestri', async () => {
  const { extractEnteredRegistryMatches } = await import('./smetaDistribution');
  const { sanitizeGaznaDocsForAccountant, filterGaznaDocs, aggregateGaznaMatrix } = await import(
    './gaznaViewHelpers'
  );

  // 1. Pasted TSV text straight from UzASBO Smetalar reestri screenshot
  const pastedRegistry = [
    "ID\tMoliya yili\tHujjat raqami\tSana\tSumma\tByudjet darajasi\tBo'lim kodi\tTashkilot ShG'H\tSmeta turi\tHolati\tG'azna holati\tG'azna sanasi\tYuqori turuvchi tashkilot\tKazna-Klient smeta ID si",
    "3304984\t2026\t367\t21.10.2026\t0,00\t100022\t7091100\t100022860182067091100072035\tXujjatga o'zgartirish\tTo'langan\t\t21.10.2026\tBulung'ur tuman hokimligi\t301517331",
    "3300630\t2026\t359\t29.09.2026\t0,00\t100022\t7091100\t100022860182067091100072035\tXujjatga o'zgartirish\tTo'langan\t\t29.09.2026\tBulung'ur tuman hokimligi\t301476678",
  ].join('\n');

  const knownDocs = [
    { id: '301517331', treasBudgetId: '301517331' },
    { id: '301573291', treasBudgetId: '301573291' },
  ];
  const fromPaste = extractEnteredRegistryMatches(pastedRegistry, knownDocs);
  assert.equal(fromPaste.has('301517331'), true);
  assert.equal(fromPaste.has('301476678'), true);
  assert.equal(fromPaste.has('301573291'), false);
  assert.equal(fromPaste.get('301517331')?.registryDocId, '3304984');
  assert.equal(fromPaste.get('301517331')?.registryDocNumber, '367');

  // 2. Markaz JSON bundle containing BudgetRegistery/GetList rows
  const bundle = parseMarkazBundleJson({
    type: 'uzasbo_markaz_bundle',
    year: 2026,
    treasBudgets: [
      {
        header: { id: 301517331, dateOn: '21.10.2026', totalSum: 1000000 },
        detail: { tables: [{ itemOfExpenseCode: '4252110', october: 1000000 }] },
      },
      {
        header: { id: 301573291, dateOn: '18.11.2026', totalSum: 2500000 },
        detail: { tables: [{ itemOfExpenseCode: '4252110', november: 2500000 }] },
      },
    ],
    budgetRegistery: {
      rows: [
        {
          id: 3304984,
          docNumber: '367',
          statusName: "To'langan",
          treasBudgetId: 301517331,
        },
      ],
    },
  });

  assert.equal(bundle.hasRegistryMatch, true);
  assert.equal(bundle.enteredRegistryCount, 1);
  const enteredDoc = bundle.budgetDocs.find((d) => d.id === '301517331')!;
  const pendingDoc = bundle.budgetDocs.find((d) => d.id === '301573291')!;
  assert.equal(enteredDoc.alreadyEntered, true);
  assert.equal(enteredDoc.registryDocId, '3304984');
  assert.equal(enteredDoc.registryDocNumber, '367');
  assert.equal(pendingDoc.alreadyEntered, false);

  // 3. Sanitized view supports month + entryState filters accurately
  const views = sanitizeGaznaDocsForAccountant(bundle.budgetDocs);
  assert.equal(filterGaznaDocs(views, { entryState: 'entered' }).length, 1);
  assert.equal(filterGaznaDocs(views, { entryState: 'pending' }).length, 1);
  assert.equal(filterGaznaDocs(views, { month: 11 }).length, 1);
  assert.equal(filterGaznaDocs(views, { month: 11 })[0].id, '301573291');
  assert.equal(filterGaznaDocs(views, { month: 10, entryState: 'entered' }).length, 1);
  assert.equal(filterGaznaDocs(views, { month: 11, entryState: 'entered' }).length, 0);

  const novMatrix = aggregateGaznaMatrix(views, 'ALL', 11);
  assert.equal(novMatrix.rows.length, 1);
  assert.equal(novMatrix.totalsByMonth[11], 2500000);
  assert.equal(novMatrix.rows[0].entries.length, 1);
});

test('v2.4 nested { sum } month objects, BudgetRegistery/Get/{id} + GetTable MTT allocations, and asboTreasBudgetId matching', async () => {
  const {
    extractNumericCell,
    parseBudgetRegisteryOrgTable,
    parseOrgNumberFromName,
  } = await import('./smetaDistribution');
  const { sanitizeGaznaDocsForAccountant, filterGaznaDocs } = await import('./gaznaViewHelpers');
  const { buildAccountantQoldiqSnapshot } = await import('./accountantSnapshot');

  // 1. extractNumericCell handles numbers, spaced strings, and nested UzASBO { sum } objects
  assert.equal(extractNumericCell(-520337), -520337);
  assert.equal(extractNumericCell('-520 337,00'), -520337);
  assert.equal(extractNumericCell({ sum: -520337 }), -520337);
  assert.equal(extractNumericCell({ sum: '520 337,00' }), 520337);
  assert.equal(extractNumericCell({ amount: 1200000 }), 1200000);
  assert.equal(extractNumericCell(null), 0);

  // 2. parseOrgNumberFromName extracts MTT numbers cleanly
  assert.equal(parseOrgNumberFromName('5-сон МТМ'), 5);
  assert.equal(parseOrgNumberFromName('2- МТМ'), 2);
  assert.equal(parseOrgNumberFromName('12-son DMTT'), 12);
  assert.equal(parseOrgNumberFromName('Markaz apparati'), null);

  // 3. parseBudgetRegisteryOrgTable parses exact Nov/Dec API payload without column shift
  const orgRows = parseBudgetRegisteryOrgTable([
    {
      organization: '5-сон МТМ',
      organizationId: 5005,
      november: { sum: -520337 },
      december: { sum: 520337 },
      totalSum: 0,
    },
    {
      organization: '2- МТМ',
      organizationId: 5002,
      november: { sum: -100000 },
      december: { sum: 100000 },
      totalSum: 0,
    },
  ]);
  assert.equal(orgRows.length, 2);
  // Sorted numerically by bogchaNum (2 before 5)
  assert.equal(orgRows[0].bogchaNum, 2);
  assert.equal(orgRows[0].organization, '2- МТМ');
  assert.equal(orgRows[1].bogchaNum, 5);
  assert.equal(orgRows[1].monthlyDeltas[11], -520337);
  assert.equal(orgRows[1].monthlyDeltas[12], 520337);
  assert.equal(orgRows[1].annualTotal, 0);

  // 4. parseMarkazBundleJson links via asboTreasBudgetId + hydrates missing TreasBudget lines + attaches MTT orgAllocations
  const bundle = parseMarkazBundleJson({
    type: 'uzasbo_markaz_bundle',
    year: 2026,
    treasBudgets: [
      {
        header: {
          id: 2250355,
          docNumber: '301573291',
          treasBudgetId: 301573291,
          dateOn: '18.11.2026',
          totalSum: 0,
        },
        detail: null, // Simulates empty TreasBudget detail — must hydrate from BudgetRegistery/Get/3393157!
      },
    ],
    budgetRegistery: {
      rows: [
        {
          id: 3393157,
          docNumber: '389',
          statusName: "To'langan",
          detail: {
            id: 3393157,
            asboTreasBudgetId: 2250355,
            treasBudgetId: 301573291,
            tables: [
              {
                itemOfExpenseCode: '4252110',
                itemOfExpense: 'Tovar-moddiy zaxiralar',
                november: { sum: -520337 },
                december: { sum: 520337 },
                totalSum: 0,
              },
              {
                itemOfExpenseCode: '4354970',
                november: { sum: -679663 },
                december: { sum: -520337 },
                totalSum: -1200000,
              },
              {
                itemOfExpenseCode: '4821140',
                november: { sum: 1200000 },
                december: { sum: 0 },
                totalSum: 1200000,
              },
            ],
          },
          orgTables: {
            '4252110': [
              {
                organization: '5-сон МТМ',
                november: { sum: -520337 },
                december: { sum: 520337 },
                totalSum: 0,
              },
            ],
          },
        },
      ],
    },
  });

  assert.equal(bundle.budgetDocs.length, 1);
  const doc = bundle.budgetDocs[0];
  assert.equal(doc.alreadyEntered, true);
  assert.equal(doc.registryDocId, '3393157');
  assert.equal(doc.lines.length, 3);
  const line4252 = doc.lines.find((l) => l.sheet === '42 52 110')!;
  assert.equal(line4252.monthlyDeltas[11], -520337);
  assert.equal(line4252.monthlyDeltas[12], 520337);
  assert.equal(line4252.orgAllocations?.length, 1);
  assert.equal(line4252.orgAllocations?.[0].organization, '5-сон МТМ');
  assert.equal(line4252.orgAllocations?.[0].monthlyDeltas[11], -520337);

  // 5. Sanitized Accountant view & search query preserve and find MTT orgAllocations
  const accViews = sanitizeGaznaDocsForAccountant(bundle.budgetDocs);
  assert.equal(accViews[0].lines[0].orgAllocations?.length, 1);
  assert.equal(filterGaznaDocs(accViews, { query: '5-сон' }).length, 1);

  const snap = buildAccountantQoldiqSnapshot(
    null,
    [],
    DEFAULT_BOGCHALAR,
    2026,
    11,
    {},
    '2026-11-24T12:00:00.000Z',
    undefined,
    bundle.budgetDocs
  );
  assert.equal(snap.gaznaDocs?.[0].lines[0].orgAllocations?.[0].organization, '5-сон МТМ');
});





