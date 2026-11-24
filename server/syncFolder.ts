import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_LOCAL_SYNC_FOLDER_NAME = 'MMTB_UzASBO_Sync';
export const MAX_SYNC_FILE_BYTES = 25 * 1024 * 1024; // 25 MB safety limit
const ALLOWED_EXTS = new Set(['.json', '.xlsx', '.xlsm', '.xls']);

export interface LocalSyncFileMeta {
  name: string;
  size: number;
  lastModified: number;
  signature: string;
}

export interface LocalSyncStatus {
  dirPath: string;
  exists: boolean;
  files: LocalSyncFileMeta[];
}

export function getDefaultLocalSyncDir(): string {
  return path.join(os.homedir(), 'Downloads', DEFAULT_LOCAL_SYNC_FOLDER_NAME);
}

/**
 * Validates that a requested sync filename is strictly a single safe filename
 * (no directory separators, no '..', no hidden/temp files, allowed extensions only).
 */
export function isAllowedSyncFileName(fileName: string): boolean {
  if (!fileName || typeof fileName !== 'string') return false;
  if (fileName.includes('\0') || fileName.includes('/') || fileName.includes('\\')) return false;
  if (fileName !== path.basename(fileName)) return false;
  if (fileName === '.' || fileName === '..' || fileName.includes('..')) return false;
  if (fileName.startsWith('~$') || fileName.startsWith('.')) return false;
  const ext = path.extname(fileName).toLowerCase();
  return ALLOWED_EXTS.has(ext);
}

/**
 * Resolves a safe file path inside the configured sync folder, returning null on any traversal attempt.
 */
export function resolveSafeSyncFilePath(dirPath: string, fileName: string): string | null {
  if (!dirPath || !isAllowedSyncFileName(fileName)) return null;
  const resolvedDir = path.resolve(dirPath);
  const resolvedFile = path.resolve(resolvedDir, fileName);
  if (path.dirname(resolvedFile) !== resolvedDir) return null;
  return resolvedFile;
}

export function normalizeConfiguredSyncDir(rawPath: string): string {
  const trimmed = String(rawPath || '').trim();
  if (!trimmed) return getDefaultLocalSyncDir();
  if (trimmed.startsWith('~/') || trimmed === '~') {
    return path.resolve(os.homedir(), trimmed.slice(2));
  }
  return path.resolve(trimmed);
}

export function listLocalSyncFolder(dirPath: string): LocalSyncStatus {
  const resolvedDir = normalizeConfiguredSyncDir(dirPath);
  if (!fs.existsSync(resolvedDir)) {
    return { dirPath: resolvedDir, exists: false, files: [] };
  }
  const stat = fs.statSync(resolvedDir);
  if (!stat.isDirectory()) {
    return { dirPath: resolvedDir, exists: false, files: [] };
  }

  const entries = fs.readdirSync(resolvedDir, { withFileTypes: true });
  const files: LocalSyncFileMeta[] = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!isAllowedSyncFileName(entry.name)) continue;
    const fullPath = path.join(resolvedDir, entry.name);
    try {
      const fstat = fs.statSync(fullPath);
      if (fstat.size <= 0 || fstat.size > MAX_SYNC_FILE_BYTES) continue;
      const lastModified = Math.round(fstat.mtimeMs);
      files.push({
        name: entry.name,
        size: fstat.size,
        lastModified,
        signature: `${entry.name}::${fstat.size}::${lastModified}`,
      });
    } catch {
      // Skip files currently locked/being written by Chrome
    }
  }

  files.sort((a, b) => a.lastModified - b.lastModified || a.name.localeCompare(b.name));
  return { dirPath: resolvedDir, exists: true, files };
}

export function ensureLocalSyncFolder(dirPath: string): LocalSyncStatus {
  const resolvedDir = normalizeConfiguredSyncDir(dirPath);
  fs.mkdirSync(resolvedDir, { recursive: true });
  return listLocalSyncFolder(resolvedDir);
}

export function readLocalSyncFile(
  dirPath: string,
  fileName: string
): { ok: true; buffer: Buffer; name: string } | { ok: false; status: number; error: string } {
  const safePath = resolveSafeSyncFilePath(normalizeConfiguredSyncDir(dirPath), fileName);
  if (!safePath) {
    return { ok: false, status: 400, error: 'Noto‘g‘ri yoki ruxsat etilmagan fayl nomi.' };
  }
  if (!fs.existsSync(safePath)) {
    return { ok: false, status: 404, error: 'Fayl sinxron papkada topilmadi.' };
  }
  const stat = fs.statSync(safePath);
  if (!stat.isFile() || stat.size > MAX_SYNC_FILE_BYTES) {
    return { ok: false, status: 400, error: 'Fayl hajmi ruxsat etilgan chegaradan katta.' };
  }
  return { ok: true, buffer: fs.readFileSync(safePath), name: fileName };
}

export function writeLocalSyncFile(
  dirPath: string,
  fileName: string,
  buffer: Buffer
): { ok: true; savedPath: string; name: string; bytes: number } | { ok: false; status: number; error: string } {
  const resolvedDir = normalizeConfiguredSyncDir(dirPath);
  const safePath = resolveSafeSyncFilePath(resolvedDir, fileName);
  if (!safePath) {
    return { ok: false, status: 400, error: 'Noto‘g‘ri yoki ruxsat etilmagan fayl nomi.' };
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { ok: false, status: 400, error: 'Bo‘sh fayl saqlanmaydi.' };
  }
  if (buffer.length > MAX_SYNC_FILE_BYTES) {
    return { ok: false, status: 413, error: 'Fayl hajmi 25 MB chegarasidan katta.' };
  }
  fs.mkdirSync(resolvedDir, { recursive: true });
  const tmpPath = path.join(resolvedDir, `.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}.part`);
  fs.writeFileSync(tmpPath, buffer);
  fs.renameSync(tmpPath, safePath);
  return { ok: true, savedPath: safePath, name: fileName, bytes: buffer.length };
}

const EXT_TOKEN_FILE = 'ext-drop-token.txt';

export function getOrCreateExtensionDropToken(dataDir: string): string {
  const resolvedDataDir = path.resolve(dataDir);
  const tokenPath = path.join(resolvedDataDir, EXT_TOKEN_FILE);
  try {
    if (fs.existsSync(tokenPath)) {
      const existing = fs.readFileSync(tokenPath, 'utf8').trim();
      if (/^[a-f0-9]{48,128}$/i.test(existing)) return existing;
    }
  } catch {
    // regenerate below
  }
  fs.mkdirSync(resolvedDataDir, { recursive: true });
  const fresh = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(tokenPath, fresh, 'utf8');
  return fresh;
}

export function verifyExtensionDropToken(dataDir: string, candidate: string | undefined | null): boolean {
  if (!candidate || typeof candidate !== 'string') return false;
  const trimmed = candidate.trim();
  if (!trimmed) return false;
  const tokenPath = path.join(path.resolve(dataDir), EXT_TOKEN_FILE);
  if (!fs.existsSync(tokenPath)) return false;
  try {
    const expected = fs.readFileSync(tokenPath, 'utf8').trim();
    const a = Buffer.from(trimmed, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || a.length < 32) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

