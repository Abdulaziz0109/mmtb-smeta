export type SyncFileKind =
  | 'markaz_bundle'
  | 'mtt32_payments'
  | 'forma2_excel'
  | 'sorovnoma_excel'
  | 'smeta_excel'
  | 'ignored';

export interface SyncFileCandidate {
  name: string;
  size: number;
  lastModified: number;
  signature: string;
}

export interface SyncImportLogItem {
  id: string;
  fileName: string;
  kind: SyncFileKind;
  kindLabel: string;
  summary: string;
  status: 'imported' | 'skipped' | 'error';
  importedAt: string;
  source: 'browser_folder' | 'local_server' | 'manual_folder';
}

export const ALLOWED_SYNC_EXTENSIONS = new Set(['.json', '.xlsx', '.xlsm', '.xls']);

export function getFileExtension(fileName: string): string {
  const lower = fileName.trim().toLowerCase();
  const idx = lower.lastIndexOf('.');
  return idx >= 0 ? lower.slice(idx) : '';
}

export function isIgnoredTempFileName(fileName: string): boolean {
  const trimmed = fileName.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('~$') || trimmed.startsWith('.')) return true;
  const lower = trimmed.toLowerCase();
  if (
    lower.endsWith('.crdownload') ||
    lower.endsWith('.tmp') ||
    lower.endsWith('.part') ||
    lower.endsWith('.download')
  ) {
    return true;
  }
  const ext = getFileExtension(trimmed);
  return !ALLOWED_SYNC_EXTENSIONS.has(ext);
}

export function makeFileSignature(name: string, size: number, lastModified: number): string {
  return `${name}::${size}::${lastModified}`;
}

export function getSyncKindLabel(kind: SyncFileKind): string {
  switch (kind) {
    case 'markaz_bundle':
      return 'Markaz (Forma №2 + G‘azna)';
    case 'mtt32_payments':
      return '32 MTT (To‘lov + So‘rovnoma)';
    case 'forma2_excel':
      return 'Forma №2 (Excel)';
    case 'sorovnoma_excel':
      return 'Ish haqi so‘rovnomasi';
    case 'smeta_excel':
      return 'Smeta fayli (Excel)';
    default:
      return 'O‘tkazib yuborildi';
  }
}

/**
 * Pure, deterministic classifier for files dropped into the MMTB_UzASBO_Sync folder.
 * Inspects JSON structure first (when provided), then falls back to filename patterns.
 */
export function classifyIncomingFile(fileName: string, parsedJson?: unknown): SyncFileKind {
  if (isIgnoredTempFileName(fileName)) return 'ignored';
  const lower = fileName.trim().toLowerCase();
  const ext = getFileExtension(lower);

  if (ext === '.json') {
    if (parsedJson && typeof parsedJson === 'object' && !Array.isArray(parsedJson)) {
      const obj = parsedJson as Record<string, unknown>;
      const typeStr = typeof obj.type === 'string' ? obj.type.toLowerCase() : '';
      if (
        typeStr.includes('markaz') ||
        obj.forma2 !== undefined ||
        obj.forma2Rows !== undefined ||
        obj.treasBudgets !== undefined ||
        obj.budgetDocs !== undefined ||
        obj.budgetRegistery !== undefined ||
        obj.paymentRegistry !== undefined
      ) {
        return 'markaz_bundle';
      }
      if (
        typeStr.includes('32_mtt') ||
        typeStr.includes('mtt32') ||
        Array.isArray(obj.sorovnomalar) ||
        (Array.isArray(obj.rows) && !obj.forma2)
      ) {
        return 'mtt32_payments';
      }
    } else if (Array.isArray(parsedJson)) {
      // Raw array of rows: inspect first element to distinguish Forma2 vs PaymentOrder
      const first = parsedJson[0];
      if (first && typeof first === 'object') {
        const rec = first as Record<string, unknown>;
        if ('budgetAmount' in rec || 'cashExpenseAmount' in rec || 'restAmount' in rec) {
          return 'markaz_bundle';
        }
        if ('docSum' in rec || 'acceptionOn' in rec || 'payerSettlementAccount' in rec) {
          return 'mtt32_payments';
        }
      }
    }

    if (lower.includes('markaz') || lower.includes('forma2') || lower.includes('treas')) {
      return 'markaz_bundle';
    }
    if (lower.includes('32_mtt') || lower.includes('mtt') || lower.includes('payment') || lower.includes('tolov')) {
      return 'mtt32_payments';
    }
    return 'ignored';
  }

  // Excel files (.xlsx, .xlsm, .xls)
  if (
    lower.includes('forma2') ||
    lower.includes('forma_2') ||
    lower.includes('forma 2') ||
    lower.includes('ereportforma') ||
    lower.includes('2-shakl') ||
    lower.includes('formn2')
  ) {
    return 'forma2_excel';
  }

  if (
    lower.includes('sorovnoma') ||
    lower.includes("so'rovnoma") ||
    lower.includes('zayavka') ||
    lower.includes('printasexcel') ||
    lower.includes('requestreceivingcash') ||
    lower.includes('avans') ||
    lower.includes('oylik')
  ) {
    return 'sorovnoma_excel';
  }

  if (lower.includes('smeta') || lower.includes('dmtt')) {
    return 'smeta_excel';
  }

  return 'ignored';
}

/**
 * Filters out already-processed or temp files and returns new files sorted oldest -> newest
 * so sequential ingestion naturally leaves the most recent export active.
 */
export function filterNewSyncCandidates(
  candidates: SyncFileCandidate[],
  processedSignatures: ReadonlySet<string>
): SyncFileCandidate[] {
  return candidates
    .filter((c) => !isIgnoredTempFileName(c.name) && !processedSignatures.has(c.signature))
    .sort((a, b) => a.lastModified - b.lastModified || a.name.localeCompare(b.name));
}
