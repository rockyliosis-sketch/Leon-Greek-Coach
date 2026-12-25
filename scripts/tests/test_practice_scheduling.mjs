#!/usr/bin/env node
/**
 * 2026-12-25 出题机制 6 个 bug 的回归测试（直接打包运行线上同一份代码，需 frontend/node_modules）：
 * 1) 旧格式错题账本能并进标准钥匙、能销账；2) 更难题型答对替容易题型销账
 * 3) 语法错题会回来；4) 四年级热身不重复同 6 题；5) 三年级补基只抽已毕业小节
 * 6) 错题回流不漏；7) 真题快做完时接上大题库
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fe = path.join(root, 'frontend');
const require = createRequire(path.join(fe, 'package.json'));
const { rolldown } = await import(require.resolve('rolldown'));
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'leon-sched-'));
const entry = path.join(outDir, 'entry.ts');
fs.writeFileSync(entry, ['dbService', 'lib/practiceScheduling', 'lib/tieredGraduationEngine', 'lib/modelGymExtension', 'lib/adaptiveMasteryService']
  .map((f) => `export * from ${JSON.stringify(path.join(fe, 'src', f))};`).join('\n'));
const bundle = await rolldown({ input: entry, platform: 'node', logLevel: 'silent' });
const out = path.join(outDir, 'out.cjs');
await bundle.write({ file: out, format: 'cjs' });
await bundle.close();
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.fetch = async (u) => {
  if (!String(u).startsWith('/question_banks/')) throw new Error('offline');
  return { ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(fe, 'public', String(u)), 'utf8')) };
};
const A = require(out);
const T = '2026-12-25';

// ── 1. 旧账本 ──
const legacy = { 'spelling::φορεμα': { q: 'φόρεμα', m: 'spelling', wrongCount: 3, hintCount: 0, skipCount: 0, lastWrongDate: '2026-11-19' } };
const norm = A.normalizeMistakeLedger(legacy);
assert.deepEqual(Object.keys(norm), ['spelling:φόρεμα']);
assert.deepEqual(A.normalizeMistakeLedger(norm), norm, '重复执行结果不变');
const both = A.normalizeMistakeLedger({ ...legacy, 'spelling:φόρεμα': { q: 'φόρεμα', m: 'spelling', wrongCount: 1, hintCount: 0, lastDate: '2026-12-20', consecutiveOk: 1 } });
assert.equal(both['spelling:φόρεμα'].wrongCount, 3);
assert.equal(both['spelling:φόρεμα'].consecutiveOk, 1);
const ok = (m, d) => ({ d, m, q: 'φόρεμα', ok: true, h: false, ms: 5000 });
const cleared = (logs) => A.groupAnswerLogByMonth(logs, T, norm).mistakesPatch['spelling:φόρεμα']?.consecutiveOk || 0;
assert.equal(cleared([ok('spelling', '2026-12-23'), ok('spelling', '2026-12-24')]), 2, '隔日答对两次要能销账');
assert.equal(cleared([ok('spelling', '2026-12-24'), ok('spelling', '2026-12-24')]), 1, '同一天只算一次');
// ── 2. 跨题型 ──
assert.equal(cleared([ok('zhgr', '2026-12-23'), ok('zhgr', '2026-12-24')]), 2, '更难的题型可以替它销账');
assert.equal(cleared([ok('tf', '2026-12-23'), ok('tf', '2026-12-24')]), 0, '判断题答对不能抵拼写');

// ── 3. 语法错题 ──
const led = (key, o = {}) => ({ key, wrongCount: 1, lastDate: '2026-12-10', consecutiveOk: 0, ...o });
const keys = (recent, ledger, today = T) => A.selectGrammarRetryKeys({ recentOutcome: new Map(recent), ledger, isKnown: (k) => k !== '未知', today });
assert.deepEqual(keys([['a', false], ['b', true]], [led('a'), led('b')]), ['a'], '刚错的回来，刚对的歇着');
assert.deepEqual(keys([], [led('c', { consecutiveOk: 2, lastOkDate: '2026-12-20' }), led('未知')]), []);
assert.deepEqual(keys([], [led('d', { lastDate: T })]), [], '今天才错的明天再来');
assert.deepEqual(keys([], [led('e', { consecutiveOk: 2, lastOkDate: T })]), ['e'], '今天刚销账的，今天题单不变');
assert.deepEqual(keys([], [led('old'), led('week', { lastDate: '2026-12-20' })]), ['week', 'old']);
assert.equal(keys([], Array.from({ length: 50 }, (_, i) => led(`k${i}`))).length, 10);

// ── 4. 热身 ──
const mk = (p, n) => Array.from({ length: n }, (_, i) => ({ id: `${p}${i}`, qType: i % 4 ? 'choice' : 'short_el' }));
const baseQs = mk('b', 14), extQs = mk('e', 14);
let logs = [];
const usedDays = [];
for (const d of ['2026-12-21', '2026-12-22', '2026-12-23']) {
  const pick = () => A.pickWarmupQuestions({ baseQs, extQs, okIds: [], wrongIds: [], logs, today: d }).map((q) => q.id);
  const six = pick();
  logs = [...logs, ...six.map((q) => ({ d, m: 'g4_warmup', q, ok: false }))];
  assert.deepEqual([...pick()].sort(), [...six].sort(), '当天提交后再打开还是同 6 题');
  usedDays.push(...six);
}
assert.equal(new Set(usedDays).size, 18, '连续三天 18 题不重复');

// ── 5. 补基题 ──
const g3 = A.getAllIndexedSections({ grade: 3, subject: 'glossa' });
const stage = (s, st, date) => [s.sectionId, { sectionId: s.sectionId, bookId: s.bookId, grade: 3, subject: 'glossa', stage: st, okIds: [], wrongIds: [], graduatedDate: date }];
const mastery = { tieredSections: Object.fromEntries([stage(g3[0], 'graduated', '2026-12-07'), stage(g3[1], 'graduated', '2026-12-11'), stage(g3[2], 'base')]) };
const review = (todayStr, isSeen = () => false) => A.pickGraduatedReviewQuestions({ mastery, subject: 'glossa', todayStr, count: 4, isSeen });
const r1 = await review(T);
assert.equal(r1.length, 4);
assert.ok(r1.every((q) => [g3[0], g3[1]].some((s) => s.fromPage === q.fromPage && s.unit === q.unit)), '绝不碰正在闯关的小节');
assert.deepEqual((await review(T)).map((q) => q.id), r1.map((q) => q.id), '同一天恒定');
const r2 = await review('2026-12-26', (q) => r1.some((x) => x.id === q.id));
assert.ok(r2.every((q) => !r1.some((x) => x.id === q.id)), '第二天换题');

// ── 6. 回流 ──
let bf = Array.from({ length: 20 }, (_, i) => ({ id: `bf${i}`, addedDate: '2026-11-01', consecutiveOk: 0, reviewCount: 0 }));
const seen = new Set();
for (let i = 1; i <= 3; i++) {
  const d = `2026-12-2${i}`;
  for (const x of A.selectDueBackflow(bf, d)) {
    seen.add(x.id);
    bf = bf.map((b) => (b.id === x.id ? A.applyBackflowResult(b, true, d) : b));
  }
}
assert.equal(seen.size, 20, '超过 30 天、排不上的也不会丢');
assert.equal(A.selectDueBackflow([{ id: 'n', addedDate: T, consecutiveOk: 0 }], T).length, 0, '今天错的明天再来');
const twice = A.applyBackflowResult(A.applyBackflowResult({ consecutiveOk: 0 }, true, T), true, T);
assert.equal(twice.consecutiveOk, 1, '同一天连对两次不算毕业');

const many = A.assignDrillIds(Array.from({ length: 200 }, (_, i) => ({ srcId: `bf_g3 glossa wb a u01 b ${i}` })), 950000, 20000);
assert.equal(new Set(many.map((x) => x.id)).size, 200, '临时题号不能撞号，否则续做会少题');

// ── 7. 大题库接力 ──
const bank = [];
for (const subject of ['math', 'greek']) for (const grade of [3, 4]) for (let i = 0; i < 20; i++) bank.push({ id: `mg_${subject}_${grade}_${i}`, subject, grade });
const load = (doneIds, wrongIds = new Set(), state = {}) => A.loadModelGymExtension({ bank, doneIds: new Set(doneIds), wrongIds, sharedState: state, todayStr: T });
assert.deepEqual(await load([]), [], '真题够用时不下载');
const low = bank.filter((q) => q.subject === 'math' && q.grade === 4).map((q) => q.id);
const active = A.getAllIndexedSections({ grade: 4, subject: 'math' })[0];
const ext = await load(low, new Set(), { adaptive_mastery_state: { tieredSections: { [active.sectionId]: { ...active, stage: 'base' } }, completedMockIds: [] } });
assert.ok(ext.length >= 30 && ext.every((q) => q.subject === 'math' && q.grade === 4 && q.id.startsWith('mg_ext_') && q.id.length <= 40 && q.options.length === 4 && q.options[q.answerIndex]));
assert.ok(ext.every((q) => !(q.bookId === active.bookId && q.pageRange[0] === active.fromPage)), '正在闯关的小节不能提前露底');
const again = await load([...low, ext[0].id], new Set([ext[1].id]));
assert.ok(!again.some((q) => q.id === ext[0].id), '做对过的不再出');
assert.ok(again.some((q) => q.id === ext[1].id), '做错的要能再出');
assert.equal(A.extractCanonicalFallbackId(ext[0].id), ext[0].id.replace('mg_ext_', ''));

// ── 8. 热身凑满过关线时补晋级，不留空队列 ──
const g4 = A.getAllIndexedSections({ grade: 4, subject: 'glossa' })[0];
const { baseQs: gb } = await A.loadSectionQuestions(g4.sectionId);
const prog = { sectionId: g4.sectionId, bookId: g4.bookId, grade: 4, subject: 'glossa', stage: 'base', okIds: gb.map((q) => q.id), wrongIds: [], updatedAt: T };
assert.equal((await A.reconcileSectionStage(g4, prog, T)).stage, 'extension');
const half = { ...prog, okIds: prog.okIds.slice(0, 5) };
assert.equal(await A.reconcileSectionStage(g4, half, T), half);

fs.rmSync(outDir, { recursive: true, force: true });
console.log('✅ 出题排期 8 组检查全部通过');
process.exit(0);
