import JSZip from 'jszip';
import { KindergartenInfo, MONTHS_UZ } from './bogchalar';

function buildUzasboRunnerBody(
  bogchalar: KindergartenInfo[],
  year: number,
  endDateStr: string,
  includeSorovnomaExcels: boolean,
  targetMonth: number | 'all',
  accountOverrideMap?: Record<number, string>
): string {
  const mappingEntries = bogchalar
    .map((b) => {
      const targetAcc = (accountOverrideMap?.[b.num] || b.acc22 || '').replace(/\D/g, '');
      return `  "${b.inn}": { num: ${b.num}, targetAcc: "${targetAcc}", acc22: "${b.acc22}", acc10: "${b.acc10}" }`;
    })
    .join(',\n');

  const firstOverride = accountOverrideMap
    ? Object.values(accountOverrideMap).find((v) => String(v || '').replace(/\D/g, '').length >= 6)
    : undefined;
  const fallbackPrefix = (firstOverride ? String(firstOverride).replace(/\D/g, '') : '100022').slice(0, 6);

  const monthTag = targetMonth === 'all' ? 'Yillik' : MONTHS_UZ[targetMonth - 1];

  return `(async () => {
  const YEAR = ${year};
  const START_DATE = "01.01.${year}";
  const END_DATE = "${endDateStr}";
  const TARGET_MONTH = ${targetMonth === 'all' ? '"all"' : targetMonth};
  const MONTH_TAG = "${monthTag}";
  const DOWNLOAD_SOROVNOMA_EXCELS = ${includeSorovnomaExcels ? 'true' : 'false'};
  const FALLBACK_ACC_PREFIX = "${fallbackPrefix}";

  const INN_MAP = {
${mappingEntries}
  };

  const MONTHS_UZ = ["Yanvar","Fevral","Mart","Aprel","May","Iyun","Iyul","Avgust","Sentyabr","Oktyabr","Noyabr","Dekabr"];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function findJwt(storage) {
    try {
      for (const k of Object.keys(storage)) {
        const v = storage.getItem(k) || "";
        if (v.startsWith("eyJ") && v.split(".").length === 3) return v;
        if (v.includes("eyJ")) {
          const m = v.match(/eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+/);
          if (m) return m[0];
        }
      }
    } catch {}
    return null;
  }

  const headers = { "Content-Type": "application/json", "lang-code": "uz_latn" };
  const jwt = findJwt(localStorage) || findJwt(sessionStorage);
  if (jwt) headers["Authorization"] = "Bearer " + jwt;

  async function api(method, url, body) {
    const opts = { method, credentials: "include", headers };
    if (body !== undefined) opts.body = JSON.stringify(body);
    const res = await fetch(url, opts);
    if (!res.ok) throw new Error(method + " " + url + " -> HTTP " + res.status);
    const txt = await res.text();
    try { return JSON.parse(txt); } catch { return txt; }
  }

  async function tryApi(method, url, body) {
    try { return await api(method, url, body); } catch { return null; }
  }

  async function apiBase64(url) {
    const res = await fetch(url, { method: "GET", credentials: "include", headers });
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function parseDMY(s) {
    const m = String(s || "").trim().match(/^(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4})/);
    return m ? { day: +m[1], month: +m[2], year: +m[3] } : null;
  }

  function matchesTargetMonth(r) {
    if (TARGET_MONTH === "all") return true;
    const t = String(r.requestReceivingCashTypeName || "").toLowerCase();
    const isAvans = t.includes("аванс") || t.includes("avans");
    const mp = parseDMY(r.monthOn);
    const dp = parseDMY(r.docOn);
    if (isAvans) return (mp ? mp.month : dp ? dp.month : -1) === TARGET_MONTH;
    if (mp) return mp.month < 12 ? mp.month + 1 === TARGET_MONTH : TARGET_MONTH === 12;
    if (dp) return dp.day >= 20 ? (dp.month < 12 ? dp.month + 1 === TARGET_MONTH : TARGET_MONTH === 12) : dp.month === TARGET_MONTH;
    return false;
  }

  function matchInnInObj(o) {
    if (!o || typeof o !== "object") return null;
    const direct = [o.inn, o.Inn, o.organizationInn, o.OrganizationInn, o.tin, o.Tin, o.stir, o.orgInn, o.code];
    for (const c of direct) {
      if (c !== undefined && c !== null) {
        const digits = String(c).replace(/\\D/g, "");
        if (INN_MAP[digits]) return digits;
      }
    }
    for (const v of Object.values(o)) {
      if (typeof v === "string" && v.length >= 9 && v.length <= 240) {
        const matches = v.match(/\\b\\d{9}\\b/g);
        if (matches) {
          for (const m of matches) {
            if (INN_MAP[m]) return m;
          }
        }
      }
    }
    return null;
  }

  function extractOrgId(o) {
    const id = o.organizationId ?? o.OrganizationId ?? o.orgId ?? o.id ?? o.Id ?? o.value ?? null;
    return (typeof id === "number" || (typeof id === "string" && id.trim() !== "")) ? id : null;
  }

  function collectTargets(root, foundByNum) {
    const visited = new Set();
    function walk(node) {
      if (!node || typeof node !== "object" || visited.has(node)) return;
      visited.add(node);
      if (Array.isArray(node)) {
        for (const item of node) walk(item);
        return;
      }
      const inn = matchInnInObj(node);
      const orgId = extractOrgId(node);
      if (inn && orgId !== null) {
        const info = INN_MAP[inn];
        if (info && !foundByNum.has(info.num)) {
          foundByNum.set(info.num, {
            orgId,
            inn,
            name: node.name || node.fullName || node.shortName || node.text || (info.num + "-MTT"),
            info,
          });
        }
      }
      for (const v of Object.values(node)) {
        if (v && typeof v === "object") walk(v);
      }
    }
    walk(root);
  }

  function findUserId(auth) {
    if (!auth || typeof auth !== "object") return null;
    return auth.userId ?? auth.UserId ?? auth.id ?? auth.Id ?? (auth.user && (auth.user.id ?? auth.user.userId)) ?? null;
  }

  console.log("1/3. GetAuthInfo yuklanmoqda...");
  const auth = (await tryApi("GET", "https://uzasbo.uz/api/adm/Account/GetAuthInfo"))
    || (await tryApi("GET", "https://uzasbo.uz/api/idm/Account/GetAuthInfo"));

  if (!auth) {
    console.error("Xatolik: uzasbo.uz tizimiga kirilmagan yoki GetAuthInfo javob bermadi.");
    return;
  }

  const userId = findUserId(auth);
  const foundByNum = new Map();
  collectTargets(auth, foundByNum);

  if (foundByNum.size <= 1) {
    const fallbackCalls = [
      ["GET", "https://uzasbo.uz/api/adm/Account/GetOrganizations"],
      ["GET", "https://uzasbo.uz/api/idm/Account/GetOrganizations"],
      ["GET", "https://uzasbo.uz/api/adm/Account/GetUserOrganizations"],
      ["POST", "https://uzasbo.uz/api/adm/Organization/GetAsSelectList", {}],
      ["POST", "https://uzasbo.uz/api/idm/Account/GetOrganizationList", {}],
    ];
    for (const [m, u, b] of fallbackCalls) {
      const extra = await tryApi(m, u, b);
      if (extra) collectTargets(extra, foundByNum);
      if (foundByNum.size >= 5) break;
    }
  }

  const targets = Array.from(foundByNum.values()).sort((a, b) => a.info.num - b.info.num);
  console.log("Topilgan bog'chalar soni:", targets.length);

  if (targets.length === 0) {
    console.error("Bog'chalar topilmadi! GetAuthInfo tarkibi:", Object.keys(auth || {}));
    return;
  }

  const result = {
    exportedAt: new Date().toISOString(),
    year: YEAR,
    endDate: END_DATE,
    targetMonth: TARGET_MONTH,
    kindergartens: {},
    sorovnomaLists: {},
    sorovnomaFiles: [],
  };

  for (let i = 0; i < targets.length; i++) {
    const { orgId, info } = targets[i];
    console.log(\`[\${i + 1}/\${targets.length}] \${info.num}-MTT yuklanmoqda (orgId=\${orgId})...\`);

    await api("POST", "https://uzasbo.uz/api/idm/Account/SetOrganization", {
      UserId: userId,
      OrganizationId: orgId,
    });
    await sleep(350);

    const accounts = await tryApi("POST", "https://uzasbo.uz/api/adm/OrganizationSettlementAccount/GetAsSelectList", {});
    let accId = null;
    if (Array.isArray(accounts)) {
      const exact = accounts.find((a) => String(a.code || "").trim() === (info.targetAcc || info.acc22));
      const fallback = accounts.find((a) => String(a.code || "").startsWith(FALLBACK_ACC_PREFIX));
      accId = (exact || fallback || {}).value ?? null;
    }

    const allRows = [];
    let page = 1;
    while (true) {
      const resp = await api("POST", "https://uzasbo.uz/api/fin/PaymentOrder/GetList", {
        page, pageSize: 500, search: "", sortBy: "", total: 0, orderType: "asc",
        id: null, requestReceivingCashId: null, startDate: START_DATE, endDate: END_DATE,
        orgSettlementAccountId: accId, orgSettlementAccountCode: "", paymentOrderTypeId: null,
        paymentOrderType: "", organizationInn: "", docNumber: "", allowedTransactionCode: "",
        fromAmount: null, toAmount: null, itemOfExpenseCode: "", payeeSettlementAccount: "",
        details: "", statusIds: [], status: "", acceptionOn: "",
      });
      const rows = (resp && resp.rows) || [];
      const total = (resp && resp.total) || rows.length;
      allRows.push(...rows);
      if (allRows.length >= total || rows.length === 0) break;
      page++;
      await sleep(200);
    }
    result.kindergartens[String(info.num)] = allRows;

    if (DOWNLOAD_SOROVNOMA_EXCELS) {
      const rq = await tryApi("POST", "https://uzasbo.uz/api/salary/RequestReceivingCash/GetList", {
        page: 1, pageSize: 100, search: "", sortBy: "", total: 0,
        startDate: START_DATE, endDate: "31.12." + YEAR, orderType: "asc", isScholarship: false,
      });
      const rqRows = (rq && rq.rows) || [];
      result.sorovnomaLists[String(info.num)] = rqRows;

      const selectedReqs = rqRows.filter(matchesTargetMonth);
      for (const req of selectedReqs) {
        if (!req.id) continue;
        const t = String(req.requestReceivingCashTypeName || "").toLowerCase();
        const kind = t.includes("аванс") || t.includes("avans") ? "Avans" : "Oylik";
        const mLabel = TARGET_MONTH === "all" ? (req.monthOn || "Yil") : MONTHS_UZ[TARGET_MONTH - 1];
        const fileName = \`\${info.num}_MTT_\${mLabel}_\${kind}_\${req.id}.xlsx\`;
        const b64 = await apiBase64(\`https://uzasbo.uz/api/salary/RequestReceivingCash/PrintAsExcel?id=\${req.id}\`);
        if (b64) {
          result.sorovnomaFiles.push({
            bogchaNum: info.num,
            id: req.id,
            fileName,
            type: kind,
            monthOn: req.monthOn || "",
            docOn: req.docOn || "",
            base64: b64,
          });
        }
        await sleep(220);
      }
    }
    await sleep(300);
  }

  const outName = \`uzasbo_32_mtt_\${YEAR}_\${MONTH_TAG}.json\`;
  const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = outName;
  a.click();
  console.log(\`✅ Tayyor! \${outName} yuklandi (\${targets.length} ta bog'cha, \${result.sorovnomaFiles.length} ta So'rovnoma Excel bilan).\`);
})();`;
}

