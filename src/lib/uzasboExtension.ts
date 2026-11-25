import JSZip from 'jszip';
import { KindergartenInfo, MONTHS_UZ, TreasuryAccountGroup } from './bogchalar';
import {
  DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT,
  DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT_ID,
} from './smetaDistribution';

export const DEFAULT_SYNC_FOLDER_NAME = 'MMTB_UzASBO_Sync';
export const EXTENSION_VERSION = '2.4.0';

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
  dropToken?: string;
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
 * Pure builder returning all text files inside the Chrome/Edge Manifest V3 Extension (v2.2):
 * - Runs jobs inside background.js Service Worker so switching tabs or closing the popup NEVER stops downloads!
 * - Real-time smooth progress bar (0% -> 100%) + Chrome toolbar badge percentage (%) visible from any tab
 * - Verified UzASBO 32-MTT APIs (/api/adm/Account/GetAuthInfo, /api/idm/Account/SetOrganization, /api/salary/RequestReceivingCash)
 * - Direct local server saving (POST /api/extension/drop-file) into MMTB_SYNC_DIR with zero permission prompts,
 *   plus automatic fallback to Chrome Downloads/<syncFolderName>/
 * - Zero intrusive on-page banners on uzasbo.uz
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
    dropToken: config.dropToken || '',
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
        'UzASBO.uz dan Markaz va 32 ta MTT ma’lumotlarini orqa fonda jonli progress bilan 1 bosishda yuklaydi.',
      permissions: ['downloads', 'storage', 'tabs', 'scripting'],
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

  // Works in BOTH Service Worker (background.js via importScripts) AND DOM (popup.html / folder.html)
  const configJs = `// Auto-generated defaults from MMTB Smeta (v${EXTENSION_VERSION})
globalThis.MMTB_EXT_DEFAULTS = ${JSON.stringify(embeddedDefaults, null, 2)};
`;

  // Shared IndexedDB helper for optional custom disk folder handle (fallback if local server is offline)
  const fsStoreJs = `// Shared IndexedDB store for optional custom disk folder handles (e.g. D:\\MMTB_UzASBO_Sync)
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

  // MV3 Service Worker: runs Markaz & 32-MTT step-by-step in the background so switching tabs NEVER aborts!
  const backgroundJs = `// MMTB UzASBO Avto-Yuklovchi v${EXTENSION_VERSION} — Background Job Runner & Direct Local Sync
if (typeof importScripts === 'function') {
  try { importScripts('config.js'); } catch {}
}

const DEFAULTS = globalThis.MMTB_EXT_DEFAULTS || {
  syncFolderName: ${JSON.stringify(safeFolder)},
  serverUrl: 'http://localhost:3000',
  dropToken: '',
  accountGroups: [],
  bogchalar: [],
  monthsUz: ${JSON.stringify(MONTHS_UZ)},
  fallbackMarkazAcc: ${JSON.stringify(DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT)},
  fallbackMarkazId: ${JSON.stringify(DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT_ID)},
};

