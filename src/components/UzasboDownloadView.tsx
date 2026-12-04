import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  FolderOpen,
  FolderSync,
  HardDrive,
  Landmark,
  Package,
  Pause,
  Play,
  Puzzle,
  RefreshCw,
  Terminal,
  Trash2,
} from 'lucide-react';
import { KindergartenInfo, MONTHS_UZ, TreasuryAccountGroup } from '../lib/bogchalar';
import {
  generateBookmarkletUrl,
  generateF12ConsoleScript,
  generateMarkazBookmarkletUrl,
  generateMarkazF12ConsoleScript,
  generatePythonCompanionZip,
} from '../lib/uzasboScripts';
import {
  DEFAULT_SYNC_FOLDER_NAME,
  EXTENSION_VERSION,
  generateChromeExtensionZip,
  sanitizeSyncSubfolderName,
} from '../lib/uzasboExtension';
import { SyncImportLogItem } from '../lib/syncFolderClassifier';
import {
  DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT,
  DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT_ID,
} from '../lib/smetaDistribution';

export interface FolderSyncBridgeProps {
  syncFolderName: string;
  onChangeSyncFolderName: (name: string) => void;
  supportsDirectoryPicker: boolean;
  browserDirName: string | null;
  isBrowserWatching: boolean;
  onConnectBrowserFolder: () => void;
  onToggleBrowserWatching: () => void;
  onScanBrowserFolderNow: () => void;
  onDisconnectBrowserFolder: () => void;
  onManualFolderUpload: (files: FileList) => void;
  localSyncPath: string;
  localSyncExists: boolean | null;
  localSyncFileCount: number;
  isLocalSyncWatching: boolean;
  onUpdateLocalSyncConfig: (dirPath: string, createIfMissing: boolean) => void;
  onToggleLocalSyncWatching: () => void;
  onScanLocalSyncNow: () => void;
  syncAutoImportSmeta: boolean;
  onToggleSyncAutoImportSmeta: (v: boolean) => void;
  isSyncScanning: boolean;
  lastSyncCheckAt: string | null;
  syncLogs: SyncImportLogItem[];
  onClearSyncLogs: () => void;
}

interface UzasboDownloadViewProps {
  bogchalar: KindergartenInfo[];
  accountGroups: TreasuryAccountGroup[];
  folderSync: FolderSyncBridgeProps;
}