export function generateF12ConsoleScript(
  bogchalar: KindergartenInfo[],
  year: number,
  endDateStr: string,
  includeSorovnomaExcels: boolean,
  targetMonth: number | 'all' = 11,
  accountOverrideMap?: Record<number, string>,
  groupLabel?: string
): string {
  const monthTag = targetMonth === 'all' ? 'Yillik' : MONTHS_UZ[targetMonth - 1];
  const body = buildUzasboRunnerBody(
    bogchalar,
    year,
    endDateStr,
    includeSorovnomaExcels,
    targetMonth,
    accountOverrideMap
  );
  const labelNote = groupLabel ? ` · ${groupLabel}` : '';
  return `// UzASBO.uz F12 Console Avtomat Yuklovchi (${bogchalar.length} ta MTT — ${year}-yil, ${monthTag}${labelNote})
// 1. uzasbo.uz ga login-parol bilan kiring
// 2. F12 -> Console bo'limini oching va ushbu kodni joylashtirib Enter bosing
${body}`;
}

export function generateBookmarkletUrl(
  bogchalar: KindergartenInfo[],
  year: number,
  endDateStr: string,
  includeSorovnomaExcels: boolean,
  targetMonth: number | 'all' = 11,
  accountOverrideMap?: Record<number, string>
): string {
  const body = buildUzasboRunnerBody(
    bogchalar,
    year,
    endDateStr,
    includeSorovnomaExcels,
    targetMonth,
    accountOverrideMap
  );
  const compact = body
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/;\s*$/, '');
  return `javascript:void(${compact})`;
}