let activeJobRunning = false;
let cancelRequested = false;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function sanitizeSubfolder(raw) {
  const cleaned = String(raw || '')
    .replace(/[\\\\:*?"<>|]/g, '_')
    .replace(/\\.\\./g, '')
    .split('/')
    .map((s) => s.trim().replace(/^\\.+|\\.+$/g, ''))
    .filter(Boolean)
    .join('/');
  return cleaned || DEFAULTS.syncFolderName || ${JSON.stringify(safeFolder)};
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

function setBadge(text, color) {
  try {
    if (chrome && chrome.action) {
      chrome.action.setBadgeText({ text: String(text || '') });
      if (color) chrome.action.setBadgeBackgroundColor({ color });
    }
  } catch {}
}

async function setJobState(state) {
  const next = Object.assign({ updatedAt: Date.now() }, state);
  try {
    await chrome.storage.local.set({ mmtbJobState: next });
  } catch {}
  if (next.status === 'running') {
    const pct = Math.max(0, Math.min(99, Math.round(Number(next.percent) || 0)));
    setBadge(pct + '%', '#0f766e');
  } else if (next.status === 'done') {
    setBadge('OK', '#059669');
  } else if (next.status === 'error') {
    setBadge('!', '#dc2626');
  } else {
    setBadge('', '#0f766e');
  }
}

async function findUzasboTab(preferredTabId) {
  if (preferredTabId) {
    try {
      const t = await chrome.tabs.get(preferredTabId);
      if (t && t.id && t.url && t.url.startsWith('https://uzasbo.uz')) return t;
    } catch {}
  }
  const activeTabs = await chrome.tabs.query({ active: true, currentWindow: true });
  if (activeTabs && activeTabs[0] && activeTabs[0].url && activeTabs[0].url.startsWith('https://uzasbo.uz')) {
    return activeTabs[0];
  }
  const allUzasbo = await chrome.tabs.query({ url: 'https://uzasbo.uz/*' });
  if (allUzasbo && allUzasbo.length > 0) return allUzasbo[0];
  throw new Error('Brauzerda https://uzasbo.uz oynasi topilmadi. Avval uzasbo.uz ga kiring.');
}

async function execInTab(tabId, func, args) {
  const res = await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func,
    args,
  });
  return res && res[0] ? res[0].result : null;
}

// Saves directly into MMTB_SYNC_DIR via local MMTB server (zero prompts, works with popup closed!),
// or falls back to Chrome Downloads/<syncFolderName>/ if local server is offline.
async function saveFileFromBackground(fileName, payload) {
  const safeName = sanitizeFileName(fileName);
  if (DEFAULTS.serverUrl && DEFAULTS.dropToken) {
    try {
      const resp = await fetch(DEFAULTS.serverUrl + '/api/extension/drop-file', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-MMTB-Ext-Token': DEFAULTS.dropToken,
        },
        body: JSON.stringify({
          fileName: safeName,
          textContent: payload.textContent || '',
          base64: payload.base64 || '',
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data && data.ok) {
          return data.savedPath || safeName;
        }
      }
    } catch {
      // fallback to Chrome downloads below
    }
  }

  const folder = sanitizeSubfolder(DEFAULTS.syncFolderName);
  const mimeType = payload.mimeType || 'application/json;charset=utf-8';
  const base64 =
    typeof payload.base64 === 'string' && payload.base64.length > 0
      ? payload.base64
      : utf8ToBase64(String(payload.textContent || ''));

  const dataUrl = 'data:' + mimeType + ';base64,' + base64;
  await chrome.downloads.download({
    url: dataUrl,
    filename: folder + '/' + safeName,
    conflictAction: 'uniquify',
    saveAs: false,
  });
  return 'Downloads/' + folder + '/' + safeName;
}

// =========================================================================
// PAGE-CONTEXT MICRO-STEPS FOR 32-MTT (Verified UzASBO APIs!)
// =========================================================================
async function pageDiscoverMttOrgs(bogchalar) {
  const findJwt = (storage) => {
    try {
      for (const k of Object.keys(storage)) {
        const v = storage.getItem(k) || '';
        if (v.startsWith('eyJ') && v.split('.').length === 3) return v;
        if (v.includes('eyJ')) {
          const m = v.match(/eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+/);
          if (m) return m[0];
        }
      }
    } catch {}
    return '';
  };
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json', 'lang-code': 'uz_latn' };
  const jwt = findJwt(localStorage) || findJwt(sessionStorage);
  if (jwt) headers.Authorization = 'Bearer ' + jwt;

  const tryApi = async (method, url, body) => {
    try {
      const opts = { method, credentials: 'include', headers };
      if (body !== undefined) opts.body = JSON.stringify(body);
      const r = await fetch(url, opts);
      if (!r.ok) return null;
      const t = await r.text();
      try { return JSON.parse(t); } catch { return null; }
    } catch {
      return null;
    }
  };

  const auth =
    (await tryApi('GET', 'https://uzasbo.uz/api/adm/Account/GetAuthInfo')) ||
    (await tryApi('GET', 'https://uzasbo.uz/api/idm/Account/GetAuthInfo'));
  if (!auth) {
    return { error: 'UzASBO tizimiga kirilmagan yoki GetAuthInfo javob bermadi.' };
  }

  const innMap = {};
  for (const b of bogchalar) {
    const d = String(b.inn || '').replace(/\\D/g, '');
    if (d) innMap[d] = b;
  }

  const matchInn = (o) => {
    if (!o || typeof o !== 'object') return null;
    const direct = [o.inn, o.Inn, o.organizationInn, o.OrganizationInn, o.tin, o.Tin, o.stir, o.orgInn, o.code];
    for (const c of direct) {
      if (c !== undefined && c !== null) {
        const d = String(c).replace(/\\D/g, '');
        if (innMap[d]) return d;
      }
    }
    for (const v of Object.values(o)) {
      if (typeof v === 'string' && v.length >= 9 && v.length <= 240) {
        const matches = v.match(/\\b\\d{9}\\b/g);
        if (matches) {
          for (const m of matches) {
            if (innMap[m]) return m;
          }
        }
      }
    }
    return null;
  };

  const extractOrgId = (o) => {
    const id = o.organizationId ?? o.OrganizationId ?? o.orgId ?? o.id ?? o.Id ?? o.value ?? null;
    return typeof id === 'number' || (typeof id === 'string' && id.trim() !== '') ? id : null;
  };

  const foundByNum = new Map();
  const collect = (root) => {
    const visited = new Set();
    const walk = (node) => {
      if (!node || typeof node !== 'object' || visited.has(node)) return;
      visited.add(node);
      if (Array.isArray(node)) {
        for (const item of node) walk(item);
        return;
      }
      const inn = matchInn(node);
      const orgId = extractOrgId(node);
      if (inn && orgId !== null) {
        const info = innMap[inn];
        if (info && !foundByNum.has(info.num)) {
          foundByNum.set(info.num, {
            orgId,
            inn,
            num: info.num,
            acc22: String(info.acc22 || '').replace(/\\D/g, ''),
            acc10: String(info.acc10 || '').replace(/\\D/g, ''),
            name: node.name || node.fullName || node.shortName || node.text || info.num + '-MTT',
          });
        }
      }
      for (const v of Object.values(node)) {
        if (v && typeof v === 'object') walk(v);
      }
    };
    walk(root);
  };

  collect(auth);
  if (foundByNum.size <= 1) {
    const fallbacks = [
      ['GET', 'https://uzasbo.uz/api/adm/Account/GetOrganizations'],
      ['GET', 'https://uzasbo.uz/api/idm/Account/GetOrganizations'],
      ['GET', 'https://uzasbo.uz/api/adm/Account/GetUserOrganizations'],
      ['POST', 'https://uzasbo.uz/api/adm/Organization/GetAsSelectList', {}],
      ['POST', 'https://uzasbo.uz/api/idm/Account/GetOrganizationList', {}],
    ];
    for (const fb of fallbacks) {
      const extra = await tryApi(fb[0], fb[1], fb[2]);
      if (extra) collect(extra);
      if (foundByNum.size >= 5) break;
    }
  }

  const userId =
    auth.userId ??
    auth.UserId ??
    auth.id ??
    auth.Id ??
    (auth.user && (auth.user.id ?? auth.user.userId)) ??
    null;

  const targets = Array.from(foundByNum.values()).sort((a, b) => a.num - b.num);
  if (targets.length === 0) {
    return {
      error: 'Bog‘chalar ro‘yxati topilmadi. 32 ta MTT akkaunti bilan kirganingizni tekshiring.',
    };
  }
  return { userId, targets };
}

async function pageFetchSingleMtt(params) {
  const findJwt = (storage) => {
    try {
      for (const k of Object.keys(storage)) {
        const v = storage.getItem(k) || '';
        if (v.startsWith('eyJ') && v.split('.').length === 3) return v;
        if (v.includes('eyJ')) {
          const m = v.match(/eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+/);
          if (m) return m[0];
        }
      }
    } catch {}
    return '';
  };
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json', 'lang-code': 'uz_latn' };
  const jwt = findJwt(localStorage) || findJwt(sessionStorage);
  if (jwt) headers.Authorization = 'Bearer ' + jwt;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const tryApi = async (method, url, body) => {
    try {
      const opts = { method, credentials: 'include', headers };
      if (body !== undefined) opts.body = JSON.stringify(body);
      const r = await fetch(url, opts);
      if (!r.ok) return null;
      const t = await r.text();
      try { return JSON.parse(t); } catch { return null; }
    } catch {
      return null;
    }
  };

  const apiBase64 = async (url) => {
    try {
      const r = await fetch(url, { method: 'GET', credentials: 'include', headers });
      if (!r.ok) return null;
      const bytes = new Uint8Array(await r.arrayBuffer());
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      return btoa(bin);
    } catch {
      return null;
    }
  };

  const parseDMY = (s) => {
    const m = String(s || '').trim().match(/^(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4})/);
    return m ? { day: +m[1], month: +m[2], year: +m[3] } : null;
  };

  const matchesTargetMonth = (r) => {
    if (params.targetMonth === 'all') return true;
    const tMon = Number(params.targetMonth);
    const t = String(r.requestReceivingCashTypeName || '').toLowerCase();
    const isAvans = t.includes('аванс') || t.includes('avans');
    const mp = parseDMY(r.monthOn);
    const dp = parseDMY(r.docOn);
    if (isAvans) return (mp ? mp.month : dp ? dp.month : -1) === tMon;
    if (mp) return mp.month < 12 ? mp.month + 1 === tMon : tMon === 12;
    if (dp) return dp.day >= 20 ? (dp.month < 12 ? dp.month + 1 === tMon : tMon === 12) : dp.month === tMon;
    return false;
  };

  await tryApi('POST', 'https://uzasbo.uz/api/idm/Account/SetOrganization', {
    UserId: params.userId,
    OrganizationId: params.org.orgId,
  });
  await wait(250);

  const accounts = await tryApi('POST', 'https://uzasbo.uz/api/adm/OrganizationSettlementAccount/GetAsSelectList', {});
  let accId = null;
  if (Array.isArray(accounts)) {
    const exact = accounts.find((a) => String(a.code || '').replace(/\\D/g, '') === params.org.acc22);
    const fallback = accounts.find((a) => String(a.code || '').replace(/\\D/g, '').startsWith('100022'));
    accId = (exact || fallback || {}).value ?? null;
  }

  const allRows = [];
  for (let page = 1; page <= 12; page++) {
    const resp = await tryApi('POST', 'https://uzasbo.uz/api/fin/PaymentOrder/GetList', {
      page,
      pageSize: 500,
      search: '',
      sortBy: '',
      total: 0,
      orderType: 'asc',
      id: null,
      requestReceivingCashId: null,
      startDate: '01.01.' + params.year,
      endDate: params.endOfMonthUz,
      orgSettlementAccountId: accId,
      orgSettlementAccountCode: '',
      paymentOrderTypeId: null,
      paymentOrderType: '',
      organizationInn: '',
      docNumber: '',
      allowedTransactionCode: '',
      fromAmount: null,
      toAmount: null,
      itemOfExpenseCode: '',
      payeeSettlementAccount: '',
      details: '',
      statusIds: [],
      status: '',
      acceptionOn: '',
    });
    const rows = (resp && (resp.rows || resp.data)) || [];
    const total = (resp && resp.total) || rows.length;
    allRows.push(...rows);
    if (allRows.length >= total || rows.length === 0) break;
    await wait(120);
  }

  let rqRows = [];
  const sorovnomaFiles = [];
  if (params.includeSorovnoma) {
    const rq = await tryApi('POST', 'https://uzasbo.uz/api/salary/RequestReceivingCash/GetList', {
      page: 1,
      pageSize: 100,
      search: '',
      sortBy: '',
      total: 0,
      startDate: '01.01.' + params.year,
      endDate: '31.12.' + params.year,
      orderType: 'asc',
      isScholarship: false,
    });
    rqRows = (rq && (rq.rows || rq.data)) || [];
    const selectedReqs = rqRows.filter(matchesTargetMonth);
    for (const req of selectedReqs) {
      if (!req || !req.id) continue;
      const t = String(req.requestReceivingCashTypeName || '').toLowerCase();
      const kind = t.includes('аванс') || t.includes('avans') ? 'Avans' : 'Oylik';
      const mLabel = params.targetMonth === 'all' ? (req.monthOn || 'Yil') : params.monthName;
      const fileName = params.org.num + '_MTT_' + mLabel + '_' + kind + '_' + req.id + '.xlsx';
      const b64 = await apiBase64('https://uzasbo.uz/api/salary/RequestReceivingCash/PrintAsExcel?id=' + req.id);
      if (b64) {
        sorovnomaFiles.push({
          bogchaNum: params.org.num,
          id: req.id,
          fileName,
          type: kind,
          monthOn: req.monthOn || '',
          docOn: req.docOn || '',
          base64: b64,
        });
      }
      await wait(150);
    }
  }

  return { rows: allRows, rqRows, sorovnomaFiles };
}

