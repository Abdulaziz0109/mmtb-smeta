import React, { useState } from 'react';
import { Check, Copy, KeyRound, Link2, ShieldCheck, X } from 'lucide-react';
import { AuthStatusInfo } from './AuthGateView';

interface AccountantAccessModalProps {
  token: string;
  authStatus: AuthStatusInfo | null;
  onClose: () => void;
  onPasscodesUpdated: () => void;
}

export const AccountantAccessModal: React.FC<AccountantAccessModalProps> = ({
  token,
  authStatus,
  onClose,
  onPasscodesUpdated,
}) => {
  const [copied, setCopied] = useState(false);
  const [newAccPass, setNewAccPass] = useState('');
  const [newEcoPass, setNewEcoPass] = useState('');
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const buxgalterPortalUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?portal=buxgalter`
      : '/?portal=buxgalter';

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(buxgalterPortalUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setStatusMsg({ type: 'err', text: 'Havolani nusxalab bo‘lmadi, qo‘lda belgilab oling.' });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    const acc = newAccPass.trim();
    const eco = newEcoPass.trim();
    if (!acc && !eco) {
      setStatusMsg({ type: 'err', text: 'Kamida bitta yangi parol kiriting.' });
      return;
    }
    if ((acc && acc.length < 6) || (eco && eco.length < 6)) {
      setStatusMsg({ type: 'err', text: 'Parol kamida 6 ta belgidan iborat bo‘lishi kerak.' });
      return;
    }
    if (acc && eco && acc === eco) {
      setStatusMsg({ type: 'err', text: 'Iqtisodchi va Buxgalter parollari har xil bo‘lishi kerak.' });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/auth/change-passcodes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ...(acc ? { newAccountantPasscode: acc } : {}),
          ...(eco ? { newEconomistPasscode: eco } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg({ type: 'err', text: data.error || 'Parolni yangilab bo‘lmadi.' });
        return;
      }
      setNewAccPass('');
      setNewEcoPass('');
      setStatusMsg({ type: 'ok', text: 'Kirish parollari muvaffaqiyatli yangilandi.' });
      onPasscodesUpdated();
    } catch {
      setStatusMsg({ type: 'err', text: 'Server bilan bog‘lanishda xatolik yuz berdi.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="buxgalter-access-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
            <h2 id="buxgalter-access-title" className="text-sm font-semibold text-slate-900">
              Buxgalter kirishi va Parollar
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Oynani yopish"
            className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Direct Buxgalter Portal Link */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <Link2 className="w-3.5 h-3.5 text-teal-700" />
              <span>Buxgalter uchun alohida kirish havolasi</span>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Ushbu havolani buxgalterga yuboring. Unda faqat Buxgalter kirish oynasi ochiladi —
              Iqtisodchi bo‘limlari umuman ko‘rinmaydi va server tomonidan bloklanadi.
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={buxgalterPortalUrl}
                aria-label="Buxgalter portali havolasi"
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 min-w-0 px-3 py-2 text-xs font-mono text-slate-800 bg-slate-50 border border-slate-200 rounded-lg"
              />
              <button
                type="button"
                onClick={handleCopyLink}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Nusxalandi' : 'Nusxalash'}
              </button>
            </div>
          </div>

          <hr className="border-slate-200" />

          {/* Password Update Form */}
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <KeyRound className="w-3.5 h-3.5 text-teal-700" />
              <span>Parollarni yangilash</span>
            </div>

            {authStatus?.envAccountantConfigured && authStatus?.envEconomistConfigured ? (
              <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3 leading-relaxed">
                Ikkala parol ham server muhitida (Secrets: <span className="font-mono">ECONOMIST_PASSCODE</span>,{' '}
                <span className="font-mono">ACCOUNTANT_PASSCODE</span>) belgilangan. Ularni
                o‘zgartirish uchun loyiha Secrets sozlamalaridan yangilang.
              </p>
            ) : (
              <>
                {!authStatus?.envAccountantConfigured && (
                  <div>
                    <label htmlFor="modal-acc-pass" className="block text-xs font-medium text-slate-700 mb-1">
                      Yangi Buxgalter paroli (kamida 6 belgi)
                    </label>
                    <input
                      id="modal-acc-pass"
                      type="password"
                      autoComplete="new-password"
                      value={newAccPass}
                      onChange={(e) => setNewAccPass(e.target.value)}
                      placeholder="O‘zgartirmaslik uchun bo‘sh qoldiring"
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                    />
                  </div>
                )}

                {!authStatus?.envEconomistConfigured && (
                  <div>
                    <label htmlFor="modal-eco-pass" className="block text-xs font-medium text-slate-700 mb-1">
                      Yangi Iqtisodchi paroli (kamida 6 belgi)
                    </label>
                    <input
                      id="modal-eco-pass"
                      type="password"
                      autoComplete="new-password"
                      value={newEcoPass}
                      onChange={(e) => setNewEcoPass(e.target.value)}
                      placeholder="O‘zgartirmaslik uchun bo‘sh qoldiring"
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                    />
                  </div>
                )}

                {statusMsg && (
                  <div
                    role="status"
                    className={`text-xs px-3 py-2 rounded-lg border ${
                      statusMsg.type === 'ok'
                        ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                        : 'bg-red-50 text-red-700 border-red-200'
                    }`}
                  >
                    {statusMsg.text}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg cursor-pointer"
                  >
                    Yopish
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    {saving ? 'Saqlanmoqda...' : 'Parolni saqlash'}
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      </div>
    </div>
  );
};
