/**
 * 每日任务（`daily_missions`）与闯关进度断网/刷新防丢失保护模块：
 *
 * 根因修复（2026-12-29）：
 * 当 Safari/iPad 长时间停留后 Firestore WebChannel 卡死，本地计时与区块通关进度仅写入 localStorage，
 * 过去一旦刷新页面，内存中的 pendingMissionMutationsByDate 清空，云端旧快照会直接覆盖并抹掉
 * 孩子已经做完的区块一与 50+ 分钟区块二记录。
 *
 * 现改为：
 * 1. 所有尚未被云端确认落盘的日期登记在持久化的 `localStorage['leon_dirty_mission_dates']`；
 * 2. 页面刷新或服务端快照到达时，若某日期仍在 dirty 清单内，执行单调合并（保留更大计时秒数、
 *    保留已完成状态 `done`、合并 sessions 时间段与勾选清单），绝不让旧快照回滚本地真实努力；
 * 3. 同时支持带登录凭证的 Firestore REST PATCH 直连兜底，写成功后立刻清除 dirty 标记。
 */
import type { DailyMissionBlockState, DailyMissionRecord, TimerSessionSegment } from '../dbService';
import { toFirestoreRestValue } from './feedbackSync';

const BLOCK_STATUS_RANK: Record<string, number> = {
  idle: 0,
  in_progress: 1,
  done: 2,
};

/** 合并计时时间段：按 startMs 去重并保留更长的 endMs，避免重复记段或丢段 */
export function mergeTimerSessions(
  remoteSessions?: TimerSessionSegment[],
  localSessions?: TimerSessionSegment[]
): TimerSessionSegment[] | undefined {
  const all = [
    ...(Array.isArray(remoteSessions) ? remoteSessions : []),
    ...(Array.isArray(localSessions) ? localSessions : []),
  ].filter(
    (s): s is TimerSessionSegment =>
      Boolean(s) && Number.isFinite(s.startMs) && Number.isFinite(s.endMs) && s.endMs >= s.startMs
  );
  if (all.length === 0) return undefined;
  const byStart = new Map<number, TimerSessionSegment>();
  for (const seg of all) {
    const prev = byStart.get(seg.startMs);
    if (!prev || seg.endMs > prev.endMs) {
      byStart.set(seg.startMs, { startMs: seg.startMs, endMs: seg.endMs });
    }
  }
  return Array.from(byStart.values()).sort((a, b) => a.startMs - b.startMs);
}

/** 单调合并单个区块的进度与计时状态（仅用于本机存在未上云脏写入的日期） */
export function mergeBlockStateMonotonic(
  remote?: DailyMissionBlockState,
  local?: DailyMissionBlockState
): DailyMissionBlockState | undefined {
  if (!remote && !local) return undefined;
  if (!remote) return local ? { ...local } : undefined;
  if (!local) return { ...remote };

  const rRank = BLOCK_STATUS_RANK[remote.status || 'idle'] ?? 0;
  const lRank = BLOCK_STATUS_RANK[local.status || 'idle'] ?? 0;
  const status = lRank >= rRank ? local.status : remote.status;

  const elapsedSec = Math.max(Number(remote.elapsedSec) || 0, Number(local.elapsedSec) || 0);
  const currentStep = Math.max(Number(remote.currentStep) || 0, Number(local.currentStep) || 0);
  const extraMinutes = Math.max(Number(remote.extraMinutes) || 0, Number(local.extraMinutes) || 0);
  const sessions = mergeTimerSessions(remote.sessions, local.sessions);

  // 已完成区块绝不保持 running；否则保留本地最新正在计时的 runningSinceMs
  const runningSinceMs =
    status === 'done'
      ? null
      : local.runningSinceMs !== undefined
        ? local.runningSinceMs
        : remote.runningSinceMs ?? null;

  const completedAt = status === 'done' ? local.completedAt || remote.completedAt : undefined;

  return {
    ...remote,
    ...local,
    status,
    currentStep,
    elapsedSec,
    extraMinutes,
    runningSinceMs,
    ...(sessions ? { sessions } : {}),
    ...(completedAt ? { completedAt } : {}),
  };
}

