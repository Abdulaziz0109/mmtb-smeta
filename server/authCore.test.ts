import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  MmtbAuthAndDataService,
  signSessionToken,
  verifySessionToken,
} from './authCore';
import { buildAccountantQoldiqSnapshot, snapshotToQoldiqViewModel } from '../src/lib/accountantSnapshot';
import { formatUpdatedAtUz } from '../src/lib/dateFormat';
import { DEFAULT_BOGCHALAR } from '../src/lib/bogchalar';
import { createDemoSmetaBuffer } from '../src/lib/demoGenerator';
import { inspectSmetaWorkbook } from '../src/lib/smetaEngine';

test('First-run setup enforces distinct >=6-char passcodes, hashes with scrypt, and locks permanently (409)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmtb-auth-test-'));
  const storePath = path.join(tmpDir, 'state.json');

  try {
    const svc = new MmtbAuthAndDataService({
      storePath,
      signingSecret: 'unit-test-secret-key-123456',
      envProvider: () => ({}),
    });

    assert.equal(svc.getAuthStatus().setupRequired, true);

    // Reject weak passcode
    const weak = svc.claimInitialSetup('12345', 'abcdef');
    assert.equal(weak.ok, false);
    if (!weak.ok) assert.equal(weak.status, 400);

    // Reject identical passcodes
    const same = svc.claimInitialSetup('samepass1', 'samepass1');
    assert.equal(same.ok, false);
    if (!same.ok) assert.equal(same.status, 400);

    // First valid claim succeeds and returns valid economist token
    const ok = svc.claimInitialSetup('ecoSecret2026', 'buxSecret2026');
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.role, 'economist');
      const verified = svc.verifyBearerHeader(`Bearer ${ok.token}`);
      assert.equal(verified?.role, 'economist');
    }

    // Second claim is permanently blocked with 409
    const second = svc.claimInitialSetup('otherEco123', 'otherBux123');
    assert.equal(second.ok, false);
    if (!second.ok) assert.equal(second.status, 409);

    // Disk file must NEVER contain plaintext passcodes
    const rawDisk = fs.readFileSync(storePath, 'utf8');
    assert.equal(rawDisk.includes('ecoSecret2026'), false);
    assert.equal(rawDisk.includes('buxSecret2026'), false);
    assert.equal(rawDisk.includes('scrypt:'), true);

    // Role isolation on login: Buxgalter passcode CANNOT log in as Economist
    const crossRole = svc.login('economist', 'buxSecret2026', 'client-a');
    assert.equal(crossRole.ok, false);
    if (!crossRole.ok) assert.equal(crossRole.status, 401);

    // Buxgalter passcode logs in strictly as accountant
    const buxLogin = svc.login('accountant', 'buxSecret2026', 'client-a');
    assert.equal(buxLogin.ok, true);
    if (buxLogin.ok) {
      assert.equal(buxLogin.role, 'accountant');
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Environment passcodes override claimed hashes and rate limit blocks brute force', () => {
  let envEco: string | undefined;
  const svc = new MmtbAuthAndDataService({
    storePath: null,
    signingSecret: 'unit-test-secret-key-999999',
    envProvider: () => ({ economist: envEco, accountant: undefined }),
  });

  const claim = svc.claimInitialSetup('initialEcoPass', 'initialBuxPass');
  assert.equal(claim.ok, true);

  // Now operator configures ECONOMIST_PASSCODE in Secrets -> overrides claimed hash
  envEco = 'envOverridePass99';
  const oldPassTry = svc.login('economist', 'initialEcoPass', 'client-env');
  assert.equal(oldPassTry.ok, false);

  const envPassTry = svc.login('economist', 'envOverridePass99', 'client-env');
  assert.equal(envPassTry.ok, true);

  // Brute force rate limit after 12 bad attempts
  for (let i = 0; i < 12; i++) {
    const res = svc.login('accountant', 'wrong-pass', 'attacker-ip');
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.status, 401);
  }
  const throttled = svc.login('accountant', 'initialBuxPass', 'attacker-ip');
  assert.equal(throttled.ok, false);
  if (!throttled.ok) assert.equal(throttled.status, 429);
});

test('Session token verification rejects tampered signatures and expired tokens', () => {
  const secret = 'hmac-test-secret';
  const valid = signSessionToken('accountant', secret, 60_000);
  const parsed = verifySessionToken(valid.token, secret);
  assert.equal(parsed?.role, 'accountant');

  // Tamper payload (attempt role escalation from accountant -> economist)
  const [, sig] = valid.token.split('.');
  const fakePayload = Buffer.from(
    JSON.stringify({ role: 'economist', iat: Date.now(), exp: Date.now() + 60_000 }),
    'utf8'
  ).toString('base64url');
  assert.equal(verifySessionToken(`${fakePayload}.${sig}`, secret), null);

  // Expired token rejected
  const expired = signSessionToken('economist', secret, -1000);
  assert.equal(verifySessionToken(expired.token, secret), null);
});

test('buildAccountantQoldiqSnapshot strips Smeta/Kassa/Avans/Oylik and preserves ONLY Qoldiq + updatedAt', () => {
  const demo = createDemoSmetaBuffer();
  const smetaInfo = inspectSmetaWorkbook(demo.fileName, demo.buffer);
  const stamp = '2026-11-23T09:15:00.000Z';

  const snapshot = buildAccountantQoldiqSnapshot(
    smetaInfo,
    [],
    DEFAULT_BOGCHALAR,
    2026,
    11,
    {},
    stamp
  );

  assert.equal(snapshot.year, 2026);
  assert.equal(snapshot.updatedAt, stamp);
  assert.ok(snapshot.sheets.length > 0);

  // Serialized payload must NEVER contain economist-only keys
  const serialized = JSON.stringify(snapshot);
  assert.equal(serialized.includes('"kassa"'), false);
  assert.equal(serialized.includes('"avans"'), false);
  assert.equal(serialized.includes('"smeta"'), false);
  assert.equal(serialized.includes('"oylik"'), false);

  // Reconstructed accountant view model exposes strictly 1 Qoldiq column per month
  const vm = snapshotToQoldiqViewModel(snapshot);
  const firstSheet = vm.smetaInfo.sheetNames[0];
  const layout = vm.smetaInfo.layouts[firstSheet];
  assert.equal(layout.leadingCols.length, 0);
  assert.equal(layout.monthCols[11].columns.length, 1);
  assert.equal(layout.monthCols[11].columns[0].role, 'qoldiq');
});

test('formatUpdatedAtUz formats ISO timestamps and handles null cleanly', () => {
  assert.equal(formatUpdatedAtUz(null), 'Hali yangilanmagan');
  assert.equal(formatUpdatedAtUz('not-a-date'), 'Hali yangilanmagan');
  const formatted = formatUpdatedAtUz('2026-11-23T14:05:00');
  assert.match(formatted, /^\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2}$/);
});
