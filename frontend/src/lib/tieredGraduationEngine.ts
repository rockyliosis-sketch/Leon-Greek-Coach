import sectionsIndexRaw from '../data/static_sections_index.json';
import type {
  AdaptiveMasteryQuestion,
  AdaptiveMasteryState,
  SharedState,
  TieredSectionProgress,
} from '../dbService';
import { addDaysStr } from './dailyMissionHelpers';
import { loadStaticWorkbookBank, type StaticWorkbookQuestion } from './staticWorkbookBankLoader';
import {
  nextLevel,
  orderByLevel,
  pickPlacement,
  placementAllowed,
  startLevel,
  trackKey,
} from './difficulty';
import { getBookById } from './textbookService';

export interface IndexedSectionMeta {
  sectionId: string;
  bookId: string;
  grade: 3 | 4;
  subject: 'glossa' | 'math' | 'istoria' | 'agglika';
  unit: number;
  unitTitle: string;
  fromPage: number;
  toPage: number;
  tbBookId: string;
  tbFrom: number;
  tbTo: number;
  baseCount: number;
  extCount: number;
}

const G3_BOOK_ORDER = [
  'g3-glossa-wb-a',
  'g3-glossa-wb-b',
  'g3-math-wb-a',
  'g3-math-wb-b',
  'g3-math-wb-g',
  'g3-math-wb-d',
  'g3-istoria-wb',
] as const;

const G4_BOOK_ORDER = [
  'g4-glossa-wb-a',
  'g4-glossa-wb-b',
  'g4-math-wb-a',
  'g4-math-wb-b',
  'g4-math-wb-g',
  'g4-math-wb-d',
  'g4-istoria-wb',
  'g4-agglika',
  'g4-agglika-wb',
] as const;

const ALL_INDEXED_SECTIONS: IndexedSectionMeta[] = (() => {
  const books = ((sectionsIndexRaw as any)?.books || {}) as Record<
    string,
    {
      grade: 3 | 4;
      subject: 'glossa' | 'math' | 'istoria' | 'agglika';
      sections: Array<{
        id: string;
        u: number;
        t: string;
        fp: number;
        tp: number;
        tb: string;
        tf: number;
        tt: number;
        b: number;
        e: number;
      }>;
    }
  >;
  const list: IndexedSectionMeta[] = [];
  for (const [bookId, info] of Object.entries(books)) {
    for (const s of info.sections || []) {
      list.push({
        sectionId: s.id,
        bookId,
        grade: info.grade,
        subject: info.subject,
        unit: s.u,
        unitTitle: s.t,
        fromPage: s.fp,
        toPage: s.tp,
        tbBookId: s.tb,
        tbFrom: s.tf,
        tbTo: s.tt,
        baseCount: s.b,
        extCount: s.e,
      });
    }
  }
  return list;
})();

const SECTION_BY_ID = new Map<string, IndexedSectionMeta>(
  ALL_INDEXED_SECTIONS.map((s) => [s.sectionId, s])
);

export function getAllIndexedSections(filter?: {
  grade?: 3 | 4;
  subject?: 'glossa' | 'math' | 'istoria' | 'agglika';
  bookId?: string;
}): IndexedSectionMeta[] {
  return ALL_INDEXED_SECTIONS.filter((s) => {
    if (filter?.grade && s.grade !== filter.grade) return false;
    if (filter?.subject && s.subject !== filter.subject) return false;
    if (filter?.bookId && s.bookId !== filter.bookId) return false;
    return true;
  });
}

export function getSectionMetaById(sectionId?: string | null): IndexedSectionMeta | null {
  if (!sectionId) return null;
  return SECTION_BY_ID.get(sectionId) || null;
}

/** 85% 题量要求（向上取整，最少 1 题） */
export function requiredCount85(totalInTier: number): number {
  if (totalInTier <= 0) return 0;
  return Math.max(1, Math.ceil(totalInTier * 0.85));
}

/**
 * 判断三年级数学某小节是否具备「4 base + 4 ext = 8 题 100% 满分免修」资格：
 * 仅限 grade === 3 && subject === 'math' 且 baseCount >= 4 && extCount >= 4。
 * 三年级希腊语和三年级历史严格禁止免修（Leon 三年级课堂未听懂，必须逐节 85%/80% 刷透）。
 */
export function supportsFastProbeExemption(sec: IndexedSectionMeta): boolean {
  return sec.grade === 3 && sec.subject === 'math' && sec.baseCount >= 4 && sec.extCount >= 4;
}

export function getInitialSectionProgress(
  sec: IndexedSectionMeta,
  todayStr: string
): TieredSectionProgress {
  return {
    sectionId: sec.sectionId,
    bookId: sec.bookId,
    grade: sec.grade,
    subject: sec.subject,
    stage: supportsFastProbeExemption(sec) ? 'probe' : 'base',
    // 三年级为旧课复习不需要强制拦截新课前哨卡；四年级新课默认 preReadDone = false（须先看对应电子课本页认词）
    preReadDone: sec.grade === 3,
    okIds: [],
    wrongIds: [],
    updatedAt: todayStr,
  };
}

export function getEffectiveSectionProgress(
  mastery: AdaptiveMasteryState,
  sec: IndexedSectionMeta,
  todayStr: string
): TieredSectionProgress {
  const saved = mastery.tieredSections?.[sec.sectionId];
  if (!saved) {
    return getInitialSectionProgress(sec, todayStr);
  }
  return {
    ...saved,
    sectionId: sec.sectionId,
    bookId: sec.bookId,
    grade: sec.grade,
    subject: sec.subject,
    okIds: Array.isArray(saved.okIds) ? saved.okIds : [],
    wrongIds: Array.isArray(saved.wrongIds) ? saved.wrongIds : [],
  };
}

