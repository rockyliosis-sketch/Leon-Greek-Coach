/**
 * 难度升降规则（纯函数，不碰云端）。
 * 四级：1 认得（基础选择题）→ 2 自己写（基础填写题）→ 3 换个情境用（拔高题）→ 4 综合题（全希腊语、多步）。
 * 同级或更难的题连对 2 道升一级，答错降一级；近 12 题正确率高于 90% 升得快，低于 60% 先补基础。
 */
export type Lv = 1 | 2 | 3 | 4;

export const LEVEL_LABEL: Record<Lv, string> = {
  1: '认得',
  2: '自己写出来',
  3: '换个情境用',
  4: '综合题',
};

interface LeveledQuestion {
  id: string;
  tier?: 'base' | 'extension';
  qType: string;
  hard?: boolean;
}

export interface LevelState {
  lv?: Lv;
  /** 当前级别已经连对几道 */
  lvUp?: number;
}

export const questionLevel = (q: Omit<LeveledQuestion, 'id'>): Lv =>
  q.tier === 'extension' ? (q.hard ? 4 : 3) : q.qType === 'choice' ? 1 : 2;

const TRACK_LEN = 12;
const TRACK_MIN = 8;

export const trackKey = (grade: number, subject: string) => `g${grade}-${subject}`;

export const pushTrack = (track: string | undefined, ok: boolean) =>
  `${track || ''}${ok ? '1' : '0'}`.slice(-TRACK_LEN);

/** 近 12 题的状态：hot 高于 90%，cold 低于 60%；不足 8 题不下结论 */
export function trackMood(track?: string): 'hot' | 'cold' | 'normal' {
  const t = track || '';
  if (t.length < TRACK_MIN) return 'normal';
  const rate = [...t].filter((c) => c === '1').length / t.length;
  return rate > 0.9 ? 'hot' : rate < 0.6 ? 'cold' : 'normal';
}

/** 刚进入一个阶段时从哪一级开始 */
export function startLevel(stage: string, track?: string): Lv {
  const mood = trackMood(track);
  if (stage === 'extension') return mood === 'hot' ? 4 : 3;
  return mood === 'hot' ? 2 : 1;
}

export function nextLevel(params: {
  state: LevelState;
  stage: string;
  question: Omit<LeveledQuestion, 'id'>;
  ok: boolean;
  track?: string;
}): Required<LevelState> {
  const { state, stage, question, ok, track } = params;
  const mood = trackMood(track);
  const cap: Lv = stage === 'extension' ? 4 : 2;
  const lv = Math.min(cap, state.lv ?? startLevel(stage, track)) as Lv;
  const qLv = questionLevel(question);
  if (!ok) {
    const down = Math.max(1, Math.min(lv, qLv) - 1);
    return { lv: (mood === 'cold' ? Math.min(down, 2) : down) as Lv, lvUp: 0 };
  }
  // 比当前级别容易的题，做对不算升级
  if (qLv < lv) return { lv, lvUp: state.lvUp || 0 };
  const up = (state.lvUp || 0) + 1;
  if (lv < cap && up >= (mood === 'hot' ? 1 : 2)) return { lv: (lv + 1) as Lv, lvUp: 0 };
  return { lv, lvUp: Math.min(up, 2) };
}

/** 最接近当前级别的题先出；一样近时先出容易的。跳过的排最后。原顺序不乱，刷新也不会变 */
export function orderByLevel<T extends LeveledQuestion & { skips?: number }>(list: T[], lv: Lv): T[] {
  const rank = (q: T) => (q.skips || 0) * 100 + Math.abs(questionLevel(q) - lv) * 10 + questionLevel(q);
  return list
    .map((q, i) => ({ q, i, r: rank(q) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.q);
}

export const PLACEMENT_COUNT = 6;

/** 6 道摸底题，至少 3 道要自己写；填写题不够就不摸底 */
export function pickPlacement<T extends LeveledQuestion>(baseQs: T[]): T[] {
  const write = baseQs.filter((q) => q.qType !== 'choice');
  const choice = baseQs.filter((q) => q.qType === 'choice');
  if (baseQs.length <= PLACEMENT_COUNT || write.length < 3) return [];
  const w = write.slice(0, Math.max(3, PLACEMENT_COUNT - choice.length));
  return [...choice.slice(0, PLACEMENT_COUNT - w.length), ...w];
}

/**
 * 能不能靠摸底全对跳过基础档：
 * 三年级语文、历史都可以（家长 2026-12-26 定）；三年级数学另有 8 题免修；四年级要近期正确率高于 90%。
 */
export function placementAllowed(sec: { grade: number; subject: string }, track?: string): boolean {
  if (sec.grade === 3) return sec.subject !== 'math';
  return trackMood(track) === 'hot';
}