// =========================================================================
// PAGE-CONTEXT MICRO-STEPS FOR MARKAZ (Step-by-step live progress!)
// =========================================================================
async function pageResolveMarkazTargets(params) {
  const findJwt = (storage) => {
    try {
      for (const k of Object.keys(storage)) {
        const v = storage.getItem(k) || '';
        if (v.startsWith('eyJ') && v.split('.').length === 3) return v;
        if (v.includes('eyJ')) {
          const m = v.match(/eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+/);
          if (m) return m[0];
        }
      }
    } catch {}
    return '';
  };
  const hdrs = { 'Content-Type': 'application/json', Accept: 'application/json' };
  const jwt = findJwt(localStorage) || findJwt(sessionStorage);
  if (jwt) hdrs.Authorization = 'Bearer ' + jwt;

  const r = await fetch('https://uzasbo.uz/api/adm/OrganizationSettlementAccount/GetAsSelectList', {
    method: 'POST',
    credentials: 'include',
    headers: hdrs,
    body: '{}',
  });
  if (!r.ok) {
    return { error: 'Markaz hisob raqamlari olinmadi (HTTP ' + r.status + '). Markaz loginida ekaningizni tekshiring.' };
  }
  const accList = await r.json();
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
        suffix: String(g.centralAccountCode || '').replace(/\\D/g, '').slice(-5) || '72035',
      });
    }
  }
  if (targets.length === 0 && params.fallbackAccountId) {
    targets.push({
      name: 'Asosiy hisob raqam',
      accountCode: params.fallbackAccountCode,
      accountId: params.fallbackAccountId,
      suffix: String(params.fallbackAccountCode || '').replace(/\\D/g, '').slice(-5) || '72035',
    });
  }
  return { targets };
}

