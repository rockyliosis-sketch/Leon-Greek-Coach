#!/usr/bin/env node
/**
 * 英语区块四 · iPad 本地 HTTPS 试用服务器（纯内存，绝不碰孩子的真实数据）。
 *
 * 启动方法：
 *   node scripts/english_core/trial_server.mjs
 *   node scripts/english_core/trial_server.mjs --port 8443
 *
 * 特点：
 *   1. 编译时替换 firebase/app、firebase/auth、firebase/firestore 为内存假实现；
 *   2. 每个 HTTP 回应都附带 CSP：connect-src 'self' https://firebasestorage.googleapis.com，
 *      由浏览器直接拦截发往 firestore.googleapis.com 等外部地址的请求；
 *   3. 所有 /api/* 请求统一返回 503；
 *   4. 使用 openssl 在系统临时目录生成自签 HTTPS 证书（不写入仓库），支持 iPad Safari 麦克风跟读；
 *   5. 顶部常驻「试用版，不记成绩」横幅，支持 ?day=2（第 2 课）与 ?day=check / ?day=6（第 1 周周测）。
 */
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const FRONTEND_DIR = path.join(REPO_ROOT, 'frontend');
const CORE_BANK_PATH = path.join(FRONTEND_DIR, 'public/question_banks/english_core.json');

export const DEFAULT_PORT = 8443;
export const TRIAL_CSP = "connect-src 'self' https://firebasestorage.googleapis.com";

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
};

export function getAthensTodayStr(nowMs = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Athens' }).format(nowMs);
}

function addDaysStr(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function normalizeTrialMode(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s || s === '0' || s === 'default') return 'default';
  if (s === 'check' || s === '6' || s === 'week' || s === 'test') return 'check';
  if (/^day[1-5]$/.test(s)) return s;
  if (/^[1-5]$/.test(s)) return `day${s}`;
  return 'default';
}

function loadWeek1Words() {
  try {
    const bank = JSON.parse(fs.readFileSync(CORE_BANK_PATH, 'utf8'));
    return Array.isArray(bank.words) ? bank.words.filter((w) => w.week === 1) : [];
  } catch {
    return [];
  }
}

