import { isCoreModuleDone } from './dailyReading';
import { isMakeupApproved, type MakeupCheckInMap } from './makeupCheckIn';
import { isEnglishBlockDone, isEnglishRequired, isMissionDayDone } from './optionalBlocks';
import type { DailyMissionRecord, LongHolidayCampConfig, TimerSessionSegment, VocabSrsEntry } from '../dbService';
import { todayStr as greeceTodayStr } from './pageProgress';
import vocabV2Data from '../data/vocabulary_v2.json';
import glossaryV2Data from '../data/glossary_v2.json';

export type DayMode = 'weekday' | 'holiday';
export type DetailedDayMode = 'weekday' | 'single_holiday' | 'long_holiday';

export function getTodayStr(): string {
  return greeceTodayStr();
}

/** 希腊公立小学法定节假日与寒暑春长假判定（含周末） */
export function isGreekSchoolOffDay(dateStr: string): { isOff: boolean; reason?: string } {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return { isOff: false };
  const dt = new Date(y, m - 1, d);
  const dow = dt.getDay();
  const mmdd = `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  // 圣诞与新年寒假：12月24日 – 1月7日
  if ((m === 12 && d >= 24) || (m === 1 && d <= 7)) {
    return { isOff: true, reason: '圣诞与新年长假' };
  }
  // 希腊公立小学暑假：6月16日 – 9月10日
  if ((m === 6 && d >= 16) || m === 7 || m === 8 || (m === 9 && d <= 10)) {
    return { isOff: true, reason: '希腊学校暑假' };
  }
  // 东正教复活节春假窗口（2026: 04-06..04-19; 2027: 04-26..05-09; 2028: 04-10..04-23）
  const easterWindows: Record<number, [string, string]> = {
    2026: ['2026-04-06', '2026-04-19'],
    2027: ['2027-04-26', '2027-05-09'],
    2028: ['2028-04-10', '2028-04-23'],
  };
  const ew = easterWindows[y];
  if (ew && dateStr >= ew[0] && dateStr <= ew[1]) {
    return { isOff: true, reason: '复活节两周春假' };
  }

  // 固定单日法定校休：三圣节(01-30)、国庆日(03-25)、五一(05-01)、Ochi日(10-28)、理工学院纪念日(11-17)
  const fixedHolidays: Record<string, string> = {
    '01-30': '三圣教育节',
    '03-25': '希腊独立日',
    '05-01': '国际劳动节',
    '10-28': 'Όχι 纪念日',
    '11-17': '理工学院学生纪念日',
  };
  if (fixedHolidays[mmdd]) {
    return { isOff: true, reason: fixedHolidays[mmdd] };
  }
  // 东正教洁净星期一与圣灵星期一（2026-2028）
  const movableMondays: Record<string, string> = {
    '2026-02-23': '洁净星期一 (Καθαρά Δευτέρα)',
    '2026-06-01': '圣灵日 (Αγίου Πνεύματος)',
    '2027-03-15': '洁净星期一 (Καθαρά Δευτέρα)',
    '2027-06-21': '圣灵日 (Αγίου Πνεύματος)',
    '2028-02-28': '洁净星期一 (Καθαρά Δευτέρα)',
    '2028-06-05': '圣灵日 (Αγίου Πνεύματος)',
  };
  if (movableMondays[dateStr]) {
    return { isOff: true, reason: movableMondays[dateStr] };
  }

  if (dow === 6 || dow === 0) {
    return { isOff: true, reason: dow === 6 ? '周六双休' : '周日双休' };
  }
  return { isOff: false };
}

/** 计算包含当天在内的连续放假总天数（>=3 天自动识别为长假/年假模式） */
export function getConsecutiveBreakSpan(dateStr: string): {
  totalDays: number;
  startDate: string;
  endDate: string;
  dayIndex: number; // 1-based
  reason?: string;
} {
  const cur = isGreekSchoolOffDay(dateStr);
  if (!cur.isOff) {
    return { totalDays: 0, startDate: dateStr, endDate: dateStr, dayIndex: 0 };
  }
  let start = dateStr;
  let reason = cur.reason;
  for (let i = 1; i <= 45; i++) {
    const prev = addDaysStr(dateStr, -i);
    const info = isGreekSchoolOffDay(prev);
    if (!info.isOff) break;
    start = prev;
    if (info.reason && !info.reason.includes('双休')) reason = info.reason;
  }
  let end = dateStr;
  for (let i = 1; i <= 45; i++) {
    const next = addDaysStr(dateStr, i);
    const info = isGreekSchoolOffDay(next);
    if (!info.isOff) break;
    end = next;
    if (info.reason && !info.reason.includes('双休')) reason = info.reason;
  }
  const parseUtc = (s: string) => {
    const [yy, mm, dd] = s.split('-').map(Number);
    return Date.UTC(yy, (mm || 1) - 1, dd || 1);
  };
  const totalDays = Math.max(1, Math.round((parseUtc(end) - parseUtc(start)) / 86400000) + 1);
  const dayIndex = Math.max(1, Math.round((parseUtc(dateStr) - parseUtc(start)) / 86400000) + 1);
  return { totalDays, startDate: start, endDate: end, dayIndex, reason };
}

export function getDayMode(dateStr: string): DayMode {
  return isGreekSchoolOffDay(dateStr).isOff ? 'holiday' : 'weekday';
}

export function resolveDetailedDayMode(
  dateStr: string,
  mission?: DailyMissionRecord | null,
  campConfig?: LongHolidayCampConfig | null
): DetailedDayMode {
  if (mission?.dayModeOverride === 'weekday') return 'weekday';
  if (mission?.dayModeOverride === 'long_holiday') return 'long_holiday';
  if (mission?.dayModeOverride === 'holiday') return 'single_holiday';

  if (
    campConfig?.active &&
    campConfig.startDate &&
    campConfig.endDate &&
    dateStr >= campConfig.startDate &&
    dateStr <= campConfig.endDate
  ) {
    return 'long_holiday';
  }

  const span = getConsecutiveBreakSpan(dateStr);
  if (span.totalDays >= 3) return 'long_holiday';
  if (span.totalDays >= 1) return 'single_holiday';
  return 'weekday';
}

export function resolveActiveDayMode(
  dateStr: string,
  mission?: DailyMissionRecord | null,
  campConfig?: LongHolidayCampConfig | null
): DayMode {
  const detailed = resolveDetailedDayMode(dateStr, mission, campConfig);
  return detailed === 'weekday' ? 'weekday' : 'holiday';
}

/**
 * 计算单日假/周末的「上一周期滚动清账窗口」：
 * 以「上一个周末或上一个单日假」为锚点，把那之后到今天为止的所有学习日归为一个完整清账周期。
 */
export function findLastCycleWindow(
  dateStr: string,
  missions?: Record<string, DailyMissionRecord>
): {
  startDate: string;
  endDate: string;
  cycleDates: string[];
  anchorHolidayDate: string;
  label: string;
} {
  // 先越过本次连在一起的周末/短假（例如周日往回看时，先跳过周六，再去抓周一至周五）
  let cursor = addDaysStr(dateStr, -1);
  for (let skip = 0; skip < 3; skip++) {
    const rec = missions?.[cursor];
    const mode = resolveDetailedDayMode(cursor, rec);
    if (mode === 'weekday') break;
    cursor = addDaysStr(cursor, -1);
  }

  const weekdayDates: string[] = [];
  let anchorHolidayDate = addDaysStr(dateStr, -7);
  for (let i = 0; i < 14; i++) {
    const d = addDaysStr(cursor, -i);
    const rec = missions?.[d];
    const mode = resolveDetailedDayMode(d, rec);
    if (mode !== 'weekday' && weekdayDates.length > 0) {
      anchorHolidayDate = d;
      break;
    }
    weekdayDates.push(d);
  }

  const sorted = [...weekdayDates].sort();
  const startDate = sorted[0] || addDaysStr(dateStr, -5);
  const endDate = sorted[sorted.length - 1] || addDaysStr(dateStr, -1);
  // 同时也包含本次周末前一天（例如周日包含周六刚错的题）
  const allWindowDates: string[] = [];
  let walk = startDate;
  for (let guard = 0; guard < 16 && walk <= dateStr; guard++) {
    allWindowDates.push(walk);
    walk = addDaysStr(walk, 1);
  }

  return {
    startDate,
    endDate,
    cycleDates: allWindowDates,
    anchorHolidayDate,
    label: `${startDate.slice(5)} 至 ${endDate.slice(5)}（共 ${sorted.length} 个上学日）`,
  };
}

export function getWeekdayLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const labels = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  return labels[dt.getDay()] || '';
}

export function addDaysStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + days);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getMondayDateStr(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const dow = dt.getDay();
  const diff = dow === 0 ? -6 : 1 - dow;
  dt.setDate(dt.getDate() + diff);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/** 按自然周生成独立单元号（< 1000，避免与按页合成单元号撞车），确保不同周的新词批次独立进入遗忘曲线 */
export function getWeeklyNoteUnit(dateStr: string, baseOffset = 200): number {
  const monday = getMondayDateStr(dateStr);
  const [y, m, d] = monday.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const epoch = new Date(2025, 8, 1); // 2025-09-01
  const weeks = Math.max(0, Math.floor((dt.getTime() - epoch.getTime()) / (7 * 86400000)));
  return baseOffset + (weeks % 280);
}

export function normalizeGreekKey(text: string): string {
  return String(text || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.,!?;:«»"'()（）\[\]—–-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripLeadingArticleParens(text: string): string {
  return String(text || '')
    .replace(/^\s*[（(]\s*(οι|τα|ο|η|το|ένας|μια|μία|ένα)\s*[)）]\s*/i, '')
    .replace(/^\s*\d+[\.\s、]+/, '')
    .replace(/[()（）]/g, '')
    .trim();
}

export function validateNewVocabEntry(
  rawGreek: string,
  rawChinese: string
): { ok: true; greek: string; chinese: string } | { ok: false; error: string } {
  const greek = stripLeadingArticleParens(rawGreek);
  const chinese = String(rawChinese || '')
    .replace(/[\u0370-\u03FF\u1F00-\u1FFF]/g, '')
    .trim();

  if (!greek) {
    return { ok: false, error: '请先输入或语音说出希腊语单词' };
  }
  if (!/[\u0370-\u03FF\u1F00-\u1FFF]/.test(greek)) {
    return { ok: false, error: '希腊语框里没有检测到希腊字母哦' };
  }
  if (/[\u4e00-\u9fa5]/.test(greek)) {
    return { ok: false, error: '希腊语框里不能混入汉字，请把中文填在右边的中文框' };
  }
  if (!chinese) {
    return { ok: false, error: '请填写中文意思（也可以点上方词库联想自动填入）' };
  }
  return { ok: true, greek, chinese };
}

export interface VocabSuggestion {
  greek: string;
  chinese: string;
  source: string;
}

let cachedIndex: VocabSuggestion[] | null = null;

function getLookupIndex(): VocabSuggestion[] {
  if (cachedIndex) return cachedIndex;
  const list: VocabSuggestion[] = [];
  const seen = new Set<string>();

  const v2Entries = ((vocabV2Data as any).entries || []) as Array<{
    headword?: string;
    word_greek?: string;
    word_chinese?: string;
    book_id?: string;
  }>;
  for (const e of v2Entries) {
    const gr = String(e.headword || e.word_greek || '').trim();
    const zh = String(e.word_chinese || '').trim();
    if (!gr || !zh) continue;
    const key = normalizeGreekKey(gr);
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({ greek: gr, chinese: zh, source: String(e.book_id || '课本').toUpperCase() });
  }

  const glossLists = ((glossaryV2Data as any).lists || {}) as Record<
    string,
    Array<{ word_greek?: string; word_chinese?: string }>
  >;
  for (const [level, arr] of Object.entries(glossLists)) {
    for (const e of arr || []) {
      const gr = String(e.word_greek || '').trim();
      const zh = String(e.word_chinese || '').trim();
      if (!gr || !zh) continue;
      const key = normalizeGreekKey(gr);
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ greek: gr, chinese: zh, source: `${level}词表` });
    }
  }

  cachedIndex = list;
  return list;
}

export function findVocabSuggestions(query: string, limit = 5): VocabSuggestion[] {
  const norm = normalizeGreekKey(query);
  if (norm.length < 2) return [];
  const idx = getLookupIndex();
  const exact: VocabSuggestion[] = [];
  const prefix: VocabSuggestion[] = [];
  const partial: VocabSuggestion[] = [];

  for (const item of idx) {
    const k = normalizeGreekKey(item.greek);
    if (k === norm) {
      exact.push(item);
    } else if (k.startsWith(norm)) {
      prefix.push(item);
    } else if (k.includes(norm)) {
      partial.push(item);
    }
    if (exact.length + prefix.length >= limit * 2) break;
  }

  return [...exact, ...prefix, ...partial].slice(0, limit);
}

const SRS_INTERVALS = [1, 2, 4, 7, 14, 30];

export function computeNextSrs(
  prev: VocabSrsEntry | undefined,
  rating: 'good' | 'hard' | 'again',
  todayStr: string
): VocabSrsEntry {
  const prevLevel = prev ? prev.level : 0;
  let nextLevel = prevLevel;
  let intervalDays = 1;

  if (rating === 'again') {
    nextLevel = 0;
    intervalDays = 1;
  } else if (rating === 'hard') {
    nextLevel = Math.max(1, prevLevel);
    intervalDays = SRS_INTERVALS[Math.min(nextLevel - 1, SRS_INTERVALS.length - 1)] || 1;
  } else {
    nextLevel = Math.min(prevLevel + 1, SRS_INTERVALS.length);
    intervalDays = SRS_INTERVALS[Math.min(nextLevel - 1, SRS_INTERVALS.length - 1)] || 1;
  }

  return {
    level: nextLevel,
    nextDue: addDaysStr(todayStr, intervalDays),
    lastReviewed: todayStr,
  };
}

export function createDefaultMissionRecord(dateStr: string): DailyMissionRecord {
  const mode = getDayMode(dateStr);
  return {
    date: dateStr,
    hasTutorClass: mode === 'weekday',
    lightPreviewMode: false,
    vocabChecks: {
      morning: false,
      afternoon: false,
      night: false,
    },
    blocks: {},
    parentApproval: {
      checkedBook: false,
      heardSummary: false,
      approved: false,
    },
  };
}

export function formatDurationMinSec(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatElapsedHuman(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  if (sec < 60) return `${sec} 秒`;
  const m = Math.floor(sec / 60);
  return `${m} 分钟`;
}

/**
 * 一个区块的时间账。必做时间＝原定分钟＋上一块欠下的；孩子自己点「+5 分 / +10 分」加的不算必做。
 * 能不能通关、「达标还剩」只看必做时间：自觉多学的，随时可以停（家长 2027-01-02 定）。
 */
export function getBlockTimePlan(params: {
  minutes: number;
  carrySec?: number;
  extraMinutes?: number;
  elapsedSec: number;
}): { requiredSec: number; plannedSec: number; requiredLeftSec: number; plannedLeftSec: number } {
  const requiredSec = params.minutes * 60 + (params.carrySec || 0);
  const plannedSec = requiredSec + Math.max(0, params.extraMinutes || 0) * 60;
  return {
    requiredSec,
    plannedSec,
    requiredLeftSec: Math.max(0, requiredSec - params.elapsedSec),
    plannedLeftSec: Math.max(0, plannedSec - params.elapsedSec),
  };
}

/**
 * 墙钟驱动的实时已用秒数计算：
 * baseElapsedSec（已累计落盘秒数） + （当前时间 - runningSinceMs）/ 1000。
 * 无论刷新浏览器、切换标签页、跳转到 /practice 刷题、还是 iPad 锁屏/切 App，都不会丢失一秒进度。
 * 单次连续未暂停上限保护 4 小时（14400 秒），防止忘记暂停跨天失真。
 */
export function formatGreeceHHMM(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Athens',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    const dt = new Date(ms);
    return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
  }
}

/** 将一次「开始→暂停/完成」计时区间追加进 sessions（忽略 < 5 秒误触，单段封顶 4 小时，最多保留 20 段） */
export function appendTimerSession(
  existing: TimerSessionSegment[] | undefined,
  startMs: number | null | undefined,
  endMs: number
): TimerSessionSegment[] {
  const list = Array.isArray(existing) ? [...existing] : [];
  if (!startMs || !Number.isFinite(startMs) || !Number.isFinite(endMs)) return list;
  const clampedEnd = Math.min(endMs, startMs + 14400 * 1000);
  if (clampedEnd - startMs < 5000) return list;
  // 若与上一段间隔不到 60 秒则自动合并为连续时间段，日报展示更清爽
  const last = list[list.length - 1];
  if (last && startMs - last.endMs <= 60_000 && startMs >= last.startMs) {
    list[list.length - 1] = { startMs: last.startMs, endMs: Math.max(last.endMs, clampedEnd) };
    return list;
  }
  list.push({ startMs, endMs: clampedEnd });
  return list.slice(-20);
}

/** 将某计时器的历史时段与进行中状态格式化为希腊时间字符串，如 `07:40–07:52` 或 `15:10–15:35、15:42–16:00` */
export function formatSessionsGreece(
  sessions: TimerSessionSegment[] | undefined,
  runningSinceMs?: number | null
): string {
  const parts: string[] = [];
  for (const s of sessions || []) {
    if (!s?.startMs || !s?.endMs) continue;
    const a = formatGreeceHHMM(s.startMs);
    const b = formatGreeceHHMM(s.endMs);
    if (a && b) parts.push(`${a}–${b}`);
  }
  if (runningSinceMs && Number.isFinite(runningSinceMs)) {
    const a = formatGreeceHHMM(runningSinceMs);
    if (a) parts.push(`${a}–进行中`);
  }
  return parts.join('、');
}

export function getLiveElapsedSec(
  baseElapsedSec?: number,
  runningSinceMs?: number | null,
  nowMs: number = Date.now()
): number {
  const base = Math.max(0, Math.floor(baseElapsedSec || 0));
  if (!runningSinceMs || !Number.isFinite(runningSinceMs)) return base;
  const delta = Math.max(0, Math.floor((nowMs - runningSinceMs) / 1000));
  return base + Math.min(delta, 14400);
}

export type TimerTargetKey =
  | { kind: 'block'; id: string }
  | { kind: 'vocab'; slot: 'morning' | 'afternoon' | 'night' }
  | { kind: 'old_notes' };

/**
 * 全局单活互斥冻结：将当天记录中除 `except` 之外的所有正在运行计时器
 * （三大区块、背单词早/中/晚、旧笔记复习）一次性精准结算并暂停，同时自动记录本段起止时间戳。
 */
export function freezeAllRunningTimers(
  prev: DailyMissionRecord,
  nowMs: number,
  except?: TimerTargetKey
): DailyMissionRecord {
  let blocksChanged = false;
  const nextBlocks = { ...(prev.blocks || {}) };
  for (const [k, b] of Object.entries(nextBlocks)) {
    if (!b || !b.runningSinceMs) continue;
    if (except?.kind === 'block' && except.id === k) continue;
    nextBlocks[k] = {
      ...b,
      elapsedSec: getLiveElapsedSec(b.elapsedSec, b.runningSinceMs, nowMs),
      runningSinceMs: null,
      sessions: appendTimerSession(b.sessions, b.runningSinceMs, nowMs),
    };
    blocksChanged = true;
  }

  let vocabChanged = false;
  let nextVocabTimers = prev.vocabTimers;
  if (prev.vocabTimers) {
    const cloned = { ...prev.vocabTimers };
    (['morning', 'afternoon', 'night'] as const).forEach((slot) => {
      const s = cloned[slot];
      if (!s || !s.runningSinceMs) return;
      if (except?.kind === 'vocab' && except.slot === slot) return;
      cloned[slot] = {
        ...s,
        elapsedSec: getLiveElapsedSec(s.elapsedSec, s.runningSinceMs, nowMs),
        runningSinceMs: null,
        sessions: appendTimerSession(s.sessions, s.runningSinceMs, nowMs),
      };
      vocabChanged = true;
    });
    if (vocabChanged) nextVocabTimers = cloned;
  }

  let oldNotesChanged = false;
  let nextOldNotes = prev.oldNotesTimer;
  if (prev.oldNotesTimer?.runningSinceMs && except?.kind !== 'old_notes') {
    nextOldNotes = {
      ...prev.oldNotesTimer,
      elapsedSec: getLiveElapsedSec(
        prev.oldNotesTimer.elapsedSec,
        prev.oldNotesTimer.runningSinceMs,
        nowMs
      ),
      runningSinceMs: null,
      sessions: appendTimerSession(prev.oldNotesTimer.sessions, prev.oldNotesTimer.runningSinceMs, nowMs),
    };
    oldNotesChanged = true;
  }

  if (!blocksChanged && !vocabChanged && !oldNotesChanged) return prev;
  return {
    ...prev,
    ...(blocksChanged ? { blocks: nextBlocks } : {}),
    ...(vocabChanged ? { vocabTimers: nextVocabTimers } : {}),
    ...(oldNotesChanged ? { oldNotesTimer: nextOldNotes } : {}),
  };
}

export const CORE_DRILL_MODULES = [
  'matching',
  'spelling',
  'truefalse',
  'quiz',
  'translation_gr_zh',
  'translation_zh_gr',
  'writing_speaking',
  'glossary_review',
  'grammar_drill',
] as const;

export const REPORT_EXPORT_GATE_START_DATE = '2026-12-03';

export interface DailyXpMilestoneItem {
  key: string;
  label: string;
  points: number;
  awarded: boolean;
  eligible: boolean;
  /** 仅作为解锁当日满分与 Combo 的必过关卡（不额外加基础分） */
  isGateOnly?: boolean;
}

export interface DailyXpBreakdown {
  items: DailyXpMilestoneItem[];
  earnedBaseToday: number;
  reportExportRequired: boolean;
  reportExported: boolean;
  fullScoreReached: boolean;
  comboBonusAwarded: boolean;
  comboBonusXp: number;
  comboDay: number;
  comboMultiplier: number;
  priorFullScoreStreak: number;
  earnedToday: number;
  maxBaseDaily: number;
  maxDaily: number;
}

/** 判断某一天是否达成当日满分（含 2026-12-03 起导出高清 PNG 日报必过门禁） */
export function isFullScoreDay(
  dailyRewardsAwarded: Record<string, boolean> | undefined,
  dateStr: string
): boolean {
  if (!dailyRewardsAwarded) return false;
  if (dailyRewardsAwarded[`${dateStr}:full_20`]) return true;
  // 2026-12-03 起必须完成 PNG 日报导出才写入 full_20，严禁仅凭前 5 项绕过
  if (dateStr >= REPORT_EXPORT_GATE_START_DATE) return false;
  return Boolean(
    dailyRewardsAwarded[`${dateStr}:drills`] &&
      dailyRewardsAwarded[`${dateStr}:history`] &&
      dailyRewardsAwarded[`${dateStr}:vocab_3x`] &&
      dailyRewardsAwarded[`${dateStr}:vocab_30m`] &&
      dailyRewardsAwarded[`${dateStr}:blocks_120m`]
  );
}

/** 计算截至昨天（不含今天）的连续 20 分满分天数，以及今日若满分的连击天数与倍率（已获家长同意的补卡日顺延衔接不断连、不虚增天数） */
export function getFullScoreComboInfo(
  dailyRewardsAwarded: Record<string, boolean> | undefined,
  todayStr: string,
  makeupRequests?: MakeupCheckInMap
): {
  priorFullScoreStreak: number;
  comboDay: number;
  multiplier: number;
  comboBonusXp: number;
  maxDailyWithCombo: number;
} {
  let prior = 0;
  let cursor = addDaysStr(todayStr, -1);
  for (let i = 0; i < 120; i++) {
    if (isFullScoreDay(dailyRewardsAwarded, cursor)) {
      prior++;
      cursor = addDaysStr(cursor, -1);
    } else if (isMakeupApproved(makeupRequests, cursor)) {
      // 家长已同意补卡的日期顺延保 Combo 不断，但不额外虚增满分天数
      cursor = addDaysStr(cursor, -1);
    } else {
      break;
    }
  }
  const comboDay = prior + 1;
  // 第 1 天 1.0x，第 2 天 1.1x ... 第 11 天起锁定 2.0x
  const multiplier = Math.min(2.0, Number((1.0 + 0.1 * (comboDay - 1)).toFixed(1)));
  const maxDailyWithCombo = Math.round(20 * multiplier);
  const comboBonusXp = Math.max(0, maxDailyWithCombo - 20);
  return {
    priorFullScoreStreak: prior,
    comboDay,
    multiplier,
    comboBonusXp,
    maxDailyWithCombo,
  };
}

/**
 * 统一核算每日 20 分积分规则 + 连续满分 Combo 倍率（每项每天限领 1 次，绝不重复加分）：
 * 1. 每日网站刷题（9 大核心模块全部完成，含示范中学双主科专项）：+4 XP
 * 2. 希腊历史故事（听 1 集及以上）：+1 XP
 * 3. 完成 3 次背单词打卡：+4 XP（英语必做以后，还要背完当天的英语单词）
 * 4. 3 次背单词累计满 30 分钟（1800 秒）：+1 XP
 * 5. 三大攻坚区块全部完成且累计达标（平日 3×40=120 分钟；英语必做以后，还要做完区块四，英语的时间不算进这 120 分钟）：+10 XP
 * 基础满分：20 XP
 * 连续满分 Combo：第1天 1.0x (20分) → 第2天 1.1x (22分) → ... → 第11天起锁定 2.0x (40分)；中断则回第1天 1.0x。
 */
export function evaluateDailyXpRewards(params: {
  todayStr: string;
  mission: DailyMissionRecord;
  completedModules: string[];
  dailyRewardsAwarded: Record<string, boolean> | undefined;
  blockIds: string[];
  targetBlockTotalSec: number;
  nowMs?: number;
  makeupRequests?: MakeupCheckInMap;
  /** 当天英语单词背完没有；ENGLISH_REQUIRED_FROM 起必做 */
  englishWordsDone?: boolean;
}): {
  breakdown: DailyXpBreakdown;
  newlyEarnedXp: number;
  nextDailyRewardsAwarded: Record<string, boolean>;
} {
  const {
    todayStr,
    mission,
    completedModules,
    dailyRewardsAwarded,
    blockIds,
    targetBlockTotalSec,
    nowMs = Date.now(),
    makeupRequests,
    englishWordsDone,
  } = params;

  const existing = { ...(dailyRewardsAwarded || {}) };

  const drillsKey = `${todayStr}:drills`;
  const historyKey = `${todayStr}:history`;
  const vocab3xKey = `${todayStr}:vocab_3x`;
  const vocab30mKey = `${todayStr}:vocab_30m`;
  const blocksKey = `${todayStr}:blocks_120m`;
  const full20Key = `${todayStr}:full_20`;
  const comboBonusKey = `${todayStr}:combo_bonus`;

  const drillsEligible = CORE_DRILL_MODULES.every((m) => isCoreModuleDone(m, completedModules));
  const historyEligible = Boolean(
    mission.historyLog?.listened ||
      (mission.historyLog?.episodesCount || 0) >= 1 ||
      (mission.historyLog?.episodeIds?.length || 0) >= 1
  );
  const englishRequired = isEnglishRequired(todayStr);
  const vocab3xEligible = Boolean(
    mission.vocabChecks?.morning && mission.vocabChecks?.afternoon && mission.vocabChecks?.night
  ) && (!englishRequired || Boolean(englishWordsDone));

  const vt = mission.vocabTimers;
  const totalVocabSec =
    getLiveElapsedSec(vt?.morning?.elapsedSec, vt?.morning?.runningSinceMs, nowMs) +
    getLiveElapsedSec(vt?.afternoon?.elapsedSec, vt?.afternoon?.runningSinceMs, nowMs) +
    getLiveElapsedSec(vt?.night?.elapsedSec, vt?.night?.runningSinceMs, nowMs);
  const vocab30mEligible = vocab3xEligible && totalVocabSec >= 30 * 60;

  const allBlocksDone =
    blockIds.length > 0 && blockIds.every((id) => mission.blocks?.[id]?.status === 'done');
  const totalBlockSec = blockIds.reduce((sum, id) => {
    const b = mission.blocks?.[id];
    return sum + getLiveElapsedSec(b?.elapsedSec, b?.runningSinceMs, nowMs);
  }, 0);
  const blocksEligible =
    allBlocksDone && totalBlockSec >= targetBlockTotalSec && (!englishRequired || isEnglishBlockDone(mission.blocks));

  const specs: Array<{ key: string; label: string; points: number; eligible: boolean }> = [
    { key: drillsKey, label: '每日网站刷题（9 大核心模块全通关）', points: 4, eligible: drillsEligible },
    { key: historyKey, label: '希腊历史故事（双语听读 + 练习册小测 1 集及以上）', points: 1, eligible: historyEligible },
    { key: vocab3xKey, label: englishRequired ? '完成 3 次背单词打卡，并背完英语单词' : '完成 3 次背单词打卡', points: 4, eligible: vocab3xEligible },
    { key: vocab30mKey, label: '3 次背单词累计满 30 分钟加奖', points: 1, eligible: vocab30mEligible },
    {
      key: blocksKey,
      label: `三大区块全部通关且满 ${Math.round(targetBlockTotalSec / 60)} 分钟${englishRequired ? '，并做完区块四英语' : ''}`,
      points: 10,
      eligible: blocksEligible,
    },
  ];

  let newlyEarnedXp = 0;
  const nextDailyRewardsAwarded = { ...existing };

  const items: DailyXpMilestoneItem[] = specs.map((s) => {
    const already = Boolean(existing[s.key]);
    if (!already && s.eligible) {
      newlyEarnedXp += s.points;
      nextDailyRewardsAwarded[s.key] = true;
    }
    return {
      key: s.key,
      label: s.label,
      points: s.points,
      awarded: Boolean(nextDailyRewardsAwarded[s.key]),
      eligible: s.eligible,
    };
  });

  const reportExportKey = `${todayStr}:report_png`;
  const reportExportRequired = todayStr >= REPORT_EXPORT_GATE_START_DATE;
  const reportExported = Boolean(mission.reportExportedAt || existing[reportExportKey]);

  const earnedBaseToday = items.reduce((sum, it) => sum + (it.awarded ? it.points : 0), 0);
  if (reportExportRequired) {
    if (reportExported && !existing[reportExportKey]) {
      nextDailyRewardsAwarded[reportExportKey] = true;
    }
    items.push({
      key: reportExportKey,
      label: '导出今日高清 PNG 日报（解锁当日满分与 Combo 必做）',
      points: 0,
      awarded: Boolean(nextDailyRewardsAwarded[reportExportKey] || reportExported),
      eligible: reportExported,
      isGateOnly: true,
    });
  }

  const comboInfo = getFullScoreComboInfo(nextDailyRewardsAwarded, todayStr, makeupRequests);

  // 当基础 5 项全部达成（满 20 分）且已完成今日高清 PNG 日报导出，才记录 full_20 并发放当日 Combo 倍率加奖（限 1 次）
  const reachedFull20 = earnedBaseToday >= 20 && (!reportExportRequired || reportExported);
  if (reachedFull20) {
    nextDailyRewardsAwarded[full20Key] = true;
    if (!existing[comboBonusKey]) {
      if (comboInfo.comboBonusXp > 0) {
        newlyEarnedXp += comboInfo.comboBonusXp;
      }
      nextDailyRewardsAwarded[comboBonusKey] = true;
    }
  }

  const comboBonusAwarded = Boolean(nextDailyRewardsAwarded[comboBonusKey]);
  const earnedToday = earnedBaseToday + (comboBonusAwarded ? comboInfo.comboBonusXp : 0);

  return {
    breakdown: {
      items,
      earnedBaseToday,
      reportExportRequired,
      reportExported,
      fullScoreReached: reachedFull20,
      comboBonusAwarded,
      comboBonusXp: comboInfo.comboBonusXp,
      comboDay: comboInfo.comboDay,
      comboMultiplier: comboInfo.multiplier,
      priorFullScoreStreak: comboInfo.priorFullScoreStreak,
      earnedToday,
      maxBaseDaily: 20,
      maxDaily: comboInfo.maxDailyWithCombo,
    },
    newlyEarnedXp,
    nextDailyRewardsAwarded,
  };
}

export function calculateMissionStreak(
  missions: Record<string, DailyMissionRecord> | undefined,
  todayStr: string,
  makeupRequests?: MakeupCheckInMap
): number {
  if (!missions) return 0;
  let streak = 0;
  let cursor = todayStr;
  for (let i = 0; i < 120; i++) {
    const rec = missions[cursor];
    const isDayDone = Boolean(rec?.parentApproval?.approved || isMissionDayDone(cursor, rec?.blocks));
    if (isDayDone) {
      streak++;
      cursor = addDaysStr(cursor, -1);
    } else if (isMakeupApproved(makeupRequests, cursor)) {
      // 家长已同意补卡的日期顺延衔接，保连胜不断但不多算真实通关天数
      cursor = addDaysStr(cursor, -1);
    } else if (i === 0) {
      // Today not finished yet — check yesterday
      cursor = addDaysStr(cursor, -1);
    } else {
      break;
    }
  }
  return streak;
}

export function speakGreekWord(text: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'el-GR';
    const voices = window.speechSynthesis.getVoices();
    const greekVoice = voices.find((v) => v.lang.includes('el-GR') || v.lang.includes('el_GR'));
    if (greekVoice) utterance.voice = greekVoice;
    window.speechSynthesis.speak(utterance);
  } catch {
    // ignore speech synthesis errors
  }
}
