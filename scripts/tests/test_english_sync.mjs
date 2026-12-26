#!/usr/bin/env node
/** 学校英语 6 题回归测试（打包运行线上同一份代码）：题库、什么时候出、出哪 6 道、答错怎么回来、整学年够不够用 */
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
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'leon-en-'));
const entry = path.join(outDir, 'entry.ts');
fs.writeFileSync(entry, ['lib/englishSync', 'lib/remedy', 'lib/adaptiveMasteryService', 'lib/tieredGraduationEngine', 'lib/dailyMissionHelpers', 'dbService']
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
const pool = await A.loadEnglishPool();
const byId = new Map(pool.map((q) => [q.id, q]));

// ── 1. 题库：20 节全覆盖，标准答案自己判自己必须对，错误选项不能判对
assert.equal(byId.size, pool.length, '题号重复');
for (let s = 0; s < 20; s++) {
  const n = (k) => pool.filter((q) => q.sec === s && q.kind === k).length;
  assert.ok(n('listen') >= 4 && n('read') >= 2 && n('write') >= 3 && n('main') >= 20, `第 ${s} 节题量不够`);
}
const LETTERS = /[A-D]\s*项|选\s*[A-D](?![a-z])/;
for (const q of pool) {
  if (q.kind === 'write') { assert.ok(q.mustZh && q.helpWords.length >= 3, q.id); continue; }
  const { shown, variant } = A.facesOf(q);
  for (const f of [shown, variant]) {
    const g = await A.gradeMasteryAnswer({ ...f, userAnswer: f.expectedAnswer, choiceIndex: f.qType === 'choice' ? f.answerIndex : undefined });
    assert.ok(g.ok, `${f.id} 标准答案判错`);
    if (f.qType === 'choice') assert.equal(f.options[f.answerIndex], f.expectedAnswer, f.id);
    if (q.kind === 'listen') assert.ok(f.listen && !f.promptEl.includes(f.listen), `${f.id} 听力原文露在题目里`);
  }
  if (q.kind !== 'main') {
    assert.ok(!A.firstHint(shown).toLowerCase().includes(shown.expectedAnswer.toLowerCase()), `${q.id} 提示露答案`);
    assert.ok(!LETTERS.test(JSON.stringify(q.explanation)), q.id);
    assert.ok(A.buildRemedyCards(shown, pool.filter((x) => x.sec === q.sec && x.id !== q.id && x.kind !== 'write')).length >= 2, `${q.id} 重学小卡太少`);
  }
}

// ── 2. 什么时候出
const school = (d, items) => ({ [d]: { blockLogs: { school: { items } } } });
const EN = (from, to, extra = {}) => ({ subject: '英语/其他', fromPage: from, toPage: to, ...extra });
const T = '2027-01-11'; // 周一
assert.equal(A.englishNeed({ daily_missions: school(T, [{ subject: '数学', fromPage: 50, toPage: 51 }]) }, T, 'b1', pool).need, false, '没英语课不出');
let n = A.englishNeed({ daily_missions: school(T, [EN(50, 51)]) }, T, 'b1', pool);
assert.deepEqual([n.need, n.pages, n.done, n.guessed], [true, { from: 50, to: 51 }, false, false]);
n = A.englishNeed({ daily_missions: { ...school('2026-12-15', [EN(50, 51)]), ...school(T, [EN(1, 2)]) } }, T, 'b1', pool);
assert.deepEqual([n.pages, n.guessed], [{ from: 50, to: 51 }, true], '没选页码用上次的');
n = A.englishNeed({ daily_missions: school(T, [EN(35, 36, { bookId: 'g4-agglika-wb' })]) }, T, 'b1', pool);
assert.equal(A.sectionOfPage(n.pages.to, pool), 7, '练习册 35 页对应第 4 单元下半');
assert.deepEqual(A.latestEnglishPages({ daily_missions: school('2026-12-15', [EN(50, 51)]) }, T), { fromPage: 51, toPage: 51 });
const holiday = (days) => A.englishNeed({ daily_missions: school('2026-12-15', [EN(50, 51)]), adaptive_mastery_state: { english: { seen: {}, due: [], days } } }, '2026-12-30', 'b3', pool);
const D = { from: 51, to: 51, slots: [], done: 1 };
assert.equal(holiday({}).need, true);
assert.equal(holiday({ '2026-12-28': D }).need, true, '本周只做过 1 次，还要 1 次');
assert.equal(holiday({ '2026-12-29': D }).need, false, '昨天刚做过');
assert.equal(holiday({ '2026-12-28': D, '2026-12-27': D }).need, true, '上周日不算本周');
assert.equal(A.englishNeed({ adaptive_mastery_state: { english: { seen: {}, due: [], days: { '2026-12-28': D, '2026-12-30': D } } } }, '2027-01-02', 'b3', pool).need, false, '每周两次就够');

// ── 3. 跳过和报错
let en = A.startDay(A.emptyEnglish(), T, A.planEnglish(A.emptyEnglish(), pool, T, { from: 50, to: 51 }));
assert.equal(en.days[T].slots.length, 6);
const first = A.currentSlot(en.days[T]);
en = A.leaveSlot(en, T, first, 'skip');
assert.notEqual(A.currentSlot(en.days[T]).id, first.id, '跳过后先做别的');
const skipped = en.days[T].slots.find((s) => s.id === first.id);
assert.equal(A.slotCleared(skipped), false, '跳过不算做完');
assert.strictEqual(A.leaveSlot(en, T, skipped, 'skip'), en, '只能往后放一次');
en = A.settleFirst(en, T, skipped, byId.get(first.id), { ok: false, ms: 9000, now: 1, where: 'b1' }).en;
const wrongSlot = en.days[T].slots.find((s) => s.id === first.id);
assert.equal(A.currentSlot(en.days[T]).id, first.id, '答错的要先学完，刷新也跳不过去');
en = A.leaveSlot(en, T, wrongSlot, 'report');
assert.ok(en.due.some((x) => x.id === first.id), '答错后再报错，隔天照样考');
assert.ok(!en.days[T].done, '没做完不能算完成');

// ── 4. 从现在跑到 6 月：学校每周 3 节英语，每节约 2 页
function run(okRate, label) {
  let st = { ...A.emptyEnglish(), page: 51 };
  let page = 51, d = '2027-01-08', seed = 7, sessions = 0, minMain = 9, future = 0, repeats = 0, due = 0, checked = 0, alts = 0;
  const lvs = new Set();
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (; d < '2027-06-16'; d = A.addDaysStr(d, 1)) {
    const dow = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (![1, 3, 5].includes(dow)) continue;
    const from = page;
    const to = Math.min(129, page + 1);
    page = Math.min(129, page + 1.25);
    const pages = { from: Math.floor(from), to: Math.floor(to) };
    const before = st;
    const day = A.planEnglish(st, pool, d, pages);
    assert.equal(day.slots.length, 6, `${label} ${d} 只有 ${day.slots.length} 道`);
    assert.equal(new Set(day.slots.map((s) => s.id)).size, 6, '同一天重复');
    assert.ok(day.slots.some((s) => s.k === 'listen') && day.slots.some((s) => s.k === 'read') && day.slots.some((s) => s.k === 'write'), `${label} ${d} 缺听力、阅读或写句`);
    const sec = A.sectionOfPage(pages.to, pool);
    for (const s of day.slots) {
      const q = byId.get(s.id);
      if (q.sec > sec) future++;
      if (!s.chk && before.seen[s.alt ? `${s.id}#2` : s.id] && q.kind !== 'write') repeats++;
      if (s.alt) alts++;
      if (s.chk) checked++;
    }
    st = A.startDay(st, d, day);
    minMain = Math.min(minMain, day.slots.filter((s) => s.k === 'main').length);
    for (let i = 0; i < 20 && !st.days[d].done; i++) {
      const s = A.currentSlot(st.days[d]);
      const q = byId.get(s.id);
      const ok = rnd() < okRate;
      st = A.settleFirst(st, d, s, q, { ok, ms: 9000, now: i + 1, where: 'b1' }).en;
      if (!ok) st = A.settleRemedy(st, d, q, { variantOk: true, attempts: 1, needsTutor: false, elapsedMs: 9000, now: i + 1, where: 'b1' }).en;
    }
    assert.ok(st.days[d].done, '做完要能算完成');
    lvs.add(st.lv);
    due = Math.max(due, st.due.filter((x) => x.d <= d).length);
    sessions++;
    st = A.compactEnglish(st);
  }
  assert.equal(future, 0, '出了还没学的题');
  assert.equal(repeats, 0, '做过的题又当新题出');
  const kb = Math.round(JSON.stringify(st).length / 1024);
  assert.ok(kb < 60, `云端占用 ${kb} KB`);
  console.log(`${label}: ${sessions} 次，错题检查 ${checked} 道，用到另一面 ${alts} 道，积压最多 ${due} 道，难度出现过 ${[...lvs].sort().join('/')}，结束时难度 ${st.lv}，云端 ${kb} KB`);
  return { st, due };
}
const good = run(1, '全对');
assert.ok(good.st.lv >= 3, '全对要升难度');
const mid = run(0.75, '对七成半');
assert.ok(mid.due <= 12, '错题不能越积越多');
run(0.45, '常错');

// ── 5. 四年级自动轮换不再出英语
const empty = { curriculumFrontier: {}, tieredSections: {} };
for (const s of A.getAllIndexedSections({ grade: 4 })) if (s.subject !== 'agglika') empty.tieredSections[s.sectionId] = { stage: 'graduated' };
assert.equal(A.pickActiveG4Section(empty, T), null, '区块三闯关不该再轮到英语');
// ── 6. 英语错题不混进希腊语易错本
const ledger = A.groupAnswerLogByMonth([{ d: T, m: 'english_b1', q: 'en-listen-4_2-1', ok: false }, { d: T, m: 'spelling', q: 'σπίτι', ok: false }], T).mistakesPatch;
assert.deepEqual(Object.values(ledger).map((x) => x.m), ['spelling']);
console.log(`全部通过：${pool.length} 道题，听力 ${pool.filter((q) => q.kind === 'listen').length}、短阅读 ${pool.filter((q) => q.kind === 'read').length}、写句 ${pool.filter((q) => q.kind === 'write').length}`);
