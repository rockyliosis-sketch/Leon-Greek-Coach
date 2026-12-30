import { countRequiredBlocksDone } from './optionalBlocks';

/**
 * 补卡与请假审批纯逻辑模块（无 DOM / Firebase 依赖，前后端测试共用同一份代码）
 *
 * 家长确认规则（2026-12-27）：
 * 1. 孩子（Leon）在首页选择漏打日期（支持一次多选，如 12-26、12-27）并填写原因提交补卡申请；
 * 2. 家长在后台「同意 / 驳回」申请，也支持家长在后台直接为某天批准补卡或撤销补卡；
 * 3. 家长同意后的补卡日：
 *    - 无缝衔接（保连胜不中断）：连续通关天数、连续满分 Combo 倍率、黄金十二宫 80% 精准连胜均跨过补卡日继续累计；
 *    - 不虚增天数、不白发当天 20~40 XP 积分（防止用补卡刷连胜或白拿分）。
 */

export type MakeupCheckInStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn';

export interface MakeupCheckInEntry {
  date: string; // YYYY-MM-DD
  reason: string;
  status: MakeupCheckInStatus;
  requestedAt: string; // ISO string
  requestedBy: 'child' | 'parent';
  reviewedAt?: string; // ISO string
  reviewedBy?: 'parent';
  parentNote?: string;
}

export type MakeupCheckInMap = Record<string, MakeupCheckInEntry>;

export const MAKEUP_QUICK_REASONS = [
  '童军活动',
  '外出旅行',
  '生病休息',
  '家庭活动',
  '学校演出/比赛',
] as const;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAY_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

export function isValidDateStr(d: string): boolean {
  if (!DATE_RE.test(d)) return false;
  const [y, m, day] = d.split('-').map(Number);
  const dt = new Date(y, m - 1, day);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === day;
}

