import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { DEFAULT_BOGCHALAR } from './bogchalar';
import { createDemoSmetaBuffer } from './demoGenerator';
import { inspectSmetaWorkbook } from './smetaEngine';
import { createDemoBudgetChangeDocs } from './smetaDistribution';
import { sanitizeGaznaDocsForAccountant, GaznaDocView } from './gaznaViewHelpers';
import {
  compareRegistryMttWithSmeta,
  exportGaznaSmetaExcel,
} from './gaznaExportAndCompare';

test('compareRegistryMttWithSmeta detects matched, mismatch, missing_in_smeta, missing_in_registry, sheet_missing, and unmapped_org', () => {
  const { buffer } = createDemoSmetaBuffer();
  const smetaInfo = inspectSmetaWorkbook('demo.xlsx', buffer);

  // Seed a Smeta-only delta on 12-MTT in 42 22 000 Nov to verify missing_in_registry detection
  smetaInfo.layouts['42 22 000'].existingValues['Minus:12:11'] = 2500000;
  // Seed a Delta-column salary sheet value on 41 11 100 Nov for 2-MTT
  smetaInfo.layouts['41 11 100'].existingValues['Delta:2:11'] = 10000000;

  const docs: GaznaDocView[] = [
    ...sanitizeGaznaDocsForAccountant(createDemoBudgetChangeDocs()),
    {
      id: '999001',
      docNumber: '405',
      docOn: '20.11.2026',
      docMonth: 11,
      treasBudgetId: '301999001',
      budgetType: 'Документ на изменение',
      status: 'Принят к исполнению',
      docSum: 13000000,
      settlementAccount: '100010860182067091100072001',
      enteredInRegistry: true,
      registryDocNumber: '410',
      lines: [
        {
          sheet: '41 11 100',
          rawCode: '4111100',
          title: 'Ish haqi',
          monthlyDeltas: { 11: 11000000 },
          annualTotal: 11000000,
          orgAllocations: [
            {
              organization: '2-сон МТМ',
              bogchaNum: 2,
              monthlyDeltas: { 11: 10000000 },
              annualTotal: 10000000,
            },
            {
              organization: 'Markaz apparati',
              bogchaNum: null,
              monthlyDeltas: { 11: 1000000 },
              annualTotal: 1000000,
            },
          ],
        },
        {
          sheet: '48 21 140',
          rawCode: '4821140',
          title: 'Boshqa xarajatlar (Smetada varaq yo‘q)',
          monthlyDeltas: { 11: 2000000 },
          annualTotal: 2000000,
          orgAllocations: [
            {
              organization: '3-son MTM',
              bogchaNum: 3,
              monthlyDeltas: { 11: 2000000 },
              annualTotal: 2000000,
            },
          ],
        },
      ],
    },
  ];

  const cmp = compareRegistryMttWithSmeta(docs, smetaInfo, DEFAULT_BOGCHALAR);
  assert.equal(cmp.hasSmeta, true);
  assert.equal(cmp.hasOrgData, true);

  // 1-MTT on 42 22 000 Nov: Reestr -5M, Smeta -5M => matched
  const r1 = cmp.byKey['42 22 000|1|11'];
  assert.ok(r1);
  assert.equal(r1.status, 'matched');
  assert.equal(r1.diff, 0);

  // 5-MTT on 42 22 000 Nov: Reestr -6M, Smeta -4.5M => mismatch (-1.5M)
  const r5 = cmp.byKey['42 22 000|5|11'];
  assert.ok(r5);
  assert.equal(r5.status, 'mismatch');
  assert.equal(r5.registryDelta, -6000000);
  assert.equal(r5.smetaDelta, -4500000);
  assert.equal(r5.diff, -1500000);

  // 9-MTT on 42 22 000 Nov: Reestr -4M, Smeta 0 => missing_in_smeta (-4M)
  const r9 = cmp.byKey['42 22 000|9|11'];
  assert.ok(r9);
  assert.equal(r9.status, 'missing_in_smeta');
  assert.equal(r9.diff, -4000000);

  // 12-MTT on 42 22 000 Nov: Reestr 0, Smeta -2.5M => missing_in_registry (+2.5M)
  const r12 = cmp.byKey['42 22 000|12|11'];
  assert.ok(r12);
  assert.equal(r12.status, 'missing_in_registry');
  assert.equal(r12.registryDelta, 0);
  assert.equal(r12.smetaDelta, -2500000);
  assert.equal(r12.diff, 2500000);

  // 2-MTT on 41 11 100 Nov (Delta column): Reestr +10M, Smeta +10M => matched
  const r2 = cmp.byKey['41 11 100|2|11'];
  assert.ok(r2);
  assert.equal(r2.status, 'matched');

  // Markaz apparati => unmapped_org
  const rUnmapped = cmp.rows.find((r) => r.status === 'unmapped_org');
  assert.ok(rUnmapped);
  assert.equal(rUnmapped.organization, 'Markaz apparati');

  // 48 21 140 => sheet_missing
  const rMissingSheet = cmp.byKey['48 21 140|3|11'];
  assert.ok(rMissingSheet);
  assert.equal(rMissingSheet.status, 'sheet_missing');

  // Mismatches are sorted before matched rows
  assert.equal(cmp.rows[0].status, 'mismatch');
  assert.equal(cmp.rows[cmp.rows.length - 1].status, 'matched');

  // Affected bogcha nums include 3, 5, 9, 12 (NOT 1 or 2)
  assert.deepEqual(cmp.affectedBogchaNums, [3, 5, 9, 12]);
  assert.equal(cmp.matchedCount, 2);
  assert.equal(cmp.mismatchCount, 5);
});

