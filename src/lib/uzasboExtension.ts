import JSZip from 'jszip';
import { KindergartenInfo, MONTHS_UZ, TreasuryAccountGroup } from './bogchalar';
import {
  DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT,
  DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT_ID,
} from './smetaDistribution';

export const DEFAULT_SYNC_FOLDER_NAME = 'MMTB_UzASBO_Sync';
export const EXTENSION_VERSION = '2.1.0';

export interface ExtensionBuildConfig {
  syncFolderName: string;
  year?: number;
  endDate?: string;
  targetMonth?: number | 'all';
  includeSorovnoma?: boolean;
  includePaymentRegistry?: boolean;
  downloadForma2Excel?: boolean;
  defaultGroupId?: string;
  accountGroups: TreasuryAccountGroup[];
  bogchalar: KindergartenInfo[];
  buildId?: string;
  serverUrl?: string;
}

export function sanitizeSyncSubfolderName(raw: string): string {
  const cleaned = (raw || '')
    .replace(/[\\:*?"<>|]/g, '_')
    .replace(/\.\./g, '')
    .split('/')
    .map((seg) => seg.trim().replace(/^\.+|\.+$/g, ''))
    .filter(Boolean)
    .join('/');
  return cleaned || DEFAULT_SYNC_FOLDER_NAME;
}

/**
 * Generates a valid, uncompressed solid-color PNG icon (teal #0F766E with white "M") in pure TypeScript
 * so the Chrome/Edge extension loads with crisp toolbar icons and zero manifest warnings.
 */
function buildSolidPngIcon(size: number, r = 15, g = 118, b = 110): Uint8Array {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Uint8Array): number => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const adler32 = (buf: Uint8Array): number => {
    let a = 1;
    let bSum = 0;
    for (let i = 0; i < buf.length; i++) {
      a = (a + buf[i]) % 65521;
      bSum = (bSum + a) % 65521;
    }
    return ((bSum << 16) | a) >>> 0;
  };
  const writeU32 = (arr: number[], v: number) => {
    arr.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  };
  const makeChunk = (type: string, data: Uint8Array): Uint8Array => {
    const typeAndData = new Uint8Array(4 + data.length);
    for (let i = 0; i < 4; i++) typeAndData[i] = type.charCodeAt(i);
    typeAndData.set(data, 4);
    const out: number[] = [];
    writeU32(out, data.length);
    for (let i = 0; i < typeAndData.length; i++) out.push(typeAndData[i]);
    writeU32(out, crc32(typeAndData));
    return new Uint8Array(out);
  };

  const rowLen = 1 + size * 4;
  const raw = new Uint8Array(rowLen * size);
  const pad = Math.max(2, Math.floor(size * 0.14));
  const innerMin = Math.floor(size * 0.25);
  const innerMax = Math.ceil(size * 0.75);
  const stroke = Math.max(1, Math.floor(size * 0.11));

  for (let y = 0; y < size; y++) {
    const rowStart = y * rowLen;
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      const inBorder = x >= pad && x < size - pad && y >= pad && y < size - pad;
      let isWhiteGlyph = false;
      if (x >= innerMin && x < innerMax && y >= innerMin && y < innerMax) {
        const lx = x - innerMin;
        const ly = y - innerMin;
        const w = innerMax - innerMin;
        const leftBar = lx < stroke;
        const rightBar = lx >= w - stroke;
        const leftDiag = Math.abs(lx - ly * 0.5) < stroke * 0.75 && ly <= w * 0.55;
        const rightDiag = Math.abs(w - 1 - lx - ly * 0.5) < stroke * 0.75 && ly <= w * 0.55;
        if (leftBar || rightBar || leftDiag || rightDiag) {
          isWhiteGlyph = true;
        }
      }
      if (isWhiteGlyph) {
        raw[idx] = 255;
        raw[idx + 1] = 255;
        raw[idx + 2] = 255;
        raw[idx + 3] = 255;
      } else if (inBorder) {
        raw[idx] = r;
        raw[idx + 1] = g;
        raw[idx + 2] = b;
        raw[idx + 3] = 255;
      } else {
        raw[idx] = 17;
        raw[idx + 1] = 94;
        raw[idx + 2] = 89;
        raw[idx + 3] = 255;
      }
    }
  }

  const zlibParts: number[] = [0x78, 0x01];
  let offset = 0;
  while (offset < raw.length) {
    const len = Math.min(65535, raw.length - offset);
    const isFinal = offset + len >= raw.length ? 1 : 0;
    zlibParts.push(isFinal);
    zlibParts.push(len & 0xff, (len >>> 8) & 0xff);
    const nlen = (~len) & 0xffff;
    zlibParts.push(nlen & 0xff, (nlen >>> 8) & 0xff);
    for (let i = 0; i < len; i++) zlibParts.push(raw[offset + i]);
    offset += len;
  }
  writeU32(zlibParts, adler32(raw));

  const ihdrData = new Uint8Array(13);
  const ihdrArr: number[] = [];
  writeU32(ihdrArr, size);
  writeU32(ihdrArr, size);
  ihdrArr.push(8, 6, 0, 0, 0);
  ihdrData.set(ihdrArr);

  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = makeChunk('IHDR', ihdrData);
  const idat = makeChunk('IDAT', new Uint8Array(zlibParts));
  const iend = makeChunk('IEND', new Uint8Array(0));

  const total = new Uint8Array(signature.length + ihdr.length + idat.length + iend.length);
  let pos = 0;
  for (const part of [signature, ihdr, idat, iend]) {
    total.set(part, pos);
    pos += part.length;
  }
  return total;
}

export function buildExtensionIcons(): Record<string, Uint8Array> {
  return {
    'icons/icon16.png': buildSolidPngIcon(16),
    'icons/icon48.png': buildSolidPngIcon(48),
    'icons/icon128.png': buildSolidPngIcon(128),
  };
}

