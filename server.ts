import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { type AuthTokenPayload, MmtbAuthAndDataService } from './server/authCore.ts';
import {
  ensureLocalSyncFolder,
  getDefaultLocalSyncDir,
  listLocalSyncFolder,
  normalizeConfiguredSyncDir,
  readLocalSyncFile,
  verifyExtensionDropToken,
  writeLocalSyncFile,
} from './server/syncFolder.ts';

interface AuthedRequest extends Request {
  auth?: AuthTokenPayload;
}

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.join(DATA_DIR, 'mmtb-server-state.json');

const authService = new MmtbAuthAndDataService({
  storePath: STORE_PATH,
});
let configuredSyncDir = normalizeConfiguredSyncDir(
  process.env.MMTB_SYNC_DIR || getDefaultLocalSyncDir()
);

function requireAuth(allowedRoles: Array<'economist' | 'accountant'>) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const payload = authService.verifyBearerHeader(req.header('authorization'));
    if (!payload) {
      res.status(401).json({ error: 'Kirish muddati tugagan yoki ruxsat yo‘q. Qayta kiring.' });
      return;
    }
    if (!allowedRoles.includes(payload.role)) {
      res.status(403).json({ error: 'Ushbu bo‘lim faqat Iqtisodchi uchun ruxsat etilgan.' });
      return;
    }
    req.auth = payload;
    next();
  };
}