export interface MarkazScriptOptions {
  downloadForma2Excel?: boolean;
  includePaymentRegistry?: boolean;
  groupName?: string;
}

function buildMarkazRunnerBody(
  year: number,
  endDateStr: string,
  settlementAccountCode: string,
  fallbackAccountId: number | null,
  options: MarkazScriptOptions = {}
): string {
  const safeAccCode = settlementAccountCode.replace(/[^0-9]/g, '') || '100022860182067091100072035';
  const safeFallbackId =
    fallbackAccountId !== null && Number.isFinite(fallbackAccountId) ? fallbackAccountId : null;
  const downloadForma2Excel = Boolean(options.downloadForma2Excel);
  const includePaymentRegistry = options.includePaymentRegistry !== false;

  return `(async () => {
  const YEAR = ${year};
  const START_DATE = "01.01.${year}";
  const END_DATE = "${endDateStr}";
  const TARGET_ACCOUNT_CODE = "${safeAccCode}";
  const FALLBACK_ACCOUNT_ID = ${safeFallbackId === null ? 'null' : safeFallbackId};
  const DOWNLOAD_FORMA2_EXCEL = ${downloadForma2Excel ? 'true' : 'false'};
  const INCLUDE_PAYMENT_REGISTRY = ${includePaymentRegistry ? 'true' : 'false'};
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function findJwt(storage) {
    try {
      for (const k of Object.keys(storage)) {
        const v = storage.getItem(k) || "";
        if (v.startsWith("eyJ") && v.split(".").length === 3) return v;
        if (v.includes("eyJ")) {
          const m = v.match(/eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+/);
          if (m) return m[0];
        }
      }
    } catch {}
    return null;
  }

  const headers = { "Content-Type": "application/json", "lang-code": "uz_latn" };
  const jwt = findJwt(localStorage) || findJwt(sessionStorage);
  if (jwt) headers["Authorization"] = "Bearer " + jwt;

  async function api(method, url, body) {
    const opts = { method, credentials: "include", headers };
    if (body !== undefined) opts.body = JSON.stringify(body);
    const res = await fetch(url, opts);
    if (!res.ok) throw new Error(method + " " + url + " -> HTTP " + res.status);
    const txt = await res.text();
    try { return JSON.parse(txt); } catch { return txt; }
  }

  async function tryApi(method, url, body) {
    try { return await api(method, url, body); } catch { return null; }
  }

  console.log("1/5. Markaz shaxsiy hisobvaraqlari (GetAsSelectList) yuklanmoqda...");
  const accounts = await tryApi("POST", "https://uzasbo.uz/api/adm/OrganizationSettlementAccount/GetAsSelectList", {});
  let accId = FALLBACK_ACCOUNT_ID;
  let accCode = TARGET_ACCOUNT_CODE;
  if (Array.isArray(accounts)) {
    const exact = accounts.find((a) => String(a.code || a.text || "").includes(TARGET_ACCOUNT_CODE));
    if (exact && exact.value !== undefined) {
      accId = Number(exact.value);
      accCode = String(exact.code || TARGET_ACCOUNT_CODE).trim();
    }
  }
  if (!accId) {
    console.error("Xatolik: " + TARGET_ACCOUNT_CODE + " hisobvaraq topilmadi!");
    return;
  }
  console.log("Tanlangan Markaz hisobvaraq:", accCode, "-> orgSettlementAccountId =", accId);

  console.log("2/5. Forma №2 (GetReportFormN2) JSON yuklanmoqda...");
  const forma2Rows = [];
  let f2Page = 1;
  while (true) {
    const resp = await api("POST", "https://uzasbo.uz/api/fin-r/Report/GetReportFormN2", {
      startDate: START_DATE,
      endDate: END_DATE,
      page: f2Page,
      pageSize: 500,
      search: "",
      sortBy: "",
      orderType: "asc",
      orgSettlementAccountId: accId,
    });
    const rows = Array.isArray(resp) ? resp : ((resp && resp.rows) || []);
    const total = (resp && resp.total) || rows.length;
    forma2Rows.push(...rows);
    if (Array.isArray(resp) || forma2Rows.length >= total || rows.length === 0) break;
    f2Page++;
    await sleep(180);
  }
  console.log("Forma №2 qatorlari:", forma2Rows.length);

  if (DOWNLOAD_FORMA2_EXCEL) {
    console.log("2b. Forma №2 Excel (PrintReportFormN2) yuklab olinmoqda...");
    try {
      const f2Res = await fetch("https://uzasbo.uz/api/fin-r/Report/PrintReportFormN2", {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({
          startDate: START_DATE,
          endDate: END_DATE,
          page: 1,
          pageSize: 500,
          search: "",
          sortBy: "",
          orderType: "asc",
          orgSettlementAccountId: accId,
        }),
      });
      if (f2Res.ok) {
        const f2Blob = await f2Res.blob();
        const aXl = document.createElement("a");
        aXl.href = URL.createObjectURL(f2Blob);
        aXl.download = \`EReportForma2_\${accCode.slice(-5)}_\${END_DATE.replace(/\\./g, "-")}.xlsm\`;
        aXl.click();
      }
    } catch (e) {
      console.warn("PrintReportFormN2 xatolik:", e);
    }
  }

  console.log("3/5. G'azna smetalari ro'yxati (TreasBudget/GetList) yuklanmoqda...");
  const treasRows = [];
  let tPage = 1;
  while (true) {
    const resp = await api("POST", "https://uzasbo.uz/api/treas/TreasBudget/GetList", {
      page: tPage,
      pageSize: 100,
      search: "",
      financeYear: YEAR,
      settlementAccountCode: accCode,
      settlementAccountId: accId,
      budgetTypeId: null,
      sort: "",
      order: "asc",
      orderType: "",
      total: 0,
    });
    const rows = (resp && resp.rows) || [];
    const total = (resp && resp.total) || rows.length;
    treasRows.push(...rows);
    if (treasRows.length >= total || rows.length === 0) break;
    tPage++;
    await sleep(180);
  }
  console.log("Topilgan G'azna smetalari:", treasRows.length);

  console.log("4/5. Har bir G'azna smetasi tafsiloti (TreasBudget/Get/{id}) yuklanmoqda...");
  const treasBudgets = [];
  for (let i = 0; i < treasRows.length; i++) {
    const row = treasRows[i];
    let detail = null;
    if (row.id) {
      detail = await tryApi("GET", \`https://uzasbo.uz/api/treas/TreasBudget/Get/\${row.id}\`);
      await sleep(140);
    }
    treasBudgets.push(detail ? { ...row, tables: detail.tables || [], detail } : row);
  }

  const paymentRegistryRows = [];
  if (INCLUDE_PAYMENT_REGISTRY) {
    console.log("5/5. Markaz to'lov hujjatlari reestri (PaymentRegistry/GetList) yuklanmoqda...");
    let pPage = 1;
    while (true) {
      const resp = await tryApi("POST", "https://uzasbo.uz/api/fin/PaymentRegistry/GetList", {
        page: pPage,
        pageSize: 500,
        search: "",
        sortBy: "",
        total: 0,
        startDate: START_DATE,
        endDate: END_DATE,
        orderType: "asc",
        requestReceivingCashId: null,
        orgSettlementAccountId: accId,
        paymentOrderTypeId: null,
        contractorInn: "",
        docNumber: "",
        allowedTransactionCode: "",
        fromAmount: null,
        toAmount: null,
        itemOfExpenseCode: "",
        payeeSettlementAccount: "",
        details: "",
        statusId: null,
        acceptionOn: "",
        id: "",
      });
      const rows = (resp && resp.rows) || [];
      const total = (resp && resp.total) || rows.length;
      paymentRegistryRows.push(...rows);
      if (!resp || paymentRegistryRows.length >= total || rows.length === 0) break;
      pPage++;
      await sleep(200);
    }
    console.log("Markaz to'lov hujjatlari:", paymentRegistryRows.length);
  }

  const bundle = {
    type: "uzasbo_markaz_bundle",
    exportedAt: new Date().toISOString(),
    year: YEAR,
    startDate: START_DATE,
    endDate: END_DATE,
    settlementAccount: accCode,
    orgSettlementAccountId: accId,
    forma2Rows,
    treasBudgets,
    paymentRegistryRows,
  };

  const safeDate = END_DATE.replace(/\\./g, "-");
  const outName = \`uzasbo_markaz_\${accCode.slice(-5)}_\${YEAR}_\${safeDate}.json\`;
  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = outName;
  a.click();
  console.log(\`✅ Tayyor! \${outName} yuklandi (Forma №2: \${forma2Rows.length}, G'azna smetalari: \${treasBudgets.length}, To'lovlar: \${paymentRegistryRows.length}).\`);
})();`;
}

