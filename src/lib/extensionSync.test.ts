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
  assert.equal(manifest.version, '2.2.0');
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
    assert.equal(r1.version, '2.2.0');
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