function toMasteryQuestion(
  q: StaticWorkbookQuestion,
  sourceKind: 'g3_graduation' | 'g4_frontier',
  sectionId: string,
  createdDate: string,
  isRemedialRetry = false
): AdaptiveMasteryQuestion {
  return {
    id: q.id,
    sourceKind,
    tier: q.tier,
    ...(q.hard ? { hard: true } : {}),
    sectionId,
    isRemedialRetry: isRemedialRetry ? true : undefined,
    subject: q.subject,
    grade: q.grade,
    bookId: q.bookId,
    fromPage: q.fromPage,
    toPage: q.toPage,
    conceptSlug: q.conceptSlug,
    topicZh: isRemedialRetry ? `【错题达标重测】${q.topicZh}` : q.topicZh,
    qType: q.qType,
    promptEl: q.promptEl,
    promptZh: q.promptZh,
    options: q.options || [],
    answerIndex: typeof q.answerIndex === 'number' ? q.answerIndex : -1,
    expectedAnswer: q.expectedAnswer,
    acceptableAnswers: q.acceptableAnswers?.length ? q.acceptableAnswers : [q.expectedAnswer],
    keyTerms: q.keyTerms || [],
    explanation: q.explanation,
    followUp: q.followUp,
    createdDate,
  };
}

/** 拉取某个具体 sectionId 的全部静态主干题（分 base 与 extension） */
export async function loadSectionQuestions(sectionId: string): Promise<{
  sec: IndexedSectionMeta;
  baseQs: StaticWorkbookQuestion[];
  extQs: StaticWorkbookQuestion[];
  allKeyTerms: Array<{ el: string; zh: string }>;
} | null> {
  const sec = getSectionMetaById(sectionId);
  if (!sec) return null;
  const bank = await loadStaticWorkbookBank(sec.bookId);
  if (!bank) return null;
  const inSec = bank.questions.filter(
    (q) => !q.retired && q.unit === sec.unit && q.fromPage === sec.fromPage && q.toPage === sec.toPage
  );
  const baseQs = inSec.filter((q) => q.tier === 'base');
  const extQs = inSec.filter((q) => q.tier === 'extension');
  const seenEl = new Set<string>();
  const allKeyTerms: Array<{ el: string; zh: string }> = [];
  for (const q of inSec) {
    for (const kt of q.keyTerms || []) {
      const k = kt.el.trim().toLowerCase();
      if (k && !seenEl.has(k)) {
        seenEl.add(k);
        allKeyTerms.push(kt);
      }
    }
  }
  return { sec, baseQs, extQs, allKeyTerms };
}

/** 数学免修的 4 道拔高题：有综合题时一半用综合题，免得靠容易题混过去 */
function pickProbeExt(extQs: StaticWorkbookQuestion[]): StaticWorkbookQuestion[] {
  const hard = extQs.filter((q) => q.hard).slice(0, 2);
  return [...extQs.filter((q) => !q.hard).slice(0, 4 - hard.length), ...hard];
}

/** 这一节还在摸底就返回 6 道摸底题；不适用、或已经错过一道基础题，返回空 */
export function activePlacement(
  sec: IndexedSectionMeta,
  progress: TieredSectionProgress,
  baseQs: StaticWorkbookQuestion[],
  track?: string
): StaticWorkbookQuestion[] {
  if (progress.stage !== 'base' || !placementAllowed(sec, track)) return [];
  const wrong = new Set(progress.wrongIds || []);
  return baseQs.some((q) => wrong.has(q.id)) ? [] : pickPlacement(baseQs);
}

export const levelOf = (progress: TieredSectionProgress, track?: string) =>
  progress.lv ?? startLevel(progress.stage, track);

/**
 * 按当前难度重排本节还没做的题；拔高卡住（降到 1、2 级）时，从没做过的基础题里插一道来补。
 * 答错没学完的题不动位置，由调用方放最前。
 */
export async function arrangeSectionQueue(params: {
  sec: IndexedSectionMeta;
  progress: TieredSectionProgress;
  queue: AdaptiveMasteryQuestion[];
  sourceKind: 'g3_graduation' | 'g4_frontier';
  todayStr: string;
  track?: string;
}): Promise<AdaptiveMasteryQuestion[]> {
  const { sec, progress, queue, sourceKind, todayStr, track } = params;
  if (progress.stage === 'probe' || progress.stage === 'graduated') return queue;
  const loaded = await loadSectionQuestions(sec.sectionId);
  if (!loaded) return queue;
  const lv = levelOf(progress, track);
  const alive = new Set([...loaded.baseQs, ...loaded.extQs].map((q) => q.id));
  const list = queue.filter((q) => alive.has(q.id) && (!q.stepDown || lv < 3));

  if (progress.stage === 'base') {
    const placement = new Set(activePlacement(sec, progress, loaded.baseQs, track).map((q) => q.id));
    const sorted = orderByLevel(list, lv);
    return [...sorted.filter((q) => placement.has(q.id) && !q.skips), ...sorted.filter((q) => !placement.has(q.id) || q.skips)];
  }

  const main = orderByLevel(list.filter((q) => !q.stepDown), lv);
  let steps = list.filter((q) => q.stepDown);
  if (lv < 3 && steps.length === 0) {
    const done = new Set([...(progress.okIds || []), ...(progress.wrongIds || []), ...queue.map((q) => q.id)]);
    const pick = orderByLevel(loaded.baseQs.filter((q) => !done.has(q.id)), lv)[0];
    if (pick) steps = [{ ...toMasteryQuestion(pick, sourceKind, sec.sectionId, todayStr), stepDown: true }];
  }
  return [...steps.filter((q) => !q.skips), ...main, ...steps.filter((q) => q.skips)];
}

/** 四年级一节学完后挑 2 道，隔天和第 7 天再考；优先综合题，其次要自己写的 */
export async function pickSectionCheckQuestions(
  sectionId: string,
  todayStr: string,
  count = 2
): Promise<AdaptiveMasteryQuestion[]> {
  const loaded = await loadSectionQuestions(sectionId);
  if (!loaded) return [];
  const weight = (q: StaticWorkbookQuestion) => (q.hard ? 0 : 2) + (q.qType === 'choice' ? 1 : 0);
  return loaded.extQs
    .map((q, i) => ({ q, i }))
    .sort((a, b) => weight(a.q) - weight(b.q) || a.i - b.i)
    .slice(0, count)
    .map(({ q }) => toMasteryQuestion(q, 'g4_frontier', sectionId, todayStr));
}