async function pageFetchMarkazForma2AndList(params) {
  const findJwt = (storage) => {
    try {
      for (const k of Object.keys(storage)) {
        const v = storage.getItem(k) || '';
        if (v.startsWith('eyJ') && v.split('.').length === 3) return v;
        if (v.includes('eyJ')) {
          const m = v.match(/eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+/);
          if (m) return m[0];
        }
      }
    } catch {}
    return '';
  };
  const hdrs = { 'Content-Type': 'application/json', Accept: 'application/json' };
  const jwt = findJwt(localStorage) || findJwt(sessionStorage);
  if (jwt) hdrs.Authorization = 'Bearer ' + jwt;

  const postJson = async (url, body) => {
    const r = await fetch(url, { method: 'POST', credentials: 'include', headers: hdrs, body: JSON.stringify(body) });
    if (!r.ok) return null;
    return await r.json();
  };

  const f2Payload = {
    startDate: '01.01.' + params.year,
    endDate: params.todayUz,
    page: 1,
    pageSize: 500,
    search: '',
    sortBy: '',
    orderType: 'asc',
    orgSettlementAccountId: params.target.accountId,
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

  const treasHeaders = [];
  for (let page = 1; page <= 15; page++) {
    const listRes = await postJson('https://uzasbo.uz/api/treas/TreasBudget/GetList', {
      page,
      pageSize: 50,
      search: '',
      financeYear: params.year,
      settlementAccountCode: params.target.accountCode,
      settlementAccountId: params.target.accountId,
      budgetTypeId: null,
      sort: '',
      order: 'asc',
      orderType: '',
      total: 0,
    });
    const rows = (listRes && (listRes.rows || listRes.data)) || [];
    if (!rows.length) break;
    treasHeaders.push(...rows);
    if (rows.length < 50) break;
  }

  return { forma2, forma2ExcelBase64, treasHeaders };
}

async function pageFetchTreasDetailsBatch(rowsBatch) {
  const findJwt = (storage) => {
    try {
      for (const k of Object.keys(storage)) {
        const v = storage.getItem(k) || '';
        if (v.startsWith('eyJ') && v.split('.').length === 3) return v;
        if (v.includes('eyJ')) {
          const m = v.match(/eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+/);
          if (m) return m[0];
        }
      }
    } catch {}
    return '';
  };
  const hdrs = { 'Content-Type': 'application/json', Accept: 'application/json', 'lang-code': 'uz_latn' };
  const jwt = findJwt(localStorage) || findJwt(sessionStorage);
  if (jwt) hdrs.Authorization = 'Bearer ' + jwt;

  const tryGet = async (url) => {
    try {
      const r = await fetch(url, {
        method: 'GET',
        credentials: 'include',
        headers: hdrs,
      });
      if (!r.ok) return null;
      return await r.json();
    } catch {
      return null;
    }
  };

  const out = [];
  for (const row of rowsBatch) {
    let detail = null;
    if (row && row.id) {
      detail = await tryGet('https://uzasbo.uz/api/treas/TreasBudget/Get/' + row.id);
    }
    if (!detail && row && row.treasId && String(row.treasId) !== String(row.id)) {
      detail = await tryGet('https://uzasbo.uz/api/treas/TreasBudget/Get/' + row.treasId);
    }
    out.push(Object.assign({}, row, { detail }));
  }
  return out;
}

async function pageFetchMarkazBudgetRegistery(params) {
  const findJwt = (storage) => {
    try {
      for (const k of Object.keys(storage)) {
        const v = storage.getItem(k) || '';
        if (v.startsWith('eyJ') && v.split('.').length === 3) return v;
        if (v.includes('eyJ')) {
          const m = v.match(/eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+/);
          if (m) return m[0];
        }
      }
    } catch {}
    return '';
  };
  const hdrs = { 'Content-Type': 'application/json', Accept: 'application/json', 'lang-code': 'uz_latn' };
  const jwt = findJwt(localStorage) || findJwt(sessionStorage);
  if (jwt) hdrs.Authorization = 'Bearer ' + jwt;

  const postJson = async (url, body) => {
    try {
      const r = await fetch(url, {
        method: 'POST',
        credentials: 'include',
        headers: hdrs,
        body: JSON.stringify(body),
      });
      if (!r.ok) return null;
      return await r.json();
    } catch {
      return null;
    }
  };

  const endpoints = [
    'https://uzasbo.uz/api/fin/BudgetRegistery/GetList',
    'https://uzasbo.uz/api/budget/BudgetRegistery/GetList',
  ];

  const payloadCandidates = [
    {
      page: 1,
      pageSize: 100,
      search: '',
      sortBy: '',
      orderType: 'asc',
      total: 0,
      startDate: '01.01.' + params.year,
      endDate: '31.12.' + params.year,
      orgSettlementAccountId: params.target.accountId,
    },
    {
      page: 1,
      pageSize: 100,
      search: '',
      sortBy: '',
      orderType: 'asc',
      total: 0,
      financeYear: params.year,
      startDate: '01.01.' + params.year,
      endDate: '31.12.' + params.year,
      settlementAccountCode: params.target.accountCode,
      settlementAccountId: params.target.accountId,
      orgSettlementAccountId: params.target.accountId,
    },
    {
      page: 1,
      pageSize: 100,
      search: '',
      sortBy: '',
      orderType: 'asc',
      total: 0,
      startDate: '01.01.' + params.year,
      endDate: '31.12.' + params.year,
    },
  ];

  const rowsOut = [];
  for (const ep of endpoints) {
    let activePayload = null;
    let firstRows = [];
    for (const cand of payloadCandidates) {
      const res = await postJson(ep, cand);
      const rows = (res && (res.rows || res.data)) || [];
      if (rows.length > 0) {
        firstRows = rows;
        activePayload = cand;
        break;
      }
    }
    if (!firstRows.length || !activePayload) continue;
    rowsOut.push(...firstRows);
    for (let page = 2; page <= 25; page++) {
      if (firstRows.length < 100 && page === 2) break;
      const nextRes = await postJson(ep, Object.assign({}, activePayload, { page }));
      const nextRows = (nextRes && (nextRes.rows || nextRes.data)) || [];
      if (!nextRows.length) break;
      rowsOut.push(...nextRows);
      if (nextRows.length < 100) break;
    }
    break;
  }

  // Deduplicate by id and keep only matching settlementAccount when present
  const targetAccDigits = String(params.target.accountCode || '').replace(/\\D/g, '');
  const seenIds = new Set();
  const filteredRows = [];
  for (const item of rowsOut) {
    if (!item || typeof item !== 'object') continue;
    const idKey = item.id !== undefined ? String(item.id) : '';
    if (idKey && seenIds.has(idKey)) continue;
    const rowAcc = String(
      item.settlementAccountCode ?? item.orgSettlementAccount ?? item.settlementAccount ?? ''
    ).replace(/\\D/g, '');
    if (targetAccDigits && rowAcc && rowAcc.length >= 20 && rowAcc !== targetAccDigits) {
      continue;
    }
    if (idKey) seenIds.add(idKey);
    filteredRows.push(item);
  }

  return {
    rows: filteredRows.length > 0 ? filteredRows : rowsOut,
  };
}

// Fetches 1st '+' (GET BudgetRegistery/Get/{id}) AND 2nd '+' (POST BudgetRegistery/GetTable)
// to pull exact per-kindergarten 12-month sums without manual copying or UI column-shift bugs!
async function pageFetchBudgetRegisteryDetailsBatch(rowsBatch) {
  const findJwt = (storage) => {
    try {
      for (const k of Object.keys(storage)) {
        const v = storage.getItem(k) || '';
        if (v.startsWith('eyJ') && v.split('.').length === 3) return v;
        if (v.includes('eyJ')) {
          const m = v.match(/eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+/);
          if (m) return m[0];
        }
      }
    } catch {}
    return '';
  };
  const hdrs = { 'Content-Type': 'application/json', Accept: 'application/json', 'lang-code': 'uz_latn' };
  const jwt = findJwt(localStorage) || findJwt(sessionStorage);
  if (jwt) hdrs.Authorization = 'Bearer ' + jwt;

  const tryGet = async (url) => {
    try {
      const r = await fetch(url, { method: 'GET', credentials: 'include', headers: hdrs });
      if (!r.ok) return null;
      return await r.json();
    } catch {
      return null;
    }
  };

  const tryPost = async (url, body) => {
    try {
      const r = await fetch(url, {
        method: 'POST',
        credentials: 'include',
        headers: hdrs,
        body: JSON.stringify(body),
      });
      if (!r.ok) return null;
      return await r.json();
    } catch {
      return null;
    }
  };

  const out = [];
  const enteredIds = [];

  for (const row of rowsBatch) {
    if (!row || typeof row !== 'object') continue;
    let detail = null;
    const orgTables = {};
    const regId = row.id;

    if (regId) {
      detail = await tryGet('https://uzasbo.uz/api/fin/BudgetRegistery/Get/' + regId);
      const tables =
        (detail && Array.isArray(detail.tables) && detail.tables) ||
        (detail && detail.data && Array.isArray(detail.data.tables) && detail.data.tables) ||
        [];

      const codes = new Set();
      for (const t of tables) {
        if (!t || typeof t !== 'object') continue;
        const rawCode = String(t.itemOfExpenseCode ?? t.expenseCode ?? t.code ?? '').replace(/\\D/g, '');
        if (rawCode.length === 7 && !rawCode.endsWith('0000')) {
          codes.add(rawCode);
        }
      }

      for (const code of codes) {
        const orgRes = await tryPost('https://uzasbo.uz/api/fin/BudgetRegistery/GetTable', {
          ownerId: regId,
          code,
        });
        if (orgRes) {
          orgTables[code] = orgRes;
        }
      }
    }

    const candidates = [
      row.treasBudgetId,
      row.asboTreasBudgetId,
      row.treasId,
      detail && detail.treasBudgetId,
      detail && detail.asboTreasBudgetId,
      detail && detail.treasId,
    ];
    for (const c of candidates) {
      const clean = String(c ?? '').replace(/\\D/g, '');
      if (clean && clean !== '0' && clean.length >= 5) {
        enteredIds.push(clean);
      }
    }

    out.push(Object.assign({}, row, { detail, orgTables }));
  }

  return { rows: out, enteredIds };
}

async function pageFetchMarkazPaymentRegistry(params) {
  const findJwt = (storage) => {
    try {
      for (const k of Object.keys(storage)) {
        const v = storage.getItem(k) || '';
        if (v.startsWith('eyJ') && v.split('.').length === 3) return v;
        if (v.includes('eyJ')) {
          const m = v.match(/eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+/);
          if (m) return m[0];
        }
      }
    } catch {}
    return '';
  };
  const hdrs = { 'Content-Type': 'application/json', Accept: 'application/json' };
  const jwt = findJwt(localStorage) || findJwt(sessionStorage);
  if (jwt) hdrs.Authorization = 'Bearer ' + jwt;

  const paymentRegistry = [];
  for (let page = 1; page <= 20; page++) {
    const r = await fetch('https://uzasbo.uz/api/fin/PaymentRegistry/GetList', {
      method: 'POST',
      credentials: 'include',
      headers: hdrs,
      body: JSON.stringify({
        page,
        pageSize: 200,
        search: '',
        sortBy: '',
        total: 0,
        startDate: '01.01.' + params.year,
        endDate: params.endOfMonthUz,
        orderType: 'asc',
        requestReceivingCashId: null,
        orgSettlementAccountId: params.accountId,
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
      }),
    });
    if (!r.ok) break;
    const pr = await r.json();
    const rows = (pr && (pr.rows || pr.data)) || [];
    if (!rows.length) break;
    paymentRegistry.push(...rows);
    if (rows.length < 200) break;
  }
  return paymentRegistry;
}

// =========================================================================
// BACKGROUND JOB ORCHESTRATORS (Survive popup close & tab switches!)
// =========================================================================
async function runMtt32Job(job) {
  const startedAt = Date.now();
  await setJobState({
    status: 'running',
    mode: 'mtt32',
    percent: 2,
    step: 'UzASBO oynasi tekshirilmoqda...',
    detail: 'Boshqa sahifaga o‘tsangiz ham yuklash to‘xtamaydi',
    startedAt,
  });

  const tab = await findUzasboTab(job.tabId);
  await setJobState({
    status: 'running',
    mode: 'mtt32',
    percent: 5,
    step: '32 ta bog‘cha ro‘yxati olinmoqda (GetAuthInfo)...',
    detail: job.monthName + ' ' + job.year,
    startedAt,
  });

  const disc = await execInTab(tab.id, pageDiscoverMttOrgs, [DEFAULTS.bogchalar]);
  if (!disc || disc.error || !Array.isArray(disc.targets) || disc.targets.length === 0) {
    throw new Error((disc && disc.error) || '32 ta MTT topilmadi. Bog‘chalar loginida ekaningizni tekshiring.');
  }

  const targets = disc.targets;
  const result = {
    type: 'uzasbo_32_mtt_bundle',
    exportedAt: new Date().toISOString(),
    year: job.year,
    endDate: job.endOfMonthUz,
    targetMonth: job.targetMonth,
    mttCount: targets.length,
    kindergartens: {},
    sorovnomaLists: {},
    sorovnomaFiles: [],
  };

  let totalPayRows = 0;
  for (let i = 0; i < targets.length; i++) {
    if (cancelRequested) {
      await setJobState({
        status: 'cancelled',
        mode: 'mtt32',
        percent: Math.round((i / targets.length) * 100),
        step: 'Yuklash bekor qilindi',
        detail: i + ' / ' + targets.length + ' ta bog‘chada to‘xtatildi',
        startedAt,
        finishedAt: Date.now(),
      });
      return;
    }

    const org = targets[i];
    const pct = 6 + Math.round(((i + 0.2) / targets.length) * 86);
    await setJobState({
      status: 'running',
      mode: 'mtt32',
      percent: pct,
      step: '[' + (i + 1) + '/' + targets.length + '] ' + org.num + '-MTT yuklanmoqda...',
      detail: 'To‘lov: ' + totalPayRows + ' · So‘rovnoma: ' + result.sorovnomaFiles.length,
      startedAt,
    });

    const data = await execInTab(tab.id, pageFetchSingleMtt, [{
      userId: disc.userId,
      org,
      year: job.year,
      endOfMonthUz: job.endOfMonthUz,
      targetMonth: job.targetMonth,
      monthName: job.monthName,
      includeSorovnoma: job.includeSorovnoma,
    }]);

    if (data) {
      result.kindergartens[String(org.num)] = data.rows || [];
      result.sorovnomaLists[String(org.num)] = data.rqRows || [];
      if (Array.isArray(data.sorovnomaFiles)) {
        result.sorovnomaFiles.push(...data.sorovnomaFiles);
      }
      totalPayRows += (data.rows || []).length;
    }

    const donePct = 6 + Math.round(((i + 1) / targets.length) * 86);
    await setJobState({
      status: 'running',
      mode: 'mtt32',
      percent: donePct,
      step: '[' + (i + 1) + '/' + targets.length + '] ' + org.num + '-MTT tayyor',
      detail: 'To‘lov: ' + totalPayRows + ' · So‘rovnoma: ' + result.sorovnomaFiles.length,
      startedAt,
    });
    await sleep(120);
  }

  await setJobState({
    status: 'running',
    mode: 'mtt32',
    percent: 95,
    step: 'Fayl sinxron papkaga saqlanmoqda...',
    detail: targets.length + ' ta MTT · To‘lov: ' + totalPayRows + ' · So‘rovnoma: ' + result.sorovnomaFiles.length,
    startedAt,
  });

  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const jsonName = 'uzasbo_32_mtt_' + job.year + '_' + job.monthName + '_' + stamp + '.json';
  const savedPath = await saveFileFromBackground(jsonName, {
    textContent: JSON.stringify(result, null, 2),
    mimeType: 'application/json;charset=utf-8',
  });

  await setJobState({
    status: 'done',
    mode: 'mtt32',
    percent: 100,
    step: 'Tayyor! 32 ta MTT yuklandi',
    detail: '✓ ' + savedPath + '\\nMTT: ' + targets.length + ' | To‘lov: ' + totalPayRows + ' | So‘rovnoma: ' + result.sorovnomaFiles.length,
    startedAt,
    finishedAt: Date.now(),
  });
}

async function runMarkazJob(job) {
  const startedAt = Date.now();
  await setJobState({
    status: 'running',
    mode: 'markaz',
    percent: 2,
    step: 'UzASBO oynasi tekshirilmoqda...',
    detail: 'Boshqa sahifaga o‘tsangiz ham yuklash to‘xtamaydi',
    startedAt,
  });

  const tab = await findUzasboTab(job.tabId);
  await setJobState({
    status: 'running',
    mode: 'markaz',
    percent: 6,
    step: 'Markaz hisob raqamlari aniqlanmoqda...',
    detail: job.todayUz,
    startedAt,
  });

  const resolved = await execInTab(tab.id, pageResolveMarkazTargets, [{
    accountGroups: DEFAULTS.accountGroups,
    fallbackAccountCode: DEFAULTS.fallbackMarkazAcc,
    fallbackAccountId: DEFAULTS.fallbackMarkazId,
  }]);
  if (!resolved || resolved.error || !Array.isArray(resolved.targets) || resolved.targets.length === 0) {
    throw new Error((resolved && resolved.error) || 'Markaz hisob raqamlari topilmadi.');
  }

  const targets = resolved.targets;
  const savedLines = [];
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');

  for (let gIdx = 0; gIdx < targets.length; gIdx++) {
    if (cancelRequested) {
      await setJobState({
        status: 'cancelled',
        mode: 'markaz',
        percent: Math.round((gIdx / targets.length) * 100),
        step: 'Yuklash bekor qilindi',
        detail: savedLines.join('\\n') || 'To‘xtatildi',
        startedAt,
        finishedAt: Date.now(),
      });
      return;
    }

    const t = targets[gIdx];
    const basePct = 10 + Math.round((gIdx / targets.length) * 85);
    const spanPct = Math.max(15, Math.round(85 / targets.length));

    await setJobState({
      status: 'running',
      mode: 'markaz',
      percent: basePct + Math.round(spanPct * 0.1),
      step: t.name + ' (' + t.suffix + '): Forma №2 va smetalar ro‘yxati...',
      detail: 'Hisob raqam ' + (gIdx + 1) + ' / ' + targets.length,
      startedAt,
    });

    const f2AndList = await execInTab(tab.id, pageFetchMarkazForma2AndList, [{
      year: job.year,
      todayUz: job.todayUz,
      downloadForma2Excel: job.downloadForma2Excel,
      target: t,
    }]);

    const forma2 = f2AndList ? f2AndList.forma2 : null;
    const forma2ExcelBase64 = f2AndList ? f2AndList.forma2ExcelBase64 : null;
    const treasHeaders = (f2AndList && f2AndList.treasHeaders) || [];
    const f2Count = forma2 && Array.isArray(forma2.rows) ? forma2.rows.length : 0;

    // Fetch TreasBudget details in batches of 5 so progress bar glides smoothly!
    const treasBudgets = [];
    const batchSize = 5;
    for (let i = 0; i < treasHeaders.length; i += batchSize) {
      if (cancelRequested) break;
      const chunk = treasHeaders.slice(i, i + batchSize);
      const batchPct = basePct + Math.round(spanPct * (0.2 + 0.5 * (i / Math.max(1, treasHeaders.length))));
      await setJobState({
        status: 'running',
        mode: 'markaz',
        percent: batchPct,
        step: t.name + ' (' + t.suffix + '): G‘azna smetalari (' + Math.min(i + batchSize, treasHeaders.length) + '/' + treasHeaders.length + ')...',
        detail: 'Forma №2: ' + f2Count + ' qator',
        startedAt,
      });
      const resBatch = await execInTab(tab.id, pageFetchTreasDetailsBatch, [chunk]);
      if (Array.isArray(resBatch)) treasBudgets.push(...resBatch);
    }

    if (cancelRequested) continue;

    await setJobState({
      status: 'running',
      mode: 'markaz',
      percent: basePct + Math.round(spanPct * 0.56),
      step: t.name + ' (' + t.suffix + '): Smetalar reestri ro‘yxati olinmoqda...',
      detail: 'F2: ' + f2Count + ' · G‘azna: ' + treasBudgets.length,
      startedAt,
    });
    const regListRes = await execInTab(tab.id, pageFetchMarkazBudgetRegistery, [{
      year: job.year,
      target: t,
    }]);
    const regHeaders = (regListRes && Array.isArray(regListRes.rows)) ? regListRes.rows : [];
    const budgetRegistery = [];
    const enteredIdsSet = new Set();

    // Fetch 1st '+' (Get/{id}) and 2nd '+' (GetTable -> per-MTT 12 months) in batches of 4
    const regBatchSize = 4;
    for (let rIdx = 0; rIdx < regHeaders.length; rIdx += regBatchSize) {
      if (cancelRequested) break;
      const regChunk = regHeaders.slice(rIdx, rIdx + regBatchSize);
      const regPct = basePct + Math.round(spanPct * (0.58 + 0.22 * (rIdx / Math.max(1, regHeaders.length))));
      await setJobState({
        status: 'running',
        mode: 'markaz',
        percent: regPct,
        step:
          t.name +
          ' (' +
          t.suffix +
          '): Smetalar reestri + MTT kesimi (' +
          Math.min(rIdx + regBatchSize, regHeaders.length) +
          '/' +
          regHeaders.length +
          ')...',
        detail: 'F2: ' + f2Count + ' · G‘azna: ' + treasBudgets.length,
        startedAt,
      });
      const detRes = await execInTab(tab.id, pageFetchBudgetRegisteryDetailsBatch, [regChunk]);
      if (detRes && Array.isArray(detRes.rows)) {
        budgetRegistery.push(...detRes.rows);
      }
      if (detRes && Array.isArray(detRes.enteredIds)) {
        for (const eid of detRes.enteredIds) enteredIdsSet.add(eid);
      }
    }
    const enteredTreasBudgetIds = Array.from(enteredIdsSet);

    if (cancelRequested) continue;

    let paymentRegistry = [];
    if (job.includePaymentRegistry) {
      await setJobState({
        status: 'running',
        mode: 'markaz',
        percent: basePct + Math.round(spanPct * 0.82),
        step: t.name + ' (' + t.suffix + '): To‘lovlar reestri yuklanmoqda...',
        detail: 'F2: ' + f2Count + ' · G‘azna: ' + treasBudgets.length + ' · Reestr: ' + enteredTreasBudgetIds.length,
        startedAt,
      });
      const pr = await execInTab(tab.id, pageFetchMarkazPaymentRegistry, [{
        year: job.year,
        endOfMonthUz: job.endOfMonthUz,
        accountId: t.accountId,
      }]);
      if (Array.isArray(pr)) paymentRegistry = pr;
    }

    if (f2Count === 0 && treasBudgets.length === 0 && paymentRegistry.length === 0) continue;

    await setJobState({
      status: 'running',
      mode: 'markaz',
      percent: basePct + Math.round(spanPct * 0.92),
      step: t.name + ' (' + t.suffix + '): Papkaga saqlanmoqda...',
      detail: 'F2: ' + f2Count + ' · G‘azna: ' + treasBudgets.length + ' · Reestr: ' + enteredTreasBudgetIds.length + ' · To‘lov: ' + paymentRegistry.length,
      startedAt,
    });

    const bundle = {
      type: 'uzasbo_markaz_bundle',
      exportedAt: new Date().toISOString(),
      year: job.year,
      endDate: job.todayUz,
      groupName: t.name,
      settlementAccountCode: t.accountCode,
      orgSettlementAccountId: t.accountId,
      forma2,
      treasBudgets,
      budgetRegistery,
      enteredTreasBudgetIds,
      paymentRegistry,
    };

    const jsonName = 'uzasbo_markaz_' + t.suffix + '_' + job.year + '_' + stamp + '.json';
    const savedPath = await saveFileFromBackground(jsonName, {
      textContent: JSON.stringify(bundle, null, 2),
      mimeType: 'application/json;charset=utf-8',
    });
    savedLines.push(
      '✓ ' + savedPath + ' (F2:' + f2Count + ', G‘azna:' + treasBudgets.length + ', Reestr:' + enteredTreasBudgetIds.length + ', To‘lov:' + paymentRegistry.length + ')'
    );

    if (forma2ExcelBase64) {
      const xlsmName = 'uzasbo_forma2_' + t.suffix + '_' + job.year + '_' + stamp + '.xlsm';
      await saveFileFromBackground(xlsmName, {
        base64: forma2ExcelBase64,
        mimeType: 'application/vnd.ms-excel.sheet.macroEnabled.12',
      });
    }
  }

  if (savedLines.length === 0) {
    throw new Error('Markaz ma’lumotlari topilmadi. Markaz akkaunti bilan kirganingizni tekshiring.');
  }

  await setJobState({
    status: 'done',
    mode: 'markaz',
    percent: 100,
    step: 'Tayyor! Markaz ma’lumotlari saqlandi',
    detail: savedLines.join('\\n'),
    startedAt,
    finishedAt: Date.now(),
  });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message) return;

  if (message.type === 'MMTB_CANCEL_JOB') {
    cancelRequested = true;
    sendResponse({ ok: true });
    return;
  }

  if (message.type === 'MMTB_START_JOB') {
    if (activeJobRunning) {
      sendResponse({ ok: false, error: 'Yuklash jarayoni allaqachon ketmoqda.' });
      return;
    }
    activeJobRunning = true;
    cancelRequested = false;
    sendResponse({ ok: true });

    (async () => {
      try {
        if (message.mode === 'markaz') {
          await runMarkazJob(message.job);
        } else {
          await runMtt32Job(message.job);
        }
      } catch (err) {
        await setJobState({
          status: 'error',
          mode: message.mode || 'mtt32',
          percent: 0,
          step: 'Xatolik yuz berdi',
          detail: String(err && err.message ? err.message : err),
          finishedAt: Date.now(),
        });
      } finally {
        activeJobRunning = false;
        cancelRequested = false;
      }
    })();
    return;
  }

  if (message.type === 'MMTB_SAVE_TO_FOLDER') {
    (async () => {
      try {
        const savedPath = await saveFileFromBackground(message.fileName, message);
        sendResponse({ ok: true, savedPath });
      } catch (err) {
        sendResponse({ ok: false, error: String(err && err.message ? err.message : err) });
      }
    })();
    return true;
  }
});
`;

  // Dedicated folder picker page (for fallback use when local server is not running)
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
    .top { background: #0f766e; color: #fff; padding: 18px 20px; }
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
    .msg { padding: 10px 12px; border-radius: 8px; font-size: 12px; display: none; }
    .msg.ok { display: block; background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; }
    .msg.err { display: block; background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
    .note { font-size: 11.5px; color: #64748b; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <div class="top">
      <h1>Saqlash papkasini tanlang (D: disk yoki istalgan joy)</h1>
      <p>Mahalliy MMTB server yoniq bo‘lsa fayllar avtomatik .env dagi MMTB_SYNC_DIR papkasiga tushadi</p>
    </div>
    <div class="body">
      <div class="current">
        Zaxira papka: <strong id="currentLabel">Downloads/${safeFolder} (standart)</strong>
      </div>
      <button id="btnPick" class="btn btn-primary" type="button">
        Kompyuterdan papka tanlash (masalan: D:\\MMTB_UzASBO_Sync)
      </button>
      <button id="btnReset" class="btn btn-secondary" type="button">
        Standart Downloads/${safeFolder} ga qaytarish
      </button>
      <div id="msgBox" class="msg"></div>
      <p class="note">
        Kompyuteringizda MMTB Smeta serveri (<b>localhost:3000</b>) ishlab turganda, kengaytma qo‘shimcha ruxsat so‘ramasdan to‘g‘ridan-to‘g‘ri <b>.env</b> da ko‘rsatilgan <b>MMTB_SYNC_DIR</b> papkasiga yozadi.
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
  const DEFAULTS = globalThis.MMTB_EXT_DEFAULTS;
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
        showMsg('err', 'Papkaga yozishga ruxsat berilmadi.');
        return;
      }
      await window.MMTB_FS.saveDirectoryHandle(handle);
      await refreshLabel();
      showMsg('ok', 'Tayyor! «' + handle.name + '» papkasi saqlandi.');
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      showMsg('err', 'Xatolik: ' + (err && err.message ? err.message : String(err)));
    }
  });

  btnReset.addEventListener('click', async () => {
    await window.MMTB_FS.clearDirectoryHandle();
    await refreshLabel();
    showMsg('ok', 'Standart Downloads/' + DEFAULTS.syncFolderName + ' papkasiga qaytarildi.');
  });

  refreshLabel();
})();
`;

  // ULTRA-CLEAN 2-BUTTON POPUP WITH LIVE ANIMATED PROGRESS BAR!
  const popupHtml = `<!doctype html>
<html lang="uz">
<head>
  <meta charset="UTF-8" />
  <title>MMTB UzASBO</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      width: 355px;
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
      padding: 12px 14px;
      border-radius: 10px;
      border: none;
      text-align: left;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 2px;
      transition: transform .08s, opacity .15s;
    }
    .action-btn:active { transform: scale(.99); }
    .action-btn:disabled { opacity: .5; cursor: not-allowed; }
    .action-btn .title { font-size: 13.5px; font-weight: 700; }
    .action-btn .desc { font-size: 11px; opacity: .88; }
    .btn-markaz { background: #0f766e; color: #fff; }
    .btn-markaz:hover:not(:disabled) { background: #115e59; }
    .btn-mtt { background: #0f172a; color: #fff; }
    .btn-mtt:hover:not(:disabled) { background: #1e293b; }

    .progress-card {
      background: #fff;
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .progress-card.done { border-color: #6ee7b7; background: #ecfdf5; }
    .progress-card.error { border-color: #fca5a5; background: #fef2f2; }
    .progress-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .progress-step {
      font-size: 12px;
      font-weight: 700;
      color: #0f172a;
      line-height: 1.3;
    }
    .progress-card.done .progress-step { color: #065f46; }
    .progress-card.error .progress-step { color: #991b1b; }
    .progress-pct {
      font-family: ui-monospace, Menlo, monospace;
      font-size: 11.5px;
      font-weight: 700;
      color: #0f766e;
      background: #f0fdfa;
      border: 1px solid #99f6e4;
      padding: 2px 7px;
      border-radius: 6px;
      flex-shrink: 0;
    }
    .progress-card.done .progress-pct { color: #065f46; background: #d1fae5; border-color: #6ee7b7; }
    .progress-card.error .progress-pct { color: #991b1b; background: #fee2e2; border-color: #fca5a5; }
    .bar-track {
      width: 100%;
      height: 8px;
      background: #e2e8f0;
      border-radius: 999px;
      overflow: hidden;
    }
    .bar-fill {
      height: 100%;
      width: 0%;
      background: linear-gradient(90deg, #0d9488, #0f766e);
      border-radius: 999px;
      transition: width .25s ease;
    }
    .progress-card.done .bar-fill { background: #059669; }
    .progress-card.error .bar-fill { background: #dc2626; }
    .progress-detail {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 10.5px;
      color: #334155;
      white-space: pre-wrap;
      word-break: break-word;
      max-height: 92px;
      overflow-y: auto;
      line-height: 1.4;
    }
    .progress-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .bg-hint { font-size: 10.5px; color: #64748b; }
    .cancel-btn {
      padding: 4px 9px;
      font-size: 10.5px;
      font-weight: 600;
      color: #b91c1c;
      background: #fef2f2;
      border: 1px solid #fecaca;
      border-radius: 6px;
      cursor: pointer;
    }
    .cancel-btn:hover { background: #fee2e2; }

    .folder-bar {
      background: #fff;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 8px 11px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .folder-info { min-width: 0; }
    .folder-label { font-size: 10px; color: #64748b; }
    .folder-name {
      font-size: 11px;
      font-weight: 600;
      font-family: ui-monospace, Menlo, monospace;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .folder-ok { color: #047857; }
    .folder-btn {
      padding: 5px 8px;
      font-size: 10.5px;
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
    <span class="badge">v${EXTENSION_VERSION.slice(0, 3)}</span>
  </div>

  <div class="body">
    <button id="btnMarkaz" class="action-btn btn-markaz" type="button">
      <span class="title">1. Markazni yuklash</span>
      <span class="desc">Forma №2 + G‘azna + Smetalar reestri + To‘lovlar</span>
    </button>

    <button id="btnMtt32" class="action-btn btn-mtt" type="button">
      <span class="title">2. 32 ta MTT ni yuklash</span>
      <span class="desc">To‘lov hujjatlari + joriy oy so‘rovnomalari</span>
    </button>

    <div id="progressCard" class="progress-card">
      <div class="progress-top">
        <div id="progressStep" class="progress-step">Tayyor — kerakli tugmani bosing</div>
        <span id="progressPct" class="progress-pct">0%</span>
      </div>
      <div class="bar-track">
        <div id="progressFill" class="bar-fill"></div>
      </div>
      <div id="progressDetail" class="progress-detail">Yuklash orqa fonda ishlaydi — boshqa sahifaga o‘tsangiz ham to‘xtamaydi.</div>
      <div id="progressFoot" class="progress-foot" style="display:none;">
        <span class="bg-hint">Boshqa tabga o‘tishingiz mumkin (fon rejimida)</span>
        <button id="btnCancel" class="cancel-btn" type="button">Bekor qilish</button>
      </div>
    </div>

    <div class="folder-bar">
      <div class="folder-info">
        <div class="folder-label">Saqlash papkasi</div>
        <div class="folder-name" id="folderDisplay">Tekshirilmoqda...</div>
      </div>
      <button id="btnChooseFolder" class="folder-btn" type="button">Papkani tanlash (D:\\)</button>
    </div>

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

  const popupJs = `// MMTB UzASBO Avto-Yuklovchi v${EXTENSION_VERSION} — Live Progress Bar Popup Controller