export function seedTrialDocs(mode = 'default', todayStr = getAthensTodayStr()) {
  const m = normalizeTrialMode(mode);
  const monthKey = todayStr.slice(0, 7).replace('-', '_');
  const w1Words = loadWeek1Words();

  let englishCore;
  if (m === 'day1') {
    englishCore = { placed: addDaysStr(todayStr, -1), lesson: 1, cards: {}, due: [], days: {} };
  } else if (m === 'day2') {
    const yesterday = addDaysStr(todayStr, -1);
    const d1Words = w1Words.filter((w) => w.day === 1).map((w) => w.id);
    const cards = {};
    // 第 1 课 4 个词：覆盖 mean / hear / spell 三种复习题面
    if (d1Words[0]) cards[d1Words[0]] = { b: 1, d: todayStr };
    if (d1Words[1]) cards[d1Words[1]] = { b: 1, d: todayStr };
    if (d1Words[2]) cards[d1Words[2]] = { b: 0, d: todayStr, x: 1 };
    if (d1Words[3]) cards[d1Words[3]] = { b: 2, d: todayStr };
    englishCore = {
      placed: yesterday,
      lesson: 2,
      cards,
      due: [],
      // 摸底当天第 1 课为短课，跟读题 ec-speak-01-1 会自然留到第 2 课补做，方便家长在第 2 课一并试跟读
      left: ['ec-speak-01-1'],
      days: { [yesterday]: { lesson: 1, type: 'lesson', slots: [], done: 1 } },
    };
  } else if (/^day[3-5]$/.test(m)) {
    const lessonNum = Number(m.slice(3));
    const cards = {};
    const days = {};
    for (let d = 1; d < lessonNum; d++) {
      const dayStr = addDaysStr(todayStr, -(lessonNum - d));
      days[dayStr] = { lesson: d, type: 'lesson', slots: [], done: 1 };
      for (const w of w1Words.filter((x) => x.day === d)) {
        const isPrev = d === lessonNum - 1;
        cards[w.id] = isPrev ? { b: 1, d: todayStr } : { b: 2, d: addDaysStr(todayStr, 2) };
      }
    }
    englishCore = {
      placed: addDaysStr(todayStr, -(lessonNum - 1)),
      lesson: lessonNum,
      cards,
      due: [],
      days,
    };
  } else if (m === 'check') {
    const cards = {};
    const days = {};
    for (let d = 1; d <= 5; d++) {
      const dayStr = addDaysStr(todayStr, -(6 - d));
      days[dayStr] = { lesson: d, type: 'lesson', slots: [], done: 1 };
      const list = w1Words.filter((x) => x.day === d);
      list.forEach((w, idx) => {
        if (d === 5) {
          // 昨天刚学完第 5 课，今天到期复习
          cards[w.id] = idx === 2 ? { b: 0, d: todayStr, x: 1 } : { b: 1, d: todayStr };
        } else if (d === 2 && idx < 2) {
          // 第 2 课部分词第 6 天再次到期
          cards[w.id] = idx === 0 ? { b: 2, d: todayStr } : { b: 1, d: todayStr, x: 1 };
        } else {
          cards[w.id] = { b: idx % 2 === 0 ? 2 : 1, d: addDaysStr(todayStr, 2 + (d % 3)), ...(idx === 1 && d === 1 ? { x: 1 } : {}) };
        }
      });
    }
    englishCore = {
      placed: addDaysStr(todayStr, -5),
      lesson: 6,
      cards,
      due: [{ id: 'ec-read-01-1', d: todayStr, st: 1 }],
      days,
    };
  }

  // 预览指定课次/周测时，把昨天标为已做学校英语，避免假日期间学校英语 6 题把第 2 课截成短课
  const englishSync =
    m === 'default'
      ? undefined
      : {
          seen: {},
          due: [],
          days: { [addDaysStr(todayStr, -1)]: { from: 9, to: 9, slots: [], done: 1 } },
        };

  return {
    shared_state: {
      shard_manifest: {
        version: 2,
        vocabShards: ['vocab_bank_0'],
        circledShards: ['textbook_notes_0'],
        activeAnswerMonths: [monthKey],
        activeMissionMonths: [],
      },
      score: 0,
      daily_rewards_awarded: {},
      daily_missions: {},
      completed_date_modules: {},
      skipped_date_modules: {},
      page_progress: [],
      unit_study_dates: {},
      daily_reading: {},
      practice_progress: {},
      gold_saint_sanctuary: {},
      g3_glossa_progress: { completedLessonIds: [], completedUnitIds: [], dailyCompletedLesson: {} },
    },
    vocab_bank_0: { shardIndex: 0, words: [] },
    textbook_notes_0: { shardIndex: 0, circledWordsByBookPage: {} },
    textbook_notes_srs: { vocab_srs: {} },
    ai_cache_current: { aiAssistCache: {} },
    [`answer_log_${monthKey}`]: { month: monthKey, entries: [] },
    answer_log_mistakes: { mistakes: {} },
    model_gym_state: { outcomes: {} },
    model_gym_mastery: {
      state: {
        tieredSections: {},
        tutorList: [],
        ...(englishCore ? { englishCore } : {}),
        ...(englishSync ? { english: englishSync } : {}),
      },
    },
    user_feedback_0: { user_feedback: [] },
  };
}

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const deepMerge = (a, b) =>
  Object.entries(b).reduce((o, [k, v]) => ({ ...o, [k]: isObj(v) ? deepMerge(o[k] || {}, v) : v }), { ...a });

function applyCloudOp(cloud, id, op) {
  if (op.ifRev && Number(op.ifRev) !== (cloud.rev[id] || 0)) return false;
  if (op.set) cloud.docs[id] = op.set;
  else if (op.merge) cloud.docs[id] = deepMerge(cloud.docs[id] || {}, op.merge);
  else if (Array.isArray(op.patch)) {
    for (const [segs, v, del] of op.patch) {
      let t = (cloud.docs[id] ??= {});
      for (const s of segs.slice(0, -1)) t = isObj(t[s]) ? t[s] : (t[s] = {});
      if (del) delete t[segs.at(-1)];
      else t[segs.at(-1)] = v;
    }
  }
  cloud.rev[id] = (cloud.rev[id] || 0) + 1;
  return true;
}

export function getLanIps() {
  const nets = os.networkInterfaces();
  const out = [];
  for (const list of Object.values(nets)) {
    for (const info of list || []) {
      if (info && info.family === 'IPv4' && !info.internal && info.address) {
        out.push(info.address);
      }
    }
  }
  return [...new Set(out)];
}