/**
 * 计算某个小节在当前进度下「下一步该做哪几道题」：
 * - 若已 graduated：返回空数组；
 * - 若 stage === 'probe'（三年级数学 4 base + 4 ext 免修探底）：
 *     先补齐前 4 道 base，若已对满 4 道 base 且 0 错则给前 4 道 ext；
 * - 若 stage === 'base'：
 *     1) 先把尚未尝试过的 base 题派发（保证能刷满 >=85% 乃至 100%）；
 *     2) 若已尝试 >=85%（或全部尝试完）但 okCount / totalTierAttempted < 80%，则派发 wrongIds 中的 base 错题重测（isRemedialRetry=true），直至 okCount >= req85 且 okRate >= 80% 解锁 extension！
 * - 若 stage === 'extension'：
 *     同上对 extension 执行 >=85% 题量 + >=80% 掌握率毕业门禁！
 */
export async function buildNextQuestionsForSection(params: {
  sec: IndexedSectionMeta;
  progress: TieredSectionProgress;
  sourceKind: 'g3_graduation' | 'g4_frontier';
  todayStr: string;
  alreadyQueuedIds?: Set<string>;
  maxBatch?: number;
  track?: string;
}): Promise<AdaptiveMasteryQuestion[]> {
  const {
    sec,
    progress,
    sourceKind,
    todayStr,
    alreadyQueuedIds = new Set<string>(),
    maxBatch = 12,
    track,
  } = params;

  if (progress.stage === 'graduated') return [];
  const loaded = await loadSectionQuestions(sec.sectionId);
  if (!loaded) return [];

  const okSet = new Set(progress.okIds || []);
  const wrongSet = new Set(progress.wrongIds || []);
  const { baseQs, extQs } = loaded;

  if (progress.stage === 'probe' && supportsFastProbeExemption(sec)) {
    const probeBase = baseQs.slice(0, 4);
    const probeExt = pickProbeExt(extQs);
    const pendingProbe = [...probeBase, ...probeExt].filter(
      (q) => !okSet.has(q.id) && !wrongSet.has(q.id) && !alreadyQueuedIds.has(q.id)
    );
    return pendingProbe
      .slice(0, maxBatch)
      .map((q) => toMasteryQuestion(q, sourceKind, sec.sectionId, todayStr, false));
  }

  // 先按难度排好再取题：题量只要求 85%，最不合适的那几道自然不出
  const placement = activePlacement(sec, progress, baseQs, track);
  const placementIds = new Set(placement.map((q) => q.id));
  const tierQs = [
    ...placement,
    ...orderByLevel(progress.stage === 'extension' ? extQs : baseQs, levelOf(progress, track)).filter(
      (q) => !placementIds.has(q.id)
    ),
  ];
  const reqCount = requiredCount85(tierQs.length);
  const tierOk = tierQs.filter((q) => okSet.has(q.id)).length;
  const tierWrong = tierQs.filter((q) => wrongSet.has(q.id));
  const unseenTier = tierQs.filter(
    (q) => !okSet.has(q.id) && !wrongSet.has(q.id) && !alreadyQueuedIds.has(q.id)
  );
  // 原则：三年级（复习补课）严格要求 ≥85% 题量 + ≥80% 正确率；四年级（超前预习）不考正确率，完成 ≥85% 题量并读懂讲解/追问即可推进！
  const isPreviewGrade = sec.grade === 4;

  // 需要再派发多少道新题才能达标
  const out: AdaptiveMasteryQuestion[] = [];
  for (const q of unseenTier) {
    if (out.length >= maxBatch) break;
    const projectedAttempted = tierOk + tierWrong.length + out.length + 1;
    if (isPreviewGrade) {
      if (tierOk + tierWrong.length + out.length >= reqCount) {
        break;
      }
    } else {
      const alreadyMetIfAllNewOk =
        tierOk + out.length >= reqCount &&
        (tierOk + out.length) / Math.max(1, tierOk + tierWrong.length + out.length) >= 0.8;
      if (alreadyMetIfAllNewOk && projectedAttempted > reqCount) {
        break;
      }
    }
    out.push(toMasteryQuestion(q, sourceKind, sec.sectionId, todayStr, false));
  }

  // 仅三年级复习模式在新题不够拉回 80% 正确率时，追加本层错题重测（isRemedialRetry）；四年级超前预习不因正确率强制重刷
  if (!isPreviewGrade && out.length < maxBatch && tierWrong.length > 0) {
    const maxPossibleOkWithoutRetry = tierOk + unseenTier.length;
    const totalIfAllUnseenDone = tierOk + tierWrong.length + unseenTier.length;
    const canPassWithoutRetry =
      maxPossibleOkWithoutRetry >= reqCount &&
      maxPossibleOkWithoutRetry / Math.max(1, totalIfAllUnseenDone) >= 0.8;
    if (!canPassWithoutRetry || unseenTier.length === 0) {
      for (const wq of tierWrong) {
        if (out.length >= maxBatch) break;
        if (alreadyQueuedIds.has(wq.id)) continue;
        out.push(toMasteryQuestion(wq, sourceKind, sec.sectionId, todayStr, true));
      }
    }
  }

  return out;
}

/**
 * 在结算一道静态阶梯题后，精确推进该小节的 TieredSectionProgress 状态机：
 * - probe 阶段（仅三年级数学）：
 *   - 若首答错（!firstTryOk）：立即取消免修，转入 stage = 'base'；
 *   - 若 4 base + 4 ext 共 8 题全部首答对：直接点亮 graduated！
 * - base / extension 阶段：
 *   - 三年级（复习）：须同时满足 attempted >= ceil(0.85 * count) 且 ok / attempted >= 0.80；
 *   - 四年级（超前预习）：不考正确率，完成 attempted >= ceil(0.85 * count)（含错题讲解与变式学习）即可解锁/毕业！
 */
