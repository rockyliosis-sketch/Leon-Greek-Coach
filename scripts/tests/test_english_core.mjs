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
const items = A.coreItems(bank);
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

// 2. 新词：认意思，再独立拼对两次；单词排在题目前面
const plan0 = A.planCore(A.emptyCore(), bank, T);
let st = A.startCoreDay({ ...A.emptyCore(), placed: T }, T, plan0);
assert.equal(st.days[T].type, 'lesson');
const firstItem = st.days[T].slots.findIndex((x) => !x.face);
assert.ok(st.days[T].slots.slice(firstItem).every((x) => !x.face), '题目不能插在单词前面');
const newIds = bank.words.filter((w) => w.week === 1 && w.day === 1).map((w) => w.id);
for (const id of newIds) assert.deepEqual(st.days[T].slots.filter((x) => x.id === id).map((x) => x.face), ['mean', 'spell', 'spell'], '每个新词要默写两次');
const at = (x) => A.currentCoreSlot(x.days[T]);
const okW = (x, n = 1) => A.settleWord(x, T, at(x), { ok: true, ms: 5000, now: n, text: 'x' }).st;
while (at(st).face === 'mean') st = okW(st);

// 3. 答错：先停在「照着拼」，刷新（存下再读回来）也躲不掉；中间隔别的词；连错给一半字母，但最后要独立拼对
const bad = at(st);
st = A.settleWord(st, T, bad, { ok: false, ms: 5000, now: 2, text: 'zz' }).st;
st = JSON.parse(JSON.stringify(A.compactCore(st)));
assert.deepEqual([at(st).i, at(st).r, at(st).w], [bad.i, 'wrong', 'zz'], '刷新后要回到照着拼');
assert.deepEqual([st.cards[bad.id].b, st.cards[bad.id].d], [0, A.addDaysStr(T, 1)]);
let wrongs = 1, sinceWrong = 0, sawHelp = false, lastHelp = false;
for (let i = 0; !st.days[T].words; i++) {
  assert.ok(i < 200, '单词背不完，卡死了');
  let c = at(st);
  assert.ok(c.face, '单词没背完就出了题目');
  if (c.r === 'wrong') { st = A.leaveCoreSlot(st, T, c, 'fixed'); sinceWrong = 0; continue; }
  if (c.id === bad.id && c.again) {
    assert.ok(sinceWrong >= A.RETRY_SPACING, `只隔了 ${sinceWrong} 个词就重考`);
    sawHelp ||= Boolean(c.help);
    lastHelp = Boolean(c.help);
    const ok = wrongs >= 4;
    if (!ok) wrongs += 1;
    st = A.settleWord(st, T, c, { ok, ms: 5000, now: 3 + i, text: 'zz' }).st;
    sinceWrong = 0;
  } else { st = okW(st, 3 + i); sinceWrong += 1; }
}
assert.ok(sawHelp, '连错以后没有给一半字母');
assert.equal(lastHelp, false, '看着一半字母拼对不能算完');
assert.equal(st.cards[bad.id].d, A.addDaysStr(T, 1), '今天错过的词，后面拼对了明天也要再考');
assert.equal(st.lesson, 2, '单词背完就进下一课');
assert.ok(!st.days[T].done && A.coreWordsDone(st, T) && !A.coreWordsDone(A.startCoreDay({ ...A.emptyCore(), placed: T }, T, plan0), T));
// 没做完的题第二天接着出，不丢
const T2 = A.addDaysStr(T, 1);
const restItems = st.days[T].slots.filter((x) => !x.face).map((x) => x.id);
const next = A.planCore(A.carryOver(st, T2), bank, T2);
for (const id of restItems) assert.ok(next.slots.some((x) => x.id === id) || (next.left || []).includes(id), `${id} 丢了`);
assert.equal(next.slots[0].face, 'spell', '第二天先默写昨天的词');
assert.ok(newIds.every((id) => next.slots.some((x) => x.id === id && x.k === 'review')), '昨天的词没有全部再考');