export function generateSelfSignedCert(certDir, lanIps = getLanIps()) {
  const keyPath = path.join(certDir, 'trial-key.pem');
  const certPath = path.join(certDir, 'trial-cert.pem');
  const cnfPath = path.join(certDir, 'openssl.cnf');
  const sanParts = ['DNS:localhost', 'IP:127.0.0.1', ...lanIps.map((ip) => `IP:${ip}`)];
  const cn = lanIps[0] || 'localhost';
  const cnf = [
    '[req]',
    'default_bits = 2048',
    'prompt = no',
    'default_md = sha256',
    'distinguished_name = dn',
    'x509_extensions = v3_req',
    '',
    '[dn]',
    `CN = ${cn}`,
    'O = Leon Greek Coach Trial',
    '',
    '[v3_req]',
    'basicConstraints = CA:FALSE',
    'keyUsage = digitalSignature, keyEncipherment',
    'extendedKeyUsage = serverAuth',
    `subjectAltName = ${sanParts.join(',')}`,
    '',
  ].join('\n');
  fs.writeFileSync(cnfPath, cnf, 'utf8');
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-sha256',
      '-days',
      '30',
      '-keyout',
      keyPath,
      '-out',
      certPath,
      '-config',
      cnfPath,
      '-extensions',
      'v3_req',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );
  return {
    keyPath,
    certPath,
    key: fs.readFileSync(keyPath, 'utf8'),
    cert: fs.readFileSync(certPath, 'utf8'),
  };
}

const TRIAL_AUTH_SHIM = `// 试用版假登录（绝不连接真实 Firebase Auth）
const currentUser = {
  email: 'child@leon-greek-coach.firebaseapp.com',
  uid: 'trial-child',
  getIdToken: async () => 'trial-fake-token',
};
export const initializeApp = () => ({ __trialFakeApp: true });
export const initializeAuth = () => ({ currentUser, __trialFakeAuth: true });
export const browserLocalPersistence = {};
export const indexedDBLocalPersistence = {};
export const onAuthStateChanged = (_auth, f) => {
  setTimeout(() => f(currentUser), 0);
  return () => {};
};
export const signInWithEmailAndPassword = async () => ({ user: currentUser });
export const signOut = async () => {};
`;

const TRIAL_FIRESTORE_SHIM = `// 试用版内存假数据库（仅访问同源 /__fs/*，不劫持 window.fetch，由浏览器 CSP 拦截外网）
const cache = new Map();
const subs = new Map();
const DEL = { __del: 1 };
const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const getMode = () => encodeURIComponent(window.__TRIAL_MODE__ || 'default');
const read = async (id) => {
  const r = await window.fetch('/__fs/get?mode=' + getMode() + '&id=' + encodeURIComponent(id), { cache: 'no-store' });
  return r.json();
};
const send = async (id, op) => {
  const r = await window.fetch('/__fs/op?mode=' + getMode() + '&id=' + encodeURIComponent(id), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(op),
  });
  return r.json();
};
const snap = (v, meta = {}) => ({
  exists: () => v != null,
  data: () => (v == null ? undefined : clone(v)),
  metadata: { fromCache: false, hasPendingWrites: false, ...meta },
});
const fire = (id, meta) => {
  (subs.get(id) || new Set()).forEach((f) => queueMicrotask(() => f(snap(cache.get(id), meta))));
};
const patchLocal = (base, patch) => {
  const out = clone(base) || {};
  for (const [segs, v, del] of patch) {
    let t = out;
    for (const s of segs.slice(0, -1)) t = t[s] && typeof t[s] === 'object' ? t[s] : (t[s] = {});
    if (del) delete t[segs.at(-1)];
    else t[segs.at(-1)] = clone(v);
  }
  return out;
};
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const deep = (a, b) => Object.entries(b).reduce((o, [k, v]) => ({ ...o, [k]: isObj(v) ? deep(o[k] || {}, v) : v }), { ...a });
const toPatch = (p) => Object.entries(p).map(([k, v]) => [k.split('.'), v?.__del ? null : clone(v), v?.__del ? 1 : 0]);
let lastWrite = Promise.resolve();
const waiting = new Map();

const confirm = async (id) => {
  if (waiting.get(id)) return;
  const server = await read(id);
  if (waiting.get(id)) return;
  cache.set(id, server);
  fire(id);
};
const write = async (id, next, op) => {
  cache.set(id, next);
  waiting.set(id, (waiting.get(id) || 0) + 1);
  fire(id, { hasPendingWrites: true });
  const before = lastWrite;
  await (lastWrite = before.then(() => send(id, op)));
  waiting.set(id, waiting.get(id) - 1);
  await confirm(id);
};

export const deleteField = () => DEL;
export const initializeFirestore = () => ({ __trialFakeFirestore: true });
export const getFirestore = () => ({ __trialFakeFirestore: true });
export const enableNetwork = async () => {};
export const doc = (_db, _col, id) => ({ id });
export const getDocFromServer = async (r) => snap(await read(r.id));
export const getDoc = getDocFromServer;
export const setDoc = (r, d, o) =>
  o?.merge ? write(r.id, deep(cache.get(r.id) || {}, clone(d)), { merge: d }) : write(r.id, clone(d), { set: d });
export const updateDoc = (r, p) => write(r.id, patchLocal(cache.get(r.id), toPatch(p)), { patch: toPatch(p) });
export const runTransaction = async (_db, fn) => {
  const ops = [];
  const res = await fn({
    get: (r) => getDocFromServer(r),
    update: (r, p) => ops.push([r.id, { patch: toPatch(p) }]),
    set: (r, d) => ops.push([r.id, { set: d }]),
  });
  for (const [id, op] of ops) {
    await send(id, op);
    await confirm(id);
  }
  return res;
};
export const onSnapshot = (r, optsOrCb, maybeCb) => {
  const cb = typeof optsOrCb === 'function' ? optsOrCb : maybeCb;
  if (!subs.has(r.id)) subs.set(r.id, new Set());
  if (typeof cb === 'function') subs.get(r.id).add(cb);
  void (async () => {
    if (!cache.has(r.id)) cache.set(r.id, await read(r.id));
    if (typeof cb === 'function' && subs.get(r.id).has(cb)) cb(snap(cache.get(r.id)));
  })();
  return () => {
    if (typeof cb === 'function') subs.get(r.id)?.delete(cb);
  };
};
`;