export function evaluateSectionTransitionAfterAnswer(params: {
  sec: IndexedSectionMeta;
  prevProgress: TieredSectionProgress;
  questionId: string;
  tier: 'base' | 'extension';
  firstTryOk: boolean;
  baseQuestionIds: Set<string>;
  extQuestionIds: Set<string>;
  todayStr: string;
  /** 正在摸底的 6 道题；全对就跳过基础档 */
  placementIds?: string[];
}): {
  nextProgress: TieredSectionProgress;
  transitionBanner?: string;
  justUnlockedExtension?: boolean;
  justGraduated?: boolean;
} {
  const {
    sec,
    prevProgress,
    questionId,
    firstTryOk,
    baseQuestionIds,
    extQuestionIds,
    todayStr,
  } = params;

  const isPreviewGrade = sec.grade === 4;
  const okSet = new Set(prevProgress.okIds || []);
  const wrongSet = new Set(prevProgress.wrongIds || []);

  if (firstTryOk) {
    okSet.add(questionId);
    wrongSet.delete(questionId);
  } else if (!okSet.has(questionId)) {
    wrongSet.add(questionId);
  } else {
    // 曾经做对过又重测错了（极少发生）
    okSet.delete(questionId);
    wrongSet.add(questionId);
  }

  const countInSet = (pool: Set<string>, target: Set<string>) => {
    let n = 0;
    pool.forEach((id) => {
      if (target.has(id)) n++;
    });
    return n;
  };

  const baseOk = countInSet(baseQuestionIds, okSet);
  const baseWrong = countInSet(baseQuestionIds, wrongSet);
  const baseAttempted = baseOk + baseWrong;
  const baseReq = requiredCount85(baseQuestionIds.size);

  const extOk = countInSet(extQuestionIds, okSet);
  const extWrong = countInSet(extQuestionIds, wrongSet);
  const extAttempted = extOk + extWrong;
  const extReq = requiredCount85(extQuestionIds.size);

  let nextStage = prevProgress.stage;
  let graduatedViaFastProbe = prevProgress.graduatedViaFastProbe;
  let graduatedDate = prevProgress.graduatedDate;
  let transitionBanner: string | undefined;
  let justUnlockedExtension = false;
  let justGraduated = false;

  if (prevProgress.stage === 'probe') {
    if (!firstTryOk) {
      nextStage = 'base';
      transitionBanner = `🔍 免修探底发现薄弱点！已自动展开《${sec.unitTitle}》完整校内基石（Base 须完成 ≥85% 且正确率 ≥80% 后解锁拔高）！`;
    } else if (baseOk >= 4 && extOk >= 4 && baseWrong === 0 && extWrong === 0) {
      nextStage = 'graduated';
      graduatedViaFastProbe = true;
      graduatedDate = todayStr;
      justGraduated = true;
      transitionBanner = `⚡ 8/8 满分一次全对！三年级数学《${sec.unitTitle}》触发满分免修直接毕业，自动推进下一课！`;
    }
  }

  const placementIds = params.placementIds || [];
  const placementPassed =
    nextStage === 'base' &&
    prevProgress.stage === 'base' &&
    placementIds.length > 0 &&
    baseWrong === 0 &&
    extQuestionIds.size > 0 &&
    placementIds.every((id) => okSet.has(id));

  if (placementPassed) {
    nextStage = 'extension';
    justUnlockedExtension = true;
    transitionBanner = `⚡ ${placementIds.length} 道摸底题全对！《${sec.unitTitle}》跳过剩下的基础题，直接做拔高！`;
  } else if (nextStage === 'base') {
    const acc = baseAttempted > 0 ? baseOk / baseAttempted : 0;
    const basePassed = isPreviewGrade
      ? baseAttempted >= baseReq
      : baseAttempted >= baseReq && acc >= 0.8;
    if (basePassed) {
      if (extQuestionIds.size === 0) {
        nextStage = 'graduated';
        graduatedDate = todayStr;
        justGraduated = true;
        transitionBanner = isPreviewGrade
          ? `🌱 四年级超前探索完成！《${sec.unitTitle}》已练完 ${baseAttempted} 题（预习不计正确率），自动推进下一节！`
          : `🎓 恭喜！《${sec.unitTitle}》完成度与正确率双达标，本节正式毕业！`;
      } else {
        nextStage = 'extension';
        justUnlockedExtension = true;
        transitionBanner = isPreviewGrade
          ? `🔓 四年级新课基石探索完成（已练完 ${baseAttempted} 题，预习不计正确率）！解锁本节【拔高探索 Extension】！`
          : `🔓 校内基石通关（已答对 ${baseOk}/${baseAttempted}，正确率 ${Math.round(acc * 100)}%）！正式解锁本节【示范中学拔高 Extension】！`;
      }
    }
  } else if (nextStage === 'extension') {
    const acc = extAttempted > 0 ? extOk / extAttempted : 0;
    const extPassed = isPreviewGrade
      ? extAttempted >= extReq
      : extAttempted >= extReq && acc >= 0.8;
    if (extPassed) {
      nextStage = 'graduated';
      graduatedDate = todayStr;
      justGraduated = true;
      transitionBanner = isPreviewGrade
        ? `🌱 四年级双阶探索完成！《${sec.unitTitle}》基石与拔高已全部走通（预习不计正确率），自动进入下一节！`
        : `🎓 双阶通关毕业！《${sec.unitTitle}》示范中学拔高答对 ${extOk}/${extAttempted}（${Math.round(acc * 100)}%），本节正式亮绿灯毕业，自动进入下一节！`;
    }
  }

  return {
    nextProgress: {
      ...prevProgress,
      stage: nextStage,
      preReadDone: prevProgress.preReadDone ?? sec.grade === 3,
      okIds: Array.from(okSet),
      wrongIds: Array.from(wrongSet),
      ...(placementPassed ? { baseSkipped: true } : {}),
      graduatedViaFastProbe,
      graduatedDate,
      updatedAt: todayStr,
    },
    transitionBanner,
    justUnlockedExtension,
    justGraduated,
  };
}

export interface SchoolSubjectAnchor {
  bookId: string;
  latestPage: number;
}

export interface G4SchoolAnchors {
  glossa?: SchoolSubjectAnchor;
  math?: SchoolSubjectAnchor;
  istoria?: SchoolSubjectAnchor;
  agglika?: SchoolSubjectAnchor;
}

