#!/usr/bin/env node
/**
 * 专项回归测试：2026-12-29 每日任务/闯关进度防刷新蒸发护栏 + Firestore REST 直连兜底 + 模块通关非阻塞提示
 * 直接通过 rolldown 打包运行真实 TypeScript 生产代码：
 *   - frontend/src/lib/missionRecovery.ts
 * 同时校验 frontend/src/dbService.ts 与 frontend/src/pages/student/StudentApp.tsx 的防卡死与防洗白不变量。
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

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'leon-mission-recovery-'));
const entry = path.join(outDir, 'entry.ts');
fs.writeFileSync(
  entry,
  `export * from ${JSON.stringify(path.join(fe, 'src/lib/missionRecovery.ts'))};\n`
);
const bundle = await rolldown({ input: entry, platform: 'node', logLevel: 'silent' });
const outFile = path.join(outDir, 'out.cjs');
await bundle.write({ file: outFile, format: 'cjs' });
await bundle.close();

const M = require(outFile);

// ============================================================================
// Part 1: mergeTimerSessions
// ============================================================================
{
  const merged = M.mergeTimerSessions(
    [
      { startMs: 2000, endMs: 3000 },
      { startMs: 1000, endMs: 1500 },
    ],
    [
      { startMs: 1000, endMs: 1800 }, // 同一段但更长
      { startMs: 4000, endMs: 5000 },
      { startMs: 6000, endMs: 5500 }, // 无效倒置段应过滤
    ]
  );
  assert.deepEqual(merged, [
    { startMs: 1000, endMs: 1800 },
    { startMs: 2000, endMs: 3000 },
    { startMs: 4000, endMs: 5000 },
  ]);
  assert.equal(M.mergeTimerSessions([], []), undefined);
}

// ============================================================================
// Part 2: mergeBlockStateMonotonic & mergeDailyMissionMonotonic（1:1 复现 2026-12-29 故障）
// ============================================================================
{
  const staleCloud20261229 = {
    date: '2026-12-29',
    hasTutorClass: false,
    lightPreviewMode: false,
    vocabChecks: { morning: true, afternoon: false, night: false },
    vocabTimers: {
      morning: { elapsedSec: 603, runningSinceMs: null, completed: true, sessions: [{ startMs: 100, endMs: 703 }] },
      afternoon: { elapsedSec: 0, runningSinceMs: null, completed: false },
      night: { elapsedSec: 0, runningSinceMs: null, completed: false },
    },
    blocks: {
      block_school: {
        status: 'in_progress',
        currentStep: 0,
        elapsedSec: 410,
        runningSinceMs: null,
        extraMinutes: 0,
        sessions: [{ startMs: 1000, endMs: 1410 }],
      },
    },
  };

  const localUnsynced20261229 = {
    date: '2026-12-29',
    hasTutorClass: false,
    lightPreviewMode: false,
    vocabChecks: { morning: true, afternoon: true, night: false },
    vocabTimers: {
      morning: { elapsedSec: 603, runningSinceMs: null, completed: true, sessions: [{ startMs: 100, endMs: 703 }] },
      afternoon: { elapsedSec: 610, runningSinceMs: null, completed: true, sessions: [{ startMs: 5000, endMs: 5610 }] },
      night: { elapsedSec: 0, runningSinceMs: null, completed: false },
    },
    checkedItems: { block_school_0_0: true, block_web_0_0: true },
    blocks: {
      block_school: {
        status: 'done',
        currentStep: 2,
        elapsedSec: 2400,
        runningSinceMs: null,
        extraMinutes: 0,
        completedAt: '2026-12-29T07:32:47.000Z',
        sessions: [
          { startMs: 1000, endMs: 1410 },
          { startMs: 1500, endMs: 3490 },
        ],
      },
      block_web: {
        status: 'in_progress',
        currentStep: 0,
        elapsedSec: 3383,
        runningSinceMs: null,
        extraMinutes: 0,
        sessions: [{ startMs: 9000, endMs: 12383 }],
      },
    },
  };

  const merged = M.mergeDailyMissionMonotonic(staleCloud20261229, localUnsynced20261229);
  assert.equal(merged.blocks.block_school.status, 'done', '已完成区块一绝不被旧云端快照回滚为 in_progress');
  assert.equal(merged.blocks.block_school.elapsedSec, 2400);
  assert.equal(merged.blocks.block_school.currentStep, 2);
  assert.equal(merged.blocks.block_school.runningSinceMs, null);
  assert.equal(merged.blocks.block_school.completedAt, '2026-12-29T07:32:47.000Z');
  assert.equal(merged.blocks.block_school.sessions.length, 2);

  assert.equal(merged.blocks.block_web.status, 'in_progress', '本地已做 56 分钟的区块二绝不被旧快照抹除');
  assert.equal(merged.blocks.block_web.elapsedSec, 3383);
  assert.equal(merged.blocks.block_web.sessions.length, 1);

  assert.equal(merged.vocabChecks.morning, true);
  assert.equal(merged.vocabChecks.afternoon, true);
  assert.equal(merged.vocabTimers.afternoon.elapsedSec, 610);
  assert.equal(merged.checkedItems.block_school_0_0, true);
  assert.equal(merged.checkedItems.block_web_0_0, true);
}

// 断网时点了暂停：云端旧记录还写着「在跑」，合并后不能又跑起来（背单词、旧笔记）
{
  const t = (runningSinceMs, elapsedSec) => ({ elapsedSec, runningSinceMs, completed: false });
  const rec = (x) => ({ date: '2026-12-30', blocks: {}, vocabChecks: {}, vocabTimers: { morning: x, afternoon: t(null, 0), night: t(null, 0) }, oldNotesTimer: x });
  const merged = M.mergeDailyMissionMonotonic(rec(t(1000, 0)), rec(t(null, 60)));
  assert.equal(merged.vocabTimers.morning.runningSinceMs, null, '背单词暂停后不能又跑起来');
  assert.equal(merged.vocabTimers.morning.elapsedSec, 60);
  assert.equal(merged.oldNotesTimer.runningSinceMs, null, '旧笔记暂停后不能又跑起来');
}

// 反向场景：若另一台设备云端进度领先，同样保留更大值，绝不倒退
{
  const remoteAhead = {
    status: 'done',
    currentStep: 3,
    elapsedSec: 2600,
    runningSinceMs: null,
    extraMinutes: 5,
    completedAt: '2026-12-29T08:00:00.000Z',
  };
  const localBehind = {
    status: 'in_progress',
    currentStep: 1,
    elapsedSec: 1200,
    runningSinceMs: 999999,
    extraMinutes: 0,
  };
  const merged = M.mergeBlockStateMonotonic(remoteAhead, localBehind);
  assert.equal(merged.status, 'done');
  assert.equal(merged.currentStep, 3);
  assert.equal(merged.elapsedSec, 2600);
  assert.equal(merged.extraMinutes, 5);
  assert.equal(merged.runningSinceMs, null, '已完成区块绝不能保留 runningSinceMs');
  assert.equal(merged.completedAt, '2026-12-29T08:00:00.000Z');
}

// ============================================================================
// Part 3: buildSharedStateRestPatchPayload — 点路径反引号转义与嵌套 mapValue 编码
// ============================================================================
{
  const { fieldPaths, body } = M.buildSharedStateRestPatchPayload({
    'daily_missions.2026-12-29': { date: '2026-12-29', blocks: { block_school: { status: 'done', elapsedSec: 2400 } } },
    'practice_progress.2026-12-29.spelling': { index: 40, doneIds: ['1', '2'] },
    completed_date_modules: { '2026-12-29': ['spelling'] },
    ignored_undef: undefined,
  });

  assert.deepEqual(fieldPaths, [
    'daily_missions.`2026-12-29`',
    'practice_progress.`2026-12-29`.spelling',
    'completed_date_modules',
  ]);
  assert.equal(
    body.fields.daily_missions.mapValue.fields['2026-12-29'].mapValue.fields.date.stringValue,
    '2026-12-29'
  );
  assert.equal(
    body.fields.daily_missions.mapValue.fields['2026-12-29'].mapValue.fields.blocks.mapValue.fields.block_school.mapValue.fields.elapsedSec.integerValue,
    '2400'
  );
  assert.equal(
    body.fields.practice_progress.mapValue.fields['2026-12-29'].mapValue.fields.spelling.mapValue.fields.index.integerValue,
    '40'
  );
  assert.equal(
    body.fields.completed_date_modules.mapValue.fields['2026-12-29'].arrayValue.values[0].stringValue,
    'spelling'
  );
  assert.equal('ignored_undef' in body.fields, false);
}

// ============================================================================
// Part 4: 架构不变量守卫（dbService.ts & StudentApp.tsx）
// ============================================================================
{
  const dbSrc = fs.readFileSync(path.join(fe, 'src/dbService.ts'), 'utf8');
  assert.ok(dbSrc.includes('leon_dirty_mission_dates'), 'dbService 必须持久化未落云任务日期清单');
  assert.ok(dbSrc.includes("track('adaptive_mastery_state'"), '闯关进度必须经过待存清单，写入成功才划掉');
  assert.ok(dbSrc.includes('hasPendingWrites'), '本机回声不能当成云端已确认');
  assert.ok(dbSrc.includes('FIRESTORE_MISSION_TX_TIMEOUT'), 'mutateMissionTimersAtomic 事务必须带超时保护，绝不允许无限挂起死锁队列');
  assert.ok(dbSrc.includes('updateDocWithRestFallback'), 'shared_state 写入必须走超时+REST 直连兜底');
  assert.ok(dbSrc.includes('setDocWithRestFallback'), 'model_gym_mastery / user_feedback 写入必须走超时+REST 直连兜底');
  assert.ok(dbSrc.includes('MIRROR_SET_TIMEOUT'), 'missions_YYYY_MM 归档镜像必须带超时与 REST PATCH 兜底');
  assert.ok(
    dbSrc.includes('if (remaining.length === 0) {\n          clearMissionDateDirty(dateStr);'),
    '只有当某日排队的任务变更全部落云后，才允许清除 dirty 标记'
  );

  const appSrc = fs.readFileSync(path.join(fe, 'src/pages/student/StudentApp.tsx'), 'utf8');
  const hgcStart = appSrc.indexOf('const handleGameComplete =');
  const fmcEnd = appSrc.indexOf('const renderModuleBadge =', hgcStart);
  assert.ok(hgcStart > 0 && fmcEnd > hgcStart, '应能定位 handleGameComplete 与 finalizeModuleCompletion');
  const completionBlock = appSrc.slice(hgcStart, fmcEnd);
  assert.equal(
    /\balert\s*\(/.test(completionBlock),
    false,
    'handleGameComplete / finalizeModuleCompletion 不许再使用阻塞式 window.alert，防止 Safari 拦截或卡顿导致「点提交完成没反应」'
  );
  assert.ok(
    completionBlock.includes("setActiveModule('dashboard')"),
    '通关后必须立刻返回主页'
  );
  assert.ok(
    completionBlock.includes('showFeedbackToast('),
    '通关与欠题提醒应通过非阻塞页内横幅反馈'
  );
}

fs.rmSync(outDir, { recursive: true, force: true });
console.log('✅ test_mission_sync_recovery.mjs ALL PASSED');