export function shiftDateStr(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function weekdayShortZh(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return WEEKDAY_ZH[dt.getDay()] || '';
}

/** 某天是否已被家长同意补卡 */
export function isMakeupApproved(
  makeupRequests: MakeupCheckInMap | undefined | null,
  dateStr: string
): boolean {
  if (!makeupRequests || !dateStr) return false;
  return makeupRequests[dateStr]?.status === 'approved';
}

/** 返回所有待家长审批的补卡申请（按日期升序，方便按时间顺序批阅） */
export function getPendingMakeupRequests(
  makeupRequests: MakeupCheckInMap | undefined | null
): MakeupCheckInEntry[] {
  if (!makeupRequests) return [];
  return Object.values(makeupRequests)
    .filter((entry) => entry && entry.status === 'pending' && isValidDateStr(entry.date))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** 返回所有非撤回的补卡记录（按日期降序，用于历史记录展示） */
export function getMakeupHistoryEntries(
  makeupRequests: MakeupCheckInMap | undefined | null
): MakeupCheckInEntry[] {
  if (!makeupRequests) return [];
  return Object.values(makeupRequests)
    .filter((entry) => entry && entry.status !== 'withdrawn' && isValidDateStr(entry.date))
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** 获取最近已获批补卡的日期集合 */
export function getApprovedMakeupDates(
  makeupRequests: MakeupCheckInMap | undefined | null
): string[] {
  if (!makeupRequests) return [];
  return Object.values(makeupRequests)
    .filter((entry) => entry && entry.status === 'approved' && isValidDateStr(entry.date))
    .map((entry) => entry.date)
    .sort();
}

export interface MakeupCandidateDay {
  date: string;
  weekdayShort: string;
  isToday: boolean;
  isFullScore: boolean;
  isMissionDone: boolean;
  existing?: MakeupCheckInEntry;
  /** 孩子端是否可选中提交补卡申请 */
  canChildSelect: boolean;
  /** 家长端是否可选中直接补卡 */
  canParentDirectGrant: boolean;
}

/**
 * 列出最近 N 天（含今天）的打卡与补卡候选状态，按日期从近到远排序。
 */
export function buildMakeupCandidateDays(params: {
  todayStr: string;
  lookbackDays?: number;
  dailyMissions?: Record<string, { blocks?: Record<string, { status?: string }>; parentApproval?: { approved?: boolean } }>;
  dailyRewardsAwarded?: Record<string, boolean>;
  makeupRequests?: MakeupCheckInMap;
  isFullScoreFn: (rewards: Record<string, boolean> | undefined, dateStr: string) => boolean;
}): MakeupCandidateDay[] {
  const {
    todayStr,
    lookbackDays = 14,
    dailyMissions,
    dailyRewardsAwarded,
    makeupRequests,
    isFullScoreFn,
  } = params;

  const days: MakeupCandidateDay[] = [];
  for (let offset = 0; offset < lookbackDays; offset++) {
    const date = shiftDateStr(todayStr, -offset);
    const isFullScore = isFullScoreFn(dailyRewardsAwarded, date);
    const rec = dailyMissions?.[date];
    const doneBlocks = countRequiredBlocksDone(rec?.blocks);
    const isMissionDone = Boolean(rec?.parentApproval?.approved || doneBlocks >= 2);
    const existing = makeupRequests?.[date];
    const status = existing?.status;
    const isApproved = status === 'approved';
    const isPending = status === 'pending';

    days.push({
      date,
      weekdayShort: weekdayShortZh(date),
      isToday: offset === 0,
      isFullScore,
      isMissionDone,
      existing,
      canChildSelect: !isFullScore && !isApproved && !isPending,
      canParentDirectGrant: !isFullScore && !isApproved,
    });
  }
  return days;
}

/** 孩子端构造一次提交（支持多天）的补卡申请增量补丁 */
export function buildChildMakeupRequestPatch(params: {
  dates: string[];
  reason: string;
  existing?: MakeupCheckInMap;
  todayStr: string;
  nowIso?: string;
}): { patch: MakeupCheckInMap; error?: string } {
  const { dates, reason, existing, todayStr, nowIso = new Date().toISOString() } = params;
  const cleanReason = String(reason || '').trim().slice(0, 120);
  if (!cleanReason) {
    return { patch: {}, error: '请填写无法练习的原因（例如：童军两天一夜活动）。' };
  }
  const uniqueDates = Array.from(new Set(dates))
    .filter((d) => isValidDateStr(d) && d <= todayStr)
    .sort();
  if (uniqueDates.length === 0) {
    return { patch: {}, error: '请先选择至少一个需要补卡的日期。' };
  }

  const patch: MakeupCheckInMap = {};
  for (const d of uniqueDates) {
    // 已被家长同意的日期绝不退回待审批
    if (existing?.[d]?.status === 'approved') continue;
    patch[d] = {
      date: d,
      reason: cleanReason,
      status: 'pending',
      requestedAt: nowIso,
      requestedBy: 'child',
    };
  }
  if (Object.keys(patch).length === 0) {
    return { patch: {}, error: '所选日期已获家长同意补卡，无需重复提交。' };
  }
  return { patch };
}

/** 孩子端撤回尚未审批的补卡申请 */
export function buildChildWithdrawPatch(
  entry: MakeupCheckInEntry | undefined,
  nowIso = new Date().toISOString()
): MakeupCheckInMap {
  if (!entry || entry.status !== 'pending') return {};
  return {
    [entry.date]: {
      ...entry,
      status: 'withdrawn',
      reviewedAt: nowIso,
    },
  };
}

/** 家长端审批（同意 / 驳回）单条或多条申请 */
export function buildParentReviewPatch(params: {
  entries: MakeupCheckInEntry[];
  decision: 'approved' | 'rejected';
  parentNote?: string;
  nowIso?: string;
}): MakeupCheckInMap {
  const { entries, decision, parentNote, nowIso = new Date().toISOString() } = params;
  const cleanNote = String(parentNote || '').trim().slice(0, 120);
  const patch: MakeupCheckInMap = {};
  for (const entry of entries) {
    if (!entry || !isValidDateStr(entry.date)) continue;
    patch[entry.date] = {
      ...entry,
      status: decision,
      reviewedAt: nowIso,
      reviewedBy: 'parent',
      ...(cleanNote ? { parentNote: cleanNote } : {}),
    };
  }
  return patch;
}

/** 家长端直接为一个或多个日期批准补卡（免去孩子先申请） */
export function buildParentDirectGrantPatch(params: {
  dates: string[];
  reason: string;
  todayStr: string;
  parentNote?: string;
  nowIso?: string;
}): { patch: MakeupCheckInMap; error?: string } {
  const { dates, reason, todayStr, parentNote, nowIso = new Date().toISOString() } = params;
  const cleanReason = String(reason || '').trim().slice(0, 120) || '家长批准请假补卡';
  const cleanNote = String(parentNote || '').trim().slice(0, 120);
  const uniqueDates = Array.from(new Set(dates))
    .filter((d) => isValidDateStr(d) && d <= todayStr)
    .sort();
  if (uniqueDates.length === 0) {
    return { patch: {}, error: '请至少选择一个不晚于今天的日期。' };
  }
  const patch: MakeupCheckInMap = {};
  for (const d of uniqueDates) {
    patch[d] = {
      date: d,
      reason: cleanReason,
      status: 'approved',
      requestedAt: nowIso,
      requestedBy: 'parent',
      reviewedAt: nowIso,
      reviewedBy: 'parent',
      ...(cleanNote ? { parentNote: cleanNote } : {}),
    };
  }
  return { patch };
}

/**
 * 构造 Firestore REST API v1 的 dot-path PATCH 参数（用于 WebChannel 卡死时的直连兜底），
 * 带连字符的日期键名按 Firestore 规范用反引号包裹：`makeup_requests.\`2026-12-28\``。
 */
export function buildMakeupRestPatchPayload(patch: MakeupCheckInMap): {
  fieldPaths: string[];
  body: {
    fields: {
      makeup_requests: {
        mapValue: {
          fields: Record<string, { mapValue: { fields: Record<string, { stringValue: string }> } }>;
        };
      };
    };
  };
} {
  const fieldPaths: string[] = [];
  const mapFields: Record<string, { mapValue: { fields: Record<string, { stringValue: string }> } }> = {};

  for (const [dateKey, entry] of Object.entries(patch || {})) {
    if (!entry || !isValidDateStr(dateKey)) continue;
    fieldPaths.push(`makeup_requests.\`${dateKey}\``);
    const entryFields: Record<string, { stringValue: string }> = {};
    for (const [k, v] of Object.entries(entry)) {
      if (v !== undefined && v !== null) {
        entryFields[k] = { stringValue: String(v) };
      }
    }
    mapFields[dateKey] = { mapValue: { fields: entryFields } };
  }

  return {
    fieldPaths,
    body: {
      fields: {
        makeup_requests: {
          mapValue: {
            fields: mapFields,
          },
        },
      },
    },
  };
}