/** 从近期每日学校作业 / 预习日志中自动提取各科当前在校课本页码，用于将四年级练习对齐到学校当前进度 */
export function extractG4SchoolAnchors(sharedState?: SharedState | null): G4SchoolAnchors {
  const anchors: G4SchoolAnchors = {};
  const missions = sharedState?.daily_missions || {};
  const dates = Object.keys(missions).sort().reverse().slice(0, 21);

  const matchSubject = (rawSubj: string): keyof G4SchoolAnchors | null => {
    const s = String(rawSubj || '');
    if (s.includes('希腊语') || s.includes('Γλώσσα') || s.includes('语文')) return 'glossa';
    if (s.includes('数学') || s.includes('Μαθηματικά')) return 'math';
    if (s.includes('历史') || s.includes('Ιστορία')) return 'istoria';
    if (s.includes('英语') || s.includes('Αγγλικά')) return 'agglika';
    return null;
  };

  const defaultBookBySubj: Record<keyof G4SchoolAnchors, string> = {
    glossa: 'g4-glossa-a',
    math: 'g4-math',
    istoria: 'g4-istoria',
    agglika: 'g4-agglika',
  };

  for (const dt of dates) {
    const m = missions[dt];
    const items = m?.blockLogs?.school?.items || [];
    for (const it of items) {
      const subj = matchSubject(it?.subject || '');
      if (!subj || anchors[subj]) continue;
      const pg = Math.max(Number(it?.toPage) || 0, Number(it?.fromPage) || 0);
      if (pg >= 4) {
        const bk =
          it?.bookId && String(it.bookId).startsWith('g4-')
            ? String(it.bookId)
            : defaultBookBySubj[subj];
        anchors[subj] = { bookId: bk, latestPage: pg };
      }
    }
    const previews = m?.blockLogs?.previews || [];
    for (const pv of previews) {
      const subj = matchSubject(pv?.subject || '');
      if (!subj || anchors[subj]) continue;
      const pg = Math.max(Number(pv?.toPage) || 0, Number(pv?.fromPage) || 0);
      if (pg >= 4) {
        const bk =
          pv?.bookId && String(pv.bookId).startsWith('g4-')
            ? String(pv.bookId)
            : defaultBookBySubj[subj];
        anchors[subj] = { bookId: bk, latestPage: pg };
      }
    }
  }

  return anchors;
}

/** 挑选三年级当前最该推进的下一个未毕业小节（防偏科：严格优先补强薄弱的希腊语与历史，绝不让数学独占） */
export function pickActiveG3Section(
  mastery: AdaptiveMasteryState,
  todayStr: string,
  preferredSubject?: 'glossa' | 'math' | 'istoria'
): IndexedSectionMeta | null {
  void todayStr;
  const g3All = getAllIndexedSections({ grade: 3 }).filter((s) =>
    preferredSubject ? s.subject === preferredSubject : true
  );
  if (g3All.length === 0) return null;

  const subjectPriority: Record<'glossa' | 'istoria' | 'math', number> = {
    glossa: 0,
    istoria: 1,
    math: 2,
  };

  // 计算三科已毕业比例，防止数学大幅超前而把语/史甩在后面
  const subjects: Array<'glossa' | 'math' | 'istoria'> = ['glossa', 'istoria', 'math'];
  const ratioBySubj: Record<'glossa' | 'math' | 'istoria', number> = {
    glossa: 0,
    math: 0,
    istoria: 0,
  };
  for (const subj of subjects) {
    const secs = g3All.filter((s) => s.subject === subj);
    const gradCnt = secs.filter(
      (s) => mastery.tieredSections?.[s.sectionId]?.stage === 'graduated'
    ).length;
    ratioBySubj[subj] = secs.length > 0 ? gradCnt / secs.length : 1;
  }

  // 1) 若已有正在半途推进中（已有已做题但未毕业）的小节：
  //    按「希腊语 > 历史 > 数学」排序，且若数学毕业率明显领先语/史（超前 >= 6%），不让半途数学插队压住语/史！
  const inProgressList = g3All
    .filter((s) => {
      const p = mastery.tieredSections?.[s.sectionId];
      return (
        p &&
        p.stage !== 'graduated' &&
        ((p.okIds?.length || 0) > 0 || (p.wrongIds?.length || 0) > 0)
      );
    })
    .sort((a, b) => {
      const pa = subjectPriority[a.subject as 'glossa' | 'istoria' | 'math'] ?? 9;
      const pb = subjectPriority[b.subject as 'glossa' | 'istoria' | 'math'] ?? 9;
      return pa - pb;
    });

  if (inProgressList.length > 0) {
    const top = inProgressList[0];
    const mathTooFarAhead =
      !preferredSubject &&
      top.subject === 'math' &&
      ratioBySubj.math > Math.min(ratioBySubj.glossa, ratioBySubj.istoria) + 0.06;
    if (!mathTooFarAhead) {
      return top;
    }
  }

  // 2) 未锁定单科：按「补短板加权毕业比例」严格轮转（希腊语权重最高，历史次之，数学只有当语/史追上来才轮到）
  if (!preferredSubject) {
    const scored = subjects
      .map((subj) => {
        const secs = g3All.filter((s) => s.subject === subj);
        const nextUnfinished = secs.find(
          (s) => mastery.tieredSections?.[s.sectionId]?.stage !== 'graduated'
        );
        // 语 0.00 / 史 +0.02 / 数 +0.15：彻底堵死数学一路独走、语史归零的偏科漏洞
        const weightAdjust = subj === 'glossa' ? 0 : subj === 'istoria' ? 0.02 : 0.15;
        const effectiveScore = ratioBySubj[subj] + weightAdjust;
        return { subj, ratio: effectiveScore, nextUnfinished };
      })
      .filter((x) => Boolean(x.nextUnfinished))
      .sort((a, b) => a.ratio - b.ratio);

    if (scored.length > 0 && scored[0].nextUnfinished) {
      return scored[0].nextUnfinished;
    }
  }

  return (
    g3All.find((s) => mastery.tieredSections?.[s.sectionId]?.stage !== 'graduated') || null
  );
}