const TRIAL_BOOT_SHIM = `// 试用版初始化：切换 ?day= 模式时清掉本机缓存，并在页面顶部常驻提示条
(function initTrialBoot() {
  const params = new URLSearchParams(window.location.search);
  const raw = (params.get('day') || '').trim().toLowerCase();
  const mode = !raw || raw === '0' || raw === 'default'
    ? 'default'
    : (raw === 'check' || raw === '6' || raw === 'week' || raw === 'test')
      ? 'check'
      : /^[1-5]$/.test(raw)
        ? ('day' + raw)
        : 'default';
  window.__TRIAL_MODE__ = mode;

  try {
    // 换入口，或者服务器重新启动过，就清掉这台 iPad 上留着的旧进度
    const stamp = (window.__TRIAL_RUN__ || '') + ':' + mode;
    const prev = window.localStorage.getItem('__leon_trial_mode__');
    const forceReset = params.get('reset') === '1';
    if (prev !== stamp || forceReset) {
      window.localStorage.clear();
      window.sessionStorage.clear();
      window.localStorage.setItem('__leon_trial_mode__', stamp);
    }
  } catch {
    // 无痕或存储受限时忽略
  }

  const label = mode === 'check'
    ? '试用版，不记成绩（第 1 周周测）'
    : mode.startsWith('day')
      ? '试用版，不记成绩（第 ' + mode.slice(3) + ' 课）'
      : '试用版，不记成绩';

  const mountBanner = () => {
    if (!document.body || document.getElementById('leon-trial-banner')) return;
    if (!document.getElementById('leon-trial-style')) {
      const st = document.createElement('style');
      st.id = 'leon-trial-style';
      st.textContent = '.navbar { top: calc(34px + env(safe-area-inset-top, 0px)) !important; }';
      document.head.appendChild(st);
    }
    const banner = document.createElement('div');
    banner.id = 'leon-trial-banner';
    banner.setAttribute('data-trial-banner', 'true');
    banner.setAttribute('data-timer-guard-ignore', 'true');
    banner.textContent = label;
    Object.assign(banner.style, {
      position: 'fixed',
      top: '0',
      left: '0',
      right: '0',
      zIndex: '2147483647',
      minHeight: '34px',
      padding: 'calc(6px + env(safe-area-inset-top, 0px)) 12px 6px',
      background: '#b45309',
      color: '#ffffff',
      fontSize: '13px',
      fontWeight: '800',
      letterSpacing: '0.02em',
      textAlign: 'center',
      lineHeight: '1.3',
      boxShadow: '0 2px 8px rgba(15, 23, 42, 0.22)',
      boxSizing: 'border-box',
    });

    const spacer = document.createElement('div');
    spacer.id = 'leon-trial-spacer';
    spacer.setAttribute('aria-hidden', 'true');
    Object.assign(spacer.style, {
      height: '34px',
      flexShrink: '0',
    });

    document.body.insertBefore(spacer, document.body.firstChild);
    document.body.insertBefore(banner, document.body.firstChild);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountBanner, { once: true });
  } else {
    mountBanner();
  }
})();
`;