// 4. 报错不能用来躲：明天还考；一天最多放行 2 个词
let rp = A.startCoreDay({ ...A.emptyCore(), placed: T }, T, plan0);
for (const id of newIds) for (const c of rp.days[T].slots.filter((x) => x.id === id)) rp = A.leaveCoreSlot(rp, T, c, 'report');
assert.equal(new Set(rp.days[T].slots.filter((x) => x.r === 'reported').map((x) => x.id)).size, A.MAX_WORD_REPORTS);
assert.ok(newIds.every((id) => rp.cards[id]?.d === T2), '报错的新词以后没人考了');
assert.ok(!A.coreWordsDone(rp, T));
const li0 = rp.days[T].slots.find((x) => x.k === 'listen' || x.k === 'pattern');
if (li0) assert.ok(A.leaveCoreSlot(rp, T, li0, 'report').due.some((x) => x.id === li0.id && x.d === T2), '报错的题明天没有再考');

// 5. 跳过只能往后放一次，单词没背完不会轮到题目；重复开始不重排
let sk0 = A.startCoreDay({ ...A.emptyCore(), placed: T }, T, plan0);
const cur = at(sk0);
sk0 = A.leaveCoreSlot(sk0, T, cur, 'skip');
assert.notEqual(at(sk0).i, cur.i);
const sk = sk0.days[T].slots.find((x) => x.i === cur.i);
assert.strictEqual(A.leaveCoreSlot(sk0, T, sk, 'skip'), sk0);
for (let i = 0; i < 30; i++) sk0 = A.leaveCoreSlot(sk0, T, at(sk0), 'skip');
assert.ok(at(sk0).face, '全跳过也躲不开单词');
assert.strictEqual(A.startCoreDay(st, T, A.planCore(st, bank, T)), st);

// 6. 复习间隔：1、4、12、35、90 天都用得上
let g = { ...A.emptyCore(), placed: T }, gd = T;
g.cards = { [newIds[0]]: { b: 0, d: T } };
const gaps = [];
for (let i = 0; i < 6; i++) {
  g = A.startCoreDay({ ...g, days: {} }, gd, { lesson: 1, type: 'review', slots: [{ i: 0, id: newIds[0], k: 'review', face: 'spell' }] });
  g = A.settleWord(g, gd, g.days[gd].slots[0], { ok: true, ms: 5000, now: 1 }).st;
  gaps.push(Math.round((Date.parse(g.cards[newIds[0]].d) - Date.parse(gd)) / 86400000));
  gd = g.cards[newIds[0]].d;
}
assert.deepEqual(gaps, [1, 4, 12, 35, 90, 90]);
assert.equal(A.halfLetters('hair'), 'h _ i _');
assert.equal(A.speakKeyWord('The book is under the chair.'), 'under');

// 7. 周测默写这一周的全部单词
const ck = A.planCore({ ...A.emptyCore(), placed: T, lesson: 6, old: 1 }, bank, T);
assert.equal(ck.type, 'check');
assert.equal(new Set(ck.slots.filter((x) => x.face === 'spell').map((x) => x.id)).size, bank.words.filter((w) => w.week === 1).length);

// 7b. 周测把这一周的题换个样子再考；有学校英语也不缩短（家长 2026-12-31：每天必做、不能单薄）
assert.ok(ck.slots.filter((x) => x.alt).length >= 6, '周测没有考这一周的题');
{
  const c0 = bank.items.find((q) => q.followUp);
  assert.equal(A.coreFaces(c0, { alt: 1 }).shown.promptEl, c0.followUp.promptEl);
}

