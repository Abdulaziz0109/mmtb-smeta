import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Landmark, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react';
import {
  ClassificationRule,
  EXPENSE_CODES,
  KindergartenInfo,
  TreasuryAccountGroup,
} from '../lib/bogchalar';

interface RegistryAndRulesViewProps {
  bogchalar: KindergartenInfo[];
  rules: ClassificationRule[];
  accountGroups: TreasuryAccountGroup[];
  onAddRule: (rule: Omit<ClassificationRule, 'id'>) => void;
  onDeleteRule: (id: string) => void;
  onResetDefaults: () => void;
  onUpdateBogcha: (num: number, patch: Partial<KindergartenInfo>) => void;
  onAddAccountGroup: (group: TreasuryAccountGroup) => void;
  onUpdateAccountGroup: (id: string, patch: Partial<TreasuryAccountGroup>) => void;
  onDeleteAccountGroup: (id: string) => void;
}

export const RegistryAndRulesView: React.FC<RegistryAndRulesViewProps> = ({
  bogchalar,
  rules,
  accountGroups,
  onAddRule,
  onDeleteRule,
  onResetDefaults,
  onUpdateBogcha,
  onAddAccountGroup,
  onUpdateAccountGroup,
  onDeleteAccountGroup,
}) => {
  const [subTab, setSubTab] = useState<'mtt' | 'accounts' | 'rules'>('mtt');
  const [query, setQuery] = useState('');

  // New rule form state
  const [keyword, setKeyword] = useState('');
  const [field, setField] = useState<'both' | 'payee' | 'details'>('both');
  const [expenseCode, setExpenseCode] = useState('42 52 110');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState('');

  // Inline edit state for kindergarten
  const [editingNum, setEditingNum] = useState<number | null>(null);
  const [editInn, setEditInn] = useState('');
  const [editAcc22, setEditAcc22] = useState('');
  const [editAcc10, setEditAcc10] = useState('');

  // Account groups state
  const [expandedGroupId, setExpandedGroupId] = useState<string | null>(null);
  const [showAddGroup, setShowAddGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [newCentralAcc, setNewCentralAcc] = useState('');
  const [newCentralId, setNewCentralId] = useState('');
  const [newPrefix, setNewPrefix] = useState('');
  const [newMttAccounts, setNewMttAccounts] = useState<Record<number, string>>({});
  const [groupFormError, setGroupFormError] = useState('');

  const filteredBogchalar = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return bogchalar;
    return bogchalar.filter(
      (b) =>
        String(b.num).includes(q) ||
        b.name.toLowerCase().includes(q) ||
        b.inn.includes(q) ||
        b.acc22.includes(q) ||
        b.acc10.includes(q)
    );
  }, [bogchalar, query]);

  const filteredRules = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rules;
    return rules.filter(
      (r) =>
        r.keyword.toLowerCase().includes(q) ||
        r.expenseCode.toLowerCase().includes(q) ||
        (r.note || '').toLowerCase().includes(q)
    );
  }, [rules, query]);

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return accountGroups;
    return accountGroups.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.centralAccountCode.includes(q) ||
        (g.description || '').toLowerCase().includes(q)
    );
  }, [accountGroups, query]);

  const handleRuleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyword.trim()) {
      setFormError('Kalit so‘z yoki kontragent nomini kiriting.');
      return;
    }
    setFormError('');
    onAddRule({
      keyword: keyword.trim(),
      field,
      expenseCode,
      note: note.trim() || undefined,
    });
    setKeyword('');
    setNote('');
  };

  const startEdit = (b: KindergartenInfo) => {
    setEditingNum(b.num);
    setEditInn(b.inn);
    setEditAcc22(b.acc22);
    setEditAcc10(b.acc10);
  };

  const commitEdit = (num: number) => {
    onUpdateBogcha(num, {
      inn: editInn.trim(),
      acc22: editAcc22.trim(),
      acc10: editAcc10.trim(),
    });
    setEditingNum(null);
  };

  const handleAutofillMttByPrefix = () => {
    const digits = newPrefix.replace(/\D/g, '');
    if (digits.length < 10) {
      setGroupFormError('Avto-to‘ldirish uchun kamida 10 ta raqamli prefiks kiriting (masalan, 24 ta raqam).');
      return;
    }
    setGroupFormError('');
    const base = digits.length >= 24 ? digits.slice(0, 24) : digits;
    const generated: Record<number, string> = {};
    bogchalar.forEach((b, idx) => {
      const suffix = String(idx + 2).padStart(3, '0');
      generated[b.num] = `${base}${suffix}`;
    });
    setNewMttAccounts(generated);
  };

  const handleCreateAccountGroup = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newGroupName.trim();
    const centralDigits = newCentralAcc.replace(/\D/g, '');
    if (!trimmedName) {
      setGroupFormError('Hisob raqam guruhi nomini kiriting (masalan: Budjetdan tashqari 4001).');
      return;
    }
    if (centralDigits.length < 15) {
      setGroupFormError('Markaz shaxsiy hisob raqami kamida 15–27 raqamdan iborat bo‘lishi kerak.');
      return;
    }

    const cleanedMttMap: Record<number, string> = {};
    for (const b of bogchalar) {
      const d = String(newMttAccounts[b.num] || '').replace(/\D/g, '');
      if (d.length >= 10) cleanedMttMap[b.num] = d;
    }

    const parsedId = newCentralId.trim() ? Number(newCentralId.trim()) : null;
    const newGroup: TreasuryAccountGroup = {
      id: `acc-group-${Date.now()}`,
      name: trimmedName,
      description: newGroupDesc.trim() || undefined,
      centralAccountCode: centralDigits,
      centralAccountId: parsedId !== null && Number.isFinite(parsedId) ? parsedId : null,
      kindergartenAccounts: cleanedMttMap,
      isDefault: false,
    };

    onAddAccountGroup(newGroup);
    setNewGroupName('');
    setNewGroupDesc('');
    setNewCentralAcc('');
    setNewCentralId('');
    setNewPrefix('');
    setNewMttAccounts({});
    setGroupFormError('');
    setShowAddGroup(false);
    setExpandedGroupId(newGroup.id);
  };

  const handleUpdateGroupMttAcc = (group: TreasuryAccountGroup, bogchaNum: number, rawVal: string) => {
    const cleaned = rawVal.replace(/\D/g, '');
    onUpdateAccountGroup(group.id, {
      kindergartenAccounts: {
        ...group.kindergartenAccounts,
        [bogchaNum]: cleaned,
      },
    });
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'mtt'}
            onClick={() => {
              setSubTab('mtt');
              setQuery('');
            }}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'mtt' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            32 ta MTT reestri ({bogchalar.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'accounts'}
            onClick={() => {
              setSubTab('accounts');
              setQuery('');
            }}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'accounts' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Hisob raqam guruhlari ({accountGroups.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'rules'}
            onClick={() => {
              setSubTab('rules');
              setQuery('');
            }}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'rules' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Kontragentlar lug‘ati ({rules.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                subTab === 'mtt'
                  ? 'MTT raqami, STIR yoki X/R...'
                  : subTab === 'accounts'
                    ? 'Guruh nomi yoki Markaz X/R...'
                    : 'Kalit so‘z yoki modda...'
              }
              aria-label="Ro‘yxatdan qidirish"
              className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-teal-600 w-60"
            />
          </div>

          <button
            type="button"
            onClick={onResetDefaults}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Asl holatga qaytarish
          </button>
        </div>
      </section>

      {/* Sub-tab 1: 32 MTT Registry */}
      {subTab === 'mtt' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between text-xs text-slate-500">
            <span>1 dan 35 gacha (19, 31, 32-sonli bog‘chalar mavjud emas) · Barcha o‘zgarishlar brauzerda saqlanadi</span>
            <span className="font-mono tabular-nums">{filteredBogchalar.length} ta yozuv</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50">
                  <th className="py-2.5 px-4">№</th>
                  <th className="py-2.5 px-4">Tashkilot</th>
                  <th className="py-2.5 px-4">STIR (INN)</th>
                  <th className="py-2.5 px-4">Mahalliy X/R (IV guruh · 100022...)</th>
                  <th className="py-2.5 px-4">Respublika X/R (Ish haqi · 100010...)</th>
                  <th className="py-2.5 px-4 text-right">Tahrir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredBogchalar.map((b) => {
                  const isEditing = editingNum === b.num;
                  return (
                    <tr key={b.num} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 tabular-nums">
                        {b.num}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">{b.name}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">
                        {isEditing ? (
                          <input
                            type="text"
                            aria-label={`${b.name} STIR`}
                            value={editInn}
                            onChange={(e) => setEditInn(e.target.value)}
                            className="w-28 px-2 py-1 text-xs font-mono border border-teal-500 rounded"
                          />
                        ) : (
                          b.inn
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">
                        {isEditing ? (
                          <input
                            type="text"
                            aria-label={`${b.name} 100022 hisob raqami`}
                            value={editAcc22}
                            onChange={(e) => setEditAcc22(e.target.value)}
                            className="w-60 px-2 py-1 text-xs font-mono border border-teal-500 rounded"
                          />
                        ) : (
                          b.acc22
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">
                        {isEditing ? (
                          <input
                            type="text"
                            aria-label={`${b.name} 100010 hisob raqami`}
                            value={editAcc10}
                            onChange={(e) => setEditAcc10(e.target.value)}
                            className="w-60 px-2 py-1 text-xs font-mono border border-teal-500 rounded"
                          />
                        ) : (
                          b.acc10
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => commitEdit(b.num)}
                              className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
                            >
                              Saqlash
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingNum(null)}
                              className="text-xs text-slate-500 hover:underline cursor-pointer"
                            >
                              Bekor
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startEdit(b)}
                            className="text-xs font-medium text-slate-600 hover:text-teal-700 cursor-pointer"
                          >
                            O‘zgartirish
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Sub-tab 2: Extensible Multi-Treasury Account Groups (Markaz + 32 MTT) */}
      {subTab === 'accounts' && (
        <div className="space-y-5">
          <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1 max-w-2xl">
              <h2 className="text-sm font-semibold text-slate-900">
                Markaz va 32 MTT shaxsiy g‘azna hisob raqam guruhlari
              </h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                Har bir byudjet manbasi (Mahalliy 100022, Ish haqi 100010 yoki kelajakda ochiladigan yangi hisob raqamlar) uchun Markaz asosiy X/R va unga bog‘langan 32 ta MTT X/R larini saqlang. Bu yerda qo‘shilgan guruhlar «UzASBO Yuklash» va to‘lov tahlilida avtomatik ishlaydi.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowAddGroup((v) => !v);
                setGroupFormError('');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {showAddGroup ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              {showAddGroup ? 'Yopish' : 'Yangi hisob raqam guruhi'}
            </button>
          </section>

          {showAddGroup && (
            <form
              onSubmit={handleCreateAccountGroup}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
            >
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Yangi G‘azna hisob raqam guruhini yaratish</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Markazning 27 raqamli asosiy hisob raqamini kiriting va 32 ta MTT hisob raqamlarini prefiks orqali tez to‘ldiring yoki qo‘lda kiriting.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="new-group-name" className="block text-[11px] font-medium text-slate-700 mb-1">
                    Guruh nomi
                  </label>
                  <input
                    id="new-group-name"
                    type="text"
                    placeholder="Masalan: Rivojlantirish 4001"
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label htmlFor="new-central-acc" className="block text-[11px] font-medium text-slate-700 mb-1">
                    Markaz asosiy X/R (27 raqam)
                  </label>
                  <input
                    id="new-central-acc"
                    type="text"
                    placeholder="400122860182067091100072001"
                    value={newCentralAcc}
                    onChange={(e) => setNewCentralAcc(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label htmlFor="new-central-id" className="block text-[11px] font-medium text-slate-700 mb-1">
                    Zaxira ID (ixtiyoriy)
                  </label>
                  <input
                    id="new-central-id"
                    type="number"
                    placeholder="Avtomat topiladi"
                    value={newCentralId}
                    onChange={(e) => setNewCentralId(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label htmlFor="new-group-desc" className="block text-[11px] font-medium text-slate-700 mb-1">
                    Qisqa izoh (ixtiyoriy)
                  </label>
                  <input
                    id="new-group-desc"
                    type="text"
                    placeholder="Masalan: Maxsus jamg‘arma"
                    value={newGroupDesc}
                    onChange={(e) => setNewGroupDesc(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              {/* Quick prefix generator for 32 MTTs */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                  <div className="flex-1">
                    <label htmlFor="new-mtt-prefix" className="block text-[11px] font-medium text-slate-700 mb-1">
                      32 ta MTT X/R prefiksi (boshlang‘ich 24 raqam — ixtiyoriy tez to‘ldirish)
                    </label>
                    <input
                      id="new-mtt-prefix"
                      type="text"
                      placeholder="400122860182067091100072"
                      value={newPrefix}
                      onChange={(e) => setNewPrefix(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAutofillMttByPrefix}
                    className="px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    32 MTT ga prefiks bilan to‘ldirish
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 max-h-52 overflow-y-auto pt-1">
                  {bogchalar.map((b) => (
                    <div key={b.num} className="flex items-center gap-1.5">
                      <span className="text-[11px] font-mono text-slate-600 w-12 shrink-0">{b.num}-MTT</span>
                      <input
                        type="text"
                        aria-label={`Yangi guruh ${b.num}-MTT hisob raqami`}
                        value={newMttAccounts[b.num] || ''}
                        onChange={(e) =>
                          setNewMttAccounts((prev) => ({ ...prev, [b.num]: e.target.value }))
                        }
                        placeholder="27 raqamli X/R"
                        className="flex-1 min-w-0 px-2 py-1 text-[11px] font-mono bg-white border border-slate-200 rounded focus:outline-none focus:border-teal-600"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {groupFormError && <p className="text-xs text-red-600">{groupFormError}</p>}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddGroup(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  Guruhni saqlash
                </button>
              </div>
            </form>
          )}

          {/* List of Treasury Account Groups */}
          <div className="space-y-3">
            {filteredGroups.map((g) => {
              const isExpanded = expandedGroupId === g.id;
              const mappedCount = Object.values(g.kindergartenAccounts || {}).filter(
                (v) => String(v || '').replace(/\D/g, '').length >= 10
              ).length;

              return (
                <section key={g.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Landmark className="w-4 h-4 text-teal-700 shrink-0" />
                        <h3 className="text-sm font-semibold text-slate-900">{g.name}</h3>
                        {g.isDefault && (
                          <span className="text-[11px] text-slate-500">· Asosiy guruh</span>
                        )}
                      </div>
                      {g.description && <p className="text-xs text-slate-500">{g.description}</p>}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs pt-0.5">
                        <span className="text-slate-600">
                          Markaz X/R:{' '}
                          <span className="font-mono font-semibold text-slate-900">{g.centralAccountCode}</span>
                        </span>
                        <span className="text-slate-500">
                          ID:{' '}
                          <span className="font-mono text-slate-800">
                            {g.centralAccountId !== null ? g.centralAccountId : 'Avto (GetAsSelectList)'}
                          </span>
                        </span>
                        <span className="text-slate-500">
                          Bog‘langan MTT: <span className="font-mono font-semibold text-teal-700">{mappedCount}</span> / {bogchalar.length}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setExpandedGroupId(isExpanded ? null : g.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        {isExpanded ? 'Yopish' : '32 MTT X/R lari'}
                      </button>

                      {!g.isDefault && (
                        <button
                          type="button"
                          aria-label={`"${g.name}" hisob guruhini o‘chirish`}
                          onClick={() => onDeleteAccountGroup(g.id)}
                          className="p-1.5 text-slate-400 hover:text-red-600 border border-slate-200 rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="border-t border-slate-200 bg-slate-50/50 p-4 space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor={`edit-central-${g.id}`}
                            className="block text-[11px] font-medium text-slate-600 mb-1"
                          >
                            Markaz shaxsiy hisob raqami
                          </label>
                          <input
                            id={`edit-central-${g.id}`}
                            type="text"
                            value={g.centralAccountCode}
                            onChange={(e) =>
                              onUpdateAccountGroup(g.id, {
                                centralAccountCode: e.target.value.replace(/\D/g, ''),
                              })
                            }
                            className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor={`edit-central-id-${g.id}`}
                            className="block text-[11px] font-medium text-slate-600 mb-1"
                          >
                            Zaxira orgSettlementAccountId (ixtiyoriy)
                          </label>
                          <input
                            id={`edit-central-id-${g.id}`}
                            type="number"
                            value={g.centralAccountId ?? ''}
                            placeholder="Avtomat topiladi"
                            onChange={(e) => {
                              const v = e.target.value.trim();
                              onUpdateAccountGroup(g.id, {
                                centralAccountId: v === '' ? null : Number(v),
                              });
                            }}
                            className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                        {bogchalar.map((b) => (
                          <div key={b.num} className="flex items-center gap-1.5">
                            <span className="text-[11px] font-mono text-slate-600 w-12 shrink-0">
                              {b.num}-MTT
                            </span>
                            <input
                              type="text"
                              aria-label={`${g.name} ${b.num}-MTT hisob raqami`}
                              value={g.kindergartenAccounts?.[b.num] || ''}
                              onChange={(e) => handleUpdateGroupMttAcc(g, b.num, e.target.value)}
                              placeholder="27 raqamli X/R"
                              className="flex-1 min-w-0 px-2 py-1 text-[11px] font-mono bg-white border border-slate-200 rounded focus:outline-none focus:border-teal-600"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      )}

      {/* Sub-tab 3: Contractor & Keyword Classification Rules */}
      {subTab === 'rules' && (
        <div className="space-y-6">
          <form
            onSubmit={handleRuleSubmit}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Yangi tasnif qoidasi qo‘shish</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Excel ko‘rinishidagi <span className="font-mono">1.xlsx–35.xlsx</span> to‘lov hujjatlarida modda kodi bo‘lmaganda, ushbu qoidalar kontragent yoki izoh matnidan moddani avtomat aniqlaydi.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <div>
                <label htmlFor="rule-keyword" className="block text-xs font-medium text-slate-700 mb-1">
                  Kalit so‘z / Kontragent nomi
                </label>
                <input
                  id="rule-keyword"
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="Masalan: SOVUQ BULOQ"
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                />
              </div>

              <div>
                <label htmlFor="rule-field" className="block text-xs font-medium text-slate-700 mb-1">
                  Qayerdan izlash
                </label>
                <select
                  id="rule-field"
                  value={field}
                  onChange={(e) => setField(e.target.value as 'both' | 'payee' | 'details')}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                >
                  <option value="both">Kontragent va Izoh</option>
                  <option value="payee">Faqat Kontragent</option>
                  <option value="details">Faqat Izoh</option>
                </select>
              </div>

              <div>
                <label htmlFor="rule-code" className="block text-xs font-medium text-slate-700 mb-1">
                  Xarajat moddasi
                </label>
                <select
                  id="rule-code"
                  value={expenseCode}
                  onChange={(e) => setExpenseCode(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                >
                  {EXPENSE_CODES.filter((e) => e.group === 'IV').map((ec) => (
                    <option key={ec.code} value={ec.code}>
                      {ec.code} — {ec.title}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Qoidani qo‘shish
              </button>
            </div>

            {formError && <p className="text-xs text-red-600">{formError}</p>}
          </form>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50">
                    <th className="py-2.5 px-4">Kalit so‘z / Kontragent</th>
                    <th className="py-2.5 px-4">Ustun</th>
                    <th className="py-2.5 px-4">Xarajat moddasi</th>
                    <th className="py-2.5 px-4">Izoh</th>
                    <th className="py-2.5 px-4 text-right">O‘chirish</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredRules.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-medium text-slate-900">{r.keyword}</td>
                      <td className="py-2.5 px-4 text-slate-600">
                        {r.field === 'both'
                          ? 'Kontragent + Izoh'
                          : r.field === 'payee'
                            ? 'Kontragent'
                            : 'Izoh'}
                      </td>
                      <td className="py-2.5 px-4 font-mono font-semibold text-teal-800">
                        {r.expenseCode}
                      </td>
                      <td className="py-2.5 px-4 text-slate-500">{r.note || '—'}</td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          aria-label={`"${r.keyword}" qoidasini o‘chirish`}
                          onClick={() => onDeleteRule(r.id)}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};