/** 结合学校当前课本页码，为一门四年级学科挑选最贴合课堂进度的未毕业小节（学完当前与后续后自动回头补清前置未毕业小节） */
function pickSchoolAlignedSectionForSubject(
  secs: IndexedSectionMeta[],
  mastery: AdaptiveMasteryState,
  anchor?: SchoolSubjectAnchor
): IndexedSectionMeta | null {
  const unfinished = secs.filter(
    (s) => mastery.tieredSections?.[s.sectionId]?.stage !== 'graduated'
  );
  if (unfinished.length === 0) return null;

  const isInProgress = (s: IndexedSectionMeta) => {
    const p = mastery.tieredSections?.[s.sectionId];
    return Boolean(
      p &&
        p.stage !== 'graduated' &&
        (Boolean(p.preReadDone) || (p.okIds?.length || 0) > 0 || (p.wrongIds?.length || 0) > 0)
    );
  };

  if (anchor && anchor.latestPage >= 6) {
    const glossaOrder: Record<string, number> = {
      'g4-glossa-a': 0,
      'g4-glossa-b': 100,
      'g4-glossa-g': 200,
    };
    const absPage = (bookId: string, page: number) => (glossaOrder[bookId] || 0) + page;
    const anchorAbs = absPage(anchor.bookId, anchor.latestPage);

    // 1) 优先完成「处于学校当前进度窗口 [anchor-8, anchor+16] 内」且已开刷的半途小节
    const inWindow = unfinished.filter((s) => {
      const sStart = absPage(s.tbBookId, s.tbFrom);
      const sEnd = absPage(s.tbBookId, s.tbTo);
      return sEnd >= anchorAbs - 8 && sStart <= anchorAbs + 16;
    });
    const inWindowActive = inWindow.find(isInProgress);
    if (inWindowActive) return inWindowActive;
    if (inWindow.length > 0) return inWindow[0];

    // 2) 若当前窗口内小节已全部毕业，优先顺着学校进度向后超前
    const ahead = unfinished.filter((s) => absPage(s.tbBookId, s.tbFrom) >= anchorAbs - 8);
    const aheadActive = ahead.find(isInProgress);
    if (aheadActive) return aheadActive;
    if (ahead.length > 0) return ahead[0];
  }

  // 3) 若后续章节已全部通关（或暂无学校页码记录），自动回扫所有尚未毕业的早先小节，保证全册 100% 通关不留死角
  const anyActive = unfinished.find(isInProgress);
  if (anyActive) return anyActive;
  return unfinished[0];
}

/** 挑选四年级当前最该推进的下一个未毕业小节（自动对齐学校当前页码 + 语/数/史/英全科加权均衡推进，绝不偏科） */
export function pickActiveG4Section(
  mastery: AdaptiveMasteryState,
  todayStr: string,
  preferredSubject?: 'glossa' | 'math' | 'istoria' | 'agglika',
  schoolAnchors?: G4SchoolAnchors
): IndexedSectionMeta | null {
  void todayStr;
  const allowedSubjects: Array<'glossa' | 'math' | 'istoria' | 'agglika'> = preferredSubject
    ? [preferredSubject]
    : ['glossa', 'math', 'istoria']; // 英语只在「学校英语 6 题」里出，免得两处重复

  const g4Pool = getAllIndexedSections({ grade: 4 }).filter((s) =>
    allowedSubjects.includes(s.subject)
  );
  if (g4Pool.length === 0) return null;

  if (preferredSubject) {
    return pickSchoolAlignedSectionForSubject(
      g4Pool,
      mastery,
      schoolAnchors?.[preferredSubject]
    );
  }

  // 全科加权均衡推进：四年级希腊语权重最高(0.00)，数学(+0.04)，历史(+0.08)，英语(+0.12)
  // 若某科已有「学校当前窗口内」半途未毕业小节，按语>史>数>英优先把它做完毕业
  const subjWeights: Record<'glossa' | 'math' | 'istoria' | 'agglika', number> = {
    glossa: 0,
    math: 0.04,
    istoria: 0.08,
    agglika: 0.12,
  };

  const candidates = allowedSubjects
    .map((subj) => {
      const secs = g4Pool.filter((s) => s.subject === subj);
      const gradCnt = secs.filter(
        (s) => mastery.tieredSections?.[s.sectionId]?.stage === 'graduated'
      ).length;
      const nextSec = pickSchoolAlignedSectionForSubject(secs, mastery, schoolAnchors?.[subj]);
      const p = nextSec ? mastery.tieredSections?.[nextSec.sectionId] : undefined;
      const started = Boolean(
        p &&
          p.stage !== 'graduated' &&
          ((p.okIds?.length || 0) > 0 || (p.wrongIds?.length || 0) > 0)
      );
      const ratio = secs.length > 0 ? gradCnt / secs.length : 1;
      // 如果数学毕业比例已高于语文 + 5%，不让半途数学抢在语文前面
      const score = ratio + subjWeights[subj] - (started && subj !== 'math' ? 0.03 : 0);
      return { subj, score, nextSec };
    })
    .filter((x) => Boolean(x.nextSec))
    .sort((a, b) => a.score - b.score);

  if (candidates.length > 0 && candidates[0].nextSec) {
    return candidates[0].nextSec;
  }

  return (
    g4Pool.find((s) => mastery.tieredSections?.[s.sectionId]?.stage !== 'graduated') || null
  );
}

export interface G3GraduationDashboardSummary {
  totalSections: number;
  graduatedSections: number;
  bySubject: Record<
    'glossa' | 'math' | 'istoria',
    {
      totalSections: number;
      graduatedSections: number;
      fastExemptCount: number;
      remainingEstimatedQuestions: number;
    }
  >;
  remainingTotalQuestions: number;
  avgDailyQuestions7d: number;
  estimatedDaysLeft: number;
  estimatedGraduationDate: string;
  allGraduated: boolean;
}

