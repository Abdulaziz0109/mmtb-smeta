import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Building2,
  CheckCircle2,
  Clock,
  Database,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FolderSync,
  KeyRound,
  Landmark,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Table2,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  buildDefaultTreasuryAccountGroups,
  buildTreasuryAccountLookup,
  ClassificationRule,
  DEFAULT_BOGCHALAR,
  DEFAULT_CLASSIFICATION_RULES,
  KindergartenInfo,
  MONTHS_UZ,
  TreasuryAccountGroup,
} from './lib/bogchalar';
import {
  computeSheetVisualDirectives,
  computeSmetaUpdate,
  extractEmbeddedSorovnomalarFromJson,
  inspectSmetaWorkbook,
  parseForma2AndReconcile,
  parseForma2JsonAndReconcile,
  parsePaymentOrdersExcel,
  parsePaymentOrdersJsonPayload,
  parseSorovnomaWorkbook,
  PaymentOrderRow,
  SmetaChangeEntry,
  SmetaWorkbookInfo,
  SorovnomaParsed,
} from './lib/smetaEngine';
import {
  BudgetChangeDoc,
  buildDeltaSmetaChanges,
  createDemoBudgetChangeDocs,
  MarkazPaymentRegistryRow,
  MttRedistributionPlan,
  parseMarkazBundleJson,
  RegistryMatchInfo,
} from './lib/smetaDistribution';
import {
  exportAccountantQoldiqExcel,
  exportNextYearForecastExcel,
  patchSmetaWorkbookBuffer,
} from './lib/xlsmPatcher';
import {
  createDemoForma2Buffer,
  createDemoPaymentOrdersJson,
  createDemoPrevYearSmetaBuffer,
  createDemoSmetaBuffer,
  createDemoSorovnomaBuffers,
} from './lib/demoGenerator';
import {
  computeNextYearForecast,
  DEFAULT_FORECAST_SETTINGS,
  ForecastSettings,
} from './lib/forecastEngine';
import {
  buildNextYearSmetaSnapshotFromForecast,
  FiscalYearRecord,
  loadYearArchive,
  parseArchiveBackup,
  saveYearArchive,
  serializeArchiveBackup,
  YearArchiveStore,
} from './lib/yearArchive';
import {
  AccountantYearQoldiqSnapshot,
  buildAccountantQoldiqSnapshot,
  snapshotToQoldiqViewModel,
} from './lib/accountantSnapshot';
import { formatUpdatedAtUz } from './lib/dateFormat';
import {
  classifyIncomingFile,
  filterNewSyncCandidates,
  getSyncKindLabel,
  makeFileSignature,
  SyncImportLogItem,
} from './lib/syncFolderClassifier';
import { DEFAULT_SYNC_FOLDER_NAME } from './lib/uzasboExtension';
import { SmetaWorkspace } from './components/SmetaWorkspace';
import { AccountantExportSelectionPayload, AppRole, SmetaLedgerView } from './components/SmetaLedgerView';
import { GaznaSmetaView } from './components/GaznaSmetaView';
import { BudgetChangesView } from './components/BudgetChangesView';
import { Forma2SverkaView } from './components/Forma2SverkaView';
import { ForecastAndArchiveView } from './components/ForecastAndArchiveView';
import { FolderSyncBridgeProps, UzasboDownloadView } from './components/UzasboDownloadView';
import { RegistryAndRulesView } from './components/RegistryAndRulesView';
import { AuthGateView, AuthStatusInfo } from './components/AuthGateView';
import { AccountantAccessModal } from './components/AccountantAccessModal';
import { sanitizeGaznaDocsForAccountant } from './lib/gaznaViewHelpers';

type NavKey = 'smeta' | 'ledger' | 'gazna' | 'changes' | 'sverka' | 'forecast' | 'uzasbo' | 'registry';
type AccountantNavKey = 'ledger' | 'gazna';

interface AuthSession {
  role: AppRole;
  token: string;
  expiresAt: number;
}

interface AccountantQoldiqStore {
  activeYear: number;
  lastUpdatedAt: string | null;
  years: Record<number, AccountantYearQoldiqSnapshot>;
}

const STORAGE_KEY_BOGCHALAR = 'mmtb_smeta_bogchalar_v1';
const STORAGE_KEY_RULES = 'mmtb_smeta_rules_v1';
const STORAGE_KEY_ACCOUNT_GROUPS = 'mmtb_smeta_account_groups_v1';
const LS_SYNC_FOLDER_NAME = 'mmtb_smeta_sync_folder_name_v1';
const SS_AUTH_SESSION = 'mmtb_auth_session_v1';
const LS_ECO_LAST_NAV = 'mmtb_eco_last_nav_v1';
const LS_ECO_SIDEBAR_COLLAPSED = 'mmtb_eco_sidebar_collapsed_v1';
const LS_ECO_MARKAZ_WORK = 'mmtb_eco_markaz_work_v1';
const LS_ACC_LAST_YEAR = 'mmtb_acc_last_year_v1';
const LS_ACC_LAST_NAV = 'mmtb_acc_last_nav_v1';

const VALID_ECO_NAVS = new Set<NavKey>([
  'smeta',
  'ledger',
  'gazna',
  'changes',
  'sverka',
  'forecast',
  'uzasbo',
  'registry',
]);

function readSavedEcoNav(): NavKey {
  try {
    const raw = localStorage.getItem(LS_ECO_LAST_NAV) as NavKey | null;
    if (raw && VALID_ECO_NAVS.has(raw)) return raw;
  } catch {
    // ignore
  }
  return 'smeta';
}

function readSavedAccNav(): AccountantNavKey {
  try {
    const raw = localStorage.getItem(LS_ACC_LAST_NAV);
    if (raw === 'gazna' || raw === 'ledger') return raw;
  } catch {
    // ignore
  }
  return 'ledger';
}

interface BrowserDirHandleLike {
  name: string;
  values: () => AsyncIterable<{ kind: string; name: string; getFile?: () => Promise<File> }>;
}

const ECONOMIST_NAV_ITEMS: Array<{ key: NavKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'smeta', label: 'Smeta va Kassa', icon: FileSpreadsheet },
  { key: 'ledger', label: 'Smeta Jadvali', icon: Table2 },
  { key: 'gazna', label: 'G‘azna smetalari', icon: Landmark },
  { key: 'changes', label: '32 MTT Taqsimot', icon: ArrowLeftRight },
  { key: 'sverka', label: 'Forma №2 Sverka', icon: FileCheck2 },
  { key: 'forecast', label: 'Kelasi yil prognozi', icon: TrendingUp },
  { key: 'uzasbo', label: 'Extension va Sinxron', icon: FolderSync },
  { key: 'registry', label: '32 MTT va Lug‘at', icon: Building2 },
];

const ACCOUNTANT_NAV_ITEMS: Array<{ key: AccountantNavKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'ledger', label: 'Qoldiqlar Jadvali', icon: Table2 },
  { key: 'gazna', label: 'G‘azna smetalari', icon: Landmark },
];

function loadSaved<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

function detectLockedPortal(): 'accountant' | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const p = (params.get('portal') || params.get('role') || '').toLowerCase();
    if (
      p === 'buxgalter' ||
      p === 'accountant' ||
      window.location.pathname.toLowerCase().startsWith('/buxgalter')
    ) {
      return 'accountant';
    }
  } catch {
    // Ignore URL parsing errors
  }
  return null;
}

const EMPTY_ARCHIVE_STORE: YearArchiveStore = {
  version: 2,
  activeYear: 2026,
  years: {},
};

