import sectionsIndexRaw from '../data/static_sections_index.json';
import type {
  AdaptiveMasteryQuestion,
  AdaptiveMasteryState,
  SharedState,
  TieredSectionProgress,
} from '../dbService';
import { addDaysStr } from './dailyMissionHelpers';
import { loadStaticWorkbookBank, type StaticWorkbookQuestion } from './staticWorkbookBankLoader';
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
    (q) => q.unit === sec.unit && q.fromPage === sec.fromPage && q.toPage === sec.toPage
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
}): Promise<AdaptiveMasteryQuestion[]> {
  const {
    sec,
    progress,
    sourceKind,
    todayStr,
    alreadyQueuedIds = new Set<string>(),
    maxBatch = 12,
  } = params;

  if (progress.stage === 'graduated') return [];
  const loaded = await loadSectionQuestions(sec.sectionId);
  if (!loaded) return [];

  const okSet = new Set(progress.okIds || []);
  const wrongSet = new Set(progress.wrongIds || []);
  const { baseQs, extQs } = loaded;

  if (progress.stage === 'probe' && supportsFastProbeExemption(sec)) {
    const probeBase = baseQs.slice(0, 4);
    const probeExt = extQs.slice(0, 4);
    const pendingProbe = [...probeBase, ...probeExt].filter(
      (q) => !okSet.has(q.id) && !wrongSet.has(q.id) && !alreadyQueuedIds.has(q.id)
    );
    return pendingProbe
      .slice(0, maxBatch)
      .map((q) => toMasteryQuestion(q, sourceKind, sec.sectionId, todayStr, false));
  }

  const tierQs = progress.stage === 'extension' ? extQs : baseQs;
  const reqCount = requiredCount85(tierQs.length);
  const tierOk = tierQs.filter((q) => okSet.has(q.id)).length;
  const tierWrong = tierQs.filter((q) => wrongSet.has(q.id));
  const unseenTier = tierQs.filter(
    (q) => !okSet.has(q.id) && !wrongSet.has(q.id) && !alreadyQueuedIds.has(q.id)
  );

  // 需要再答对多少道才能同时满足：① 完成数 >= reqCount (85%)；② 正确率 tierOk / attempted >= 80%
  const out: AdaptiveMasteryQuestion[] = [];
  for (const q of unseenTier) {
    if (out.length >= maxBatch) break;
    // 只派发到足以跨过 85% 门槛（若前面有错题导致正确率不足 80%，会把剩余新题一并派完）
    const projectedAttempted = tierOk + tierWrong.length + out.length + 1;
    const projectedMaxPossibleOk = tierOk + out.length + 1;
    const alreadyMetIfAllNewOk =
      tierOk + out.length >= reqCount &&
      (tierOk + out.length) / Math.max(1, tierOk + tierWrong.length + out.length) >= 0.8;
    if (alreadyMetIfAllNewOk && projectedAttempted > reqCount) {
      break;
    }
    void projectedMaxPossibleOk;
    out.push(toMasteryQuestion(q, sourceKind, sec.sectionId, todayStr, false));
  }

  // 如果新题已经不够把正确率拉回 80%（或新题已派完但尚未达标），追加本层错题重测（isRemedialRetry）
  if (out.length < maxBatch && tierWrong.length > 0) {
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
 * - probe 阶段：
 *   - 若首答错（!firstTryOk）：立即取消免修，转入 stage = 'base'（已答对的 base/ext 保留在 okIds 不白做，错题记入 wrongIds）！
 *   - 若 4 base + 4 ext 共 8 题全部首答对（okCount >= 8 && wrongCount === 0）：直接点亮 graduated（graduatedViaFastProbe = true）！
 * - base 阶段：
 *   - 检查本节 base 题：attempted = baseOk + baseWrong；
 *   - 当 attempted >= ceil(0.85 * baseCount) 且 baseOk / attempted >= 0.80 时，正式解锁进入 stage = 'extension'！
 * - extension 阶段：
 *   - 检查本节 ext 题：attempted = extOk + extWrong；
 *   - 当 attempted >= ceil(0.85 * extCount) 且 extOk / attempted >= 0.80 时，正式点亮 stage = 'graduated'！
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

  if (nextStage === 'base') {
    const acc = baseAttempted > 0 ? baseOk / baseAttempted : 0;
    if (baseAttempted >= baseReq && acc >= 0.8) {
      if (extQuestionIds.size === 0) {
        nextStage = 'graduated';
        graduatedDate = todayStr;
        justGraduated = true;
        transitionBanner = `🎓 恭喜！《${sec.unitTitle}》完成度与正确率双达标，本节正式毕业！`;
      } else {
        nextStage = 'extension';
        justUnlockedExtension = true;
        transitionBanner = `🔓 校内基石通关（已答对 ${baseOk}/${baseAttempted}，正确率 ${Math.round(acc * 100)}%）！正式解锁本节【示范中学拔高 Extension】！`;
      }
    }
  } else if (nextStage === 'extension') {
    const acc = extAttempted > 0 ? extOk / extAttempted : 0;
    if (extAttempted >= extReq && acc >= 0.8) {
      nextStage = 'graduated';
      graduatedDate = todayStr;
      justGraduated = true;
      transitionBanner = `🎓 双阶通关毕业！《${sec.unitTitle}》示范中学拔高答对 ${extOk}/${extAttempted}（${Math.round(acc * 100)}%），本节正式亮绿灯毕业，自动进入下一节！`;
    }
  }

  return {
    nextProgress: {
      ...prevProgress,
      stage: nextStage,
      preReadDone: prevProgress.preReadDone ?? sec.grade === 3,
      okIds: Array.from(okSet),
      wrongIds: Array.from(wrongSet),
      graduatedViaFastProbe,
      graduatedDate,
      updatedAt: todayStr,
    },
    transitionBanner,
    justUnlockedExtension,
    justGraduated,
  };
}

/** 挑选三年级当前最该推进的下一个未毕业小节（支持全部轮转或锁定单科） */
export function pickActiveG3Section(
  mastery: AdaptiveMasteryState,
  todayStr: string,
  preferredSubject?: 'glossa' | 'math' | 'istoria'
): IndexedSectionMeta | null {
  const g3All = getAllIndexedSections({ grade: 3 }).filter((s) =>
    preferredSubject ? s.subject === preferredSubject : true
  );
  if (g3All.length === 0) return null;

  // 1) 若已有正在半途推进中（已有已做题但未毕业）的小节，优先把它做完毕业（绝不半途而废乱跳！）
  const inProgress = g3All.find((s) => {
    const p = mastery.tieredSections?.[s.sectionId];
    return (
      p &&
      p.stage !== 'graduated' &&
      ((p.okIds?.length || 0) > 0 || (p.wrongIds?.length || 0) > 0)
    );
  });
  if (inProgress) return inProgress;

  // 2) 若未锁定单科：按「已毕业比例最低的学科优先（希腊语 / 数学为主，兼顾历史）」均衡推进三年级三科毕业
  if (!preferredSubject) {
    const subjects: Array<'glossa' | 'math' | 'istoria'> = ['glossa', 'math', 'istoria'];
    const scored = subjects
      .map((subj) => {
        const secs = g3All.filter((s) => s.subject === subj);
        const gradCnt = secs.filter(
          (s) => mastery.tieredSections?.[s.sectionId]?.stage === 'graduated'
        ).length;
        const nextUnfinished = secs.find(
          (s) => mastery.tieredSections?.[s.sectionId]?.stage !== 'graduated'
        );
        // 给希腊语和数学更高权重（历史已有音频故事馆辅助，占比约 20%）
        const weightAdjust = subj === 'istoria' ? 0.12 : 0;
        const ratio = secs.length > 0 ? gradCnt / secs.length + weightAdjust : 1;
        return { subj, ratio, nextUnfinished };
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

/** 挑选四年级当前最该推进的下一个未毕业小节（默认主攻希腊语 + 数学双主科，也可手动切四年级历史/英语） */
export function pickActiveG4Section(
  mastery: AdaptiveMasteryState,
  todayStr: string,
  preferredSubject?: 'glossa' | 'math' | 'istoria' | 'agglika'
): IndexedSectionMeta | null {
  const allowedSubjects: Array<'glossa' | 'math' | 'istoria' | 'agglika'> = preferredSubject
    ? [preferredSubject]
    : ['glossa', 'math']; // 默认聚焦未来希腊语 & 数学双主科，不分散火力！

  const g4Pool = getAllIndexedSections({ grade: 4 }).filter((s) =>
    allowedSubjects.includes(s.subject)
  );
  if (g4Pool.length === 0) return null;

  // 1) 优先完成已点过「新课前哨卡」或已开始答题但尚未毕业的小节
  const inProgress = g4Pool.find((s) => {
    const p = mastery.tieredSections?.[s.sectionId];
    return (
      p &&
      p.stage !== 'graduated' &&
      (Boolean(p.preReadDone) || (p.okIds?.length || 0) > 0 || (p.wrongIds?.length || 0) > 0)
    );
  });
  if (inProgress) return inProgress;

  // 2) 未指定单科时，在四年级希腊语和四年级数学之间按已完成比例交替均衡推进
  if (!preferredSubject) {
    const pair: Array<'glossa' | 'math'> = ['glossa', 'math'];
    const scored = pair
      .map((subj) => {
        const secs = g4Pool.filter((s) => s.subject === subj);
        const gradCnt = secs.filter(
          (s) => mastery.tieredSections?.[s.sectionId]?.stage === 'graduated'
        ).length;
        const nextUnfinished = secs.find(
          (s) => mastery.tieredSections?.[s.sectionId]?.stage !== 'graduated'
        );
        return {
          subj,
          ratio: secs.length > 0 ? gradCnt / secs.length : 1,
          nextUnfinished,
        };
      })
      .filter((x) => Boolean(x.nextUnfinished))
      .sort((a, b) => a.ratio - b.ratio);
    if (scored.length > 0 && scored[0].nextUnfinished) {
      return scored[0].nextUnfinished;
    }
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
  glossaLeadLabel: string;
  mathLeadLabel: string;
  avgDailyG4Questions7d: number;
  estimatedDualCoreFinishDate: string;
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

  // 计算四年级希腊语相对学校进度的课本页码差（跨 Α/Β/Γ 册折算累计页）
  const glossaBookOffset: Record<string, number> = {
    'g4-glossa-a': 0,
    'g4-glossa-b': 95,
    'g4-glossa-g': 195,
  };
  const activeGlSec =
    gl.secs.find((s) => mastery.tieredSections?.[s.sectionId]?.stage !== 'graduated') ||
    gl.secs[gl.secs.length - 1];
  const frontierGlAbs =
    (glossaBookOffset[activeGlSec?.tbBookId || 'g4-glossa-a'] || 0) +
    (activeGlSec?.tbFrom || 9);
  const schoolGlAbs =
    (glossaBookOffset[schoolGlossa.bookId] || 0) + schoolGlossa.latestPage;
  const glDiff = frontierGlAbs - schoolGlAbs;
  const activeGlTbMeta = getBookById(activeGlSec?.tbBookId);
  const glossaLeadLabel =
    glDiff >= 0
      ? `已超前学校 +${glDiff} 页（当前在《${activeGlTbMeta?.shortTitle || '四年级语言'}》P.${activeGlSec?.tbFrom}）`
      : `距超越学校仅差 ${Math.abs(glDiff)} 页（稳扎打底追赶中）`;

  const activeMaSec =
    ma.secs.find((s) => mastery.tieredSections?.[s.sectionId]?.stage !== 'graduated') ||
    ma.secs[ma.secs.length - 1];
  const frontierMaPage = activeMaSec?.tbFrom || 8;
  const maDiff = frontierMaPage - schoolMath.latestPage;
  const mathLeadLabel =
    maDiff >= 0
      ? `已超前学校 +${maDiff} 页（当前在第 ${activeMaSec?.unit || 1} 课 P.${frontierMaPage}）`
      : `距超越学校仅差 ${Math.abs(maDiff)} 页（稳扎打底追赶中）`;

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
    glossaLeadLabel,
    mathLeadLabel,
    avgDailyG4Questions7d,
    estimatedDualCoreFinishDate,
  };
}
