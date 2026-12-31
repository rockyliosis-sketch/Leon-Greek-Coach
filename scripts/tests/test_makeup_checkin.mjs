#!/usr/bin/env node
/**
 * 补卡与请假审批功能回归测试（打包并直接运行线上同一份 TS 源码）：
 * 1) 12/26–12/27 童军活动两天补卡完整流程：孩子申请 -> 未审批不生效 -> 家长同意 -> 12/28 连胜/Combo/黄金精准连胜全部无缝保住且不白发积分
 * 2) 防作弊：0 天真实打卡 + 5 天补卡不虚增连胜、不抬高 Combo 倍率；孩子不能覆写已同意日期或提交未来日期
 * 3) 撤回、驳回、撤销、家长直接补卡、候选日期生成
 * 4) 周报对补卡日标注「补卡保连胜」
 * 5) StudentApp 统一调用 getFullScoreComboInfo（不留重复循环）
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

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'leon-makeup-'));
const entry = path.join(outDir, 'entry.ts');
const lib = (f) => JSON.stringify(path.join(fe, 'src/lib', f));
fs.writeFileSync(
  entry,
  ['makeupCheckIn', 'dailyMissionHelpers', 'goldSaintSanctuary', 'weeklyReportEngine', 'optionalBlocks']
    .map((f) => `export * from ${lib(f)};`)
    .join('\n')
);
const bundle = await rolldown({ input: entry, platform: 'node', logLevel: 'silent' });
const out = path.join(outDir, 'out.cjs');
await bundle.write({ file: out, format: 'cjs' });
await bundle.close();

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const M = require(out);

const makeDoneMission = (date) => ({
  date,
  hasTutorClass: false,
  lightPreviewMode: false,
  vocabChecks: { morning: true, afternoon: true, night: true },
  vocabTimers: {
    morning: { elapsedSec: 600, runningSinceMs: null },
    afternoon: { elapsedSec: 600, runningSinceMs: null },
    night: { elapsedSec: 600, runningSinceMs: null },
  },
  historyLog: { listened: true, episodesCount: 1, episodeNote: 'ep1' },
  reportExportedAt: `${date}T20:00:00.000Z`,
  blocks: {
    block_school: { status: 'done', currentStep: 3, elapsedSec: 2400 },
    block_drills: { status: 'done', currentStep: 3, elapsedSec: 2400 },
    block_preview: { status: 'done', currentStep: 3, elapsedSec: 2400 },
  },
});

// 构造 2026-12-16 .. 2026-12-25 连续 10 天满分 + 通关 + 黄金 80% 精准
const missions = {};
const rewards = {};
for (let day = 16; day <= 25; day++) {
  const d = `2026-12-${String(day).padStart(2, '0')}`;
  missions[d] = makeDoneMission(d);
  rewards[`${d}:drills`] = true;
  rewards[`${d}:history`] = true;
  rewards[`${d}:vocab_3x`] = true;
  rewards[`${d}:vocab_30m`] = true;
  rewards[`${d}:blocks_120m`] = true;
  rewards[`${d}:report_png`] = true;
  rewards[`${d}:full_20`] = true;
  rewards[`${d}:combo_bonus`] = true;
  rewards[`gs_b80_${d}`] = true;
}

// 1) 无补卡时，12-26、12-27 参加童军未做题 → 12-28 全部断连
assert.equal(M.calculateMissionStreak(missions, '2026-12-28'), 0, '未补卡时 12-28 连续通关应断连');
assert.equal(M.getFullScoreComboInfo(rewards, '2026-12-28').comboDay, 1, '未补卡时 12-28 Combo 应重置到第 1 天');
assert.equal(M.getFullScoreComboInfo(rewards, '2026-12-28').multiplier, 1.0);

// 2) Leon 在 12-27 提交 12-26、12-27 两天补卡申请（待审批状态）
const childReq = M.buildChildMakeupRequestPatch({
  dates: ['2026-12-26', '2026-12-27'],
  reason: '童军两天一夜活动',
  existing: {},
  todayStr: '2026-12-27',
  nowIso: '2026-12-27T18:00:00.000Z',
});
assert.equal(childReq.error, undefined);
assert.deepEqual(Object.keys(childReq.patch).sort(), ['2026-12-26', '2026-12-27']);
assert.equal(childReq.patch['2026-12-26'].status, 'pending');
assert.equal(childReq.patch['2026-12-27'].status, 'pending');

const pendingMap = { ...childReq.patch };
assert.equal(M.getPendingMakeupRequests(pendingMap).length, 2);
// 家长未同意前，仍不保连胜、不保 Combo
assert.equal(M.calculateMissionStreak(missions, '2026-12-28', pendingMap), 0, '待审批状态不能提前保连胜');
assert.equal(M.getFullScoreComboInfo(rewards, '2026-12-28', pendingMap).comboDay, 1, '待审批状态不能提前保 Combo');

// 3) 家长在后台一键同意 12-26、12-27
const approvePatch = M.buildParentReviewPatch({
  entries: M.getPendingMakeupRequests(pendingMap),
  decision: 'approved',
  parentNote: '童军营加油！',
  nowIso: '2026-12-27T19:00:00.000Z',
});
const approvedMap = { ...pendingMap, ...approvePatch };
assert.equal(M.getPendingMakeupRequests(approvedMap).length, 0);
assert.ok(M.isMakeupApproved(approvedMap, '2026-12-26'));
assert.ok(M.isMakeupApproved(approvedMap, '2026-12-27'));

// 12-27 当天查看：连胜保持 10 天（不虚增），Combo 保持 11 天 / 2.0x，但 12-26 / 12-27 当天 0 分
assert.equal(M.calculateMissionStreak(missions, '2026-12-27', approvedMap), 10);
const dec27EmptyEval = M.evaluateDailyXpRewards({
  todayStr: '2026-12-27',
  mission: M.createDefaultMissionRecord('2026-12-27'),
  completedModules: [],
  dailyRewardsAwarded: rewards,
  blockIds: ['block_school', 'block_drills', 'block_preview'],
  targetBlockTotalSec: 7200,
  makeupRequests: approvedMap,
});
assert.equal(dec27EmptyEval.newlyEarnedXp, 0, '补卡日未做题不发放任何积分');
assert.equal(dec27EmptyEval.breakdown.earnedToday, 0);
assert.equal(dec27EmptyEval.breakdown.fullScoreReached, false);
assert.equal(dec27EmptyEval.breakdown.comboDay, 11, '12-27 展示 Combo 保持第 11 天 2.0x');
assert.equal(dec27EmptyEval.breakdown.comboMultiplier, 2.0);

// 12-28 回归学习前：连胜 10 天、Combo 维持 2.0x (40 XP)
assert.equal(M.calculateMissionStreak(missions, '2026-12-28', approvedMap), 10);
const dec28Combo = M.getFullScoreComboInfo(rewards, '2026-12-28', approvedMap);
assert.equal(dec28Combo.priorFullScoreStreak, 10, '补卡两天顺延衔接但不虚增前序满分天数');
assert.equal(dec28Combo.comboDay, 11);
assert.equal(dec28Combo.multiplier, 2.0);
assert.equal(dec28Combo.comboBonusXp, 20);
assert.equal(dec28Combo.maxDailyWithCombo, 40);

// 12-28 回归学习并完成满分：自动获得 20 基础 + 20 Combo = 40 XP，连胜自然变为 11 天
const missionsWith28 = { ...missions, '2026-12-28': makeDoneMission('2026-12-28') };
const dec28Eval = M.evaluateDailyXpRewards({
  todayStr: '2026-12-28',
  mission: missionsWith28['2026-12-28'],
  completedModules: [...M.CORE_DRILL_MODULES],
  dailyRewardsAwarded: rewards,
  blockIds: ['block_school', 'block_drills', 'block_preview'],
  targetBlockTotalSec: 7200,
  makeupRequests: approvedMap,
});
assert.equal(dec28Eval.newlyEarnedXp, 40, '12-28 正常满分拿到 20+20=40 XP（2.0x Combo 不断连）');
assert.equal(dec28Eval.breakdown.fullScoreReached, true);
assert.equal(M.calculateMissionStreak(missionsWith28, '2026-12-28', approvedMap), 11);

// 3b) 英语单词必做：没背完不发「3 次背单词」的 4 分，也拿不到满分；背完就发；必做日之前不受影响
const evalWords = (d, englishWordsDone) => M.evaluateDailyXpRewards({
  todayStr: d, mission: { ...makeDoneMission(d), blocks: { ...makeDoneMission(d).blocks, ...(d >= M.ENGLISH_REQUIRED_FROM ? { block_english: { status: 'done', currentStep: 0, elapsedSec: 1500 } } : {}) } }, completedModules: [...M.CORE_DRILL_MODULES], dailyRewardsAwarded: {},
  blockIds: ['block_school', 'block_drills', 'block_preview'], targetBlockTotalSec: 7200, englishWordsDone,
});
assert.equal(evalWords(M.ENGLISH_REQUIRED_FROM, true).newlyEarnedXp, 20);
assert.equal(evalWords(M.ENGLISH_REQUIRED_FROM, false).nextDailyRewardsAwarded[`${M.ENGLISH_REQUIRED_FROM}:vocab_3x`], undefined);
assert.equal(evalWords(M.ENGLISH_REQUIRED_FROM, false).breakdown.fullScoreReached, false);
assert.equal(evalWords(M.addDaysStr(M.ENGLISH_REQUIRED_FROM, -1), false).newlyEarnedXp, 20, '必做日之前不能受影响');

// 4) 黄金十二宫 C 轨 80% 精准连胜也跨过 12-26、12-27 无缝衔接
const gsStateBase = {
  score: 4000,
  daily_rewards_awarded: rewards,
  daily_missions: missions,
  answer_log: [],
  makeup_requests: approvedMap,
  gold_saint_sanctuary: {
    claimedPalaces: [1],
    items: { hourglass: 10, shield: 1, flame: 0 },
    shieldedPartsByDate: {},
    flameSavedDates: [],
  },
};
const gsBefore28 = M.evaluateGoldSaintDailySummary('2026-12-28', gsStateBase);
assert.equal(gsBefore28.precisionStreakDays, 10, '黄金 80% 精准连胜跨过补卡两天保持 10 天');

const gsWithoutMakeup = M.evaluateGoldSaintDailySummary('2026-12-28', {
  ...gsStateBase,
  makeup_requests: {},
});
assert.equal(gsWithoutMakeup.precisionStreakDays, 0, '没有补卡时黄金 80% 精准连胜应归零');

// 12-28 做到 30 题全对（>=80%）后，精准连胜升为 11 天
const dec28Logs = Array.from({ length: 30 }, (_, i) => ({
  d: '2026-12-28',
  m: i < 10 ? 'quiz' : i < 20 ? 'spelling' : 'grzh',
  q: `q_${i}`,
  ok: true,
  h: false,
  ms: 3000,
}));
const gsAfter28 = M.evaluateGoldSaintDailySummary('2026-12-28', {
  ...gsStateBase,
  answer_log: dec28Logs,
});
assert.equal(gsAfter28.precisionStreakDays, 11, '12-28 达标后黄金精准连胜自然变为 11 天');

// 5) 防刷连胜 / 防作弊边界测试
const fiveMakeupOnly = M.buildParentDirectGrantPatch({
  dates: ['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'],
  reason: '外出旅行',
  todayStr: '2026-12-27',
}).patch;
assert.equal(M.calculateMissionStreak({}, '2026-12-28', fiveMakeupOnly), 0, '纯补卡不能刷出连胜天数');
assert.equal(M.getFullScoreComboInfo({}, '2026-12-28', fiveMakeupOnly).comboDay, 1, '纯补卡不能抬高 Combo 倍率');
assert.equal(
  M.evaluateGoldSaintDailySummary('2026-12-28', {
    ...gsStateBase,
    daily_rewards_awarded: {},
    makeup_requests: fiveMakeupOnly,
  }).precisionStreakDays,
  0,
  '纯补卡不能刷出黄金精准连胜'
);

// 孩子不能把已批准的日期覆盖回 pending，不能提交未来日期或空原因
const reApplyApproved = M.buildChildMakeupRequestPatch({
  dates: ['2026-12-26'],
  reason: '重复提交',
  existing: approvedMap,
  todayStr: '2026-12-27',
});
assert.ok(reApplyApproved.error, '已批准日期拒绝重复提交覆盖');
const futureReq = M.buildChildMakeupRequestPatch({
  dates: ['2026-12-29'],
  reason: '提前请假',
  existing: {},
  todayStr: '2026-12-27',
});
assert.ok(futureReq.error, '未来日期不可补卡');
const emptyReasonReq = M.buildChildMakeupRequestPatch({
  dates: ['2026-12-26'],
  reason: '   ',
  existing: {},
  todayStr: '2026-12-27',
});
assert.ok(emptyReasonReq.error, '空原因不可提交');

// 孩子撤回待审批申请后，日期重新可选
const withdrawPatch = M.buildChildWithdrawPatch(pendingMap['2026-12-26']);
const afterWithdraw = { ...pendingMap, ...withdrawPatch };
assert.equal(afterWithdraw['2026-12-26'].status, 'withdrawn');
const candAfterWithdraw = M.buildMakeupCandidateDays({
  todayStr: '2026-12-27',
  lookbackDays: 7,
  dailyMissions: missions,
  dailyRewardsAwarded: rewards,
  makeupRequests: afterWithdraw,
  isFullScoreFn: M.isFullScoreDay,
});
assert.equal(candAfterWithdraw.find((c) => c.date === '2026-12-26')?.canChildSelect, true, '撤回后可重选');
assert.equal(candAfterWithdraw.find((c) => c.date === '2026-12-27')?.canChildSelect, false, '待审批中不可重选');
assert.equal(candAfterWithdraw.find((c) => c.date === '2026-12-25')?.canChildSelect, false, '已满分日无需补卡');

// 家长撤销已同意补卡后立即失效
const revokePatch = M.buildParentReviewPatch({
  entries: [approvedMap['2026-12-26']],
  decision: 'rejected',
  parentNote: '家长撤销补卡',
});
const afterRevoke = { ...approvedMap, ...revokePatch };
assert.equal(M.calculateMissionStreak(missions, '2026-12-28', afterRevoke), 0, '撤销 12-26 后连胜断开');

// 6) 周报每日明细自动标出补卡保连胜
const weekly = M.computeWeeklyDiagnosticReport({
  sharedState: {
    unit_study_dates: {},
    custom_vocab: [],
    score: 2000,
    completed_date_modules: {},
    daily_rewards_awarded: rewards,
    daily_missions: missions,
    makeup_requests: approvedMap,
  },
  answerLog: [],
  weekStartDate: '2026-12-21',
});
const dec26Row = weekly.dailyRows.find((r) => r.date === '2026-12-26');
const dec27Row = weekly.dailyRows.find((r) => r.date === '2026-12-27');
assert.ok(dec26Row?.modeLabel.includes('补卡保连胜'), `周报应标出 12-26 补卡状态，实际: ${dec26Row?.modeLabel}`);
assert.ok(dec27Row?.modeLabel.includes('童军两天一夜活动'), `周报应附带补卡原因，实际: ${dec27Row?.modeLabel}`);

// 7) StudentApp 统一调用 getFullScoreComboInfo(baseRewards, dateStr, serverState.makeup_requests)
const studentSrc = fs.readFileSync(path.join(fe, 'src/pages/student/StudentApp.tsx'), 'utf8');
assert.ok(
  studentSrc.includes('getFullScoreComboInfo(baseRewards, dateStr, serverState.makeup_requests)'),
  'StudentApp 必须统一调用 getFullScoreComboInfo 并传入 serverState.makeup_requests'
);

// 8) Firestore REST PATCH 兜底编码：带连字符的日期必须用反引号包裹，防止覆写其它日期
const restPayload = M.buildMakeupRestPatchPayload({
  '2026-12-28': {
    date: '2026-12-28',
    reason: '童军活动',
    status: 'pending',
    requestedAt: '2026-12-28T10:00:00.000Z',
    requestedBy: 'child',
  },
});
assert.deepEqual(restPayload.fieldPaths, ['makeup_requests.`2026-12-28`']);
assert.equal(
  restPayload.body.fields.makeup_requests.mapValue.fields['2026-12-28'].mapValue.fields.reason.stringValue,
  '童军活动'
);
assert.equal(
  restPayload.body.fields.makeup_requests.mapValue.fields['2026-12-28'].mapValue.fields.status.stringValue,
  'pending'
);

// 9) 家长后台 6 个分类标签页严格隔离，不再把超长日报堆在所有标签页上方
const adminSrc = fs.readFileSync(path.join(fe, 'src/pages/admin/AdminDashboard.tsx'), 'utf8');
assert.ok(adminSrc.includes("activeTab === 'overview' && renderOverviewTab()"), '今日概览与日报应仅在 overview 标签显示');
assert.ok(adminSrc.includes("activeTab === 'makeup' &&"), '补卡与请假审批应独占 makeup 标签');
assert.ok(adminSrc.includes("activeTab === 'weekly' &&"), '每周学情诊断报告应独占 weekly 标签');
assert.ok(adminSrc.includes('saveMakeupRequestsPatch'), '家长后台补卡审批应走带超时与兜底的 saveMakeupRequestsPatch');

// 10) 区块四不能顶替前三个区块
assert.equal(
  M.calculateMissionStreak(
    {
      '2026-12-30': {
        ...makeDoneMission('2026-12-30'),
        blocks: {
          block_school: { status: 'done', currentStep: 3, elapsedSec: 2400 },
          block_english: { status: 'done', currentStep: 1, elapsedSec: 1200 },
        },
      },
    },
    '2026-12-30'
  ),
  0,
  '只有 block_school 和 block_english 完成时，连胜应为 0'
);
assert.equal(
  M.calculateMissionStreak(
    {
      '2026-12-30': {
        ...makeDoneMission('2026-12-30'),
        blocks: {
          block_school: { status: 'done', currentStep: 3, elapsedSec: 2400 },
          block_web: { status: 'done', currentStep: 3, elapsedSec: 2400 },
        },
      },
    },
    '2026-12-30'
  ),
  1,
  '必做以前，完成 block_school 和 block_web 两个区块，连胜应为 1'
);

// 11) 区块四每天必做（家长 2026-12-31 定）：生效后没做英语，不发区块 10 分、当天不算通关；以前的日子不变
{
  const day = M.ENGLISH_REQUIRED_FROM;
  const before = M.shiftDateStr(day, -1);
  const withEnglish = (d, status) => {
    const m = makeDoneMission(d);
    return { ...m, blocks: { ...m.blocks, block_english: { status, currentStep: 0, elapsedSec: 1500 } } };
  };
  const got = (d, mission) => {
    const r = M.evaluateDailyXpRewards({
      todayStr: d, mission, completedModules: [], dailyRewardsAwarded: {},
      blockIds: ['block_school', 'block_drills', 'block_preview'], targetBlockTotalSec: 7200, englishWordsDone: true,
    });
    return Boolean(r.nextDailyRewardsAwarded[`${d}:blocks_120m`]);
  };
  assert.equal(got(before, makeDoneMission(before)), true, '必做以前没做英语也要照发');
  assert.equal(got(day, makeDoneMission(day)), false, '必做以后没做英语不能发区块 10 分');
  assert.equal(got(day, withEnglish(day, 'in_progress')), false, '英语做了一半不能发区块 10 分');
  assert.equal(got(day, withEnglish(day, 'done')), true, '英语做完要发区块 10 分');
  // 英语的时间不能拿来凑前三个区块的 120 分钟
  const short = withEnglish(day, 'done');
  short.blocks.block_school = { ...short.blocks.block_school, elapsedSec: 600 };
  assert.equal(got(day, short), false, '英语的时间混进了三大区块');
  const past = { [before]: makeDoneMission(before) };
  assert.equal(M.calculateMissionStreak({ ...past, [day]: makeDoneMission(day) }, M.shiftDateStr(day, 1)), 0, '昨天没做英语，连胜要断');
  assert.equal(M.calculateMissionStreak({ ...past, [day]: withEnglish(day, 'done') }, M.shiftDateStr(day, 1)), 2, '昨天做完英语，连胜接上');
  const cand = (m) => M.buildMakeupCandidateDays({ todayStr: day, lookbackDays: 1, dailyMissions: { [day]: m }, isFullScoreFn: () => false })[0].isMissionDone;
  assert.deepEqual([cand(makeDoneMission(day)), cand(withEnglish(day, 'done'))], [false, true], '补卡页的通关判断和连胜不一致');
}

fs.rmSync(outDir, { recursive: true, force: true });
console.log('补卡与请假审批全部断言通过（连胜/Combo/黄金精准连胜/防作弊/周报/REST兜底/后台分类隔离）');