function getClientKey(req: Request): string {
  const fwd = req.header('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.ip || 'local';
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '30mb' }));

  // Public auth status (returns booleans + lastUpdatedAt metadata only, zero secrets)
  app.get('/api/auth/status', (_req, res) => {
    res.json(authService.getAuthStatus());
  });

  // Extension version & direct local drop-sync status (syncDir returned only when local token matches)
  app.options('/api/extension/version', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-MMTB-Ext-Token');
    res.sendStatus(204);
  });

  app.get('/api/extension/version', (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    const tokenOk = verifyExtensionDropToken(DATA_DIR, req.header('x-mmtb-ext-token'));
    const versionFile = path.resolve(process.cwd(), 'MMTB_UzASBO_Extension', 'version.json');
    let version = '2.2.0';
    let buildId = '';
    let updatedAt: string | null = null;
    try {
      if (fs.existsSync(versionFile)) {
        const parsed = JSON.parse(fs.readFileSync(versionFile, 'utf8'));
        version = String(parsed.version || version);
        buildId = String(parsed.buildId || '');
        updatedAt = parsed.updatedAt || null;
      }
    } catch {
      // ignore
    }
    res.json({
      version,
      buildId,
      updatedAt,
      directSyncReady: tokenOk,
      ...(tokenOk ? { syncDir: configuredSyncDir } : {}),
    });
  });

  // Local token-authenticated direct file drop from Chrome/Edge extension background worker into MMTB_SYNC_DIR
  app.options('/api/extension/drop-file', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-MMTB-Ext-Token');
    res.sendStatus(204);
  });

  app.post('/api/extension/drop-file', (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (!verifyExtensionDropToken(DATA_DIR, req.header('x-mmtb-ext-token'))) {
      res.status(403).json({ error: 'Kengaytma tokeni mos kelmadi.' });
      return;
    }
    const { fileName, textContent, base64 } = req.body || {};
    if (typeof fileName !== 'string' || !fileName.trim()) {
      res.status(400).json({ error: 'Fayl nomi ko‘rsatilmagan.' });
      return;
    }
    let buf: Buffer;
    if (typeof base64 === 'string' && base64.length > 0) {
      buf = Buffer.from(base64, 'base64');
    } else if (typeof textContent === 'string' && textContent.length > 0) {
      buf = Buffer.from(textContent, 'utf8');
    } else {
      res.status(400).json({ error: 'Fayl tarkibi bo‘sh.' });
      return;
    }
    const result = writeLocalSyncFile(configuredSyncDir, fileName.trim(), buf);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({
      ok: true,
      fileName: result.name,
      savedPath: result.savedPath,
      bytes: result.bytes,
    });
  });

  // One-time atomic first-run setup (locks immediately once claimed or when env secret is set)
  app.post('/api/auth/setup', (req, res) => {
    const { economistPasscode, accountantPasscode } = req.body || {};
    const result = authService.claimInitialSetup(economistPasscode, accountantPasscode);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({
      token: result.token,
      role: result.role,
      expiresAt: result.expiresAt,
    });
  });

  // Role-separated server-side login
  app.post('/api/auth/login', (req, res) => {
    const { role, passcode } = req.body || {};
    if (role !== 'economist' && role !== 'accountant') {
      res.status(400).json({ error: 'Noto‘g‘ri rol tanlandi.' });
      return;
    }
    const result = authService.login(role, passcode, getClientKey(req));
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({
      token: result.token,
      role: result.role,
      expiresAt: result.expiresAt,
    });
  });

  // Verify current session
  app.get('/api/auth/me', requireAuth(['economist', 'accountant']), (req: AuthedRequest, res) => {
    res.json({
      role: req.auth!.role,
      expiresAt: req.auth!.exp,
    });
  });

  // Economist-only: update accountant / economist passcodes
  app.post('/api/auth/change-passcodes', requireAuth(['economist']), (req, res) => {
    const { newAccountantPasscode, newEconomistPasscode } = req.body || {};
    const result = authService.updatePasscodes({
      newAccountantPasscode,
      newEconomistPasscode,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  // Accountant (and Economist): strictly Qoldiq-only projection + exact updatedAt timestamp
  app.get('/api/accountant/qoldiq', requireAuth(['accountant', 'economist']), (_req, res) => {
    res.json(authService.getAccountantQoldiq());
  });

  // Economist-only: publish sanitized Qoldiq-only snapshots for Accountant portal
  app.put('/api/economist/publish-qoldiq', requireAuth(['economist']), (req, res) => {
    const { activeYear, years, updatedAt } = req.body || {};
    if (typeof activeYear !== 'number' || !years || typeof years !== 'object') {
      res.status(400).json({ error: 'Noto‘g‘ri Qoldiq ma’lumot tuzilmasi.' });
      return;
    }
    const out = authService.publishAccountantQoldiq({
      activeYear,
      years,
      updatedAt: typeof updatedAt === 'string' ? updatedAt : undefined,
    });
    res.json(out);
  });

  // Economist-only: load full multi-year archive (Accountant gets HTTP 403!)
  app.get('/api/economist/archive', requireAuth(['economist']), (_req, res) => {
    res.json(authService.getEconomistArchive());
  });

  // Economist-only: save full multi-year archive (Accountant gets HTTP 403!)
  app.put('/api/economist/archive', requireAuth(['economist']), (req, res) => {
    const { archive, updatedAt } = req.body || {};
    if (!archive || typeof archive !== 'object') {
      res.status(400).json({ error: 'Noto‘g‘ri arxiv ma’lumoti.' });
      return;
    }
    const out = authService.saveEconomistArchive(
      archive,
      typeof updatedAt === 'string' ? updatedAt : undefined
    );
    res.json(out);
  });

  // Economist-only: Local PC Sync Folder Watcher API (for Chrome/Edge Extension auto-drop folder)
  app.get('/api/sync-folder/status', requireAuth(['economist']), (_req, res) => {
    try {
      res.json(listLocalSyncFolder(configuredSyncDir));
    } catch {
      res.status(500).json({ error: 'Sinxron papkani o‘qishda xatolik yuz berdi.' });
    }
  });

  app.post('/api/sync-folder/config', requireAuth(['economist']), (req, res) => {
    const { dirPath, createIfMissing } = req.body || {};
    if (typeof dirPath === 'string' && dirPath.trim().length > 0) {
      configuredSyncDir = normalizeConfiguredSyncDir(dirPath);
    }
    try {
      const status = createIfMissing
        ? ensureLocalSyncFolder(configuredSyncDir)
        : listLocalSyncFolder(configuredSyncDir);
      res.json(status);
    } catch {
      res.status(400).json({ error: 'Belgilangan papkani ochib yoki yaratib bo‘lmadi.' });
    }
  });

  app.get('/api/sync-folder/file/:name', requireAuth(['economist']), (req, res) => {
    const fileName = decodeURIComponent(String(req.params.name || ''));
    const result = readLocalSyncFile(configuredSyncDir, fileName);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('X-Sync-File-Name', encodeURIComponent(result.name));
    res.send(result.buffer);
  });

  // Mount Vite middleware in development, static dist/ in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MMTB Smeta server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
