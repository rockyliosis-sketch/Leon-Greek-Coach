#!/usr/bin/env node
/**
 * 「答错后学会为止」的回归测试（直接打包运行线上同一份代码，需 frontend/node_modules）：
 * 1) 提示不露答案、讲解遮住答案；2) 全库每题都能拆出小卡、都有退一级的题
 * 3) 隔天 → 第 7 天两次检查；4) 请私教讲清单；5) 翻身题积分不重复、有上限；6) 几秒乱点不给进度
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
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'leon-remedy-'));
const entry = path.join(outDir, 'entry.ts');
fs.writeFileSync(entry, ['lib/remedy', 'lib/tieredGraduationEngine', 'lib/adaptiveMasteryService']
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

// ── 1、2. 全库 6,005 题 ──
let n = 0;
let calc = 0;
let hintLeak = 0;
let onlyAnswer = 0;
const dir = path.join(fe, 'public/question_banks');
for (const f of fs.readdirSync(dir).filter((x) => /^g\d.*\.json$/.test(x))) {
  const qs = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).questions;
  const by = {};
  for (const q of qs) (by[`${q.unit}:${q.fromPage}`] ??= []).push(q);
  for (const q of qs) {
    n++;
    const sib = by[`${q.unit}:${q.fromPage}`];
    const cards = A.buildRemedyCards(q, sib);
    assert.equal(cards.at(-1).kind, 'answer', q.id);
    if (cards.length === 1) onlyAnswer++;
    for (const c of cards) {
      if (c.options) {
        assert.equal(c.options.length, 3, q.id);
        assert.equal(new Set(c.options).size, 3, q.id);
        assert.ok(c.answerIndex >= 0 && c.answerIndex < 3, q.id);
        assert.ok(!c.options.some((o) => o.includes(A.MASK)), `${q.id} 规则卡一眼能看出`);
      }
      if (c.kind === 'calc') {
        calc++;
        assert.ok(A.isLenientMathMatch(c.expected, c.expected), q.id);
      }
    }
    assert.deepEqual(A.buildRemedyCards(q, sib), cards, '同一题刷新后小卡不能变');
    if (q.expectedAnswer.length > 2 && A.firstHint(q).includes(q.expectedAnswer)) hintLeak++;
    const easy = A.pickEasierQuestion(q, sib, [`${q.promptEl}${q.promptZh}`], new Set());
    assert.ok(easy && easy.id !== q.id, `${q.id} 没有退一级的题`);
  }
}
assert.equal(n, 6005);
assert.equal(hintLeak, 0, '第一次提示不许带出答案');
assert.ok(calc > 1000 && onlyAnswer < 600, `小卡覆盖变差：calc=${calc} onlyAnswer=${onlyAnswer}`);

const math = { subject: 'math', qType: 'choice', options: ['27', '30'], answerIndex: 0, expectedAnswer: '27 τ.εκ.', promptEl: '', promptZh: '', explanation: { stepByStepZh: '每对 2,5 + 2 = 4,5；6 × 4,5 = 27 平方厘米。' } };
assert.equal(A.maskAnswer(math.explanation.stepByStepZh, math), `每对 2,5 + 2 = 4,5；6 × 4,5 = ${A.MASK} 平方厘米。`);
assert.deepEqual(A.pickCalcStep(math), { ask: '2,5 + 2 = ____', expected: '4,5' });
assert.equal(A.pickCalcStep({ ...math, explanation: { stepByStepZh: '2 + 2 = 5；6 × 4,5 = 27' } }), null, '算不对的式子不许拿来出题');
const lq = { qType: 'choice', options: ['α', 'β'], promptEl: 'x', promptZh: 'y' };
assert.equal(A.neutralizeOptionLetters('A 错写 δεν μου；B/C/D 都对，所以选 A。', lq), '有一项 错写 δεν μου；另外几项 都对。');
assert.equal(A.neutralizeOptionLetters('A 队 21 人', { ...lq, promptZh: 'A 队和 B 队' }), 'A 队 21 人', '题目里真有 A 队的不动');

// ── 3、4. 两次检查 ──
const D = ['2026-12-27', '2026-12-28', '2027-01-03', '2027-01-04'];
const sec = A.getAllIndexedSections({ grade: 3, subject: 'glossa' })[10];
const m0 = A.ensureAdaptiveMasteryState({}, D[0]);
const qs = await A.buildNextQuestionsForSection({ sec, progress: A.getEffectiveSectionProgress(m0, sec, D[0]), sourceKind: 'g3_graduation', todayStr: D[0] });
const q = qs[0];
const settle = (m, day, question, extra) => A.settleMasteryQuestionOutcome({ sharedState: { adaptive_mastery_state: m }, todayStr: day, scene: 'g3_graduation', question, elapsedMs: 9000, ...extra });
const wrong = await settle({ ...m0, recentOverflowQueue: qs }, D[0], q, { firstTryOk: false, followUpOk: false, followUpAttempts: 2, reason: 'rule', needsTutor: true });
let m = wrong.nextMasteryState;
assert.deepEqual([m.due48hQueue.length, m.due48hQueue[0].dueDate, m.due48hQueue[0].retStage], [1, D[1], 1]);
assert.deepEqual(m.tutorList.map((x) => x.id), [q.id]);
assert.ok(wrong.newLogEntries.some((e) => e.fu && e.rs === 'rule' && e.nt));

const pull = async (state, day) => {
  const r = await A.loadOrTopUpMasteryQueue({ scene: 'g3_graduation', todayStr: day, sharedState: { adaptive_mastery_state: state } });
  return [r.nextMasteryState, r.activeQueue.find((x) => x.is48hCheck)];
};
let chk;
[m, chk] = await pull(m, D[1]);
assert.equal(chk.promptEl, q.followUp.promptEl, '隔天考新题');
const first = await settle(m, D[1], chk, { firstTryOk: true });
m = first.nextMasteryState;
assert.equal(first.newLogEntries[0].chk, 1);
assert.deepEqual([m.due48hQueue.length, m.due48hQueue[0].dueDate, m.due48hQueue[0].retStage], [1, D[2], 7], '隔天做对后排第 7 天');
assert.equal(m.tutorList.length, 1, '只对一次还不能从清单拿掉');

[, chk] = await pull(m, D[1]);
assert.equal(chk, undefined, '没到第 7 天不能提前出');
[m, chk] = await pull(m, D[2]);
assert.equal(chk.promptEl, q.promptEl, '第 7 天换回原题');
const relapse = (await settle(m, D[2], chk, { firstTryOk: false, followUpOk: true, followUpAttempts: 1 })).nextMasteryState;
assert.deepEqual([relapse.due48hQueue[0].dueDate, relapse.due48hQueue[0].retStage], [D[3], 1], '第 7 天又错，从隔天重来');
const learned = await settle(m, D[2], chk, { firstTryOk: true });
assert.equal(learned.newLogEntries[0].chk, 7);
assert.equal(learned.nextMasteryState.due48hQueue.length, 0, '两次都对才算学会');
assert.equal(learned.nextMasteryState.tutorList.length, 0);

// 答错还没学完就刷新：题目不能消失，要排在最前
for (const [scene, grade, kind] of [['g3_graduation', 3, 'g3_graduation'], ['g4_frontier', 4, 'g4_frontier']]) {
  const far = A.getAllIndexedSections({ grade, subject: 'math' }).at(-1);
  const [wq] = await A.buildNextQuestionsForSection({ sec: far, progress: { ...A.getEffectiveSectionProgress(m0, far, D[0]), stage: 'base' }, sourceKind: kind, todayStr: D[0] });
  const state = { ...m0, recentOverflowQueue: [wq], lockedProbeWrong: { [wq.id]: { at: 1, elapsedMs: 9000, modName: 'x', loggedAt: 1 } } };
  const r = await A.loadOrTopUpMasteryQueue({ scene, todayStr: D[0], sharedState: { adaptive_mastery_state: state } });
  assert.equal(r.activeQueue[0].id, wq.id, `${scene} 刷新后答错的题不能消失`);
  assert.equal(r.nextMasteryState.recentOverflowQueue[0].id, wq.id);
}

// 示范中学题：检查考原题，不考「这个词什么意思」
const mg = { ...q, id: 'mg_gr_001', sectionId: undefined, sourceKind: 'mini_mock' };
const mgDue = (await settle(m0, D[0], mg, { scene: 'mini_mock', firstTryOk: false, followUpOk: true })).nextMasteryState.due48hQueue[0];
assert.equal(mgDue.promptEl, mg.promptEl);

// 示范中学每日 8 题：靠记录上的 chk 标记，不依赖已过期的错题流水
const log = (d, ok, x = {}) => ({ d, m: 'mg_math', q: 'mg_math_g4_001', ok, h: false, ms: 9000, t: 1, ...x });
const stage = (entries, day) => A.mgCheckStage(A.computeMgChecks(entries, day).get('mg_math_g4_001'), day);
assert.equal(stage([log(D[0], false)], D[0]), undefined, '当天重做不算隔天');
assert.equal(stage([log(D[0], false)], D[1]), 1);
assert.equal(stage([log(D[1], true, { chk: 1 })], D[2]), 7);
assert.equal(stage([log(D[1], true, { chk: 1 })], '2027-01-02'), undefined);
assert.equal(stage([log(D[2], true, { chk: 7 })], D[3]), undefined, '学会了就不再出');

// ── 5. 翻身题积分 ──
const entries = [log(D[1], true, { chk: 1 }), log(D[1], true, { chk: 1 }), log(D[1], true, { chk: 7, q: 'b' }), log(D[1], false, { chk: 1, q: 'c' }), log(D[1], true, { chk: 1, q: 'd', h: true })];
assert.deepEqual(A.countTurnarounds(entries, D[1]), { d1: 1, d7: 1 });
const a1 = A.evaluateTurnaroundXp(D[1], { d1: 1, d7: 1 }, {});
assert.equal(a1.newlyEarnedXp, 3);
assert.equal(A.evaluateTurnaroundXp(D[1], { d1: 1, d7: 1 }, a1.nextDailyRewardsAwarded).newlyEarnedXp, 0, '不许重复发');
assert.equal(A.evaluateTurnaroundXp(D[1], { d1: 9, d7: 9 }, a1.nextDailyRewardsAwarded).newlyEarnedXp, 2, '每天最多 5 分');

// ── 6. 乱点 ──
const g4 = A.getAllIndexedSections({ grade: 4, subject: 'glossa' })[10];
const g4qs = await A.buildNextQuestionsForSection({ sec: g4, progress: { ...A.getEffectiveSectionProgress(m0, g4, D[0]), preReadDone: true }, sourceKind: 'g4_frontier', todayStr: D[0] });
const blind = async (elapsedMs, followUpOk) =>
  (await settle({ ...m0, recentOverflowQueue: g4qs }, D[0], g4qs[0], { scene: 'g4_frontier', firstTryOk: false, elapsedMs, followUpOk })).nextMasteryState.tieredSections[g4.sectionId].wrongIds.length;
assert.equal(await blind(900, false), 0, '几秒乱点又没学会，不算进度');
assert.equal(await blind(900, true), 1, '后来学会了照常算');
assert.equal(await blind(9000, false), 1);

// ── 界面不许退回「倒计时就放行」 ──
const src = (f) => fs.readFileSync(path.join(fe, 'src/components', f), 'utf8');
assert.ok(!src('AdaptiveMasteryArena.tsx').includes('calmCountdown'));
assert.ok(src('AdaptiveMasteryArena.tsx').includes('<RemedyCoach') && src('ModelGymnasiumExamPanel.tsx').includes('<RemedyCoach'));
console.log(`✅ 答错学会流程：${n} 题小卡、两次检查、积分与防乱点全部通过`);
