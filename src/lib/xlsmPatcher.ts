import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { KindergartenInfo, MONTHS_UZ } from './bogchalar';
import {
  buildSheetLedgerData,
  colIndexToLetter,
  Forma2Row,
  SheetVisualDirective,
  SmetaChangeEntry,
  SmetaWorkbookInfo,
} from './smetaEngine';
import { FullYearForecast } from './forecastEngine';
import { formatUpdatedAtUz } from './dateFormat';

function escapeXmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function unescapeXmlAttr(str: string): string {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function extractAttr(tag: string, attrName: string): string | null {
  const re = new RegExp(`\\b${attrName}="([^"]*)"`);
  const m = tag.match(re);
  return m ? unescapeXmlAttr(m[1]) : null;
}

function colLettersToNum(ref: string): number {
  const letters = ref.replace(/\d+/g, '');
  let num = 0;
  for (let i = 0; i < letters.length; i++) {
    num = num * 26 + (letters.charCodeAt(i) - 64);
  }
  return num;
}

function insertCellOrdered(rowInner: string, targetCol: number, cellXml: string): string {
  const cellRegex = /<c\b(?:[^>"'/]|"[^"]*"|'[^']*')*\br="([A-Z]+\d+)"(?:[^>"'/]|"[^"]*"|'[^']*')*(?:\/>|>[\s\S]*?<\/c>)/g;
  let match: RegExpExecArray | null;
  while ((match = cellRegex.exec(rowInner)) !== null) {
    const existingCol = colLettersToNum(match[1]);
    if (existingCol > targetCol) {
      return rowInner.slice(0, match.index) + cellXml + rowInner.slice(match.index);
    }
  }
  return rowInner + cellXml;
}

/**
 * Surgically updates numeric cell values inside an OOXML worksheet XML string
 * while preserving 100% of existing formulas, styles (s="..."), merged cells, borders, and macros.
 *
 * Uses strict attribute-safe regexes so self-closing styled cells (`<c r="D7" s="14"/>`)
 * NEVER swallow neighboring formula cells (`<c r="E7" s="14"><f>...</f></c>`).
 */
export function patchWorksheetXml(
  xml: string,
  cellUpdates: Array<{ row: number; col: number; value: number }>
): string {
  if (cellUpdates.length === 0) return xml;

  const byRow = new Map<number, Array<{ col: number; ref: string; value: number }>>();
  for (const u of cellUpdates) {
    const ref = `${colIndexToLetter(u.col)}${u.row}`;
    const list = byRow.get(u.row) || [];
    list.push({ col: u.col, ref, value: u.value });
    byRow.set(u.row, list);
  }

  let out = xml;
  const attrSafe = `(?:[^>"'/]|"[^"]*"|'[^']*')*`;

  for (const [rowNum, updates] of byRow.entries()) {
    const fullRowRegex = new RegExp(`(<row\\b${attrSafe}\\br="${rowNum}"${attrSafe}>)([\\s\\S]*?)(<\\/row>)`);
    const selfClosingRowRegex = new RegExp(`<row\\b(${attrSafe}\\br="${rowNum}"${attrSafe})\\/>`);

    const fullRowMatch = out.match(fullRowRegex);
    const selfClosingRowMatch = !fullRowMatch ? out.match(selfClosingRowRegex) : null;

    if (fullRowMatch) {
      let rowInner = fullRowMatch[2];
      for (const u of updates) {
        const selfClosingCell = new RegExp(`<c\\b(${attrSafe}\\br="${u.ref}"${attrSafe})\\/>`);
        const fullCell = new RegExp(`<c\\b(${attrSafe}\\br="${u.ref}"${attrSafe})>([\\s\\S]*?)<\\/c>`);

        if (selfClosingCell.test(rowInner)) {
          rowInner = rowInner.replace(selfClosingCell, (_m, attrs: string) => {
            const cleanedAttrs = attrs.replace(/\s+t="[^"]*"/g, '').replace(/\s+$/, '');
            return `<c${cleanedAttrs}><v>${u.value}</v></c>`;
          });
        } else if (fullCell.test(rowInner)) {
          rowInner = rowInner.replace(fullCell, (_m, attrs: string) => {
            const cleanedAttrs = attrs.replace(/\s+t="[^"]*"/g, '').replace(/\s+$/, '');
            return `<c${cleanedAttrs}><v>${u.value}</v></c>`;
          });
        } else {
          rowInner = insertCellOrdered(rowInner, u.col, `<c r="${u.ref}"><v>${u.value}</v></c>`);
        }
      }
      out = out.replace(fullRowRegex, `${fullRowMatch[1]}${rowInner}${fullRowMatch[3]}`);
    } else if (selfClosingRowMatch) {
      const sorted = [...updates].sort((a, b) => a.col - b.col);
      const cellsXml = sorted.map((u) => `<c r="${u.ref}"><v>${u.value}</v></c>`).join('');
      const rowAttrs = selfClosingRowMatch[1].replace(/\s+$/, '');
      out = out.replace(selfClosingRowRegex, `<row${rowAttrs}>${cellsXml}</row>`);
    } else {
      const sorted = [...updates].sort((a, b) => a.col - b.col);
      const cellsXml = sorted.map((u) => `<c r="${u.ref}"><v>${u.value}</v></c>`).join('');
      const newRowXml = `<row r="${rowNum}">${cellsXml}</row>`;
      out = out.replace('</sheetData>', `${newRowXml}</sheetData>`);
    }
  }

  return out;
}

interface ColSpec {
  width?: string;
  style?: string;
  customWidth?: string;
  bestFit?: string;
  hidden?: boolean;
  outlineLevel?: string;
  extraAttrs: string;
}

function parseColTag(tag: string): { min: number; max: number; spec: ColSpec } | null {
  const minStr = extractAttr(tag, 'min');
  const maxStr = extractAttr(tag, 'max');
  if (!minStr || !maxStr) return null;
  const min = parseInt(minStr, 10);
  const max = parseInt(maxStr, 10);
  if (!Number.isFinite(min) || !Number.isFinite(max) || min < 1 || max < min) return null;

  const width = extractAttr(tag, 'width') ?? undefined;
  const style = extractAttr(tag, 'style') ?? undefined;
  const customWidth = extractAttr(tag, 'customWidth') ?? undefined;
  const bestFit = extractAttr(tag, 'bestFit') ?? undefined;
  const hiddenAttr = extractAttr(tag, 'hidden');
  const hidden = hiddenAttr === '1' || hiddenAttr === 'true';
  const outlineLevel = extractAttr(tag, 'outlineLevel') ?? undefined;

  // Preserve any uncommon attributes (like phonetic, collapsed) without duplicating managed ones
  const stripped = tag
    .replace(/^<col\b/, '')
    .replace(/\/?>$/, '')
    .replace(/\b(?:min|max|width|style|customWidth|bestFit|hidden|outlineLevel)="[^"]*"/g, '')
    .trim();

  return {
    min,
    max,
    spec: {
      width,
      style,
      customWidth,
      bestFit,
      hidden,
      outlineLevel,
      extraAttrs: stripped,
    },
  };
}

function serializeColSpecKey(s: ColSpec): string {
  return JSON.stringify([s.width, s.style, s.customWidth, s.bestFit, s.hidden, s.outlineLevel, s.extraAttrs]);
}

function serializeColTag(min: number, max: number, s: ColSpec): string {
  const parts: string[] = [`min="${min}"`, `max="${max}"`];
  if (s.width !== undefined) parts.push(`width="${s.width}"`);
  if (s.style !== undefined) parts.push(`style="${s.style}"`);
  if (s.hidden) parts.push('hidden="1"');
  if (s.bestFit !== undefined) parts.push(`bestFit="${s.bestFit}"`);
  if (s.customWidth !== undefined) parts.push(`customWidth="${s.customWidth}"`);
  if (s.outlineLevel !== undefined) parts.push(`outlineLevel="${s.outlineLevel}"`);
  if (s.extraAttrs) parts.push(s.extraAttrs);
  return `<col ${parts.join(' ')}/>`;
}

/**
 * Applies ECMA-376 compliant visual directives to a worksheet XML:
 * - Splits existing <cols> cleanly to hide/group past-month columns (hidden="1" outlineLevel="1")
 *   without losing ANY column width, style, or formatting.
 * - Sets or clears <tabColor rgb="FFFFD966"/> inside <sheetPr> (first child of <worksheet>).
 */
export function applyWorksheetVisualsXml(
  xml: string,
  directive: Pick<SheetVisualDirective, 'hideCols' | 'unhideCols' | 'tabColorRgb'>
): string {
  let out = xml;
  const hasHide = directive.hideCols.length > 0;
  const hasUnhide = directive.unhideCols.length > 0;
  const needsSheetPrUpdate = directive.tabColorRgb !== undefined || hasHide;

  // 1. Update <sheetPr> for tabColor (yellow on error) and outlinePr (for +/- grouping button)
  if (needsSheetPrUpdate) {
    const updateSheetPrInner = (inner: string): string => {
      let next = inner.replace(/<tabColor\b[^>]*\/?>(?:<\/tabColor>)?/g, '');
      if (directive.tabColorRgb) {
        // ECMA-376: <tabColor> MUST be the first child of <sheetPr>
        next = `<tabColor rgb="${directive.tabColorRgb}"/>${next}`;
      }
      if (hasHide && !/<outlinePr\b/.test(next)) {
        // <outlinePr> comes right after <tabColor> (if any) and before <pageSetUpPr>
        if (/<tabColor\b[^>]*\/>/.test(next)) {
          next = next.replace(/(<tabColor\b[^>]*\/>)/, '$1<outlinePr summaryBelow="1" summaryRight="1"/>');
        } else {
          next = `<outlinePr summaryBelow="1" summaryRight="1"/>${next}`;
        }
      }
      return next;
    };

    const fullSheetPr = /<sheetPr\b([^>]*)>([\s\S]*?)<\/sheetPr>/;
    const selfClosingSheetPr = /<sheetPr\b([^>]*?)\s*\/>/;

    if (selfClosingSheetPr.test(out)) {
      out = out.replace(selfClosingSheetPr, (_m, attrs: string) => {
        const inner = updateSheetPrInner('');
        const cleanAttrs = attrs.replace(/\/$/, '').trimEnd();
        return inner ? `<sheetPr${cleanAttrs}>${inner}</sheetPr>` : `<sheetPr${cleanAttrs}/>`;
      });
    } else if (fullSheetPr.test(out)) {
      out = out.replace(fullSheetPr, (_m, attrs: string, inner: string) => {
        const nextInner = updateSheetPrInner(inner);
        return `<sheetPr${attrs}>${nextInner}</sheetPr>`;
      });
    } else if (directive.tabColorRgb || hasHide) {
      const inner = updateSheetPrInner('');
      if (inner) {
        out = out.replace(/(<worksheet\b[^>]*>)/, `$1<sheetPr>${inner}</sheetPr>`);
      }
    }
  }

  // 2. Update <cols> to hide/collapse past months and keep current months visible
  if (hasHide || hasUnhide) {
    const colsMap = new Map<number, ColSpec>();
    let maxColSeen = 0;

    const existingColsMatch = out.match(/<cols>([\s\S]*?)<\/cols>/);
    if (existingColsMatch) {
      const colTags = existingColsMatch[1].match(/<col\b[^>]*\/?>/g) || [];
      for (const tag of colTags) {
        const parsed = parseColTag(tag);
        if (!parsed) continue;
        // Guard against huge Excel max=16384 sentinel ranges (keep those separate unless touched)
        const cappedMax = Math.min(parsed.max, 300);
        for (let c = parsed.min; c <= cappedMax; c++) {
          colsMap.set(c, { ...parsed.spec });
          if (c > maxColSeen) maxColSeen = c;
        }
      }
    }

    for (const range of directive.hideCols) {
      for (let c = range.start; c <= range.end; c++) {
        const prev = colsMap.get(c) || { width: '13', customWidth: '1', extraAttrs: '' };
        colsMap.set(c, {
          ...prev,
          width: prev.width ?? '13',
          hidden: true,
          outlineLevel: '1',
        });
        if (c > maxColSeen) maxColSeen = c;
      }
    }

    for (const range of directive.unhideCols) {
      for (let c = range.start; c <= range.end; c++) {
        const prev = colsMap.get(c);
        if (prev) {
          colsMap.set(c, {
            ...prev,
            hidden: false,
            outlineLevel: undefined,
          });
        }
      }
    }

    // Re-compress adjacent columns with identical attributes into compact <col min max .../> runs
    const colNumbers = Array.from(colsMap.keys()).sort((a, b) => a - b);
    const compressedTags: string[] = [];
    let runStart = -1;
    let runEnd = -1;
    let runSpec: ColSpec | null = null;
    let runKey = '';

    for (const c of colNumbers) {
      const spec = colsMap.get(c)!;
      const key = serializeColSpecKey(spec);
      if (runSpec && c === runEnd + 1 && key === runKey) {
        runEnd = c;
      } else {
        if (runSpec) compressedTags.push(serializeColTag(runStart, runEnd, runSpec));
        runStart = c;
        runEnd = c;
        runSpec = spec;
        runKey = key;
      }
    }
    if (runSpec) compressedTags.push(serializeColTag(runStart, runEnd, runSpec));

    // Preserve any trailing tail range (e.g. min=301 max=16384) from original <cols> if present
    if (existingColsMatch) {
      const colTags = existingColsMatch[1].match(/<col\b[^>]*\/?>/g) || [];
      for (const tag of colTags) {
        const parsed = parseColTag(tag);
        if (parsed && parsed.max > 300) {
          const tailMin = Math.max(parsed.min, maxColSeen + 1);
          if (tailMin <= parsed.max) {
            compressedTags.push(serializeColTag(tailMin, parsed.max, parsed.spec));
          }
        }
      }
    }

    const newColsXml = `<cols>${compressedTags.join('')}</cols>`;
    if (existingColsMatch) {
      out = out.replace(/<cols>[\s\S]*?<\/cols>/, newColsXml);
    } else if (compressedTags.length > 0) {
      out = out.replace(/<sheetData\b/, `${newColsXml}<sheetData`);
    }
  }

  return out;
}

/**
 * Surgically patches an existing .xlsm or .xlsx workbook ArrayBuffer:
 * - Preserves 100% of xl/vbaProject.bin (VBA macros), styles, themes, merged cells, formulas
 * - Optionally clones template sheet "1" for new expense codes
 * - Optionally collapses past-month columns (skrit) on reconciled sheets and marks error sheets yellow
 * - Sets valid fullCalcOnLoad="1" so Excel recalculates Qoldiq/Jami formulas cleanly on open
 */
export async function patchSmetaWorkbookBuffer(
  originalBuffer: ArrayBuffer,
  changes: SmetaChangeEntry[],
  sheetsToCreate: string[] = [],
  visualDirectives: Record<string, SheetVisualDirective> = {}
): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(originalBuffer);

  let workbookXml = await zip.file('xl/workbook.xml')?.async('string');
  let relsXml = await zip.file('xl/_rels/workbook.xml.rels')?.async('string');
  let contentTypesXml = await zip.file('[Content_Types].xml')?.async('string');

  if (!workbookXml || !relsXml) {
    throw new Error('Noto‘g‘ri Excel fayl tuzilishi (xl/workbook.xml topilmadi).');
  }

  // Attribute-order-independent relationship map
  const relMap = new Map<string, string>();
  const relTags = relsXml.match(/<Relationship\b[^>]*\/?>/g) || [];
  let maxRid = 0;
  for (const tag of relTags) {
    const rid = extractAttr(tag, 'Id');
    const target = extractAttr(tag, 'Target');
    if (!rid || !target) continue;
    relMap.set(rid, target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.?\//, '')}`);
    const numM = rid.match(/(\d+)/);
    if (numM) maxRid = Math.max(maxRid, parseInt(numM[1], 10));
  }

  // Attribute-order-independent sheetName -> zip path map
  const sheetPathMap = new Map<string, string>();
  const sheetTags = workbookXml.match(/<sheet\b[^>]*\/?>/g) || [];
  let maxSheetId = 0;
  for (const tag of sheetTags) {
    const name = extractAttr(tag, 'name');
    const sheetIdStr = extractAttr(tag, 'sheetId');
    const rid = extractAttr(tag, 'r:id');
    if (!name || !sheetIdStr || !rid) continue;
    const sheetId = parseInt(sheetIdStr, 10);
    if (Number.isFinite(sheetId)) maxSheetId = Math.max(maxSheetId, sheetId);
    const path = relMap.get(rid);
    if (path) sheetPathMap.set(name, path);
  }

  // Clone template sheet "1" for each missing expense code
  const templatePath = sheetPathMap.get('1');
  if (templatePath && sheetsToCreate.length > 0) {
    const templateXml = await zip.file(templatePath)?.async('string');
    if (templateXml) {
      let maxSheetFileNum = 0;
      zip.forEach((relPath) => {
        const m = relPath.match(/^xl\/worksheets\/sheet(\d+)\.xml$/);
        if (m) maxSheetFileNum = Math.max(maxSheetFileNum, parseInt(m[1], 10));
      });

      for (const newName of sheetsToCreate) {
        if (sheetPathMap.has(newName)) continue;
        maxSheetId += 1;
        maxRid += 1;
        maxSheetFileNum += 1;

        const newRid = `rId${maxRid}`;
        const newTarget = `worksheets/sheet${maxSheetFileNum}.xml`;
        const newFullPath = `xl/${newTarget}`;

        const clonedXml = templateXml.replace(/\btabSelected="1"/g, 'tabSelected="0"');
        zip.file(newFullPath, clonedXml);

        workbookXml = workbookXml.replace(
          '</sheets>',
          `<sheet name="${escapeXmlAttr(newName)}" sheetId="${maxSheetId}" r:id="${newRid}"/></sheets>`
        );
        relsXml = relsXml.replace(
          '</Relationships>',
          `<Relationship Id="${newRid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${newTarget}"/></Relationships>`
        );
        if (contentTypesXml && !contentTypesXml.includes(`/${newFullPath}`)) {
          contentTypesXml = contentTypesXml.replace(
            '</Types>',
            `<Override PartName="/${newFullPath}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`
          );
        }

        sheetPathMap.set(newName, newFullPath);
      }
    }
  }

  // Group value changes by sheet
  const changesBySheet = new Map<string, Array<{ row: number; col: number; value: number }>>();
  for (const ch of changes) {
    const arr = changesBySheet.get(ch.sheet) || [];
    arr.push({ row: ch.row, col: ch.col, value: ch.newVal });
    changesBySheet.set(ch.sheet, arr);
  }

  // Collect all sheets needing either value updates or visual updates (skrit / yellow tab)
  const sheetsToTouch = new Set<string>([
    ...changesBySheet.keys(),
    ...Object.keys(visualDirectives),
  ]);

  for (const sheetName of sheetsToTouch) {
    const path = sheetPathMap.get(sheetName);
    if (!path) continue;
    let xml = await zip.file(path)?.async('string');
    if (!xml) continue;

    const updates = changesBySheet.get(sheetName);
    if (updates && updates.length > 0) {
      xml = patchWorksheetXml(xml, updates);
    }

    const directive = visualDirectives[sheetName];
    if (directive) {
      xml = applyWorksheetVisualsXml(xml, directive);
    }

    zip.file(path, xml);
  }

  // Force Excel to recalculate formulas on open — STRICTLY VALID XML (no stray "/"!)
  if (/<calcPr\b/.test(workbookXml)) {
    workbookXml = workbookXml.replace(/<calcPr\b([^>]*?)\s*(\/?)>/, (_m, rawAttrs: string, slash: string) => {
      const attrs = rawAttrs.replace(/\/$/, '').trimEnd();
      if (/\bfullCalcOnLoad="[^"]*"/.test(attrs)) {
        const replaced = attrs.replace(/\bfullCalcOnLoad="[^"]*"/, 'fullCalcOnLoad="1"');
        return `<calcPr${replaced}${slash || '/'}>`;
      }
      return `<calcPr${attrs} fullCalcOnLoad="1"${slash || '/'}>`;
    });
  } else {
    workbookXml = workbookXml.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>');
  }

  zip.file('xl/workbook.xml', workbookXml);
  zip.file('xl/_rels/workbook.xml.rels', relsXml);
  if (contentTypesXml) zip.file('[Content_Types].xml', contentTypesXml);

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export interface AccountantExportSelection {
  selectedMonths?: number[];
  selectedSheets?: string[];
}

/**
 * Generates a clean Accountant-only (Buxgalter) Excel workbook containing ONLY monthly Qoldiq
 * balances per kindergarten:
 * - If strictly 1 month is selected: puts ALL selected expense codes on ONE single sheet
 *   (Row 1: wide merged Month name, Row 2: Bog‘cha + Modda codes + Jami, Rows 3+: 32 MTT + live SUMs).
 * - If >1 month is selected (or default): creates a separate sheet per selected expense code
 *   (plus "Jami Qoldiqlar" summary when >1 code), keeping selected months visible and collapsing
 *   all unselected months (skrit) in OOXML.
 */
export async function exportAccountantQoldiqExcel(
  smetaInfo: SmetaWorkbookInfo,
  pendingChanges: SmetaChangeEntry[],
  bogchalar: KindergartenInfo[],
  activeMonth: number,
  visualDirectives: Record<string, SheetVisualDirective> = {},
  lastUpdatedAt?: string | null,
  selection?: AccountantExportSelection
): Promise<Uint8Array> {
  const wb = XLSX.utils.book_new();
  const allExpenseSheets = smetaInfo.sheetNames.filter((n) => /^\d{2}\s\d{2}\s\d{3}$/.test(n));

  const chosenSheets =
    selection?.selectedSheets && selection.selectedSheets.length > 0
      ? allExpenseSheets.filter((sh) => selection.selectedSheets!.includes(sh))
      : allExpenseSheets;

  const chosenMonths =
    selection?.selectedMonths && selection.selectedMonths.length > 0
      ? Array.from(new Set(selection.selectedMonths.filter((m) => m >= 1 && m <= 12))).sort(
          (a, b) => a - b
        )
      : Array.from({ length: Math.max(1, 12 - activeMonth + 1) }, (_, i) => activeMonth + i);

  const sheetLedgers = new Map<string, ReturnType<typeof buildSheetLedgerData>>();
  for (const sh of chosenSheets) {
    sheetLedgers.set(sh, buildSheetLedgerData(smetaInfo, sh, pendingChanges, bogchalar));
  }
  const activeChosenSheets = chosenSheets.filter((sh) => Boolean(sheetLedgers.get(sh)));

  // CASE A: Strictly 1 month selected -> ONE single unified sheet!
  // Row 1: wide merged Month name, Row 2: Bog‘cha | modda1 | modda2 | ... | Jami
  if (selection?.selectedMonths && chosenMonths.length === 1 && activeChosenSheets.length > 0) {
    const monthNum = chosenMonths[0];
    const monthName = MONTHS_UZ[monthNum - 1];
    const includeRowTotal = activeChosenSheets.length > 1;
    const totalCols = 1 + activeChosenSheets.length + (includeRowTotal ? 1 : 0);

    // Collect ordered kindergarten numbers from the first ledger (or DEFAULT bogchalar order)
    const firstLedger = sheetLedgers.get(activeChosenSheets[0])!;
    const bogchaNums = firstLedger.rows.map((r) => r.bogchaNum);

    const aoa: (string | number)[][] = [];
    // Row 1: Wide merged month header
    aoa.push([monthName, ...Array(totalCols - 1).fill('')]);
    // Row 2: Bog‘cha + selected modda codes (+ Jami if >1 modda)
    aoa.push(['Bog‘cha', ...activeChosenSheets, ...(includeRowTotal ? ['Jami'] : [])]);

    // Rows 3..: 32 kindergartens
    const colSums = activeChosenSheets.map(() => 0);
    let grandSum = 0;

    for (const num of bogchaNums) {
      let rowSum = 0;
      const vals = activeChosenSheets.map((sh, idx) => {
        const ledger = sheetLedgers.get(sh)!;
        const found = ledger.rows.find((r) => r.bogchaNum === num);
        const q = found?.months[monthNum]?.qoldiq ?? 0;
        colSums[idx] = Math.round((colSums[idx] + q) * 100) / 100;
        rowSum = Math.round((rowSum + q) * 100) / 100;
        return q;
      });
      grandSum = Math.round((grandSum + rowSum) * 100) / 100;
      aoa.push([`${num}-MTT`, ...vals, ...(includeRowTotal ? [rowSum] : [])]);
    }

    const jamiRowIdx = aoa.length + 1; // 1-indexed
    aoa.push(['Jami', ...colSums, ...(includeRowTotal ? [grandSum] : [])]);
    aoa.push([]);
    aoa.push(['Oxirgi yangilangan', formatUpdatedAtUz(lastUpdatedAt)]);

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    // Merge Row 1 across the full table width for the wide month title
    ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: totalCols - 1 } }];

    const lastModdaColL = colIndexToLetter(1 + activeChosenSheets.length);
    const totalColL = colIndexToLetter(totalCols);

    // Live horizontal row SUMs in Jami column (when >1 modda)
    if (includeRowTotal) {
      for (let r = 3; r <= jamiRowIdx - 1; r++) {
        ws[`${totalColL}${r}`] = {
          t: 'n',
          v: aoa[r - 1][totalCols - 1] as number,
          f: `SUM(B${r}:${lastModdaColL}${r})`,
        };
      }
    }
    // Live vertical column SUMs in bottom Jami row
    for (let c = 2; c <= totalCols; c++) {
      const colL = colIndexToLetter(c);
      ws[`${colL}${jamiRowIdx}`] = {
        t: 'n',
        v: aoa[jamiRowIdx - 1][c - 1] as number,
        f: `SUM(${colL}3:${colL}${jamiRowIdx - 1})`,
      };
    }

    ws['!cols'] = [
      { wch: 16 },
      ...activeChosenSheets.map(() => ({ wch: 16 })),
      ...(includeRowTotal ? [{ wch: 18 }] : []),
    ];
    XLSX.utils.book_append_sheet(wb, ws, monthName);

    const baseBuf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    return patchSmetaWorkbookBuffer(baseBuf, [], [], {});
  }

  // CASE B: Multiple months (or default) -> Separate sheet per selected modda (+ Jami Qoldiqlar when >1 modda)
  const includeSummarySheet = !selection?.selectedSheets || activeChosenSheets.length > 1;
  if (includeSummarySheet) {
    const summaryRows: (string | number)[][] = [['Modda kodi', ...MONTHS_UZ]];
    for (const sh of activeChosenSheets) {
      const ledger = sheetLedgers.get(sh);
      if (!ledger) continue;
      summaryRows.push([
        sh,
        ...MONTHS_UZ.map((_, idx) => ledger.totalsByMonth[idx + 1]?.qoldiq ?? 0),
      ]);
    }
    const summaryJamiRow = summaryRows.length + 1; // 1-indexed
    const summaryJamiTotals = MONTHS_UZ.map((_, idx) => {
      const m = idx + 1;
      let sum = 0;
      for (const sh of activeChosenSheets) {
        const ledger = sheetLedgers.get(sh);
        if (ledger) sum += ledger.totalsByMonth[m]?.qoldiq ?? 0;
      }
      return Math.round(sum * 100) / 100;
    });
    summaryRows.push(['Jami', ...summaryJamiTotals]);
    summaryRows.push([]);
    summaryRows.push(['Oxirgi yangilangan', formatUpdatedAtUz(lastUpdatedAt)]);

    const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
    for (let m = 1; m <= 12; m++) {
      const colL = colIndexToLetter(m + 1);
      wsSummary[`${colL}${summaryJamiRow}`] = {
        t: 'n',
        v: summaryJamiTotals[m - 1],
        f: `SUM(${colL}2:${colL}${summaryJamiRow - 1})`,
      };
    }
    wsSummary['!cols'] = [{ wch: 20 }, ...MONTHS_UZ.map(() => ({ wch: 16 }))];
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Jami Qoldiqlar');
  }

  // Individual expense code sheets: 32 MTT x 12 months (selected months visible, unselected months skrit!)
  for (const sh of activeChosenSheets) {
    const ledger = sheetLedgers.get(sh);
    if (!ledger) continue;
    const aoa: (string | number)[][] = [['MTT', ...MONTHS_UZ]];
    for (const r of ledger.rows) {
      aoa.push([
        `${r.bogchaNum}-MTT`,
        ...MONTHS_UZ.map((_, idx) => r.months[idx + 1]?.qoldiq ?? 0),
      ]);
    }
    const jRowIdx = aoa.length + 1;
    aoa.push([
      'Jami',
      ...MONTHS_UZ.map((_, idx) => ledger.totalsByMonth[idx + 1]?.qoldiq ?? 0),
    ]);
    if (!includeSummarySheet) {
      aoa.push([]);
      aoa.push(['Oxirgi yangilangan', formatUpdatedAtUz(lastUpdatedAt)]);
    }

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    for (let m = 1; m <= 12; m++) {
      const colL = colIndexToLetter(m + 1);
      ws[`${colL}${jRowIdx}`] = {
        t: 'n',
        v: ledger.totalsByMonth[m]?.qoldiq ?? 0,
        f: `SUM(${colL}2:${colL}${jRowIdx - 1})`,
      };
    }
    ws['!cols'] = [{ wch: 16 }, ...MONTHS_UZ.map(() => ({ wch: 16 }))];
    XLSX.utils.book_append_sheet(wb, ws, sh);
  }

  const baseBuf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

  // Compute OOXML column hiding: every unselected month (col = m + 1) is hidden/skrit,
  // every selected month is visible.
  const chosenSet = new Set(chosenMonths);
  const hideCols: Array<{ start: number; end: number }> = [];
  const unhideCols: Array<{ start: number; end: number }> = [];
  for (let m = 1; m <= 12; m++) {
    const col = m + 1;
    if (chosenSet.has(m)) {
      unhideCols.push({ start: col, end: col });
    } else {
      hideCols.push({ start: col, end: col });
    }
  }

  const accountantDirectives: Record<string, SheetVisualDirective> = {};
  if (includeSummarySheet) {
    accountantDirectives['Jami Qoldiqlar'] = {
      sheetName: 'Jami Qoldiqlar',
      status: 'match',
      reason: '',
      collapsePastMonths: hideCols.length > 0,
      hideCols,
      unhideCols,
      tabColorRgb: null,
    };
  }

  for (const sh of activeChosenSheets) {
    const dir = visualDirectives[sh];
    accountantDirectives[sh] = {
      sheetName: sh,
      status: dir?.status ?? 'unchecked',
      reason: dir?.reason ?? '',
      collapsePastMonths: hideCols.length > 0,
      hideCols,
      unhideCols,
      tabColorRgb: dir?.tabColorRgb ?? null,
    };
  }

  return patchSmetaWorkbookBuffer(baseBuf, [], [], accountantDirectives);
}

