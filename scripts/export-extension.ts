import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getOrCreateExtensionDropToken } from '../server/syncFolder.ts';
import { buildDefaultTreasuryAccountGroups, DEFAULT_BOGCHALAR } from '../src/lib/bogchalar';
import {
  buildExtensionIcons,
  buildExtensionTextFiles,
  DEFAULT_SYNC_FOLDER_NAME,
  EXTENSION_VERSION,
} from '../src/lib/uzasboExtension';

export interface ExportUnpackedExtensionResult {
  outDir: string;
  version: string;
  buildId: string;
  fileCount: number;
}

/**
 * Generates (or updates in-place) the unpacked Chrome/Edge extension directory
 * (`MMTB_UzASBO_Extension/`) with a deterministic content hash `buildId` and local
 * `.data/ext-drop-token.txt` so Chrome/Edge saves directly into MMTB_SYNC_DIR even
 * while the popup is closed and auto-reloads seamlessly on GitHub updates.
 */
export function exportUnpackedExtension(
  projectRoot = process.cwd(),
  serverUrl = 'http://localhost:3000'
): ExportUnpackedExtensionResult {
  const outDir = path.resolve(projectRoot, 'MMTB_UzASBO_Extension');
  const dataDir = path.resolve(projectRoot, '.data');
  const dropToken = getOrCreateExtensionDropToken(dataDir);

  const baseConfig = {
    syncFolderName: DEFAULT_SYNC_FOLDER_NAME,
    includeSorovnoma: true,
    includePaymentRegistry: true,
    downloadForma2Excel: false,
    accountGroups: buildDefaultTreasuryAccountGroups(DEFAULT_BOGCHALAR),
    bogchalar: DEFAULT_BOGCHALAR,
    serverUrl,
    dropToken,
  };

  // Compute deterministic buildId over extension contents so identical builds never trigger spurious reloads
  const hash = crypto.createHash('sha256');
  const probeFiles = buildExtensionTextFiles({ ...baseConfig, buildId: 'PROBE' });
  for (const key of Object.keys(probeFiles).sort()) {
    hash.update(key).update('\0').update(probeFiles[key]).update('\0');
  }
  const buildId = hash.digest('hex').slice(0, 12);

  const finalFiles = buildExtensionTextFiles({ ...baseConfig, buildId });
  const icons = buildExtensionIcons();

  fs.mkdirSync(path.join(outDir, 'icons'), { recursive: true });

  // Remove obsolete content.js from older v2.0 installations if present
  const oldContentJs = path.join(outDir, 'content.js');
  if (fs.existsSync(oldContentJs)) {
    fs.unlinkSync(oldContentJs);
  }

  let fileCount = 0;
  for (const [name, content] of Object.entries(finalFiles)) {
    fs.writeFileSync(path.join(outDir, name), content, 'utf8');
    fileCount++;
  }
  for (const [relPath, bytes] of Object.entries(icons)) {
    fs.writeFileSync(path.join(outDir, relPath), bytes);
    fileCount++;
  }

  fs.writeFileSync(
    path.join(outDir, 'version.json'),
    JSON.stringify(
      {
        version: EXTENSION_VERSION,
        buildId,
        updatedAt: new Date().toISOString(),
      },
      null,
      2
    ),
    'utf8'
  );
  fileCount++;

  return { outDir, version: EXTENSION_VERSION, buildId, fileCount };
}

// Run directly when executed via `npx tsx scripts/export-extension.ts`
const isDirectRun =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]).endsWith(path.join('scripts', 'export-extension.ts'));

if (isDirectRun) {
  const res = exportUnpackedExtension(
    process.cwd(),
    process.env.MMTB_LOCAL_SERVER_URL || 'http://localhost:3000'
  );
  console.log(
    `[MMTB Extension] Yangilandi: ${res.outDir} (v${res.version}, build ${res.buildId}, ${res.fileCount} fayl)`
  );
}
