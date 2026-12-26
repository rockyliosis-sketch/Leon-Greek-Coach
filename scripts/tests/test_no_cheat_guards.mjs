#!/usr/bin/env node
/**
 * 2026-12-25「答错也能过关」第一批修复的回归测试。直接打包并运行线上同一份代码（需 frontend/node_modules）：
 * 1) 数学 / 数字判题：数字一个都不能错；正确写法不许误伤（全库 12,010 题面自检）
 * 2) 答错看过讲解后「跳过 / 报错」不能洗白
 * 3) 跨日复查：讲解对得上、追问不是原题；云端旧复查题能修复
 * 4) 语法说明不当译文；判断题不会把正确译文当错误选项
 * 5) AI 判对不再自动写入白名单
 * 6) AI 没回应不算错；7) 正确率奖全天收尾才结算；8) 领先页数；9) 题库更新与失败重试
 * 10) 历史选择题：正确项不能总是最长 / 第二长 / 最短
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

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'leon-guards-'));
const entry = path.join(outDir, 'entry.ts');
const lib = (f) => JSON.stringify(path.join(fe, 'src/lib', f));
fs.writeFileSync(entry, ['adaptiveMasteryService', 'holidayService', 'tieredGraduationEngine', 'exerciseGuards', 'goldSaintSanctuary', 'staticWorkbookBankLoader']
  .map((f) => `export * from ${lib(f)};`).join('\n'));
const bundle = await rolldown({ input: entry, platform: 'node', logLevel: 'silent' });
const out = path.join(outDir, 'out.cjs');
await bundle.write({ file: out, format: 'cjs' });
await bundle.close();

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const bankDir = path.join(fe, 'public/question_banks');
globalThis.fetch = async (u) => {
  if (!String(u).startsWith('/question_banks/')) throw new Error('offline');
  return { ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(fe, 'public', String(u)), 'utf8')) };
};
const A = require(out);
const grade = async (qType, expectedAnswer, userAnswer, acceptableAnswers = [expectedAnswer]) =>
  (await A.gradeMasteryAnswer({ qType, expectedAnswer, userAnswer, acceptableAnswers })).ok;

// ── 1. 数字判题 ──
for (const [e, u] of [['5', '15'], ['5', '50'], ['4,35', '435'], ['3/4', '3'], ['3/4', '4'], ['125000', '125900'],
  ['3,20 €', '320'], ['5 μέτρα', '6 μέτρα'], ['1.250', '1.251'], ['10:30', '10:20'], ['1', '10'], ['2,063', '2063']]) {
  assert.equal(await grade('math_input', e, u), false, `数学 ${e} 不该接受 ${u}`);
}
for (const [e, u] of [['5', '5'], ['4,35', '4.35'], ['3,20 €', '3,2'], ['1.250', '1250'], ['1250', '1,250'], ['3/4', '3/4'],
  ['12', '12 μέτρα'], ['24', '24个'], ['1 1/2', '1 και 1/2'], ['5 μέτρα', '5 μετρα'], ['τρίγωνο', 'τριγωνο']]) {
  assert.equal(await grade('math_input', e, u), true, `数学 ${e} 应接受 ${u}`);
}
assert.equal(await grade('short_zh', '450年', '540年'), false);
assert.equal(await grade('short_zh', '鞋', '鞋子'), true);
assert.equal(await grade('short_zh', '1940年10月28日', '1940年10月28号'), true);

let faces = 0, falsePass = 0;
const selfFail = [];
for (const f of fs.readdirSync(bankDir).filter((x) => /^g\d/.test(x))) {
  for (const q of JSON.parse(fs.readFileSync(path.join(bankDir, f), 'utf8')).questions) {
    for (const z of [q, q.followUp]) {
      faces++;
      if (z.qType === 'choice') continue;
      const accept = z.acceptableAnswers || [];
      for (const a of [z.expectedAnswer, ...accept]) {
        if (!(await grade(z.qType, z.expectedAnswer, a, accept))) selfFail.push(`${q.id}:${a}`);
      }
      const e = z.expectedAnswer.trim();
      if (z.qType !== 'math_input') continue;
      const wrong = [];
      if (/^[1-9]$/.test(e)) wrong.push('1' + e, e + '0');
      if (/^\d+,\d+$/.test(e)) wrong.push(e.replace(',', ''));
      if (/^\d+\/\d+$/.test(e)) wrong.push(...e.split('/'));
      if (/^\d+$/.test(e)) wrong.push(String(Number(e) + 1));
      for (const w of wrong) if (!accept.includes(w) && (await grade('math_input', e, w, accept))) falsePass++;
    }
  }
}
assert.equal(faces, 12010);
assert.equal(falsePass, 0, '全库数学题不许再有误放');
// 9 条历史遗留：希腊语题的数字写法 / 中文题的希腊语写法，本次未动
assert.ok(selfFail.length <= 9, `标准答案自检失败增多：${selfFail.join(' ; ')}`);

// ── 2. 跳过 / 报错不能洗白 ──
const T = '2026-12-26';
const sec = A.getAllIndexedSections({ grade: 3, subject: 'glossa' })[10];
const mastery0 = A.ensureAdaptiveMasteryState({}, T);
const progress = A.getEffectiveSectionProgress(mastery0, sec, T);
const qs = await A.buildNextQuestionsForSection({ sec, progress, sourceKind: 'g3_graduation', todayStr: T });
const q = qs[0];
const settle = (m, extra) => A.settleMasteryQuestionOutcome({
  sharedState: { adaptive_mastery_state: m }, todayStr: T, scene: 'g3_graduation', question: q, elapsedMs: 9000, firstTryOk: false, ...extra,
});
const locked = { ...mastery0, recentOverflowQueue: qs, lockedProbeWrong: { [q.id]: { at: 1, elapsedMs: 9000, loggedAt: 1 } } };
const afterSkip = await settle(locked, { skipped: true });
const s1 = afterSkip.nextMasteryState;
assert.ok(s1.tieredSections[sec.sectionId].wrongIds.includes(q.id), '必须记入错题');
assert.equal(s1.due48hQueue.length, 1);
assert.equal(s1.due48hQueue[0].dueDate, '2026-12-27', '明天就复查');
assert.equal(s1.practiceBackflowItems.length, 1);
assert.ok(!s1.recentOverflowQueue.some((x) => x.id === q.id && !x.isRemedialRetry), '不许原样重新排队');
assert.equal(afterSkip.newLogEntries.length, 0, '错题流水答错时已记，不重复记');
assert.notEqual(s1.recentOverflowQueue[0]?.id, q.id, '跳过后必须换到下一题，不卡人');
// 还没作答就跳过：照旧排到队尾，不算错
const plain = (await settle({ ...mastery0, recentOverflowQueue: qs }, { skipped: true })).nextMasteryState;
assert.equal(plain.recentOverflowQueue.at(-1).id, q.id);
assert.equal(plain.due48hQueue.length, 0);

// ── 3. 跨日复查 ──
const due = s1.due48hQueue[0];
assert.equal(due.promptEl, q.followUp.promptEl);
assert.equal(due.explanation.stepByStepZh, q.followUp.explanationZh);
assert.equal(due.followUp.promptEl, q.promptEl);
assert.equal(due.followUp.expectedAnswer, q.expectedAnswer);
const legacy = { ...q, id: `ret48h_${q.id}_2026-12-24`, sourceKind: 'due_48h', is48hCheck: true, dueDate: T, ...q.followUp, followUp: q.followUp };
const legacyMg = { ...legacy, id: 'ret48h_mg_gr_119_2026-12-24', bookId: 'g4-glossa-a' };
const loaded = await A.loadOrTopUpMasteryQueue({
  scene: 'g3_graduation', todayStr: T, sharedState: { adaptive_mastery_state: { ...mastery0, due48hQueue: [legacy, legacyMg] } },
});
for (const x of loaded.activeQueue.filter((z) => z.is48hCheck)) assert.notEqual(x.promptEl, x.followUp.promptEl);
assert.equal(loaded.activeQueue.find((x) => x.id === legacy.id).followUp.promptEl, q.promptEl);

// ── 4. 例句译文 / 判断题 ──
const note = { example_greek: 'σαν χιόνι κάτασπρες.', example_chinese: '课本里写的是 κάτασπρες，是形容词' };
assert.equal(A.hasRealExampleTranslation(note), false);
assert.equal(A.hasRealExampleTranslation({ example_greek: 'του κάνουμε το τραπέζι', example_chinese: '超地道的希腊生活短语', source: 'student_school' }), false);
assert.equal(A.hasRealExampleTranslation({ example_greek: 'Η γάτα κοιμάται.', example_chinese: '猫在睡觉。' }), true);
const same = (a, b) => a.slice(0, 1) === b.slice(0, 1);
assert.equal(A.pickTfDistractor('苹果', [], 7, same), null, '只剩一题时不许硬造错误选项');
assert.equal(A.pickTfDistractor('苹果', ['苹果', '苹果树'], 7, same), null);
assert.equal(A.pickTfDistractor('苹果', ['苹果', '书包'], 0, same), '书包');

// ── 5. AI 白名单 ──
const app = fs.readFileSync(path.join(fe, 'src/pages/student/StudentApp.tsx'), 'utf8');
assert.ok(!/persistAcceptedAlternative\(|saveSharedState\(\{\s*alternative_translations/.test(app), '学生端不许自动写白名单');

// ── 6. AI 没回应 ≠ 答错 ──
const raw = (qType, expectedAnswer, userAnswer) => A.gradeMasteryAnswer({ qType, expectedAnswer, userAnswer, promptEl: 'x', promptZh: 'x' });
assert.deepEqual(await raw('short_zh', '极好的状态', '处于特别棒的样子'), { ok: false, aiUnavailable: true });
assert.deepEqual(await raw('short_el', 'κινηματογράφος', 'σινεμά'), { ok: false, aiUnavailable: true });
const offlineFetch = globalThis.fetch;
globalThis.fetch = async () => ({ ok: true, json: async () => ({ equivalent: false, reasonZh: '意思不同' }) });
assert.deepEqual(await raw('short_zh', '漫画', '动画'), { ok: false }, 'AI 明确判错时照常算错');
globalThis.fetch = offlineFetch;
for (const [f, n] of [['pages/student/StudentApp.tsx', 3], ['components/HolidayBlock1Panel.tsx', 4], ['components/HolidayBlock3Panels.tsx', 3], ['components/AdaptiveMasteryArena.tsx', 1], ['components/RemedyCoach.tsx', 1], ['components/G4GlossaWarmupPanel.tsx', 1]]) {
  const src = fs.readFileSync(path.join(fe, 'src', f), 'utf8');
  assert.equal(src.split('AI_NO_RESPONSE_MSG').length - 2, n, `${f} 每个 AI 判卷口都要接「没回应不算错」`);
}

// ── 7. 正确率奖 ──
const mk = (ok, total) => Array.from({ length: total }, (_, i) => ({ d: T, m: ['quiz', 'tf', 'matching', 'spelling'][i % 4], q: `w${i}`, ok: i < ok, ms: 1, t: i }));
const gold = (log, done, rewards = {}) => A.evaluateGoldSaintXpIncrement(T, { score: 4192, answer_log: log }, rewards, done);
assert.equal(gold(mk(65, 65), false).newlyEarnedXp, 0, '做到一半全对也先不发');
const fin = gold(mk(230, 290), true).nextDailyRewardsAwarded; // 79%
assert.ok(!fin[`gs_b80_${T}`] && !fin[`gs_b88_${T}`]);
const good = gold(mk(260, 290), true).nextDailyRewardsAwarded; // 90%
assert.ok(good[`gs_b80_${T}`] && good[`gs_b88_${T}`]);
assert.equal(gold(mk(260, 290), true, good).newlyEarnedXp, 0, '不许重复发');

// ── 8. 领先页数 ──
const g4 = A.getAllIndexedSections({ grade: 4, subject: 'glossa' });
const farSec = g4.find((s) => s.tbBookId === 'g4-glossa-b');
const lead = (secs, school) => A.computeG4FrontierLeadSummary({}, { ...mastery0, tieredSections: Object.fromEntries(secs.map((s) => [s.sectionId, { stage: 'graduated' }])) }, T, school, { bookId: 'g4-math', latestPage: 51 }).glossaLeadLabel;
assert.ok(lead([g4[0], farSec], { bookId: 'g4-glossa-a', latestPage: 82 }).startsWith(`领先学校 ${96 + farSec.tbTo - 82} 页`));
assert.match(lead([g4[0]], { bookId: 'g4-glossa-a', latestPage: 82 }), /^离学校还差 \d+ 页/);
assert.match(lead([], { bookId: 'g4-glossa-a', latestPage: 82 }), /还没学完第一节/);

// ── 9. 题库加载 ──
const calls = [];
globalThis.fetch = async (_u, o) => { calls.push(o.cache); throw new Error('offline'); };
assert.equal(await A.loadStaticWorkbookBank('g4-istoria-wb'), null);
assert.deepEqual(calls, ['no-cache', 'force-cache']);
globalThis.fetch = offlineFetch;
await new Promise((r) => setTimeout(r));
assert.ok(await A.loadStaticWorkbookBank('g4-istoria-wb'), '断网失败后，恢复网络要能重新加载');

// ── 10. 历史、三年级语文与四年级语文 Β册选择题：不能靠「选最长 / 第二长 / 最短」蒙对 ──
for (const book of ['g3-istoria-wb', 'g4-istoria-wb', 'g3-glossa-wb-a', 'g3-glossa-wb-b', 'g4-glossa-wb-b']) {
  const qs = JSON.parse(fs.readFileSync(path.join(bankDir, `${book}.json`), 'utf8')).questions;
  for (const [role, faces] of [['主干', qs], ['追问', qs.map((q) => q.followUp)]]) {
    const n = { longest: 0, second: 0, shortest: 0 };
    const choice = faces.filter((f) => f.qType === 'choice');
    for (const f of choice) {
      const len = f.options.map((o) => o.trim().length);
      const c = len[f.answerIndex];
      const others = len.filter((_, i) => i !== f.answerIndex);
      if (c > Math.max(...others)) n.longest++;
      if (c < Math.min(...others)) n.shortest++;
      if (others.filter((x) => x > c).length === 1) n.second++;
    }
    for (const [k, max] of [['longest', 0.3], ['second', 0.4], ['shortest', 0.3]]) {
      assert.ok(n[k] / choice.length <= max, `${book} ${role}：正确项 ${k} 占 ${(100 * n[k] / choice.length).toFixed(1)}%，超过 ${max * 100}%，孩子能靠长短蒙对`);
    }
  }
}

console.log(`✅ 防作弊与判题回归全部通过（${faces} 题面，数学误放 0，遗留自检 ${selfFail.length}）`);
process.exit(0);
