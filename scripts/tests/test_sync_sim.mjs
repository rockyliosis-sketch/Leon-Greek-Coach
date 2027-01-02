#!/usr/bin/env node
/**
 * 断网模拟：真页面 + 真保存代码，接一个内存里的假云端，外网全部拦下，绝不碰 Leon 的数据。
 *   node scripts/tests/test_sync_sim.mjs            # 约 1 分钟，改了保存相关代码、发版前都要跑
 *   node scripts/tests/test_sync_sim.mjs 断网回主页   # 只跑名字里含这几个字的情况
 * 验的是：连接卡死、断网、刷新之后，孩子做的每一项都还在，积分不多不少；按钮点下去半秒内就变，不等云端。
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const fe = path.resolve(here, '../../frontend');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'leon-sync-sim-'));
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Athens' }).format(Date.now());
const MK = T.slice(0, 7).replace('-', '_');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const findChrome = () => {
  const root = path.join(os.homedir(), 'Library/Caches/ms-playwright');
  const dirs = fs.existsSync(root) ? fs.readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse() : [];
  const app = 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const linuxRoot = '/opt/ms-playwright';
  const linuxDirs = fs.existsSync(linuxRoot) ? fs.readdirSync(linuxRoot).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse() : [];
  return [
    process.env.CHROME_PATH,
    ...dirs.flatMap((d) => ['chrome-mac-arm64', 'chrome-mac'].map((a) => path.join(root, d, a, app))),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    ...linuxDirs.map((d) => path.join(linuxRoot, d, 'chrome-linux64/chrome')),
  ].find((p) => p && fs.existsSync(p));
};
const chromePath = findChrome();
if (!chromePath) {
  console.error('❌ 这台电脑没有可用的 Chrome，断网模拟没有跑，不能当成通过');
  process.exit(2);
}

// ── 打包：把 Firebase 换成假的，并把保存函数挂到 window 上 ──
const req = createRequire(path.join(fe, 'package.json'));
const load = (name) => import(pathToFileURL(req.resolve(name)));
const { build } = await load('vite');
const react = (await load('@vitejs/plugin-react')).default;
await build({
  configFile: false, root: fe, publicDir: false, logLevel: 'error',
  plugins: [
    {
      name: 'expose', enforce: 'pre',
      transform: (code, id) =>
        id.endsWith('/src/main.tsx') ? `${code}\nimport * as __db from './dbService';(window as any).__db=__db;` : undefined,
    },
    react(),
  ],
  define: { __APP_VERSION__: '"SIM"', __BUILD_ID__: '"SIM"' },
  resolve: {
    alias: {
      'firebase/firestore': path.join(here, 'sync_sim/fake_firestore.js'),
      'firebase/auth': path.join(here, 'sync_sim/fake_auth.js'),
      'firebase/app': path.join(here, 'sync_sim/fake_auth.js'),
    },
  },
  build: { outDir: path.join(tmp, 'dist'), emptyOutDir: true, minify: false, reportCompressedSize: false },
});

// ── 假云端：每种情况一份独立数据 ──
const seed = () => ({
  shared_state: {
    shard_manifest: { version: 2, vocabShards: ['vocab_bank_0'], circledShards: ['textbook_notes_0'], activeAnswerMonths: [MK], activeMissionMonths: [] },
    score: 100, daily_rewards_awarded: {}, daily_missions: {}, completed_date_modules: { [T]: ['spelling'] }, skipped_date_modules: {},
    page_progress: [{ id: 'p0', bookId: 'b1', upToPage: 1, date: T }], unit_study_dates: {}, daily_reading: {}, practice_progress: {},
    gold_saint_sanctuary: { old: 1 }, g3_glossa_progress: { completedLessonIds: [], completedUnitIds: [], dailyCompletedLesson: {} },
  },
  vocab_bank_0: { shardIndex: 0, words: [{ id: 1, word_greek: 'σπίτι', word_chinese: '家', note_date: T, book_id: '今日生词笔记', unit: 200 }] },
  textbook_notes_0: { shardIndex: 0, circledWordsByBookPage: {} },
  textbook_notes_srs: { vocab_srs: { old: { level: 1 } } },
  ai_cache_current: { aiAssistCache: {} },
  [`answer_log_${MK}`]: { month: MK, entries: [{ d: T, m: 'quiz', q: 'old', ok: true, h: false, ms: 1, t: 1 }] },
  answer_log_mistakes: { mistakes: {} },
  model_gym_state: { outcomes: {} },
  model_gym_mastery: { state: { tieredSections: { oldSec: { sectionId: 'oldSec', stage: 'base', okIds: ['a'], wrongIds: [] } }, tutorList: [] } },
  user_feedback_0: { user_feedback: [{ id: 'fb0', status: 'pending', greek: 'x' }] },
});
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const deep = (a, b) => Object.entries(b).reduce((o, [k, v]) => ({ ...o, [k]: isObj(v) ? deep(o[k] || {}, v) : v }), { ...a });
const applyOp = (cloud, id, op) => {
  if (op.ifRev && Number(op.ifRev) !== (cloud.rev[id] || 0)) return false;
  if (op.set) cloud.docs[id] = op.set;
  else if (op.merge) cloud.docs[id] = deep(cloud.docs[id] || {}, op.merge);
  else
    for (const [segs, v, del] of op.patch) {
      let t = (cloud.docs[id] ??= {});
      for (const s of segs.slice(0, -1)) t = isObj(t[s]) ? t[s] : (t[s] = {});
      if (del) delete t[segs.at(-1)];
      else t[segs.at(-1)] = v;
    }
  cloud.rev[id] = (cloud.rev[id] || 0) + 1;
  return true;
};
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg' };
const serve = async () => {
  const cloud = { docs: seed(), rev: {} };
  const server = http.createServer(async (rq, rs) => {
    const u = new URL(rq.url, 'http://x');
    const id = u.searchParams.get('id');
    const json = (o) => rs.setHeader('content-type', 'application/json').end(JSON.stringify(o ?? null));
    if (u.pathname === '/__fs/get') return json(cloud.docs[id]);
    if (u.pathname === '/__fs/rev') return json({ v: cloud.docs[id], rev: cloud.rev[id] || 0 });
    if (u.pathname === '/__fs/op') {
      rq.setEncoding('utf8'); // 不设的话，汉字会在分段处被切成乱码
      let body = '';
      for await (const c of rq) body += c;
      return json({ ok: applyOp(cloud, id, JSON.parse(body)) });
    }
    for (const root of [path.join(tmp, 'dist'), path.join(fe, 'public')]) {
      const f = path.join(root, decodeURIComponent(u.pathname));
      if (f.startsWith(root) && fs.existsSync(f) && fs.statSync(f).isFile()) {
        return rs.setHeader('content-type', mime[path.extname(f)] || 'application/octet-stream').end(fs.readFileSync(f));
      }
    }
    if (path.extname(u.pathname)) return rs.writeHead(404).end();
    rs.setHeader('content-type', 'text/html').end(fs.readFileSync(path.join(tmp, 'dist/index.html')));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { cloud, url: `http://127.0.0.1:${server.address().port}` };
};

// ── 浏览器 ──
const chrome = spawn(chromePath, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${path.join(tmp, 'profile')}`, '--no-first-run',
  ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
const finish = (code) => {
  chrome.once('exit', () => {
    try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); } catch { /* 临时目录，系统会清 */ }
    process.exit(code);
  });
  chrome.kill();
  setTimeout(() => process.exit(code), 4000);
};
const guard = setTimeout(() => { console.error('❌ 超过 10 分钟没跑完'); finish(1); }, 600000);
const devtools = await new Promise((r) => {
  let buf = '';
  chrome.stderr.on('data', (d) => { buf += d; const m = buf.match(/ws:\/\/(127\.0\.0\.1:\d+)/); if (m) r(`http://${m[1]}`); });
});
const openPage = async () => {
  const t = await (await fetch(`${devtools}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let n = 0;
  const waiting = new Map();
  const errors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) waiting.get(d.id)?.(d);
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description?.slice(0, 200));
  };
  const cmd = (method, params = {}) => new Promise((r) => {
    const id = ++n;
    waiting.set(id, r);
    setTimeout(() => r({}), 8000);
    ws.send(JSON.stringify({ id, method, params }));
  });
  await cmd('Page.enable');
  await cmd('Runtime.enable');
  const run = async (code) => {
    const r = await cmd('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description);
    return r.result?.result?.value;
  };
  let script;
  const go = async (url, net, needReady = true, init = '') => {
    if (script) await cmd('Page.removeScriptToEvaluateOnNewDocument', { identifier: script });
    script = (await cmd('Page.addScriptToEvaluateOnNewDocument', {
      source: `window.alert=()=>{};window.confirm=()=>true;window.__net=${JSON.stringify({ sdk: 'ok', rest: 'on', lat: 0, ...net })};${init}`,
    })).result.identifier;
    await cmd('Page.navigate', { url });
    for (let i = 0; i < 40; i++) {
      await sleep(300);
      const ok = await run(`return !!window.__db && (${!needReady} || !!window.__db.getCurrentSharedState()._shardsHydrated)`).catch(() => false);
      if (ok) return;
    }
    throw new Error('页面没有准备好');
  };
  const shot = async () => Buffer.from((await cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64');
  const setViewport = (width, height) =>
    cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: width < 1000 });
  return { run, go, shot, setViewport, errors, setNet: (net) => run(`Object.assign(window.__net, ${JSON.stringify(net)})`) };
};

// ── 孩子做的每一种进度各写一条 ──
const DO_WORK = `
const d = window.__db, s = d.getCurrentSharedState(), T = ${JSON.stringify(T)};
window.__done = {};
const w = (k, p) => { Promise.resolve(p).then((v) => { window.__done[k] = v === undefined ? 'ok' : v; }, (e) => { window.__done[k] = '出错 ' + e.message; }); };
const base = () => ({ date: T, blocks: {}, vocabChecks: { morning: false, afternoon: false, night: false } });
w('任务计时', d.mutateMissionTimersAtomic(T, base, (p) => ({ ...p, blocks: { ...p.blocks, block_web: { status: 'done', elapsedSec: 3383, currentStep: 1, runningSinceMs: null } } })).then(() => {}));
d.recordLocalCompletedModule(T, 'quiz');
w('模块打卡', d.saveSharedState({ completed_date_modules: { ...s.completed_date_modules, [T]: [...(s.completed_date_modules?.[T] || []), 'quiz'] } }));
const entry = { d: T, m: 'spelling', q: 'νέο', ok: false, h: false, ms: 1234, t: Date.now(), v: 'SIM' };
w('做题记录', d.saveSharedState({ answer_log: [...(s.answer_log || []), entry] }));
w('每日阅读', d.saveSharedState({ daily_reading: { dr_new: { d: T, score: 5, total: 5 } } }));
w('单词复习', d.saveSharedState({ vocab_srs: { ...s.vocab_srs, neo: { level: 3 } } }));
w('新录生词', d.appendCustomVocabSafe([{ id: 99, word_greek: 'δοκιμή', word_chinese: '测试', note_date: T, book_id: '今日生词笔记', unit: 200 }]).then(() => {}));
w('课本页码', d.saveSharedState({ page_progress: [...(s.page_progress || []), { id: 'p_new', bookId: 'b1', upToPage: 9, date: T }] }));
d.savePracticeModuleProgress(T, 'matching', { doneIds: ['x'], index: 7, score: 1, walked: 7, updatedAt: Date.now() });
w('闯关进度', d.saveSharedState({ adaptive_mastery_state: { ...s.adaptive_mastery_state, tieredSections: { ...s.adaptive_mastery_state?.tieredSections, newSec: { sectionId: 'newSec', stage: 'base', okIds: ['q1'], wrongIds: [] } }, tutorList: [{ id: 'q9', date: T, topicZh: 'x', promptEl: 'x', promptZh: 'x', bookCode: 'x' }] } }));
w('黄金十二宫', d.saveSharedState({ gold_saint_sanctuary: { ...s.gold_saint_sanctuary, neo: 1 } }));
w('跳过的题', d.saveSharedState({ skipped_date_modules: { ...s.skipped_date_modules, [T]: { spelling: ['7'] } } }));
w('课本圈词', d.saveSharedState({ textbook_preferences: { circledWordsByBookPage: { ...s.textbook_preferences?.circledWordsByBookPage, 'b:1': [{ greek: 'νέο', zh: '新' }] } } }));
w('题目报错', d.saveUserFeedbackReliable({ id: 'fb_new', questionId: '1', greek: 'x', expected: 'y', status: 'pending', date: T, note: '我觉得也对' }, s.user_feedback).then((r) => r.syncedVia));
w('积分', d.settleDailyXpRewardsAtomic((x) => ({ newlyEarnedXp: x.daily_rewards_awarded?.sim ? 0 : 4, nextDailyRewardsAwarded: { ...x.daily_rewards_awarded, sim: true }, hasMissingFlag: false })).then((r) => (r ? r.nextScore : null)));
`;
const CHECKS = {
  任务计时: (s) => s.daily_missions?.[T]?.blocks?.block_web?.status === 'done' && s.daily_missions[T].blocks.block_web.elapsedSec === 3383,
  模块打卡: (s) => ['quiz', 'spelling'].every((m) => s.completed_date_modules?.[T]?.includes(m)),
  做题记录: (s) => ['old', 'νέο'].every((q) => s.answer_log?.filter((e) => e.q === q).length === 1),
  每日阅读: (s) => s.daily_reading?.dr_new?.score === 5,
  单词复习: (s) => s.vocab_srs?.neo?.level === 3 && Boolean(s.vocab_srs.old),
  新录生词: (s) => s.custom_vocab?.some((x) => x.id === 99) && s.custom_vocab.some((x) => x.id === 1),
  课本页码: (s) => ['p0', 'p_new'].every((id) => s.page_progress?.some((p) => p.id === id)),
  做到第几题: (s) => s.practice_progress?.[T]?.matching?.index === 7,
  闯关进度: (s) => Boolean(s.adaptive_mastery_state?.tieredSections?.newSec && s.adaptive_mastery_state.tieredSections.oldSec && s.adaptive_mastery_state.tutorList?.length === 1),
  黄金十二宫: (s) => s.gold_saint_sanctuary?.neo === 1 && s.gold_saint_sanctuary.old === 1,
  跳过的题: (s) => s.skipped_date_modules?.[T]?.spelling?.[0] === '7',
  课本圈词: (s) => s.textbook_preferences?.circledWordsByBookPage?.['b:1']?.length === 1,
  题目报错: (s) => ['fb0', 'fb_new'].every((id) => s.user_feedback?.some((f) => f.id === id)),
};
const cloudState = (c) => ({
  ...c.shared_state,
  answer_log: c[`answer_log_${MK}`]?.entries,
  custom_vocab: c.vocab_bank_0?.words,
  vocab_srs: c.textbook_notes_srs?.vocab_srs,
  adaptive_mastery_state: c.model_gym_mastery?.state,
  user_feedback: c.user_feedback_0?.user_feedback,
  textbook_preferences: { circledWordsByBookPage: c.textbook_notes_0?.circledWordsByBookPage },
});
const missing = (s, checks = CHECKS) => Object.entries(checks).filter(([, f]) => !f(s)).map(([k]) => k);

// ── 第二轮：同样这些进度又往前做了几题 ──
const DO_MORE = `
const d = window.__db, s = d.getCurrentSharedState(), T = ${JSON.stringify(T)};
const base = () => ({ date: T, blocks: {}, vocabChecks: { morning: false, afternoon: false, night: false } });
void d.mutateMissionTimersAtomic(T, base, (p) => ({ ...p, blocks: { ...p.blocks, block_web: { ...p.blocks.block_web, elapsedSec: 3500 } } }));
d.recordLocalCompletedModule(T, 'matching');
void d.saveSharedState({ completed_date_modules: { ...s.completed_date_modules, [T]: [...s.completed_date_modules[T], 'matching'] } });
void d.saveSharedState({ answer_log: [...s.answer_log, { d: T, m: 'spelling', q: 'δεύτερο', ok: true, h: false, ms: 99, t: Date.now(), v: 'SIM' }] });
void d.saveSharedState({ daily_reading: { dr_two: { d: T, score: 4, total: 5 } } });
void d.saveSharedState({ vocab_srs: { ...s.vocab_srs, neo: { level: 4 } } });
void d.appendCustomVocabSafe([{ id: 100, word_greek: 'δεύτερος', word_chinese: '第二', note_date: T, book_id: '今日生词笔记', unit: 200 }]);
void d.saveSharedState({ page_progress: [...s.page_progress, { id: 'p_two', bookId: 'b1', upToPage: 12, date: T }] });
d.savePracticeModuleProgress(T, 'matching', { doneIds: ['x', 'y'], index: 12, score: 2, walked: 12, updatedAt: Date.now() });
void d.saveSharedState({ adaptive_mastery_state: { ...s.adaptive_mastery_state, tieredSections: { ...s.adaptive_mastery_state.tieredSections, newSec: { sectionId: 'newSec', stage: 'base', okIds: ['q1', 'q2'], wrongIds: [] } } } });
void d.saveSharedState({ gold_saint_sanctuary: { ...s.gold_saint_sanctuary, neo: 2 } });
void d.saveSharedState({ skipped_date_modules: { ...s.skipped_date_modules, [T]: { spelling: ['7', '8'] } } });
void d.saveSharedState({ textbook_preferences: { circledWordsByBookPage: { ...s.textbook_preferences.circledWordsByBookPage, 'b:1': [{ greek: 'νέο', zh: '新' }, { greek: 'δύο', zh: '二' }] } } });
void d.saveUserFeedbackReliable({ id: 'fb_two', questionId: '2', greek: 'x', expected: 'y', status: 'pending', date: T, note: '第二条' }, s.user_feedback);
`;
const MORE_CHECKS = {
  任务计时: (s) => s.daily_missions?.[T]?.blocks?.block_web?.elapsedSec === 3500 && s.daily_missions[T].blocks.block_web.status === 'done',
  模块打卡: (s) => ['quiz', 'spelling', 'matching'].every((m) => s.completed_date_modules?.[T]?.includes(m)),
  做题记录: (s) => ['old', 'νέο', 'δεύτερο'].every((q) => s.answer_log?.filter((e) => e.q === q).length === 1),
  每日阅读: (s) => s.daily_reading?.dr_new?.score === 5 && s.daily_reading.dr_two?.score === 4,
  单词复习: (s) => s.vocab_srs?.neo?.level === 4 && Boolean(s.vocab_srs.old),
  新录生词: (s) => [1, 99, 100].every((id) => s.custom_vocab?.some((x) => x.id === id)),
  课本页码: (s) => ['p0', 'p_new', 'p_two'].every((id) => s.page_progress?.some((p) => p.id === id)),
  做到第几题: (s) => s.practice_progress?.[T]?.matching?.index === 12,
  闯关进度: (s) => s.adaptive_mastery_state?.tieredSections?.newSec?.okIds?.length === 2 && Boolean(s.adaptive_mastery_state.tieredSections.oldSec),
  黄金十二宫: (s) => s.gold_saint_sanctuary?.neo === 2 && s.gold_saint_sanctuary.old === 1,
  跳过的题: (s) => s.skipped_date_modules?.[T]?.spelling?.length === 2,
  课本圈词: (s) => s.textbook_preferences?.circledWordsByBookPage?.['b:1']?.length === 2,
  题目报错: (s) => ['fb0', 'fb_new', 'fb_two'].every((id) => s.user_feedback?.some((f) => f.id === id)),
};

const HANG = { sdk: 'hang', rest: 'on' };
const OFF = { sdk: 'hang', rest: 'off' };
/** xp：这种情况下当场能不能结算积分（结算不成的由主页下次自动补，不能先在本机显示假分数） */
const CASES = [
  { name: '网络正常', net: {}, wait: 5000, to: '/', xp: true },
  { name: '通道卡死、直连可用，等 18 秒刷新', net: HANG, wait: 18000, to: '/', xp: true },
  { name: '通道卡死，3 秒就刷新', net: HANG, wait: 3000, to: '/' },
  { name: '断网，18 秒后刷新，断网回主页', net: OFF, wait: 18000, to: '/', xp: false },
  { name: '断网，18 秒后刷新，断网回刷题页，网速慢', net: OFF, wait: 18000, to: '/practice', lat: 1500, xp: false },
  { name: '断网，做完马上刷新', net: OFF, wait: 300, to: '/' },
  { name: '断网后恢复，不刷新', net: OFF, wait: 18000, recover: true, xp: false },
  { name: '断网时打开页面就开始做，恢复后刷新', net: OFF, openOffline: true, wait: 12000, to: '/' },
  { name: '通道很慢，迟到的写入不能重复加分', net: { sdk: 'slow', rest: 'on' }, wait: 26000, to: '/', xp: true },
  { name: '浏览器空间塞满时断网，做完刷新', net: OFF, wait: 3000, to: '/', fill: true },
  { name: '浏览器完全存不进、又断网，恢复后不刷新', net: OFF, wait: 18000, recover: true, xp: false, blocked: true },
  { name: '断网期间另一台设备也在写', net: OFF, wait: 3000, to: '/', other: true },
  { name: '积分撞车：前两次被别的保存抢先，第三次存上', settle: { clash: 2 }, want: 104, tries: 3 },
  { name: '积分撞车：次次被抢先，最多试 3 次', settle: { clash: 99 }, want: null, tries: 3 },
  { name: '积分撞车：别的设备已经加过这笔，不能再加', settle: { clash: 1, clashPatch: [[['score'], 104, 0], [['daily_rewards_awarded'], { sim: true }, 0]] }, want: null, score: 104, tries: 1 },
  { name: '积分结算遇到其他错误，只试一次', settle: { condFail: 503 }, want: null, tries: 1 },
  { name: '补发到一半关页面：断网后恢复', net: OFF, half: 'close' },
  { name: '补发到一半关页面：通道卡死、直连可用', net: HANG, half: 'close' },
  { name: '补发到一半：不关页面，全部补完', net: OFF, half: 'stay' },
  { name: '直连存好后换设备接着做，回来不许盖掉', net: HANG, half: 'other' },
  { name: '留着的之后又点了一下，断着网关页面', newer: true },
  { name: '跨月：上月有没存上的题，上月那份晚到 1.5 秒', roll: 'late', net: { slowGet: { answer_log_2026_12: 1500 } } },
  { name: '跨月：没有欠账，刷题页自动补传昨天的缓存', roll: 'cache', net: { slowGet: { answer_log_2026_12: 4000 } } },
  { name: '跨月：上月那份一直读不到，后来恢复', roll: 'unread', net: { noGet: ['answer_log_2026_12'] } },
  { name: '跨月：上次关页面时「先留着」的上月题，云端又退回去了', roll: 'held', net: { slowGet: { answer_log_2026_12: 1500 } } },
  { name: '跨月：通道卡死、直连可用', roll: 'rest', net: {} },
  { name: '跨月：上月那份云端本来就没有', roll: 'none', net: {} },
  { name: '跨月：开着页面跨过零点', roll: 'midnight', net: {} },
  { name: '点按钮：网络正常', net: {}, wait: 5000, tap: true },
  { name: '点按钮：通道很慢', net: { sdk: 'slow', rest: 'on' }, wait: 30000, tap: true },
  { name: '点按钮：通道卡死', net: HANG, wait: 30000, tap: true },
  { name: '点按钮：断网', net: OFF, wait: 30000, tap: true },
  { name: '加时：必做 40 分钟已满，自己加的 20 分钟没用完，可以结束', extra: { min: 20, sec: 3088 }, pass: true },
  { name: '加时：必做 40 分钟还没满，加了时也不能提前结束', extra: { min: 20, sec: 1800 }, pass: false },
  { name: '没加时：必做 40 分钟还没满，不能结束', extra: { min: 0, sec: 1800 }, pass: false },
  { name: '示范中学：重学进请私教讲后点下一题立刻切题，连点不误判下一题', mgNext: true },
];

/**
 * 点按钮要立刻变：真页面上点「私教课」和「开始计时 / 暂停」，量多久变样，之后一直盯着不许自己跳回去。
 * 云端存得慢、存不上，都不能让孩子等。
 */
const TAP_LIMIT_MS = 500;
const runTapCase = async (c) => {
  const bad = [];
  // 量的是网站快不快：等其他情况的几十个页面都打开完再点，免得把电脑忙不过来算进去
  if (picked.length > 8) await sleep(8000);
  const { cloud, url } = await serve();
  const page = await openPage();
  await page.go(`${url}/`, {});
  await sleep(1500);
  await page.setNet(c.net);
  await page.run(`
    const btn = (re) => [...document.querySelectorAll('button')].find((b) => re.test(b.textContent.trim()));
    const TIMER = /^(开始计时|继续计时|暂停)$/;
    window.__look = () => ({ tutor: btn(/^今天[有无]私教课/)?.textContent.trim(), running: btn(TIMER)?.textContent.trim() === '暂停' });
    window.__tap = async (what) => {
      const before = window.__look()[what];
      const el = btn(what === 'tutor' ? /^今天[有无]私教课/ : TIMER);
      if (!el) return -1;
      window.__want = null;
      const t0 = performance.now();
      el.click();
      while (window.__look()[what] === before && performance.now() - t0 < 3000) await new Promise((r) => setTimeout(r, 10));
      const ms = Math.round(performance.now() - t0);
      window.__want = { ...window.__look() };
      return window.__look()[what] === before ? 99999 : ms;
    };
    window.__flips = [];
    setInterval(() => {
      const now = window.__look();
      if (window.__want && JSON.stringify(now) !== JSON.stringify(window.__want)) window.__flips.push(JSON.stringify(now));
    }, 20);`);
  const first = await page.run('return window.__look()');
  const tap = async (what, label) => {
    const ms = await page.run(`return window.__tap('${what}')`);
    if (ms < 0) bad.push(`没找到按钮：${label}`);
    else if (ms > TAP_LIMIT_MS) bad.push(`${label}：${ms === 99999 ? '3 秒都没变' : `${ms} 毫秒才变`}`);
    else console.log(`     ${c.name}｜${label}：${ms} 毫秒`);
  };
  await tap('tutor', '点一下私教课');
  await tap('tutor', '马上再点一下改回来');
  await tap('tutor', '第三下');
  const want = await page.run('return window.__look()');
  if (want.tutor === first.tutor) bad.push('点了三下，私教课应该和原来相反');
  await tap('running', '开始计时');
  await sleep(6000);
  await tap('running', '暂停');
  await sleep(c.wait);
  const flips = await page.run('return window.__flips');
  if (flips.length) bad.push(`点完以后自己又跳了 ${flips.length} 次，例如 ${flips[0]}`);
  if (c.net === OFF) {
    await page.setNet({ sdk: 'ok', rest: 'on' });
    await page.run("window.dispatchEvent(new Event('online'))");
    await sleep(8000);
  }
  const rec = cloud.docs.shared_state.daily_missions?.[T];
  const timer = Object.values(rec?.vocabTimers || {}).find((x) => x.elapsedSec > 0 || x.runningSinceMs);
  if (rec?.hasTutorClass !== want.tutor?.startsWith('今天有')) bad.push(`云端的私教课不对：${rec?.hasTutorClass}`);
  if (timer?.runningSinceMs) bad.push('云端显示计时还在跑');
  if (!(timer?.elapsedSec >= 5 && timer.elapsedSec <= 8)) bad.push(`计了 6 秒左右，云端记成 ${timer?.elapsedSec} 秒`);
  if (page.errors.length) bad.push(`页面报错：${page.errors[0]}`);
  return bad;
};

/** 孩子自己加的时间不算必做：真页面上点「区块一全部通关」，看能不能过（2027-01-02 他多加 20 分钟后点不动） */
const runExtraCase = async (c) => {
  const bad = [];
  const { cloud, url } = await serve();
  cloud.docs.shared_state.daily_missions = { [T]: {
    date: T, dayModeOverride: 'long_holiday', vocabChecks: { morning: false, afternoon: false, night: false },
    blocks: { block_school: { status: 'in_progress', currentStep: 2, elapsedSec: c.extra.sec, extraMinutes: c.extra.min, runningSinceMs: null } },
  } };
  cloud.docs[`answer_log_${MK}`].entries.push(...Array.from({ length: 10 }, (_, i) => ({ d: T, m: 'adaptive_g3', q: `g${i}`, ok: true, h: false, ms: 1, t: i + 2 })));
  const page = await openPage();
  await page.go(`${url}/`, {});
  await sleep(1500);
  const click = (re) => page.run(`const b = [...document.querySelectorAll('button')].find((x) => ${re}.test(x.textContent)); b?.click(); return !!b;`);
  if (!(await click('/继续向导通关/'))) return ['没找到进入区块一的按钮'];
  await sleep(800);
  const hint = await page.run("return document.body.innerText.includes('这是你自己加的时间，随时可以结束')");
  if (hint !== c.pass) bad.push(`「随时可以结束」的提示${hint ? '不该出现' : '没出现'}`);
  if (process.env.SIM_SHOT) fs.writeFileSync(`${process.env.SIM_SHOT}-${c.extra.min}-${c.extra.sec}-a.png`, await page.shot());
  if (!(await click('/区块一全部通关/'))) return [...bad, '没找到「区块一全部通关」按钮'];
  await sleep(1500);
  if (process.env.SIM_SHOT) fs.writeFileSync(`${process.env.SIM_SHOT}-${c.extra.min}-${c.extra.sec}-b.png`, await page.shot());
  const text = await page.run('return document.body.innerText');
  const status = cloud.docs.shared_state.daily_missions[T].blocks.block_school.status;
  if (c.pass) {
    if (!text.includes('区块通关成功') || status !== 'done') bad.push(`点了没有通关，云端是 ${status}`);
    if (text.includes('自动顺延叠加')) bad.push('自己加的时间被说成欠下的，要顺延');
  } else if (status === 'done' || !text.includes('必做时间还差 10:00')) bad.push(`没学满却放行，或没说清还差多少，云端是 ${status}`);
  if (page.errors.length) bad.push(`页面报错：${page.errors[0]}`);
  return bad;
};

/** 积分结算走直连时撞上别的保存：只有版本冲突才重来，最多 3 次，绝不多加 */
const runSettleCase = async (c) => {
  const bad = [];
  const { cloud, url } = await serve();
  const page = await openPage();
  await page.go(`${url}/`, {});
  await sleep(1000);
  await page.setNet({ ...HANG, ...c.settle });
  await page.run(`window.__db.settleDailyXpRewardsAtomic((x) => (x.daily_rewards_awarded?.sim
    ? { newlyEarnedXp: 0, nextDailyRewardsAwarded: x.daily_rewards_awarded, hasMissingFlag: false }
    : { newlyEarnedXp: 4, nextDailyRewardsAwarded: { ...x.daily_rewards_awarded, sim: true }, hasMissingFlag: false })).then((r) => { window.__got = { v: r && r.nextScore }; })`.replace(/^/, 'void '));
  let got;
  for (let i = 0; i < 40 && !got; i++) {
    await sleep(500);
    got = await page.run('return window.__got');
  }
  if (!got || got.v !== c.want) bad.push(`积分结算返回 ${JSON.stringify(got?.v)}，应为 ${c.want}`);
  const score = c.score ?? c.want ?? 100;
  if (cloud.docs.shared_state.score !== score) bad.push(`云端积分应为 ${score}，实际 ${cloud.docs.shared_state.score}`);
  const tries = await page.run('return window.__net.condWrites');
  if (tries !== c.tries) bad.push(`应该写 ${c.tries} 次，实际 ${tries} 次`);
  if (page.errors.length) bad.push(`页面报错：${page.errors[0]}`);
  return bad;
};

/**
 * 官方组件里还排着旧的几份，直连已经把最新的存上了；接着旧的按顺序补发，把云端暂时改回旧样子。
 * 这时关页面，后面几题不能丢；换设备接着做过的，也不能被这台设备盖回去。
 */
const runHalfCase = async (c) => {
  const bad = [];
  const { cloud, url } = await serve();
  const page = await openPage();
  await page.go(`${url}/`, {});
  await sleep(1000);
  await page.setNet(c.net);
  await page.run(DO_WORK);
  await sleep(17000);
  const mark = await page.run('return window.__net.queued');
  await page.run(DO_MORE);
  await sleep(17000);
  if (c.net === OFF) {
    await page.setNet({ rest: 'on' });
    await page.run("window.dispatchEvent(new Event('online'))");
  }
  // 连接还卡着，但直连已经存好：不许一直提示没存上
  let left = ['?'];
  for (let i = 0; i < 40 && left.length; i++) {
    await sleep(500);
    left = await page.run('return window.__db.unsavedLabels(0)');
  }
  if (left.length) bad.push(`直连可用，却一直算没存上：${left.join('、')}`);
  // 断网时的「模块打卡」走它自己的待确认清单，要等官方组件恢复或重开页面才补，这里不查
  const direct = missing(cloudState(cloud.docs), MORE_CHECKS).filter((k) => c.net === HANG || k !== '模块打卡');
  if (direct.length) bad.push(`直连没有把最新的存上：${direct.join('、')}`);

  if (c.half === 'other') {
    await page.go('about:blank', {}, false).catch(() => {});
    applyOp(cloud, 'textbook_notes_srs', { patch: [[['vocab_srs', 'neo'], { level: 9 }]] });
    applyOp(cloud, 'shared_state', { patch: [
      [['practice_progress', T, 'matching'], { doneIds: ['x', 'y', 'z'], index: 20, score: 3, walked: 20, updatedAt: Date.now() }],
      [['gold_saint_sanctuary', 'neo'], 5],
      [['skipped_date_modules', T, 'spelling'], []],
      [['daily_missions', T, 'blocks', 'block_web', 'elapsedSec'], 3600],
      [['daily_missions', T, 'hasTutorClass'], true],
    ] });
    applyOp(cloud, 'model_gym_mastery', { patch: [[['state', 'tieredSections', 'newSec', 'okIds'], ['q1', 'q2', 'q3']]] });
  } else if (c.half === 'close') {
    await page.setNet({ sdk: 'ok', budget: mark });
    for (let i = 0; i < 50 && (await page.run('return window.__net.sent')) < mark; i++) await sleep(100);
    await sleep(500);
    const back = missing(cloudState(cloud.docs), MORE_CHECKS);
    if (back.length < 8) bad.push(`没有模拟出「停在一半」，这项没测到：只退回了 ${back.join('、')}`);
  } else await page.setNet({ sdk: 'ok' });

  if (c.half === 'stay') await sleep(6000);
  else {
    await page.go(`${url}/`, {});
    await sleep(6000);
  }
  const state = 'return window.__db.getCurrentSharedState()';
  if (c.half === 'other') {
    for (const [where, s] of [['云端', cloudState(cloud.docs)], ['页面上', await page.run(state)]]) {
      const wrong = Object.entries({
        单词复习: s.vocab_srs.neo.level === 9,
        做到第几题: s.practice_progress[T].matching.index === 20,
        黄金十二宫: s.gold_saint_sanctuary.neo === 5,
        跳过的题: s.skipped_date_modules[T].spelling.length === 0,
        闯关进度: s.adaptive_mastery_state.tieredSections.newSec.okIds.length === 3,
        任务计时: s.daily_missions[T].blocks.block_web.elapsedSec === 3600 && s.daily_missions[T].hasTutorClass === true,
      }).filter(([, ok]) => !ok).map(([k]) => k);
      if (wrong.length) bad.push(`${where}盖掉了另一台设备后来做的：${wrong.join('、')}`);
    }
  } else {
    const inCloud = missing(cloudState(cloud.docs), MORE_CHECKS);
    if (inCloud.length) bad.push(`云端丢了后面几题：${inCloud.join('、')}`);
    const onPage = missing(await page.run(state), MORE_CHECKS);
    if (onPage.length) bad.push(`页面上丢了后面几题：${onPage.join('、')}`);
  }
  if (cloud.docs.shared_state.score !== 104 && c.net === HANG) bad.push(`积分应为 104，实际 ${cloud.docs.shared_state.score}`);
  const rest = await page.run("return Object.keys(localStorage).filter((k) => /^leon_(save_outbox|dirty_mission|held_mission)/.test(k)).map((k) => localStorage[k]).join(' ').slice(0, 300)");
  if (rest) bad.push(`都存上了，待存清单却没清空：${rest}`);
  if (page.errors.length) bad.push(`页面报错：${page.errors[0]}`);
  return bad;
};

/**
 * 跨月：页面时钟拨到希腊时间 2027-01-01，12 月那份在云端有 3 条新的、2 条没有时间的旧的。
 * 补传上个月的题只能并进去，绝不能把整份盖成只剩这几条；读不到就先不写，1 月的照存。
 */
const DEC = 'answer_log_2026_12';
const JAN = 'answer_log_2027_01';
const log = (d, q, t) => ({ d, m: 'spelling', q, ok: true, h: false, ms: 900 + t, t });
// 头两条是没有时间的旧记录，看着一样，也不能并成一条
const DEC_OLD = [...[true, false].map((ok) => ({ d: '2026-12-28', m: 'matching', q: 'ίδιο', ok, h: false })), log('2026-12-28', 'παλιό1', 1), log('2026-12-30', 'παλιό2', 2), log('2026-12-31', 'παλιό3', 3)];
const runRolloverCase = async (c) => {
  const bad = [];
  const { cloud, url } = await serve();
  cloud.docs.shared_state.shard_manifest.activeAnswerMonths = ['2026_12'];
  cloud.docs.shared_state.completed_date_modules = {};
  cloud.docs[JAN] = { month: '2027_01', entries: [] };
  if (c.roll === 'none') delete cloud.docs[DEC];
  // 跨零点那种情况一开始 12 月还是当月，走整份保存，不放没有时间的旧记录
  else cloud.docs[DEC] = { month: '2026_12', entries: c.roll === 'midnight' ? DEC_OLD.slice(2) : DEC_OLD };
  const old = (cloud.docs[DEC]?.entries || []).map((e) => e.q);
  const owed = { ...log('2026-12-31', 'χρωστάω', 4), ok: false, w: ['x'] };
  const at = c.roll === 'midnight' ? '2026-12-31T21:59:48Z' : '2027-01-01T08:00:00Z';
  // 只拨时钟，不停表；本机存的东西只在第一次打开时放进去
  const init = `
    { const Real = Date, off = Real.parse('${at}') - ${Date.now()};
      window.Date = class extends Real { constructor(...a) { a.length ? super(...a) : super(Real.now() + off); } static now() { return Real.now() + off; } };
      const F = Intl.DateTimeFormat.prototype, parts = F.formatToParts, fmt = Object.getOwnPropertyDescriptor(F, 'format').get;
      F.formatToParts = function (d) { return parts.call(this, d ?? Date.now()); };
      Object.defineProperty(F, 'format', { configurable: true, get() { const f = fmt.call(this); return (d) => f(d ?? Date.now()); } });
      if (location.protocol === 'http:' && !localStorage.simSeeded) {
        localStorage.simSeeded = '1';
        ${c.roll === 'cache' ? `localStorage.leon_answer_log = ${JSON.stringify(JSON.stringify(DEC_OLD.slice(-1)))};` : ''}
        ${['cache', 'midnight', 'rest'].includes(c.roll) ? '' : `localStorage.leon_save_outbox_v1 = JSON.stringify({ answer_log: { '2026-12-31|spelling|χρωστάω|4|0': { v: ${JSON.stringify(owed)}, n: 'sim_1', at: Date.now() - 3600000${c.roll === 'held' ? ", held: 'old_page', was: []" : ''} } } });`}
      }
    }`;
  const qs = (id) => (cloud.docs[id]?.entries || []).map((e) => e.q);
  const outbox = () => page.run("return localStorage.leon_save_outbox_v1 || ''");
  const same = (label, got, want) => {
    if ([...got].sort().join() !== [...want].sort().join()) bad.push(`${label}应为 ${want.join('、') || '空'}，实际 ${[...got].join('、') || '空'}`);
  };
  const add = (e) => page.run(`const d = window.__db; void d.saveSharedState({ answer_log: [...(d.getCurrentSharedState().answer_log || []), ${JSON.stringify(e)}] });`);
  const page = await openPage();

  if (c.roll === 'midnight') {
    await page.go(`${url}/`, c.net, true, init);
    // 连存两题：第一题在路上，第二题排队时正好跨过零点，1 月的题不能把它挤掉
    await page.setNet({ sdk: 'slow' });
    await add(log('2026-12-31', 'χρωστάω', 4));
    await sleep(300);
    await add(log('2026-12-31', 'δεύτερο', 5));
    while (await page.run("return Date.now() < Date.parse('2026-12-31T22:00:01Z')")) await sleep(200);
    await add(log('2027-01-01', 'νέο', 6));
    await page.setNet({ sdk: 'ok' });
    await sleep(25000);
    same('12 月', qs(DEC), [...old, 'χρωστάω', 'δεύτερο']);
    same('1 月', qs(JAN), ['νέο']);
    if (await outbox()) bad.push(`都存上了，待存清单却没清空：${await outbox()}`);
    return bad;
  }

  await page.go(`${url}${c.roll === 'cache' ? '/practice' : '/'}`, c.net, true, init);
  if (c.roll === 'rest') {
    await page.setNet(HANG);
    await add(owed);
  }
  // 孩子接着做 1 月的题
  await add(log('2027-01-01', 'νέο', 6));
  await sleep(c.roll === 'rest' ? 26000 : 8000);
  same('1 月', qs(JAN), ['νέο']);
  if (c.roll === 'rest') {
    same('通道还卡着，12 月', qs(DEC), [...old, 'χρωστάω']);
    // 排队的旧写入这时才发出来，发完要补存一次，清单才算清
    await page.setNet({ sdk: 'ok' });
    await sleep(6000);
    same('通道恢复后，1 月', qs(JAN), ['νέο']);
  }
  if (c.roll === 'unread') {
    same('读不到时，12 月', qs(DEC), old);
    const left = await outbox();
    if (!left.includes('χρωστάω')) bad.push('没存上的那条从清单里没了');
    if (left.includes('νέο')) bad.push('1 月的已经存上，清单却没划掉');
    // 这期间另一台设备也往 12 月补了一条
    cloud.docs[DEC] = { ...cloud.docs[DEC], entries: [...cloud.docs[DEC].entries, log('2026-12-31', 'άλλο', 7)] };
    old.push('άλλο');
    await page.setNet({ noGet: [] });
    await page.run("window.dispatchEvent(new Event('online'))");
    await sleep(5000);
  }
  const want = c.roll === 'cache' ? old : [...old, 'χρωστάω'];
  same('12 月', qs(DEC), want);
  same('页面上', new Set((await page.run('return window.__db.getCurrentSharedState().answer_log')).map((e) => e.q)), [...new Set([...want, 'νέο'])]);
  if (await outbox()) bad.push(`都存上了，待存清单却没清空：${await outbox()}`);
  if (!['cache', 'held'].includes(c.roll) && cloud.docs.answer_log_mistakes.mistakes['spelling:χρωστάω']?.wrongCount !== 1) bad.push('错题本没有记上，或者记重了');
  if (page.errors.length) bad.push(`页面报错：${page.errors[0]}`);
  return bad;
};

/** 留着的那份之后，又点了一下还没存上，这时关页面：最后那一下不能丢 */
const runNewerCase = async (c) => {
  const bad = [];
  const { cloud, url } = await serve();
  const page = await openPage();
  await page.go(`${url}/`, {});
  await sleep(1000);
  await page.setNet(HANG);
  const step = (sec, status) => page.run(`void window.__db.mutateMissionTimersAtomic('${T}', () => ({ date: '${T}', blocks: {}, vocabChecks: { morning: false, afternoon: false, night: false } }), (p) => ({ ...p, blocks: { ...p.blocks, block_web: { status: '${status}', elapsedSec: ${sec}, currentStep: 0, runningSinceMs: null } } }))`);
  await step(100, 'in_progress');
  await sleep(16500);
  const first = await page.run('return window.__net.queued');
  await step(200, 'in_progress');
  await sleep(16500);
  const held = await page.run("return localStorage.leon_save_outbox_v1 || ''");
  if (!held.includes('daily_missions')) bad.push('没有出现「先留着」，这项没测到');
  await page.setNet({ rest: 'off' });
  await step(300, 'done');
  await sleep(16500);
  await page.setNet({ sdk: 'ok', budget: first });
  for (let i = 0; i < 50 && (await page.run('return window.__net.sent')) < first; i++) await sleep(20);
  await page.go('about:blank', {}, false).catch(() => {});
  const mid = cloud.docs.shared_state.daily_missions?.[T]?.blocks?.block_web?.elapsedSec;
  await page.go(`${url}/`, {});
  await sleep(6000);
  const b = cloud.docs.shared_state.daily_missions?.[T]?.blocks?.block_web;
  if (b?.elapsedSec !== 300 || b?.status !== 'done') bad.push(`最后一下丢了：关页面时云端 ${mid}，重开后云端 ${b?.elapsedSec} ${b?.status}`);
  const p = await page.run(`return window.__db.getCurrentSharedState().daily_missions?.['${T}']?.blocks?.block_web`);
  if (p?.elapsedSec !== 300 || p?.status !== 'done') bad.push(`页面上最后一下丢了：${p?.elapsedSec} ${p?.status}`);
  return bad;
};

/** 示范中学双主科：先选选项再点确认提交；重学进「请私教讲」后点下一题立刻切题，紧跟着连点绝不把下一题直接判错 */
const runMgNextCase = async () => {
  const bad = [];
  if (picked.length > 8) await sleep(6000);
  const greekBank = JSON.parse(fs.readFileSync(path.join(fe, 'src/data/model_gymnasium_greek.json'), 'utf8'));
  const { cloud, url } = await serve();
  cloud.docs.shared_state.daily_missions = {
    [T]: {
      date: T,
      vocabChecks: { morning: false, afternoon: false, night: false },
      blocks: { block_web: { status: 'in_progress', currentStep: 1, elapsedSec: 120, runningSinceMs: Date.now() - 3000 } },
    },
  };
  cloud.docs.shared_state.practice_progress = {
    [T]: {
      model_gymnasium: {
        mode: 'locked_daily',
        subject: 'greek',
        syncMode: 'progress',
        gradeFilter: 'all',
        tierFilter: 'all',
        seedBump: 0,
        roundQuestionIds: ['mg_gr_078', 'mg_gr_012', 'mg_gr_010', 'mg_gr_009', 'mg_math_g4_062', 'mg_math_g4_063', 'mg_math_g3_054', 'mg_math_g4_090'],
        skippedIds: [],
        hourglassIds: [],
        qIdx: 0,
        selectedOpt: null,
        combo: 0,
        roundCorrect: 0,
        roundDone: false,
        updatedAt: 10,
      },
    },
  };
  const page = await openPage();
  await page.setViewport(1180, 820);
  await page.go(`${url}/practice`, {});
  await sleep(800);
  const entered = await page.run(`
    const card = [...document.querySelectorAll('.game-card')].find((c) => c.textContent.includes('示范中学双主科专项'));
    const btn = card?.querySelector('button');
    btn?.click();
    return !!btn;
  `);
  if (!entered) return ['没找到示范中学双主科专项入口按钮'];
  for (let i = 0; i < 20; i++) {
    if (await page.run("return document.body.innerText.includes('第 1 / 8 题')")) break;
    await sleep(150);
  }
  if (!(await page.run("return document.body.innerText.includes('第 1 / 8 题')"))) {
    return ['没有打开第 1 / 8 题'];
  }

  // 按 Rule G 在 iPad 横竖屏（1180×820、820×1180）、MacBook（1440×900）和手机宽度核验布局与触控高度
  for (const [w, h, label] of [[1180, 820, 'iPad横屏'], [820, 1180, 'iPad竖屏'], [1440, 900, 'MacBook'], [390, 844, '手机']]) {
    await page.setViewport(w, h);
    await sleep(120);
    const check = await page.run(`
      const submit = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '确认提交');
      const rect = submit?.getBoundingClientRect();
      return {
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        submitH: rect ? Math.round(rect.height) : 0,
      };
    `);
    if (check.overflow > 4) bad.push(`${label}出现横向溢出 ${check.overflow}px`);
    if (check.submitH < 44) bad.push(`${label}确认提交按钮高度不足：${check.submitH}px`);
  }
  await page.setViewport(1180, 820);
  await sleep(100);

  // 1) 两步提交：只点选项不能立刻判错，可改选，点「确认提交」才进入重学
  const twoStep = await page.run(`
    const pickOpt = (txt) => [...document.querySelectorAll('button')].find((b) => b.textContent.includes(txt));
    const submitBtn = () => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '确认提交');
    pickOpt('Επιθετικός προσδιορισμός')?.click();
    await new Promise((r) => setTimeout(r, 60));
    const afterFirstPick = {
      hasRemedy: !!document.querySelector('[data-remedy-stage]'),
      pressed1: pickOpt('Επιθετικός προσδιορισμός')?.getAttribute('aria-pressed'),
      submitDisabled: submitBtn()?.disabled,
    };
    pickOpt('Υποκείμενο')?.click();
    await new Promise((r) => setTimeout(r, 60));
    const afterSwitchPick = {
      pressed1: pickOpt('Επιθετικός προσδιορισμός')?.getAttribute('aria-pressed'),
      pressed2: pickOpt('Υποκείμενο')?.getAttribute('aria-pressed'),
      hasRemedy: !!document.querySelector('[data-remedy-stage]'),
    };
    submitBtn()?.click();
    await new Promise((r) => setTimeout(r, 120));
    return {
      afterFirstPick,
      afterSwitchPick,
      stageAfterConfirm: document.querySelector('[data-remedy-stage]')?.getAttribute('data-remedy-stage') || '',
    };
  `);
  if (twoStep.afterFirstPick.hasRemedy || twoStep.afterFirstPick.pressed1 !== 'true' || twoStep.afterFirstPick.submitDisabled) {
    bad.push(`点选项草稿态不对：${JSON.stringify(twoStep.afterFirstPick)}`);
  }
  if (twoStep.afterSwitchPick.hasRemedy || twoStep.afterSwitchPick.pressed1 !== 'false' || twoStep.afterSwitchPick.pressed2 !== 'true') {
    bad.push(`改选选项行为不对：${JSON.stringify(twoStep.afterSwitchPick)}`);
  }
  if (twoStep.stageAfterConfirm !== 'retry') {
    return [...bad, `点确认提交后未进入 retry，实际 ${twoStep.stageAfterConfirm}`];
  }

  // 2) 走完整个错题重学流程并让同类题与退一级题都答错，进入「这个知识点先记下来 / 请私教讲」
  const bankLookup = Object.fromEntries(greekBank.map((q) => [q.greekStem, { ans: q.options[q.answerIndex], wrong: q.options[(q.answerIndex + 1) % q.options.length] }]));
  const reachedDone = await page.run(`
    const BANK = ${JSON.stringify(bankLookup)};
    const box = () => document.querySelector('[data-remedy-stage]');
    const stage = () => box()?.getAttribute('data-remedy-stage') || '';
    const clickText = (txt) => {
      const b = [...(box()?.querySelectorAll('button') || [])].find((x) => !x.disabled && x.textContent.includes(txt));
      b?.click();
      return !!b;
    };
    const answerWrongInStage = async (submitLabel) => {
      const text = box()?.innerText || '';
      const hit = Object.entries(BANK).find(([stem]) => text.includes(stem));
      const wrongOpt = hit ? hit[1].wrong : null;
      const opts = [...(box()?.querySelectorAll('button') || [])].filter((b) => !b.disabled && /^[A-D]\\./.test(b.textContent.trim()));
      const pick = (wrongOpt && opts.find((b) => b.textContent.includes(wrongOpt))) || opts[0];
      pick?.click();
      await new Promise((r) => setTimeout(r, 40));
      clickText(submitLabel);
      await new Promise((r) => setTimeout(r, 100));
    };
    await answerWrongInStage('再交一次');
    for (let guard = 0; guard < 18 && stage() === 'cards'; guard++) {
      if (box()?.innerText.includes('提交答案')) {
        clickText('Αντικείμενο');
        await new Promise((r) => setTimeout(r, 40));
        clickText('提交答案');
      } else {
        const opts = [...(box()?.querySelectorAll('button') || [])].filter((b) => !b.disabled && !/报错|跳过/.test(b.textContent));
        opts[0]?.click();
      }
      await new Promise((r) => setTimeout(r, 80));
    }
    if (stage() === 'reason') {
      clickText('方法或规则不会');
      await new Promise((r) => setTimeout(r, 80));
    }
    if (stage() === 'variant') await answerWrongInStage('提交');
    if (stage() === 'reteach') {
      const b = [...(box()?.querySelectorAll('button') || [])].find((x) => /简单点的|先记下来/.test(x.textContent));
      b?.click();
      await new Promise((r) => setTimeout(r, 80));
    }
    if (stage() === 'easier') await answerWrongInStage('提交');
    return { stage: stage(), text: box()?.innerText || '' };
  `);
  if (reachedDone.stage !== 'done' || !reachedDone.text.includes('请私教讲')) {
    return [...bad, `未进入「请私教讲」收尾页：stage=${reachedDone.stage} text=${reachedDone.text.slice(0, 120)}`];
  }

  // 3) 点「下一题」测切题耗时，并在新题刚出现瞬间（<30ms）模拟惯性第二下连点到下一题错误选项「σύγχρονος」
  const transition = await page.run(`
    const nextBtn = [...document.querySelectorAll('[data-remedy-stage="done"] button')].find((b) => b.textContent.trim() === '下一题');
    if (!nextBtn) return { ms: -1 };
    const t0 = performance.now();
    nextBtn.click();
    while (!document.body.innerText.includes('第 2 / 8 题') && performance.now() - t0 < 3000) {
      await new Promise((r) => setTimeout(r, 5));
    }
    const ms = Math.round(performance.now() - t0);
    // 紧接着模拟孩子以为没反应、手指第二下落在下一题错误选项「σύγχρονος」上
    const ghostOpt = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('σύγχρονος'));
    ghostOpt?.click();
    await new Promise((r) => setTimeout(r, 40));
    const afterGhostTap = {
      pressed: ghostOpt?.getAttribute('aria-pressed'),
      hasRemedy: !!document.querySelector('[data-remedy-stage]'),
      submitDisabled: [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '确认提交')?.disabled,
    };
    // 过了 450ms 防穿透时间窗后再正常点选一次选项，仍须只高亮草稿、不自动交卷判错
    await new Promise((r) => setTimeout(r, 430));
    ghostOpt?.click();
    await new Promise((r) => setTimeout(r, 40));
    const afterNormalDraft = {
      pressed: ghostOpt?.getAttribute('aria-pressed'),
      hasRemedy: !!document.querySelector('[data-remedy-stage]'),
      submitDisabled: [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '确认提交')?.disabled,
    };
    // 改选正确答案「χρώμα」并点「确认提交」
    const rightOpt = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('χρώμα'));
    rightOpt?.click();
    await new Promise((r) => setTimeout(r, 40));
    [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '确认提交')?.click();
    await new Promise((r) => setTimeout(r, 80));
    return {
      ms,
      afterGhostTap,
      afterNormalDraft,
      q2Right: document.body.innerText.includes('回答正确'),
    };
  `);
  if (transition.ms < 0 || transition.ms > TAP_LIMIT_MS) {
    bad.push(`重学完点下一题切题太慢：${transition.ms} 毫秒`);
  } else {
    console.log(`     示范中学重学完点下一题切题：${transition.ms} 毫秒`);
  }
  if (transition.afterGhostTap.pressed !== 'false' || transition.afterGhostTap.hasRemedy || !transition.afterGhostTap.submitDisabled) {
    bad.push(`切题瞬间惯性连点没有被防穿透锁拦下：${JSON.stringify(transition.afterGhostTap)}`);
  }
  if (transition.afterNormalDraft.pressed !== 'true' || transition.afterNormalDraft.hasRemedy || transition.afterNormalDraft.submitDisabled) {
    bad.push(`第 2 题点选草稿却提前交卷或未高亮：${JSON.stringify(transition.afterNormalDraft)}`);
  }
  if (!transition.q2Right) bad.push('第 2 题改选正确答案并点确认提交后未判定回答正确');

  await sleep(4500);
  const logs = cloud.docs[`answer_log_${MK}`]?.entries || [];
  const fuLog = logs.find((e) => e.q === 'mg_gr_078_fu' && e.fu && e.nt);
  const q2Logs = logs.filter((e) => e.q === 'mg_gr_012');
  const tutor = cloud.docs.model_gym_mastery?.state?.tutorList || [];
  if (!fuLog) bad.push('云端缺少 mg_gr_078_fu（nt:true）重学记录');
  if (q2Logs.length !== 1 || !q2Logs[0].ok) bad.push(`第 2 题云端记录异常：${JSON.stringify(q2Logs)}`);
  if (!tutor.some((x) => x.id === 'mg_gr_078')) bad.push('云端请私教讲清单缺少 mg_gr_078');
  if (page.errors.length) bad.push(`页面报错：${page.errors[0]}`);
  return bad;
};

const runCase = async (c) => {
  if (c.mgNext) return runMgNextCase();
  if (c.newer) return runNewerCase(c);
  if (c.tap) return runTapCase(c);
  if (c.extra) return runExtraCase(c);
  if (c.settle) return runSettleCase(c);
  if (c.half) return runHalfCase(c);
  if (c.roll) return runRolloverCase(c);
  const bad = [];
  const { cloud, url } = await serve();
  const page = await openPage();
  if (c.openOffline) {
    // 先在有网时开过一次（登录过、有本机缓存），再断网打开
    await page.go(`${url}/`, {});
    await sleep(500);
    await page.go(`${url}/`, c.net, false);
    await sleep(1500);
  } else {
    await page.go(`${url}/`, {});
    await sleep(1000);
    await page.setNet(c.net);
  }
  // 用错题本副本把浏览器给的空间塞满，一个字也放不下
  if (c.fill) {
    const left = await page.run(`
      const k = 'leon_mistake_ledger';
      let text = localStorage.getItem(k) || '';
      for (let step = 1 << 22; step >= 1; step >>= 1) {
        try { localStorage.setItem(k, text + 'x'.repeat(step)); text += 'x'.repeat(step); } catch { /* 放不下就减半再试 */ }
      }
      try { localStorage.setItem('zz', '1'); return '还能放'; } catch { return ''; }`);
    if (left) bad.push('没能塞满，这项没测到');
  }
  if (c.blocked) await page.run("Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }");
  await page.run(DO_WORK);
  await sleep(Math.min(c.wait, 1000));
  const seenNow = missing(await page.run('return window.__db.getCurrentSharedState()'));
  if (seenNow.length) bad.push(`刚做完页面上就看不到：${seenNow.join('、')}`);
  await sleep(Math.max(0, c.wait - 1000));
  if (c.other) {
    applyOp(cloud, 'shared_state', { patch: [[['completed_date_modules', T], ['spelling', 'history']], [['score'], 150]] });
    applyOp(cloud, 'textbook_notes_srs', { patch: [[['vocab_srs', 'elsewhere'], { level: 2 }]] });
  }
  const done = await page.run('return window.__done');
  if (c.xp !== undefined) {
    if (c.xp ? done.积分 !== 104 : done.积分 !== null) bad.push(`积分结算返回 ${JSON.stringify(done.积分)}`);
    const hung = ['做题记录', '闯关进度', '单词复习', '新录生词', '课本圈词', '题目报错', '任务计时'].filter((k) => !(k in done));
    if (c.wait >= 5000 && c.net.sdk !== 'slow' && hung.length) bad.push(`一直没有结果的保存：${hung.join('、')}`);
  }
  if (c.net === OFF && c.wait >= 18000) {
    if (done.题目报错 !== 'queued') bad.push(`断网时报错应告诉孩子「先存着」，实际 ${done.题目报错}`);
    await sleep(6000);
    const banner = await page.run("return document.querySelector('.save-status')?.textContent || ''");
    if (!banner.includes('没存到云端')) bad.push('断网很久却没有提示');
    if (banner.includes('不要刷新') !== Boolean(c.blocked)) bad.push(`提示说得不对：${banner}`);
  }
  if (c.recover) {
    await page.setNet({ sdk: 'ok', rest: 'on' });
    await page.run("window.dispatchEvent(new Event('online'))");
    await sleep(8000);
    const left = await page.run("return document.querySelector('.save-status')?.textContent || ''");
    if (left) bad.push(`恢复后提示没有消失：${left}`);
  } else {
    await page.go(`${url}${c.to}`, { lat: c.lat || 0 });
    await sleep(6000);
  }
  const inCloud = missing(cloudState(cloud.docs));
  if (inCloud.length) bad.push(`云端没有：${inCloud.join('、')}`);
  const onPage = missing(await page.run('return window.__db.getCurrentSharedState()'));
  if (onPage.length) bad.push(`刷新后页面上没有：${onPage.join('、')}`);
  const left = await page.run("return [localStorage.leon_save_outbox_v1, localStorage.leon_dirty_mission_dates].filter(Boolean).join(' ').slice(0, 300)");
  if (left) bad.push(`都存上了，待存清单却没清空：${left}`);
  if (!cloud.docs.answer_log_mistakes.mistakes['spelling:νέο']) bad.push('错题本没有记上');
  else if (cloud.docs.answer_log_mistakes.mistakes['spelling:νέο'].wrongCount !== 1) bad.push('错题次数记重了');
  if (c.other) {
    const s = cloudState(cloud.docs);
    if (!s.completed_date_modules[T].includes('history') || !s.vocab_srs.elsewhere) bad.push('盖掉了另一台设备写的内容');
    if (s.score < 150) bad.push('把另一台设备的积分改回去了');
  }
  if (c.xp && cloud.docs.shared_state.score !== 104) bad.push(`积分应为 104，实际 ${cloud.docs.shared_state.score}`);
  if (page.errors.length) bad.push(`页面报错：${page.errors[0]}`);
  return bad;
};

const picked = CASES.filter((c) => !process.argv[2] || c.name.includes(process.argv[2]));
// 每次只开 6 页：一次全开时电脑一忙就会误报「页面没有准备好」
const results = [];
for (let i = 0; i < picked.length; i += 6) {
  results.push(...(await Promise.all(picked.slice(i, i + 6).map((c) => runCase(c).catch((e) => [`没跑完：${e.message}`])))));
}
picked.forEach((c, i) => {
  console.log(`${results[i].length ? '❌' : '✅'} ${c.name}`);
  results[i].forEach((b) => console.log(`     ${b}`));
});
clearTimeout(guard);
finish(picked.length > 0 && results.every((r) => r.length === 0) ? 0 : 1);