(() => {
  const DEFAULTS = globalThis.MMTB_EXT_DEFAULTS;
  const $ = (id) => document.getElementById(id);

  const btnMarkaz = $('btnMarkaz');
  const btnMtt32 = $('btnMtt32');
  const btnCancel = $('btnCancel');
  const btnChooseFolder = $('btnChooseFolder');
  const folderDisplay = $('folderDisplay');
  const autoPeriodBadge = $('autoPeriodBadge');
  const progressCard = $('progressCard');
  const progressStep = $('progressStep');
  const progressPct = $('progressPct');
  const progressFill = $('progressFill');
  const progressDetail = $('progressDetail');
  const progressFoot = $('progressFoot');
  const monthSelect = $('monthSelect');
  const yearOverride = $('yearOverride');
  const chkF2Excel = $('chkF2Excel');
  const chkPayReg = $('chkPayReg');
  const chkSorovnoma = $('chkSorovnoma');

  let currentJobStatus = 'idle';

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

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

  function renderJobState(state) {
    if (!state) return;
    currentJobStatus = state.status || 'idle';
    const pct = Math.max(0, Math.min(100, Math.round(Number(state.percent) || 0)));
    progressCard.className = 'progress-card' + (state.status === 'done' ? ' done' : state.status === 'error' ? ' error' : '');
    progressStep.textContent = state.step || 'Tayyor — kerakli tugmani bosing';
    progressPct.textContent = pct + '%';
    progressFill.style.width = pct + '%';
    progressDetail.textContent = state.detail || '';

    const isRunning = state.status === 'running';
    btnMarkaz.disabled = isRunning;
    btnMtt32.disabled = isRunning;
    progressFoot.style.display = isRunning ? 'flex' : 'none';
  }

  async function checkServerAndAutoUpdate() {
    let directReady = false;
    if (DEFAULTS.serverUrl) {
      try {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 1800) : null;
        const headers = {};
        if (DEFAULTS.dropToken) headers['X-MMTB-Ext-Token'] = DEFAULTS.dropToken;
        const resp = await fetch(DEFAULTS.serverUrl + '/api/extension/version', {
          cache: 'no-store',
          headers,
          signal: ctrl ? ctrl.signal : undefined,
        });
        if (timer) clearTimeout(timer);
        if (resp.ok) {
          const info = await resp.json();
          if (info && info.directSyncReady && info.syncDir) {
            directReady = true;
            folderDisplay.textContent = info.syncDir + ' (Avto-server ✓)';
            folderDisplay.className = 'folder-name folder-ok';
            btnChooseFolder.style.display = 'none';
          }
          if (
            currentJobStatus !== 'running' &&
            DEFAULTS.buildId &&
            info &&
            info.buildId &&
            info.buildId !== DEFAULTS.buildId &&
            chrome &&
            chrome.runtime &&
            typeof chrome.runtime.reload === 'function'
          ) {
            renderJobState({
              status: 'running',
              percent: 100,
              step: 'Yangi kengaytma versiyasi (' + (info.version || 'yangi') + ') yuklanmoqda...',
              detail: 'Bir soniyada avtomatik yangilanadi',
            });
            setTimeout(() => {
              try { chrome.runtime.reload(); } catch {}
            }, 350);
            return;
          }
        }
      } catch {
        // Server offline -> fallback label below
      }
    }

    if (!directReady) {
      btnChooseFolder.style.display = '';
      folderDisplay.className = 'folder-name';
      folderDisplay.textContent = 'Downloads/' + DEFAULTS.syncFolderName;
    }
  }

  function startJob(mode) {
    const prefs = saveOptionalPrefs();
    const p = getAutoPeriod();
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tabId = tabs && tabs[0] ? tabs[0].id : null;
      chrome.runtime.sendMessage(
        {
          type: 'MMTB_START_JOB',
          mode,
          job: {
            tabId,
            year: p.year,
            todayUz: p.todayUz,
            endOfMonthUz: p.endOfMonthUz,
            targetMonth: p.targetMonth,
            monthName: p.monthName,
            includeSorovnoma: prefs.includeSorovnoma,
            includePaymentRegistry: prefs.includePaymentRegistry,
            downloadForma2Excel: prefs.downloadForma2Excel,
          },
        },
        (resp) => {
          if (chrome.runtime.lastError) {
            renderJobState({
              status: 'error',
              percent: 0,
              step: 'Fon xizmatiga ulanib bo‘lmadi',
              detail: chrome.runtime.lastError.message,
            });
            return;
          }
          if (resp && !resp.ok && resp.error) {
            renderJobState({
              status: 'error',
              percent: 0,
              step: 'Boshlab bo‘lmadi',
              detail: resp.error,
            });
          }
        }
      );
    });
  }

  btnMarkaz.addEventListener('click', () => startJob('markaz'));
  btnMtt32.addEventListener('click', () => startJob('mtt32'));
  btnCancel.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'MMTB_CANCEL_JOB' });
  });
  btnChooseFolder.addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('folder.html') });
  });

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
      chrome.storage.local.get(['mmtbExtPrefsV2', 'mmtbJobState'], (res) => {
        applyState((res && res.mmtbExtPrefsV2) || {});
        if (res && res.mmtbJobState) {
          renderJobState(res.mmtbJobState);
        }
        checkServerAndAutoUpdate();
      });

      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes.mmtbJobState && changes.mmtbJobState.newValue) {
          renderJobState(changes.mmtbJobState.newValue);
        }
      });
    } else {
      applyState({});
      checkServerAndAutoUpdate();
    }

    [monthSelect, yearOverride, chkF2Excel, chkPayReg, chkSorovnoma].forEach((el) => {
      el.addEventListener('change', saveOptionalPrefs);
      el.addEventListener('input', saveOptionalPrefs);
    });
  }

  initUI();
})();
`;

  const readmeTxt = `MMTB UzASBO AVTO-YUKLOVCHI v${EXTENSION_VERSION} — FON REJIMIDA + JONLI PROGRESS BAR
=============================================================================

YANGILIKLAR (v${EXTENSION_VERSION}):
- Boshqa sahifaga (tabga) o'tsangiz yoki popupni yopsangiz ham yuklash TO'XTAMAYDI!
  Barcha jarayon background.js (Service Worker) da ishlaydi va M belgisida foiz (%) ko'rinib turadi.
- Qaysi bog'cha (1/32 ... 32/32) yoki Markaz hisob raqami yuklanayotgani jonli progress bar bilan ko'rinadi.
- 32 ta MTT uchun barcha UzASBO API lari (GetAuthInfo, SetOrganization, PaymentOrder, RequestReceivingCash) to'g'rilandi.
- Mahalliy MMTB server (localhost:3000) orqali ruxsat so'ramasdan to'g'ridan-to'g'ri D:\\MMTB_UzASBO_Sync ga saqlaydi.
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