export function generateMarkazF12ConsoleScript(
  year: number,
  endDateStr: string,
  settlementAccountCode = '100022860182067091100072035',
  fallbackAccountId: number | null = 647224,
  options: MarkazScriptOptions = {}
): string {
  const body = buildMarkazRunnerBody(year, endDateStr, settlementAccountCode, fallbackAccountId, options);
  return `// UzASBO.uz MARKAZ Profili (${options.groupName || settlementAccountCode})
// Forma №2 (GetReportFormN2) + G'azna smetalari (TreasBudget/GetList & Get/{id}) + To'lovlar (PaymentRegistry)
// 1. uzasbo.uz ga Markaz (isCentralOrgUser) akkaunti bilan kiring
// 2. F12 -> Console bo'limini oching va ushbu kodni joylashtirib Enter bosing
${body}`;
}

export function generateMarkazBookmarkletUrl(
  year: number,
  endDateStr: string,
  settlementAccountCode = '100022860182067091100072035',
  fallbackAccountId: number | null = 647224,
  options: MarkazScriptOptions = {}
): string {
  const body = buildMarkazRunnerBody(year, endDateStr, settlementAccountCode, fallbackAccountId, options);
  const compact = body
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/;\s*$/, '');
  return `javascript:void(${compact})`;
}

