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
    <div className="min-h-screen bg-[#F3F5F9] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md space-y-3.5">
        {/* Institutional Card with Deep Treasury Navy Header */}
        <div className="bg-white border border-[#DCE3EE] rounded-lg overflow-hidden shadow-xs">
          <div className="bg-[#0B1B34] px-6 py-5 text-white border-b border-[#1A3358]">
            <div className="flex items-center gap-3">
              <div className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[#16325C] border border-white/15 text-sky-300 shrink-0">
                {isAccountantOnlyPortal ? <Lock className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
              </div>
              <div className="min-w-0">
                <h1 className="text-lg font-bold tracking-tight text-white leading-tight">
                  MMTB Smeta
                </h1>
                <p className="text-[11px] text-slate-300 mt-0.5 truncate">
                  {isAccountantOnlyPortal
                    ? 'Buxgalter portali · 32 ta bog‘cha oylik qoldiqlari'
                    : '32 ta bog‘cha smeta, kassa va g‘azna hisobi tizimi'}
                </p>
              </div>
            </div>

            {authStatus.lastUpdatedAt && (
              <div className="mt-3.5 pt-3 border-t border-white/10 flex items-center justify-between gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <Clock className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                  Oxirgi yangilangan:
                </span>
                <span className="font-mono font-semibold text-white tabular-nums">
                  {formatUpdatedAtUz(authStatus.lastUpdatedAt)}
                </span>
              </div>
            )}
          </div>

          <div className="p-6 space-y-5">
            {authStatus.setupRequired && !isAccountantOnlyPortal ? (
              <form onSubmit={handleSetupSubmit} className="space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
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
                      className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-[#DCE3EE] rounded-md focus:outline-none focus:bg-white focus:border-[#0F294A]"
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
                      className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-[#DCE3EE] rounded-md focus:outline-none focus:bg-white focus:border-[#0F294A]"
                      required
                      minLength={6}
                    />
                  </div>
                </div>

                {errorMsg && (
                  <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                    {errorMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0F294A] hover:bg-[#163A66] disabled:opacity-60 rounded-md transition-colors cursor-pointer"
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
                    <div className="text-xs font-medium text-slate-600">Kirish bo‘limini tanlang</div>
                    <div
                      className="grid grid-cols-2 gap-1 p-1 bg-[#F1F4F9] border border-[#DCE3EE] rounded-md"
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
                        className={`py-2 text-xs font-medium rounded-sm transition-colors cursor-pointer ${
                          selectedRole === 'economist'
                            ? 'bg-[#0F294A] text-white'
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
                        className={`py-2 text-xs font-medium rounded-sm transition-colors cursor-pointer ${
                          selectedRole === 'accountant'
                            ? 'bg-[#0F294A] text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Buxgalter kirish
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">Buxgalter kabinetiga kirish</h2>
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
                    className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-[#DCE3EE] rounded-md focus:outline-none focus:bg-white focus:border-[#0F294A]"
                    required
                  />
                </div>

                {errorMsg && (
                  <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                    {errorMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0F294A] hover:bg-[#163A66] disabled:opacity-60 rounded-md transition-colors cursor-pointer"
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
        </div>

        <p className="text-center text-[11px] text-slate-500">
          Kirish huquqlari server tomonidan tekshiriladi · Buxgalter faqat qoldiqlarni ko‘radi
        </p>
      </div>
    </div>
  );
};