/**
 * Pure builder returning all text files inside the Chrome/Edge Manifest V3 Extension (v2.1):
 * - Ultra-simple 2-button popup ("Markazni yuklash" & "32 ta MTT ni yuklash")
 * - Zero intrusive on-page banners on uzasbo.uz
 * - Automatic current year, today's date, current month, and ALL configured Treasury Account Groups
 * - Direct D:\ (or ANY custom disk folder) saving via File System Access API + IndexedDB handle persistence
 * - Automatic in-place reload when Windows server pulls a newer build from GitHub
 */
export function buildExtensionTextFiles(config: ExtensionBuildConfig): Record<string, string> {
  const safeFolder = sanitizeSyncSubfolderName(config.syncFolderName);

  const compactGroups = config.accountGroups.map((g) => ({
    id: g.id,
    name: g.name,
    centralAccountCode: g.centralAccountCode,
    centralAccountId: g.centralAccountId,
    kindergartenAccounts: g.kindergartenAccounts,
  }));

  const compactBogchalar = config.bogchalar.map((b) => ({
    num: b.num,
    inn: b.inn,
    acc22: b.acc22,
    acc10: b.acc10,
  }));

  const embeddedDefaults = {
    version: EXTENSION_VERSION,
    buildId: config.buildId || '',
    serverUrl: (config.serverUrl || 'http://localhost:3000').replace(/\/+$/, ''),
    syncFolderName: safeFolder,
    includeSorovnoma: config.includeSorovnoma !== undefined ? config.includeSorovnoma : true,
    includePaymentRegistry: config.includePaymentRegistry !== undefined ? config.includePaymentRegistry : true,
    downloadForma2Excel: config.downloadForma2Excel !== undefined ? config.downloadForma2Excel : false,
    accountGroups: compactGroups,
    bogchalar: compactBogchalar,
    monthsUz: MONTHS_UZ,
    fallbackMarkazAcc: DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT,
    fallbackMarkazId: DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT_ID,
  };

  const manifestJson = JSON.stringify(
    {
      manifest_version: 3,
      name: 'MMTB UzASBO Avto-Yuklovchi',
      version: EXTENSION_VERSION,
      description:
        'UzASBO.uz dan Markaz va 32 ta MTT ma’lumotlarini 1 bosishda tanlangan papkaga (jumladan D: diskka) avtomat saqlaydi.',
      permissions: ['downloads', 'storage', 'activeTab', 'scripting'],
      host_permissions: [
        'https://uzasbo.uz/*',
        'http://localhost:3000/*',
        'http://127.0.0.1:3000/*',
      ],
      background: {
        service_worker: 'background.js',
      },
      action: {
        default_title: 'MMTB UzASBO Avto-Yuklovchi',
        default_popup: 'popup.html',
        default_icon: {
          '16': 'icons/icon16.png',
          '48': 'icons/icon48.png',
          '128': 'icons/icon128.png',
        },
      },
      icons: {
        '16': 'icons/icon16.png',
        '48': 'icons/icon48.png',
        '128': 'icons/icon128.png',
      },
    },
    null,
    2
  );

  // Shared IndexedDB helper so popup.html & folder.html share the exact same FileSystemDirectoryHandle (D:\...)
  const fsStoreJs = `// Shared IndexedDB store for persisting custom disk folder handles (e.g. D:\\MMTB_Sync)
window.MMTB_FS = (() => {
  const DB_NAME = 'mmtb_uzasbo_ext_fs_v1';
  const STORE_NAME = 'handles';
  const KEY = 'targetDir';

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveDirectoryHandle(handle) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(handle, KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function loadDirectoryHandle() {
    try {
      const db = await openDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return null;
    }
  }

  async function clearDirectoryHandle() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  function base64ToUint8Array(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  async function writeFileToHandle(dirHandle, fileName, payload) {
    const safeName = String(fileName || 'uzasbo_export.json').replace(/[\\\\/:*?"<>|]/g, '_');
    const fileHandle = await dirHandle.getFileHandle(safeName, { create: true });
    const writable = await fileHandle.createWritable();
    if (payload.base64) {
      await writable.write(base64ToUint8Array(payload.base64));
    } else {
      await writable.write(String(payload.textContent || ''));
    }
    await writable.close();
    return dirHandle.name + '/' + safeName;
  }

  return {
    saveDirectoryHandle,
    loadDirectoryHandle,
    clearDirectoryHandle,
    writeFileToHandle,
  };
})();
`;

  const backgroundJs = `// MMTB UzASBO Avto-Yuklovchi v2.0 — Background Service Worker (Fallback to Downloads/<syncFolder>/)

function sanitizeSubfolder(raw) {
  const cleaned = String(raw || '')
    .replace(/[\\\\:*?"<>|]/g, '_')
    .replace(/\\.\\./g, '')
    .split('/')
    .map((s) => s.trim().replace(/^\\.+|\\.+$/g, ''))
    .filter(Boolean)
    .join('/');
  return cleaned || ${JSON.stringify(safeFolder)};
}

function sanitizeFileName(raw) {
  return String(raw || 'uzasbo_export.json')
    .replace(/[\\\\/:*?"<>|]/g, '_')
    .replace(/\\.\\./g, '');
}

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== 'MMTB_SAVE_TO_FOLDER') return;

  (async () => {
    try {
      const folder = sanitizeSubfolder(message.subfolder);
      const fileName = sanitizeFileName(message.fileName);
      const mimeType = message.mimeType || 'application/json;charset=utf-8';
      const base64 =
        typeof message.base64 === 'string' && message.base64.length > 0
          ? message.base64
          : utf8ToBase64(String(message.textContent || ''));

      const dataUrl = 'data:' + mimeType + ';base64,' + base64;
      const downloadId = await chrome.downloads.download({
        url: dataUrl,
        filename: folder + '/' + fileName,
        conflictAction: 'uniquify',
        saveAs: false,
      });

      sendResponse({ ok: true, downloadId, savedPath: 'Downloads/' + folder + '/' + fileName });
    } catch (err) {
      sendResponse({ ok: false, error: String(err && err.message ? err.message : err) });
    }
  })();

  return true;
});
`;

  // Dedicated folder picker page (opens as an extension tab so Windows Explorer folder dialog never closes the popup!)
  const folderHtml = `<!doctype html>
<html lang="uz">
<head>
  <meta charset="UTF-8" />
  <title>MMTB UzASBO — Saqlash papkasini tanlash</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #f8fafc;
      color: #0f172a;
      font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
      padding: 20px;
    }
    .card {
      width: 100%;
      max-width: 480px;
      background: #fff;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      overflow: hidden;
      box-shadow: 0 12px 32px rgba(15, 23, 42, .08);
    }
    .top {
      background: #0f766e;
      color: #fff;
      padding: 18px 20px;
    }
    .top h1 { font-size: 16px; font-weight: 700; }
    .top p { font-size: 12px; color: #ccfbf1; margin-top: 4px; }
    .body { padding: 20px; display: flex; flex-direction: column; gap: 14px; font-size: 13px; }
    .current {
      padding: 12px 14px;
      background: #f1f5f9;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      font-size: 12.5px;
    }
    .current strong { color: #0f766e; font-family: ui-monospace, Menlo, monospace; }
    .btn {
      width: 100%;
      padding: 12px 16px;
      border-radius: 10px;
      border: none;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-primary { background: #0f766e; color: #fff; }
    .btn-primary:hover { background: #115e59; }
    .btn-secondary { background: #fff; color: #334155; border: 1px solid #cbd5e1; }
    .btn-secondary:hover { background: #f8fafc; }
    .msg {
      padding: 10px 12px;
      border-radius: 8px;
      font-size: 12px;
      display: none;
    }
    .msg.ok { display: block; background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; }
    .msg.err { display: block; background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
    .note { font-size: 11.5px; color: #64748b; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <div class="top">
      <h1>Saqlash papkasini tanlang (D: disk yoki istalgan joy)</h1>
      <p>UzASBO fayllari har safar to‘g‘ridan-to‘g‘ri shu papkaga so‘rovsiz tushadi</p>
    </div>
    <div class="body">
      <div class="current">
        Hozirgi papka: <strong id="currentLabel">Downloads/${safeFolder} (standart)</strong>
      </div>

      <button id="btnPick" class="btn btn-primary" type="button">
        Kompyuterdan papka tanlash (masalan: D:\\MMTB_Sync)
      </button>

      <button id="btnReset" class="btn btn-secondary" type="button">
        Standart Downloads/${safeFolder} ga qaytarish
      </button>

      <div id="msgBox" class="msg"></div>

      <p class="note">
        1) Yuqoridagi tugmani bosib <b>D:</b> diskdagi o‘zingiz xohlagan papkani tanlang va <b>«Выбор папки / Select Folder»</b> ni bosing.<br />
        2) Brauzer «Edit files / Fayllarni yozishga ruxsat» so‘rasa <b>Ruxsat berish (Allow)</b> ni bosing.<br />
        3) Shundan keyin bu oynani yopib, <b>uzasbo.uz</b> da bemalol 1 bosishda yuklayvering!
      </p>
    </div>
  </div>
  <script src="config.js"></script>
  <script src="fsStore.js"></script>
  <script src="folder.js"></script>
</body>
</html>
`;

  const folderJs = `(() => {
  const DEFAULTS = window.MMTB_EXT_DEFAULTS;
  const currentLabel = document.getElementById('currentLabel');
  const msgBox = document.getElementById('msgBox');
  const btnPick = document.getElementById('btnPick');
  const btnReset = document.getElementById('btnReset');

  function showMsg(type, text) {
    msgBox.className = 'msg ' + type;
    msgBox.textContent = text;
  }

  async function refreshLabel() {
    const h = await window.MMTB_FS.loadDirectoryHandle();
    if (h) {
      const perm = await h.queryPermission({ mode: 'readwrite' }).catch(() => 'prompt');
      currentLabel.textContent = h.name + (perm === 'granted' ? ' (Tayyor · Ruxsat bor)' : ' (Ruxsat kutilmoqda)');
    } else {
      currentLabel.textContent = 'Downloads/' + DEFAULTS.syncFolderName + ' (standart)';
    }
  }

  btnPick.addEventListener('click', async () => {
    try {
      if (typeof window.showDirectoryPicker !== 'function') {
        showMsg('err', 'Brauzeringiz papka tanlashni qo‘llab-quvvatlamaydi.');
        return;
      }
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      const perm = await handle.requestPermission({ mode: 'readwrite' });
      if (perm !== 'granted') {
        showMsg('err', 'Papkaga yozishga ruxsat berilmadi. Qayta urinib ko‘ring.');
        return;
      }
      await window.MMTB_FS.saveDirectoryHandle(handle);
      if (chrome && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ mmtbCustomDirName: handle.name });
      }
      await refreshLabel();
      showMsg('ok', 'Tayyor! «' + handle.name + '» papkasi ulandi. Endi uzasbo.uz da 1 bosishda yuklashingiz mumkin — bu oynani yopishingiz mumkin.');
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      showMsg('err', 'Papkani tanlashda xatolik: ' + (err && err.message ? err.message : String(err)));
    }
  });

  btnReset.addEventListener('click', async () => {
    await window.MMTB_FS.clearDirectoryHandle();
    if (chrome && chrome.storage && chrome.storage.local) {
      chrome.storage.local.remove('mmtbCustomDirName');
    }
    await refreshLabel();
    showMsg('ok', 'Standart Downloads/' + DEFAULTS.syncFolderName + ' papkasiga qaytarildi.');
  });

  refreshLabel();
})();
`;

  // ULTRA-CLEAN 2-BUTTON POPUP (Zero mandatory inputs!)
  const popupHtml = `<!doctype html>
<html lang="uz">
<head>
  <meta charset="UTF-8" />
  <title>MMTB UzASBO</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      width: 340px;
      font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
      background: #f8fafc;
      color: #0f172a;
      font-size: 12px;
    }
    .header {
      background: #0f766e;
      color: #fff;
      padding: 12px 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .header h1 { font-size: 14px; font-weight: 700; }
    .header .sub { font-size: 11px; color: #ccfbf1; margin-top: 1px; }
    .badge {
      font-size: 10.5px;
      font-family: ui-monospace, Menlo, monospace;
      background: rgba(255,255,255,.16);
      padding: 3px 7px;
      border-radius: 6px;
    }
    .body { padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; }

    .action-btn {
      width: 100%;
      padding: 13px 14px;
      border-radius: 10px;
      border: none;
      text-align: left;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 3px;
      transition: transform .08s, opacity .15s;
    }
    .action-btn:active { transform: scale(.99); }
    .action-btn:disabled { opacity: .55; cursor: not-allowed; }
    .action-btn .title { font-size: 13.5px; font-weight: 700; }
    .action-btn .desc { font-size: 11px; opacity: .88; }
    .btn-markaz { background: #0f766e; color: #fff; }
    .btn-markaz:hover:not(:disabled) { background: #115e59; }
    .btn-mtt { background: #0f172a; color: #fff; }
    .btn-mtt:hover:not(:disabled) { background: #1e293b; }

    .folder-bar {
      background: #fff;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 9px 11px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .folder-info { min-width: 0; }
    .folder-label { font-size: 10.5px; color: #64748b; }
    .folder-name {
      font-size: 11.5px;
      font-weight: 600;
      font-family: ui-monospace, Menlo, monospace;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .folder-btn {
      padding: 6px 9px;
      font-size: 11px;
      font-weight: 600;
      color: #0f766e;
      background: #f0fdfa;
      border: 1px solid #99f6e4;
      border-radius: 7px;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .folder-btn:hover { background: #ccfbf1; }

    .status {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      background: #0f172a;
      color: #e2e8f0;
      border-radius: 9px;
      padding: 9px 10px;
      max-height: 115px;
      overflow-y: auto;
      white-space: pre-wrap;
      line-height: 1.45;
    }

    details.extra {
      background: #fff;
      border: 1px solid #e2e8f0;
      border-radius: 9px;
      padding: 8px 10px;
    }
    details.extra summary {
      font-size: 11px;
      font-weight: 600;
      color: #475569;
      cursor: pointer;
      user-select: none;
    }
    .extra-body {
      margin-top: 8px;
      padding-top: 8px;
      border-top: 1px solid #f1f5f9;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
    label.field { display: flex; flex-direction: column; gap: 2px; font-size: 10.5px; font-weight: 600; color: #475569; }
    select, input[type="number"] {
      width: 100%;
      padding: 5px 7px;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      font-size: 11.5px;
      background: #fff;
      color: #0f172a;
    }
    label.check { display: flex; align-items: center; gap: 6px; font-size: 11px; color: #334155; cursor: pointer; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>MMTB UzASBO</h1>
      <div class="sub" id="autoPeriodBadge">Avto: joriy sana va oy</div>
    </div>
    <span class="badge">v2.1</span>
  </div>

  <div class="body">
    <button id="btnMarkaz" class="action-btn btn-markaz" type="button">
      <span class="title">1. Markazni yuklash</span>
      <span class="desc">Forma №2 + G‘azna smetalari + To‘lovlar (barcha X/R)</span>
    </button>

    <button id="btnMtt32" class="action-btn btn-mtt" type="button">
      <span class="title">2. 32 ta MTT ni yuklash</span>
      <span class="desc">To‘lov hujjatlari + joriy oy so‘rovnomalari</span>
    </button>

    <div class="folder-bar">
      <div class="folder-info">
        <div class="folder-label">Saqlash papkasi</div>
        <div class="folder-name" id="folderDisplay">Downloads/${safeFolder}</div>
      </div>
      <button id="btnChooseFolder" class="folder-btn" type="button">Papkani tanlash (D:\\)</button>
    </div>

    <div id="statusBox" class="status">Tayyor. uzasbo.uz da kerakli tugmani bosing.</div>

    <details class="extra">
      <summary>Qo‘shimcha sozlamalar (ixtiyoriy)</summary>
      <div class="extra-body">
        <div class="row2">
          <label class="field">
            32 MTT oyi
            <select id="monthSelect"></select>
          </label>
          <label class="field">
            Yil (bo‘sh = joriy)
            <input id="yearOverride" type="number" placeholder="Avto" />
          </label>
        </div>
        <label class="check">
          <input id="chkF2Excel" type="checkbox" />
          <span>Markaz: Forma №2 Excel (.xlsm) ni ham saqlash</span>
        </label>
        <label class="check">
          <input id="chkPayReg" type="checkbox" checked />
          <span>Markaz: To‘lovlar reestri (PaymentRegistry) ni qo‘shish</span>
        </label>
        <label class="check">
          <input id="chkSorovnoma" type="checkbox" checked />
          <span>32 MTT: Ish haqi so‘rovnomalarini (PrintAsExcel) qo‘shish</span>
        </label>
      </div>
    </details>
  </div>

  <script src="config.js"></script>
  <script src="fsStore.js"></script>
  <script src="popup.js"></script>
</body>
</html>
`;

  const configJs = `// Auto-generated defaults from MMTB Smeta (includes all configured Treasury Account Groups)
window.MMTB_EXT_DEFAULTS = ${JSON.stringify(embeddedDefaults, null, 2)};
`;

  const popupJs = `// MMTB UzASBO Avto-Yuklovchi v2.0 — 2-Button Zero-Config Popup Controller
// Auto-detects current year, current month, today's date, and ALL Markaz account groups.
// Writes directly to user's chosen D:\\ folder (via FileSystemDirectoryHandle in IndexedDB) or falls back to Downloads/.

(() => {
  const DEFAULTS = window.MMTB_EXT_DEFAULTS;
  const $ = (id) => document.getElementById(id);

  const btnMarkaz = $('btnMarkaz');
  const btnMtt32 = $('btnMtt32');
  const btnChooseFolder = $('btnChooseFolder');
  const folderDisplay = $('folderDisplay');
  const autoPeriodBadge = $('autoPeriodBadge');
  const statusBox = $('statusBox');
  const monthSelect = $('monthSelect');
  const yearOverride = $('yearOverride');
  const chkF2Excel = $('chkF2Excel');
  const chkPayReg = $('chkPayReg');
  const chkSorovnoma = $('chkSorovnoma');

  function log(msg) {
    statusBox.textContent = msg;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  // Always computes fresh live date/year/month automatically
  function getAutoPeriod() {
    const now = new Date();
    const customYear = Number(yearOverride.value);
    const year = customYear >= 2020 && customYear <= 2100 ? customYear : now.getFullYear();
    const currentMonth = now.getMonth() + 1;
    const monthMode = monthSelect.value || 'auto';
    const targetMonth = monthMode === 'auto' ? currentMonth : monthMode === 'all' ? 'all' : Number(monthMode);
    const todayUz = pad2(now.getDate()) + '.' + pad2(now.getMonth() + 1) + '.' + year;
    const lastDay = new Date(year, currentMonth, 0).getDate();
    const endOfMonthUz = pad2(lastDay) + '.' + pad2(currentMonth) + '.' + year;
    const monthName = targetMonth === 'all' ? 'Yillik' : (DEFAULTS.monthsUz[Number(targetMonth) - 1] || 'Oy');
    return { year, currentMonth, targetMonth, todayUz, endOfMonthUz, monthName };
  }

  function updateHeaderBadge() {
    const p = getAutoPeriod();
    autoPeriodBadge.textContent = 'Avto: ' + p.monthName + ' ' + p.year + ' (' + p.todayUz + ')';
  }

  function saveOptionalPrefs() {
    const prefs = {
      monthMode: monthSelect.value,
      yearOverride: yearOverride.value.trim(),
      downloadForma2Excel: chkF2Excel.checked,
      includePaymentRegistry: chkPayReg.checked,
      includeSorovnoma: chkSorovnoma.checked,
    };
    if (chrome && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ mmtbExtPrefsV2: prefs });
    }
    updateHeaderBadge();
    return prefs;
  }

  async function refreshFolderUI() {
    const handle = await window.MMTB_FS.loadDirectoryHandle();
    if (handle) {
      const perm = await handle.queryPermission({ mode: 'readwrite' }).catch(() => 'prompt');
      folderDisplay.textContent = handle.name + (perm === 'granted' ? ' (Tanlangan)' : ' (Ruxsat kerak)');
      btnChooseFolder.textContent = perm === 'granted' ? 'O‘zgartirish' : 'Ruxsat berish';
    } else {
      folderDisplay.textContent = 'Downloads/' + DEFAULTS.syncFolderName;
      btnChooseFolder.textContent = 'Papkani tanlash (D:\\\\)';
    }
  }

  function initUI() {
    const autoOpt = document.createElement('option');
    autoOpt.value = 'auto';
    autoOpt.textContent = 'Avto (joriy oy)';
    monthSelect.appendChild(autoOpt);

    DEFAULTS.monthsUz.forEach((m, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx + 1);
      opt.textContent = m;
      monthSelect.appendChild(opt);
    });
    const allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = 'Barcha oylar (yillik)';
    monthSelect.appendChild(allOpt);

    const applyState = (s) => {
      monthSelect.value = s.monthMode || 'auto';
      yearOverride.value = s.yearOverride || '';
      chkF2Excel.checked = s.downloadForma2Excel !== undefined ? s.downloadForma2Excel : DEFAULTS.downloadForma2Excel;
      chkPayReg.checked = s.includePaymentRegistry !== undefined ? s.includePaymentRegistry : DEFAULTS.includePaymentRegistry;
      chkSorovnoma.checked = s.includeSorovnoma !== undefined ? s.includeSorovnoma : DEFAULTS.includeSorovnoma;
      updateHeaderBadge();
    };

    if (chrome && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(['mmtbExtPrefsV2'], (res) => applyState((res && res.mmtbExtPrefsV2) || {}));
    } else {
      applyState({});
    }

    [monthSelect, yearOverride, chkF2Excel, chkPayReg, chkSorovnoma].forEach((el) => {
      el.addEventListener('change', saveOptionalPrefs);
      el.addEventListener('input', saveOptionalPrefs);
    });

    refreshFolderUI();
    checkForAutoUpdate();
  }

  // Checks local MMTB server for a newer unpacked extension build (auto-updated from GitHub via START_SERVER.bat)
  async function checkForAutoUpdate() {
    if (!DEFAULTS.buildId || !DEFAULTS.serverUrl || !chrome || !chrome.runtime || typeof chrome.runtime.reload !== 'function') {
      return;
    }
    try {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 1500) : null;
      const resp = await fetch(DEFAULTS.serverUrl + '/api/extension/version', {
        cache: 'no-store',
        signal: ctrl ? ctrl.signal : undefined,
      });
      if (timer) clearTimeout(timer);
      if (!resp.ok) return;
      const info = await resp.json();
      if (info && info.buildId && info.buildId !== DEFAULTS.buildId) {
        log('Yangi kengaytma versiyasi (' + (info.version || 'yangi') + ') topildi — avtomatik yangilanmoqda...');
        setTimeout(() => {
          try { chrome.runtime.reload(); } catch {}
        }, 350);
      }
    } catch {
      // Local server offline — silently continue normal work
    }
  }

  // Open dedicated folder picker tab (so Windows Explorer dialog never closes the popup!)
  btnChooseFolder.addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('folder.html') });
  });

  async function getActiveUzasboTab() {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs && tabs[0];
    if (!tab || !tab.id || !tab.url || !tab.url.startsWith('https://uzasbo.uz')) {
      throw new Error('Avval brauzerda https://uzasbo.uz oynasini ochib kiring.');
    }
    return tab;
  }

  // Resolves custom D:\\ folder handle if granted; otherwise falls back to Chrome Downloads/<syncFolder>/
  async function acquireTargetHandle() {
    const handle = await window.MMTB_FS.loadDirectoryHandle();
    if (!handle) return null;
    try {
      let perm = await handle.queryPermission({ mode: 'readwrite' });
      if (perm !== 'granted') {
        perm = await handle.requestPermission({ mode: 'readwrite' });
      }
      return perm === 'granted' ? handle : null;
    } catch {
      return null;
    }
  }

  function saveViaChromeDownloads(fileName, payload) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(
        Object.assign({ type: 'MMTB_SAVE_TO_FOLDER', subfolder: DEFAULTS.syncFolderName, fileName }, payload),
        (resp) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          if (!resp || !resp.ok) {
            reject(new Error((resp && resp.error) || 'Faylni saqlashda xatolik'));
            return;
          }
          resolve(resp.savedPath);
        }
      );
    });
  }

  async function saveOutputFile(dirHandle, fileName, payload) {
    if (dirHandle) {
      return await window.MMTB_FS.writeFileToHandle(dirHandle, fileName, payload);
    }
    return await saveViaChromeDownloads(fileName, payload);
  }

  function setBusy(busy) {
    btnMarkaz.disabled = busy;
    btnMtt32.disabled = busy;
  }

  // Page-context runner for MARKAZ profile — automatically loops over ALL active account groups!
  async function runMarkazAutoInPage(params) {
    const getToken = () => {
      for (const s of [localStorage, sessionStorage]) {
        for (let i = 0; i < s.length; i++) {
          const v = s.getItem(s.key(i));
          if (v && v.startsWith('eyJ') && v.length > 60) return v;
        }
      }
      return '';
    };
    const token = getToken();
    const hdrs = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (token) hdrs.Authorization = 'Bearer ' + token;

    const postJson = async (url, body) => {
      const r = await fetch(url, { method: 'POST', credentials: 'include', headers: hdrs, body: JSON.stringify(body) });
      if (!r.ok) return null;
      return await r.json();
    };
    const getJson = async (url) => {
      const r = await fetch(url, { method: 'GET', credentials: 'include', headers: hdrs });
      if (!r.ok) return null;
      return await r.json();
    };

    const accList = await postJson('https://uzasbo.uz/api/adm/OrganizationSettlementAccount/GetAsSelectList', {});
    const arr = Array.isArray(accList) ? accList : (accList && (accList.rows || accList.data)) || [];

    const targets = [];
    for (const g of params.accountGroups) {
      const targetDigits = String(g.centralAccountCode || '').replace(/\\D/g, '');
      let resolvedId = g.centralAccountId || null;
      for (const item of arr) {
        const txt = JSON.stringify(item);
        if (targetDigits && txt.includes(targetDigits)) {
          const idCand = Number(item.value || item.id);
          if (idCand > 0) { resolvedId = idCand; break; }
        }
      }
      if (resolvedId) {
        targets.push({
          name: g.name,
          accountCode: g.centralAccountCode,
          accountId: resolvedId,
        });
      }
    }

    if (targets.length === 0 && params.fallbackAccountId) {
      targets.push({
        name: 'Asosiy hisob raqam',
        accountCode: params.fallbackAccountCode,
        accountId: params.fallbackAccountId,
      });
    }

    const outputs = [];
    for (const t of targets) {
      const f2Payload = {
        startDate: '01.01.' + params.year,
        endDate: params.todayUz,
        page: 1,
        pageSize: 500,
        search: '',
        sortBy: '',
        orderType: 'asc',
        orgSettlementAccountId: t.accountId,
      };
      const forma2 = await postJson('https://uzasbo.uz/api/fin-r/Report/GetReportFormN2', f2Payload);

      let forma2ExcelBase64 = null;
      if (params.downloadForma2Excel) {
        const r = await fetch('https://uzasbo.uz/api/fin-r/Report/PrintReportFormN2', {
          method: 'POST',
          credentials: 'include',
          headers: hdrs,
          body: JSON.stringify(f2Payload),
        });
        if (r.ok) {
          const buf = new Uint8Array(await r.arrayBuffer());
          let bin = '';
          for (let i = 0; i < buf.length; i += 0x8000) {
            bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
          }
          forma2ExcelBase64 = btoa(bin);
        }
      }

      const treasBudgets = [];
      for (let page = 1; page <= 15; page++) {
        const listRes = await postJson('https://uzasbo.uz/api/treas/TreasBudget/GetList', {
          page,
          pageSize: 50,
          search: '',
          financeYear: params.year,
          settlementAccountCode: t.accountCode,
          settlementAccountId: t.accountId,
          budgetTypeId: null,
          sort: '',
          order: 'asc',
          orderType: '',
          total: 0,
        });
        const rows = (listRes && (listRes.rows || listRes.data)) || [];
        if (!rows.length) break;
        for (const row of rows) {
          let detail = null;
          if (row && row.id) {
            detail = await getJson('https://uzasbo.uz/api/treas/TreasBudget/Get/' + row.id);
          }
          treasBudgets.push(Object.assign({}, row, { detail }));
        }
        if (rows.length < 50) break;
      }

      const paymentRegistry = [];
      if (params.includePaymentRegistry) {
        for (let page = 1; page <= 20; page++) {
          const pr = await postJson('https://uzasbo.uz/api/fin/PaymentRegistry/GetList', {
            page,
            pageSize: 200,
            search: '',
            sortBy: '',
            total: 0,
            startDate: '01.01.' + params.year,
            endDate: params.endOfMonthUz,
            orderType: 'asc',
            requestReceivingCashId: null,
            orgSettlementAccountId: t.accountId,
            paymentOrderTypeId: null,
            contractorInn: '',
            docNumber: '',
            allowedTransactionCode: '',
            fromAmount: null,
            toAmount: null,
            itemOfExpenseCode: '',
            payeeSettlementAccount: '',
            details: '',
            statusId: null,
            acceptionOn: '',
            id: '',
          });
          const rows = (pr && (pr.rows || pr.data)) || [];
          if (!rows.length) break;
          paymentRegistry.push(...rows);
          if (rows.length < 200) break;
        }
      }

      const f2Count = forma2 && Array.isArray(forma2.rows) ? forma2.rows.length : 0;
      if (f2Count === 0 && treasBudgets.length === 0 && paymentRegistry.length === 0) continue;

      const bundle = {
        type: 'uzasbo_markaz_bundle',
        exportedAt: new Date().toISOString(),
        year: params.year,
        endDate: params.todayUz,
        groupName: t.name,
        settlementAccountCode: t.accountCode,
        orgSettlementAccountId: t.accountId,
        forma2,
        treasBudgets,
        paymentRegistry,
      };

      outputs.push({
        suffix: String(t.accountCode || '').replace(/\\D/g, '').slice(-5) || '72035',
        groupName: t.name,
        bundleJson: JSON.stringify(bundle, null, 2),
        forma2ExcelBase64,
        counts: {
          forma2: f2Count,
          treasBudgets: treasBudgets.length,
          paymentRegistry: paymentRegistry.length,
        },
      });
    }

    return outputs;
  }

  // Page-context runner for 32-MTT profile (auto current year + auto current month)
  async function runMtt32AutoInPage(params) {
    const getToken = () => {
      for (const s of [localStorage, sessionStorage]) {
        for (let i = 0; i < s.length; i++) {
          const v = s.getItem(s.key(i));
          if (v && v.startsWith('eyJ') && v.length > 60) return v;
        }
      }
      return '';
    };
    const token = getToken();
    const hdrs = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (token) hdrs.Authorization = 'Bearer ' + token;

    const authResp = await fetch('https://uzasbo.uz/api/Account/GetAuthInfo', { credentials: 'include', headers: hdrs });
    if (!authResp.ok) throw new Error('GetAuthInfo xatoligi: ' + authResp.status);
    const authJson = await authResp.json();

    const foundOrgs = [];
    const seen = new Set();
    const walk = (node) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach(walk); return; }
      const id = Number(node.organizationId || node.id || 0);
      const inn = String(node.inn || node.organizationInn || '').replace(/\\D/g, '');
      if (id > 0 && inn.length === 9 && !seen.has(id)) {
        seen.add(id);
        foundOrgs.push({ id, inn, name: node.shortName || node.fullName || node.name || String(id) });
      }
      Object.values(node).forEach(walk);
    };
    walk(authJson);

    const innToNum = {};
    params.bogchalar.forEach((b) => { innToNum[String(b.inn)] = b.num; });
    const targetOrgs = foundOrgs.filter((o) => innToNum[o.inn]);

    const allRows = [];
    const sorovnomalar = [];

    for (const org of targetOrgs) {
      const mttNum = innToNum[org.inn];
      await fetch('https://uzasbo.uz/api/Account/ChangeOrganization', {
        method: 'POST',
        credentials: 'include',
        headers: hdrs,
        body: JSON.stringify({ organizationId: org.id }),
      }).catch(() => {});

      const payResp = await fetch('https://uzasbo.uz/api/fin/PaymentOrder/GetList', {
        method: 'POST',
        credentials: 'include',
        headers: hdrs,
        body: JSON.stringify({
          page: 1,
          pageSize: 1000,
          startDate: '01.01.' + params.year,
          endDate: params.endOfMonthUz,
          orderType: 'asc',
        }),
      });
      if (payResp.ok) {
        const payJson = await payResp.json();
        const rows = (payJson && (payJson.rows || payJson.data)) || [];
        rows.forEach((r) => {
          r.__mttNum = mttNum;
          r.__orgInn = org.inn;
          allRows.push(r);
        });
      }

      if (params.includeSorovnoma) {
        const reqResp = await fetch('https://uzasbo.uz/api/fin/RequestReceivingCash/GetList', {
          method: 'POST',
          credentials: 'include',
          headers: hdrs,
          body: JSON.stringify({
            page: 1,
            pageSize: 100,
            startDate: '01.01.' + params.year,
            endDate: params.endOfMonthUz,
            orderType: 'desc',
          }),
        });
        if (reqResp.ok) {
          const reqJson = await reqResp.json();
          const reqRows = (reqJson && (reqJson.rows || reqJson.data)) || [];
          for (const rr of reqRows) {
            if (!rr || !rr.id) continue;
            const dStr = String(rr.docOn || rr.acceptionOn || '');
            const dm = dStr.match(/(\\d{2})\\.(\\d{2})\\.(\\d{4})/);
            if (params.targetMonth !== 'all' && dm) {
              const day = Number(dm[1]);
              const mon = Number(dm[2]);
              const tMon = Number(params.targetMonth);
              const prevMon = tMon === 1 ? 12 : tMon - 1;
              const matches = (mon === tMon && day <= 25) || (mon === prevMon && day >= 20);
              if (!matches) continue;
            }
            const xResp = await fetch('https://uzasbo.uz/api/fin/RequestReceivingCash/PrintAsExcel?id=' + rr.id, {
              credentials: 'include',
              headers: hdrs,
            });
            if (xResp.ok) {
              const buf = new Uint8Array(await xResp.arrayBuffer());
              let bin = '';
              for (let i = 0; i < buf.length; i += 0x8000) {
                bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
              }
              sorovnomalar.push({
                id: rr.id,
                mttNum,
                fileName: 'sorovnoma_' + mttNum + '_MTT_' + rr.id + '.xlsx',
                docOn: dStr,
                base64: btoa(bin),
              });
            }
          }
        }
      }
    }

    const bundle = {
      type: 'uzasbo_32_mtt_bundle',
      exportedAt: new Date().toISOString(),
      year: params.year,
      endDate: params.endOfMonthUz,
      targetMonth: params.targetMonth,
      mttCount: targetOrgs.length,
      rows: allRows,
      sorovnomalar,
    };

    return {
      bundleJson: JSON.stringify(bundle, null, 2),
      counts: {
        mttCount: targetOrgs.length,
        rows: allRows.length,
        sorovnomalar: sorovnomalar.length,
      },
    };
  }

  btnMarkaz.addEventListener('click', async () => {
    const prefs = saveOptionalPrefs();
    const p = getAutoPeriod();
    setBusy(true);
    try {
      const dirHandle = await acquireTargetHandle();
      const tab = await getActiveUzasboTab();
      log('Markaz yuklanmoqda (' + p.todayUz + ') — barcha X/R lar tekshirilmoqda...');

      const exec = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: 'MAIN',
        func: runMarkazAutoInPage,
        args: [{
          year: p.year,
          todayUz: p.todayUz,
          endOfMonthUz: p.endOfMonthUz,
          accountGroups: DEFAULTS.accountGroups,
          fallbackAccountCode: DEFAULTS.fallbackMarkazAcc,
          fallbackAccountId: DEFAULTS.fallbackMarkazId,
          includePaymentRegistry: prefs.includePaymentRegistry,
          downloadForma2Excel: prefs.downloadForma2Excel,
        }],
      });
      const outputs = exec && exec[0] && exec[0].result;
      if (!Array.isArray(outputs) || outputs.length === 0) {
        throw new Error('Markaz ma’lumotlari topilmadi. Markaz akkaunti bilan kirganingizni tekshiring.');
      }

      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      const lines = [];
      for (const out of outputs) {
        const jsonName = 'uzasbo_markaz_' + out.suffix + '_' + p.year + '_' + stamp + '.json';
        const savedPath = await saveOutputFile(dirHandle, jsonName, {
          textContent: out.bundleJson,
          mimeType: 'application/json;charset=utf-8',
        });
        lines.push(
          '✓ ' + savedPath + ' (F2:' + out.counts.forma2 + ', G‘azna:' + out.counts.treasBudgets + ', To‘lov:' + out.counts.paymentRegistry + ')'
        );
        if (out.forma2ExcelBase64) {
          const xlsmName = 'uzasbo_forma2_' + out.suffix + '_' + p.year + '_' + stamp + '.xlsm';
          await saveOutputFile(dirHandle, xlsmName, {
            base64: out.forma2ExcelBase64,
            mimeType: 'application/vnd.ms-excel.sheet.macroEnabled.12',
          });
        }
      }
      await refreshFolderUI();
      log('Tayyor! Saqlandi:\\n' + lines.join('\\n'));
    } catch (err) {
      log('Xatolik: ' + (err && err.message ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  });

  btnMtt32.addEventListener('click', async () => {
    const prefs = saveOptionalPrefs();
    const p = getAutoPeriod();
    setBusy(true);
    try {
      const dirHandle = await acquireTargetHandle();
      const tab = await getActiveUzasboTab();
      log('32 ta MTT yuklanmoqda (' + p.monthName + ' ' + p.year + ')...');

      const exec = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: 'MAIN',
        func: runMtt32AutoInPage,
        args: [{
          year: p.year,
          endOfMonthUz: p.endOfMonthUz,
          targetMonth: p.targetMonth,
          includeSorovnoma: prefs.includeSorovnoma,
          bogchalar: DEFAULTS.bogchalar,
        }],
      });
      const res = exec && exec[0] && exec[0].result;
      if (!res) throw new Error('32 MTT ma’lumotlari olinmadi.');

      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      const jsonName = 'uzasbo_32_mtt_' + p.year + '_' + p.monthName + '_' + stamp + '.json';
      const savedPath = await saveOutputFile(dirHandle, jsonName, {
        textContent: res.bundleJson,
        mimeType: 'application/json;charset=utf-8',
      });
      await refreshFolderUI();
      log(
        'Tayyor! Saqlandi:\\n✓ ' + savedPath +
        '\\nMTT: ' + res.counts.mttCount + ' | To‘lov: ' + res.counts.rows + ' | So‘rovnoma: ' + res.counts.sorovnomalar
      );
    } catch (err) {
      log('Xatolik: ' + (err && err.message ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  });

  initUI();
})();
`;

  const readmeTxt = `MMTB UzASBO AVTO-YUKLOVCHI v2.1 — 2 TUGMALI + AVTO-YANGILANUVCHI KENGAYTMA
==========================================================================

YANGILIKLAR (v2.1):
- UzASBO sahifasida ortiqcha suzuvchi yozuvlar olib tashlandi — sahifa 100% toza.
- Windows server (START_SERVER.bat) GitHub'dan yangilanganda D:\\MMTB_Smeta\\MMTB_UzASBO_Extension
  papkasi ham avtomatik yangilanadi va kengaytma o'zi qayta yuklanadi (D: disk ruxsati saqlanib qoladi).
- Sana, oy, yil va hisob raqamni har safar tanlash SHART EMAS — hammasi avtomat aniqlanadi.
- Faqat 2 ta tugma:
   1) "Markazni yuklash" -> Markaz loginida bosing (barcha X/R lar avtomat tortiladi)
   2) "32 ta MTT ni yuklash" -> Bog'chalar loginida bosing (to'lovlar + joriy oy so'rovnomalari)

BIR MARTALIK O'RNATISH (AVTO-YANGILANISH UCHUN):
1. Kompyuteringizda START_SERVER.bat ni bir marta ishga tushiring — u loyiha ichida
   MMTB_UzASBO_Extension papkasini yaratadi.
2. Chrome/Edge da chrome://extensions oching -> Developer mode yoqing -> Load unpacked
   tugmasi orqali D:\\MMTB_Smeta\\MMTB_UzASBO_Extension papkasini TANLANG (faqat 1 marta!).
3. Tepada M belgisini bosing va "Papkani tanlash (D:\\)" orqali saqlash papkangizni tanlang.
4. Shundan keyin GitHub'ga push qilganingizda ham dastur, ham kengaytma avtomatik yangilanadi!
`;

  return {
    'manifest.json': manifestJson,
    'background.js': backgroundJs,
    'config.js': configJs,
    'fsStore.js': fsStoreJs,
    'folder.html': folderHtml,
    'folder.js': folderJs,
    'popup.html': popupHtml,
    'popup.js': popupJs,
    'README_ORNATISH.txt': readmeTxt,
  };
}

export async function generateChromeExtensionZip(config: ExtensionBuildConfig): Promise<Uint8Array> {
  const zip = new JSZip();
  const root = zip.folder('MMTB_UzASBO_Extension')!;
  const files = buildExtensionTextFiles(config);

  for (const [name, content] of Object.entries(files)) {
    root.file(name, content);
  }

  const icons = buildExtensionIcons();
  for (const [relPath, bytes] of Object.entries(icons)) {
    root.file(relPath, bytes);
  }

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