/** 实时计算「🎓 三年级毕业进度仪表盘 & 预计毕业日期」 */
export function computeG3GraduationSummary(
  mastery: AdaptiveMasteryState,
  todayStr: string
): G3GraduationDashboardSummary {
  const g3All = getAllIndexedSections({ grade: 3 });
  const bySubject: G3GraduationDashboardSummary['bySubject'] = {
    glossa: { totalSections: 0, graduatedSections: 0, fastExemptCount: 0, remainingEstimatedQuestions: 0 },
    math: { totalSections: 0, graduatedSections: 0, fastExemptCount: 0, remainingEstimatedQuestions: 0 },
    istoria: { totalSections: 0, graduatedSections: 0, fastExemptCount: 0, remainingEstimatedQuestions: 0 },
  };

  let remainingTotalQuestions = 0;
  let graduatedSections = 0;

  for (const s of g3All) {
    if (s.subject === 'agglika') continue;
    const bucket = bySubject[s.subject];
    bucket.totalSections += 1;
    const p = mastery.tieredSections?.[s.sectionId];
    if (p?.stage === 'graduated') {
      bucket.graduatedSections += 1;
      graduatedSections += 1;
      if (p.graduatedViaFastProbe) bucket.fastExemptCount += 1;
      continue;
    }

    const reqBase = requiredCount85(s.baseCount);
    const reqExt = requiredCount85(s.extCount);
    const doneCnt = (p?.okIds?.length || 0);
    // 三年级数学约半数课可走 8 题免修，平均每未做课折算 12 题；语/史严格按 85% 全刷折算
    const fullReq =
      s.subject === 'math' && (!p || p.stage === 'probe')
        ? Math.min(reqBase + reqExt, 12)
        : reqBase + reqExt;
    const rem = Math.max(1, fullReq - doneCnt);
    bucket.remainingEstimatedQuestions += rem;
    remainingTotalQuestions += rem;
  }

  // 计算近 7 天真实日均完成三年级题量（首周数据不足时采用保底 15 题/天估算）
  const stats = mastery.dailySolvedStats || {};
  let sum7d = 0;
  let activeDays = 0;
  for (let i = 0; i < 7; i++) {
    const d = addDaysStr(todayStr, -i);
    const cnt = Number(stats[d]?.g3) || 0;
    if (cnt > 0) {
      sum7d += cnt;
      activeDays += 1;
    }
  }
  const measuredAvg = activeDays >= 2 ? sum7d / 7 : sum7d > 0 ? Math.max(14, sum7d) : 15;
  const avgDailyQuestions7d = Math.max(8, Math.round(measuredAvg * 10) / 10);
  const allGraduated = graduatedSections >= g3All.length;
  const estimatedDaysLeft = allGraduated
    ? 0
    : Math.max(1, Math.ceil(remainingTotalQuestions / avgDailyQuestions7d));
  const estimatedGraduationDate = allGraduated
    ? todayStr
    : addDaysStr(todayStr, estimatedDaysLeft);

  return {
    totalSections: g3All.length,
    graduatedSections,
    bySubject,
    remainingTotalQuestions,
    avgDailyQuestions7d,
    estimatedDaysLeft,
    estimatedGraduationDate,
    allGraduated,
  };
}

export interface G4FrontierLeadSummary {
  glossaGraduated: number;
  glossaTotal: number;
  mathGraduated: number;
  mathTotal: number;
  istoriaGraduated: number;
  istoriaTotal: number;
  agglikaGraduated: number;
  agglikaTotal: number;
  /** 四科合计：隔天和第 7 天检查都通过的节数 / 已学完的节数 */
  masteredSections: number;
  finishedSections: number;
  glossaLeadLabel: string;
  mathLeadLabel: string;
  avgDailyG4Questions7d: number;
  estimatedDualCoreFinishDate: string;
}

/** 把分册页码折算成全年累计页（四年级语言 Α 96 页 + Β 108 页 + Γ；其他学科只有一册） */
function cumulativePage(bookId: string, page: number): number {
  if (bookId === 'g4-glossa-g') return 96 + 108 + page;
  if (bookId === 'g4-glossa-b') return 96 + page;
  return page;
}

/**
 * 「领先 / 落后学校几页」：拿已学完的最远一节和学校最新页比。
 * 排课会跳到学校进度附近，前面留有没补的小节；从前拿「第一个没学完的小节」去比，
 * 明明学到学校前面了，却显示「仅差 67 页，追赶中」。
 */
function describeLead(
  secs: IndexedSectionMeta[],
  mastery: AdaptiveMasteryState,
  school: { bookId: string; latestPage: number }
): string {
  const endOf = (s: IndexedSectionMeta) => cumulativePage(s.tbBookId, s.tbTo);
  const isDone = (s: IndexedSectionMeta) =>
    mastery.tieredSections?.[s.sectionId]?.stage === 'graduated';
  const done = secs.filter(isDone);
  if (done.length === 0) return '还没学完第一节，加油起步！';
  const far = done.reduce((a, b) => (endOf(b) > endOf(a) ? b : a));
  const diff = endOf(far) - cumulativePage(school.bookId, school.latestPage);
  const gaps = secs.filter((s) => !isDone(s) && endOf(s) < endOf(far)).length;
  const gapNote = gaps > 0 ? ` · 前面还有 ${gaps} 节待补` : '';
  const where = `已学到《${getBookById(far.tbBookId)?.shortTitle || '课本'}》P.${far.tbTo}`;
  if (diff > 0) return `领先学校 ${diff} 页（${where}${gapNote}）`;
  if (diff === 0) return `和学校同步（${where}${gapNote}）`;
  return `离学校还差 ${-diff} 页（${where}${gapNote}）`;
}

/** 计算区块三「🚀 四年级超前领跑学校进度 & 双主科通关预测」 */
export function computeG4FrontierLeadSummary(
  sharedState: SharedState,
  mastery: AdaptiveMasteryState,
  todayStr: string,
  schoolGlossa: { bookId: string; latestPage: number },
  schoolMath: { bookId: string; latestPage: number }
): G4FrontierLeadSummary {
  const countSubj = (subj: 'glossa' | 'math' | 'istoria' | 'agglika') => {
    const secs = getAllIndexedSections({ grade: 4, subject: subj });
    const grad = secs.filter(
      (s) => mastery.tieredSections?.[s.sectionId]?.stage === 'graduated'
    ).length;
    return { grad, total: secs.length, secs };
  };

  const gl = countSubj('glossa');
  const ma = countSubj('math');
  const hi = countSubj('istoria');
  const en = countSubj('agglika');

  const glossaLeadLabel = describeLead(gl.secs, mastery, schoolGlossa);
  const mathLeadLabel = describeLead(ma.secs, mastery, schoolMath);

  // 估算四年级双主科剩余题量与预计学完日期
  let remDualCoreQs = 0;
  for (const s of [...gl.secs, ...ma.secs]) {
    const p = mastery.tieredSections?.[s.sectionId];
    if (p?.stage === 'graduated') continue;
    const req = requiredCount85(s.baseCount) + requiredCount85(s.extCount);
    remDualCoreQs += Math.max(1, req - (p?.okIds?.length || 0));
  }

  const stats = mastery.dailySolvedStats || {};
  let sum7d = 0;
  let activeDays = 0;
  for (let i = 0; i < 7; i++) {
    const d = addDaysStr(todayStr, -i);
    const cnt = Number(stats[d]?.g4) || 0;
    if (cnt > 0) {
      sum7d += cnt;
      activeDays += 1;
    }
  }
  const avgDailyG4Questions7d = Math.max(
    8,
    Math.round((activeDays >= 2 ? sum7d / 7 : sum7d > 0 ? Math.max(12, sum7d) : 12) * 10) / 10
  );
  const daysLeft = remDualCoreQs <= 0 ? 0 : Math.ceil(remDualCoreQs / avgDailyG4Questions7d);
  const estimatedDualCoreFinishDate = addDaysStr(todayStr, daysLeft);

  void sharedState;
  void G3_BOOK_ORDER;
  void G4_BOOK_ORDER;

  return {
    glossaGraduated: gl.grad,
    glossaTotal: gl.total,
    mathGraduated: ma.grad,
    mathTotal: ma.total,
    istoriaGraduated: hi.grad,
    istoriaTotal: hi.total,
    agglikaGraduated: en.grad,
    agglikaTotal: en.total,
    masteredSections: [gl, ma, hi, en].flatMap((x) => x.secs).filter((s) => mastery.tieredSections?.[s.sectionId]?.masteredDate).length,
    finishedSections: gl.grad + ma.grad + hi.grad + en.grad,
    glossaLeadLabel,
    mathLeadLabel,
    avgDailyG4Questions7d,
    estimatedDualCoreFinishDate,
  };
}