// 7c. 每个例句都能拼成题：打乱后不等于原句，照原句排或写都算对，标点大小写数字不算错
for (const w of bank.words) {
  const o = items.get(`es-order-${w.id.slice(3)}`), dq = items.get(`es-dict-${w.id.slice(3)}`);
  assert.notEqual(o.options.join(' '), A.sentenceWords(w.ex).join(' '));
  assert.deepEqual([...o.options].flatMap((x) => A.sentenceWords(x)).sort(), A.sentenceWords(w.ex).sort(), `${o.id} 词块和原句对不上`);
  assert.ok(A.sameEnglishSentence(w.ex.toUpperCase().replace(/[.,!?]/g, ''), dq.expectedAnswer) && !A.sameEnglishSentence(o.options.join(' '), w.ex), dq.id);
}
assert.ok(A.sameEnglishSentence('there are 12 pens here', 'There are twelve pens here.') && A.sameEnglishSentence('I can’t swim', "I can't swim."));
for (const w of bank.words.filter((x) => x.alt)) {
  assert.deepEqual(items.get(`es-order-${w.id.slice(3)}`).acceptableAnswers, [w.ex, ...w.alt], `${w.id} 另一种语序没算对`);
  assert.deepEqual(items.get(`es-dict-${w.id.slice(3)}`).acceptableAnswers, [w.ex], '听写要按听到的写');
}
assert.ok(!A.sameEnglishSentence('My hat is on head', 'My hat is on my head.'));
for (const x of ['my t shirt is red', 'My tshirt is red.', 'my T-shirt is red']) assert.ok(A.sameEnglishSentence(x, 'My T-shirt is red.'), x);
assert.deepEqual(A.diffCells(['my', 'hat', 'on'], ['my', 'hat', 'is', 'on']).map((c) => [c.ch, c.ok]), [['my', true], ['hat', true], ['_', false], ['on', true]]);

// 7d. 摸底跳到第 5 周：第 1～4 周没做过的题要拿来当复习；句子写错了明天还考；报错的题一天最多放行 2 道
{
  let z = A.finishPlacement(A.emptyCore(), bank, '2027-01-10', 1);
  z = A.startCoreDay(z, T, A.planCore(z, bank, T));
  const day0 = z.days[T].slots;
  assert.equal(z.old, 1);
  assert.equal(day0.filter((x) => !x.face && !A.isSentenceKind(x.k)).length, A.LESSON_ITEMS);
  assert.ok(day0.some((x) => items.get(x.id)?.week < 5 && !A.isSentenceKind(x.k)) && z.left.some((id) => items.get(id).week === 1), '跳过的题没有拿来复习');
  assert.ok(day0.filter((x) => x.k === 'order').length >= 4 && day0.filter((x) => x.k === 'dict').length >= A.DICT_COUNT, '句子练习太少');
  const dict = day0.find((x) => x.k === 'dict');
  let y = A.settleItem(z, T, dict, { ok: false, ms: 5000, now: 1, text: 'zz' }).st;
  y = A.leaveCoreSlot(y, T, y.days[T].slots.find((x) => x.i === dict.i), 'fixed');
  assert.ok(A.planCore(A.carryOver(y, T2), bank, T2).slots.some((x) => x.id === dict.id && x.chk === 1), '听写错的句子明天没有再考');
  for (const c of day0.filter((x) => !x.face)) y = A.leaveCoreSlot(y, T, y.days[T].slots.find((x) => x.i === c.i), 'report');
  assert.equal(y.days[T].slots.filter((x) => !x.face && x.r === 'reported').length, A.MAX_ITEM_REPORTS, '靠报错能躲掉整课');
  const wr = day0.find((x) => x.k === 'write') || { ...day0.find((x) => x.k === 'speak') };
  let v = A.settleItem(z, T, wr, { ok: false, ms: 5000, now: 1 }).st;
  v = A.leaveCoreSlot(v, T, v.days[T].slots.find((x) => x.i === wr.i), 'skip');
  assert.ok(v.left.includes(wr.id), '没写好就放下的句子，以后没有再写');
}

// 隔天检查考变式，第 7 天考原题
const li = bank.items.find((q) => q.followUp);
assert.equal(A.coreFaces(li, { chk: 1 }).shown.promptEl, li.followUp.promptEl);
assert.equal(A.coreFaces(li, { chk: 7 }).shown.id, li.id);
assert.equal(A.coreFaces(li).variant.id, `${li.id}_fu`);
assert.equal(A.coreFaces(li).variant.explanation.trapTipZh, '', '变式不能带原题的提醒');
assert.ok(A.coreFaces(li).shown.explanation.trapTipZh, '原题的提醒要留着');