export function exportForma2ReportExcel(rows: Forma2Row[], monthName: string): Uint8Array {
  const data = rows.map((r) => ({
    Modda: r.code,
    Nomi: r.title,
    'Forma №2 Kassa': r.forma2Kassa,
    'Forma №2 Qoldiq': r.forma2Qoldiq,
    'Smeta Qoldiq (Joriy)': r.smetaQoldiq ?? 'Varaq yo‘q',
    'Smeta Qoldiq (Kutilayotgan)': r.projectedSmetaQoldiq ?? 'Varaq yo‘q',
    Farq: r.diff ?? '',
    Holat:
      r.status === 'match'
        ? '100% mos'
        : r.status === 'diff'
          ? 'Farq aniqlandi'
          : 'Smetada varaq yo‘q',
  }));
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `Sverka_${monthName}`);
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new Uint8Array(out);
}

/**
 * Exports Next-Year Smeta Forecast as an Excel workbook where every expense sheet
 * has STRICTLY 1 column per month ("Smeta" column: Yanvar..Dekabr) plus Yillik Jami
 * with live =SUM(...) formulas, along with "Jami Smeta" summary and "Tavsiyalar" sheet.
 */
export async function exportNextYearForecastExcel(
  forecast: FullYearForecast
): Promise<Uint8Array> {
  const wb = XLSX.utils.book_new();
  const targetYear = forecast.targetYear;

  // 1. Sheet "Jami Smeta 2027" (Strictly 1 Smeta column per month + Yillik Jami)
  const summaryAoa: (string | number)[][] = [
    ['Modda kodi', ...MONTHS_UZ, 'Yillik Jami'],
    ['Xarajat moddasi', ...MONTHS_UZ.map(() => 'Smeta'), 'Jami'],
  ];

  for (const code of forecast.byCode) {
    summaryAoa.push([
      code.sheetName,
      ...MONTHS_UZ.map((_, idx) => code.monthlyTotals[idx + 1] ?? 0),
      code.recommendedAnnualSmeta,
    ]);
  }

  const sumJamiRow = summaryAoa.length + 1; // 1-indexed
  summaryAoa.push([
    'Jami',
    ...MONTHS_UZ.map((_, idx) => forecast.monthlyGrandTotals[idx + 1] ?? 0),
    forecast.totalRecommendedSmeta,
  ]);

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryAoa);
  // Row-level Yillik Jami formulas (Col N = 14)
  for (let r = 3; r <= sumJamiRow - 1; r++) {
    wsSummary[`N${r}`] = {
      t: 'n',
      v: summaryAoa[r - 1][13] as number,
      f: `SUM(B${r}:M${r})`,
    };
  }
  // Bottom Jami row formulas across B..N
  for (let c = 2; c <= 14; c++) {
    const colL = colIndexToLetter(c);
    wsSummary[`${colL}${sumJamiRow}`] = {
      t: 'n',
      v: summaryAoa[summaryAoa.length - 1][c - 1] as number,
      f: `SUM(${colL}3:${colL}${sumJamiRow - 1})`,
    };
  }
  wsSummary['!cols'] = [
    { wch: 16 },
    ...MONTHS_UZ.map(() => ({ wch: 15 })),
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, `Jami Smeta ${targetYear}`);

  // 2. Sheet "Tavsiyalar" (Actionable Ko'paytirish / Kamaytirish breakdown)
  const actionLabel = (a: 'increase' | 'decrease' | 'maintain') =>
    a === 'increase' ? 'Ko‘paytirish kerak' : a === 'decrease' ? 'Kamaytirish mumkin' : 'Me’yorda';

  const recAoa: (string | number)[][] = [
    [
      'Modda kodi',
      'Modda nomi',
      `${forecast.baseYear} Smeta`,
      `${forecast.baseYear} Fakt prognoz (Kassa)`,
      'Ijro (%)',
      `${targetYear} Tavsiya Smeta`,
      'Farq (+/-)',
      'Farq (%)',
      'Tavsiya',
      'Izoh',
    ],
  ];
  for (const code of forecast.byCode) {
    recAoa.push([
      code.sheetName,
      code.label,
      code.currentAnnualSmeta,
      code.projectedYearEndKassa,
      code.executionPct,
      code.recommendedAnnualSmeta,
      code.changeAmount,
      code.changePct,
      actionLabel(code.action),
      code.reason,
    ]);
  }
  const wsRec = XLSX.utils.aoa_to_sheet(recAoa);
  wsRec['!cols'] = [
    { wch: 13 },
    { wch: 28 },
    { wch: 18 },
    { wch: 20 },
    { wch: 10 },
    { wch: 18 },
    { wch: 16 },
    { wch: 10 },
    { wch: 20 },
    { wch: 52 },
  ];
  XLSX.utils.book_append_sheet(wb, wsRec, 'Tavsiyalar');

  // 3. Individual expense code sheets: 32 MTT x 12 months (STRICTLY 1 column per month: Smeta!) + Yillik Jami
  for (const code of forecast.byCode) {
    const aoa: (string | number)[][] = [
      ['MTT', ...MONTHS_UZ, 'Yillik Jami'],
      ['Bog‘cha №', ...MONTHS_UZ.map(() => 'Smeta'), 'Jami'],
    ];

    for (const r of code.rows) {
      aoa.push([
        `${r.bogchaNum}-MTT`,
        ...MONTHS_UZ.map((_, idx) => r.monthlySmeta[idx + 1] ?? 0),
        r.recommendedAnnualSmeta,
      ]);
    }

    const jRowIdx = aoa.length + 1; // 1-indexed
    aoa.push([
      'Jami',
      ...MONTHS_UZ.map((_, idx) => code.monthlyTotals[idx + 1] ?? 0),
      code.recommendedAnnualSmeta,
    ]);

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    // Live row sums in Col N (Yillik Jami)
    for (let r = 3; r <= jRowIdx - 1; r++) {
      ws[`N${r}`] = {
        t: 'n',
        v: aoa[r - 1][13] as number,
        f: `SUM(B${r}:M${r})`,
      };
    }
    // Live bottom Jami row formulas
    for (let c = 2; c <= 14; c++) {
      const colL = colIndexToLetter(c);
      ws[`${colL}${jRowIdx}`] = {
        t: 'n',
        v: aoa[aoa.length - 1][c - 1] as number,
        f: `SUM(${colL}3:${colL}${jRowIdx - 1})`,
      };
    }
    ws['!cols'] = [
      { wch: 12 },
      ...MONTHS_UZ.map(() => ({ wch: 15 })),
      { wch: 18 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, code.sheetName);
  }

  const baseBuf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  // Pass through patchSmetaWorkbookBuffer solely to inject valid <calcPr fullCalcOnLoad="1"/>
  return patchSmetaWorkbookBuffer(baseBuf, [], [], {});
}