export async function buildTrialDist(tmpDir) {
  const shimDir = path.join(tmpDir, 'shims');
  const distDir = path.join(tmpDir, 'dist');
  fs.mkdirSync(shimDir, { recursive: true });
  const authShimPath = path.join(shimDir, 'trial_auth.js');
  const fsShimPath = path.join(shimDir, 'trial_firestore.js');
  const bootShimPath = path.join(shimDir, 'trial_boot.js');
  fs.writeFileSync(authShimPath, TRIAL_AUTH_SHIM, 'utf8');
  fs.writeFileSync(fsShimPath, TRIAL_FIRESTORE_SHIM, 'utf8');
  fs.writeFileSync(bootShimPath, TRIAL_BOOT_SHIM, 'utf8');

  const req = createRequire(path.join(FRONTEND_DIR, 'package.json'));
  const load = (name) => import(pathToFileURL(req.resolve(name)));
  const { build } = await load('vite');
  const react = (await load('@vitejs/plugin-react')).default;

  await build({
    configFile: false,
    root: FRONTEND_DIR,
    publicDir: false,
    logLevel: 'error',
    plugins: [
      {
        name: 'trial-boot-inject',
        enforce: 'pre',
        transform(code, id) {
          if (id.endsWith('/src/main.tsx')) {
            return `import ${JSON.stringify(bootShimPath)};\n${code}`;
          }
          return undefined;
        },
      },
      react(),
    ],
    define: {
      __APP_VERSION__: '"TRIAL"',
      __BUILD_ID__: '"TRIAL"',
    },
    resolve: {
      alias: {
        'firebase/firestore': fsShimPath,
        'firebase/auth': authShimPath,
        'firebase/app': authShimPath,
      },
    },
    build: {
      outDir: distDir,
      emptyOutDir: true,
      minify: false,
      reportCompressedSize: false,
    },
  });

  return { distDir, authShimPath, fsShimPath, bootShimPath };
}