export async function generatePythonCompanionZip(
  bogchalar: KindergartenInfo[],
  year: number
): Promise<Uint8Array> {
  const zip = new JSZip();

  const bogchalarPy = `# ${bogchalar.length} ta bog'cha: (Raqami, STIR/INN, Mahalliy X/R 100022..., Respublika X/R 100010...)
BOGCHALAR = [
${bogchalar.map((b) => `    (${b.num}, "${b.inn}", "${b.acc22}", "${b.acc10}"),`).join('\n')}
]

INN_TO_NUM = {inn: num for num, inn, _, _ in BOGCHALAR}
ACC_TO_NUM = {}
for num, _, acc22, acc10 in BOGCHALAR:
    ACC_TO_NUM[acc22] = num
    ACC_TO_NUM[acc10] = num
NUM_TO_INFO = {
    num: {"num": num, "inn": inn, "acc22": acc22, "acc10": acc10}
    for num, inn, acc22, acc10 in BOGCHALAR
}
`;

  const requirementsTxt = `playwright>=1.45.0
`;

  const workerPy = `import argparse
import base64
import json
import re
import time
from pathlib import Path
from playwright.sync_api import sync_playwright
from bogchalar import INN_TO_NUM, NUM_TO_INFO


def collect_bogcha_orgs(root):
    found = {}
    seen = set()

    def walk(node):
        if id(node) in seen:
            return
        seen.add(id(node))
        if isinstance(node, list):
            for item in node:
                walk(item)
            return
        if isinstance(node, dict):
            inn_match = None
            for k in ("inn", "Inn", "organizationInn", "OrganizationInn", "tin", "stir", "orgInn", "code"):
                v = node.get(k)
                if v is not None:
                    digits = re.sub(r"\\D", "", str(v))
                    if digits in INN_TO_NUM:
                        inn_match = digits
                        break
            if not inn_match:
                for v in node.values():
                    if isinstance(v, str) and 9 <= len(v) <= 240:
                        for m in re.findall(r"\\b\\d{9}\\b", v):
                            if m in INN_TO_NUM:
                                inn_match = m
                                break
                        if inn_match:
                            break
            org_id = (
                node.get("organizationId")
                or node.get("OrganizationId")
                or node.get("orgId")
                or node.get("id")
                or node.get("Id")
                or node.get("value")
            )
            if inn_match and org_id is not None:
                b_num = INN_TO_NUM[inn_match]
                if b_num not in found:
                    found[b_num] = {"id": org_id, "inn": inn_match}
            for v in node.values():
                if isinstance(v, (dict, list)):
                    walk(v)

    walk(root)
    return found


def api_json(page, method: str, url: str, payload=None, headers=None):
    return page.evaluate(
        """async ({method, url, payload, headers}) => {
            const opts = {
                method,
                credentials: 'include',
                headers: { 'Content-Type': 'application/json', ...(headers || {}) }
            };
            if (payload !== null && payload !== undefined) opts.body = JSON.stringify(payload);
            const resp = await fetch(url, opts);
            const text = await resp.text();
            let data = null;
            try { data = JSON.parse(text); } catch(e) { data = text; }
            return { ok: resp.ok, status: resp.status, data };
        }""",
        {"method": method, "url": url, "payload": payload, "headers": headers or {}},
    )


def api_download_b64(page, method: str, url: str, payload=None, headers=None):
    return page.evaluate(
        """async ({method, url, payload, headers}) => {
            const opts = {
                method,
                credentials: 'include',
                headers: { 'Content-Type': 'application/json', ...(headers || {}) }
            };
            if (payload !== null && payload !== undefined) opts.body = JSON.stringify(payload);
            const resp = await fetch(url, opts);
            if (!resp.ok) return { ok: false, status: resp.status, b64: "" };
            const buf = await resp.arrayBuffer();
            const bytes = new Uint8Array(buf);
            let binary = '';
            const chunk = 0x8000;
            for (let i = 0; i < bytes.length; i += chunk) {
                binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
            }
            return { ok: true, status: resp.status, b64: btoa(binary) };
        }""",
        {"method": method, "url": url, "payload": payload, "headers": headers or {}},
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--year", type=int, default=${year})
    parser.add_argument("--end-date", type=str, default="30.11.${year}")
    parser.add_argument("--out-dir", type=str, default="uzasbo_data")
    args = parser.parse_args()

    out_path = Path(args.out_dir)
    req_dir = out_path / "sorovnomalar"
    req_dir.mkdir(parents=True, exist_ok=True)
    captured_headers = {}

    print("1. Brauzer ochilmoqda... UzASBO.uz ga login-parol bilan kiring.")
    with sync_playwright() as p:
        browser = None
        for ch in ["msedge", "chrome", None]:
            try:
                browser = p.chromium.launch(channel=ch, headless=False) if ch else p.chromium.launch(headless=False)
                break
            except Exception:
                continue

        context = browser.new_context(accept_downloads=True)
        page = context.new_page()

        def on_request(req):
            if "/api/" in req.url:
                if "authorization" in req.headers:
                    captured_headers["Authorization"] = req.headers["authorization"]
                if "lang-code" in req.headers:
                    captured_headers["lang-code"] = req.headers["lang-code"]

        page.on("request", on_request)
        page.goto("https://uzasbo.uz")

        input("UzASBO ga to'liq kirib bo'lgach, shu oynada ENTER bosing...")

        auth_res = api_json(page, "GET", "https://uzasbo.uz/api/adm/Account/GetAuthInfo", headers=captured_headers)
        if not auth_res["ok"] or not isinstance(auth_res["data"], dict):
            print("Xatolik: GetAuthInfo o'qilmadi!", auth_res.get("status"))
            browser.close()
            return

        auth_data = auth_res["data"]
        user_id = auth_data.get("userId") or auth_data.get("id") or (auth_data.get("user") or {}).get("id")
        bogcha_orgs = collect_bogcha_orgs(auth_data)
        print(f"Topilgan bog'chalar soni: {len(bogcha_orgs)}")

        bundle = {"year": args.year, "endDate": args.end_date, "kindergartens": {}, "sorovnomaFiles": []}
        start_date = f"01.01.{args.year}"

        for idx, b_num in enumerate(sorted(bogcha_orgs.keys()), start=1):
            org = bogcha_orgs[b_num]
            info = NUM_TO_INFO[b_num]
            print(f"[{idx}/{len(bogcha_orgs)}] {b_num}-MTT yuklanmoqda...")

            api_json(page, "POST", "https://uzasbo.uz/api/idm/Account/SetOrganization",
                     payload={"UserId": user_id, "OrganizationId": org["id"]}, headers=captured_headers)
            time.sleep(0.4)

            acc_res = api_json(page, "POST", "https://uzasbo.uz/api/adm/OrganizationSettlementAccount/GetAsSelectList",
                               payload={}, headers=captured_headers)
            acc_id = None
            if acc_res["ok"] and isinstance(acc_res["data"], list):
                for a in acc_res["data"]:
                    if str(a.get("code", "")).strip() == info["acc22"]:
                        acc_id = a.get("value")
                        break
                if acc_id is None:
                    for a in acc_res["data"]:
                        if str(a.get("code", "")).startswith("100022"):
                            acc_id = a.get("value")
                            break

            all_orders = []
            page_num = 1
            while True:
                po_res = api_json(page, "POST", "https://uzasbo.uz/api/fin/PaymentOrder/GetList", payload={
                    "page": page_num, "pageSize": 500, "search": "", "sortBy": "", "total": 0,
                    "orderType": "asc", "id": None, "requestReceivingCashId": None,
                    "startDate": start_date, "endDate": args.end_date,
                    "orgSettlementAccountId": acc_id, "orgSettlementAccountCode": "",
                    "paymentOrderTypeId": None, "paymentOrderType": "", "organizationInn": "",
                    "docNumber": "", "allowedTransactionCode": "", "fromAmount": None, "toAmount": None,
                    "itemOfExpenseCode": "", "payeeSettlementAccount": "", "details": "",
                    "statusIds": [], "status": "", "acceptionOn": ""
                }, headers=captured_headers)
                rows = (po_res.get("data") or {}).get("rows") or []
                total_rows = (po_res.get("data") or {}).get("total") or len(rows)
                all_orders.extend(rows)
                if len(all_orders) >= total_rows or not rows:
                    break
                page_num += 1
                time.sleep(0.2)

            bundle["kindergartens"][str(b_num)] = all_orders

            rq_res = api_json(page, "POST", "https://uzasbo.uz/api/salary/RequestReceivingCash/GetList", payload={
                "page": 1, "pageSize": 100, "search": "", "sortBy": "", "total": 0,
                "startDate": start_date, "endDate": f"31.12.{args.year}",
                "orderType": "asc", "isScholarship": False
            }, headers=captured_headers)
            for r in ((rq_res.get("data") or {}).get("rows") or []):
                rid = r.get("id")
                if not rid:
                    continue
                fname = req_dir / f"{b_num}_req_{rid}.xlsx"
                dl = api_download_b64(page, "GET", f"https://uzasbo.uz/api/salary/RequestReceivingCash/PrintAsExcel?id={rid}", headers=captured_headers)
                if dl["ok"] and dl["b64"]:
                    fname.write_bytes(base64.b64decode(dl["b64"]))
                    bundle["sorovnomaFiles"].append({
                        "bogchaNum": b_num,
                        "id": rid,
                        "fileName": fname.name,
                        "base64": dl["b64"],
                    })
                time.sleep(0.2)
            time.sleep(0.3)

        out_json = out_path / f"uzasbo_32_mtt_{args.year}.json"
        out_json.write_text(json.dumps(bundle, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"Tayyor! {out_json} va {req_dir} papkasi yuklandi.")
        browser.close()


if __name__ == "__main__":
    main()
`;

  const batFile = `@echo off
cd /d "%~dp0"
python uzasbo_worker.py --year ${year} --end-date 30.11.${year}
pause
`;

  const readmeTxt = `MMTB UzASBO Avtomat Yuklovchi — O'rnatish Yo'riqnomasi
=======================================================
1. Python 3.11+ o'rnating (Add Python to PATH belgilangan bo'lsin).
2. Ushbu papkada CMD ochib quyidagilarni bir marta bajaring:
   pip install -r requirements.txt
   playwright install chromium
3. Har oy boshlash.bat faylini 2 marta bosing:
   - Ochilgan oynada uzasbo.uz ga login-parol bilan kiring
   - Qora oynada Enter bosing
   - uzasbo_data/uzasbo_32_mtt_${year}.json (ichida so'rovnomalar ham bor) tayyor bo'ladi
4. Ushbu faylni MMTB Smeta Web-ilovasiga yuklab, tayyor .xlsm smetangizni oling!
`;

  zip.file('bogchalar.py', bogchalarPy);
  zip.file('uzasbo_worker.py', workerPy);
  zip.file('requirements.txt', requirementsTxt);
  zip.file('boshlash.bat', batFile);
  zip.file('README.txt', readmeTxt);

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
