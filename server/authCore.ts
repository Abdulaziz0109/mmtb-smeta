import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AccountantYearQoldiqSnapshot } from '../src/lib/accountantSnapshot';

export type ServerRole = 'economist' | 'accountant';

export interface AuthTokenPayload {
  role: ServerRole;
  iat: number;
  exp: number;
}

export interface PersistedServerState {
  version: 1;
  credentials: {
    economistHash: string | null;
    accountantHash: string | null;
    claimedAt: string | null;
  };
  publishedQoldiq: {
    activeYear: number;
    lastUpdatedAt: string | null;
    years: Record<number, AccountantYearQoldiqSnapshot>;
  };
  economistArchive: unknown | null;
  economistArchiveUpdatedAt: string | null;
}

const SCRYPT_KEYLEN = 64;

export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPasscodeHash(passcode: string, stored: string): boolean {
  if (!stored || !stored.startsWith('scrypt:')) return false;
  const parts = stored.split(':');
  if (parts.length !== 3) return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const expected = Buffer.from(hexHash, 'hex');
    const actual = crypto.scryptSync(passcode, salt, expected.length);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function verifyEnvPasscode(passcode: string, envSecret: string): boolean {
  const a = crypto.createHash('sha256').update(passcode, 'utf8').digest();
  const b = crypto.createHash('sha256').update(envSecret, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

export function signSessionToken(
  role: ServerRole,
  signingSecret: string,
  ttlMs = 12 * 60 * 60 * 1000
): { token: string; expiresAt: number } {
  const now = Date.now();
  const payload: AuthTokenPayload = {
    role,
    iat: now,
    exp: now + ttlMs,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', signingSecret)
    .update(payloadB64)
    .digest('base64url');
  return {
    token: `${payloadB64}.${sigB64}`,
    expiresAt: payload.exp,
  };
}

export function verifySessionToken(
  token: string,
  signingSecret: string
): AuthTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', signingSecret)
    .update(payloadB64)
    .digest('base64url');

  const a = Buffer.from(sigB64, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as Partial<AuthTokenPayload>;
    if (
      (parsed.role !== 'economist' && parsed.role !== 'accountant') ||
      typeof parsed.exp !== 'number' ||
      typeof parsed.iat !== 'number'
    ) {
      return null;
    }
    if (Date.now() >= parsed.exp) return null;
    return parsed as AuthTokenPayload;
  } catch {
    return null;
  }
}

export function createInitialServerState(): PersistedServerState {
  return {
    version: 1,
    credentials: {
      economistHash: null,
      accountantHash: null,
      claimedAt: null,
    },
    publishedQoldiq: {
      activeYear: 2026,
      lastUpdatedAt: null,
      years: {},
    },
    economistArchive: null,
    economistArchiveUpdatedAt: null,
  };
}

export class MmtbAuthAndDataService {
  private state: PersistedServerState;
  private readonly storePath: string | null;
  private readonly signingSecret: string;
  private readonly envProvider: () => { economist?: string; accountant?: string };
  private readonly loginAttempts = new Map<string, { count: number; resetAt: number }>();

  constructor(options?: {
    storePath?: string | null;
    signingSecret?: string;
    envProvider?: () => { economist?: string; accountant?: string };
  }) {
    this.storePath = options?.storePath === undefined ? null : options.storePath;
    this.signingSecret =
      options?.signingSecret ||
      process.env.SESSION_SECRET ||
      crypto.randomBytes(32).toString('hex');
    this.envProvider =
      options?.envProvider ||
      (() => ({
        economist: process.env.ECONOMIST_PASSCODE?.trim() || undefined,
        accountant: process.env.ACCOUNTANT_PASSCODE?.trim() || undefined,
      }));
    this.state = this.loadStateFromDisk();
  }

  private loadStateFromDisk(): PersistedServerState {
    if (!this.storePath) return createInitialServerState();
    try {
      if (fs.existsSync(this.storePath)) {
        const raw = fs.readFileSync(this.storePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PersistedServerState>;
        if (parsed && parsed.version === 1 && parsed.credentials && parsed.publishedQoldiq) {
          return {
            version: 1,
            credentials: {
              economistHash: parsed.credentials.economistHash ?? null,
              accountantHash: parsed.credentials.accountantHash ?? null,
              claimedAt: parsed.credentials.claimedAt ?? null,
            },
            publishedQoldiq: {
              activeYear: typeof parsed.publishedQoldiq.activeYear === 'number' ? parsed.publishedQoldiq.activeYear : 2026,
              lastUpdatedAt: parsed.publishedQoldiq.lastUpdatedAt ?? null,
              years: parsed.publishedQoldiq.years || {},
            },
            economistArchive: parsed.economistArchive ?? null,
            economistArchiveUpdatedAt: parsed.economistArchiveUpdatedAt ?? null,
          };
        }
      }
    } catch {
      // Fall back to fresh state if file is unreadable
    }
    return createInitialServerState();
  }

  private persistStateToDisk(): void {
    if (!this.storePath) return;
    try {
      const dir = path.dirname(this.storePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      }
      fs.writeFileSync(this.storePath, JSON.stringify(this.state), { mode: 0o600 });
    } catch {
      // Non-fatal in read-only containers; state remains in memory
    }
  }

  getAuthStatus() {
    const env = this.envProvider();
    const hasEconomist = Boolean(env.economist || this.state.credentials.economistHash);
    const hasAccountant = Boolean(env.accountant || this.state.credentials.accountantHash);
    return {
      setupRequired: !hasEconomist,
      accountantReady: hasAccountant,
      envEconomistConfigured: Boolean(env.economist),
      envAccountantConfigured: Boolean(env.accountant),
      lastUpdatedAt: this.state.publishedQoldiq.lastUpdatedAt,
      publishedYearsCount: Object.keys(this.state.publishedQoldiq.years).length,
    };
  }

  /**
   * One-time atomic first-run setup when ECONOMIST_PASSCODE is not configured in env
   * and no credentials have been claimed yet. Permanently locks once claimed.
   */
  claimInitialSetup(economistPasscode: string, accountantPasscode: string):
    | { ok: true; token: string; role: ServerRole; expiresAt: number }
    | { ok: false; status: number; error: string } {
    const env = this.envProvider();
    if (env.economist || this.state.credentials.economistHash) {
      return { ok: false, status: 409, error: 'Kirish parollari allaqachon o‘rnatilgan.' };
    }
    const eco = String(economistPasscode || '').trim();
    const acc = String(accountantPasscode || '').trim();
    if (eco.length < 6 || acc.length < 6) {
      return { ok: false, status: 400, error: 'Har ikkala parol kamida 6 ta belgidan iborat bo‘lishi kerak.' };
    }
    if (eco === acc) {
      return {
        ok: false,
        status: 400,
        error: 'Iqtisodchi va Buxgalter parollari bir xil bo‘lmasligi kerak.',
      };
    }

    this.state.credentials = {
      economistHash: hashPasscode(eco),
      accountantHash: hashPasscode(acc),
      claimedAt: new Date().toISOString(),
    };
    this.persistStateToDisk();

    const session = signSessionToken('economist', this.signingSecret);
    return { ok: true, role: 'economist', ...session };
  }

  login(role: ServerRole, passcode: string, clientKey = 'local'):
    | { ok: true; token: string; role: ServerRole; expiresAt: number }
    | { ok: false; status: number; error: string } {
    const now = Date.now();
    const attempt = this.loginAttempts.get(clientKey);
    if (attempt && attempt.resetAt > now && attempt.count >= 12) {
      return {
        ok: false,
        status: 429,
        error: 'Juda ko‘p noto‘g‘ri urinish. 5 daqiqadan so‘ng qayta urinib ko‘ring.',
      };
    }

    const input = String(passcode || '').trim();
    if (!input) {
      return { ok: false, status: 400, error: 'Parolni kiriting.' };
    }

    const env = this.envProvider();
    let verified = false;

    if (role === 'economist') {
      // Configured process.env passcode ALWAYS overrides any claimed fallback hash
      if (env.economist) {
        verified = verifyEnvPasscode(input, env.economist);
      } else if (this.state.credentials.economistHash) {
        verified = verifyPasscodeHash(input, this.state.credentials.economistHash);
      } else {
        return { ok: false, status: 409, error: 'Avval kirish parollarini sozlang.' };
      }
    } else {
      if (env.accountant) {
        verified = verifyEnvPasscode(input, env.accountant);
      } else if (this.state.credentials.accountantHash) {
        verified = verifyPasscodeHash(input, this.state.credentials.accountantHash);
      } else {
        return {
          ok: false,
          status: 403,
          error: 'Buxgalter paroli hali iqtisodchi tomonidan o‘rnatilmagan.',
        };
      }
    }

    if (!verified) {
      const nextCount = attempt && attempt.resetAt > now ? attempt.count + 1 : 1;
      this.loginAttempts.set(clientKey, { count: nextCount, resetAt: now + 5 * 60 * 1000 });
      return { ok: false, status: 401, error: 'Parol noto‘g‘ri. Qayta tekshirib kiriting.' };
    }

    this.loginAttempts.delete(clientKey);
    const session = signSessionToken(role, this.signingSecret);
    return { ok: true, role, ...session };
  }

  verifyBearerHeader(authHeader?: string | null): AuthTokenPayload | null {
    if (!authHeader || typeof authHeader !== 'string') return null;
    if (!authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice('Bearer '.length).trim();
    return verifySessionToken(token, this.signingSecret);
  }

  updatePasscodes(params: {
    newAccountantPasscode?: string;
    newEconomistPasscode?: string;
  }): { ok: true } | { ok: false; status: number; error: string } {
    const env = this.envProvider();
    const nextAcc = params.newAccountantPasscode?.trim();
    const nextEco = params.newEconomistPasscode?.trim();

    if (!nextAcc && !nextEco) {
      return { ok: false, status: 400, error: 'Kamida bitta yangi parol kiriting.' };
    }
    if (nextAcc && env.accountant) {
      return {
        ok: false,
        status: 400,
        error: 'ACCOUNTANT_PASSCODE server muhitida (Secrets) belgilangan — uni Secrets orqali o‘zgartiring.',
      };
    }
    if (nextEco && env.economist) {
      return {
        ok: false,
        status: 400,
        error: 'ECONOMIST_PASSCODE server muhitida (Secrets) belgilangan — uni Secrets orqali o‘zgartiring.',
      };
    }
    if ((nextAcc && nextAcc.length < 6) || (nextEco && nextEco.length < 6)) {
      return { ok: false, status: 400, error: 'Parol kamida 6 ta belgidan iborat bo‘lishi kerak.' };
    }
    if (nextAcc && nextEco && nextAcc === nextEco) {
      return { ok: false, status: 400, error: 'Iqtisodchi va Buxgalter parollari har xil bo‘lishi kerak.' };
    }

    if (nextAcc) {
      this.state.credentials.accountantHash = hashPasscode(nextAcc);
    }
    if (nextEco) {
      this.state.credentials.economistHash = hashPasscode(nextEco);
    }
    this.persistStateToDisk();
    return { ok: true };
  }

  publishAccountantQoldiq(payload: {
    activeYear: number;
    years: Record<number, AccountantYearQoldiqSnapshot>;
    updatedAt?: string;
  }) {
    const nowIso = payload.updatedAt || new Date().toISOString();
    this.state.publishedQoldiq = {
      activeYear: payload.activeYear,
      lastUpdatedAt: nowIso,
      years: payload.years,
    };
    this.persistStateToDisk();
    return {
      activeYear: this.state.publishedQoldiq.activeYear,
      lastUpdatedAt: this.state.publishedQoldiq.lastUpdatedAt,
      yearsCount: Object.keys(this.state.publishedQoldiq.years).length,
    };
  }

  getAccountantQoldiq() {
    return this.state.publishedQoldiq;
  }

  saveEconomistArchive(archive: unknown, updatedAt?: string) {
    const nowIso = updatedAt || new Date().toISOString();
    this.state.economistArchive = archive;
    this.state.economistArchiveUpdatedAt = nowIso;
    this.persistStateToDisk();
    return { updatedAt: nowIso };
  }

  getEconomistArchive() {
    return {
      archive: this.state.economistArchive,
      updatedAt: this.state.economistArchiveUpdatedAt,
    };
  }
}