/** 单调合并整份 DailyMissionRecord（保障未上云的区块通关、计时、清单、背词卡不被旧云端快照洗白） */
export function mergeDailyMissionMonotonic(
  remote: DailyMissionRecord | undefined,
  local: DailyMissionRecord | undefined
): DailyMissionRecord | undefined {
  if (!remote && !local) return undefined;
  if (!remote) return local ? JSON.parse(JSON.stringify(local)) : undefined;
  if (!local) return JSON.parse(JSON.stringify(remote));

  const mergedBlocks: Record<string, DailyMissionBlockState> = {};
  const blockIds = new Set([
    ...Object.keys(remote.blocks || {}),
    ...Object.keys(local.blocks || {}),
  ]);
  for (const id of blockIds) {
    const merged = mergeBlockStateMonotonic(remote.blocks?.[id], local.blocks?.[id]);
    if (merged) mergedBlocks[id] = merged;
  }

  const mergedChecked: Record<string, boolean> = { ...(remote.checkedItems || {}) };
  for (const [k, v] of Object.entries(local.checkedItems || {})) {
    if (v) mergedChecked[k] = true;
  }

  const mergedVocabChecks = {
    morning: Boolean(remote.vocabChecks?.morning || local.vocabChecks?.morning),
    afternoon: Boolean(remote.vocabChecks?.afternoon || local.vocabChecks?.afternoon),
    night: Boolean(remote.vocabChecks?.night || local.vocabChecks?.night),
  };

  const mergeVocabSlot = (
    r?: { elapsedSec: number; runningSinceMs?: number | null; completed: boolean; sessions?: TimerSessionSegment[] },
    l?: { elapsedSec: number; runningSinceMs?: number | null; completed: boolean; sessions?: TimerSessionSegment[] }
  ) => {
    if (!r && !l) return { elapsedSec: 0, runningSinceMs: null, completed: false };
    if (!r) return { ...l! };
    if (!l) return { ...r };
    const completed = Boolean(r.completed || l.completed);
    const sessions = mergeTimerSessions(r.sessions, l.sessions);
    return {
      elapsedSec: Math.max(Number(r.elapsedSec) || 0, Number(l.elapsedSec) || 0),
      completed,
      // 本机记的是 null，说明刚点了暂停，不能又拿云端的旧值让它接着跑
      runningSinceMs: completed ? null : (l.runningSinceMs !== undefined ? l.runningSinceMs : r.runningSinceMs) ?? null,
      ...(sessions ? { sessions } : {}),
    };
  };

  const mergedVocabTimers =
    remote.vocabTimers || local.vocabTimers
      ? {
          morning: mergeVocabSlot(remote.vocabTimers?.morning, local.vocabTimers?.morning),
          afternoon: mergeVocabSlot(remote.vocabTimers?.afternoon, local.vocabTimers?.afternoon),
          night: mergeVocabSlot(remote.vocabTimers?.night, local.vocabTimers?.night),
        }
      : undefined;

  const mergedOldNotes =
    remote.oldNotesTimer || local.oldNotesTimer
      ? {
          elapsedSec: Math.max(
            Number(remote.oldNotesTimer?.elapsedSec) || 0,
            Number(local.oldNotesTimer?.elapsedSec) || 0
          ),
          runningSinceMs:
            (local.oldNotesTimer?.runningSinceMs !== undefined
              ? local.oldNotesTimer.runningSinceMs
              : remote.oldNotesTimer?.runningSinceMs) ?? null,
          ...(mergeTimerSessions(remote.oldNotesTimer?.sessions, local.oldNotesTimer?.sessions)
            ? { sessions: mergeTimerSessions(remote.oldNotesTimer?.sessions, local.oldNotesTimer?.sessions) }
            : {}),
        }
      : undefined;

  const mergedParentApproval =
    remote.parentApproval || local.parentApproval
      ? {
          checkedBook: Boolean(remote.parentApproval?.checkedBook || local.parentApproval?.checkedBook),
          heardSummary: Boolean(remote.parentApproval?.heardSummary || local.parentApproval?.heardSummary),
          approved: Boolean(remote.parentApproval?.approved || local.parentApproval?.approved),
          ...((local.parentApproval?.approvedAt || remote.parentApproval?.approvedAt)
            ? { approvedAt: local.parentApproval?.approvedAt || remote.parentApproval?.approvedAt }
            : {}),
        }
      : undefined;

  return {
    ...remote,
    ...local,
    date: local.date || remote.date,
    blocks: mergedBlocks,
    ...(Object.keys(mergedChecked).length > 0 ? { checkedItems: mergedChecked } : {}),
    vocabChecks: mergedVocabChecks,
    ...(mergedVocabTimers ? { vocabTimers: mergedVocabTimers } : {}),
    ...(mergedOldNotes ? { oldNotesTimer: mergedOldNotes } : {}),
    ...(mergedParentApproval ? { parentApproval: mergedParentApproval } : {}),
    ...(local.blockLogs || remote.blockLogs
      ? { blockLogs: { ...(remote.blockLogs || {}), ...(local.blockLogs || {}) } }
      : {}),
    ...(local.reportExportedAt || remote.reportExportedAt
      ? { reportExportedAt: local.reportExportedAt || remote.reportExportedAt }
      : {}),
  };
}

/**
 * 构造 Firestore REST API v1 对 `shared_state` 的单字段或点路径 PATCH 负载。
 * 自动为含连字符的字段段（如 `2026-12-29`）添加反引号，绝不整文档覆盖 `shared_state` 其他字段！
 */
export function buildSharedStateRestPatchPayload(patch: Record<string, any>) {
  return buildRestPatchPayload(Object.entries(patch || {}).map(([k, v]) => [k.split('.').filter(Boolean), v]));
}

/** 值传这个表示删除该字段 */
export const FIELD_DELETE = Symbol('FIELD_DELETE');

/** 同上，但路径逐段给出：键名里可以有点号、斜杠、空格 */
export function buildRestPatchPayload(patch: Array<[path: string[], value: any]>): {
  fieldPaths: string[];
  body: { fields: Record<string, any> };
} {
  const fieldPaths: string[] = [];
  const fields: Record<string, any> = {};
  const quoteSeg = (seg: string): string =>
    /^[A-Za-z_][A-Za-z0-9_]*$/.test(seg) ? seg : `\`${seg.replace(/\\/g, '\\\\').replace(/`/g, '\\`')}\``;
  for (const [segments, val] of patch) {
    if (val === undefined || segments.length === 0) continue;
    fieldPaths.push(segments.map(quoteSeg).join('.'));
    // 只列路径、不给值，Firestore 就会删掉该字段
    if (val === FIELD_DELETE) continue;
    let target = fields;
    for (const seg of segments.slice(0, -1)) {
      target[seg] ??= { mapValue: { fields: {} } };
      target = target[seg].mapValue.fields;
    }
    target[segments[segments.length - 1]] = toFirestoreRestValue(val);
  }
  return { fieldPaths, body: { fields } };
}
