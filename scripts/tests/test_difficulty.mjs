#!/usr/bin/env node
/**
 * 第 4 批「难度升降和拔高题」回归测试（打包运行线上同一份代码，需 frontend/node_modules）：
 * 1) 升降规则；2) 综合题题库；3) 摸底跳级；4) 四年级「已掌握」；5) 往后跑 30 天：全对要上升、常错要下降、都不许卡死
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
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'leon-level-'));
const entry = path.join(outDir, 'entry.ts');
fs.writeFileSync(entry, ['lib/difficulty', 'lib/remedy', 'lib/tieredGraduationEngine', 'lib/adaptiveMasteryService', 'lib/dailyMissionHelpers']
  .map((f) => `export * from ${JSON.stringify(path.join(fe, 'src', f))};`).join('\n'));
const bundle = await rolldown({ input: entry, platform: 'node', logLevel: 'silent' });
const out = path.join(outDir, 'out.cjs');
await bundle.write({ file: out, format: 'cjs' });
await bundle.close();
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const files = {};
globalThis.fetch = async (u) => {
  if (!String(u).startsWith('/question_banks/')) throw new Error('offline');
  files[u] ??= fs.readFileSync(path.join(fe, 'public', String(u)), 'utf8');
  return { ok: true, json: async () => JSON.parse(files[u]) };
};
const A = require(out);

// ── 1. 升降规则 ──
const Q = { 1: { tier: 'base', qType: 'choice' }, 2: { tier: 'base', qType: 'short_el' }, 3: { tier: 'extension', qType: 'choice' }, 4: { tier: 'extension', qType: 'choice', hard: true } };
for (const lv of [1, 2, 3, 4]) assert.equal(A.questionLevel(Q[lv]), lv);
const step = (state, lv, ok, stage = 'extension', track = '') => A.nextLevel({ state, stage, question: Q[lv], ok, track });
assert.deepEqual(step({ lv: 3 }, 3, true), { lv: 3, lvUp: 1 });
assert.deepEqual(step({ lv: 3, lvUp: 1 }, 3, true), { lv: 4, lvUp: 0 }, '连对两道升一级');
assert.deepEqual(step({ lv: 4 }, 4, false), { lv: 3, lvUp: 0 }, '答错降一级');
assert.deepEqual(step({ lv: 3, lvUp: 1 }, 2, true), { lv: 3, lvUp: 1 }, '做对更容易的题不算升级');
assert.deepEqual(step({ lv: 3 }, 3, true, 'extension', '111111111111'), { lv: 4, lvUp: 0 }, '高于 90% 一道就升');
assert.equal(step({ lv: 4 }, 4, false, 'extension', '000100010001').lv, 2, '低于 60% 直接回基础');
assert.equal(step({ lv: 2, lvUp: 1 }, 2, true, 'base').lv, 2, '基础档最高到 2 级');
assert.equal(step({ lv: 1 }, 1, false, 'base').lv, 1);
assert.equal(A.trackMood('1111111'), 'normal', '不足 8 题不下结论');

// ── 2. 综合题题库 ──
const ch = JSON.parse(fs.readFileSync(path.join(fe, 'public/question_banks/challenge_l4.json'), 'utf8'));
assert.equal(ch.retired.length, ch.questions.length, '换下几道就补几道，每节题量不变');
assert.equal(new Set(ch.questions.map((q) => q.id)).size, ch.questions.length);
const secOf = (q) => `${q.bookId}:u${q.unit}:p${q.fromPage}-${q.toPage}`;
const hardSecs = [...new Set(ch.questions.map(secOf))];
for (const id of hardSecs) {
  const s = await A.loadSectionQuestions(id);
  assert.ok(s, id);
  assert.deepEqual([s.baseQs.length, s.extQs.length], [s.sec.baseCount, s.sec.extCount], `${id} 题量和目录对不上`);
  assert.ok(s.extQs.filter((q) => q.hard).length >= 2, id);
}
for (const q of ch.questions) {
  assert.ok(q.id.length <= 40, `${q.id} 超过记录长度`);
  const sib = (await A.loadSectionQuestions(secOf(q))).extQs;
  const cards = A.buildRemedyCards(q, sib);
  assert.equal(cards.at(-1).kind, 'answer', q.id);
  if (q.expectedAnswer.length > 2) assert.ok(!A.firstHint(q).includes(q.expectedAnswer), `${q.id} 第一次提示露了答案：${A.firstHint(q)}`);
  for (const f of [q, q.followUp]) {
    const ok = async (a, i) => (await A.gradeMasteryAnswer({ ...f, userAnswer: a, choiceIndex: i })).ok;
    if (f.qType === 'choice') assert.ok(await ok('', f.answerIndex), q.id);
    else for (const a of [f.expectedAnswer, ...f.acceptableAnswers]) assert.ok(await ok(a), `${q.id} 判不出正确答案 ${a}`);
  }
}

// ── 3. 摸底跳级 ──
const day0 = '2027-01-01';
const secG = A.getAllIndexedSections({ grade: 3, subject: 'glossa' })[10];
const m0 = A.ensureAdaptiveMasteryState({}, day0);
const settle = (m, day, scene, question, extra) => A.settleMasteryQuestionOutcome({ sharedState: { adaptive_mastery_state: m }, todayStr: day, scene, question, elapsedMs: 9000, ...extra });
const load = async (m, day, scene) => (await A.loadOrTopUpMasteryQueue({ scene, todayStr: day, sharedState: { adaptive_mastery_state: m } })).nextMasteryState;
{
  const loaded = await A.loadSectionQuestions(secG.sectionId);
  const p = A.pickPlacement(loaded.baseQs);
  assert.equal(p.length, 6);
  assert.ok(p.filter((q) => q.qType !== 'choice').length >= 3, '至少一半自己写');
  for (const missAt of [-1, 2]) {
    let m = { ...m0, tieredSections: Object.fromEntries(A.getAllIndexedSections({ grade: 3 }).filter((s) => s.sectionId !== secG.sectionId).map((s) => [s.sectionId, { ...A.getInitialSectionProgress(s, day0), stage: 'graduated' }])) };
    m = await load(m, day0, 'g3_graduation');
    for (let i = 0; i < 6; i++) {
      const q = m.recentOverflowQueue[0];
      if (missAt < 0) assert.ok(p.some((x) => x.id === q.id), '先出摸底题');
      m = (await settle(m, day0, 'g3_graduation', q, i === missAt ? { firstTryOk: false, followUpOk: true } : { firstTryOk: true })).nextMasteryState;
    }
    const prog = m.tieredSections[secG.sectionId];
    assert.equal(prog.stage, missAt < 0 ? 'extension' : 'base', '全对跳过基础档，错一道照常练');
    assert.equal(Boolean(prog.baseSkipped), missAt < 0);
  }
}

// ── 4、5. 往后跑 30 天 ──
const lcg = (seed) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
async function run({ days = 30, perDay = 18, chance, start, peek = false, skipEvery = 0, dodge = false }) {
  const rnd = lcg(7);
  let m = start || structuredClone(m0);
  const rows = [];
  let day = day0;
  const stat = { asked: 0, ok: 0, lv: [0, 0, 0, 0, 0], ups: 0, downs: 0, stepDown: 0, repeat: 0 };
  for (let d = 0; d < days; d++, day = A.addDaysStr(day, 1)) {
    const today = [0, 0];
    let secChecks = 0;
    for (const scene of ['g3_graduation', 'g4_frontier']) {
      m = await load(m, day, scene);
      const grade = scene === 'g3_graduation' ? 3 : 4;
      const seen = new Map();
      for (let i = 0; i < perDay; i++) {
        let q = m.recentOverflowQueue.find((x) => x.grade === grade && (x.is48hCheck || x.sourceKind === scene));
        if (!q) {
          m = await load(m, day, scene);
          q = m.recentOverflowQueue.find((x) => x.grade === grade && (x.is48hCheck || x.sourceKind === scene));
        }
        assert.ok(q, `${day} ${scene} 第 ${i} 题没题了，卡死`);
        seen.set(q.id, (seen.get(q.id) || 0) + 1);
        if (skipEvery && i % skipEvery === 0 && !q.skipUsed) {
          m = (await settle(m, day, scene, q, { firstTryOk: false, skipped: true })).nextMasteryState;
          const rest = m.recentOverflowQueue.filter((x) => x.grade === grade);
          if (rest.length > 1) assert.notEqual(rest[0].id, q.id, '还有别的题时，跳过后不能马上又是同一题');
          continue;
        }
        if (dodge && q.hard && !q.is48hCheck) {
          const s = (await settle(m, day, scene, q, { firstTryOk: false, skipped: true })).nextMasteryState;
          const first = s.recentOverflowQueue.find((x) => x.grade === grade && (x.is48hCheck || x.sourceKind === scene));
          if (q.skipUsed) assert.equal(first.id, q.id, '第二次跳过无效，题目留在原位');
          else { m = s; stat.dodged = (stat.dodged || 0) + 1; continue; }
        }
        if (q.secCheck) secChecks++;
        const lv = A.questionLevel(q);
        const ok = rnd() < chance(lv, d);
        const r = await settle(m, day, scene, q, ok ? { firstTryOk: true, peeked: peek && q.hard } : { firstTryOk: false, followUpOk: rnd() < 0.6, followUpAttempts: 2 });
        m = r.nextMasteryState;
        if (!q.is48hCheck) {
          stat.asked++; stat.ok += ok; stat.lv[lv]++; today[0]++; today[1] += lv;
          if (q.stepDown) stat.stepDown++;
          if (r.levelNotice?.startsWith('⬆️')) stat.ups++;
          else if (r.levelNotice) stat.downs++;
        }
      }
      stat.repeat = Math.max(stat.repeat, ...seen.values());
    }
    assert.ok(secChecks <= 6, `${day} 学完检查太多：${secChecks}`);
    rows.push(today[1] / Math.max(1, today[0]));
  }
  const secs = Object.values(m.tieredSections);
  return { m, day, stat, rows, grad: secs.filter((s) => s.stage === 'graduated').length, mastered: secs.filter((s) => s.masteredDate).length, avg: rows.reduce((a, b) => a + b, 0) / rows.length };
}
const show = (name, r) => console.log(`${name}：做 ${r.stat.asked} 题，首答对 ${Math.round((100 * r.stat.ok) / r.stat.asked)}%，平均难度 ${r.avg.toFixed(2)}，各级题数 ${r.stat.lv.slice(1).join('/')}，升 ${r.stat.ups} 降 ${r.stat.downs}，补基础 ${r.stat.stepDown}，学完 ${r.grad} 节，四年级已掌握 ${r.mastered}`);

const all = await run({ chance: () => 1 });
const some = await run({ chance: (lv) => [0, 0.95, 0.85, 0.75, 0.55][lv] });
const often = await run({ chance: () => 0.45 });
const never = await run({ days: 15, chance: () => 0 });
show('全对', all); show('像 Leon', some); show('常错', often); show('全错', never);
assert.ok(all.avg > some.avg && some.avg > often.avg && often.avg > never.avg, '做得越好，题越难');
assert.ok(all.grad > some.grad && some.grad > often.grad);
assert.ok(all.mastered > 0, '四年级要能走到已掌握');
assert.equal(all.stat.downs, 0);
assert.ok(often.stat.downs > 10 && often.stat.stepDown > 0, '常错要降级、补基础');
assert.equal(never.mastered, 0);

// 先差后好：难度要能爬回来
const back = await run({ days: 30, chance: (lv, d) => (d < 12 ? 0.3 : 1) });
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
show('先差后好', back);
assert.ok(mean(back.rows.slice(18)) > mean(back.rows.slice(2, 12)) + 0.3, '好起来以后难度要回升');
await run({ days: 6, chance: () => 0.7, skipEvery: 3 });

// 一见综合题就跳过：躲不掉，学完同样多的节，综合题不能明显变少
const straight = await run({ days: 20, chance: () => 1 });
const dodger = await run({ days: 20, chance: () => 1, dodge: true });
show('老实做', straight); show('见难就跳', dodger);
assert.ok(dodger.stat.dodged > 10);
assert.ok(dodger.stat.lv[4] / dodger.grad > 0.85 * (straight.stat.lv[4] / straight.grad), '靠跳过躲掉了综合题');

// 看过中文的综合题做对：不提示升级，照常能毕业
const peeky = await run({ days: 10, chance: () => 1, peek: true });
assert.ok(peeky.grad > 0);

// 旧的四年级已学完小节：每天只补查一节，两次都对才算已掌握
{
  const g4 = A.getAllIndexedSections({ grade: 4, subject: 'math' }).slice(0, 3);
  let m = { ...m0, tieredSections: Object.fromEntries(g4.map((s, i) => [s.sectionId, { ...A.getInitialSectionProgress(s, day0), stage: 'graduated', graduatedDate: `2026-12-1${i}` }])) };
  m = await load(m, day0, 'g4_frontier');
  m = await load(m, day0, 'g4_frontier');
  const checks = m.recentOverflowQueue.filter((q) => q.secCheck);
  assert.equal(checks.length, 2, '一天只查一节，刷新不会多出');
  let day = day0;
  for (const q of checks) {
    const r = await settle(m, day, 'g4_frontier', q, { firstTryOk: true });
    assert.equal(r.newLogEntries[0].chk, undefined, '学完检查不算翻身题，不发翻身积分');
    m = r.nextMasteryState;
  }
  assert.ok(!m.tieredSections[g4[0].sectionId].masteredDate, '只过了第一次，还不算');
  assert.ok(m.due48hQueue.filter((q) => q.sectionId === g4[0].sectionId).every((q) => q.retStage === 7 && q.dueDate === '2027-01-07'));
  day = '2027-01-07';
  m = await load(m, day, 'g4_frontier');
  for (const q of m.recentOverflowQueue.filter((x) => x.retStage === 7)) m = (await settle(m, day, 'g4_frontier', q, { firstTryOk: true })).nextMasteryState;
  assert.equal(m.tieredSections[g4[0].sectionId].masteredDate, day);
}
console.log('难度升降测试全部通过');
