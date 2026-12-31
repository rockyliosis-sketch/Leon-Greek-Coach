#!/usr/bin/env node
/** 英语区块四回归测试：题库、摸底、排课、间隔复习、答错重考、跑完全部课程 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = process.env.LEON_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fe = path.join(root, 'frontend');
const require = createRequire(path.join(fe, 'package.json'));
const { rolldown } = await import(require.resolve('rolldown'));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leon-core-'));
const entry = path.join(dir, 'entry.ts');
fs.writeFileSync(entry, ['lib/englishCore', 'lib/adaptiveMasteryService', 'lib/dailyMissionHelpers'].map((f) => `export * from ${JSON.stringify(path.join(fe, 'src', f))};`).join('\n'));
const b = await rolldown({ input: entry, platform: 'node', logLevel: 'silent' });
await b.write({ file: path.join(dir, 'out.cjs'), format: 'cjs' });
await b.close();
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const A = require(path.join(dir, 'out.cjs'));
const bank = JSON.parse(fs.readFileSync(path.join(fe, 'public/question_banks/english_core.json'), 'utf8'));
const items = new Map(bank.items.map((q) => [q.id, q]));
const T = '2027-01-11';

// 1. 每个单词的三种问法、每道题和变式：标准答案必须判对，选项不许重复
for (const w of bank.words) for (const f of ['mean', 'hear', 'spell']) {
  const q = A.wordQuestion(w, f, bank);
  const g = await A.gradeMasteryAnswer({ ...q, userAnswer: q.expectedAnswer, choiceIndex: q.qType === 'choice' ? q.answerIndex : undefined });
  assert.ok(g.ok, `${q.id} 标准答案判错`);
  if (f === 'spell') assert.ok(q.promptEl.includes('____') && !new RegExp(`\\b${w.en}\\b`, 'i').test(q.promptEl), `${q.id} 题目露答案`);
  else assert.equal(new Set(q.options).size, 4, `${q.id} 选项不是 4 个`);
  assert.deepEqual(A.wordQuestion(w, f, bank), q, '选项顺序不能变');
}
for (const q of bank.items) for (const f of [q, q.followUp].filter(Boolean)) {
  const g = await A.gradeMasteryAnswer({ ...f, userAnswer: f.expectedAnswer, choiceIndex: f.qType === 'choice' ? f.answerIndex : undefined });
  assert.ok(g.ok, `${q.id} 标准答案判错`);
}

// 2. 答错：回第一格、明天考、当天末尾重考，重考最多 2 次不卡人
let st = A.startCoreDay({ ...A.emptyCore(), placed: T }, T, A.planCore(A.emptyCore(), bank, T));
assert.equal(st.days[T].type, 'lesson');
const n0 = st.days[T].slots.length;
let s = A.currentCoreSlot(st.days[T]);
for (let i = 0; i < 3; i++) {
  st = A.settleWord(st, T, s, { ok: false, ms: 5000, now: i + 1, text: 'x' }).st;
  s = st.days[T].slots.at(-1);
}
assert.equal(st.days[T].slots.length, n0 + 2, '重考最多 2 次');
assert.deepEqual([st.cards[s.id].b, st.cards[s.id].d], [0, A.addDaysStr(T, 1)]);
const spell = st.days[T].slots.find((x) => x.id === s.id && x.face === 'spell');
st = A.settleWord(st, T, spell, { ok: true, ms: 5000, now: 9 }).st;
assert.equal(st.cards[s.id].d, A.addDaysStr(T, 1), '今天错过的词，后面拼对了明天也要再考');

// 3. 跳过只能往后放一次；重复开始不重排
const cur = A.currentCoreSlot(st.days[T]);
st = A.leaveCoreSlot(st, T, cur, 'skip');
assert.notEqual(A.currentCoreSlot(st.days[T]).i, cur.i);
const sk = st.days[T].slots.find((x) => x.i === cur.i);
assert.strictEqual(A.leaveCoreSlot(st, T, sk, 'skip'), st);
assert.strictEqual(A.startCoreDay(st, T, A.planCore(st, bank, T)), st);

// 隔天检查考变式，第 7 天考原题
const li = bank.items.find((q) => q.followUp);
assert.equal(A.coreFaces(li, { chk: 1 }).shown.promptEl, li.followUp.promptEl);
assert.equal(A.coreFaces(li, { chk: 7 }).shown.id, li.id);
assert.equal(A.coreFaces(li).variant.id, `${li.id}_fu`);
assert.equal(A.coreFaces(li).variant.explanation.trapTipZh, '', '变式不能带原题的提醒');
assert.ok(A.coreFaces(li).shown.explanation.trapTipZh, '原题的提醒要留着');

// 4. 摸底：一档没过从第 1 周开始；跳过的词要排进验证
const p0 = A.finishPlacement(A.emptyCore(), bank, T, 0);
assert.deepEqual([p0.lesson, Object.keys(p0.cards).length], [1, 0]);
const p3 = A.finishPlacement(A.emptyCore(), bank, T, 3);
assert.ok(A.weekOf(p3.lesson) <= A.maxWeek(bank));
assert.equal(Object.keys(p3.cards).length, bank.words.filter((w) => w.week < A.weekOf(p3.lesson)).length);

// 5. 跑完全部课程：不卡死、复习不越积越多、云端不超过 60 KB
function run(okRate, label, maxBacklog) {
  let x = { ...A.emptyCore(), placed: T }, d = T, seed = 7, most = 0, longest = 0, days = 0;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const total = A.maxWeek(bank) * 6;
  for (; x.lesson <= total && days < total * 2 + 10; d = A.addDaysStr(d, 1), days++) {
    x = A.startCoreDay(x, d, A.planCore(x, bank, d));
    for (let i = 0; !x.days[d].done; i++) {
      assert.ok(i < 200, `${label} ${d} 卡死`);
      const c = A.currentCoreSlot(x.days[d]);
      const ok = rnd() < okRate;
      if (c.face) x = A.settleWord(x, d, c, { ok, ms: 5000, now: i + 1 }).st;
      else {
        x = A.settleItem(x, d, c, { ok, ms: 5000, now: i + 1 }).st;
        if (!ok) x = A.leaveCoreSlot(x, d, x.days[d].slots.find((y) => y.i === c.i), 'fixed');
      }
    }
    longest = Math.max(longest, x.days[d].slots.length);
    x = A.compactCore(x);
    most = Math.max(most, Object.values(x.cards).filter((c) => c.d <= d).length);
  }
  const kb = JSON.stringify(x).length / 1024;
  assert.ok(x.lesson > total, `${label} 没学完`);
  assert.ok(kb < 60, `${label} 云端 ${kb} KB`);
  assert.ok(most <= maxBacklog, `${label} 积压 ${most} 词`);
  console.log(`${label}: ${total} 课用了 ${days} 天，一天最多 ${longest} 格，积压最多 ${most} 词，云端 ${kb.toFixed(1)} KB`);
}
// 6. 有学校英语的日子上短课，排不下的题以后要补，不许丢；五种题型都要练到
function mix(isShort, label) {
  let x = { ...A.emptyCore(), placed: T }, d = T, longest = 0;
  const total = A.maxWeek(bank) * 6, count = {};
  for (let n = 0; x.lesson <= total && n < total * 3; d = A.addDaysStr(d, 1), n++) {
    x = A.startCoreDay(x, d, A.planCore(x, bank, d, { short: isShort(n) }));
    if (isShort(n)) longest = Math.max(longest, x.days[d].slots.length);
    for (const c of x.days[d].slots) if (!c.face && !c.chk) count[c.id] = (count[c.id] || 0) + 1;
    for (let i = 0; !x.days[d].done; i++) {
      const c = A.currentCoreSlot(x.days[d]);
      x = (c.face ? A.settleWord : A.settleItem)(x, d, c, { ok: true, ms: 5000, now: i + 1 }).st;
    }
    x = A.compactCore(x);
  }
  const kinds = {};
  for (const id of Object.keys(count)) kinds[items.get(id).kind] = (kinds[items.get(id).kind] || 0) + 1;
  assert.ok(Object.values(count).every((n) => n === 1), `${label} 有题重复出`);
  for (const k of ['listen', 'pattern', 'read', 'write', 'speak']) assert.ok(kinds[k] >= A.maxWeek(bank), `${label} ${k} 只练了 ${kinds[k] || 0} 道`);
  console.log(`${label}: 出过 ${Object.keys(count).length} / ${bank.items.length} 道，还留着 ${(x.left || []).length} 道，短课一天最多 ${longest} 格`, JSON.stringify(kinds));
  return Object.keys(count).length + (x.left || []).length;
}
assert.equal(mix(() => false, '每天上全课'), bank.items.length);
assert.equal(mix((n) => [0, 2, 4].includes(n % 7), '一周 3 天短课'), bank.items.length, '有题丢了');
mix(() => true, '天天短课');

run(1, '全对', 40); run(0.8, '对八成', 120); run(0.5, '对一半', 480);
console.log(`全部通过：${bank.words.length} 词，${bank.items.length} 道题`);
