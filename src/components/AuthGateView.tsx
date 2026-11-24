import React, { useState } from 'react';
import { Clock, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { formatUpdatedAtUz } from '../lib/dateFormat';
import { AppRole } from './SmetaLedgerView';

export interface AuthStatusInfo {
  setupRequired: boolean;
  accountantReady: boolean;
  envEconomistConfigured: boolean;
  envAccountantConfigured: boolean;
  lastUpdatedAt: string | null;
  publishedYearsCount: number;
}

interface AuthGateViewProps {
  authStatus: AuthStatusInfo;
  lockedPortal: 'accountant' | null;
  onAuthenticated: (session: { role: AppRole; token: string; expiresAt: number }) => void;
}

export const AuthGateView: React.FC<AuthGateViewProps> = ({
  authStatus,
  lockedPortal,
  onAuthenticated,
}) => {
  const isAccountantOnlyPortal = lockedPortal === 'accountant';
  const [selectedRole, setSelectedRole] = useState<AppRole>(
    isAccountantOnlyPortal ? 'accountant' : 'economist'
  );
  const [passcode, setPasscode] = useState('');
  const [setupEcoPass, setSetupEcoPass] = useState('');
  const [setupAccPass, setSetupAccPass] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (setupEcoPass.trim().length < 6 || setupAccPass.trim().length < 6) {
      setErrorMsg('Har ikkala parol kamida 6 ta belgidan iborat bo‘lishi kerak.');
      return;
    }
    if (setupEcoPass.trim() === setupAccPass.trim()) {
      setErrorMsg('Iqtisodchi va Buxgalter parollari har xil bo‘lishi kerak.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          economistPasscode: setupEcoPass.trim(),
          accountantPasscode: setupAccPass.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Parollarni saqlashda xatolik yuz berdi.');
        return;
      }
      onAuthenticated({ role: data.role, token: data.token, expiresAt: data.expiresAt });
    } catch {
      setErrorMsg('Server bilan bog‘lanib bo‘lmadi. Qayta urinib ko‘ring.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const roleToUse: AppRole = isAccountantOnlyPortal ? 'accountant' : selectedRole;
    if (!passcode.trim()) {
      setErrorMsg('Parolni kiriting.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: roleToUse,
          passcode: passcode.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Kirish paroli noto‘g‘ri.');
        return;
      }
      setPasscode('');
      onAuthenticated({ role: data.role, token: data.token, expiresAt: data.expiresAt });
    } catch {
      setErrorMsg('Server bilan bog‘lanib bo‘lmadi. Qayta urinib ko‘ring.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md space-y-4">
        {/* Brand Header */}
        <div className="text-center space-y-1">
          <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-teal-700 text-white mb-2">
            {isAccountantOnlyPortal ? <Lock className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">MMTB Smeta</h1>
          <p className="text-xs text-slate-500">
            {isAccountantOnlyPortal
              ? 'Buxgalter portali · 32 ta bog‘cha oylik smeta qoldiqlari'
              : '32 ta bog‘cha smeta, kassa va qoldiq hisobi tizimi'}
          </p>
        </div>

        {/* Last Updated Info Strip */}
        {authStatus.lastUpdatedAt && (
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 text-slate-500">
              <Clock className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              Oxirgi yangilangan:
            </span>
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              {formatUpdatedAtUz(authStatus.lastUpdatedAt)}
            </span>
          </div>
        )}

        {/* Card Body */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          {authStatus.setupRequired && !isAccountantOnlyPortal ? (
            <form onSubmit={handleSetupSubmit} className="space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Birinchi sozlash: kirish parollarini o‘rnating
                </h2>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Iqtisodchi va Buxgalter alohida parol bilan kiradi. Buxgalter faqat oylik
                  qoldiqlarni ko‘radi va iqtisodchi bo‘limiga kira olmaydi.
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <label htmlFor="setup-eco-pass" className="block text-xs font-medium text-slate-700 mb-1">
                    Iqtisodchi paroli (kamida 6 belgi)
                  </label>
                  <input
                    id="setup-eco-pass"
                    type="password"
                    autoComplete="new-password"
                    value={setupEcoPass}
                    onChange={(e) => setSetupEcoPass(e.target.value)}
                    placeholder="Iqtisodchi uchun maxfiy parol"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                    required
                    minLength={6}
                  />
                </div>

                <div>
                  <label htmlFor="setup-acc-pass" className="block text-xs font-medium text-slate-700 mb-1">
                    Buxgalter paroli (kamida 6 belgi, alohida)
                  </label>
                  <input
                    id="setup-acc-pass"
                    type="password"
                    autoComplete="new-password"
                    value={setupAccPass}
                    onChange={(e) => setSetupAccPass(e.target.value)}
                    placeholder="Buxgalterga beriladigan parol"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                    required
                    minLength={6}
                  />
                </div>
              </div>

              {errorMsg && (
                <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                {submitting ? 'Saqlanmoqda...' : 'Parollarni saqlash va kirish'}
              </button>
            </form>
          ) : authStatus.setupRequired && isAccountantOnlyPortal ? (
            <div className="text-center space-y-2 py-3">
              <h2 className="text-sm font-semibold text-slate-900">Buxgalter portali hali faollashtirilmagan</h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                Iqtisodchi tizimga birinchi marta kirib, Buxgalter parolini o‘rnatganidan so‘ng
                qoldiqlarni ko‘rishingiz mumkin bo‘ladi.
              </p>
            </div>
          ) : (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              {!isAccountantOnlyPortal ? (
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-slate-500">Kirish bo‘limini tanlang</div>
                  <div
                    className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg"
                    role="group"
                    aria-label="Kirish rolini tanlash"
                  >
                    <button
                      type="button"
                      aria-pressed={selectedRole === 'economist'}
                      onClick={() => {
                        setSelectedRole('economist');
                        setErrorMsg(null);
                      }}
                      className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                        selectedRole === 'economist'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Iqtisodchi kirish
                    </button>
                    <button
                      type="button"
                      aria-pressed={selectedRole === 'accountant'}
                      onClick={() => {
                        setSelectedRole('accountant');
                        setErrorMsg(null);
                      }}
                      className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                        selectedRole === 'accountant'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Buxgalter kirish
                    </button>
                  </div>
                </div>
              ) : (
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Buxgalter kabinetiga kirish</h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Oylar kesimidagi smeta qoldiqlarini ko‘rish va yuklab olish uchun parolni kiriting.
                  </p>
                </div>
              )}

              <div>
                <label htmlFor="login-passcode" className="block text-xs font-medium text-slate-700 mb-1">
                  {isAccountantOnlyPortal || selectedRole === 'accountant'
                    ? 'Buxgalter paroli'
                    : 'Iqtisodchi paroli'}
                </label>
                <input
                  id="login-passcode"
                  type="password"
                  autoComplete="current-password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Parolni kiriting"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                  required
                />
              </div>

              {errorMsg && (
                <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                {submitting
                  ? 'Tekshirilmoqda...'
                  : isAccountantOnlyPortal || selectedRole === 'accountant'
                    ? 'Buxgalter sifatida kirish'
                    : 'Iqtisodchi sifatida kirish'}
              </button>
            </form>
          )}
        </div>

        <p className="text-center text-[11px] text-slate-400">
          Kirish huquqlari server tomonidan tekshiriladi · Buxgalter faqat qoldiqlarni ko‘radi
        </p>
      </div>
    </div>
  );
};