test('compareRegistryMttWithSmeta handles missing Smeta gracefully and respects sheet/month filters', () => {
  const docs = sanitizeGaznaDocsForAccountant(createDemoBudgetChangeDocs());
  const noSmeta = compareRegistryMttWithSmeta(docs, null, DEFAULT_BOGCHALAR);
  assert.equal(noSmeta.hasSmeta, false);
  assert.equal(noSmeta.hasOrgData, true);
  assert.equal(noSmeta.rows.length, 3);
  assert.ok(noSmeta.rows.every((r) => r.status === 'sheet_missing'));

  const { buffer } = createDemoSmetaBuffer();
  const smetaInfo = inspectSmetaWorkbook('demo.xlsx', buffer);
  const filteredMonth = compareRegistryMttWithSmeta(docs, smetaInfo, DEFAULT_BOGCHALAR, {
    monthFilter: 10,
  });
  assert.equal(filteredMonth.rows.length, 0);
});

test('exportGaznaSmetaExcel generates valid .xlsx with Hujjatlar, Modda va MTT kesimi, Modda yig\'ma, live SUM/SUMIF formulas, and fullCalcOnLoad', async () => {
  const { buffer } = createDemoSmetaBuffer();
  const smetaInfo = inspectSmetaWorkbook('demo.xlsx', buffer);
  const docs = sanitizeGaznaDocsForAccountant(createDemoBudgetChangeDocs());
  const comparison = compareRegistryMttWithSmeta(docs, smetaInfo, DEFAULT_BOGCHALAR);

  // 1. Economist export WITH comparison
  const ecoBytes = await exportGaznaSmetaExcel({
    year: 2026,
    docs,
    comparison,
  });
  const ecoWb = XLSX.read(ecoBytes, { type: 'array' });
  assert.deepEqual(ecoWb.SheetNames, [
    'Hujjatlar',
    'Modda va MTT kesimi',
    "Modda yig'ma",
    'MTT Smeta solishtirish',
  ]);

  const wsDetail = ecoWb.Sheets['Modda va MTT kesimi'];
  const detailRows = XLSX.utils.sheet_to_json<(string | number)[]>(wsDetail, { header: 1 });
  // Header + 2 lines (doc 391) + 1 line (doc 360) + 3 MTT rows (doc 360) + Jami row = 8 rows
  assert.equal(detailRows.length, 8);
  assert.equal(detailRows[0][3], 'Daraja');
  assert.equal(detailRows[4][3], 'MTT');
  assert.ok(String(detailRows[4][5]).includes('1-son MTM'));
  // Verify SUMIF formula on bottom Jami row (avoids double counting Modda + MTT)
  assert.ok(String(wsDetail['Q8']?.f || '').startsWith('SUMIF('));
  assert.equal(wsDetail['Q8']?.v, -520337); // Nov: -520337 + 15000000 - 15000000 = -520337

  // Verify MTT Smeta solishtirish sheet formulas
  const wsCmp = ecoWb.Sheets['MTT Smeta solishtirish'];
  assert.equal(wsCmp['G2']?.f, 'E2-F2');
  assert.ok(String(wsCmp['G5']?.f || '').startsWith('SUM('));

  // Verify <calcPr fullCalcOnLoad="1"/> exists inside workbook.xml
  const zip = await JSZip.loadAsync(ecoBytes);
  const wbXml = await zip.file('xl/workbook.xml')!.async('string');
  assert.ok(wbXml.includes('fullCalcOnLoad="1"'));

  // 2. Accountant export WITHOUT comparison (strict isolation)
  const accBytes = await exportGaznaSmetaExcel({
    year: 2026,
    docs,
    comparison: null,
  });
  const accWb = XLSX.read(accBytes, { type: 'array' });
  assert.deepEqual(accWb.SheetNames, [
    'Hujjatlar',
    'Modda va MTT kesimi',
    "Modda yig'ma",
  ]);
  assert.equal(accWb.SheetNames.includes('MTT Smeta solishtirish'), false);

  // 3. Single-document export mode
  const singleBytes = await exportGaznaSmetaExcel({
    year: 2026,
    docs: [docs[1]], // doc 360 with 3 MTT allocations
    singleDocMode: true,
  });
  const singleWb = XLSX.read(singleBytes, { type: 'array' });
  assert.deepEqual(singleWb.SheetNames, ['Modda va MTT kesimi']);
});