export async function startTrialServer({ port = DEFAULT_PORT, host = '0.0.0.0', quiet = false } = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'leon-english-trial-'));
  const lanIps = getLanIps();
  const { distDir } = await buildTrialDist(tmpDir);
  const { key, cert, keyPath, certPath } = generateSelfSignedCert(tmpDir, lanIps);

  // 每次启动一个新编号，写进页面；页面靠它认出“服务器重启过”
  const runId = path.basename(tmpDir);
  const indexHtml = fs
    .readFileSync(path.join(distDir, 'index.html'), 'utf8')
    .replace('<head>', `<head><script>window.__TRIAL_RUN__=${JSON.stringify(runId)}</script>`);
  if (!indexHtml.includes('__TRIAL_RUN__')) throw new Error('index.html 里没有 <head>，写不进试用编号');

  const stores = new Map();
  const getCloud = (rawMode) => {
    const mode = normalizeTrialMode(rawMode);
    if (!stores.has(mode)) {
      stores.set(mode, { docs: seedTrialDocs(mode, getAthensTodayStr()), rev: {} });
    }
    return { mode, cloud: stores.get(mode) };
  };

  const staticRoots = [distDir, path.join(FRONTEND_DIR, 'public')];

  const server = https.createServer({ key, cert }, async (rq, rs) => {
    // 每个回应都必须带 CSP，由浏览器拦下连往 firestore.googleapis.com 等未授权外部地址的请求
    rs.setHeader('Content-Security-Policy', TRIAL_CSP);

    const u = new URL(rq.url || '/', 'https://localhost');

    // /api/ 一律返回 503
    if (u.pathname === '/api' || u.pathname.startsWith('/api/')) {
      rs.writeHead(503, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      });
      rs.end(JSON.stringify({ error: 'trial_disabled', message: '试用版不连后端接口' }));
      return;
    }

    const sendJson = (obj, status = 200) => {
      rs.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      });
      rs.end(JSON.stringify(obj ?? null));
    };

    if (u.pathname === '/__fs/get') {
      const id = u.searchParams.get('id') || '';
      const { cloud } = getCloud(u.searchParams.get('mode'));
      return sendJson(cloud.docs[id]);
    }
    if (u.pathname === '/__fs/reset') {
      const mode = normalizeTrialMode(u.searchParams.get('mode'));
      stores.delete(mode);
      return sendJson({ ok: true, mode });
    }
    if (u.pathname === '/__fs/op') {
      const id = u.searchParams.get('id') || '';
      const { cloud } = getCloud(u.searchParams.get('mode'));
      rq.setEncoding('utf8');
      let body = '';
      for await (const chunk of rq) body += chunk;
      try {
        const op = JSON.parse(body || '{}');
        return sendJson({ ok: applyCloudOp(cloud, id, op) });
      } catch {
        return sendJson({ ok: false, error: 'bad_json' }, 400);
      }
    }

    let reqPath = '';
    try {
      reqPath = decodeURIComponent(u.pathname);
    } catch {
      rs.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
      rs.end('Bad Request');
      return;
    }

    if (reqPath !== '/' && reqPath !== '/index.html') {
      const rel = reqPath.replace(/^\/+/, '');
      for (const root of staticRoots) {
        const resolved = path.resolve(root, rel);
        if ((resolved === root || resolved.startsWith(root + path.sep)) && fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
          const ext = path.extname(resolved).toLowerCase();
          rs.writeHead(200, {
            'content-type': MIME[ext] || 'application/octet-stream',
            'cache-control': ext === '.json' ? 'no-cache' : 'public, max-age=300',
          });
          rs.end(fs.readFileSync(resolved));
          return;
        }
      }
      if (path.extname(reqPath)) {
        rs.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        rs.end('Not Found');
        return;
      }
    }

    if (u.searchParams.get('reset') === '1') {
      stores.delete(normalizeTrialMode(u.searchParams.get('day')));
    }

    rs.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
    });
    rs.end(indexHtml);
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });

  const actualPort = server.address().port;
  const primaryIp = lanIps[0] || '127.0.0.1';
  const url = `https://${primaryIp}:${actualPort}`;
  const localUrl = `https://127.0.0.1:${actualPort}`;

  let closed = false;
  const close = () =>
    new Promise((resolve) => {
      if (closed) return resolve();
      closed = true;
      // iPad 还开着页面时连接不会自己断，不主动断开就一直关不掉
      const timer = setTimeout(resolve, 1500);
      server.close(() => {
        clearTimeout(timer);
        resolve();
      });
      server.closeAllConnections();
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5 });
      } catch {
        // 临时目录清理失败交由系统回收
      }
    });

  if (!quiet) {
    console.log('');
    console.log('============================================================');
    console.log('英语区块四 · iPad 试用版已启动（纯内存，不碰真实数据）');
    console.log('============================================================');
    console.log(`iPad（连同一个 Wi-Fi）在 Safari 地址栏输入：`);
    console.log(`  1. 从头试用（没摸底，计时都是 0）：`);
    console.log(`     ${url}/`);
    console.log(`  2. 直接跳到第 2 课：`);
    console.log(`     ${url}/?day=2`);
    console.log(`  3. 直接跳到第 1 周周测：`);
    console.log(`     ${url}/?day=check`);
    console.log(`     （也可以输入 ${url}/?day=6）`);
    console.log('');
    console.log(`本机 Mac 打开：${localUrl}/`);
    console.log(`安全策略：假登录 + 内存假数据库 + 全回应 CSP + /api/ 全部 503`);
    console.log(`临时证书位置（退出自动删除）：${certPath}`);
    console.log('停止方法：在此终端窗口按 Ctrl + C（停止后试用数据自动清空）');
    console.log('============================================================');
    console.log('');
  }

  return { server, port: actualPort, host, lanIps, url, localUrl, tmpDir, distDir, certPath, keyPath, stores, close };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  let port = Number(process.env.PORT || DEFAULT_PORT);
  const idx = process.argv.indexOf('--port');
  if (idx !== -1 && process.argv[idx + 1]) {
    const parsed = Number(process.argv[idx + 1]);
    if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535) port = parsed;
  }

  const inst = await startTrialServer({ port, host: '0.0.0.0', quiet: false }).catch((err) => {
    if (err?.code !== 'EADDRINUSE') throw err;
    console.error(`端口 ${port} 已经被占用：试用版可能已经在另一个终端窗口里开着。先到那个窗口按 Ctrl + C，再重新启动。`);
    process.exit(1);
  });
  const shutdown = async () => {
    console.log('\n正在关闭试用版并清理临时文件...');
    await inst.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGHUP', () => void shutdown()); // 直接关掉终端窗口
}