const textRank = (text: string): number => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  return (h ^ (h >>> 13)) >>> 0;
};

/**
 * 从已毕业的三年级小节里抽几道选择题回头复习。同一天结果恒定（只看今天之前毕业的小节）。
 * 每天轮 count 个小节、每节各出一道，尽量不碰最近做过的。
 */
export async function pickGraduatedReviewQuestions(params: {
  mastery: AdaptiveMasteryState;
  subject: 'glossa' | 'istoria';
  todayStr: string;
  count: number;
  isSeen: (q: StaticWorkbookQuestion) => boolean;
}): Promise<StaticWorkbookQuestion[]> {
  const { mastery, subject, todayStr, count, isSeen } = params;
  const secs = getAllIndexedSections({ grade: 3, subject })
    .filter((s) => {
      const p = mastery.tieredSections?.[s.sectionId];
      return p?.stage === 'graduated' && String(p.graduatedDate || '') < todayStr;
    })
    .sort((a, b) => textRank(`${todayStr}:${a.sectionId}`) - textRank(`${todayStr}:${b.sectionId}`));
  const lists = await Promise.all(secs.slice(0, count).map(async (s) => {
    const res = await loadSectionQuestions(s.sectionId);
    if (!res) return [];
    return [...res.baseQs, ...res.extQs]
      .filter((q) => q.qType === 'choice' && q.options?.length >= 2 && Boolean(q.options[q.answerIndex]) && !isSeen(q))
      .sort((a, b) => textRank(`${todayStr}:${a.id}`) - textRank(`${todayStr}:${b.id}`));
  }));
  const out: StaticWorkbookQuestion[] = [];
  for (let depth = 0; out.length < count && lists.some((l) => depth < l.length); depth++) {
    for (const l of lists) if (l[depth] && out.length < count) out.push(l[depth]);
  }
  return out;
}

/**
 * 热身也会给小节记「已做对」，可能恰好凑满过关线，却没有下一次作答来触发晋级，
 * 队列就空在那里。开题前按同一条过关线补一次晋级。
 */
export async function reconcileSectionStage(
  sec: IndexedSectionMeta,
  progress: TieredSectionProgress,
  todayStr: string
): Promise<TieredSectionProgress> {
  if (progress.stage !== 'base' && progress.stage !== 'extension') return progress;
  const loaded = await loadSectionQuestions(sec.sectionId);
  if (!loaded || loaded.baseQs.length === 0) return progress;
  const ok = new Set(progress.okIds || []);
  const wrong = new Set(progress.wrongIds || []);
  const passed = (qs: StaticWorkbookQuestion[]) => {
    const okN = qs.filter((q) => ok.has(q.id)).length;
    const tried = okN + qs.filter((q) => !ok.has(q.id) && wrong.has(q.id)).length;
    return tried >= requiredCount85(qs.length) && (sec.grade === 4 || okN / Math.max(1, tried) >= 0.8);
  };
  let stage: TieredSectionProgress['stage'] = progress.stage;
  if (stage === 'base' && passed(loaded.baseQs)) stage = 'extension';
  if (stage === 'extension' && passed(loaded.extQs)) stage = 'graduated';
  if (stage === progress.stage) return progress;
  return { ...progress, stage, ...(stage === 'graduated' ? { graduatedDate: todayStr } : {}), updatedAt: todayStr };
}

/** 答完一道闯关题后更新难度；换了阶段就从新阶段的起始级别开始 */
export function applyLevelAfterAnswer(params: {
  sec: IndexedSectionMeta;
  prev: TieredSectionProgress;
  next: TieredSectionProgress;
  question: Pick<AdaptiveMasteryQuestion, 'tier' | 'qType' | 'hard'>;
  ok: boolean;
  /** 不含这道题的近期记录 */
  track?: string;
}): { progress: TieredSectionProgress; notice?: string } {
  const { prev, next, question, ok, track } = params;
  if (next.stage === 'graduated' || next.stage === 'probe') return { progress: next };
  if (next.stage !== prev.stage) {
    return { progress: { ...next, lv: startLevel(next.stage, track), lvUp: 0 } };
  }
  const from = levelOf(prev, track);
  const to = nextLevel({ state: prev, stage: next.stage, question, ok, track });
  const notice =
    to.lv > from
      ? `⬆️ 升到第 ${to.lv} 级${to.lv === 4 ? '：综合题，先只看希腊语' : ''}`
      : to.lv < from
        ? `先退到第 ${to.lv} 级，把底子补牢；同级题连对 2 道就升回来`
        : undefined;
  return { progress: { ...next, ...to }, notice };
}

export const sectionTrack = (mastery: AdaptiveMasteryState, sec: { grade: number; subject: string }) =>
  mastery.lvTrack?.[trackKey(sec.grade, sec.subject)];