export const UzasboDownloadView: React.FC<UzasboDownloadViewProps> = ({
  bogchalar,
  accountGroups,
  folderSync,
}) => {
  const [profileMode, setProfileMode] = useState<'extension' | 'mtt32' | 'markaz'>('extension');
  const [selectedGroupId, setSelectedGroupId] = useState<string>(
    accountGroups[0]?.id || 'mahalliy-100022'
  );
  const [year, setYear] = useState(2026);
  const [endDate, setEndDate] = useState('2026-11-30');
  const [targetMonth, setTargetMonth] = useState<number | 'all'>(11);
  const [includeSorovnoma, setIncludeSorovnoma] = useState(true);
  const [downloadForma2Excel, setDownloadForma2Excel] = useState(false);
  const [includePaymentRegistry, setIncludePaymentRegistry] = useState(true);
  const [markazAccountCode, setMarkazAccountCode] = useState(
    accountGroups[0]?.centralAccountCode || DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT
  );
  const [markazAccountIdStr, setMarkazAccountIdStr] = useState(
    accountGroups[0]?.centralAccountId !== null && accountGroups[0]?.centralAccountId !== undefined
      ? String(accountGroups[0].centralAccountId)
      : String(DEFAULT_MARKAZ_SETTLEMENT_ACCOUNT_ID)
  );
  const [copied, setCopied] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [downloadingExtZip, setDownloadingExtZip] = useState(false);
  const [showLegacyTabs, setShowLegacyTabs] = useState(false);
  const [localPathDraft, setLocalPathDraft] = useState(folderSync.localSyncPath);
  const bookmarkRef = useRef<HTMLAnchorElement | null>(null);
  const manualFolderInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setLocalPathDraft(folderSync.localSyncPath);
  }, [folderSync.localSyncPath]);

  useEffect(() => {
    if (manualFolderInputRef.current) {
      manualFolderInputRef.current.setAttribute('webkitdirectory', '');
      manualFolderInputRef.current.setAttribute('directory', '');
    }
  }, [profileMode]);

  const activeGroup = useMemo(() => {
    return accountGroups.find((g) => g.id === selectedGroupId) ?? accountGroups[0] ?? null;
  }, [accountGroups, selectedGroupId]);

  useEffect(() => {
    if (!activeGroup) return;
    setMarkazAccountCode(activeGroup.centralAccountCode);
    setMarkazAccountIdStr(
      activeGroup.centralAccountId !== null ? String(activeGroup.centralAccountId) : ''
    );
  }, [activeGroup?.id, activeGroup?.centralAccountCode, activeGroup?.centralAccountId]);

  const parsedMarkazId = useMemo(() => {
    const trimmed = markazAccountIdStr.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) && n > 0 ? n : null;
  }, [markazAccountIdStr]);

  const formattedEndDate = useMemo(() => {
    const parts = endDate.split('-');
    if (parts.length === 3) return `${parts[2]}.${parts[1]}.${parts[0]}`;
    return `30.11.${year}`;
  }, [endDate, year]);

  const monthTag = targetMonth === 'all' ? 'Yillik' : MONTHS_UZ[targetMonth - 1];
  const safeSyncFolder = sanitizeSyncSubfolderName(folderSync.syncFolderName || DEFAULT_SYNC_FOLDER_NAME);

  const f12Script = useMemo(() => {
    if (profileMode === 'markaz') {
      return generateMarkazF12ConsoleScript(
        year,
        formattedEndDate,
        markazAccountCode,
        parsedMarkazId,
        {
          downloadForma2Excel,
          includePaymentRegistry,
          groupName: activeGroup?.name,
        }
      );
    }
    return generateF12ConsoleScript(
      bogchalar,
      year,
      formattedEndDate,
      includeSorovnoma,
      targetMonth,
      activeGroup?.kindergartenAccounts,
      activeGroup?.name
    );
  }, [
    profileMode,
    bogchalar,
    year,
    formattedEndDate,
    includeSorovnoma,
    targetMonth,
    markazAccountCode,
    parsedMarkazId,
    downloadForma2Excel,
    includePaymentRegistry,
    activeGroup,
  ]);

  const bookmarkletUrl = useMemo(() => {
    if (profileMode === 'markaz') {
      return generateMarkazBookmarkletUrl(
        year,
        formattedEndDate,
        markazAccountCode,
        parsedMarkazId,
        {
          downloadForma2Excel,
          includePaymentRegistry,
          groupName: activeGroup?.name,
        }
      );
    }
    return generateBookmarkletUrl(
      bogchalar,
      year,
      formattedEndDate,
      includeSorovnoma,
      targetMonth,
      activeGroup?.kindergartenAccounts
    );
  }, [
    profileMode,
    bogchalar,
    year,
    formattedEndDate,
    includeSorovnoma,
    targetMonth,
    markazAccountCode,
    parsedMarkazId,
    downloadForma2Excel,
    includePaymentRegistry,
    activeGroup,
  ]);

  // Set javascript: bookmarklet href via DOM ref to avoid React warning while allowing browser drag-to-bookmarks-bar
  useEffect(() => {
    if (bookmarkRef.current) {
      bookmarkRef.current.setAttribute('href', bookmarkletUrl);
    }
  }, [bookmarkletUrl, profileMode]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(f12Script);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = f12Script;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  const handleDownloadExtensionZip = async () => {
    setDownloadingExtZip(true);
    try {
      const zipBytes = await generateChromeExtensionZip({
        syncFolderName: safeSyncFolder,
        year,
        endDate: formattedEndDate,
        targetMonth,
        includeSorovnoma,
        includePaymentRegistry,
        downloadForma2Excel,
        defaultGroupId: activeGroup?.id || 'mahalliy-100022',
        accountGroups,
        bogchalar,
      });
      const blob = new Blob([zipBytes.buffer as ArrayBuffer], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `MMTB_UzASBO_Extension_${year}.zip`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingExtZip(false);
    }
  };

  const handleDownloadPythonBundle = async () => {
    setDownloadingZip(true);
    try {
      const zipBytes = await generatePythonCompanionZip(bogchalar, year);
      const blob = new Blob([zipBytes.buffer as ArrayBuffer], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `MMTB_UzASBO_Yuklovchi_${year}.zip`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingZip(false);
    }
  };

  const safeDateTag = formattedEndDate.replace(/\./g, '-');
  const shortAccSuffix = (markazAccountCode.replace(/\D/g, '') || '72035').slice(-5);

  return (
    <div className="space-y-4">
      <section className="bg-white border border-[#DCE3EE] rounded-lg px-4 py-3.5 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div className="space-y-0.5 max-w-2xl">
          <h1 className="text-[15px] font-bold text-[#0B1B34]">
            {profileMode === 'extension'
              ? `Chrome / Edge Kengaytma (v${EXTENSION_VERSION}) va Avto-Sinxron`
              : profileMode === 'markaz'
                ? 'Zaxira F12 skript — UzASBO Markaz profili'
                : `Zaxira F12 skript — ${bogchalar.length} ta MTT`}
          </h1>
          <p className="text-[11.5px] text-slate-500 leading-relaxed">
            {profileMode === 'extension'
              ? `Saytga fayl yuklab o‘tirmaysiz: Chrome/Edge kengaytmasi uzasbo.uz dan Forma №2, G‘azna smetalari, Smetalar reestri MTT kesimi, 32 MTT to‘lovlari va so‘rovnomalarni avtomatik yuklab, sinxron papka orqali dasturga uzatadi.`
              : profileMode === 'markaz'
                ? 'Faqat kengaytma ishlamagan zaxira holatda Markaz akkauntida (isCentralOrgUser) F12 orqali yuklash.'
                : 'Faqat kengaytma ishlamagan zaxira holatda 32 ta MTT ma’lumotlarini F12 / Xatcho‘p orqali yuklash.'}
          </p>
        </div>

        {/* Quiet Legacy Tools Toggle (keeps primary view focused on Extension + Sync) */}
        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start xl:self-center">
          {profileMode !== 'extension' && (
            <button
              type="button"
              onClick={() => setProfileMode('extension')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0F294A] hover:bg-[#163A66] rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <Puzzle className="w-3.5 h-3.5" />
              Kengaytmaga qaytish
            </button>
          )}
          <button
            type="button"
            aria-expanded={showLegacyTabs || profileMode !== 'extension'}
            onClick={() => {
              if (showLegacyTabs && profileMode !== 'extension') {
                setProfileMode('extension');
                setShowLegacyTabs(false);
              } else {
                setShowLegacyTabs((prev) => !prev);
              }
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] font-medium text-slate-600 hover:text-[#0B1B34] bg-[#F4F6FA] hover:bg-[#E7EDF6] border border-[#DCE3EE] rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5 text-[#0F294A]" />
            <span>Zaxira (F12 / Xatcho‘p)</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${
                showLegacyTabs || profileMode !== 'extension' ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>
      </section>

      {(showLegacyTabs || profileMode !== 'extension') && (
        <div
          className="bg-white border border-[#DCE3EE] rounded-lg px-3.5 py-2 flex flex-wrap items-center justify-between gap-2"
          role="tablist"
          aria-label="Zaxira yuklash usullari"
        >
          <span className="text-[11px] text-slate-500">
            Kundalik ishda Chrome kengaytmasi yetarli — quyidagilar faqat zaxira skriptlar:
          </span>
          <div className="inline-flex flex-wrap items-center gap-1 p-0.5 bg-[#F4F6FA] border border-[#DCE3EE] rounded-md">
            <button
              type="button"
              role="tab"
              aria-selected={profileMode === 'extension'}
              onClick={() => setProfileMode('extension')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                profileMode === 'extension' ? 'bg-[#0F294A] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Puzzle className="w-3.5 h-3.5" />
              Kengaytma + Papka
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={profileMode === 'markaz'}
              onClick={() => {
                setProfileMode('markaz');
                setCopied(false);
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                profileMode === 'markaz' ? 'bg-[#0F294A] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Landmark className="w-3.5 h-3.5" />
              Markaz (F12)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={profileMode === 'mtt32'}
              onClick={() => {
                setProfileMode('mtt32');
                setCopied(false);
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                profileMode === 'mtt32' ? 'bg-[#0F294A] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              32 ta MTT (F12)
            </button>
          </div>
        </div>
      )}

      {profileMode === 'extension' ? (
        <div className="space-y-4">
          {/* Top Grid: 1) Extension v2.4.0 Builder + 2) Live Folder Watcher */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
            {/* Step 1: Chrome / Edge Extension v2.4.0 (2-Button Zero-Config + D:\ Folder Picker) */}
            <section className="bg-white border border-[#DCE3EE] rounded-lg overflow-hidden">
              <div className="p-4 border-b border-[#DCE3EE] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <Puzzle className="w-3.5 h-3.5 text-[#0F294A] shrink-0" />
                    <span>1-qadam · 2 tugmali kengaytma · D: disk papkasiga avto-saqlash</span>
                  </div>
                  <h2 className="text-sm font-bold text-[#0B1B34]">
                    MMTB UzASBO Brauzer Kengaytmasi (v{EXTENSION_VERSION})
                  </h2>
                </div>
                <button
                  type="button"
                  disabled={downloadingExtZip}
                  onClick={handleDownloadExtensionZip}
                  className="inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-[#0F294A] hover:bg-[#163A66] disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  {downloadingExtZip ? 'Tayyorlanmoqda...' : `Kengaytmani v${EXTENSION_VERSION} (.zip) yuklash`}
                </button>
              </div>

              {/* Clean Visual Summary of What v2.4.0 Does Automatically */}
              <div className="p-4 bg-[#F7F9FC] border-b border-[#DCE3EE] space-y-3">
                <p className="text-xs text-slate-600 leading-relaxed">
                  Sana, oy, yil va hisob raqamni har safar tanlash shart emas — hammasi <span className="font-semibold text-[#0B1B34]">avtomatik</span> aniqlanadi. Kengaytmada atigi <span className="font-semibold text-[#0B1B34]">2 ta asosiy tugma</span> bor:
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="p-3 bg-white border border-[#DCE3EE] rounded-md">
                    <p className="text-xs font-semibold text-[#0B1B34]">1. Markazni yuklash</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Markaz loginida 1 marta bosing — barcha {accountGroups.length} ta hisob raqam bo‘yicha Forma №2, G‘azna smetalari, Smetalar reestri MTT kesimi va To‘lovlar yuklanadi.
                    </p>
                  </div>
                  <div className="p-3 bg-white border border-[#DCE3EE] rounded-md">
                    <p className="text-xs font-semibold text-[#0B1B34]">2. 32 ta MTT ni yuklash</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Bog‘chalar loginida 1 marta bosing — joriy yil to‘lovlari va joriy oy ish haqi so‘rovnomalari avtomat yuklanadi.
                    </p>
                  </div>
                </div>

                <div className="p-3 bg-white border border-[#DCE3EE] rounded-md flex items-start gap-2.5 text-xs">
                  <HardDrive className="w-4 h-4 text-[#0F294A] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-[#0B1B34]">D: diskdagi istalgan papkani tanlash</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Kengaytma ichidagi <span className="font-mono text-slate-700">Papkani tanlash (D:\)</span> tugmasi orqali D: diskda o‘zingiz istagan papkani bir marta belgilaysiz — fayllar har safar to‘g‘ridan-to‘g‘ri o‘sha yerga tushadi.
                    </p>
                  </div>
                </div>
              </div>

              {/* 3-Step Visual Install / Update Guide */}
              <div className="p-4 space-y-2.5 text-xs text-slate-600">
                <p className="font-semibold text-[#0B1B34]">O‘rnatish yoki yangilash (20 sekund):</p>
                <ol className="space-y-1.5 list-decimal list-inside leading-relaxed">
                  <li>
                    <span className="font-medium text-slate-900">Kengaytmani v{EXTENSION_VERSION} (.zip) yuklash</span> ni bosib, arxivni papkaga oching (avvalgi versiya bo‘lsa, ustidan almashtirib <span className="font-mono text-slate-900">chrome://extensions</span> da yangilang).
                  </li>
                  <li>
                    Tepada <span className="font-medium text-slate-900">MMTB (M)</span> belgisini bosib <span className="font-medium text-slate-900">Papkani tanlash (D:\)</span> orqali D: diskdagi papkangizni belgilang.
                  </li>
                  <li>
                    <span className="font-mono text-slate-900">uzasbo.uz</span> da Markaz yoki 32 MTT loginiga qarab kerakli tugmani 1 marta bosing — saytga hech narsa yuklash shart emas!
                  </li>
                </ol>
              </div>
            </section>

            {/* Step 2: Automatic Sync Folder Watcher (Browser + Local PC Server) */}
            <section className="bg-white border border-[#DCE3EE] rounded-lg overflow-hidden">
              <div className="p-4 border-b border-[#DCE3EE] flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <FolderSync className="w-3.5 h-3.5 text-[#0F294A] shrink-0" />
                    <span>2-qadam · D: diskdagi papkadan yangi fayllarni avtomat o‘qish</span>
                  </div>
                  <h2 className="text-sm font-bold text-[#0B1B34]">
                    Sinxron Papka Kuzatuvchisi
                  </h2>
                </div>
                {(folderSync.isBrowserWatching || folderSync.isLocalSyncWatching) && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md whitespace-nowrap">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    Kuzatilmoqda (3s)
                  </span>
                )}
              </div>

              <div className="p-4 space-y-3.5">
                {/* Mode A: Browser Folder Picker */}
                <div className="p-3.5 bg-[#F7F9FC] border border-[#DCE3EE] rounded-md space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                        <FolderOpen className="w-3.5 h-3.5 text-teal-700" />
                        Brauzer orqali papkani ulash (D: disk / istalgan papka)
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Kengaytmada tanlagan o‘sha <span className="font-mono text-slate-700">D:\...</span> papkangizni tanlang — har 3 soniyada yangi fayllarni tekshirib avtomat ajratib yuklaydi.
                      </p>
                    </div>
                  </div>

                  {folderSync.browserDirName ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-white border border-teal-200 rounded-lg">
                      <div className="text-xs">
                        <span className="text-slate-500">Ulangan papka: </span>
                        <span className="font-mono font-semibold text-teal-900">{folderSync.browserDirName}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={folderSync.onToggleBrowserWatching}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-md cursor-pointer"
                        >
                          {folderSync.isBrowserWatching ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                          {folderSync.isBrowserWatching ? 'To‘xtatish' : 'Davom ettirish'}
                        </button>
                        <button
                          type="button"
                          onClick={folderSync.onScanBrowserFolderNow}
                          disabled={folderSync.isSyncScanning}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 rounded-md cursor-pointer"
                        >
                          <RefreshCw className={`w-3 h-3 ${folderSync.isSyncScanning ? 'animate-spin' : ''}`} />
                          Tekshirish
                        </button>
                        <button
                          type="button"
                          onClick={folderSync.onDisconnectBrowserFolder}
                          className="px-2 py-1 text-[11px] text-slate-500 hover:text-red-600 cursor-pointer"
                          title="Papkani uzish"
                        >
                          Uzish
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2.5">
                      {folderSync.supportsDirectoryPicker && (
                        <button
                          type="button"
                          onClick={folderSync.onConnectBrowserFolder}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0F294A] hover:bg-[#163A66] rounded-md transition-colors cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          D: diskdan papkani ulash (Jonli)
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => manualFolderInputRef.current?.click()}
                        className="text-[11.5px] text-slate-500 hover:text-[#0F294A] underline underline-offset-2 cursor-pointer"
                      >
                        yoki papkani bir marta tanlash (zaxira)
                      </button>
                      <input
                        ref={manualFolderInputRef}
                        type="file"
                        multiple
                        className="hidden"
                        aria-label="Sinxron papkani tanlash"
                        onChange={(e) => {
                          if (e.target.files && e.target.files.length > 0) {
                            folderSync.onManualFolderUpload(e.target.files);
                            e.target.value = '';
                          }
                        }}
                      />
                    </div>
                  )}
                </div>

                {/* Mode B: Local PC Server Watch Folder (for local Windows/Mac deployment) */}
                <div className="p-3.5 bg-[#F7F9FC] border border-[#DCE3EE] rounded-md space-y-2.5">
                  <div>
                    <p className="text-xs font-semibold text-[#0B1B34] flex items-center gap-1.5">
                      <HardDrive className="w-3.5 h-3.5 text-[#0F294A]" />
                      Kompyuter mahalliy papka kuzatuvchisi (Server rejimi)
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Dastur o‘z kompyuteringizda ishlaganda <span className="font-mono text-slate-700">D:\MMTB_UzASBO_Sync</span> manzilini yozib qo‘ysangiz, qayta ruxsat so‘ramasdan doimiy kuzatadi.
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      aria-label="Kompyuter sinxron papka manzili"
                      value={localPathDraft}
                      onChange={(e) => setLocalPathDraft(e.target.value)}
                      placeholder="D:\MMTB_UzASBO_Sync"
                      className="flex-1 px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-600"
                    />
                    <button
                      type="button"
                      onClick={() => folderSync.onUpdateLocalSyncConfig(localPathDraft, true)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg whitespace-nowrap cursor-pointer"
                    >
                      Papkani saqlash / yaratish
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="text-slate-600">
                      Holat:{' '}
                      <span className={folderSync.localSyncExists ? 'font-semibold text-emerald-700' : 'text-slate-500'}>
                        {folderSync.localSyncExists === null
                          ? 'Tekshirilmagan'
                          : folderSync.localSyncExists
                            ? `Mavjud (${folderSync.localSyncFileCount} ta fayl)`
                            : 'Papka hali yaratilmagan'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={folderSync.onScanLocalSyncNow}
                        disabled={folderSync.isSyncScanning}
                        className="inline-flex items-center gap-1 px-2.5 py-1 font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer"
                      >
                        <RefreshCw className={`w-3 h-3 ${folderSync.isSyncScanning ? 'animate-spin' : ''}`} />
                        Hozir tekshirish
                      </button>
                      <button
                        type="button"
                        onClick={folderSync.onToggleLocalSyncWatching}
                        className={`inline-flex items-center gap-1 px-3 py-1 font-medium rounded-md cursor-pointer ${
                          folderSync.isLocalSyncWatching
                            ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                            : 'bg-slate-900 text-white hover:bg-slate-800'
                        }`}
                      >
                        {folderSync.isLocalSyncWatching ? (
                          <>
                            <Pause className="w-3 h-3" />
                            Avto-kuzatish YOQILGAN
                          </>
                        ) : (
                          <>
                            <Play className="w-3 h-3" />
                            Avto-kuzatishni yoqish
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Safety Option */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 text-xs">
                  <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={folderSync.syncAutoImportSmeta}
                      onChange={(e) => folderSync.onToggleSyncAutoImportSmeta(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-teal-700"
                    />
                    <span>Papkadagi Smeta Excel faylini ham avtomat yangilash</span>
                  </label>
                  <span className="text-[11px] text-slate-400">
                    G‘azna o‘zgarishlari hech qachon Smetaga o‘zicha kiritilmaydi (faqat tavsiya)
                  </span>
                </div>
              </div>
            </section>
          </div>

          {/* Bottom Full-Width Card: Auto-Classification & Sync Activity Log */}
          <section className="bg-white border border-[#DCE3EE] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#DCE3EE] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[#0B1B34]">
                  Avto-ajratish va qabul qilingan fayllar jurnali ({folderSync.syncLogs.length})
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Papkaga tushgan har bir fayl turi avtomat aniqlanadi: Markaz JSON → Forma №2 + G‘azna + Reestr MTT · 32 MTT JSON → To‘lov + So‘rovnoma.
                  {folderSync.lastSyncCheckAt ? ` · Oxirgi tekshiruv: ${folderSync.lastSyncCheckAt}` : ''}
                </p>
              </div>
              {folderSync.syncLogs.length > 0 && (
                <button
                  type="button"
                  onClick={folderSync.onClearSyncLogs}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-red-700 bg-slate-50 hover:bg-red-50 border border-slate-200 rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Jurnalni tozalash
                </button>
              )}
            </div>

            {folderSync.syncLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Hali sinxron papkadan fayl qabul qilinmadi. Kengaytma orqali yuklangan fayl papkaga tushishi bilan bu yerda avtomat paydo bo‘ladi.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                      <th className="py-2.5 px-4">Fayl nomi</th>
                      <th className="py-2.5 px-4">Avto-aniqlangan turi</th>
                      <th className="py-2.5 px-4">Natija</th>
                      <th className="py-2.5 px-4">Holat</th>
                      <th className="py-2.5 px-4 text-right">Vaqt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {folderSync.syncLogs.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-mono text-slate-900 whitespace-nowrap">{item.fileName}</td>
                        <td className="py-2.5 px-4 font-medium text-slate-700 whitespace-nowrap">{item.kindLabel}</td>
                        <td className="py-2.5 px-4 text-slate-600">{item.summary}</td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          {item.status === 'imported' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Yuklandi
                            </span>
                          ) : item.status === 'skipped' ? (
                            <span className="text-slate-500">O‘tkazib yuborildi</span>
                          ) : (
                            <span className="text-red-600 font-medium">Xatolik</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          {item.importedAt}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-stretch">
          {/* Option A: 1-Click Bookmarklet + F12 Console Script (2 cols) */}
          <section className="xl:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs text-slate-500 whitespace-nowrap">
                  <Terminal className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                  <span>
                    {profileMode === 'markaz'
                      ? 'Markaz API · GetReportFormN2 + TreasBudget + PaymentRegistry'
                      : 'Zaxira usul · Hech narsa o‘rnatmasdan (20–25 sekundda)'}
                  </span>
                </div>
                <h2 className="text-base font-semibold text-slate-900">
                  {profileMode === 'markaz'
                    ? 'Markaz Bookmarklet va F12 Skripti'
                    : '1-bosish Xatcho‘p (Bookmarklet) va F12 Skripti'}
                </h2>
              </div>

              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Nusxalandi' : 'F12 kodini nusxalash'}
              </button>
            </div>

            {/* Configuration Controls */}
            <div className="px-5 py-4 bg-slate-50/70 border-b border-slate-200 space-y-3">
              {/* Shared Treasury Account Group selector */}
              <div className="flex flex-wrap items-center gap-3 pb-2 border-b border-slate-200/70">
                <label htmlFor="uzasbo-account-group" className="text-xs font-medium text-slate-700 whitespace-nowrap">
                  G‘azna hisob raqami guruhi:
                </label>
                <select
                  id="uzasbo-account-group"
                  value={activeGroup?.id || ''}
                  onChange={(e) => setSelectedGroupId(e.target.value)}
                  className="flex-1 min-w-[260px] max-w-md px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-600"
                >
                  {accountGroups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.centralAccountCode})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <label htmlFor="uzasbo-year" className="text-xs font-medium text-slate-600 whitespace-nowrap">
                    Moliya yili:
                  </label>
                  <input
                    id="uzasbo-year"
                    type="number"
                    value={year}
                    onChange={(e) => setYear(Number(e.target.value) || 2026)}
                    className="w-20 px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <label htmlFor="uzasbo-end-date" className="text-xs font-medium text-slate-600 whitespace-nowrap">
                    {profileMode === 'markaz' ? 'Hisobot sanasi:' : 'To‘lovlar sanasi:'}
                  </label>
                  <input
                    id="uzasbo-end-date"
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900"
                  />
                </div>

                {profileMode === 'mtt32' ? (
                  <div className="flex items-center gap-2">
                    <label htmlFor="uzasbo-target-month" className="text-xs font-medium text-slate-600 whitespace-nowrap">
                      Qaysi oy so‘rovnomasi:
                    </label>
                    <select
                      id="uzasbo-target-month"
                      value={targetMonth}
                      onChange={(e) => {
                        const v = e.target.value;
                        setTargetMonth(v === 'all' ? 'all' : Number(v));
                      }}
                      disabled={!includeSorovnoma}
                      className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-900 disabled:opacity-50"
                    >
                      {MONTHS_UZ.map((m, idx) => (
                        <option key={m} value={idx + 1}>
                          {m}
                        </option>
                      ))}
                      <option value="all">Barcha oylar (yillik)</option>
                    </select>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-2">
                      <label htmlFor="markaz-account-code" className="text-xs font-medium text-slate-600 whitespace-nowrap">
                        Markaz X/R:
                      </label>
                      <input
                        id="markaz-account-code"
                        type="text"
                        value={markazAccountCode}
                        onChange={(e) => setMarkazAccountCode(e.target.value)}
                        className="w-60 px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <label htmlFor="markaz-account-id" className="text-xs font-medium text-slate-600 whitespace-nowrap">
                        Zaxira ID:
                      </label>
                      <input
                        id="markaz-account-id"
                        type="text"
                        placeholder="Avto"
                        value={markazAccountIdStr}
                        onChange={(e) => setMarkazAccountIdStr(e.target.value)}
                        className="w-24 px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                  </>
                )}
              </div>

              {profileMode === 'mtt32' ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeSorovnoma}
                      onChange={(e) => setIncludeSorovnoma(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-teal-700"
                    />
                    <span>So‘rovnoma Excelsini (<span className="font-mono">PrintAsExcel</span>) ham JSON ichiga qo‘shish</span>
                  </label>

                  {includeSorovnoma && (
                    <p className="text-[11px] text-slate-500">
                      20-kun qoidasi: oldingi oyning 20-dan keyin yuborilgan oylik hamda joriy oy avansi bitta oynada olinadi.
                    </p>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includePaymentRegistry}
                      onChange={(e) => setIncludePaymentRegistry(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-teal-700"
                    />
                    <span>To‘lovlar reestri (<span className="font-mono">PaymentRegistry/GetList</span>) ni ham qo‘shish</span>
                  </label>

                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={downloadForma2Excel}
                      onChange={(e) => setDownloadForma2Excel(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-teal-700"
                    />
                    <span>Forma №2 Excel (<span className="font-mono">PrintReportFormN2 .xlsm</span>) ni ham yuklab olish</span>
                  </label>
                </div>
              )}
            </div>

            {/* 1-Click Bookmarklet Strip */}
            <div className="px-5 py-3.5 bg-teal-50/60 border-b border-teal-200/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-0.5 text-xs">
                <p className="font-semibold text-teal-950">F12 ochmasdan 1 bosishda yuklash (Xatcho‘p)</p>
                <p className="text-teal-800/90">
                  O‘ngdagi tugmani sichqoncha bilan ushlab, brauzer xatcho‘plar paneliga (<span className="font-mono">Ctrl+Shift+B</span>) sudrab tashlang. Keyin <span className="font-mono">uzasbo.uz</span> da 1 marta bosing.
                </p>
              </div>
              <a
                ref={bookmarkRef}
                onClick={(e) => e.preventDefault()}
                title="Ushbu tugmani brauzer xatcho‘plar paneliga sudrab tashlang"
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold text-teal-900 bg-white border border-teal-300 hover:bg-teal-50 rounded-lg shadow-2xs whitespace-nowrap shrink-0 cursor-grab active:cursor-grabbing"
              >
                <Bookmark className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span>{profileMode === 'markaz' ? `Markaz (${shortAccSuffix})` : `UzASBO ${monthTag} Yuklash`}</span>
              </a>
            </div>

            {/* Instructions */}
            <div className="px-5 py-4 border-b border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-600">
              <div>
                <p className="font-semibold text-slate-900 mb-1">
                  {profileMode === 'markaz' ? '01. Markaz profiliga kiring' : '01. UzASBO’ga kiring'}
                </p>
                <p>
                  {profileMode === 'markaz'
                    ? 'Chrome/Edge’da uzasbo.uz ga Markaz akkaunti bilan kiring.'
                    : 'Chrome yoki Edge’da uzasbo.uz ga o‘z login-parolingiz bilan kiring.'}
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-900 mb-1">02. Tugmani bosing (yoki F12)</p>
                <p>
                  {profileMode === 'markaz'
                    ? 'Bookmarkletni bosing yoki F12 Console’ga kodni tashlang — Forma №2, TreasBudget va to‘lovlar yuklanadi.'
                    : `Xatcho‘pdagi UzASBO ${monthTag} Yuklash tugmasini bosing — yoki F12 Console’ga kodni tashlang.`}
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-900 mb-1">03. Bitta JSON ni yuklang</p>
                <p>
                  {profileMode === 'markaz' ? (
                    <>
                      Tayyor <span className="font-mono text-slate-800">uzasbo_markaz_{shortAccSuffix}_{year}_{safeDateTag}.json</span> faylini «Forma №2 Sverka» yoki «O‘zgarishlar (G‘azna)» ga yuklang.
                    </>
                  ) : (
                    <>
                      Tayyor <span className="font-mono text-slate-800">uzasbo_32_mtt_{year}_{monthTag}.json</span> faylini «Smeta va Kassa» oynasiga tashlang.
                    </>
                  )}
                </p>
              </div>
            </div>

            {/* Code Block */}
            <div className="p-4 bg-slate-950 text-slate-100 overflow-x-auto max-h-96 flex-1">
              <pre className="text-xs font-mono leading-relaxed whitespace-pre">{f12Script}</pre>
            </div>
          </section>

          {/* Option B: Right Info / Companion Card */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-5">
            {profileMode === 'markaz' ? (
              <div className="space-y-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs text-slate-500 whitespace-nowrap">
                    <Landmark className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    <span>Tasdiqlangan Markaz API’lari</span>
                  </div>
                  <h2 className="text-base font-semibold text-slate-900">Nimalar avtomat tortiladi?</h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Har bir tanlangan shaxsiy hisobvaraq bo‘yicha UzASBO’ning rasmiy JSON/Excel API’lari ishlaydi:
                  </p>
                </div>

                <div className="border-t border-slate-100 pt-3.5 space-y-2.5 text-xs text-slate-600">
                  <div>
                    <p className="font-semibold text-slate-900">1. Shaxsiy hisobvaraqlar</p>
                    <p className="font-mono text-[10.5px] text-slate-500 break-words">
                      POST /api/adm/OrganizationSettlementAccount/GetAsSelectList
                    </p>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-900">2. Forma №2 (JSON + ixtiyoriy .xlsm)</p>
                    <p className="font-mono text-[10.5px] text-slate-500 break-words">
                      POST /api/fin-r/Report/GetReportFormN2
                    </p>
                    <p className="font-mono text-[10.5px] text-slate-500 break-words">
                      POST /api/fin-r/Report/PrintReportFormN2
                    </p>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-900">3. G‘azna smetalari (12 oy tafsiloti)</p>
                    <p className="font-mono text-[10.5px] text-slate-500 break-words">
                      POST /api/treas/TreasBudget/GetList
                    </p>
                    <p className="font-mono text-[10.5px] text-slate-500 break-words">
                      GET /api/treas/TreasBudget/Get/{'{id}'}
                    </p>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-900">4. Markaz to‘lov hujjatlari reestri</p>
                    <p className="font-mono text-[10.5px] text-slate-500 break-words">
                      POST /api/fin/PaymentRegistry/GetList
                    </p>
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-3.5 text-xs text-slate-600 leading-relaxed">
                  <p className="font-semibold text-slate-900 mb-1">Yangi hisob raqam qo‘shish</p>
                  <p>
                    «32 MTT va Lug‘at → Hisob raqam guruhlari» bo‘limida yangi hisob raqam guruhini kiritsangiz, u shu yerdagi ro‘yxatda avtomat chiqadi.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs text-slate-500 whitespace-nowrap">
                    <Package className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    <span>2-usul · Kompyuter paketi</span>
                  </div>
                  <h2 className="text-base font-semibold text-slate-900">Python + Playwright Paketi</h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    32 ta bog‘chaning to‘lov hujjatlari bilan birga barcha <span className="font-mono text-slate-800">PrintAsExcel</span> ish haqi so‘rovnomalarini ham bitta papkaga avtomat yuklab oladi.
                  </p>
                </div>

                <div className="border-t border-slate-100 pt-4 space-y-2 text-xs text-slate-600">
                  <p className="font-semibold text-slate-900">Arxiv tarkibi:</p>
                  <ul className="space-y-1.5 font-mono text-slate-700">
                    <li>bogchalar.py ({bogchalar.length} ta MTT bazasi)</li>
                    <li>uzasbo_worker.py (Edge/Chrome roboti)</li>
                    <li>requirements.txt</li>
                    <li>boshlash.bat (1 bosishda ishga tushirish)</li>
                    <li>README.txt (O‘rnatish yo‘riqnomasi)</li>
                  </ul>
                </div>

                <div className="border-t border-slate-100 pt-4 space-y-2 text-xs text-slate-600">
                  <p className="font-semibold text-slate-900">Bir martalik o‘rnatish:</p>
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg font-mono text-[11px] text-slate-800 space-y-1">
                    <div>pip install -r requirements.txt</div>
                    <div>playwright install chromium</div>
                  </div>
                </div>
              </div>
            )}

            {profileMode === 'mtt32' && (
              <button
                type="button"
                disabled={downloadingZip}
                onClick={handleDownloadPythonBundle}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="w-4 h-4" />
                {downloadingZip ? 'Arxiv yaratilmoqda...' : `MMTB_UzASBO_Yuklovchi_${year}.zip yuklab olish`}
              </button>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