export default function App() {
  const lockedPortal = useMemo(() => detectLockedPortal(), []);

  // Server-enforced auth session held STRICTLY in React memory (never persisted to localStorage)
  const [authStatus, setAuthStatus] = useState<AuthStatusInfo | null>(null);
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [accessModalOpen, setAccessModalOpen] = useState(false);

  const role: AppRole = authSession?.role ?? (lockedPortal === 'accountant' ? 'accountant' : 'economist');
  const [activeNav, setActiveNav] = useState<NavKey>(() => readSavedEcoNav());
  const [accountantNav, setAccountantNav] = useState<AccountantNavKey>(() => readSavedAccNav());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(LS_ECO_SIDEBAR_COLLAPSED) === '1';
    } catch {
      return false;
    }
  });
  const [accExportSelection, setAccExportSelection] = useState<AccountantExportSelectionPayload | null>(
    null
  );

  // Isolated Accountant Qoldiq-only store fetched strictly from /api/accountant/qoldiq
  const [accountantStore, setAccountantStore] = useState<AccountantQoldiqStore | null>(null);
  const [accountantSelectedYear, setAccountantSelectedYear] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(LS_ACC_LAST_YEAR));
      if (Number.isInteger(saved) && saved >= 2020 && saved <= 2100) return saved;
    } catch {
      // ignore
    }
    return 2026;
  });

  useEffect(() => {
    if (authSession?.role !== 'economist') return;
    try {
      localStorage.setItem(LS_ECO_LAST_NAV, activeNav);
    } catch {
      // ignore
    }
  }, [activeNav, authSession?.role]);

  useEffect(() => {
    if (authSession?.role !== 'accountant') return;
    try {
      localStorage.setItem(LS_ACC_LAST_NAV, accountantNav);
    } catch {
      // ignore
    }
  }, [accountantNav, authSession?.role]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_ECO_SIDEBAR_COLLAPSED, sidebarCollapsed ? '1' : '0');
    } catch {
      // ignore
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    if (authSession?.role !== 'accountant') return;
    try {
      localStorage.setItem(LS_ACC_LAST_YEAR, String(accountantSelectedYear));
    } catch {
      // ignore
    }
  }, [accountantSelectedYear, authSession?.role]);

  // Economist registry, treasury account groups & rules
  const [bogchalar, setBogchalar] = useState<KindergartenInfo[]>(() =>
    loadSaved(STORAGE_KEY_BOGCHALAR, DEFAULT_BOGCHALAR)
  );
  const [rules, setRules] = useState<ClassificationRule[]>(() =>
    loadSaved(STORAGE_KEY_RULES, DEFAULT_CLASSIFICATION_RULES)
  );
  const [accountGroups, setAccountGroups] = useState<TreasuryAccountGroup[]>(() =>
    loadSaved(STORAGE_KEY_ACCOUNT_GROUPS, buildDefaultTreasuryAccountGroups(DEFAULT_BOGCHALAR))
  );

  const extraAccountLookup = useMemo(
    () => buildTreasuryAccountLookup(accountGroups),
    [accountGroups]
  );

  useEffect(() => {
    if (authSession?.role !== 'economist') return;
    try {
      localStorage.setItem(STORAGE_KEY_BOGCHALAR, JSON.stringify(bogchalar));
    } catch {
      // Ignore storage quota errors
    }
  }, [bogchalar, authSession?.role]);

  useEffect(() => {
    if (authSession?.role !== 'economist') return;
    try {
      localStorage.setItem(STORAGE_KEY_RULES, JSON.stringify(rules));
    } catch {
      // Ignore storage quota errors
    }
  }, [rules, authSession?.role]);

  useEffect(() => {
    if (authSession?.role !== 'economist') return;
    try {
      localStorage.setItem(STORAGE_KEY_ACCOUNT_GROUPS, JSON.stringify(accountGroups));
    } catch {
      // Ignore storage quota errors
    }
  }, [accountGroups, authSession?.role]);

  // Multi-year archive state (loaded ONLY when authenticated as Economist!)
  const [yearArchive, setYearArchive] = useState<YearArchiveStore>(EMPTY_ARCHIVE_STORE);
  const [economistHydrated, setEconomistHydrated] = useState(false);
  const [economistLastUpdatedAt, setEconomistLastUpdatedAt] = useState<string | null>(null);
  const lastSyncedSignatureRef = useRef<string>('');
  const activeYear = yearArchive.activeYear;

  // Uploaded / active workspace files for activeYear (Economist only)
  const [smetaBuffer, setSmetaBuffer] = useState<ArrayBuffer | null>(null);
  const [smetaInfo, setSmetaInfo] = useState<SmetaWorkbookInfo | null>(null);
  const [archivedChanges, setArchivedChanges] = useState<SmetaChangeEntry[]>([]);
  const [paymentRecords, setPaymentRecords] = useState<PaymentOrderRow[]>([]);
  const [paymentWarnings, setPaymentWarnings] = useState<string[]>([]);
  const [sorovnomalar, setSorovnomalar] = useState<SorovnomaParsed[]>([]);
  const [forma2Buffer, setForma2Buffer] = useState<ArrayBuffer | null>(null);
  const [forma2JsonData, setForma2JsonData] = useState<unknown | null>(null);
  const [forma2FileName, setForma2FileName] = useState<string | null>(null);
  const [budgetDocs, setBudgetDocs] = useState<BudgetChangeDoc[]>([]);
  const [redistributionPlans, setRedistributionPlans] = useState<Record<string, MttRedistributionPlan>>({});
  const [markazPaymentRegistry, setMarkazPaymentRegistry] = useState<MarkazPaymentRegistryRow[]>([]);

  // Calculation controls
  const [targetMonths, setTargetMonths] = useState<number[]>([11]);
  const [checkMonth, setCheckMonth] = useState<number>(11);
  const [decPolicy, setDecPolicy] = useState<'Dekabr' | 'Skip'>('Dekabr');
  const [createMissingSheets, setCreateMissingSheets] = useState<boolean>(true);
  const [autoSkritPastMonths, setAutoSkritPastMonths] = useState<boolean>(true);
  const [manualAssignments, setManualAssignments] = useState<Record<string, string>>({});
  const [isExporting, setIsExporting] = useState(false);
  const [isExportingAccountant, setIsExportingAccountant] = useState(false);
  const [isExportingForecast, setIsExportingForecast] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Automatic Sync Folder Watcher state (Browser showDirectoryPicker + Local PC Server Watcher)
  const [syncFolderName, setSyncFolderName] = useState<string>(() => {
    try {
      return localStorage.getItem(LS_SYNC_FOLDER_NAME) || DEFAULT_SYNC_FOLDER_NAME;
    } catch {
      return DEFAULT_SYNC_FOLDER_NAME;
    }
  });
  const browserDirHandleRef = useRef<BrowserDirHandleLike | null>(null);
  const [browserDirName, setBrowserDirName] = useState<string | null>(null);
  const [isBrowserWatching, setIsBrowserWatching] = useState(false);
  const [localSyncPath, setLocalSyncPath] = useState<string>(`~/Downloads/${DEFAULT_SYNC_FOLDER_NAME}`);
  const [localSyncExists, setLocalSyncExists] = useState<boolean | null>(null);
  const [localSyncFileCount, setLocalSyncFileCount] = useState<number>(0);
  const [isLocalSyncWatching, setIsLocalSyncWatching] = useState(false);
  const [syncAutoImportSmeta, setSyncAutoImportSmeta] = useState(false);
  const [isSyncScanning, setIsSyncScanning] = useState(false);
  const [lastSyncCheckAt, setLastSyncCheckAt] = useState<string | null>(null);
  const [syncLogs, setSyncLogs] = useState<SyncImportLogItem[]>([]);
  const processedSyncSigsRef = useRef<Set<string>>(new Set());
  const syncScanLockRef = useRef<boolean>(false);

  const supportsDirectoryPicker =
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';

  useEffect(() => {
    try {
      localStorage.setItem(LS_SYNC_FOLDER_NAME, syncFolderName);
    } catch {
      // ignore storage quota
    }
  }, [syncFolderName]);

  // Next-year forecast controls
  const [forecastConfig, setForecastConfig] = useState<
    Omit<ForecastSettings, 'targetYear' | 'completedMonths'> & { completedMonthsOverride: number | null }
  >({
    ...DEFAULT_FORECAST_SETTINGS,
    completedMonthsOverride: null,
  });

  const activeMonth = useMemo(() => {
    return targetMonths.length > 0 ? Math.max(...targetMonths) : 11;
  }, [targetMonths]);

  const showBanner = useCallback((type: 'ok' | 'err', text: string) => {
    setBannerMsg({ type, text });
    setTimeout(() => {
      setBannerMsg((prev) => (prev?.text === text ? null : prev));
    }, 5500);
  }, []);

  const fetchAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/status');
      if (res.ok) {
        const data = (await res.json()) as AuthStatusInfo;
        setAuthStatus(data);
      }
    } catch {
      // Leave previous status
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAuthStatus();
  }, [fetchAuthStatus]);

  const handleLogout = useCallback(() => {
    try {
      sessionStorage.removeItem(SS_AUTH_SESSION);
    } catch {
      // ignore
    }
    setAuthSession(null);
    setAccessModalOpen(false);
    setMobileMenuOpen(false);
    setEconomistHydrated(false);
    lastSyncedSignatureRef.current = '';
    setYearArchive(EMPTY_ARCHIVE_STORE);
    setSmetaBuffer(null);
    setSmetaInfo(null);
    setArchivedChanges([]);
    setPaymentRecords([]);
    setPaymentWarnings([]);
    setSorovnomalar([]);
    setForma2Buffer(null);
    setForma2JsonData(null);
    setForma2FileName(null);
    setBudgetDocs([]);
    setRedistributionPlans({});
    setMarkazPaymentRegistry([]);
    setManualAssignments({});
    setAccountantStore(null);
    setAccExportSelection(null);
    setBannerMsg(null);
    fetchAuthStatus();
  }, [fetchAuthStatus]);

  const fetchAccountantQoldiq = useCallback(
    async (token: string, notify = false) => {
      try {
        const res = await fetch('/api/accountant/qoldiq', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401) {
          handleLogout();
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as AccountantQoldiqStore;
        setAccountantStore(data);
        setAccountantSelectedYear((prevYear) => {
          if (data.years && data.years[prevYear]) return prevYear;
          if (data.years && data.years[data.activeYear]) return data.activeYear;
          const yearsList = Object.keys(data.years || {}).map(Number).sort((a, b) => b - a);
          return yearsList[0] ?? data.activeYear ?? 2026;
        });
        if (notify) {
          showBanner('ok', `Ma’lumotlar yangilandi (${formatUpdatedAtUz(data.lastUpdatedAt)}).`);
        }
      } catch {
        if (notify) {
          showBanner('err', 'Ma’lumotlarni serverdan yuklab bo‘lmadi.');
        }
      }
    },
    [handleLogout, showBanner]
  );

  const hydrateEconomistWorkspace = useCallback(
    async (token: string) => {
      let storeToUse: YearArchiveStore = loadYearArchive(2026);
      let serverUpdatedAt: string | null = null;
      try {
        const res = await fetch('/api/economist/archive', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401) {
          handleLogout();
          return;
        }
        if (res.ok) {
          const data = (await res.json()) as { archive?: YearArchiveStore | null; updatedAt?: string | null };
          if (data.archive && data.archive.years && Object.keys(data.archive.years).length > 0) {
            storeToUse = data.archive;
          }
          if (data.updatedAt) serverUpdatedAt = data.updatedAt;
        }
      } catch {
        // Fall back to localStorage archive
      }

      const activeRec = storeToUse.years[storeToUse.activeYear];
      const latestSaved =
        serverUpdatedAt ||
        activeRec?.savedAt ||
        Object.values(storeToUse.years)
          .map((y) => y.savedAt)
          .sort()
          .reverse()[0] ||
        null;

      // Restore Economist's last imported Markaz / G'azna / Forma №2 work across page refreshes
      let savedBudgetDocs: BudgetChangeDoc[] = Array.isArray(activeRec?.budgetDocs)
        ? activeRec.budgetDocs
        : [];
      let savedPlans: Record<string, MttRedistributionPlan> = {};
      let savedForma2Json: unknown = null;
      let savedForma2Name: string | null = null;
      try {
        const rawWork = localStorage.getItem(LS_ECO_MARKAZ_WORK);
        if (rawWork) {
          const parsedWork = JSON.parse(rawWork) as {
            budgetDocs?: BudgetChangeDoc[];
            redistributionPlans?: Record<string, MttRedistributionPlan>;
            forma2JsonData?: unknown;
            forma2FileName?: string | null;
          };
          if (savedBudgetDocs.length === 0 && Array.isArray(parsedWork.budgetDocs)) {
            savedBudgetDocs = parsedWork.budgetDocs;
          }
          if (parsedWork.redistributionPlans && typeof parsedWork.redistributionPlans === 'object') {
            savedPlans = parsedWork.redistributionPlans;
          }
          if (parsedWork.forma2JsonData) savedForma2Json = parsedWork.forma2JsonData;
          if (typeof parsedWork.forma2FileName === 'string') savedForma2Name = parsedWork.forma2FileName;
        }
      } catch {
        // ignore corrupt local work cache
      }

      setYearArchive(storeToUse);
      setSmetaBuffer(null);
      setSmetaInfo(activeRec?.smetaInfo ?? null);
      setArchivedChanges(activeRec?.pendingChanges ?? []);
      setPaymentRecords([]);
      setPaymentWarnings([]);
      setSorovnomalar([]);
      setForma2Buffer(null);
      setForma2JsonData(savedForma2Json);
      setForma2FileName(savedForma2Name);
      setBudgetDocs(savedBudgetDocs);
      setRedistributionPlans(savedPlans);
      setManualAssignments({});
      const m =
        typeof activeRec?.activeMonth === 'number' && activeRec.activeMonth >= 1 && activeRec.activeMonth <= 12
          ? activeRec.activeMonth
          : 11;
      setTargetMonths([m]);
      setCheckMonth(m);
      setEconomistLastUpdatedAt(latestSaved);
      setEconomistHydrated(true);
    },
    [handleLogout]
  );

  // Persist Economist's Markaz / G'azna / Forma №2 work across page refreshes
  useEffect(() => {
    if (authSession?.role !== 'economist' || !economistHydrated) return;
    try {
      localStorage.setItem(
        LS_ECO_MARKAZ_WORK,
        JSON.stringify({
          budgetDocs,
          redistributionPlans,
          forma2JsonData,
          forma2FileName,
        })
      );
    } catch {
      // ignore storage quota
    }
  }, [authSession?.role, economistHydrated, budgetDocs, redistributionPlans, forma2JsonData, forma2FileName]);

  const handleAuthenticated = useCallback(
    (session: AuthSession) => {
      try {
        sessionStorage.setItem(SS_AUTH_SESSION, JSON.stringify(session));
      } catch {
        // ignore
      }
      setAuthSession(session);
      if (session.role === 'accountant') {
        setAccountantNav(readSavedAccNav());
        fetchAccountantQoldiq(session.token, false);
      } else {
        setActiveNav(readSavedEcoNav());
        hydrateEconomistWorkspace(session.token);
      }
      fetchAuthStatus();
    },
    [fetchAccountantQoldiq, hydrateEconomistWorkspace, fetchAuthStatus]
  );

  // Restore verified tab session on page refresh (F5) so last screen & selections never disappear
  const restoredSessionRef = useRef(false);
  useEffect(() => {
    if (restoredSessionRef.current) return;
    restoredSessionRef.current = true;

    let cancelled = false;
    const restore = async () => {
      try {
        const raw = sessionStorage.getItem(SS_AUTH_SESSION);
        if (!raw) return;
        const parsed = JSON.parse(raw) as Partial<AuthSession>;
        if (
          !parsed ||
          (parsed.role !== 'economist' && parsed.role !== 'accountant') ||
          typeof parsed.token !== 'string' ||
          typeof parsed.expiresAt !== 'number' ||
          Date.now() >= parsed.expiresAt
        ) {
          sessionStorage.removeItem(SS_AUTH_SESSION);
          return;
        }
        if (lockedPortal === 'accountant' && parsed.role !== 'accountant') {
          return;
        }
        const res = await fetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${parsed.token}` },
        });
        if (!res.ok) {
          sessionStorage.removeItem(SS_AUTH_SESSION);
          return;
        }
        const me = (await res.json()) as { role: AppRole; expiresAt: number };
        if (cancelled) return;
        const verifiedSession: AuthSession = {
          role: me.role,
          token: parsed.token,
          expiresAt: me.expiresAt,
        };
        setAuthSession(verifiedSession);
        if (me.role === 'accountant') {
          setAccountantNav(readSavedAccNav());
          fetchAccountantQoldiq(verifiedSession.token, false);
        } else {
          setActiveNav(readSavedEcoNav());
          hydrateEconomistWorkspace(verifiedSession.token);
        }
      } catch {
        // Leave logged out if server is unreachable or storage invalid
      }
    };
    void restore();
    return () => {
      cancelled = true;
    };
  }, [lockedPortal, fetchAccountantQoldiq, hydrateEconomistWorkspace]);

  const markDataUpdatedNow = useCallback(() => {
    setEconomistLastUpdatedAt(new Date().toISOString());
  }, []);

  // Unrecognized payments filtered for targetMonths
  const unrecognizedPayments = useMemo(() => {
    return paymentRecords.filter(
      (r) => !r.expenseCode && !manualAssignments[r.id] && targetMonths.includes(r.monthIdx)
    );
  }, [paymentRecords, manualAssignments, targetMonths]);

  // Live Smeta computation
  const computed = useMemo(() => {
    if (!smetaInfo) {
      return {
        changes: [],
        pastDiffs: [],
        sheetsToCreate: [],
        totalNewCash: 0,
        unrecognizedCount: unrecognizedPayments.length,
      };
    }
    return computeSmetaUpdate(
      smetaInfo,
      targetMonths,
      paymentRecords,
      sorovnomalar,
      manualAssignments,
      createMissingSheets
    );
  }, [
    smetaInfo,
    targetMonths,
    paymentRecords,
    sorovnomalar,
    manualAssignments,
    createMissingSheets,
    unrecognizedPayments.length,
  ]);

  // Balanced & applied G'azna-klient 32-MTT budget redistributions (Delta / Plus / Minus)
  const distributedBudgetChanges = useMemo(() => {
    return buildDeltaSmetaChanges(smetaInfo, Object.values(redistributionPlans), bogchalar);
  }, [smetaInfo, redistributionPlans, bogchalar]);

  const effectiveChanges = useMemo(() => {
    if (paymentRecords.length > 0 || sorovnomalar.length > 0) {
      return [...computed.changes, ...distributedBudgetChanges];
    }
    if (distributedBudgetChanges.length > 0) {
      const archivedCash = archivedChanges.filter(
        (c) => c.colKey !== 'Delta' && c.colKey !== 'Plus' && c.colKey !== 'Minus'
      );
      return [...archivedCash, ...distributedBudgetChanges];
    }
    return archivedChanges;
  }, [
    paymentRecords.length,
    sorovnomalar.length,
    computed.changes,
    distributedBudgetChanges,
    archivedChanges,
  ]);

  // Sync active year's smetaInfo + pending changes + G'azna docs into multi-year archive (Economist only)
  useEffect(() => {
    if (authSession?.role !== 'economist' || !economistHydrated || !smetaInfo) return;
    setYearArchive((prev) => {
      const existing = prev.years[activeYear];
      const nextRecord: FiscalYearRecord = {
        year: activeYear,
        status:
          existing?.status === 'forecast_draft' && effectiveChanges.length === 0
            ? 'forecast_draft'
            : existing?.status || 'active',
        activeMonth,
        savedAt: economistLastUpdatedAt || existing?.savedAt || new Date().toISOString(),
        smetaInfo,
        pendingChanges: effectiveChanges,
        budgetDocs,
        note: existing?.note,
      };
      return {
        ...prev,
        years: {
          ...prev.years,
          [activeYear]: nextRecord,
        },
      };
    });
  }, [authSession?.role, economistHydrated, smetaInfo, activeYear, activeMonth, effectiveChanges, budgetDocs, economistLastUpdatedAt]);

  useEffect(() => {
    if (authSession?.role !== 'economist' || !economistHydrated) return;
    saveYearArchive(yearArchive);
  }, [yearArchive, authSession?.role, economistHydrated]);

  // Live Forma №2 Reconciliation (supports both Markaz JSON and Excel)
  const forma2Rows = useMemo(() => {
    if (forma2JsonData) {
      return parseForma2JsonAndReconcile(forma2JsonData, smetaInfo, checkMonth, effectiveChanges);
    }
    if (!forma2Buffer) return [];
    return parseForma2AndReconcile(forma2Buffer, smetaInfo, checkMonth, effectiveChanges);
  }, [forma2JsonData, forma2Buffer, smetaInfo, checkMonth, effectiveChanges]);

  // Visual directives for Excel export (skrit past months on matched sheets + yellow tab on error sheets)
  const visualDirectives = useMemo(() => {
    return computeSheetVisualDirectives(
      smetaInfo,
      activeMonth,
      forma2Rows,
      computed.pastDiffs,
      autoSkritPastMonths
    );
  }, [smetaInfo, activeMonth, forma2Rows, computed.pastDiffs, autoSkritPastMonths]);

  const skritSummary = useMemo(() => {
    const vals = Object.values(visualDirectives);
    return {
      collapsedCount: vals.filter((d) => d.collapsePastMonths).length,
      yellowErrorCount: vals.filter((d) => d.status === 'error').length,
    };
  }, [visualDirectives]);

  // Auto-publish sanitized Qoldiq + G'azna snapshots & full Economist archive to server whenever Economist updates data
  useEffect(() => {
    if (authSession?.role !== 'economist' || !economistHydrated) return;
    const yearKeys = Object.keys(yearArchive.years);
    if (yearKeys.length === 0 && budgetDocs.length === 0) return;

    const updatedStamp = economistLastUpdatedAt || new Date().toISOString();
    const signature = JSON.stringify({
      activeYear: yearArchive.activeYear,
      updatedStamp,
      years: yearKeys.map((k) => {
        const r = yearArchive.years[Number(k)];
        return [
          r.year,
          r.activeMonth,
          r.smetaInfo.fileName,
          r.pendingChanges.length,
          (r.budgetDocs || []).length,
        ];
      }),
      activeBudgetDocs: budgetDocs.map(
        (d) =>
          `${d.id}:${d.docSum}:${d.lines.length}:${d.lines.reduce((s, l) => s + (l.orgAllocations?.length || 0), 0)}:${d.alreadyEntered ? 1 : 0}:${d.registryDocNumber || ''}`
      ),
      errorSheets: Object.values(visualDirectives)
        .filter((d) => d.status === 'error')
        .map((d) => d.sheetName),
      accountGroups: accountGroups.map((g) => `${g.id}:${g.name}:${g.centralAccountCode}`),
    });
    if (signature === lastSyncedSignatureRef.current) return;

    const timer = setTimeout(async () => {
      const publishedYears: Record<number, AccountantYearQoldiqSnapshot> = {};
      for (const rec of Object.values(yearArchive.years)) {
        if (!rec.smetaInfo) continue;
        const dirs = rec.year === activeYear ? visualDirectives : {};
        const docsForYear = rec.year === activeYear ? budgetDocs : rec.budgetDocs;
        publishedYears[rec.year] = buildAccountantQoldiqSnapshot(
          rec.smetaInfo,
          rec.pendingChanges,
          bogchalar,
          rec.year,
          rec.activeMonth,
          dirs,
          rec.savedAt || updatedStamp,
          accountGroups,
          docsForYear
        );
      }

      if (!publishedYears[activeYear] && budgetDocs.length > 0) {
        publishedYears[activeYear] = buildAccountantQoldiqSnapshot(
          null,
          [],
          bogchalar,
          activeYear,
          activeMonth,
          {},
          updatedStamp,
          accountGroups,
          budgetDocs
        );
      }

      try {
        const headers = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authSession.token}`,
        };
        const [qRes] = await Promise.all([
          fetch('/api/economist/publish-qoldiq', {
            method: 'PUT',
            headers,
            body: JSON.stringify({
              activeYear: yearArchive.activeYear,
              years: publishedYears,
              updatedAt: updatedStamp,
            }),
          }),
          fetch('/api/economist/archive', {
            method: 'PUT',
            headers,
            body: JSON.stringify({
              archive: yearArchive,
              updatedAt: updatedStamp,
            }),
          }),
        ]);
        if (qRes.ok) {
          lastSyncedSignatureRef.current = signature;
          setAuthStatus((prev) => (prev ? { ...prev, lastUpdatedAt: updatedStamp } : prev));
        }
      } catch {
        // Non-blocking sync error; local archive stays intact
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [
    authSession,
    economistHydrated,
    yearArchive,
    activeYear,
    activeMonth,
    bogchalar,
    accountGroups,
    budgetDocs,
    visualDirectives,
    economistLastUpdatedAt,
  ]);

  // Active Accountant Qoldiq + G'azna view model
  const activeAccountantSnapshot = useMemo(() => {
    if (!accountantStore) return null;
    return accountantStore.years[accountantSelectedYear] ?? null;
  }, [accountantStore, accountantSelectedYear]);

  const accountantViewModel = useMemo(() => {
    if (!activeAccountantSnapshot) return null;
    return snapshotToQoldiqViewModel(activeAccountantSnapshot);
  }, [activeAccountantSnapshot]);

  const economistGaznaDocs = useMemo(
    () => sanitizeGaznaDocsForAccountant(budgetDocs),
    [budgetDocs]
  );

  const accountantSelectableYears = useMemo(() => {
    if (!accountantStore?.years) return [accountantSelectedYear];
    const ys = Object.keys(accountantStore.years).map(Number).sort((a, b) => b - a);
    return ys.length > 0 ? ys : [accountantSelectedYear];
  }, [accountantStore, accountantSelectedYear]);

  const effectiveLastUpdatedAt =
    role === 'accountant'
      ? accountantStore?.lastUpdatedAt ?? activeAccountantSnapshot?.updatedAt ?? authStatus?.lastUpdatedAt ?? null
      : economistLastUpdatedAt ?? authStatus?.lastUpdatedAt ?? null;

  // Sorted archive records & prior-year lookup for next-year forecasting
  const sortedArchiveYears = useMemo(() => {
    return Object.values(yearArchive.years).sort((a, b) => b.year - a.year);
  }, [yearArchive.years]);

  const selectableYears = useMemo(() => {
    const set = new Set<number>([activeYear, ...Object.keys(yearArchive.years).map(Number)]);
    return Array.from(set).sort((a, b) => b - a);
  }, [activeYear, yearArchive.years]);

  const priorYearRecord = useMemo(() => {
    const prev = yearArchive.years[activeYear - 1];
    return prev && prev.smetaInfo ? prev : null;
  }, [yearArchive.years, activeYear]);

  const effectiveForecastSettings: ForecastSettings = useMemo(
    () => ({
      targetYear: activeYear + 1,
      completedMonths: forecastConfig.completedMonthsOverride ?? activeMonth,
      salaryIndexPct: forecastConfig.salaryIndexPct,
      utilityIndexPct: forecastConfig.utilityIndexPct,
      otherIndexPct: forecastConfig.otherIndexPct,
      reservePct: forecastConfig.reservePct,
      reallocateMode: forecastConfig.reallocateMode,
      roundingUnit: forecastConfig.roundingUnit,
      usePriorYearTrend: forecastConfig.usePriorYearTrend,
    }),
    [activeYear, activeMonth, forecastConfig]
  );

  const nextYearForecast = useMemo(() => {
    if (!smetaInfo) return null;
    return computeNextYearForecast(
      smetaInfo,
      effectiveChanges,
      bogchalar,
      activeYear,
      effectiveForecastSettings,
      priorYearRecord
        ? {
            year: priorYearRecord.year,
            smetaInfo: priorYearRecord.smetaInfo,
            pendingChanges: priorYearRecord.pendingChanges,
          }
        : null
    );
  }, [smetaInfo, effectiveChanges, bogchalar, activeYear, effectiveForecastSettings, priorYearRecord]);

  // Year switching & archive handlers
  const handleSelectYear = (year: number) => {
    if (year === activeYear) return;
    const rec = yearArchive.years[year];
    setYearArchive((prev) => ({ ...prev, activeYear: year }));
    setSmetaBuffer(null);
    setSmetaInfo(rec?.smetaInfo ?? null);
    setArchivedChanges(rec?.pendingChanges ?? []);
    setPaymentRecords([]);
    setPaymentWarnings([]);
    setSorovnomalar([]);
    setForma2Buffer(null);
    setForma2JsonData(null);
    setForma2FileName(null);
    setBudgetDocs(rec?.budgetDocs ?? []);
    setRedistributionPlans({});
    setManualAssignments({});
    const nextMonth = rec?.activeMonth ?? 1;
    setTargetMonths([nextMonth]);
    setCheckMonth(nextMonth);
    setForecastConfig((prev) => ({ ...prev, completedMonthsOverride: null }));
    showBanner(
      'ok',
      rec
        ? `${year}-yil arxivi ochildi (${rec.smetaInfo.fileName}). Oldingi yillar saqlanib qoldi.`
        : `${year}-yil bo‘sh ish maydoni ochildi. Yangi yil smetasini yuklashingiz mumkin.`
    );
  };

  const handleOpenEmptyYear = (year: number) => {
    setYearArchive((prev) => ({ ...prev, activeYear: year }));
    setSmetaBuffer(null);
    setSmetaInfo(null);
    setArchivedChanges([]);
    setPaymentRecords([]);
    setPaymentWarnings([]);
    setSorovnomalar([]);
    setForma2Buffer(null);
    setForma2JsonData(null);
    setForma2FileName(null);
    setBudgetDocs([]);
    setRedistributionPlans({});
    setManualAssignments({});
    setTargetMonths([1]);
    setCheckMonth(1);
    setForecastConfig((prev) => ({ ...prev, completedMonthsOverride: null }));
    setActiveNav('smeta');
    showBanner('ok', `${year}-yil uchun yangi bo‘sh oyna ochildi. Oldingi yillar arxivda saqlanadi.`);
  };

  const handleTransitionToNextYear = () => {
    if (!nextYearForecast) return;
    const targetYear = nextYearForecast.targetYear;
    const snapshot = buildNextYearSmetaSnapshotFromForecast(nextYearForecast);
    const nowIso = new Date().toISOString();
    const nextRecord: FiscalYearRecord = {
      year: targetYear,
      status: 'forecast_draft',
      activeMonth: 1,
      savedAt: nowIso,
      smetaInfo: snapshot,
      pendingChanges: [],
      note: `${activeYear}-yil prognozi asosida yaratilgan (${nextYearForecast.byCode.length} ta modda)`,
    };

    setYearArchive((prev) => {
      const updatedCurrent = prev.years[activeYear]
        ? { ...prev.years[activeYear], status: 'archived' as const }
        : undefined;
      return {
        ...prev,
        activeYear: targetYear,
        years: {
          ...prev.years,
          ...(updatedCurrent ? { [activeYear]: updatedCurrent } : {}),
          [targetYear]: nextRecord,
        },
      };
    });

    setSmetaBuffer(null);
    setSmetaInfo(snapshot);
    setArchivedChanges([]);
    setPaymentRecords([]);
    setPaymentWarnings([]);
    setSorovnomalar([]);
    setForma2Buffer(null);
    setForma2JsonData(null);
    setForma2FileName(null);
    setBudgetDocs([]);
    setRedistributionPlans({});
    setManualAssignments({});
    setTargetMonths([1]);
    setCheckMonth(1);
    setEconomistLastUpdatedAt(nowIso);
    setForecastConfig((prev) => ({ ...prev, completedMonthsOverride: null }));
    showBanner(
      'ok',
      `${targetYear}-yil prognoz smetasi arxivga qo‘shildi va ochildi. ${activeYear}-yil va oldingi yillar arxivda saqlanib qoldi.`
    );
  };

  const handleExportForecastExcel = async () => {
    if (!nextYearForecast) return;
    setIsExportingForecast(true);
    try {
      const bytes = await exportNextYearForecastExcel(nextYearForecast);
      const blob = new Blob([bytes.buffer as ArrayBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Smeta_Prognoz_${nextYearForecast.targetYear}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      showBanner(
        'ok',
        `Smeta_Prognoz_${nextYearForecast.targetYear}.xlsx tayyorlandi (oylar kesimida faqat 1 ta Smeta ustuni + Tavsiyalar varag‘i).`
      );
    } catch {
      showBanner('err', 'Prognoz Excel faylini yaratishda xatolik yuz berdi.');
    } finally {
      setIsExportingForecast(false);
    }
  };

  const handleBackupArchiveJson = () => {
    const jsonText = serializeArchiveBackup(yearArchive, bogchalar, rules);
    const yearsList = Object.keys(yearArchive.years).sort().join('-');
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MMTB_Smeta_Arxiv_${yearsList || activeYear}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showBanner(
      'ok',
      `Barcha yillar arxivi (${Object.keys(yearArchive.years).length} ta yil) JSON zaxira fayliga saqlandi.`
    );
  };

  const handleRestoreArchiveJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseArchiveBackup(text);
      if (!parsed) {
        showBanner('err', 'Noto‘g‘ri arxiv fayli. MMTB Smeta zaxira (.json) faylini tanlang.');
        return;
      }
      const nextStore: YearArchiveStore = {
        version: 2,
        activeYear: parsed.activeYear,
        years: parsed.years,
      };
      setYearArchive(nextStore);
      const activeRec = parsed.years[parsed.activeYear];
      setSmetaBuffer(null);
      setSmetaInfo(activeRec?.smetaInfo ?? null);
      setArchivedChanges(activeRec?.pendingChanges ?? []);
      setPaymentRecords([]);
      setSorovnomalar([]);
      setForma2Buffer(null);
      setForma2JsonData(null);
      setBudgetDocs([]);
      setRedistributionPlans({});
      if (parsed.bogchalar) setBogchalar(parsed.bogchalar);
      if (parsed.rules) setRules(parsed.rules);
      const m = activeRec?.activeMonth ?? 11;
      setTargetMonths([m]);
      setCheckMonth(m);
      markDataUpdatedNow();
      showBanner(
        'ok',
        `Arxiv tiklandi (${Object.keys(parsed.years).length} ta moliya yili yuklandi).`
      );
    } catch {
      showBanner('err', 'Arxiv faylini o‘qishda xatolik yuz berdi.');
    }
  };

  // Handlers
  const handleUploadSmeta = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const info = inspectSmetaWorkbook(file.name, buf);
      setSmetaBuffer(buf);
      setSmetaInfo(info);
      setArchivedChanges([]);
      markDataUpdatedNow();
      showBanner('ok', `${file.name} (${activeYear}-yil) yuklandi (${info.sheetNames.length} ta varaq aniqlandi).`);
    } catch {
      showBanner('err', 'Smeta faylini o‘qishda xatolik yuz berdi. .xlsm yoki .xlsx fayl ekanini tekshiring.');
    }
  };

  const handleUploadPayments = async (files: FileList) => {
    const addedRecords: PaymentOrderRow[] = [];
    const addedWarnings: string[] = [];
    const addedSorovnomalar: SorovnomaParsed[] = [];

    for (const file of Array.from(files)) {
      try {
        if (file.name.toLowerCase().endsWith('.json')) {
          const text = await file.text();
          const json = JSON.parse(text);
          const parsed = parsePaymentOrdersJsonPayload(file.name, json, bogchalar, rules, extraAccountLookup);
          addedRecords.push(...parsed.records);
          addedWarnings.push(...parsed.warnings);

          const embedded = extractEmbeddedSorovnomalarFromJson(json, bogchalar, decPolicy);
          if (embedded.length > 0) {
            addedSorovnomalar.push(...embedded);
          }
        } else {
          const buf = await file.arrayBuffer();
          const parsed = parsePaymentOrdersExcel(file.name, buf, bogchalar, rules, extraAccountLookup);
          addedRecords.push(...parsed.records);
          addedWarnings.push(...parsed.warnings);
        }
      } catch {
        addedWarnings.push(`${file.name} faylini o‘qib bo‘lmadi.`);
      }
    }

    setPaymentRecords((prev) => {
      const existingIds = new Set(prev.map((r) => r.id));
      return [...prev, ...addedRecords.filter((r) => !existingIds.has(r.id))];
    });
    if (addedSorovnomalar.length > 0) {
      setSorovnomalar((prev) => {
        const existingIds = new Set(prev.map((s) => s.id));
        return [...prev, ...addedSorovnomalar.filter((s) => !existingIds.has(s.id))];
      });
    }
    if (addedWarnings.length > 0) {
      setPaymentWarnings((prev) => [...prev, ...addedWarnings]);
    }
    if (addedRecords.length > 0 || addedSorovnomalar.length > 0) {
      markDataUpdatedNow();
    }
    if (addedSorovnomalar.length > 0) {
      showBanner(
        'ok',
        `${addedRecords.length} ta to‘lov hujjati va ${addedSorovnomalar.length} ta ish haqi so‘rovnomasi bitta fayldan yuklandi.`
      );
    } else {
      showBanner('ok', `${addedRecords.length} ta to‘lov hujjati tahlil qilindi.`);
    }
  };

  const handleUploadSorovnomalar = async (files: FileList) => {
    const added: SorovnomaParsed[] = [];
    for (const file of Array.from(files)) {
      try {
        const buf = await file.arrayBuffer();
        const parsed = parseSorovnomaWorkbook(file.name, buf, bogchalar, decPolicy);
        if (parsed) added.push(parsed);
      } catch {
        // Skip invalid files gracefully
      }
    }
    setSorovnomalar((prev) => {
      const existingIds = new Set(prev.map((s) => s.id));
      return [...prev, ...added.filter((s) => !existingIds.has(s.id))];
    });
    if (added.length > 0) markDataUpdatedNow();
    showBanner('ok', `${added.length} ta ish haqi so‘rovnomasi yuklandi.`);
  };

  const handleImportMarkazJson = async (file: File) => {
    try {
      const text = await file.text();
      const raw = JSON.parse(text);
      const bundle = parseMarkazBundleJson(raw);

      if (!bundle.hasForma2 && bundle.budgetDocs.length === 0 && bundle.paymentRegistryRows.length === 0) {
        showBanner(
          'err',
          `${file.name} ichida Forma №2 (GetReportFormN2), TreasBudget yoki PaymentRegistry ma’lumotlari topilmadi.`
        );
        return;
      }

      if (bundle.hasForma2) {
        setForma2JsonData(bundle.forma2Raw);
        setForma2Buffer(null);
        setForma2FileName(file.name);
      }

      if (bundle.budgetDocs.length > 0) {
        setBudgetDocs((prev) => {
          const map = new Map(prev.map((d) => [d.id, d]));
          for (const d of bundle.budgetDocs) {
            const existing = map.get(d.id);
            map.set(d.id, {
              ...d,
              alreadyEntered: bundle.hasRegistryMatch
                ? Boolean(d.alreadyEntered)
                : existing?.alreadyEntered ?? d.alreadyEntered ?? false,
              registryDocId: bundle.hasRegistryMatch
                ? d.registryDocId
                : d.registryDocId ?? existing?.registryDocId,
              registryDocNumber: bundle.hasRegistryMatch
                ? d.registryDocNumber
                : d.registryDocNumber ?? existing?.registryDocNumber,
              registryStatus: bundle.hasRegistryMatch
                ? d.registryStatus
                : d.registryStatus ?? existing?.registryStatus,
            });
          }
          return Array.from(map.values());
        });
      }

      if (bundle.paymentRegistryRows.length > 0) {
        setMarkazPaymentRegistry(bundle.paymentRegistryRows);
      }

      markDataUpdatedNow();
      const parts: string[] = [];
      if (bundle.hasForma2) parts.push(`Forma №2 (${bundle.forma2Count} qator)`);
      if (bundle.budgetDocs.length > 0) {
        if (bundle.hasRegistryMatch) {
          const enteredCount = bundle.budgetDocs.filter((d) => d.alreadyEntered).length;
          parts.push(
            `G‘azna smetalari (${bundle.budgetDocs.length} ta · Terilgan: ${enteredCount}, Terilmagan: ${bundle.budgetDocs.length - enteredCount})`
          );
        } else {
          parts.push(`G‘azna smetalari (${bundle.budgetDocs.length} ta)`);
        }
      }
      if (bundle.paymentRegistryRows.length > 0) parts.push(`To‘lovlar reestri (${bundle.paymentRegistryRows.length} ta)`);
      showBanner('ok', `${file.name} yuklandi: ${parts.join(', ')}.`);
    } catch {
      showBanner('err', `${file.name} JSON faylini o‘qishda xatolik yuz berdi.`);
    }
  };

  const handleUploadForma2 = async (file: File) => {
    if (file.name.toLowerCase().endsWith('.json')) {
      await handleImportMarkazJson(file);
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      setForma2Buffer(buf);
      setForma2JsonData(null);
      setForma2FileName(file.name);
      markDataUpdatedNow();
      showBanner('ok', `Forma №2 (${file.name}) yuklandi va solishtirildi.`);
    } catch {
      showBanner('err', 'Forma №2 faylini o‘qishda xatolik yuz berdi.');
    }
  };

  const handleAddManualBudgetDoc = (doc: BudgetChangeDoc) => {
    setBudgetDocs((prev) => [doc, ...prev]);
    markDataUpdatedNow();
    showBanner('ok', `G‘azna-klient hujjati (${doc.treasBudgetId || doc.docNumber}) qo‘shildi.`);
  };

  const handleToggleBudgetDocEntered = (docId: string) => {
    setBudgetDocs((prev) =>
      prev.map((d) => (d.id === docId ? { ...d, alreadyEntered: !d.alreadyEntered } : d))
    );
    markDataUpdatedNow();
  };

  const handleApplyRegistryMatches = (
    matches: Map<string, RegistryMatchInfo>,
    markUnmatchedAsPending: boolean
  ) => {
    if (matches.size === 0) return;
    let matchedCount = 0;
    const nextDocs = budgetDocs.map((d) => {
      const tid = String(d.treasBudgetId || '').replace(/\D/g, '');
      const id = String(d.id || '').replace(/\D/g, '');
      const hit = (tid && matches.get(tid)) || (id && matches.get(id));
      if (hit) {
        matchedCount += 1;
        let nextLines = d.lines;
        if (hit.detailLines && hit.detailLines.length > 0) {
          if (d.lines.length === 0) {
            nextLines = hit.detailLines;
          } else {
            const bySheet = new Map(hit.detailLines.map((l) => [l.sheet, l]));
            nextLines = d.lines.map((line) => {
              const regLine = bySheet.get(line.sheet);
              if (regLine?.orgAllocations && regLine.orgAllocations.length > 0) {
                return { ...line, orgAllocations: regLine.orgAllocations };
              }
              return line;
            });
          }
        }
        return {
          ...d,
          lines: nextLines,
          alreadyEntered: true,
          registryDocId: hit.registryDocId || d.registryDocId,
          registryDocNumber: hit.registryDocNumber || d.registryDocNumber,
          registryStatus: hit.registryStatus || d.registryStatus,
        };
      }
      if (markUnmatchedAsPending) {
        return {
          ...d,
          alreadyEntered: false,
          registryDocId: undefined,
          registryDocNumber: undefined,
          registryStatus: undefined,
        };
      }
      return d;
    });
    const totalEntered = nextDocs.filter((d) => d.alreadyEntered).length;
    const totalPending = nextDocs.length - totalEntered;
    setBudgetDocs(nextDocs);
    markDataUpdatedNow();
    showBanner(
      'ok',
      `Smetalar reestri solishtirildi (${matchedCount} ta mos keldi): jami ${totalEntered} ta «Terilgan», ${totalPending} ta «Terilmagan».`
    );
  };

  // Automatic Sync Folder Ingestion Engine (classifies & routes Markaz JSON, 32 MTT JSON, Forma №2, So‘rovnoma, optional Smeta)
  const ingestIncomingSyncFiles = useCallback(
    async (
      files: File[],
      source: 'browser_folder' | 'local_server' | 'manual_folder',
      forceAll = false
    ) => {
      if (files.length === 0) return;

      const candidates = files.map((file) => ({
        name: file.name,
        size: file.size,
        lastModified: file.lastModified || Date.now(),
        signature: makeFileSignature(file.name, file.size, file.lastModified || 0),
        file,
      }));

      const toProcess = forceAll
        ? candidates
            .filter((c) => classifyIncomingFile(c.name) !== 'ignored' || c.name.toLowerCase().endsWith('.json'))
            .sort((a, b) => a.lastModified - b.lastModified || a.name.localeCompare(b.name))
        : filterNewSyncCandidates(candidates, processedSyncSigsRef.current).map((c) => {
            const found = candidates.find((x) => x.signature === c.signature)!;
            return found;
          });

      if (toProcess.length === 0) return;

      let importedCount = 0;
      const newLogs: SyncImportLogItem[] = [];
      const nowTime = new Date().toLocaleTimeString('uz-UZ', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      for (const item of toProcess) {
        const { file, signature } = item;
        processedSyncSigsRef.current.add(signature);

        try {
          const isJson = file.name.toLowerCase().endsWith('.json');
          let parsedJson: unknown = undefined;
          if (isJson) {
            const text = await file.text();
            parsedJson = JSON.parse(text);
          }

          const kind = classifyIncomingFile(file.name, parsedJson);

          if (kind === 'markaz_bundle' && parsedJson !== undefined) {
            const bundle = parseMarkazBundleJson(parsedJson);
            if (!bundle.hasForma2 && bundle.budgetDocs.length === 0 && bundle.paymentRegistryRows.length === 0) {
              newLogs.push({
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                fileName: file.name,
                kind,
                kindLabel: getSyncKindLabel(kind),
                summary: 'Markaz ma’lumotlari topilmadi',
                status: 'skipped',
                importedAt: nowTime,
                source,
              });
              continue;
            }
            if (bundle.hasForma2) {
              setForma2JsonData(bundle.forma2Raw);
              setForma2Buffer(null);
              setForma2FileName(file.name);
            }
            if (bundle.budgetDocs.length > 0) {
              // Advisory-only: NEVER auto-applies G‘azna changes into Smeta
              setBudgetDocs((prev) => {
                const map = new Map(prev.map((d) => [d.id, d]));
                for (const d of bundle.budgetDocs) {
                  const existing = map.get(d.id);
                  map.set(d.id, {
                    ...d,
                    alreadyEntered: bundle.hasRegistryMatch
                      ? Boolean(d.alreadyEntered)
                      : existing?.alreadyEntered ?? d.alreadyEntered ?? false,
                    registryDocId: bundle.hasRegistryMatch
                      ? d.registryDocId
                      : d.registryDocId ?? existing?.registryDocId,
                    registryDocNumber: bundle.hasRegistryMatch
                      ? d.registryDocNumber
                      : d.registryDocNumber ?? existing?.registryDocNumber,
                    registryStatus: bundle.hasRegistryMatch
                      ? d.registryStatus
                      : d.registryStatus ?? existing?.registryStatus,
                  });
                }
                return Array.from(map.values());
              });
            }
            if (bundle.paymentRegistryRows.length > 0) {
              setMarkazPaymentRegistry(bundle.paymentRegistryRows);
            }
            const parts: string[] = [];
            if (bundle.hasForma2) parts.push(`Forma №2 (${bundle.forma2Count})`);
            if (bundle.budgetDocs.length > 0) {
              if (bundle.hasRegistryMatch) {
                const enteredCount = bundle.budgetDocs.filter((d) => d.alreadyEntered).length;
                parts.push(
                  `G‘azna (${bundle.budgetDocs.length} ta · ${enteredCount} terilgan)`
                );
              } else {
                parts.push(`G‘azna (${bundle.budgetDocs.length} ta)`);
              }
            }
            if (bundle.paymentRegistryRows.length > 0) parts.push(`To‘lovlar (${bundle.paymentRegistryRows.length} ta)`);
            importedCount += 1;
            newLogs.push({
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              fileName: file.name,
              kind,
              kindLabel: getSyncKindLabel(kind),
              summary: parts.join(' · '),
              status: 'imported',
              importedAt: nowTime,
              source,
            });
          } else if (kind === 'mtt32_payments' && parsedJson !== undefined) {
            const parsed = parsePaymentOrdersJsonPayload(file.name, parsedJson, bogchalar, rules, extraAccountLookup);
            const embedded = extractEmbeddedSorovnomalarFromJson(parsedJson, bogchalar, decPolicy);
            if (parsed.records.length > 0) {
              setPaymentRecords((prev) => {
                const existingIds = new Set(prev.map((r) => r.id));
                return [...prev, ...parsed.records.filter((r) => !existingIds.has(r.id))];
              });
            }
            if (embedded.length > 0) {
              setSorovnomalar((prev) => {
                const existingIds = new Set(prev.map((s) => s.id));
                return [...prev, ...embedded.filter((s) => !existingIds.has(s.id))];
              });
            }
            if (parsed.warnings.length > 0) {
              setPaymentWarnings((prev) => [...prev, ...parsed.warnings]);
            }
            importedCount += 1;
            newLogs.push({
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              fileName: file.name,
              kind,
              kindLabel: getSyncKindLabel(kind),
              summary: `${parsed.records.length} ta to‘lov · ${embedded.length} ta so‘rovnoma`,
              status: 'imported',
              importedAt: nowTime,
              source,
            });
          } else if (kind === 'forma2_excel') {
            const buf = await file.arrayBuffer();
            setForma2Buffer(buf);
            setForma2JsonData(null);
            setForma2FileName(file.name);
            importedCount += 1;
            newLogs.push({
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              fileName: file.name,
              kind,
              kindLabel: getSyncKindLabel(kind),
              summary: 'Forma №2 Sverka bo‘limiga yuklandi',
              status: 'imported',
              importedAt: nowTime,
              source,
            });
          } else if (kind === 'sorovnoma_excel') {
            const buf = await file.arrayBuffer();
            const parsed = parseSorovnomaWorkbook(file.name, buf, bogchalar, decPolicy);
            if (parsed) {
              setSorovnomalar((prev) => {
                const existingIds = new Set(prev.map((s) => s.id));
                return existingIds.has(parsed.id) ? prev : [...prev, parsed];
              });
              importedCount += 1;
              newLogs.push({
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                fileName: file.name,
                kind,
                kindLabel: getSyncKindLabel(kind),
                summary: `${parsed.bogchaNum || '?'}-MTT so‘rovnomasi yuklandi`,
                status: 'imported',
                importedAt: nowTime,
                source,
              });
            } else {
              newLogs.push({
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                fileName: file.name,
                kind,
                kindLabel: getSyncKindLabel(kind),
                summary: 'So‘rovnoma tuzilmasi aniqlanmadi',
                status: 'skipped',
                importedAt: nowTime,
                source,
              });
            }
          } else if (kind === 'smeta_excel') {
            if (!syncAutoImportSmeta) {
              newLogs.push({
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                fileName: file.name,
                kind,
                kindLabel: getSyncKindLabel(kind),
                summary: 'Smeta avto-yangilash o‘chirilgan (sozlamadan yoqish mumkin)',
                status: 'skipped',
                importedAt: nowTime,
                source,
              });
            } else {
              const buf = await file.arrayBuffer();
              const info = inspectSmetaWorkbook(file.name, buf);
              setSmetaBuffer(buf);
              setSmetaInfo(info);
              setArchivedChanges([]);
              importedCount += 1;
              newLogs.push({
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                fileName: file.name,
                kind,
                kindLabel: getSyncKindLabel(kind),
                summary: `${info.sheetNames.length} ta varaq bilan Smeta yangilandi`,
                status: 'imported',
                importedAt: nowTime,
                source,
              });
            }
          } else {
            newLogs.push({
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              fileName: file.name,
              kind: 'ignored',
              kindLabel: getSyncKindLabel('ignored'),
              summary: 'UzASBO fayli emas — e’tiborsiz qoldirildi',
              status: 'skipped',
              importedAt: nowTime,
              source,
            });
          }
        } catch {
          newLogs.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            fileName: file.name,
            kind: 'ignored',
            kindLabel: 'Xatolik',
            summary: 'Faylni tahlil qilib bo‘lmadi',
            status: 'error',
            importedAt: nowTime,
            source,
          });
        }
      }

      if (newLogs.length > 0) {
        setSyncLogs((prev) => [...newLogs.reverse(), ...prev].slice(0, 60));
      }
      if (importedCount > 0) {
        markDataUpdatedNow();
        showBanner('ok', `Avto-sinxronizatsiya: ${importedCount} ta yangi fayl avtomat ajratib yuklandi.`);
      }
    },
    [bogchalar, rules, extraAccountLookup, decPolicy, syncAutoImportSmeta, markDataUpdatedNow, showBanner]
  );

  const scanBrowserSyncFolder = useCallback(async () => {
    const handle = browserDirHandleRef.current;
    if (!handle || syncScanLockRef.current) return;
    syncScanLockRef.current = true;
    setIsSyncScanning(true);
    try {
      const files: File[] = [];
      for await (const entry of handle.values()) {
        if (entry.kind === 'file' && typeof entry.getFile === 'function') {
          const f = await entry.getFile();
          files.push(f);
        }
      }
      setLastSyncCheckAt(
        new Date().toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
      await ingestIncomingSyncFiles(files, 'browser_folder');
    } catch {
      // Directory permission may have been revoked
    } finally {
      syncScanLockRef.current = false;
      setIsSyncScanning(false);
    }
  }, [ingestIncomingSyncFiles]);

  const handleConnectBrowserFolder = async () => {
    const picker = (
      window as unknown as {
        showDirectoryPicker?: (opts?: { mode?: string }) => Promise<BrowserDirHandleLike>;
      }
    ).showDirectoryPicker;
    if (!picker) {
      showBanner(
        'err',
        'Ushbu brauzer jonli papka tanlashni qo‘llab-quvvatlamaydi. «Papka ichidan bir martalik yuklash» tugmasidan foydalaning.'
      );
      return;
    }
    try {
      const handle = await picker({ mode: 'read' });
      browserDirHandleRef.current = handle;
      setBrowserDirName(handle.name);
      setIsBrowserWatching(true);
      showBanner('ok', `«${handle.name}» sinxron papkasi ulandi. Yangi fayllar har 3 soniyada avtomat tekshiriladi.`);
      await scanBrowserSyncFolder();
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        showBanner(
          'err',
          'Papkani ulab bo‘lmadi (iframe cheklovi bo‘lsa, «Papka ichidan bir martalik yuklash» yoki Kompyuter server rejimidan foydalaning).'
        );
      }
    }
  };

  const scanLocalServerSyncFolder = useCallback(
    async (ingestNewFiles: boolean) => {
      if (!authSession || authSession.role !== 'economist' || syncScanLockRef.current) return;
      syncScanLockRef.current = true;
      setIsSyncScanning(true);
      try {
        const res = await fetch('/api/sync-folder/status', {
          headers: { Authorization: `Bearer ${authSession.token}` },
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          dirPath: string;
          exists: boolean;
          files: Array<{ name: string; size: number; lastModified: number; signature: string }>;
        };
        setLocalSyncPath(data.dirPath);
        setLocalSyncExists(data.exists);
        setLocalSyncFileCount(data.files.length);
        setLastSyncCheckAt(
          new Date().toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
        );

        if (ingestNewFiles && data.exists && data.files.length > 0) {
          const newMeta = filterNewSyncCandidates(data.files, processedSyncSigsRef.current);
          if (newMeta.length > 0) {
            const downloaded: File[] = [];
            for (const meta of newMeta) {
              const fRes = await fetch(`/api/sync-folder/file/${encodeURIComponent(meta.name)}`, {
                headers: { Authorization: `Bearer ${authSession.token}` },
              });
              if (!fRes.ok) continue;
              const blob = await fRes.blob();
              downloaded.push(new File([blob], meta.name, { lastModified: meta.lastModified }));
            }
            if (downloaded.length > 0) {
              await ingestIncomingSyncFiles(downloaded, 'local_server');
            }
          }
        }
      } catch {
        // Ignore transient network failures during polling
      } finally {
        syncScanLockRef.current = false;
        setIsSyncScanning(false);
      }
    },
    [authSession, ingestIncomingSyncFiles]
  );

  const handleUpdateLocalSyncConfig = async (dirPath: string, createIfMissing: boolean) => {
    if (!authSession || authSession.role !== 'economist') return;
    try {
      const res = await fetch('/api/sync-folder/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authSession.token}`,
        },
        body: JSON.stringify({ dirPath, createIfMissing }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        showBanner('err', err.error || 'Sinxron papkani sozlab bo‘lmadi.');
        return;
      }
      const data = (await res.json()) as {
        dirPath: string;
        exists: boolean;
        files: Array<{ name: string; size: number; lastModified: number; signature: string }>;
      };
      setLocalSyncPath(data.dirPath);
      setLocalSyncExists(data.exists);
      setLocalSyncFileCount(data.files.length);
      showBanner('ok', `Sinxron papka tayyor: ${data.dirPath}`);
    } catch {
      showBanner('err', 'Server bilan aloqa xatoligi.');
    }
  };

  // Load initial local sync folder status once when Economist logs in
  useEffect(() => {
    if (authSession?.role === 'economist') {
      void scanLocalServerSyncFolder(false);
    }
  }, [authSession?.role, authSession?.token]);

  // Background 3-second polling across all tabs while Economist has live watching enabled
  useEffect(() => {
    if (role !== 'economist') return;
    if (!isBrowserWatching && !isLocalSyncWatching) return;

    const timer = window.setInterval(() => {
      if (isBrowserWatching && browserDirHandleRef.current) {
        void scanBrowserSyncFolder();
      }
      if (isLocalSyncWatching) {
        void scanLocalServerSyncFolder(true);
      }
    }, 3000);

    return () => window.clearInterval(timer);
  }, [role, isBrowserWatching, isLocalSyncWatching, scanBrowserSyncFolder, scanLocalServerSyncFolder]);

  const folderSyncBridge: FolderSyncBridgeProps = {
    syncFolderName,
    onChangeSyncFolderName: setSyncFolderName,
    supportsDirectoryPicker,
    browserDirName,
    isBrowserWatching,
    onConnectBrowserFolder: handleConnectBrowserFolder,
    onToggleBrowserWatching: () => setIsBrowserWatching((v) => !v),
    onScanBrowserFolderNow: () => void scanBrowserSyncFolder(),
    onDisconnectBrowserFolder: () => {
      browserDirHandleRef.current = null;
      setBrowserDirName(null);
      setIsBrowserWatching(false);
    },
    onManualFolderUpload: (fileList) => {
      void ingestIncomingSyncFiles(Array.from(fileList), 'manual_folder', false);
    },
    localSyncPath,
    localSyncExists,
    localSyncFileCount,
    isLocalSyncWatching,
    onUpdateLocalSyncConfig: (dirPath, createIfMissing) => {
      void handleUpdateLocalSyncConfig(dirPath, createIfMissing);
    },
    onToggleLocalSyncWatching: () => {
      setIsLocalSyncWatching((prev) => {
        const next = !prev;
        if (next) void scanLocalServerSyncFolder(true);
        return next;
      });
    },
    onScanLocalSyncNow: () => void scanLocalServerSyncFolder(true),
    syncAutoImportSmeta,
    onToggleSyncAutoImportSmeta: setSyncAutoImportSmeta,
    isSyncScanning,
    lastSyncCheckAt,
    syncLogs,
    onClearSyncLogs: () => {
      processedSyncSigsRef.current.clear();
      setSyncLogs([]);
    },
  };

  const syncConnected = Boolean(browserDirName || isLocalSyncWatching || localSyncExists);
  const syncWatching = Boolean(isBrowserWatching || isLocalSyncWatching);
  const syncFolderLabel = browserDirName || (localSyncExists ? localSyncPath : null);
  const handleQuickSyncNow = () => {
    let triggered = false;
    if (browserDirName) {
      void scanBrowserSyncFolder();
      triggered = true;
    }
    if (isLocalSyncWatching || localSyncExists) {
      void scanLocalServerSyncFolder(true);
      triggered = true;
    }
    if (!triggered) {
      setActiveNav('uzasbo');
    }
  };
  const handleOpenExtensionView = () => setActiveNav('uzasbo');

  const handleDeleteBudgetDoc = (docId: string) => {
    setBudgetDocs((prev) => prev.filter((d) => d.id !== docId));
    markDataUpdatedNow();
  };

  const handleUpsertRedistributionPlan = (plan: MttRedistributionPlan) => {
    setRedistributionPlans((prev) => ({
      ...prev,
      [plan.key]: plan,
    }));
    markDataUpdatedNow();
  };

  const handleAssignPayment = (
    paymentId: string,
    expenseCode: string,
    saveRule?: Omit<ClassificationRule, 'id'>
  ) => {
    setManualAssignments((prev) => ({ ...prev, [paymentId]: expenseCode }));
    if (saveRule) {
      const newRule: ClassificationRule = {
        ...saveRule,
        id: `custom-${Date.now()}`,
      };
      setRules((prev) => [newRule, ...prev]);
    }
    markDataUpdatedNow();
  };

  const handleToggleMonth = (m: number) => {
    setTargetMonths((prev) => {
      if (prev.includes(m)) {
        return prev.length > 1 ? prev.filter((x) => x !== m) : prev;
      }
      return [...prev, m].sort((a, b) => a - b);
    });
    markDataUpdatedNow();
  };

  const exportableChanges = useMemo(
    () => [...computed.changes, ...distributedBudgetChanges],
    [computed.changes, distributedBudgetChanges]
  );

  const canExportEconomistSmeta = Boolean(
    smetaBuffer &&
      smetaInfo &&
      (exportableChanges.length > 0 || (autoSkritPastMonths && Object.keys(visualDirectives).length > 0))
  );

  const handleExportSmeta = async () => {
    if (!smetaBuffer || !smetaInfo || !canExportEconomistSmeta) return;
    setIsExporting(true);
    try {
      const patchedBytes = await patchSmetaWorkbookBuffer(
        smetaBuffer,
        exportableChanges,
        computed.sheetsToCreate,
        autoSkritPastMonths ? visualDirectives : {}
      );
      const isXlsm = smetaInfo.fileName.toLowerCase().endsWith('.xlsm');
      const blob = new Blob([patchedBytes.buffer as ArrayBuffer], {
        type: isXlsm
          ? 'application/vnd.ms-excel.sheet.macroEnabled.12'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Yangilangan_${smetaInfo.fileName}`;
      a.click();
      URL.revokeObjectURL(url);
      showBanner(
        'ok',
        `Yangilangan_${smetaInfo.fileName} tayyorlandi (${exportableChanges.length} ta katak, ${skritSummary.collapsedCount} ta varaq skrit, ${skritSummary.yellowErrorCount} ta sariq varaq; dizayn va formulalar saqlandi).`
      );
    } catch {
      showBanner('err', 'Excel faylni saqlashda xatolik yuz berdi.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportAccountantExcel = async (selection?: {
    selectedMonths: number[];
    selectedSheets: string[];
  }) => {
    const exportInfo = role === 'accountant' ? accountantViewModel?.smetaInfo : smetaInfo;
    const exportDirs = role === 'accountant' ? accountantViewModel?.visualDirectives ?? {} : visualDirectives;
    const exportChanges = role === 'accountant' ? [] : effectiveChanges;
    const exportMonth =
      role === 'accountant' ? activeAccountantSnapshot?.activeMonth ?? 11 : activeMonth;
    const exportYear = role === 'accountant' ? accountantSelectedYear : activeYear;
    if (!exportInfo) return;
    setIsExportingAccountant(true);
    try {
      const bytes = await exportAccountantQoldiqExcel(
        exportInfo,
        exportChanges,
        bogchalar,
        exportMonth,
        exportDirs,
        effectiveLastUpdatedAt,
        selection
      );
      const blob = new Blob([bytes.buffer as ArrayBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const selMonths = selection?.selectedMonths ?? [];
      const selSheetsCount = selection?.selectedSheets?.length ?? 0;
      const fileName =
        selMonths.length === 1
          ? `Qoldiqlar_${MONTHS_UZ[selMonths[0] - 1]}_${exportYear}.xlsx`
          : selMonths.length > 1
            ? `Qoldiqlar_${exportYear}_${selMonths.length}oy.xlsx`
            : `Buxgalter_Qoldiqlar_${MONTHS_UZ[exportMonth - 1]}_${exportYear}.xlsx`;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      showBanner(
        'ok',
        selMonths.length === 1
          ? `${fileName} yuklandi (bitta varaqda: ${MONTHS_UZ[selMonths[0] - 1]}, ${selSheetsCount} ta modda).`
          : `${fileName} yuklandi (${selSheetsCount || exportInfo.sheetNames.length} ta modda alohida varaqlarda).`
      );
    } catch {
      showBanner('err', 'Buxgalter Qoldiq faylini yaratishda xatolik yuz berdi.');
    } finally {
      setIsExportingAccountant(false);
    }
  };

  const handleLoadDemo = () => {
    const nowIso = new Date().toISOString();
    // 1. Seed 2025 completed archive year so multi-year switching & YoY forecasting work immediately
    const prev2025 = createDemoPrevYearSmetaBuffer(2025);
    const info2025 = inspectSmetaWorkbook(prev2025.fileName, prev2025.buffer);

    // 2. Seed 2026 active year workspace
    const smetaDemo = createDemoSmetaBuffer();
    const info2026 = inspectSmetaWorkbook(smetaDemo.fileName, smetaDemo.buffer);

    const payDemo = createDemoPaymentOrdersJson();
    const parsedPay = parsePaymentOrdersJsonPayload(
      payDemo.fileName,
      payDemo.payload,
      bogchalar,
      rules
    );

    const reqDemos = createDemoSorovnomaBuffers();
    const parsedReqs = reqDemos
      .map((d) => parseSorovnomaWorkbook(d.fileName, d.buffer, bogchalar, decPolicy))
      .filter((x): x is SorovnomaParsed => x !== null);

    const f2Demo = createDemoForma2Buffer();
    const demoBudgetDocs = createDemoBudgetChangeDocs();

    setYearArchive((prev) => ({
      ...prev,
      activeYear: 2026,
      years: {
        ...prev.years,
        2025: {
          year: 2025,
          status: 'archived',
          activeMonth: 12,
          savedAt: nowIso,
          smetaInfo: info2025,
          pendingChanges: [],
          note: '2025-yil yopilgan to‘liq arxiv (12 oy fakt ijro)',
        },
        2026: {
          year: 2026,
          status: 'active',
          activeMonth: 11,
          savedAt: nowIso,
          smetaInfo: info2026,
          pendingChanges: [],
          budgetDocs: demoBudgetDocs,
          note: '2026-yil joriy ishchi smeta',
        },
      },
    }));

    setSmetaBuffer(smetaDemo.buffer);
    setSmetaInfo(info2026);
    setArchivedChanges([]);
    setPaymentRecords(parsedPay.records);
    setPaymentWarnings(parsedPay.warnings);
    setSorovnomalar(parsedReqs);
    setForma2Buffer(f2Demo.buffer);
    setForma2JsonData(null);
    setForma2FileName(f2Demo.fileName);
    setBudgetDocs(demoBudgetDocs);
    setRedistributionPlans({});

    setManualAssignments({});
    setTargetMonths([11]);
    setCheckMonth(11);
    setEconomistLastUpdatedAt(nowIso);
    setForecastConfig((prev) => ({ ...prev, completedMonthsOverride: null }));
    showBanner('ok', 'Namuna ma’lumotlar (2025-yil arxivi + 2026-yil Noyabr + G‘azna o‘zgarishlari) muvaffaqiyatli yuklandi.');
  };

  const handleClearWorkspace = () => {
    setSmetaBuffer(null);
    setSmetaInfo(null);
    setArchivedChanges([]);
    setPaymentRecords([]);
    setPaymentWarnings([]);
    setSorovnomalar([]);
    setForma2Buffer(null);
    setForma2JsonData(null);
    setForma2FileName(null);
    setBudgetDocs([]);
    setRedistributionPlans({});
    setManualAssignments({});
    try {
      localStorage.removeItem(LS_ECO_MARKAZ_WORK);
    } catch {
      // ignore
    }
    setYearArchive((prev) => {
      const nextYears = { ...prev.years };
      delete nextYears[activeYear];
      return { ...prev, years: nextYears };
    });
    markDataUpdatedNow();
  };

  if (authLoading && !authStatus) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl px-6 py-4 text-sm text-slate-600">
          Yuklanmoqda...
        </div>
      </div>
    );
  }

  if (!authSession) {
    return (
      <AuthGateView
        authStatus={
          authStatus ?? {
            setupRequired: true,
            accountantReady: false,
            envEconomistConfigured: false,
            envAccountantConfigured: false,
            lastUpdatedAt: null,
            publishedYearsCount: 0,
          }
        }
        lockedPortal={lockedPortal}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const visibleNavItems = role === 'accountant' ? ACCOUNTANT_NAV_ITEMS : ECONOMIST_NAV_ITEMS;
  const effectiveNav: NavKey = role === 'accountant' ? accountantNav : activeNav;
  const currentNavLabel = visibleNavItems.find((n) => n.key === effectiveNav)?.label ?? 'Smeta va Kassa';
  const displayedYear = role === 'accountant' ? accountantSelectedYear : activeYear;
  const displayedMonthLabel =
    role === 'accountant'
      ? activeAccountantSnapshot
        ? MONTHS_UZ[Math.max(0, Math.min(11, activeAccountantSnapshot.activeMonth - 1))]
        : null
      : smetaInfo
        ? targetMonths.map((m) => MONTHS_UZ[m - 1]).join(', ')
        : null;
  const formattedLastUpdated = formatUpdatedAtUz(effectiveLastUpdatedAt);

  const renderSessionFooter = () => (
    <div className="p-2.5 border-t border-white/10 space-y-2">
      <div className="bg-[#112444] border border-white/10 rounded-md px-2.5 py-2 space-y-0.5">
        <div className="text-[11px] font-semibold text-slate-100">
          {role === 'accountant' ? 'Buxgalter kabineti' : 'Iqtisodchi kabineti'}
        </div>
        <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
          <Clock className="w-3 h-3 text-sky-400 shrink-0" />
          <span>Oxirgi yangilangan:</span>
        </div>
        <div className="font-mono text-[11px] font-semibold text-white tabular-nums pl-4.5">
          {formattedLastUpdated}
        </div>
      </div>

      {role === 'economist' && (
        <button
          type="button"
          onClick={() => {
            setAccessModalOpen(true);
            setMobileMenuOpen(false);
          }}
          className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11.5px] font-medium text-sky-200 bg-[#142B52] hover:bg-[#1B396B] border border-white/10 rounded-md transition-colors whitespace-nowrap cursor-pointer"
        >
          <KeyRound className="w-3.5 h-3.5 shrink-0 text-sky-300" />
          <span>Buxgalter kirishi / Parol</span>
        </button>
      )}

      <button
        type="button"
        onClick={handleLogout}
        className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11.5px] font-medium text-slate-300 hover:text-white bg-transparent hover:bg-white/8 border border-white/12 rounded-md transition-colors whitespace-nowrap cursor-pointer"
      >
        <LogOut className="w-3.5 h-3.5 shrink-0 text-slate-400" />
        <span>Chiqish</span>
      </button>
    </div>
  );

  const renderYearSelector = (idSuffix: string) => (
    <div className="px-2.5 pt-2.5 pb-2.5 border-b border-white/10">
      <label htmlFor={`fiscal-year-${idSuffix}`} className="block text-[10.5px] font-medium text-slate-400 mb-1">
        Moliya yili (Arxiv)
      </label>
      <div className="flex items-center gap-1.5">
        {role === 'accountant' ? (
          <select
            id={`fiscal-year-${idSuffix}`}
            value={accountantSelectedYear}
            onChange={(e) => setAccountantSelectedYear(Number(e.target.value))}
            className="flex-1 min-w-0 px-2 py-1.5 text-xs font-mono font-semibold text-white bg-[#132645] border border-white/15 rounded-md focus:outline-none focus:border-sky-400 cursor-pointer"
          >
            {accountantSelectableYears.map((y) => (
              <option key={y} value={y} className="bg-[#0B1B34] text-white">
                {y}-yil
              </option>
            ))}
          </select>
        ) : (
          <>
            <select
              id={`fiscal-year-${idSuffix}`}
              value={activeYear}
              onChange={(e) => handleSelectYear(Number(e.target.value))}
              className="flex-1 min-w-0 px-2 py-1.5 text-[11.5px] font-mono font-semibold text-white bg-[#132645] border border-white/15 rounded-md focus:outline-none focus:border-sky-400 cursor-pointer"
            >
              {selectableYears.map((y) => {
                const rec = yearArchive.years[y];
                const tag =
                  rec?.status === 'forecast_draft'
                    ? 'Reja'
                    : rec?.status === 'archived'
                      ? 'Arxiv'
                      : 'Joriy';
                return (
                  <option key={y} value={y} className="bg-[#0B1B34] text-white">
                    {y} · {tag}
                  </option>
                );
              })}
            </select>
            <button
              type="button"
              title={`${activeYear + 1}-yilni ochish`}
              aria-label={`${activeYear + 1}-yilni ochish`}
              onClick={() => {
                setActiveNav('forecast');
                setMobileMenuOpen(false);
              }}
              className="px-2 py-1.5 text-[11px] font-mono font-semibold text-sky-200 bg-[#16325C] hover:bg-[#1E437A] border border-white/10 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              +{activeYear + 1}
            </button>
          </>
        )}
      </div>
    </div>
  );

  const showEconomistSidebar = role === 'economist';
  const canDownloadAccountantHeader =
    role === 'accountant' &&
    Boolean(accountantViewModel?.smetaInfo) &&
    (accExportSelection === null ||
      (accExportSelection.selectedSheets.length > 0 && accExportSelection.selectedMonths.length > 0));

  return (
    <div className="min-h-screen bg-[#F3F5F9] text-slate-900 flex">
      {/* Slim Deep Treasury Navy Left Sidebar — Economist ONLY, collapsible */}
      {showEconomistSidebar && !sidebarCollapsed && (
        <aside className="hidden lg:flex lg:flex-col w-[216px] shrink-0 bg-[#0B1B34] text-slate-100 border-r border-[#162C50] sticky top-0 h-screen">
          <div className="h-[52px] px-3.5 flex items-center justify-between border-b border-white/10">
            <span className="text-[15px] font-bold tracking-tight text-white whitespace-nowrap">
              MMTB Smeta
            </span>
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              aria-label="Menyuni yig‘ish"
              title="Menyuni yig‘ish"
              className="p-1.5 text-slate-400 hover:text-white hover:bg-white/10 rounded-md transition-colors cursor-pointer"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          </div>

          {renderYearSelector('desktop')}

          <nav className="flex-1 px-2 py-2.5 space-y-0.5 overflow-y-auto" aria-label="Asosiy bo‘limlar">
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = effectiveNav === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveNav(item.key)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 text-[13px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-[#173564] text-white'
                      : 'text-slate-300 hover:bg-white/6 hover:text-white'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-sky-300' : 'text-slate-400'}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {renderSessionFooter()}
        </aside>
      )}

      {/* Mobile Drawer Overlay — Economist ONLY */}
      {showEconomistSidebar && mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#0B1B34]/50"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-60 max-w-full bg-[#0B1B34] text-slate-100 h-full border-r border-[#162C50] flex flex-col z-10">
            <div className="h-[52px] px-4 flex items-center justify-between border-b border-white/10">
              <span className="text-[15px] font-bold tracking-tight text-white">MMTB Smeta</span>
              <button
                type="button"
                aria-label="Menyuni yopish"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-md"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderYearSelector('mobile')}
            <nav className="flex-1 p-2 space-y-0.5 overflow-y-auto" aria-label="Mobil navigatsiya">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = effectiveNav === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setActiveNav(item.key);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 text-[13px] font-medium rounded-md whitespace-nowrap ${
                      isActive
                        ? 'bg-[#173564] text-white'
                        : 'text-slate-300 hover:bg-white/6 hover:text-white'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-sky-300' : 'text-slate-400'}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            {renderSessionFooter()}
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Crisp 1-Row Top Bar (White for Economist with Navy Sidebar; Deep Treasury Navy for Accountant) */}
        <header
          className={`min-h-[52px] px-3.5 lg:px-5 py-1.5 flex flex-wrap items-center justify-between gap-2.5 sticky top-0 z-20 ${
            role === 'accountant'
              ? 'bg-[#0B1B34] text-white border-b border-[#1A3358]'
              : 'bg-white text-slate-900 border-b border-[#DCE3EE]'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {showEconomistSidebar ? (
              <>
                <button
                  type="button"
                  aria-label="Menyuni ochish"
                  onClick={() => setMobileMenuOpen(true)}
                  className="lg:hidden p-1.5 -ml-1 text-slate-600 hover:text-slate-900 rounded-md"
                >
                  <Menu className="w-5 h-5" />
                </button>
                {sidebarCollapsed && (
                  <button
                    type="button"
                    onClick={() => setSidebarCollapsed(false)}
                    aria-label="Menyuni ochish"
                    title="Chap menyuni ochish"
                    className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-white bg-[#0B1B34] hover:bg-[#16325C] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <PanelLeftOpen className="w-3.5 h-3.5 text-sky-300" />
                    <span>Menyu</span>
                  </button>
                )}
                {sidebarCollapsed && (
                  <span className="hidden lg:inline text-sm font-bold tracking-tight text-[#0B1B34] whitespace-nowrap pr-1">
                    MMTB Smeta
                  </span>
                )}
                <div className="flex items-center gap-2 text-[13px] truncate">
                  <span className="text-slate-400 hidden sm:inline">Iqtisodchi</span>
                  <span className="text-slate-300 hidden sm:inline" aria-hidden="true">/</span>
                  <span className="font-semibold text-[#0B1B34] truncate">{currentNavLabel}</span>
                  <span className="text-slate-300 hidden md:inline" aria-hidden="true">·</span>
                  <span className="text-xs text-slate-600 font-mono hidden md:inline whitespace-nowrap">
                    {displayedYear}-yil
                  </span>
                  {displayedMonthLabel && (
                    <>
                      <span className="text-slate-300 hidden md:inline" aria-hidden="true">·</span>
                      <span className="text-xs text-slate-500 font-mono hidden md:inline truncate">
                        {displayedMonthLabel}
                      </span>
                    </>
                  )}
                </div>
              </>
            ) : (
              /* Unified Single-Row Accountant Deep Treasury Navy Header */
              <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                <span className="text-[15px] font-bold tracking-tight text-white whitespace-nowrap">
                  MMTB Smeta
                </span>
                <span className="text-white/25 hidden sm:inline" aria-hidden="true">/</span>
                <nav
                  aria-label="Buxgalter bo‘limlari"
                  className="inline-flex items-center p-0.5 bg-white/8 border border-white/12 rounded-md"
                >
                  {ACCOUNTANT_NAV_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const isActive = accountantNav === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setAccountantNav(item.key)}
                        aria-current={isActive ? 'page' : undefined}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                          isActive
                            ? 'bg-white text-[#0B1B34] font-semibold'
                            : 'text-slate-200 hover:text-white'
                        }`}
                      >
                        <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-[#0F294A]' : 'text-sky-300/80'}`} />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </nav>
                <select
                  aria-label="Moliya yili"
                  value={accountantSelectedYear}
                  onChange={(e) => setAccountantSelectedYear(Number(e.target.value))}
                  className="px-2.5 py-1 text-xs font-mono font-semibold text-white bg-[#132645] border border-white/15 rounded-md focus:outline-none focus:border-sky-400 cursor-pointer"
                >
                  {accountantSelectableYears.map((y) => (
                    <option key={y} value={y} className="bg-[#0B1B34] text-white">
                      {y}-yil
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {role === 'economist' && (isBrowserWatching || isLocalSyncWatching) && (
              <button
                type="button"
                onClick={() => setActiveNav('uzasbo')}
                className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                title="Avto-sinxron papka kuzatilmoqda"
              >
                <FolderSync className="w-3.5 h-3.5 text-emerald-700" />
                <span>Papka: {browserDirName || syncFolderName}</span>
              </button>
            )}

            {role === 'accountant' ? (
              <>
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-300 whitespace-nowrap pr-1">
                  <Clock className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                  <span className="hidden sm:inline">Oxirgi yangilangan:</span>
                  <span className="font-mono font-semibold text-white tabular-nums">{formattedLastUpdated}</span>
                </span>

                {authSession && (
                  <button
                    type="button"
                    onClick={() => fetchAccountantQoldiq(authSession.token, true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-100 bg-[#142B52] hover:bg-[#1B396B] border border-white/15 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-sky-300" />
                    <span>Yangilash</span>
                  </button>
                )}

                {effectiveNav === 'ledger' && (
                  <button
                    type="button"
                    disabled={isExportingAccountant || !canDownloadAccountantHeader}
                    onClick={() => handleExportAccountantExcel(accExportSelection ?? undefined)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-600 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{isExportingAccountant ? 'Tayyorlanmoqda...' : 'Excel yuklab olish (.xlsx)'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleLogout}
                  title="Chiqish"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:text-white bg-transparent hover:bg-white/10 border border-white/15 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5 text-slate-300" />
                  <span className="hidden sm:inline">Chiqish</span>
                </button>
              </>
            ) : (
              <>
                <div className="hidden xl:flex items-center gap-1.5 text-xs text-slate-500 whitespace-nowrap">
                  <Clock className="w-3.5 h-3.5 text-[#0F294A] shrink-0" />
                  <span>Oxirgi yangilangan:</span>
                  <span className="font-mono font-semibold text-slate-800 tabular-nums">
                    {formattedLastUpdated}
                  </span>
                </div>

                {canExportEconomistSmeta && smetaInfo ? (
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={handleExportSmeta}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      effectiveNav === 'smeta'
                        ? 'text-white bg-[#0F294A] hover:bg-[#163A66]'
                        : 'text-[#0B1B34] bg-[#F4F6FA] hover:bg-[#E7EDF6] border border-[#DCE3EE]'
                    }`}
                  >
                    <Download className="w-3.5 h-3.5" />
                    {isExporting
                      ? 'Saqlanmoqda...'
                      : `Smetani yuklab olish (${smetaInfo.fileName.endsWith('.xlsm') ? '.xlsm' : '.xlsx'})`}
                  </button>
                ) : (
                  effectiveNav !== 'smeta' && !smetaInfo && (
                    <button
                      type="button"
                      onClick={handleLoadDemo}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0B1B34] bg-[#F4F6FA] hover:bg-[#E7EDF6] border border-[#DCE3EE] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Database className="w-3.5 h-3.5 text-[#0F294A]" />
                      Namuna yuklash
                    </button>
                  )
                )}
              </>
            )}
          </div>
        </header>

        {/* Inline Feedback Banner */}
        {bannerMsg && (
          <div
            role="status"
            className={`px-4 lg:px-5 py-2 text-xs font-medium border-b flex items-center justify-between gap-4 ${
              bannerMsg.type === 'ok'
                ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                : 'bg-red-50 text-red-900 border-red-200'
            }`}
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{bannerMsg.text}</span>
            </div>
            <button
              type="button"
              aria-label="Xabarni yopish"
              onClick={() => setBannerMsg(null)}
              className="text-current opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Main Viewport — Full-width laptop utilization */}
        <main className="flex-1 p-3.5 lg:p-5 w-full max-w-[1680px] mx-auto">
          {effectiveNav === 'smeta' && role === 'economist' && (
            <SmetaWorkspace
              activeYear={activeYear}
              smetaInfo={smetaInfo}
              paymentRecords={paymentRecords}
              paymentWarnings={paymentWarnings}
              sorovnomalar={sorovnomalar}
              targetMonths={targetMonths}
              decPolicy={decPolicy}
              createMissingSheets={createMissingSheets}
              autoSkritPastMonths={autoSkritPastMonths}
              skritSummary={skritSummary}
              manualAssignments={manualAssignments}
              changes={computed.changes}
              pastDiffs={computed.pastDiffs}
              sheetsToCreate={computed.sheetsToCreate}
              totalNewCash={computed.totalNewCash}
              unrecognizedPayments={unrecognizedPayments}
              syncConnected={syncConnected}
              syncWatching={syncWatching}
              syncFolderLabel={syncFolderLabel}
              isSyncScanning={isSyncScanning}
              lastSyncCheckAt={lastSyncCheckAt}
              onSyncNow={handleQuickSyncNow}
              onOpenExtension={handleOpenExtensionView}
              onUploadSmeta={handleUploadSmeta}
              onUploadPayments={handleUploadPayments}
              onUploadSorovnomalar={handleUploadSorovnomalar}
              onToggleMonth={handleToggleMonth}
              onChangeDecPolicy={setDecPolicy}
              onToggleCreateMissing={setCreateMissingSheets}
              onToggleAutoSkrit={setAutoSkritPastMonths}
              onAssignPayment={handleAssignPayment}
              onLoadDemo={handleLoadDemo}
              onClearWorkspace={handleClearWorkspace}
            />
          )}

          {effectiveNav === 'ledger' && (
            <SmetaLedgerView
              role={role}
              smetaInfo={role === 'accountant' ? accountantViewModel?.smetaInfo ?? null : smetaInfo}
              pendingChanges={role === 'accountant' ? [] : effectiveChanges}
              bogchalar={bogchalar}
              accountGroups={
                role === 'accountant'
                  ? activeAccountantSnapshot?.accountGroups
                  : accountGroups
              }
              activeMonth={
                role === 'accountant'
                  ? activeAccountantSnapshot?.activeMonth ?? 11
                  : activeMonth
              }
              visualDirectives={
                role === 'accountant'
                  ? accountantViewModel?.visualDirectives ?? {}
                  : visualDirectives
              }
              lastUpdatedAt={effectiveLastUpdatedAt}
              onAccountantSelectionChange={role === 'accountant' ? setAccExportSelection : undefined}
              onRefreshAccountant={
                role === 'accountant' && authSession
                  ? () => fetchAccountantQoldiq(authSession.token, true)
                  : undefined
              }
              onLoadDemo={handleLoadDemo}
            />
          )}

          {effectiveNav === 'gazna' && (
            <GaznaSmetaView
              role={role}
              year={displayedYear}
              docs={
                role === 'accountant'
                  ? activeAccountantSnapshot?.gaznaDocs ?? []
                  : economistGaznaDocs
              }
              accountGroups={
                role === 'accountant'
                  ? activeAccountantSnapshot?.accountGroups
                  : accountGroups.map((g) => ({
                      id: g.id,
                      name: g.name,
                      centralAccountCode: g.centralAccountCode,
                    }))
              }
              smetaInfo={role === 'economist' ? smetaInfo : undefined}
              bogchalar={role === 'economist' ? bogchalar : undefined}
              syncConnected={role === 'economist' ? syncConnected : undefined}
              syncWatching={role === 'economist' ? syncWatching : undefined}
              isSyncScanning={role === 'economist' ? isSyncScanning : undefined}
              onSyncNow={role === 'economist' ? handleQuickSyncNow : undefined}
              onOpenExtension={role === 'economist' ? handleOpenExtensionView : undefined}
              onImportMarkazJson={role === 'economist' ? handleImportMarkazJson : undefined}
              onToggleDocEntered={role === 'economist' ? handleToggleBudgetDocEntered : undefined}
              onApplyRegistryMatches={role === 'economist' ? handleApplyRegistryMatches : undefined}
              onLoadDemo={role === 'economist' ? handleLoadDemo : undefined}
              onOpenDistribution={
                role === 'economist' ? () => setActiveNav('changes') : undefined
              }
              onRefreshAccountant={
                role === 'accountant' && authSession
                  ? () => fetchAccountantQoldiq(authSession.token, true)
                  : undefined
              }
            />
          )}

          {effectiveNav === 'changes' && role === 'economist' && (
            <BudgetChangesView
              smetaInfo={smetaInfo}
              bogchalar={bogchalar}
              accountGroups={accountGroups}
              docs={budgetDocs}
              plans={redistributionPlans}
              paymentRegistryCount={markazPaymentRegistry.length}
              syncConnected={syncConnected}
              syncWatching={syncWatching}
              isSyncScanning={isSyncScanning}
              onSyncNow={handleQuickSyncNow}
              onOpenExtension={handleOpenExtensionView}
              onImportMarkazJson={handleImportMarkazJson}
              onAddManualDoc={handleAddManualBudgetDoc}
              onToggleDocEntered={handleToggleBudgetDocEntered}
              onDeleteDoc={handleDeleteBudgetDoc}
              onUpsertPlan={handleUpsertRedistributionPlan}
              onLoadDemo={handleLoadDemo}
            />
          )}

          {effectiveNav === 'sverka' && role === 'economist' && (
            <Forma2SverkaView
              smetaInfo={smetaInfo}
              forma2FileName={forma2FileName}
              checkMonth={checkMonth}
              rows={forma2Rows}
              syncConnected={syncConnected}
              syncWatching={syncWatching}
              isSyncScanning={isSyncScanning}
              onSyncNow={handleQuickSyncNow}
              onOpenExtension={handleOpenExtensionView}
              onChangeCheckMonth={setCheckMonth}
              onUploadForma2={handleUploadForma2}
              onLoadDemo={handleLoadDemo}
            />
          )}

          {effectiveNav === 'forecast' && role === 'economist' && (
            <ForecastAndArchiveView
              activeYear={activeYear}
              forecast={nextYearForecast}
              settings={effectiveForecastSettings}
              onChangeSettings={(patch) =>
                setForecastConfig((prev) => ({
                  ...prev,
                  ...(patch.salaryIndexPct !== undefined ? { salaryIndexPct: patch.salaryIndexPct } : {}),
                  ...(patch.utilityIndexPct !== undefined ? { utilityIndexPct: patch.utilityIndexPct } : {}),
                  ...(patch.otherIndexPct !== undefined ? { otherIndexPct: patch.otherIndexPct } : {}),
                  ...(patch.reservePct !== undefined ? { reservePct: patch.reservePct } : {}),
                  ...(patch.reallocateMode !== undefined ? { reallocateMode: patch.reallocateMode } : {}),
                  ...(patch.roundingUnit !== undefined ? { roundingUnit: patch.roundingUnit } : {}),
                  ...(patch.usePriorYearTrend !== undefined ? { usePriorYearTrend: patch.usePriorYearTrend } : {}),
                  ...(patch.completedMonths !== undefined ? { completedMonthsOverride: patch.completedMonths } : {}),
                }))
              }
              archiveYears={sortedArchiveYears}
              priorYearAvailable={priorYearRecord?.year ?? null}
              isExportingForecast={isExportingForecast}
              onExportForecastExcel={handleExportForecastExcel}
              onTransitionToNextYear={handleTransitionToNextYear}
              onSelectYear={handleSelectYear}
              onOpenEmptyYear={handleOpenEmptyYear}
              onBackupArchiveJson={handleBackupArchiveJson}
              onRestoreArchiveJson={handleRestoreArchiveJson}
              onLoadDemo={handleLoadDemo}
            />
          )}

          {effectiveNav === 'uzasbo' && role === 'economist' && (
            <UzasboDownloadView
              bogchalar={bogchalar}
              accountGroups={accountGroups}
              folderSync={folderSyncBridge}
            />
          )}

          {effectiveNav === 'registry' && role === 'economist' && (
            <RegistryAndRulesView
              bogchalar={bogchalar}
              rules={rules}
              accountGroups={accountGroups}
              onAddRule={(rule) =>
                setRules((prev) => [{ ...rule, id: `custom-${Date.now()}` }, ...prev])
              }
              onDeleteRule={(id) => setRules((prev) => prev.filter((r) => r.id !== id))}
              onResetDefaults={() => {
                setBogchalar(DEFAULT_BOGCHALAR);
                setRules(DEFAULT_CLASSIFICATION_RULES);
                setAccountGroups(buildDefaultTreasuryAccountGroups(DEFAULT_BOGCHALAR));
                showBanner('ok', '32 ta MTT reestri, hisob raqam guruhlari va lug‘at asl holatga qaytarildi.');
              }}
              onUpdateBogcha={(num, patch) =>
                setBogchalar((prev) => prev.map((b) => (b.num === num ? { ...b, ...patch } : b)))
              }
              onAddAccountGroup={(group) => {
                setAccountGroups((prev) => [...prev, group]);
                showBanner('ok', `«${group.name}» hisob raqam guruhi qo‘shildi.`);
              }}
              onUpdateAccountGroup={(id, patch) => {
                setAccountGroups((prev) =>
                  prev.map((g) => (g.id === id ? { ...g, ...patch } : g))
                );
              }}
              onDeleteAccountGroup={(id) => {
                setAccountGroups((prev) => prev.filter((g) => g.id !== id));
                showBanner('ok', 'Hisob raqam guruhi o‘chirildi.');
              }}
            />
          )}
        </main>
      </div>

      {/* Economist-only modal for direct Buxgalter portal link & passcode management */}
      {accessModalOpen && role === 'economist' && authSession && (
        <AccountantAccessModal
          token={authSession.token}
          authStatus={authStatus}
          onClose={() => setAccessModalOpen(false)}
          onPasscodesUpdated={() => {
            fetchAuthStatus();
            showBanner('ok', 'Kirish parollari yangilandi.');
          }}
        />
      )}
    </div>
  );
}