// 8. 摸底：一档没过从第 1 周开始；跳过的词要排进验证
const p0 = A.finishPlacement(A.emptyCore(), bank, T, 0);
assert.deepEqual([p0.lesson, Object.keys(p0.cards).length], [1, 0]);
const p3 = A.finishPlacement(A.emptyCore(), bank, T, 3);
assert.ok(A.weekOf(p3.lesson) <= A.maxWeek(bank));
assert.equal(Object.keys(p3.cards).length, bank.words.filter((w) => w.week < A.weekOf(p3.lesson)).length);

// 9. 跑完全部课程：不卡死、复习不越积越多、云端不超过 60 KB
function run(okRate, label, maxBacklog, maxTimes = 2) {
  let x = { ...A.emptyCore(), placed: T }, d = T, seed = 7, most = 0, longest = 0, days = 0, all = 0;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const total = A.maxWeek(bank) * 6;
  for (; x.lesson <= total && days < total * maxTimes + 10; d = A.addDaysStr(d, 1), days++) {
    x = A.carryOver(x, d);
    x = A.startCoreDay(x, d, A.planCore(x, bank, d));
    for (let i = 0; !x.days[d].done; i++) {
      assert.ok(i < 1000, `${label} ${d} 卡死`);
      const c = A.currentCoreSlot(x.days[d]);
      if (c.face && c.r === 'wrong') { x = A.leaveCoreSlot(x, d, c, 'fixed'); continue; }
      const ok = rnd() < (typeof okRate === 'function' ? okRate({ ...c, b: x.cards[c.id]?.b }) : okRate);
      if (c.face) x = A.settleWord(x, d, c, { ok, ms: 5000, now: i + 1 }).st;
      else {
        x = A.settleItem(x, d, c, { ok, ms: 5000, now: i + 1 }).st;
        if (!ok) x = A.leaveCoreSlot(x, d, x.days[d].slots.find((y) => y.i === c.i), 'fixed');
      }
    }
    longest = Math.max(longest, x.days[d].slots.length);
    all += x.days[d].slots.length;
    x = A.compactCore(x);
    most = Math.max(most, Object.values(x.cards).filter((c) => c.d <= d).length);
  }
  const kb = JSON.stringify(x).length / 1024;
  assert.ok(x.lesson > total, `${label} 没学完`);
  assert.ok(kb < 60, `${label} 云端 ${kb} KB`);
  assert.ok(all / days >= 35, `${label} 平均每天只有 ${Math.round(all / days)} 格，太单薄`);
  assert.ok(most <= maxBacklog, `${label} 积压 ${most} 词`);
  console.log(`${label}: ${total} 课用了 ${days} 天，平均每天 ${Math.round(all / days)} 格、最多 ${longest} 格，积压最多 ${most} 词，云端 ${kb.toFixed(1)} KB`);
}
// 10. 有学校英语的日子上短课，排不下的题以后要补，不许丢；五种题型都要练到
function mix(isShort, label) {
  let x = { ...A.emptyCore(), placed: T }, d = T, longest = 0;
  const total = A.maxWeek(bank) * 6, count = {};
  for (let n = 0; x.lesson <= total && n < total * 3; d = A.addDaysStr(d, 1), n++) {
    x = A.startCoreDay(x, d, A.planCore(x, bank, d, { short: isShort(n) }));
    if (isShort(n)) longest = Math.max(longest, x.days[d].slots.length);
    for (const c of x.days[d].slots) if (!c.face && !c.chk && !c.alt && !A.isSentenceKind(c.k)) count[c.id] = (count[c.id] || 0) + 1;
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

run(1, '全对', 40); run(0.8, '对八成', 120);
// 词库 880 个。底子弱的孩子：新词只对一半，每记牢一格多对一成半，这才接近真实；用的天数更多，但积压不能失控
run((c) => (c.k === 'new' ? 0.5 : 0.5 + 0.15 * (c.b || 0)), '底子弱', 200, 3);
// 一直只对一半，永远记不完：只保证不卡死、照样往前学，不要求积压
run(0.5, '一直对一半', Infinity, 6);
console.log(`全部通过：${bank.words.length} 词，${bank.items.length} 道题`);
