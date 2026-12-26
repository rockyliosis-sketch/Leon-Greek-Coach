import { SECOND_CHECK_GAP_DAYS, remedyLogFields, upsertTutorItem, variantFromFollowUp, type RemedyQuestion, type RemedyReason, type RemedyResult } from './remedy';
import {
  compactAdaptiveMasteryState,
  type AdaptiveMasteryQuestion,
  type AdaptiveMasteryState,
  type AnswerLogEntry,
  type CurriculumFrontierTrack,
  type DailyMissionRecord,
  type PracticeBackflowItem,
  type SharedState,
  type TieredSectionProgress,
} from '../dbService';
import {
  addDaysStr,
  findLastCycleWindow,
  normalizeGreekKey,
} from './dailyMissionHelpers';
import {
  gradeGreekAnswerOnline,
  isLenientChineseMatch,
  isLenientGreekMatch,
  judgeSemanticTranslationOnline,
  levenshteinDist,
} from './holidayService';
import {
  callTextbookAssist,
  fetchPageImageBase64,
  findPairedWorkbook,
  getBookById,
  getDefaultBookIdForSubject,
  getMathPageImageUrl,
  isMathBook,
  loadBookPages,
} from './textbookService';
import {
  pullStaticMasteryQuestions,
  pullUnseenExtensionMockQuestions,
  loadStaticWorkbookBank,
  STATIC_WORKBOOK_BANK_IDS,
} from './staticWorkbookBankLoader';
import {
  buildNextQuestionsForSection,
  evaluateSectionTransitionAfterAnswer,
  extractG4SchoolAnchors,
  getAllIndexedSections,
  getEffectiveSectionProgress,
  getSectionMetaById,
  activePlacement,
  applyLevelAfterAnswer,
  arrangeSectionQueue,
  loadSectionQuestions,
  pickSectionCheckQuestions,
  sectionTrack,
  pickActiveG3Section,
  pickActiveG4Section,
  reconcileSectionStage,
  type IndexedSectionMeta,
} from './tieredGraduationEngine';
import { pushTrack, questionLevel, trackKey } from './difficulty';
import type { MathVisual, WalkStats } from './mathVisual';
import modelGymMathData from '../data/model_gymnasium_math.json';
import modelGymGreekData from '../data/model_gymnasium_greek.json';
import schoolGlossaDrillsData from '../data/school_glossa_grammar_drills.json';

export type MasteryScene =
  | 'g3_graduation'
  | 'g4_frontier'
  | 'weekday_recent'
  | 'cycle_clearing'
  | 'frontier_advance'
  | 'mini_mock';

export interface GuidedPreviewRecommendation {
  subject: string;
  bookId: string;
  bookTitle: string;
  fromPage: number;
  toPage: number;
  wbBookId?: string;
  wbTitle?: string;
  wbFrom?: number;
  wbTo?: number;
  unitTitle?: string;
  reason: string;
}

/** 四年级超前自学书册阶梯（v3.0 严守年级分家：区块一专管三年级毕业，区块三 100% 纯四年级预习与超前！） */
const SUBJECT_BOOK_LADDERS: Record<'glossa' | 'math' | 'istoria' | 'agglika', string[]> = {
  glossa: ['g4-glossa-a', 'g4-glossa-b', 'g4-glossa-g'],
  math: ['g4-math'],
  istoria: ['g4-istoria'],
  agglika: ['g4-agglika'],
};

const SUBJECT_DISPLAY_MAP: Record<'glossa' | 'math' | 'istoria' | 'agglika', string> = {
  glossa: '希腊语 (Γλώσσα)',
  math: '数学 (Μαθηματικά)',
  istoria: '历史 (Ιστορία)',
  agglika: '英语 (Αγγλικά)',
};

function makeConceptSlug(subject: string, bookId: string, topic: string): string {
  const cleanTopic = String(topic || 'general')
    .trim()
    .slice(0, 28)
    .replace(/\s+/g, '_');
  return `${subject}:${bookId}:${cleanTopic}`;
}

/** 扫描近期学校日志与预习日志，推断某门学科在公立学校当前上到哪本书、第几页 */
export function inferLatestSchoolBookAndPage(
  sharedState: SharedState,
  subjectKeyword: '希腊语' | '数学' | '历史' | '英语',
  fallbackBookId: string,
  fallbackPage: number
): { bookId: string; latestPage: number } {
  const missions = sharedState.daily_missions || {};
  const dates = Object.keys(missions).sort().reverse().slice(0, 25);
  const prefsMap = sharedState.textbook_preferences?.selectedBookBySubject;
  let bestBookId = getDefaultBookIdForSubject(
    subjectKeyword === '希腊语'
      ? '希腊语 (Γλώσσα)'
      : subjectKeyword === '数学'
        ? '数学 (Μαθηματικά)'
        : subjectKeyword === '英语'
          ? '英语/其他'
          : '历史 (Ιστορία)',
    false,
    prefsMap
  ) || fallbackBookId;
  let bestPage = 0;

  for (const d of dates) {
    const m = missions[d];
    const schoolItems = m?.blockLogs?.school?.items || [];
    for (const item of schoolItems) {
      if (!String(item.subject || '').includes(subjectKeyword)) continue;
      const bk = item.bookId || bestBookId;
      const bkMeta = getBookById(bk);
      if (bkMeta && !bkMeta.isWorkbook && bkMeta.grade === 4) {
        bestBookId = bk;
        bestPage = Math.max(bestPage, Number(item.toPage || item.fromPage || 0));
      }
    }
    const previews = m?.blockLogs?.previews || [];
    for (const pv of previews) {
      if (!String(pv.subject || '').includes(subjectKeyword)) continue;
      const bk = pv.bookId || bestBookId;
      const bkMeta = getBookById(bk);
      if (bkMeta && !bkMeta.isWorkbook && bkMeta.grade === 4) {
        bestBookId = bk;
        bestPage = Math.max(bestPage, Number(pv.toPage || pv.fromPage || 0));
      }
    }
    if (bestPage > 0) break;
  }

  return {
    bookId: bestBookId || fallbackBookId,
    latestPage: bestPage > 0 ? bestPage : fallbackPage,
  };
}

/** 初始化或补全云端 AdaptiveMasteryState（保持已有进度不丢失） */
export function ensureAdaptiveMasteryState(
  sharedState: SharedState,
  todayStr: string
): AdaptiveMasteryState {
  const existing = sharedState.adaptive_mastery_state;
  const glLatest = inferLatestSchoolBookAndPage(sharedState, '希腊语', 'g4-glossa-a', 24);
  const maLatest = inferLatestSchoolBookAndPage(sharedState, '数学', 'g4-math', 28);
  const hiLatest = inferLatestSchoolBookAndPage(sharedState, '历史', 'g4-istoria', 18);
  const enLatest = inferLatestSchoolBookAndPage(sharedState, '英语', 'g4-agglika', 9);

  const defaultFrontier: Record<string, CurriculumFrontierTrack> = {
    glossa: {
      subject: 'glossa',
      grade: 4,
      bookId: glLatest.bookId,
      currentPage: Math.max(8, glLatest.latestPage + 1),
      completedRanges: [],
      fastTrackedCount: 0,
      reinforcedCount: 0,
      needsReinforcement: false,
      updatedAt: todayStr,
    },
    math: {
      subject: 'math',
      grade: 4,
      bookId: maLatest.bookId,
      currentPage: Math.max(10, maLatest.latestPage + 1),
      completedRanges: [],
      fastTrackedCount: 0,
      reinforcedCount: 0,
      needsReinforcement: false,
      updatedAt: todayStr,
    },
    istoria: {
      subject: 'istoria',
      grade: 4,
      bookId: hiLatest.bookId,
      currentPage: Math.max(8, hiLatest.latestPage + 1),
      completedRanges: [],
      fastTrackedCount: 0,
      reinforcedCount: 0,
      needsReinforcement: false,
      updatedAt: todayStr,
    },
    agglika: {
      subject: 'agglika',
      grade: 4,
      bookId: enLatest.bookId,
      currentPage: Math.max(9, enLatest.latestPage + 1),
      completedRanges: [],
      fastTrackedCount: 0,
      reinforcedCount: 0,
      needsReinforcement: false,
      updatedAt: todayStr,
    },
  };

  if (!existing) {
    return {
      curriculumFrontier: defaultFrontier,
      tieredSections: {},
      g4DailyWarmupByDate: {},
      dailySolvedStats: {},
      recentOverflowQueue: [],
      due48hQueue: [],
      practiceBackflowItems: [],
      completedMockIds: [],
      updatedAt: todayStr,
    };
  }

  return {
    ...existing,
    curriculumFrontier: {
      glossa: existing.curriculumFrontier?.glossa || defaultFrontier.glossa,
      math: existing.curriculumFrontier?.math || defaultFrontier.math,
      istoria: existing.curriculumFrontier?.istoria || defaultFrontier.istoria,
      agglika: existing.curriculumFrontier?.agglika || defaultFrontier.agglika,
    },
    tieredSections: existing.tieredSections && typeof existing.tieredSections === 'object'
      ? existing.tieredSections
      : {},
    g4DailyWarmupByDate: existing.g4DailyWarmupByDate && typeof existing.g4DailyWarmupByDate === 'object'
      ? existing.g4DailyWarmupByDate
      : {},
    dailySolvedStats: existing.dailySolvedStats && typeof existing.dailySolvedStats === 'object'
      ? existing.dailySolvedStats
      : {},
    recentOverflowQueue: Array.isArray(existing.recentOverflowQueue) ? existing.recentOverflowQueue : [],
    due48hQueue: Array.isArray(existing.due48hQueue) ? existing.due48hQueue : [],
    practiceBackflowItems: Array.isArray(existing.practiceBackflowItems)
      ? existing.practiceBackflowItems
      : [],
    completedMockIds: Array.isArray(existing.completedMockIds) ? existing.completedMockIds : [],
  };
}

/**
 * 平日区块三 Step 2：系统统筹预习页码导航建议
 * 自动承接学校最近进度与昨日预习进度，向后推进 2 页（并自动匹配对应练习册页码），防止孩子反复手点同两页。
 */
export function recommendGuidedPreviewTargets(
  sharedState: SharedState,
  todayStr: string
): GuidedPreviewRecommendation[] {
  const mastery = ensureAdaptiveMasteryState(sharedState, todayStr);
  const specs: Array<{
    key: 'glossa' | 'math' | 'istoria' | 'agglika';
    subj: string;
    kw: '希腊语' | '数学' | '历史' | '英语';
    fallbackBook: string;
    fallbackPage: number;
    span: number;
  }> = [
    {
      key: 'glossa',
      subj: '希腊语 (Γλώσσα)',
      kw: '希腊语',
      fallbackBook: 'g4-glossa-a',
      fallbackPage: 24,
      span: 2,
    },
    {
      key: 'math',
      subj: '数学 (Μαθηματικά)',
      kw: '数学',
      fallbackBook: 'g4-math',
      fallbackPage: 28,
      span: 2,
    },
    {
      key: 'istoria',
      subj: '历史 (Ιστορία)',
      kw: '历史',
      fallbackBook: 'g4-istoria',
      fallbackPage: 18,
      span: 2,
    },
    {
      key: 'agglika',
      subj: '英语 (Αγγλικά)',
      kw: '英语',
      fallbackBook: 'g4-agglika',
      fallbackPage: 9,
      span: 3,
    },
  ];

  const out: GuidedPreviewRecommendation[] = [];
  for (const sp of specs) {
    const school = inferLatestSchoolBookAndPage(sharedState, sp.kw, sp.fallbackBook, sp.fallbackPage);
    const track = mastery.curriculumFrontier[sp.key];
    // 取「学校最新页+1」与「系统预习前沿指针」中更靠前但不过度脱节的位置
    const useBookId = track?.grade === 4 ? track.bookId : school.bookId;
    const bookMeta = getBookById(useBookId) || getBookById(sp.fallbackBook);
    if (!bookMeta) continue;

    let fromPage = Math.max(bookMeta.minPage, school.latestPage + 1);
    if (track && track.bookId === bookMeta.id && track.currentPage >= fromPage) {
      fromPage = track.currentPage;
    }
    if (fromPage > bookMeta.maxPage) {
      // 自动滚入下一分册
      const ladder = SUBJECT_BOOK_LADDERS[sp.key].filter((id) => id.startsWith('g4-'));
      const idx = ladder.indexOf(bookMeta.id);
      const nextBook = idx >= 0 && idx + 1 < ladder.length ? getBookById(ladder[idx + 1]) : null;
      if (nextBook) {
        const fp = Math.max(nextBook.minPage, 7);
        const tp = Math.min(nextBook.maxPage, fp + sp.span - 1);
        const paired = findPairedWorkbook(nextBook.id, fp, tp);
        out.push({
          subject: sp.subj,
          bookId: nextBook.id,
          bookTitle: nextBook.shortTitle,
          fromPage: fp,
          toPage: tp,
          wbBookId: paired?.wbBook.id,
          wbTitle: paired?.wbBook.shortTitle,
          wbFrom: paired?.wbFrom,
          wbTo: paired?.wbTo,
          unitTitle: paired?.unitTitle,
          reason: `上一册已读完，系统自动切入《${nextBook.shortTitle}》起始新课`,
        });
        continue;
      }
      fromPage = Math.max(bookMeta.minPage, bookMeta.maxPage - 1);
    }

    const toPage = Math.min(bookMeta.maxPage, fromPage + sp.span - 1);
    const paired = findPairedWorkbook(bookMeta.id, fromPage, toPage);
    out.push({
      subject: sp.subj,
      bookId: bookMeta.id,
      bookTitle: bookMeta.shortTitle,
      fromPage,
      toPage,
      wbBookId: paired?.wbBook.id,
      wbTitle: paired?.wbBook.shortTitle,
      wbFrom: paired?.wbFrom,
      wbTo: paired?.wbTo,
      unitTitle: paired?.unitTitle,
      reason: track?.needsReinforcement
        ? '上次探路存在易错卡点，系统建议再巩固并吃透本节'
        : `承接近期进度 P.${Math.max(1, fromPage - 1)}，系统统筹向前推进 ${toPage - fromPage + 1} 页`,
    });
  }

  return out;
}

/** 抽取某本书某几页的真实原文摘要（控制长度以加速 API 响应） */
async function extractBookRangeSnippet(
  bookId: string,
  fromPage: number,
  toPage: number,
  maxChars = 4200
): Promise<{ text: string; title: string; grade: 3 | 4; subjectKey: 'glossa' | 'math' | 'istoria' | 'agglika' }> {
  const meta = getBookById(bookId);
  const grade: 3 | 4 = meta?.grade === 3 ? 3 : 4;
  const subjectKey: 'glossa' | 'math' | 'istoria' | 'agglika' =
    bookId.includes('math') || meta?.subject.includes('数学')
      ? 'math'
      : bookId.includes('istoria') || meta?.subject.includes('历史')
        ? 'istoria'
        : bookId.includes('agglika') || meta?.subject.includes('英语')
          ? 'agglika'
          : 'glossa';
  try {
    const pages = await loadBookPages(bookId);
    const chunks: string[] = [];
    const start = Math.max(1, Math.min(fromPage, toPage));
    const end = Math.max(start, Math.min(start + 5, Math.max(fromPage, toPage)));
    for (let p = start; p <= end; p++) {
      const content = String(pages[String(p)] || '').trim();
      if (content) {
        chunks.push(`【${meta?.shortTitle || bookId} · 第 ${p} 页】\n${content}`);
      }
    }
    const joined = chunks.join('\n\n').slice(0, maxChars);
    return {
      text: joined,
      title: `${meta?.shortTitle || bookId} P.${start}-${end}`,
      grade,
      subjectKey,
    };
  } catch {
    return {
      text: '',
      title: `${meta?.shortTitle || bookId} P.${fromPage}-${toPage}`,
      grade,
      subjectKey,
    };
  }
}

/**
 * 从任意历史日志或题目 ID 中剥离 `loc_<scene>_` / `loc_gr_<scene>_` 前缀及 `_YYYY-MM-DD` / `_rN` / `_fu` 后缀，
 * 统一还原为题库原始裸题号（如 `mg_gr_009`、`mg_math_g4_004`、`g4-math-wb-a-u3-p10_11-e-02`），
 * 彻底根治“存日志带马甲、去重查裸号”导致永远匹配不上而无限发原卷的 Bug。
 */
export function extractCanonicalFallbackId(rawId: string): string {
  let s = String(rawId || '').trim();
  if (!s) return '';
  s = s.replace(/_fu$/i, '').replace(/^mg_ext_/i, '');
  s = s.replace(
    /^loc_(?:gr_)?(?:mini_mock|weekday_recent|cycle_clearing|frontier_advance|g3_graduation|g4_frontier)_/i,
    ''
  );
  s = s.replace(/_r\d+$/i, '');
  // 兼容 40 字符截断后的半截日期尾缀（如 `_2026-12-2` 或 `_2026-`）
  s = s.replace(/_\d{4}(?:-\d{0,2}(?:-\d{0,2})?)?$/, '');
  return s.trim();
}

/** 按确定性种子洗牌（确保同档次内每轮出全新组合，且测试可复现） */
function shuffleWithSeed<T>(arr: T[], seed: number): T[] {
  const out = [...arr];
  let s = (Math.abs(seed) || 1) >>> 0;
  for (let i = out.length - 1; i > 0; i--) {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    const j = s % (i + 1);
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/** 汇总全站全部已做题号（跨区块、跨月份、无论对错），防止任何一轮重出已做题 */
function collectSeenMasteryIds(
  sharedState: SharedState,
  todayStr: string
): {
  allSeen: Set<string>;
  todaySeen: Set<string>;
  wrongIds: Set<string>;
  mockRoundsSeen: number;
} {
  const allSeen = new Set<string>();
  const todaySeen = new Set<string>();
  const wrongIds = new Set<string>();
  const mastery = sharedState.adaptive_mastery_state;

  const addCanonical = (raw: string, bucket: Set<string>) => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return;
    bucket.add(trimmed);
    const canon = extractCanonicalFallbackId(trimmed);
    if (canon) bucket.add(canon);
  };

  for (const id of mastery?.completedMockIds || []) {
    addCanonical(id, allSeen);
  }
  if (mastery?.tieredSections && typeof mastery.tieredSections === 'object') {
    for (const sec of Object.values(mastery.tieredSections)) {
      if (!sec) continue;
      for (const id of sec.okIds || []) addCanonical(id, allSeen);
      for (const id of sec.wrongIds || []) {
        addCanonical(id, allSeen);
        addCanonical(id, wrongIds);
      }
    }
  }
  for (const q of mastery?.recentOverflowQueue || []) {
    if (q?.id) addCanonical(q.id, todaySeen);
  }

  let todayMockCount = 0;
  for (const entry of sharedState.answer_log || []) {
    if (!entry || !entry.q) continue;
    const rawQ = String(entry.q);
    addCanonical(rawQ, allSeen);
    if (entry.d === todayStr) {
      addCanonical(rawQ, todaySeen);
      if (entry.m === 'adaptive_mock' && !entry.fu && !entry.hg) {
        todayMockCount++;
      }
    }
    if (!entry.ok && !entry.fu && !entry.hg) {
      addCanonical(rawQ, wrongIds);
    }
  }

  return {
    allSeen,
    todaySeen,
    wrongIds,
    mockRoundsSeen: Math.floor(
      Math.max((mastery?.completedMockIds || []).length, todayMockCount) / 12
    ),
  };
}

/** 构造一道示范中学启蒙题（统一使用原始裸题号 `raw.id`，彻底告别马甲错位） */
function convertProtypaItemToMastery(
  raw: any,
  subj: 'math' | 'glossa',
  sourceKind: AdaptiveMasteryQuestion['sourceKind'],
  todayStr: string
): AdaptiveMasteryQuestion {
  const ansIdx = Number(raw.answerIndex) || 0;
  const opts = Array.isArray(raw.options) ? raw.options.slice(0, 4).map(String) : [];
  const expected = opts[ansIdx] || '';
  const steps = Array.isArray(raw.explanation?.stepByStep)
    ? raw.explanation.stepByStep.join('\n')
    : String(raw.explanation?.zhBreakdown || '');
  const keyTerms = Array.isArray(raw.keyTerms) ? raw.keyTerms : [];
  const term0 = keyTerms[0];

  const hasTerm = term0 && term0.el && term0.zh;
  const fuType: AdaptiveMasteryQuestion['qType'] = hasTerm ? 'short_zh' : 'choice';
  const fuOpts =
    fuType === 'choice' && opts.length === 4
      ? [opts[(ansIdx + 1) % 4], opts[ansIdx], opts[(ansIdx + 2) % 4], opts[(ansIdx + 3) % 4]]
      : [];

  return {
    id: String(raw.id),
    sourceKind,
    subject: subj,
    grade: raw.grade === 3 ? 3 : 4,
    bookId: String(raw.bookId || (subj === 'math' ? 'g4-math' : 'g4-glossa-a')),
    fromPage: Number(raw.pageRange?.[0] || 10),
    toPage: Number(raw.pageRange?.[1] || 15),
    conceptSlug: makeConceptSlug(subj, raw.bookId || subj, raw.topic || 'core'),
    topicZh: String(raw.topic || (subj === 'math' ? '示范中学数学思维' : '希腊语核心语感')),
    qType: opts.length === 4 ? 'choice' : subj === 'math' ? 'math_input' : 'short_el',
    promptEl: String(raw.greekStem || ''),
    promptZh: String(raw.zhStem || ''),
    options: opts,
    answerIndex: ansIdx,
    expectedAnswer: expected,
    acceptableAnswers: [expected],
    keyTerms: keyTerms.slice(0, 4),
    explanation: {
      coreRuleZh: String(raw.explanation?.zhBreakdown || raw.topic || ''),
      stepByStepZh: steps,
      trapTipZh: String(raw.explanation?.trapWarning || '看清希腊语题干限定词再落笔！'),
    },
    // 新题自带换过内容的同类题；图解有嵌套数组，云端存不了，只留在题库里按题号取
    followUp: raw.followUp ? (({ visual: _visual, ...rest }) => rest)(raw.followUp) : {
      qType: fuType,
      promptEl: hasTerm
        ? `Πώς λέγεται στα κινεζικά ο βασικός όρος «${term0.el}» αυτής της άσκησης;`
        : String(raw.greekStem || ''),
      promptZh: hasTerm
        ? `【同类核心词确认】刚才这道题里的关键希腊语术语「${term0.el}」是什么意思？`
        : `【同类复盘检验】结合刚才看懂的拆解步骤，重新选出正确的一项：`,
      options: fuOpts,
      answerIndex: fuType === 'choice' ? 1 : 0,
      expectedAnswer: hasTerm ? String(term0.zh) : expected,
      acceptableAnswers: hasTerm
        ? String(term0.zh)
            .split(/[\/；;、，,（(]+/)
            .map((s) => s.replace(/[)）]/g, '').trim())
            .filter(Boolean)
        : [expected],
      explanationZh: hasTerm
        ? `记住「${term0.el} = ${term0.zh}」，下次读题一眼就能抓住题眼！`
        : steps,
    },
    createdDate: todayStr,
  };
}

/** 按“全新未做 → 优先高阶拔高档 + 轮次洗牌”从示范中学题池挑选，绝不重复今日刚做过的题 */
function pickProtypaPoolQuestions(params: {
  arr: any[];
  grade: 3 | 4;
  need: number;
  allSeen: Set<string>;
  todaySeen: Set<string>;
  wrongIds: Set<string>;
  seed: number;
  allowRecycle: boolean;
}): any[] {
  const { arr, grade, need, allSeen, todaySeen, wrongIds, seed, allowRecycle } = params;
  if (need <= 0) return [];
  const ofGrade = arr.filter((q) => q && q.grade === grade);
  const sortByTierShuffled = (list: any[], s: number) => {
    const tierC = shuffleWithSeed(list.filter((q) => String(q.tier || 'A') === 'C'), s + 11);
    const tierB = shuffleWithSeed(list.filter((q) => String(q.tier || 'A') === 'B'), s + 23);
    const tierA = shuffleWithSeed(
      list.filter((q) => String(q.tier || 'A') !== 'B' && String(q.tier || 'A') !== 'C'),
      s + 37
    );
    return [...tierC, ...tierB, ...tierA];
  };

  // 第 1 优先级：跨区块、跨历史彻底没做过的全新题
  const fresh = sortByTierShuffled(
    ofGrade.filter((q) => !allSeen.has(String(q.id)) && !todaySeen.has(String(q.id))),
    seed
  );
  if (fresh.length >= need || !allowRecycle) {
    return fresh.slice(0, need);
  }

  // 仅在 allowRecycle === true（且已穷尽全新题 + 16 册拔高题）时，优先挑“历史错题且非今日刚做过”的题
  const picked = [...fresh];
  const pickedSet = new Set(picked.map((q) => String(q.id)));
  const notTodayWrong = sortByTierShuffled(
    ofGrade.filter(
      (q) => !pickedSet.has(String(q.id)) && !todaySeen.has(String(q.id)) && wrongIds.has(String(q.id))
    ),
    seed + 101
  );
  for (const q of notTodayWrong) {
    if (picked.length >= need) break;
    picked.push(q);
    pickedSet.add(String(q.id));
  }
  const notTodayRest = sortByTierShuffled(
    ofGrade.filter((q) => !pickedSet.has(String(q.id)) && !todaySeen.has(String(q.id))),
    seed + 211
  );
  for (const q of notTodayRest) {
    if (picked.length >= need) break;
    picked.push(q);
    pickedSet.add(String(q.id));
  }
  return picked.slice(0, need);
}

/**
 * 示范中学结营 BOSS 模拟考混合组卷引擎（严格 12 题：数学 4 四年级 + 2 三年级，希腊语 4 四年级 + 2 三年级）：
 * - 第一梯队：优先从 示范中学启蒙题库（Protypa）抽取全新未做题（跨区块/跨月全局去重 + 轮次洗牌）
 * - 第二梯队：一旦某年级全新启蒙题做完，无缝从 16 册 6,005 题静态大题库抽未做过的 Extension（拔高拓展题）接力
 * - 彻底杜绝点击「继续冲刺」反复重出同一套原卷！
 */
export async function buildHybridMiniMockPaper(params: {
  todayStr: string;
  sharedState: SharedState;
}): Promise<{
  items: AdaptiveMasteryQuestion[];
  usedExtensionBank: boolean;
  roundNumber: number;
}> {
  const { todayStr, sharedState } = params;
  const { allSeen, todaySeen, wrongIds, mockRoundsSeen } = collectSeenMasteryIds(
    sharedState,
    todayStr
  );
  const mathAll = (modelGymMathData as any[]) || [];
  const greekAll = (modelGymGreekData as any[]) || [];
  const dateSeed = Number(todayStr.replace(/-/g, '')) || 20261222;
  const roundSeed = dateSeed + (mockRoundsSeen + 1) * 97 + allSeen.size * 7;

  const excludeForExt = new Set<string>([...allSeen, ...todaySeen]);
  let usedExtensionBank = false;

  const fillSlot = async (
    arr: any[],
    subj: 'math' | 'glossa',
    grade: 3 | 4,
    need: number,
    slotOffset: number
  ): Promise<AdaptiveMasteryQuestion[]> => {
    const freshProtypa = pickProtypaPoolQuestions({
      arr,
      grade,
      need,
      allSeen,
      todaySeen,
      wrongIds,
      seed: roundSeed + slotOffset,
      allowRecycle: false,
    }).map((q) => convertProtypaItemToMastery(q, subj, 'mini_mock', todayStr));

    for (const q of freshProtypa) {
      allSeen.add(q.id);
      excludeForExt.add(q.id);
    }

    const out = [...freshProtypa];
    if (out.length < need) {
      const extAdded = await pullUnseenExtensionMockQuestions({
        grade,
        subject: subj,
        count: need - out.length,
        excludeIds: excludeForExt,
        createdDate: todayStr,
        roundSeed: roundSeed + slotOffset,
      });
      if (extAdded.length > 0) {
        usedExtensionBank = true;
        for (const q of extAdded) {
          allSeen.add(q.id);
          out.push(q);
        }
      }
    }

    // 极端兜底：仅当 启蒙题 + 16 册拔高拓展题全部刷穿一遍时，再从非今日错题/旧题中洗牌补齐
    if (out.length < need) {
      const recycled = pickProtypaPoolQuestions({
        arr,
        grade,
        need: need - out.length,
        allSeen: new Set(out.map((q) => q.id)),
        todaySeen,
        wrongIds,
        seed: roundSeed + slotOffset + 503,
        allowRecycle: true,
      }).map((q) => convertProtypaItemToMastery(q, subj, 'mini_mock', todayStr));
      out.push(...recycled);
    }

    return out.slice(0, need);
  };

  const [m4, m3, g4, g3] = await Promise.all([
    fillSlot(mathAll, 'math', 4, 4, 13),
    fillSlot(mathAll, 'math', 3, 2, 29),
    fillSlot(greekAll, 'glossa', 4, 4, 47),
    fillSlot(greekAll, 'glossa', 3, 2, 61),
  ]);

  const mPool = [...m4, ...m3];
  const gPool = [...g4, ...g3];
  const interleaved: AdaptiveMasteryQuestion[] = [];
  const maxLen = Math.max(mPool.length, gPool.length);
  for (let i = 0; i < maxLen; i++) {
    if (gPool[i]) interleaved.push(gPool[i]);
    if (mPool[i]) interleaved.push(mPool[i]);
  }

  return {
    items: interleaved,
    usedExtensionBank,
    roundNumber: mockRoundsSeen + 1,
  };
}

/** 本地瞬时高质兜底题池（离线/API 超时或尚未填课本页码时 0 毫秒顶上，绝不空屏且严格全局去重） */
export function buildLocalFallbackMasteryPack(params: {
  scene: MasteryScene;
  todayStr: string;
  sharedState: SharedState;
  count?: number;
  preferredSubject?: 'glossa' | 'math' | 'istoria' | 'mixed';
  gradeMix?: '4_and_3' | '3_first' | '4_first';
}): AdaptiveMasteryQuestion[] {
  const { scene, todayStr, sharedState, count = 8, preferredSubject = 'mixed' } = params;
  const { allSeen, todaySeen, wrongIds, mockRoundsSeen } = collectSeenMasteryIds(
    sharedState,
    todayStr
  );
  const dateSeed = Number(todayStr.replace(/-/g, '')) || 20261222;
  const roundSeed = dateSeed + (mockRoundsSeen + 1) * 97 + allSeen.size * 7;

  const mathAll = (modelGymMathData as any[]) || [];
  const greekAll = (modelGymGreekData as any[]) || [];
  const grammarAll = ((schoolGlossaDrillsData as any)?.drills || []) as any[];

  const convertGrammarItem = (raw: any): AdaptiveMasteryQuestion => {
    const opts = Array.isArray(raw.options) ? raw.options.slice(0, 4).map(String) : [];
    const isChoice = raw.drill_type === 'choice' && opts.length === 4;
    const expected = String(raw.answer || '');
    const ansIdx = isChoice ? Math.max(0, opts.indexOf(expected)) : 0;
    const acc = Array.isArray(raw.acceptable_answers)
      ? raw.acceptable_answers.map(String)
      : [expected];

    return {
      id: String(raw.id),
      sourceKind: scene === 'cycle_clearing' ? 'cycle_review' : 'weekday_recent',
      subject: 'glossa',
      grade: String(raw.book_id || '').includes('g3') ? 3 : 4,
      bookId: String(raw.book_id || '').includes('g3') ? 'g3-glossa-a' : 'g4-glossa-a',
      fromPage: 12,
      toPage: 20,
      conceptSlug: makeConceptSlug('glossa', 'school_grammar', raw.translation || raw.skill_type || 'grammar'),
      topicZh: String(raw.translation || '课内核心语法变格/变位'),
      qType: isChoice ? 'choice' : 'short_el',
      promptEl: String(raw.question || ''),
      promptZh: `请完成上方希腊语语法题（考点：${raw.translation || '词形配合'}）`,
      options: isChoice ? opts : [],
      answerIndex: ansIdx,
      expectedAnswer: expected,
      acceptableAnswers: acc,
      keyTerms: [],
      explanation: {
        coreRuleZh: String(raw.translation || '希腊语性数格与时态配合'),
        stepByStepZh: String(raw.detailed_tip || ''),
        trapTipZh: '先找主语或冠词判断「性、数、格」，再定词尾！',
      },
      followUp: {
        qType: 'short_el',
        promptEl: String(raw.question || ''),
        promptZh: `【亲手拼写巩固】不看选项，请直接输入本题正确的希腊语词形：`,
        options: [],
        answerIndex: 0,
        expectedAnswer: expected,
        acceptableAnswers: acc,
        explanationZh: String(raw.detailed_tip || ''),
      },
      createdDate: todayStr,
    };
  };

  const sourceKind: AdaptiveMasteryQuestion['sourceKind'] =
    scene === 'mini_mock'
      ? 'mini_mock'
      : scene === 'cycle_clearing'
        ? 'cycle_review'
        : scene === 'frontier_advance'
          ? 'frontier_probe'
          : 'weekday_recent';

  if (scene === 'mini_mock') {
    const m4 = pickProtypaPoolQuestions({
      arr: mathAll,
      grade: 4,
      need: 4,
      allSeen,
      todaySeen,
      wrongIds,
      seed: roundSeed + 13,
      allowRecycle: true,
    }).map((q) => convertProtypaItemToMastery(q, 'math', 'mini_mock', todayStr));
    const m3 = pickProtypaPoolQuestions({
      arr: mathAll,
      grade: 3,
      need: 2,
      allSeen,
      todaySeen,
      wrongIds,
      seed: roundSeed + 29,
      allowRecycle: true,
    }).map((q) => convertProtypaItemToMastery(q, 'math', 'mini_mock', todayStr));
    const g4 = pickProtypaPoolQuestions({
      arr: greekAll,
      grade: 4,
      need: 4,
      allSeen,
      todaySeen,
      wrongIds,
      seed: roundSeed + 47,
      allowRecycle: true,
    }).map((q) => convertProtypaItemToMastery(q, 'glossa', 'mini_mock', todayStr));
    const g3 = pickProtypaPoolQuestions({
      arr: greekAll,
      grade: 3,
      need: 2,
      allSeen,
      todaySeen,
      wrongIds,
      seed: roundSeed + 61,
      allowRecycle: true,
    }).map((q) => convertProtypaItemToMastery(q, 'glossa', 'mini_mock', todayStr));
    const interleaved: AdaptiveMasteryQuestion[] = [];
    const mPool = [...m4, ...m3];
    const gPool = [...g4, ...g3];
    const maxLen = Math.max(mPool.length, gPool.length);
    for (let i = 0; i < maxLen; i++) {
      if (gPool[i]) interleaved.push(gPool[i]);
      if (mPool[i]) interleaved.push(mPool[i]);
    }
    return interleaved;
  }

  const out: AdaptiveMasteryQuestion[] = [];
  const wantMath = preferredSubject === 'math' ? count : preferredSubject === 'mixed' ? Math.ceil(count / 2) : 0;
  const wantGreek = count - wantMath;

  if (wantGreek > 0) {
    const g4 = pickProtypaPoolQuestions({
      arr: greekAll,
      grade: 4,
      need: Math.ceil(wantGreek * 0.65),
      allSeen,
      todaySeen,
      wrongIds,
      seed: roundSeed + 71,
      allowRecycle: true,
    });
    const g3 = pickProtypaPoolQuestions({
      arr: greekAll,
      grade: 3,
      need: Math.floor(wantGreek * 0.35),
      allSeen,
      todaySeen,
      wrongIds,
      seed: roundSeed + 83,
      allowRecycle: true,
    });
    for (const q of [...g4, ...g3].slice(0, Math.max(1, wantGreek - 2))) {
      out.push(convertProtypaItemToMastery(q, 'glossa', sourceKind, todayStr));
    }
    const freshGrammar = shuffleWithSeed(
      grammarAll.filter((dr) => !allSeen.has(String(dr.id)) && !todaySeen.has(String(dr.id))),
      roundSeed + 89
    );
    const grammarPool = freshGrammar.length > 0 ? freshGrammar : shuffleWithSeed(grammarAll, roundSeed + 89);
    for (const dr of grammarPool.slice(0, Math.max(1, wantGreek - out.length))) {
      out.push(convertGrammarItem(dr));
    }
  }

  if (wantMath > 0) {
    const m4 = pickProtypaPoolQuestions({
      arr: mathAll,
      grade: 4,
      need: Math.ceil(wantMath * 0.67),
      allSeen,
      todaySeen,
      wrongIds,
      seed: roundSeed + 97,
      allowRecycle: true,
    });
    const m3 = pickProtypaPoolQuestions({
      arr: mathAll,
      grade: 3,
      need: Math.max(1, Math.floor(wantMath * 0.33)),
      allSeen,
      todaySeen,
      wrongIds,
      seed: roundSeed + 109,
      allowRecycle: true,
    });
    for (const q of [...m4, ...m3].slice(0, wantMath)) {
      out.push(convertProtypaItemToMastery(q, 'math', sourceKind, todayStr));
    }
  }

  return out.slice(0, count);
}

/** 将 API 返回的 adaptive_mastery_pack JSON 标准化为强类型题目列表 */
function mapApiPackToMasteryQuestions(params: {
  apiQuestions: any[];
  sourceKind: AdaptiveMasteryQuestion['sourceKind'];
  defaultSubject: 'glossa' | 'math' | 'istoria' | 'agglika';
  defaultGrade: 3 | 4;
  defaultBookId: string;
  fromPage: number;
  toPage: number;
  todayStr: string;
}): AdaptiveMasteryQuestion[] {
  const {
    apiQuestions,
    sourceKind,
    defaultSubject,
    defaultGrade,
    defaultBookId,
    fromPage,
    toPage,
    todayStr,
  } = params;

  return (apiQuestions || [])
    .map((raw: any, idx: number): AdaptiveMasteryQuestion | null => {
      const promptEl = String(raw?.promptEl || '').trim();
      const promptZh = String(raw?.promptZh || '').trim();
      if (!promptEl && !promptZh) return null;
      const qTypeRaw = String(raw?.qType || 'choice');
      const qType: AdaptiveMasteryQuestion['qType'] =
        qTypeRaw === 'short_el' || qTypeRaw === 'short_zh' || qTypeRaw === 'short_en' || qTypeRaw === 'math_input'
          ? qTypeRaw
          : 'choice';
      const opts = Array.isArray(raw?.options) ? raw.options.map(String).filter(Boolean).slice(0, 4) : [];
      const rawExpected = String(raw?.expected || raw?.expectedAnswer || '').trim();
      const idxByText = rawExpected ? opts.indexOf(rawExpected) : -1;
      const ansIdx =
        idxByText >= 0
          ? idxByText
          : Math.max(0, Math.min(Math.max(0, opts.length - 1), Number(raw?.answerIndex) || 0));
      const expected = rawExpected || opts[ansIdx] || '';
      if (!expected) return null;

      const fuOpts = Array.isArray(raw?.followUpOptions)
        ? raw.followUpOptions.map(String).filter(Boolean).slice(0, 4)
        : [];
      const fuQTypeRaw = String(
        raw?.followUpQType || (fuOpts.length >= 2 ? 'choice' : qType)
      );
      const fuQType: AdaptiveMasteryQuestion['qType'] =
        fuQTypeRaw === 'short_el' || fuQTypeRaw === 'short_zh' || fuQTypeRaw === 'short_en' || fuQTypeRaw === 'math_input'
          ? fuQTypeRaw
          : 'choice';
      const rawFuExpected = String(
        raw?.followUpExpected || raw?.followUpExpectedAnswer || ''
      ).trim();
      const fuIdxByText = rawFuExpected ? fuOpts.indexOf(rawFuExpected) : -1;
      const fuIdx =
        fuIdxByText >= 0
          ? fuIdxByText
          : Math.max(0, Math.min(Math.max(0, fuOpts.length - 1), Number(raw?.followUpAnswerIndex) || 0));
      const fuExpected = rawFuExpected || fuOpts[fuIdx] || expected;

      const subjRaw = String(raw?.subjectTag || raw?.subject || defaultSubject);
      const subj: AdaptiveMasteryQuestion['subject'] =
        subjRaw === 'math' || subjRaw === 'istoria' || subjRaw === 'agglika' || subjRaw === 'glossa' ? subjRaw : defaultSubject;

      const rawAccept = Array.isArray(raw?.accept)
        ? raw.accept.map(String)
        : Array.isArray(raw?.acceptableAnswers)
          ? raw.acceptableAnswers.map(String)
          : [];
      const rawFuAccept = Array.isArray(raw?.followUpAccept)
        ? raw.followUpAccept.map(String)
        : Array.isArray(raw?.followUpAcceptableAnswers)
          ? raw.followUpAcceptableAnswers.map(String)
          : [];

      return {
        id: `api_${sourceKind}_${defaultBookId}_${fromPage}_${todayStr}_${Date.now().toString(36)}_${idx}`,
        sourceKind,
        subject: subj,
        grade: defaultGrade,
        bookId: defaultBookId,
        fromPage,
        toPage,
        conceptSlug: makeConceptSlug(
          subj,
          defaultBookId,
          String(raw?.sourceRef || raw?.conceptTag || raw?.topicZh || `p${fromPage}`)
        ),
        topicZh: String(raw?.topicZh || raw?.sourceRef || '课本核心考点精测'),
        qType: qType === 'choice' && opts.length < 2 ? 'short_el' : qType,
        promptEl,
        promptZh,
        options: opts,
        answerIndex: ansIdx,
        expectedAnswer: expected,
        acceptableAnswers: Array.from(new Set([expected, ...rawAccept])).filter(Boolean),
        keyTerms: Array.isArray(raw?.keyTerms)
          ? raw.keyTerms
              .map((k: any) => ({ el: String(k?.el || '').trim(), zh: String(k?.zh || '').trim() }))
              .filter((k: any) => k.el && k.zh)
              .slice(0, 5)
          : [],
        explanation: {
          coreRuleZh: String(raw?.coreRuleZh || raw?.topicZh || ''),
          stepByStepZh: String(raw?.stepByStepZh || ''),
          trapTipZh: String(raw?.trapTipZh || '注意审清希腊语题干要求！'),
        },
        followUp: {
          qType: fuQType === 'choice' && fuOpts.length < 2 ? 'short_el' : fuQType,
          promptEl: String(raw?.followUpPromptEl || promptEl),
          promptZh: String(raw?.followUpPromptZh || promptZh),
          options: fuOpts,
          answerIndex: fuIdx,
          expectedAnswer: fuExpected,
          acceptableAnswers: Array.from(new Set([fuExpected, ...rawFuAccept])).filter(Boolean),
          explanationZh: String(
            raw?.followUpNoteZh || raw?.followUpExplanationZh || raw?.stepByStepZh || ''
          ),
        },
        createdDate: todayStr,
      };
    })
    .filter((q): q is AdaptiveMasteryQuestion => Boolean(q));
}

/** 收集最近若干天的课本与练习册记录，组装给 Gemini API 的真实教材上下文 */
async function collectStudyPagesContext(
  missions: Record<string, DailyMissionRecord>,
  targetDates: string[],
  prefsMap?: Record<string, string>
): Promise<{
  combinedText: string;
  primaryBookId: string;
  primaryTitle: string;
  primaryGrade: 3 | 4;
  primarySubject: 'glossa' | 'math' | 'istoria' | 'agglika';
  fromPage: number;
  toPage: number;
  pageImages: Array<{ pageNo: number; mimeType: string; data: string }>;
  sourceSummaryZh: string;
}> {
  const seenKeys = new Set<string>();
  const ranges: Array<{ bookId: string; fromPage: number; toPage: number }> = [];

  for (const d of [...targetDates].reverse()) {
    const rec = missions[d];
    if (!rec?.blockLogs) continue;
    for (const item of rec.blockLogs.school?.items || []) {
      const bk =
        item.bookId ||
        getDefaultBookIdForSubject(item.subject, false, prefsMap);
      if (!bk) continue;
      const fp = Math.max(1, Number(item.fromPage) || 1);
      const tp = Math.max(fp, Number(item.toPage) || fp);
      const key = `${bk}:${fp}-${tp}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        ranges.push({ bookId: bk, fromPage: fp, toPage: tp });
      }
      // 自动顺带拉取配套练习册页
      const paired = findPairedWorkbook(bk, fp, tp);
      if (paired) {
        const wKey = `${paired.wbBook.id}:${paired.wbFrom}-${paired.wbTo}`;
        if (!seenKeys.has(wKey)) {
          seenKeys.add(wKey);
          ranges.push({ bookId: paired.wbBook.id, fromPage: paired.wbFrom, toPage: paired.wbTo });
        }
      }
    }
    for (const wb of rec.blockLogs.workbookChecks || []) {
      const bk =
        wb.bookId ||
        getDefaultBookIdForSubject(wb.bookName, true, prefsMap);
      if (!bk) continue;
      const fp = Math.max(1, Number(wb.fromPage) || 1);
      const tp = Math.max(fp, Number(wb.toPage) || fp);
      const key = `${bk}:${fp}-${tp}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        ranges.push({ bookId: bk, fromPage: fp, toPage: tp });
      }
    }
  }

  const picked = ranges.slice(0, 4);
  if (picked.length === 0) {
    return {
      combinedText: '',
      primaryBookId: 'g4-glossa-a',
      primaryTitle: '四年级语言 · 课本 Α册',
      primaryGrade: 4,
      primarySubject: 'glossa',
      fromPage: 20,
      toPage: 23,
      pageImages: [],
      sourceSummaryZh: '近期综合词法与四年级双主科核心题池',
    };
  }

  const snippets: string[] = [];
  const titles: string[] = [];
  let primaryBookId = picked[0].bookId;
  let primaryGrade: 3 | 4 = 4;
  let primarySubject: 'glossa' | 'math' | 'istoria' | 'agglika' = 'glossa';
  let primaryTitle = '';
  const pageImages: Array<{ pageNo: number; mimeType: string; data: string }> = [];

  for (let i = 0; i < picked.length; i++) {
    const r = picked[i];
    const extr = await extractBookRangeSnippet(r.bookId, r.fromPage, r.toPage, 2400);
    if (i === 0) {
      primaryBookId = r.bookId;
      primaryGrade = extr.grade;
      primarySubject = extr.subjectKey;
      primaryTitle = extr.title;
    }
    if (extr.text) {
      snippets.push(extr.text);
      titles.push(extr.title);
    }
    const bkMeta = getBookById(r.bookId);
    if (isMathBook(bkMeta) && pageImages.length < 2) {
      const imgUrl = getMathPageImageUrl(bkMeta, r.fromPage);
      if (imgUrl) {
        const b64 = await fetchPageImageBase64(imgUrl);
        if (b64) pageImages.push({ pageNo: r.fromPage, ...b64 });
      }
    }
  }

  return {
    combinedText: snippets.join('\n\n---\n\n').slice(0, 7200),
    primaryBookId,
    primaryTitle: primaryTitle || titles[0] || primaryBookId,
    primaryGrade,
    primarySubject,
    fromPage: picked[0].fromPage,
    toPage: picked[0].toPage,
    pageImages,
    sourceSummaryZh: titles.join(' + ') || primaryTitle,
  };
}

/** 汇总指定日期窗口内的错题摘要与近期生词，供单日假周期清账与平日诊断出题 */
function collectMistakesAndVocabSummary(
  sharedState: SharedState,
  windowDates: string[]
): { recentMistakesSummary: string; recentVocabSummary: string } {
  const dateSet = new Set(windowDates);
  const wrongLogs = (sharedState.answer_log || [])
    .filter((e) => !e.ok && e.d && dateSet.has(e.d))
    .slice(-18);
  const ledgerItems = Object.values(sharedState.mistake_ledger || {})
    .filter((m) => (m.wrongCount || 0) >= 1 && (!m.lastDate || dateSet.has(m.lastDate)))
    .sort((a, b) => (b.wrongCount || 0) - (a.wrongCount || 0))
    .slice(0, 12);

  const mistakeLines: string[] = [];
  for (const m of ledgerItems) {
    mistakeLines.push(`- [${m.m}] ${m.q} (曾错 ${m.wrongCount} 次${m.lastWrong ? `，误写为: ${m.lastWrong}` : ''})`);
  }
  for (const w of wrongLogs) {
    mistakeLines.push(`- [${w.m}] ${w.q}${w.conceptSlug ? ` (${w.conceptSlug})` : ''}`);
  }

  const recentWords = (sharedState.custom_vocab || [])
    .filter((v: any) => v?.note_date && dateSet.has(String(v.note_date)))
    .slice(-24)
    .map((v: any) => `${v.word_greek || v.headword} (${v.word_chinese})`);

  return {
    recentMistakesSummary: mistakeLines.slice(0, 15).join('\n'),
    recentVocabSummary: recentWords.join('、'),
  };
}

/**
 * 核心题池调度器：确保当前场景始终有充足题目（宁多勿少，未做完自动持久化顺延！）
 */
export async function loadOrTopUpMasteryQueue(params: {
  scene: MasteryScene;
  todayStr: string;
  sharedState: SharedState;
  preferredTrack?: 'glossa' | 'math' | 'istoria' | 'agglika';
  forceMore?: boolean;
  onSaveCloudCache?: (nextCache: Record<string, any>) => void;
}): Promise<{
  nextMasteryState: AdaptiveMasteryState;
  activeQueue: AdaptiveMasteryQuestion[];
  sourceBannerZh: string;
}> {
  const { scene, todayStr, sharedState, preferredTrack, forceMore = false, onSaveCloudCache } = params;
  const mastery = ensureAdaptiveMasteryState(sharedState, todayStr);
  [mastery.due48hQueue, mastery.recentOverflowQueue] = await Promise.all([
    repairLegacyDueReviews(mastery.due48hQueue, todayStr),
    repairLegacyDueReviews(mastery.recentOverflowQueue, todayStr),
  ]);

  const isUnfinishedWrong = (q: AdaptiveMasteryQuestion) => Boolean(mastery.lockedProbeWrong?.[q.id]?.loggedAt);
  const wrongFirst = (list: AdaptiveMasteryQuestion[]) => [
    ...list.filter(isUnfinishedWrong),
    ...list.filter((q) => !isUnfinishedWrong(q)),
  ];

  /** 答错没学完的题原样保留，其余按当前难度重排 */
  const arrangeOpenQueue = async (
    sec: IndexedSectionMeta,
    progress: TieredSectionProgress,
    list: AdaptiveMasteryQuestion[],
    sourceKind: 'g3_graduation' | 'g4_frontier'
  ) => {
    const inSec = (q: AdaptiveMasteryQuestion) => q.sectionId === sec.sectionId && !isUnfinishedWrong(q);
    return [
      ...list.filter((q) => !inSec(q)),
      ...(await arrangeSectionQueue({
        sec, progress, queue: list.filter(inSec), sourceKind, todayStr, track: sectionTrack(mastery, sec),
      })),
    ];
  };

  // 1) 示范中学结营迷你模考（独立 12 题双主科组卷：优先全新示范中学启蒙题库 → 无缝接力 16 册 6,005 题拔高拓展题库）
  if (scene === 'mini_mock') {
    const existingMock = mastery.recentOverflowQueue.filter((q) => q.sourceKind === 'mini_mock');
    if (existingMock.length > 0 && !forceMore) {
      return {
        nextMasteryState: mastery,
        activeQueue: existingMock,
        sourceBannerZh: `🏛️ 示范中学双主科结营迷你模拟考（续做本套剩余 ${existingMock.length} 题 · 四带三混编）`,
      };
    }
    const built = await buildHybridMiniMockPaper({
      todayStr,
      sharedState,
    });
    const mockItems = built.items;
    const mergedQueue = [
      ...mastery.recentOverflowQueue.filter((q) => q.sourceKind !== 'mini_mock'),
      ...mockItems,
    ];
    const nextState = compactAdaptiveMasteryState({
      ...mastery,
      recentOverflowQueue: mergedQueue,
      updatedAt: todayStr,
    });
    return {
      nextMasteryState: nextState,
      activeQueue: mockItems,
      sourceBannerZh: built.usedExtensionBank
        ? `🏛️ 示范中学双主科结营模拟考 · 第 ${built.roundNumber} 套全新卷（示范中学启蒙题 + 16 册拔高拓展题库无缝联考）`
        : `🏛️ 示范中学双主科结营模拟考 · 第 ${built.roundNumber} 套全新卷（数学 6 题 + 希腊语 6 题 · 全部新题）`,
    };
  }

  // 1.5) v3.0 区块一专场：纯粹三年级语/数/史阶梯毕业总池（严禁混入任何四年级题，支持三年级数学 8 题满分免修，语/史 85%/80% 扎实毕业）
  if (scene === 'g3_graduation') {
    const g3Subj =
      preferredTrack === 'glossa' || preferredTrack === 'math' || preferredTrack === 'istoria'
        ? preferredTrack
        : undefined;
    const due48hG3 = mastery.due48hQueue
      .filter((q) => q.grade === 3 && (!q.dueDate || q.dueDate <= todayStr))
      .map((q) => ({ ...q, sourceKind: 'due_48h' as const, is48hCheck: true }));
    const keepFuture48h = mastery.due48hQueue.filter(
      (q) => !(q.grade === 3 && (!q.dueDate || q.dueDate <= todayStr))
    );

    const activeSec = pickActiveG3Section(mastery, todayStr, g3Subj);
    if (!activeSec) {
      return {
        nextMasteryState: mastery,
        activeQueue: due48hG3,
        sourceBannerZh: '🎓 恭喜！三年级全 7 册（希腊语 + 数学 + 历史）全部小节已 100% 通关毕业！',
      };
    }

    const secProg = getEffectiveSectionProgress(mastery, activeSec, todayStr);
    // 清理属于已毕业小节或跨阶段失效的旧 g3 队列项，保留本节当前有效顺延项
    const validExistingG3 = mastery.recentOverflowQueue.filter((q) => {
      if (q.sourceKind !== 'g3_graduation') return false;
      if (q.grade !== 3) return false;
      if (isUnfinishedWrong(q)) return true; // 答错还没学完的，刷新或换小节都不能丢
      if (q.sectionId !== activeSec.sectionId) return false;
      if (secProg.stage === 'extension' && q.tier === 'base' && !q.stepDown) return false;
      if (secProg.stage === 'base' && q.tier === 'extension') return false;
      if ((secProg.okIds || []).includes(q.id)) return false;
      return true;
    });

    const alreadyIds = new Set<string>(validExistingG3.map((q) => q.id));
    let appended: AdaptiveMasteryQuestion[] = [];
    if (validExistingG3.length < 10 || forceMore) {
      appended = await buildNextQuestionsForSection({
        sec: activeSec,
        progress: secProg,
        sourceKind: 'g3_graduation',
        todayStr,
        alreadyQueuedIds: alreadyIds,
        maxBatch: 14,
        track: sectionTrack(mastery, activeSec),
      });
    }

    const otherScenesQueue = mastery.recentOverflowQueue.filter(
      (q) => q.sourceKind !== 'g3_graduation' && !(q.grade === 3 && q.is48hCheck)
    );
    const existingDueG3 = mastery.recentOverflowQueue.filter(
      (q) => q.grade === 3 && q.is48hCheck
    );
    const mergedDueG3Map = new Map<string, AdaptiveMasteryQuestion>();
    for (const q of [...existingDueG3, ...due48hG3]) mergedDueG3Map.set(q.id, q);
    const mergedDueG3 = Array.from(mergedDueG3Map.values());
    const arrangedG3 = await arrangeOpenQueue(activeSec, secProg, [...validExistingG3, ...appended], 'g3_graduation');
    const g3ActiveQueue = wrongFirst([...mergedDueG3, ...arrangedG3]);
    const nextSections = {
      ...(mastery.tieredSections || {}),
      [activeSec.sectionId]: secProg,
    };
    const nextState = compactAdaptiveMasteryState({
      ...mastery,
      tieredSections: nextSections,
      // 修复原 Bug：将到期的 48h 留存核验题真正写入队列，防止弹出后蒸发！
      recentOverflowQueue: [...otherScenesQueue, ...g3ActiveQueue],
      due48hQueue: keepFuture48h,
      updatedAt: todayStr,
    });

    const stageLabel =
      secProg.stage === 'probe'
        ? '⚡ 数学 8 题满分免修探底中'
        : secProg.stage === 'extension'
          ? '🔥 第二阶：示范中学拔高（Extension ≥85%/80%）'
          : '🧱 第一阶：校内基石打底（Base ≥85%/80% 解锁拔高）';

    return {
      nextMasteryState: nextState,
      activeQueue: g3ActiveQueue,
      sourceBannerZh: `🎓 三年级毕业专场 · 《${activeSec.unitTitle}》（P.${activeSec.fromPage}-${activeSec.toPage}）· ${stageLabel}`,
    };
  }

  // 1.6) v3.0 区块三专场：100% 纯四年级「先看课本认词 → Base 85%/80% → 解锁 Extension 85%/80%」超前预习系统
  if (scene === 'g4_frontier') {
    // 以前学完、还没做过检查的小节，每天补查一节，不一次全堆给孩子
    const sections = mastery.tieredSections || {};
    const waiting = Object.values(sections)
      .filter((s) => s.grade === 4 && s.stage === 'graduated' && !s.checkIds && !s.masteredDate && String(s.graduatedDate || '') < todayStr)
      .sort((a, b) => String(a.graduatedDate || '').localeCompare(String(b.graduatedDate || '')));
    if (waiting.length > 0 && !Object.values(sections).some((s) => s.checkStart === todayStr)) {
      const started = await startSectionChecks(
        waiting[0],
        [...mastery.due48hQueue, ...mastery.recentOverflowQueue.filter((q) => q.is48hCheck)],
        todayStr,
        todayStr
      );
      if (started) {
        mastery.tieredSections = { ...sections, [waiting[0].sectionId]: started.progress };
        mastery.due48hQueue = [...mastery.due48hQueue, ...started.items];
      }
    }
    // 错题检查全部放出；「学完检查」每天最多 6 道，其余顺延，免得新题没时间做
    let checksToday = mastery.secCheckDay?.d === todayStr ? mastery.secCheckDay.n : 0;
    const dueNow = new Set(
      mastery.due48hQueue.filter((q) => {
        if (q.grade !== 4 || (q.dueDate && q.dueDate > todayStr)) return false;
        return !q.secCheck || ++checksToday <= SECTION_CHECK_DAILY_CAP;
      })
    );
    mastery.secCheckDay = { d: todayStr, n: Math.min(checksToday, SECTION_CHECK_DAILY_CAP) };
    const due48hG4 = mastery.due48hQueue
      .filter((q) => dueNow.has(q))
      .map((q) => ({ ...q, sourceKind: 'due_48h' as const, is48hCheck: true }));
    const keepFuture48h = mastery.due48hQueue.filter((q) => !dueNow.has(q));

    const schoolAnchors = extractG4SchoolAnchors(sharedState);
    let activeSec = pickActiveG4Section(mastery, todayStr, preferredTrack, schoolAnchors);
    // 热身可能已把这一节的过关线凑满：先补晋级，毕业了就换下一节，避免空队列
    for (let i = 0; activeSec && i < 4; i++) {
      const before = getEffectiveSectionProgress(mastery, activeSec, todayStr);
      const after = await reconcileSectionStage(activeSec, before, todayStr);
      if (after === before) break;
      mastery.tieredSections = { ...(mastery.tieredSections || {}), [activeSec.sectionId]: after };
      if (after.stage !== 'graduated') break;
      activeSec = pickActiveG4Section(mastery, todayStr, preferredTrack, schoolAnchors);
    }
    if (!activeSec) {
      return {
        nextMasteryState: mastery,
        activeQueue: due48hG4,
        sourceBannerZh: '🏆 四年级全册已 100% 双阶通关！',
      };
    }

    const secProg = getEffectiveSectionProgress(mastery, activeSec, todayStr);
    const validExistingG4 = mastery.recentOverflowQueue.filter((q) => {
      if (q.sourceKind !== 'g4_frontier') return false;
      if (q.grade !== 4) return false;
      if (isUnfinishedWrong(q)) return true; // 答错还没学完的，刷新或换小节都不能丢
      if (q.sectionId !== activeSec.sectionId) return false;
      if (secProg.stage === 'extension' && q.tier === 'base' && !q.stepDown) return false;
      if (secProg.stage === 'base' && q.tier === 'extension') return false;
      if ((secProg.okIds || []).includes(q.id)) return false;
      return true;
    });

    const alreadyIds = new Set<string>(validExistingG4.map((q) => q.id));
    let appended: AdaptiveMasteryQuestion[] = [];
    if (validExistingG4.length < 10 || forceMore) {
      appended = await buildNextQuestionsForSection({
        sec: activeSec,
        progress: secProg,
        sourceKind: 'g4_frontier',
        todayStr,
        alreadyQueuedIds: alreadyIds,
        maxBatch: 14,
        track: sectionTrack(mastery, activeSec),
      });
    }

    const otherScenesQueue = mastery.recentOverflowQueue.filter(
      (q) => q.sourceKind !== 'g4_frontier' && !(q.grade === 4 && q.is48hCheck)
    );
    const existingDueG4 = mastery.recentOverflowQueue.filter(
      (q) => q.grade === 4 && q.is48hCheck
    );
    const mergedDueG4Map = new Map<string, AdaptiveMasteryQuestion>();
    for (const q of [...existingDueG4, ...due48hG4]) mergedDueG4Map.set(q.id, q);
    const mergedDueG4 = Array.from(mergedDueG4Map.values());
    const arrangedG4 = await arrangeOpenQueue(activeSec, secProg, [...validExistingG4, ...appended], 'g4_frontier');
    const g4ActiveQueue = wrongFirst([...mergedDueG4, ...arrangedG4]);
    const nextSections = {
      ...(mastery.tieredSections || {}),
      [activeSec.sectionId]: secProg,
    };
    const nextState = compactAdaptiveMasteryState({
      ...mastery,
      tieredSections: nextSections,
      // 修复原 Bug：将到期的四年级 48h 留存核验题真正写入队列，确保错题/大意题必复查！
      recentOverflowQueue: [...otherScenesQueue, ...g4ActiveQueue],
      due48hQueue: keepFuture48h,
      updatedAt: todayStr,
    });

    const stageLabel = !secProg.preReadDone
      ? '📖 先读对应课本页认清生词后开题'
      : secProg.stage === 'extension'
        ? '🔥 第二阶：示范中学拔高（Extension ≥85%/80%）'
        : '🧱 第一阶：校内基石摸底（Base ≥85%/80% 解锁拔高）';

    return {
      nextMasteryState: nextState,
      activeQueue: g4ActiveQueue,
      sourceBannerZh: `🚀 四年级以题代学超前 · 《${activeSec.unitTitle}》（练习册 P.${activeSec.fromPage}-${activeSec.toPage}）· ${stageLabel}`,
    };
  }

  // 2) 筛选当前场景对应的已顺延未做题池（兼容旧周末清账与辅助场景）
  const matchesScene = (q: AdaptiveMasteryQuestion) => {
    if (scene === 'cycle_clearing') {
      return (
        q.sourceKind === 'due_48h' ||
        q.sourceKind === 'cycle_review' ||
        q.sourceKind === 'weekday_recent' ||
        q.sourceKind === 'frontier_probe'
      );
    }
    if (scene === 'weekday_recent' || scene === 'frontier_advance') {
      if (
        q.sourceKind !== 'due_48h' &&
        q.sourceKind !== 'weekday_recent' &&
        q.sourceKind !== 'frontier_probe'
      ) {
        return false;
      }
      if (
        preferredTrack &&
        q.subject !== preferredTrack &&
        !q.is48hCheck &&
        q.sourceKind !== 'weekday_recent'
      ) {
        return false;
      }
      return true;
    }
    return false;
  };

  const priorityWeight = (q: AdaptiveMasteryQuestion) => {
    if (q.is48hCheck || q.sourceKind === 'due_48h') return 0; // 48h 防遗忘抽检最优先
    if (scene === 'cycle_clearing' && q.sourceKind === 'cycle_review') return 1;
    if (scene === 'weekday_recent' && q.sourceKind === 'weekday_recent') return 1; // 学校当天 1 分钟抽检
    return 2; // 超前主线 frontier_probe 一路往前推
  };

  // 先把到期的 48h 跨日留存验证题推入队列最前面（Stage 3 闭环！）
  const due48hNow = mastery.due48hQueue
    .filter((q) => !q.dueDate || q.dueDate <= todayStr)
    .map((q) => ({ ...q, sourceKind: 'due_48h' as const, is48hCheck: true }));
  const remainingFuture48h = mastery.due48hQueue.filter((q) => q.dueDate && q.dueDate > todayStr);

  let workingOverflow = [...due48hNow, ...mastery.recentOverflowQueue];
  // 按 ID 去重并按优先级稳定排序
  const seenIds = new Set<string>();
  workingOverflow = workingOverflow
    .filter((q) => {
      if (seenIds.has(q.id)) return false;
      seenIds.add(q.id);
      return true;
    })
    .sort((a, b) => priorityWeight(a) - priorityWeight(b));

  const currentSceneQueue = workingOverflow.filter(matchesScene);
  // 储备水位翻倍（平日/超前常备 >=14 题，周末清账常备 >=16 题），杜绝做完干等！
  const minBuffer = scene === 'cycle_clearing' ? 16 : 14;

  if (currentSceneQueue.length >= minBuffer && !forceMore) {
    const nextState = compactAdaptiveMasteryState({
      ...mastery,
      recentOverflowQueue: workingOverflow,
      due48hQueue: remainingFuture48h,
      updatedAt: todayStr,
    });
    const banner =
      scene === 'cycle_clearing'
        ? `🔄 周末/单休滚动清账 + 超前主线总池（已备妥 ${currentSceneQueue.length} 题，做不完自动顺延）`
        : `🧭 超前主线顺延总池（区块一 ↔ 区块三跨块接力 · 已备妥 ${currentSceneQueue.length} 题）`;
    return {
      nextMasteryState: nextState,
      activeQueue: currentSceneQueue,
      sourceBannerZh: banner,
    };
  }

  // 辅助函数：判断学校刚讲的页码是否早已被我们的超前主线覆盖学透
  const isSchoolBehindFrontier = (
    subj: 'glossa' | 'math' | 'istoria' | 'agglika',
    bkId: string,
    toP: number
  ): boolean => {
    const tr = mastery.curriculumFrontier[subj];
    if (!tr) return false;
    const ladder = SUBJECT_BOOK_LADDERS[subj];
    const sIdx = ladder.indexOf(bkId);
    const fIdx = ladder.indexOf(tr.bookId);
    if (sIdx >= 0 && fIdx >= 0 && sIdx < fIdx) return true;
    if (bkId === tr.bookId && toP < tr.currentPage) return true;
    return false;
  };

  const buildStaticExcludeIds = (): Set<string> => {
    const out = new Set<string>();
    for (const q of workingOverflow) out.add(String(q.id));
    for (const q of mastery.due48hQueue || []) out.add(String(q.id));
    for (const l of sharedState.answer_log || []) {
      if (l?.q) out.add(String(l.q));
    }
    return out;
  };

  const tryPullStaticForRange = async (opts: {
    bookId: string;
    fromPage: number;
    toPage: number;
    sourceKind: AdaptiveMasteryQuestion['sourceKind'];
    count: number;
    preferExtensionFirst?: boolean;
  }): Promise<AdaptiveMasteryQuestion[]> => {
    const excludeIds = buildStaticExcludeIds();
    const hasDirect = STATIC_WORKBOOK_BANK_IDS.has(opts.bookId);
    const pairedWb = findPairedWorkbook(opts.bookId, opts.fromPage, opts.toPage);
    const hasPaired = Boolean(pairedWb && STATIC_WORKBOOK_BANK_IDS.has(pairedWb.wbBook.id));

    if (hasDirect && hasPaired && pairedWb) {
      const wantA = Math.ceil(opts.count / 2);
      const wantB = Math.floor(opts.count / 2);
      const [poolA, poolB] = await Promise.all([
        pullStaticMasteryQuestions({
          bookId: opts.bookId,
          fromPage: opts.fromPage,
          toPage: opts.toPage,
          sourceKind: opts.sourceKind,
          createdDate: todayStr,
          count: opts.count,
          excludeIds,
          preferExtensionFirst: opts.preferExtensionFirst,
        }),
        pullStaticMasteryQuestions({
          bookId: pairedWb.wbBook.id,
          fromPage: pairedWb.wbFrom,
          toPage: pairedWb.wbTo,
          sourceKind: opts.sourceKind,
          createdDate: todayStr,
          count: opts.count,
          excludeIds,
          preferExtensionFirst: opts.preferExtensionFirst,
        }),
      ]);
      const interleaved: AdaptiveMasteryQuestion[] = [];
      const seenMix = new Set<string>();
      const pushUnique = (q: AdaptiveMasteryQuestion) => {
        if (!seenMix.has(q.id)) {
          seenMix.add(q.id);
          interleaved.push(q);
        }
      };
      const headA = poolA.slice(0, wantA);
      const headB = poolB.slice(0, wantB);
      const maxLen = Math.max(headA.length, headB.length);
      for (let i = 0; i < maxLen; i++) {
        if (headA[i]) pushUnique(headA[i]);
        if (headB[i]) pushUnique(headB[i]);
      }
      if (interleaved.length < opts.count) {
        for (const q of [...poolA.slice(wantA), ...poolB.slice(wantB)]) {
          if (interleaved.length >= opts.count) break;
          pushUnique(q);
        }
      }
      return interleaved.slice(0, opts.count);
    }

    if (hasDirect) {
      return pullStaticMasteryQuestions({
        bookId: opts.bookId,
        fromPage: opts.fromPage,
        toPage: opts.toPage,
        sourceKind: opts.sourceKind,
        createdDate: todayStr,
        count: opts.count,
        excludeIds,
        preferExtensionFirst: opts.preferExtensionFirst,
      });
    }
    if (hasPaired && pairedWb) {
      return pullStaticMasteryQuestions({
        bookId: pairedWb.wbBook.id,
        fromPage: pairedWb.wbFrom,
        toPage: pairedWb.wbTo,
        sourceKind: opts.sourceKind,
        createdDate: todayStr,
        count: opts.count,
        excludeIds,
        preferExtensionFirst: opts.preferExtensionFirst,
      });
    }
    return [];
  };

  // 辅助函数：生成一批「超前主线（curriculumFrontier）」先测后教题
  const generateFrontierBatch = async (wantCount: number): Promise<{
    items: AdaptiveMasteryQuestion[];
    label: string;
  }> => {
    const pickKey: 'glossa' | 'math' | 'istoria' | 'agglika' =
      preferredTrack ||
      (['glossa', 'math', 'istoria', 'agglika'] as Array<'glossa' | 'math' | 'istoria' | 'agglika'>).sort((a, b) => {
        const ta = mastery.curriculumFrontier[a];
        const tb = mastery.curriculumFrontier[b];
        if (ta?.needsReinforcement !== tb?.needsReinforcement) {
          return ta?.needsReinforcement ? -1 : 1;
        }
        return (
          (ta?.fastTrackedCount || 0) +
          (ta?.reinforcedCount || 0) -
          ((tb?.fastTrackedCount || 0) + (tb?.reinforcedCount || 0))
        );
      })[0];

    const track = mastery.curriculumFrontier[pickKey];
    const bookMeta = getBookById(track.bookId) || getBookById('g4-glossa-a')!;
    const fp = Math.max(bookMeta.minPage, Math.min(bookMeta.maxPage, track.currentPage));
    const tp = Math.min(bookMeta.maxPage, fp + 2);
    const paired = findPairedWorkbook(bookMeta.id, fp, tp);

    let items: AdaptiveMasteryQuestion[] = await tryPullStaticForRange({
      bookId: bookMeta.id,
      fromPage: fp,
      toPage: tp,
      sourceKind: 'frontier_probe',
      count: wantCount,
      preferExtensionFirst: Boolean(track.needsReinforcement),
    });

    if (items.length < 4) {
      const extr = await extractBookRangeSnippet(bookMeta.id, fp, tp, 4200);
      let wbText = '';
      if (paired) {
        const wbExtr = await extractBookRangeSnippet(
          paired.wbBook.id,
          paired.wbFrom,
          paired.wbTo,
          2600
        );
        wbText = wbExtr.text;
      }

      const pageImages: Array<{ pageNo: number; mimeType: string; data: string }> = [];
      if (isMathBook(bookMeta)) {
        const imgUrl = getMathPageImageUrl(bookMeta, fp);
        if (imgUrl) {
          const b64 = await fetchPageImageBase64(imgUrl);
          if (b64) pageImages.push({ pageNo: fp, ...b64 });
        }
      }

      const fullText = [extr.text, wbText].filter(Boolean).join('\n\n---\n\n');
      if (fullText.length >= 60) {
        try {
          const cacheKey = `mastery:frontier:${bookMeta.id}:${fp}-${tp}:${track.needsReinforcement ? 'reinf' : 'probe'}:${forceMore ? Date.now() : 'v1'}`;
          const apiData = await callTextbookAssist<{
            batchSummaryZh?: string;
            questions?: any[];
          }>(
            cacheKey,
            {
              mode: 'adaptive_mastery_pack',
              packKind: 'frontier_advance',
              bookTitle: `${bookMeta.shortTitle}${paired ? ` + ${paired.wbBook.shortTitle}` : ''}`,
              subject: SUBJECT_DISPLAY_MAP[pickKey],
              grade: bookMeta.grade,
              isWorkbook: false,
              pageRange: `P.${fp}-${tp}`,
              pagesText: fullText,
              pageImages,
              desiredCount: Math.min(10, Math.max(7, wantCount)),
            },
            {
              forceRefresh: forceMore,
              cloudCache: sharedState.textbook_preferences?.aiAssistCache,
              onSaveCloudCache,
            }
          );
          const apiMapped = mapApiPackToMasteryQuestions({
            apiQuestions: apiData?.questions || [],
            sourceKind: 'frontier_probe',
            defaultSubject: pickKey,
            defaultGrade: bookMeta.grade === 3 ? 3 : 4,
            defaultBookId: bookMeta.id,
            fromPage: fp,
            toPage: tp,
            todayStr,
          });
          items = [...items, ...apiMapped];
        } catch {
          // Fallback below
        }
      }
    }

    if (items.length < wantCount) {
      const fb = buildLocalFallbackMasteryPack({
        scene: 'frontier_advance',
        todayStr,
        sharedState,
        count: Math.max(6, wantCount - items.length + 4),
        preferredSubject: pickKey === 'istoria' || pickKey === 'agglika' ? 'glossa' : pickKey,
      });
      items = [...items, ...fb];
    }

    return {
      items,
      label: `《${bookMeta.shortTitle}》P.${fp}-${tp}${
        paired ? `（配练习册 P.${paired.wbFrom}-${paired.wbTo}）` : ''
      }`,
    };
  };

  // 3) 需要从真实教材页 + API 补充新一轮题目（宁多勿少！）
  let generated: AdaptiveMasteryQuestion[] = [];
  let bannerText = '';
  let nextCheckedSchoolKeys = [...(mastery.checkedSchoolRangeKeys || [])];

  if (scene === 'cycle_clearing') {
    const missions = sharedState.daily_missions || {};
    const cycleWin = findLastCycleWindow(todayStr, missions);
    const ctx = await collectStudyPagesContext(
      missions,
      cycleWin.cycleDates,
      sharedState.textbook_preferences?.selectedBookBySubject
    );
    const { recentMistakesSummary, recentVocabSummary } = collectMistakesAndVocabSummary(
      sharedState,
      cycleWin.cycleDates
    );

    generated = await tryPullStaticForRange({
      bookId: ctx.primaryBookId,
      fromPage: ctx.fromPage,
      toPage: ctx.toPage,
      sourceKind: 'cycle_review',
      count: 10,
    });

    if (generated.length < 4 && ctx.combinedText.length >= 80) {
      try {
        const cacheKey = `mastery:cycle:${ctx.primaryBookId}:${ctx.fromPage}-${ctx.toPage}:${todayStr}:${forceMore ? Date.now() : 'v1'}`;
        const apiData = await callTextbookAssist<{ questions?: any[] }>(
          cacheKey,
          {
            mode: 'adaptive_mastery_pack',
            packKind: 'cycle_clearing',
            bookTitle: ctx.sourceSummaryZh,
            subject: SUBJECT_DISPLAY_MAP[ctx.primarySubject],
            grade: ctx.primaryGrade,
            isWorkbook: ctx.primaryBookId.includes('-wb'),
            pageRange: `P.${ctx.fromPage}-${ctx.toPage}`,
            pagesText: ctx.combinedText,
            pageImages: ctx.pageImages,
            recentMistakesSummary,
            recentVocabSummary,
            desiredCount: 10,
          },
          {
            forceRefresh: forceMore,
            cloudCache: sharedState.textbook_preferences?.aiAssistCache,
            onSaveCloudCache,
          }
        );
        const apiMapped = mapApiPackToMasteryQuestions({
          apiQuestions: apiData?.questions || [],
          sourceKind: 'cycle_review',
          defaultSubject: ctx.primarySubject,
          defaultGrade: ctx.primaryGrade,
          defaultBookId: ctx.primaryBookId,
          fromPage: ctx.fromPage,
          toPage: ctx.toPage,
          todayStr,
        });
        generated = [...generated, ...apiMapped];
      } catch {}
    }

    // 额外固定叠加 10 道双主科四带三拓展变式题 + 三年级静态复习螺旋题，确保单次储备达 18-24 题！
    const fb = buildLocalFallbackMasteryPack({
      scene: 'cycle_clearing',
      todayStr,
      sharedState,
      count: 10,
    });
    const excludeSpiral = buildStaticExcludeIds();
    const [g3PoolA, g3PoolB, g3MathA, g3MathB, g3MathG, g3MathD, g3Istoria] = await Promise.all([
      pullStaticMasteryQuestions({
        bookId: 'g3-glossa-wb-a',
        fromPage: 6,
        toPage: 71,
        sourceKind: 'cycle_review',
        createdDate: todayStr,
        count: 2,
        excludeIds: excludeSpiral,
        preferExtensionFirst: true,
      }),
      pullStaticMasteryQuestions({
        bookId: 'g3-glossa-wb-b',
        fromPage: 8,
        toPage: 70,
        sourceKind: 'cycle_review',
        createdDate: todayStr,
        count: 2,
        excludeIds: excludeSpiral,
        preferExtensionFirst: true,
      }),
      pullStaticMasteryQuestions({
        bookId: 'g3-math-wb-a',
        fromPage: 10,
        toPage: 35,
        sourceKind: 'cycle_review',
        createdDate: todayStr,
        count: 1,
        excludeIds: excludeSpiral,
        preferExtensionFirst: true,
      }),
      pullStaticMasteryQuestions({
        bookId: 'g3-math-wb-b',
        fromPage: 10,
        toPage: 33,
        sourceKind: 'cycle_review',
        createdDate: todayStr,
        count: 1,
        excludeIds: excludeSpiral,
        preferExtensionFirst: true,
      }),
      pullStaticMasteryQuestions({
        bookId: 'g3-math-wb-g',
        fromPage: 10,
        toPage: 45,
        sourceKind: 'cycle_review',
        createdDate: todayStr,
        count: 1,
        excludeIds: excludeSpiral,
        preferExtensionFirst: true,
      }),
      pullStaticMasteryQuestions({
        bookId: 'g3-math-wb-d',
        fromPage: 10,
        toPage: 37,
        sourceKind: 'cycle_review',
        createdDate: todayStr,
        count: 1,
        excludeIds: excludeSpiral,
        preferExtensionFirst: true,
      }),
      pullStaticMasteryQuestions({
        bookId: 'g3-istoria-wb',
        fromPage: 5,
        toPage: 57,
        sourceKind: 'cycle_review',
        createdDate: todayStr,
        count: 2,
        excludeIds: excludeSpiral,
        preferExtensionFirst: true,
      }),
    ]);
    const g3StaticSpiral = [...g3PoolA, ...g3PoolB].slice(0, 4);
    const g3MathSpiral = [...g3MathA, ...g3MathB, ...g3MathG, ...g3MathD].slice(0, 4);
    const g3IstoriaSpiral = g3Istoria.slice(0, 2);
    let spiralIdx = 0;
    let mathSpiralIdx = 0;
    let histSpiralIdx = 0;
    const mergedFb = fb.map((q) => {
      if (q.subject === 'glossa' && spiralIdx < g3StaticSpiral.length) {
        return g3StaticSpiral[spiralIdx++];
      }
      if (q.subject === 'math' && mathSpiralIdx < g3MathSpiral.length) {
        return g3MathSpiral[mathSpiralIdx++];
      }
      if (histSpiralIdx < g3IstoriaSpiral.length) {
        return g3IstoriaSpiral[histSpiralIdx++];
      }
      return q;
    });
    generated = [...generated, ...mergedFb];
    bannerText = `🔄 周末滚动清账（${cycleWin.label}）+ 双主科变式拓展池`;
  } else if (scene === 'weekday_recent') {
    // 平日区块一尾部：
    // ① 若学校当天讲的页码尚未抽检过：早已超前学过的只出 2 道题「1分钟回头验」，未超前的新页出 5 道排雷题，且标记已检绝不炒冷饭！
    // ② 其余全部配额直接汇入「超前主线（frontier_probe）」，与区块三跨块接力一路往前推！
    const missions = sharedState.daily_missions || {};
    const ctx = await collectStudyPagesContext(
      missions,
      [addDaysStr(todayStr, -1), todayStr],
      sharedState.textbook_preferences?.selectedBookBySubject
    );
    const schoolRangeKey = `${ctx.primaryBookId}:${ctx.fromPage}-${ctx.toPage}`;
    const alreadyCheckedSchool = nextCheckedSchoolKeys.includes(schoolRangeKey);

    if (!alreadyCheckedSchool && ctx.combinedText.length >= 80) {
      const alreadyAhead = isSchoolBehindFrontier(
        ctx.primarySubject,
        ctx.primaryBookId,
        ctx.toPage
      );
      const spotCount = alreadyAhead ? 2 : 5;
      const staticSpot = await tryPullStaticForRange({
        bookId: ctx.primaryBookId,
        fromPage: ctx.fromPage,
        toPage: ctx.toPage,
        sourceKind: 'weekday_recent',
        count: spotCount,
      });
      if (staticSpot.length > 0) {
        generated.push(...staticSpot.slice(0, spotCount));
        nextCheckedSchoolKeys.push(schoolRangeKey);
      } else {
        try {
          const cacheKey = `mastery:school_spot:${schoolRangeKey}:${todayStr}`;
          const apiData = await callTextbookAssist<{ questions?: any[] }>(
            cacheKey,
            {
              mode: 'adaptive_mastery_pack',
              packKind: 'weekday_recent',
              bookTitle: ctx.sourceSummaryZh,
              subject: SUBJECT_DISPLAY_MAP[ctx.primarySubject],
              grade: ctx.primaryGrade,
              isWorkbook: ctx.primaryBookId.includes('-wb'),
              pageRange: `P.${ctx.fromPage}-${ctx.toPage}`,
              pagesText: ctx.combinedText,
              pageImages: ctx.pageImages,
              desiredCount: 6,
            },
            {
              forceRefresh: false,
              cloudCache: sharedState.textbook_preferences?.aiAssistCache,
              onSaveCloudCache,
            }
          );
          const mapped = mapApiPackToMasteryQuestions({
            apiQuestions: apiData?.questions || [],
            sourceKind: 'weekday_recent',
            defaultSubject: ctx.primarySubject,
            defaultGrade: ctx.primaryGrade,
            defaultBookId: ctx.primaryBookId,
            fromPage: ctx.fromPage,
            toPage: ctx.toPage,
            todayStr,
          }).slice(0, spotCount);
          generated.push(...mapped);
          nextCheckedSchoolKeys.push(schoolRangeKey);
        } catch {}
      }
    }

    // 主力直接拉取超前主线题池，实现「区块一剩余时间直接推进超前主线，没做完顺延区块三」！
    const frontierRes = await generateFrontierBatch(12);
    generated.push(...frontierRes.items);
    bannerText = `🧭 超前主线接力总池（学校慢进度仅做 1 分钟极速抽检，主力直推 ${frontierRes.label}）`;
  } else if (scene === 'frontier_advance') {
    const frontierRes = await generateFrontierBatch(14);
    generated = frontierRes.items;
    bannerText = `🧭 先测后教超前领航：${frontierRes.label}（区块一 ↔ 区块三跨块接力）`;
  }

  const nextOverflow = [...workingOverflow, ...generated].sort(
    (a, b) => priorityWeight(a) - priorityWeight(b)
  );
  const nextState = compactAdaptiveMasteryState({
    ...mastery,
    recentOverflowQueue: nextOverflow,
    due48hQueue: remainingFuture48h,
    checkedSchoolRangeKeys: nextCheckedSchoolKeys,
    updatedAt: todayStr,
  });

  return {
    nextMasteryState: nextState,
    activeQueue: nextOverflow.filter(matchesScene),
    sourceBannerZh: bannerText,
  };
}

/** 宽容数学数值/分数/带分数/带单位判分器 */
export function isLenientMathMatch(
  userRaw: string,
  expectedRaw: string,
  acceptableList: string[] = []
): boolean {
  const UNIT_PATTERN =
    '(?:τετραγωνικά\\s*χιλιόμετρα|τετραγωνικά\\s*μέτρα|τετραγωνικά\\s*εκατοστά|χιλιοστόλιτρα|δευτερόλεπτα|γραμμάρια|χιλιόμετρα|εβδομάδες|χιλιοστά|δεκατόμετρα|εκατοστά|ημέρες|μέρες|μήνες|χρόνια|αιώνες|αιώνας|λεπτά|λεπτα|μέτρα|μετρα|κιλά|κιλα|λίτρα|λίτρο|ωρες|ώρες|τόνοι|τόνους|μοίρες|μοιρες|ευρώ|ευρω|έτη|γραμμ\\.?|τ\\.χλμ\\.?|χλμ\\.?|τ\\.μ\\.?|τ\\.εκ\\.?|δευτ\\.?|χιλ\\.?|δεκ\\.?|εκ\\.?|γρ\\.?|χρ\\.?|μ\\.?|λ\\.?|cm²|m²|km²|ml|€|°|平方厘米|平方米|平方千米|分米|毫米|毫升|千米|公里|千克|小时|分钟|厘米|世纪|星期|米|升|吨|克|元|欧|度|个|只|人|页|天|周|年|月|秒|%)';
  const LEADING_CUR_RE = /^\s*€\s*/i;
  const TRAILING_UNITS_RE = new RegExp(`(?:\\s*${UNIT_PATTERN})+\\s*$`, 'i');

  const cleanMathStr = (s: string) =>
    String(s || '')
      .trim()
      .toLowerCase()
      // 先将带分数中的希腊连词 "1 και 1/2" 统一为 "1 1/2" 以便保留空格解析
      .replace(/(\d+)\s+και\s+(\d+\/\d+)/gi, '$1 $2')
      .replace(LEADING_CUR_RE, '')
      .replace(TRAILING_UNITS_RE, '')
      .trim();

  const parseNumeric = (s: string): number | null => {
    const cleanedWithSpaces = cleanMathStr(s);
    if (!cleanedWithSpaces) return null;
    // 带分数如 "1 1/2" 或 "-2 3/4"
    const mixedMatch = cleanedWithSpaces.match(/^(-?\d+)\s+(\d+)\/(\d+)$/);
    if (mixedMatch) {
      const whole = parseInt(mixedMatch[1], 10);
      const num = parseInt(mixedMatch[2], 10);
      const den = parseInt(mixedMatch[3], 10);
      if (Number.isFinite(whole) && Number.isFinite(num) && Number.isFinite(den) && den !== 0) {
        return whole >= 0 ? whole + num / den : whole - num / den;
      }
    }
    const c = cleanedWithSpaces.replace(/\s+/g, '');
    // 分数如 3/4
    const fracMatch = c.match(/^(-?\d+(?:[.,]\d+)?)\/(-?\d+(?:[.,]\d+)?)$/);
    if (fracMatch) {
      const num = parseFloat(fracMatch[1].replace(',', '.'));
      const den = parseFloat(fracMatch[2].replace(',', '.'));
      if (Number.isFinite(num) && Number.isFinite(den) && den !== 0) return num / den;
    }
    // 希腊语中 1.250 常表示 1250（千分位点），1.250,50 表示 1250.5，而 1,25 表示 1.25（小数逗号）
    let norm = c;
    if (/^-?[1-9]\d{0,2}(\.\d{3})+,\d+$/.test(norm)) {
      norm = norm.replace(/\./g, '').replace(',', '.');
    } else if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(norm)) {
      norm = norm.replace(/\./g, '');
    } else if (/^-?\d+,\d+$/.test(norm)) {
      norm = norm.replace(',', '.');
    } else {
      norm = norm.replace(/,/g, '');
    }
    if (!/^-?\d+(\.\d+)?$/.test(norm)) return null;
    const n = Number(norm);
    return Number.isFinite(n) ? n : null;
  };

  const candidates = [expectedRaw, ...(acceptableList || [])].filter(Boolean);
  const uClean = cleanMathStr(userRaw).replace(/\s+/g, '');
  if (!uClean) return false;

  for (const cand of candidates) {
    const cClean = cleanMathStr(cand).replace(/\s+/g, '');
    if (uClean === cClean) return true;
  }

  const uNum = parseNumeric(userRaw);
  const expectedNum = parseNumeric(expectedRaw);
  if (uNum !== null && expectedNum !== null && Math.abs(uNum - expectedNum) <= 1e-4) {
    return true;
  }
  return false;
}

/** 宽容英语词形/缩写/英美拼写/冠词判分器 */
export function isLenientEnglishMatch(
  userRaw: string,
  expectedRaw: string,
  acceptableList: string[] = []
): boolean {
  const UK_US_MAP: Record<string, string> = {
    favourite: 'favorite',
    colour: 'color',
    colours: 'colors',
    centre: 'center',
    theatre: 'theater',
    travelling: 'traveling',
    travelled: 'traveled',
    programme: 'program',
    mum: 'mom',
    maths: 'math',
    practise: 'practice',
    grey: 'gray',
    organisation: 'organization',
    organisations: 'organizations',
    apologise: 'apologize',
    realise: 'realize',
  };
  const CONTRACTIONS: Array<[RegExp, string]> = [
    [/\bdon't\b/g, 'do not'],
    [/\bdoesn't\b/g, 'does not'],
    [/\bdidn't\b/g, 'did not'],
    [/\bisn't\b/g, 'is not'],
    [/\baren't\b/g, 'are not'],
    [/\bwasn't\b/g, 'was not'],
    [/\bweren't\b/g, 'were not'],
    [/\bcan't\b/g, 'can not'],
    [/\bcannot\b/g, 'can not'],
    [/\bmustn't\b/g, 'must not'],
    [/\bhaven't\b/g, 'have not'],
    [/\bhasn't\b/g, 'has not'],
    [/\bwon't\b/g, 'will not'],
    [/\bi'm\b/g, 'i am'],
    [/\byou're\b/g, 'you are'],
    [/\bhe's\b/g, 'he is'],
    [/\bshe's\b/g, 'she is'],
    [/\bit's\b/g, 'it is'],
    [/\bwe're\b/g, 'we are'],
    [/\bthey're\b/g, 'they are'],
    [/\bi've\b/g, 'i have'],
    [/\byou've\b/g, 'you have'],
    [/\bwe've\b/g, 'we have'],
    [/\bthey've\b/g, 'they have'],
    [/\bi'll\b/g, 'i will'],
    [/\blet's\b/g, 'let us'],
    [/\bthere's\b/g, 'there is'],
    [/\bwhat's\b/g, 'what is'],
    [/\bwhere's\b/g, 'where is'],
    [/\bwho's\b/g, 'who is'],
  ];
  const GRAMMAR_CRITICAL_WORDS = new Set([
    'have', 'has', 'had', 'do', 'does', 'did', 'is', 'are', 'am', 'was', 'were',
    'much', 'many', 'some', 'any', 'can', 'must', 'in', 'on', 'at', 'to', 'for',
    'from', 'under', 'between', 'behind', 'next', 'always', 'often', 'sometimes', 'never',
  ]);
  const EXACT_ARTICLE_OR_PREP = new Set(['a', 'an', 'the', 'in', 'on', 'at', 'some', 'any']);

  const normalizeEn = (raw: string): string => {
    let s = String(raw || '')
      .trim()
      .replace(/[’‘‛´`]/g, "'")
      .toLowerCase()
      .replace(/^[.,!?;:"()\[\]]+|[.,!?;:"()\[\]]+$/g, '')
      .replace(/\bo'clock\b/g, 'oclock')
      .replace(/\s+/g, ' ')
      .trim();
    for (const [rePat, full] of CONTRACTIONS) {
      s = s.replace(rePat, full);
    }
    s = s
      .replace(/[,;:.!?-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ')
      .filter(Boolean)
      .map((w) => UK_US_MAP[w] || w)
      .join(' ');
    return s;
  };

  const uNorm = normalizeEn(userRaw);
  if (!uNorm) return false;

  const candidates = [expectedRaw, ...(acceptableList || [])].filter(Boolean);
  const stripLead = (s: string) => s.replace(/^(?:a|an|the|in|on|at)\s+/i, '').trim();

  for (const cand of candidates) {
    const tNorm = normalizeEn(cand);
    if (!tNorm) continue;
    if (uNorm === tNorm) return true;

    const uBare = stripLead(uNorm);
    const tBare = stripLead(tNorm);
    const tWords = tNorm.split(' ').filter(Boolean);
    if (
      !EXACT_ARTICLE_OR_PREP.has(tNorm) &&
      tWords.length <= 2 &&
      uBare &&
      tBare &&
      uBare === tBare
    ) {
      return true;
    }

    // Safe 1-char typo tolerance for single long content words (>=6 chars)
    if (
      !tNorm.includes(' ') &&
      !uNorm.includes(' ') &&
      tNorm.length >= 6 &&
      !GRAMMAR_CRITICAL_WORDS.has(tNorm) &&
      !tNorm.includes('not') &&
      !uNorm.includes('not') &&
      Math.abs(uNorm.length - tNorm.length) <= 1 &&
      levenshteinDist(uNorm, tNorm) <= 1
    ) {
      return true;
    }
  }
  return false;
}

/** 统一宽容判题（遵循 AGENTS.md Rule A：希腊语/中文/数学/英语全宽容 + 在线语义兜底） */
export async function gradeMasteryAnswer(params: {
  qType: AdaptiveMasteryQuestion['qType'];
  userAnswer: string;
  choiceIndex?: number;
  options?: string[];
  answerIndex?: number;
  expectedAnswer: string;
  acceptableAnswers?: string[];
  promptEl?: string;
  promptZh?: string;
  cloudAltMap?: Record<string, string[]>;
}): Promise<{ ok: boolean; feedbackZh?: string; aiUnavailable?: boolean }> {
  const {
    qType,
    userAnswer,
    choiceIndex,
    options = [],
    answerIndex = 0,
    expectedAnswer,
    acceptableAnswers = [],
    promptEl,
    promptZh,
    cloudAltMap,
  } = params;

  if (qType === 'choice') {
    if (typeof choiceIndex === 'number') {
      return { ok: choiceIndex === answerIndex };
    }
    const u = String(userAnswer || '').trim();
    return { ok: u === expectedAnswer || u === options[answerIndex] };
  }

  if (qType === 'math_input') {
    if (isLenientMathMatch(userAnswer, expectedAnswer, acceptableAnswers)) {
      return { ok: true };
    }
    // 若该题答案实际是希腊词或中文词，再走对应语言宽容比对。
    // 标准答案是三位小数（2,063）时，备选写法 2.063 不能被读成千分位的 2063。
    const wordAccepts = /\d,\d{3}(?!\d)/.test(expectedAnswer)
      ? acceptableAnswers.filter((a) => !/\d\.\d{3}(?!\d)/.test(a))
      : acceptableAnswers;
    if (isLenientGreekMatch(userAnswer, expectedAnswer, wordAccepts)) {
      return { ok: true };
    }
    if (isLenientChineseMatch(userAnswer, expectedAnswer, wordAccepts, promptEl, cloudAltMap)) {
      return { ok: true };
    }
    return { ok: false };
  }

  if (qType === 'short_en') {
    return { ok: isLenientEnglishMatch(userAnswer, expectedAnswer, acceptableAnswers) };
  }

  if (qType === 'short_el') {
    if (isLenientGreekMatch(userAnswer, expectedAnswer, acceptableAnswers)) {
      return { ok: true };
    }
    // 在线宽容语义复核（防同义句/词序差异误伤）
    if (userAnswer.trim().length >= 2 && /[\u0370-\u03FF\u1F00-\u1FFF]/.test(userAnswer)) {
      try {
        const online = await gradeGreekAnswerOnline({
          contextText: promptZh || '',
          questionEl: promptEl || '',
          questionZh: promptZh || '',
          expectedEl: expectedAnswer,
          studentAnswer: userAnswer,
        });
        if (!online) return { ok: false, aiUnavailable: true };
        if (online.isAcceptable) {
          return { ok: true, feedbackZh: online.feedbackZh };
        }
        return { ok: false, feedbackZh: online.feedbackZh || undefined };
      } catch {
        return { ok: false, aiUnavailable: true };
      }
    }
    return { ok: false };
  }

  // short_zh
  if (isLenientChineseMatch(userAnswer, expectedAnswer, acceptableAnswers, promptEl, cloudAltMap)) {
    return { ok: true };
  }
  if (userAnswer.trim().length >= 1 && /[\u4e00-\u9fa50-9]/.test(userAnswer)) {
    const aiZh = await judgeSemanticTranslationOnline({
      direction: 'gr_to_zh',
      sourceText: promptEl || expectedAnswer,
      expectedTarget: expectedAnswer,
      studentAnswer: userAnswer.trim(),
    });
    if (!aiZh) return { ok: false, aiUnavailable: true };
    if (aiZh.equivalent) {
      return { ok: true, feedbackZh: aiZh.reasonZh || undefined };
    }
  }
  return { ok: false };
}

type DueReviewCore = Pick<
  AdaptiveMasteryQuestion,
  | 'topicZh' | 'qType' | 'promptEl' | 'promptZh' | 'options' | 'answerIndex'
  | 'expectedAnswer' | 'acceptableAnswers' | 'explanation' | 'followUp'
>;

const REVIEW_PREFIX = '【错题跨日复查】';

/**
 * 跨日复查题：把「主题」和「变式」对调。
 * 复查考的是变式题，讲解就必须是变式自己的讲解；复查再答错时，追问回到原主题，
 * 而不是把刚亮过答案的同一道题再端上来（2026-12-25 查实 13/13 道复查题都是这个毛病）。
 */
export function swapMainAndFollowUp(q: DueReviewCore): DueReviewCore {
  const fu = q.followUp;
  return {
    topicZh: q.topicZh,
    qType: fu.qType,
    promptEl: fu.promptEl,
    promptZh: `${REVIEW_PREFIX}${fu.promptZh.replace(REVIEW_PREFIX, '')}`,
    options: fu.options,
    answerIndex: fu.answerIndex,
    expectedAnswer: fu.expectedAnswer,
    acceptableAnswers: fu.acceptableAnswers,
    explanation: {
      coreRuleZh: `考点：${q.topicZh}`,
      stepByStepZh: fu.explanationZh,
      trapTipZh: '先看清题目到底问什么，再动笔。',
    },
    followUp: {
      qType: q.qType,
      promptEl: q.promptEl,
      promptZh: q.promptZh.replace(REVIEW_PREFIX, ''),
      options: q.options,
      answerIndex: q.answerIndex,
      expectedAnswer: q.expectedAnswer,
      acceptableAnswers: q.acceptableAnswers,
      explanationZh: q.explanation.stepByStepZh || q.explanation.coreRuleZh,
    },
  };
}

/** 修复云端已排队的旧复查题（变式 = 原题、讲解张冠李戴）：按题号找回原题重新对调；找不到就保持原样 */
async function repairLegacyDueReviews(
  list: AdaptiveMasteryQuestion[],
  todayStr: string
): Promise<AdaptiveMasteryQuestion[]> {
  return Promise.all(
    list.map(async (q) => {
      if (!q.is48hCheck || !q.followUp || q.promptEl !== q.followUp.promptEl) return q;
      const baseId = extractCanonicalFallbackId(
        String(q.id).replace(/^ret48h_/, '').replace(/_\d{4}-\d{2}-\d{2}$/, '')
      );
      let origin: DueReviewCore | undefined;
      if (/^mg_/.test(baseId)) {
        const isMath = /^mg_math/.test(baseId);
        const raw = ((isMath ? modelGymMathData : modelGymGreekData) as any[]).find(
          (x) => String(x.id) === baseId
        );
        if (raw) {
          origin = convertProtypaItemToMastery(raw, isMath ? 'math' : 'glossa', 'mini_mock', todayStr);
        }
      } else {
        const bank = await loadStaticWorkbookBank(q.bookId);
        origin = bank?.questions.find((x) => x.id === baseId);
      }
      return origin ? { ...q, ...swapMainAndFollowUp(origin) } : q;
    })
  );
}

const SECTION_CHECK_DAILY_CAP = 6;

const reviewBaseKey = (id: string) => String(id).replace(/^ret48h_/, '').replace(/_\d{4}-\d{2}-\d{2}$/, '');

/** 给学完的四年级小节安排检查：挑 2 道新的，再加上这一节还没过关的错题 */
async function startSectionChecks(
  sec: TieredSectionProgress,
  dueQueue: AdaptiveMasteryQuestion[],
  todayStr: string,
  dueDate: string
): Promise<{ progress: TieredSectionProgress; items: AdaptiveMasteryQuestion[] } | null> {
  const wrongKeys = dueQueue.filter((q) => q.sectionId === sec.sectionId).map((q) => reviewBaseKey(q.id));
  const picked = (await pickSectionCheckQuestions(sec.sectionId, todayStr)).filter((q) => !wrongKeys.includes(q.id));
  if (picked.length === 0 && wrongKeys.length === 0) return null;
  return {
    progress: { ...sec, checkStart: todayStr, checkIds: Array.from(new Set([...wrongKeys, ...picked.map((q) => q.id)])) },
    items: picked.map((q) => ({
      ...q,
      ...swapMainAndFollowUp(q),
      promptZh: q.followUp.promptZh,
      id: `ret48h_${q.id}_${todayStr}`,
      sourceKind: 'due_48h' as const,
      is48hCheck: true,
      secCheck: true,
      retStage: 1 as const,
      dueDate,
    })),
  };
}

/** 会升降难度的闯关题（不含隔天、第 7 天检查） */
export const isLadderQuestion = (q: AdaptiveMasteryQuestion) =>
  Boolean(q.sectionId) && !q.is48hCheck && (q.sourceKind === 'g3_graduation' || q.sourceKind === 'g4_frontier');

/**
 * 结算一道先测后教 / 阶梯闯关题目的作答结果：
 * 1. 写入双维学情探针日志（cs / fu / ret48h / bc / ms）与近 7 天三年级/四年级日均速度统计
 * 2. 若答错希腊语/语法/词汇类题目，自动推入 practiceBackflowItems 回流 /practice 艾宾浩斯循环
 * 3. v3.0：对 g3_graduation / g4_frontier 执行精确两级阶梯状态机（Base >=85%/80% 解锁 Extension -> Extension >=85%/80% 毕业，三年级数学支持 8 题满分免修），并在阶段晋级或小节毕业时立即平滑装填下一阶段/下一节题目！
 */
export async function settleMasteryQuestionOutcome(params: {
  sharedState: SharedState;
  todayStr: string;
  scene: MasteryScene;
  question: AdaptiveMasteryQuestion;
  firstTryOk: boolean;
  followUpOk?: boolean;
  followUpElapsedMs?: number;
  followUpAttempts?: number;
  /** 孩子自己选的错因 */
  reason?: RemedyReason;
  /** 两轮新题都没过 */
  needsTutor?: boolean;
  elapsedMs: number;
  skipped?: boolean;
  /** 因为报错才跳过 */
  reported?: boolean;
  probeAlreadyLogged?: boolean;
  /** 综合题看过中文才作答：照常计分，但不算升级 */
  peeked?: boolean;
  /** 他的答案 */
  answer?: string;
  /** 答对后看图解的过程 */
  walk?: WalkStats;
  /** 答错重学的过程 */
  remedy?: RemedyResult;
}): Promise<{
  nextMasteryState: AdaptiveMasteryState;
  newLogEntries: AnswerLogEntry[];
  frontierAdvanceBanner?: string;
  /** 难度升降提示 */
  levelNotice?: string;
}> {
  const {
    sharedState,
    todayStr,
    scene,
    question,
    firstTryOk,
    followUpOk,
    followUpElapsedMs,
    followUpAttempts,
    elapsedMs,
  } = params;

  const mastery = ensureAdaptiveMasteryState(sharedState, todayStr);
  // 首答已判错、标准答案和讲解都亮过之后再点「跳过 / 报错」：照样放行下一题（不卡人），
  // 但这题按答错结算 —— 进错题、回流与明日复查，绝不重新排队让他拿着答案再做一次「首答对」。
  const abandonedAfterWrong = Boolean(
    params.skipped && mastery.lockedProbeWrong?.[question.id]?.loggedAt
  );
  const skipped = Boolean(params.skipped) && !abandonedAfterWrong;
  const probeAlreadyLogged = Boolean(params.probeAlreadyLogged) || abandonedAfterWrong;
  const modName =
    scene === 'mini_mock'
      ? 'adaptive_mock'
      : scene === 'g3_graduation'
        ? 'adaptive_g3'
        : scene === 'g4_frontier'
          ? 'adaptive_frontier'
          : scene === 'cycle_clearing'
            ? 'adaptive_cycle'
            : scene === 'frontier_advance'
              ? 'adaptive_frontier'
              : 'adaptive_b1';
  const bookCode = `${question.bookId}:p${question.fromPage}-${question.toPage}`;
  const nowMs = Date.now();
  const safeMs = Math.min(300000, Math.max(300, Math.round(elapsedMs)));

  const newLogs: AnswerLogEntry[] = [];
  if (!skipped) {
    if (!probeAlreadyLogged) {
      newLogs.push({
        d: todayStr,
        m: modName,
        q: String(question.id).slice(0, 40),
        ok: firstTryOk,
        h: false,
        ms: safeMs,
        t: nowMs,
        cs: scene === 'cycle_clearing' || scene === 'g3_graduation' || Boolean(question.is48hCheck),
        bc: !firstTryOk && safeMs < 2500 ? true : undefined,
        ret48h: Boolean(question.is48hCheck || question.sourceKind === 'due_48h'),
        ...(question.tier && !question.is48hCheck ? { lv: questionLevel(question) } : {}),
        ...(params.peeked ? { pk: true } : {}),
        ...(params.answer ? (firstTryOk ? { a: params.answer.slice(0, 40) } : { w: [params.answer.slice(0, 40)] }) : {}),
        ...(params.walk ? { wk: params.walk } : {}),
        ...(question.is48hCheck && !question.secCheck ? { chk: question.retStage === 7 ? (7 as const) : (1 as const) } : {}),
        bookCode,
        conceptSlug: question.conceptSlug,
      });
    }
    if (!firstTryOk && typeof followUpOk === 'boolean') {
      const safeFuMs =
        typeof followUpElapsedMs === 'number' && followUpElapsedMs > 0
          ? Math.min(300000, Math.max(500, Math.round(followUpElapsedMs)))
          : 6000;
      newLogs.push({
        d: todayStr,
        m: modName,
        q: `${String(question.id).slice(0, 36)}_fu`,
        ok: followUpOk,
        h: false,
        ms: safeFuMs,
        t: nowMs + 1,
        fu: true,
        ...(typeof followUpAttempts === 'number' && followUpAttempts > 0
          ? { fuAttempts: followUpAttempts }
          : {}),
        ...(params.reason ? { rs: params.reason } : {}),
        ...(params.needsTutor ? { nt: true } : {}),
        ...(params.remedy ? remedyLogFields(params.remedy) : {}),
        bookCode,
        conceptSlug: question.conceptSlug,
      });
    }
  }

  // 从待做队列移除当前题（若跳过则挪到队尾，保证不阻塞且后续还能补做）
  let remainingQueue = mastery.recentOverflowQueue.filter((q) => q.id !== question.id);
  if (skipped) {
    // 闯关题只能往后放一次；第二次再跳，题目留在原位。报错的不限
    if (question.skipUsed && !params.reported) {
      remainingQueue = mastery.recentOverflowQueue;
    } else {
      remainingQueue.push({
        ...question,
        skips: (question.skips || 0) + 1,
        ...(isLadderQuestion(question) ? { skipUsed: true } : {}),
        ...(params.reported ? { reported: true } : {}),
      });
    }
  }

  // 错题自动回流到 /practice 九大模块（仅限希腊语与历史，防止数学题滞留死队列；数学错题走 due48hQueue + 本节重测闭环）
  let nextBackflow = [...mastery.practiceBackflowItems].filter(
    (b) => b && (b.subject === 'glossa' || b.subject === 'istoria')
  );
  if (
    !skipped &&
    !firstTryOk &&
    (question.subject === 'glossa' || question.subject === 'istoria')
  ) {
    const keyTerm = question.keyTerms?.[0];
    const isChoice =
      question.qType === 'choice' &&
      Array.isArray(question.options) &&
      question.options.length >= 2;
    const safeOptions = isChoice
      ? question.options.map((o) => String(o || '').trim()).filter(Boolean)
      : [];
    let safeAnswerIndex = -1;
    if (isChoice && safeOptions.length >= 2) {
      if (
        typeof question.answerIndex === 'number' &&
        question.answerIndex >= 0 &&
        question.answerIndex < safeOptions.length
      ) {
        safeAnswerIndex = question.answerIndex;
      } else {
        safeAnswerIndex = safeOptions.findIndex((o) => o === question.expectedAnswer);
      }
    }
    const isValidChoice = isChoice && safeOptions.length >= 2 && safeAnswerIndex >= 0;
    const resolvedExpectedAnswer = isValidChoice
      ? safeOptions[safeAnswerIndex]
      : String(question.expectedAnswer || '').trim();
    const resolvedAcceptable = Array.from(
      new Set(
        [resolvedExpectedAnswer, ...(question.acceptableAnswers || [])]
          .map((x) => String(x || '').trim())
          .filter(Boolean)
      )
    );
    const bfId = `bf_${normalizeGreekKey(question.id || question.conceptSlug || question.promptEl).slice(0, 32)}`;
    const existingIdx = nextBackflow.findIndex((b) => b.id === bfId);
    const item: PracticeBackflowItem = {
      id: bfId,
      addedDate: todayStr,
      subject: question.subject,
      conceptSlug: question.conceptSlug,
      bookCode,
      qType: isValidChoice
        ? 'choice'
        : question.qType === 'short_zh'
          ? 'short_zh'
          : 'short_el',
      promptEl: question.promptEl,
      promptZh: question.promptZh,
      options: isValidChoice ? safeOptions : [],
      answerIndex: isValidChoice ? safeAnswerIndex : -1,
      expectedAnswer: resolvedExpectedAnswer,
      acceptableAnswers: resolvedAcceptable,
      keyTermEl: keyTerm?.el || undefined,
      keyTermZh: keyTerm?.zh || undefined,
      tipZh: `${question.explanation.coreRuleZh} · ${question.explanation.trapTipZh}`.slice(0, 180),
      reviewCount: existingIdx >= 0 ? (nextBackflow[existingIdx].reviewCount || 0) : 0,
      consecutiveOk: 0,
    };
    if (existingIdx >= 0) {
      nextBackflow[existingIdx] = item;
    } else {
      nextBackflow.push(item);
    }
  }

  // 错题两次检查：答错 → 隔天不提示再考 → 做对后第 7 天再考一次，两次都对才算学会；任何一次又错就从隔天重来
  let nextDue48h = [...mastery.due48hQueue];
  let nextTutorList = [...(mastery.tutorList || [])];
  const checkBaseKey = String(question.id).replace(/^ret48h_/, '').replace(/_\d{4}-\d{2}-\d{2}$/, '');
  const passedFirstCheck = !skipped && firstTryOk && Boolean(question.is48hCheck) && question.retStage !== 7;
  if (!skipped && (!firstTryOk || passedFirstCheck)) {
    const dueItem: AdaptiveMasteryQuestion = {
      ...question,
      // 示范中学题自带的变式只是问一个词，太弱：检查时仍考原题
      ...(/^mg_(?:math_g\d|gr)_\d+/.test(checkBaseKey) ? {} : swapMainAndFollowUp(question)),
      ...(firstTryOk && question.secCheck ? { promptZh: question.followUp.promptZh } : {}),
      id: `ret48h_${checkBaseKey}_${todayStr}`,
      sourceKind: 'due_48h',
      is48hCheck: true,
      secCheck: firstTryOk ? question.secCheck : undefined,
      retStage: passedFirstCheck ? 7 : 1,
      dueDate: addDaysStr(todayStr, passedFirstCheck ? SECOND_CHECK_GAP_DAYS : 1),
    };
    nextDue48h = nextDue48h.filter((x) => !String(x.id || '').includes(checkBaseKey));
    nextDue48h.push(dueItem);
  }
  if (params.needsTutor) {
    nextTutorList = upsertTutorItem(nextTutorList, {
      id: checkBaseKey,
      date: todayStr,
      topicZh: question.topicZh,
      promptEl: question.promptEl.slice(0, 400),
      promptZh: question.promptZh.replace(REVIEW_PREFIX, '').slice(0, 300),
      bookCode,
    });
  } else if (!skipped && firstTryOk && question.is48hCheck && question.retStage === 7) {
    nextTutorList = nextTutorList.filter((x) => x.id !== checkBaseKey);
  }

  let nextFrontier = { ...mastery.curriculumFrontier };
  let nextTieredSections = { ...(mastery.tieredSections || {}) };
  let nextDailySolved = { ...(mastery.dailySolvedStats || {}) };
  let nextLvTrack = { ...(mastery.lvTrack || {}) };
  let frontierAdvanceBanner: string | undefined;
  let levelNotice: string | undefined;

  if (!skipped && !question.is48hCheck) {
    const prevDayRow = nextDailySolved[todayStr] || { g3: 0, g4: 0 };
    nextDailySolved[todayStr] = {
      g3: prevDayRow.g3 + (question.grade === 3 ? 1 : 0),
      g4: prevDayRow.g4 + (question.grade === 4 ? 1 : 0),
    };
  }

  // v3.0 两级阶梯（Base 85%/80% -> Extension 85%/80% + 三年级数学 8 题满分免修）实时判分与晋级
  if (
    !skipped &&
    !question.is48hCheck &&
    question.sectionId &&
    (question.sourceKind === 'g3_graduation' || question.sourceKind === 'g4_frontier')
  ) {
    const secMeta = getSectionMetaById(question.sectionId);
    const loadedSec = secMeta ? await loadSectionQuestions(secMeta.sectionId) : null;
    if (secMeta && loadedSec) {
      const prevProg = getEffectiveSectionProgress(mastery, secMeta, todayStr);
      const baseIdSet = new Set(loadedSec.baseQs.map((q) => q.id));
      const extIdSet = new Set(loadedSec.extQs.map((q) => q.id));
      const track = sectionTrack(mastery, secMeta);
      // 几秒乱点又没学会的，不给闯关进度：这题之后还会再出
      const blindMiss = !firstTryOk && safeMs < 2500 && followUpOk === false;
      const evalRes = blindMiss ? { nextProgress: prevProg, transitionBanner: undefined, justGraduated: false } : evaluateSectionTransitionAfterAnswer({
        sec: secMeta,
        prevProgress: prevProg,
        questionId: question.id,
        tier: question.tier || (extIdSet.has(question.id) ? 'extension' : 'base'),
        firstTryOk,
        baseQuestionIds: baseIdSet,
        extQuestionIds: extIdSet,
        todayStr,
        placementIds: activePlacement(secMeta, prevProg, loadedSec.baseQs, track).map((q) => q.id),
      });
      // 看过中文才做对的不算数；答错照样降级
      if (!(firstTryOk && params.peeked)) {
        const leveled = applyLevelAfterAnswer({
          sec: secMeta, prev: prevProg, next: evalRes.nextProgress, question, ok: firstTryOk, track,
        });
        evalRes.nextProgress = leveled.progress;
        levelNotice = leveled.notice;
        const tk = trackKey(secMeta.grade, secMeta.subject);
        nextLvTrack[tk] = pushTrack(nextLvTrack[tk], firstTryOk);
      }
      const nextTrack = nextLvTrack[trackKey(secMeta.grade, secMeta.subject)];

      nextTieredSections[secMeta.sectionId] = evalRes.nextProgress;
      if (evalRes.transitionBanner) {
        frontierAdvanceBanner = evalRes.transitionBanner;
      }

      const stageChanged = evalRes.nextProgress.stage !== prevProg.stage;

      if (evalRes.justGraduated) {
        // 清理已毕业小节的剩余队列项
        remainingQueue = remainingQueue.filter((q) => q.sectionId !== secMeta.sectionId || q.is48hCheck);

        // 四年级学完只算「学完」，隔天和第 7 天都做对才算「已掌握」
        if (secMeta.grade === 4) {
          const started = await startSectionChecks(evalRes.nextProgress, [...nextDue48h, ...remainingQueue.filter((q) => q.is48hCheck)], todayStr, addDaysStr(todayStr, 1));
          if (started) {
            nextTieredSections[secMeta.sectionId] = started.progress;
            nextDue48h = [...nextDue48h, ...started.items];
          }
        }

        // 若是四年级小节毕业，同步推进 curriculumFrontier 课本页码指针（与 Step 2 预习领航联动）
        if (secMeta.grade === 4) {
          const prevTrack = nextFrontier[secMeta.subject];
          if (prevTrack) {
            const nextSecSameSubj = getAllIndexedSections({
              grade: 4,
              subject: secMeta.subject,
            }).find((s) => nextTieredSections[s.sectionId]?.stage !== 'graduated');
            nextFrontier[secMeta.subject] = {
              ...prevTrack,
              grade: 4,
              bookId: nextSecSameSubj ? nextSecSameSubj.tbBookId : secMeta.tbBookId,
              currentPage: nextSecSameSubj ? nextSecSameSubj.tbFrom : secMeta.tbTo + 1,
              completedRanges: [
                ...(prevTrack.completedRanges || []).slice(-35),
                `${secMeta.bookId}:${secMeta.fromPage}-${secMeta.toPage}`,
              ],
              fastTrackedCount:
                (prevTrack.fastTrackedCount || 0) +
                (evalRes.nextProgress.graduatedViaFastProbe ? 1 : 0),
              reinforcedCount:
                (prevTrack.reinforcedCount || 0) +
                (evalRes.nextProgress.graduatedViaFastProbe ? 0 : 1),
              needsReinforcement: false,
              updatedAt: todayStr,
            };
          }
        }

        // 立即平滑装填下一个待推进小节的首批题目，做到 0 卡顿切换下一课
        const tempMastery: AdaptiveMasteryState = {
          ...mastery,
          tieredSections: nextTieredSections,
          curriculumFrontier: nextFrontier,
        };
        const schoolAnchors = extractG4SchoolAnchors(sharedState);
        const nextSec =
          question.sourceKind === 'g3_graduation'
            ? pickActiveG3Section(tempMastery, todayStr)
            : pickActiveG4Section(tempMastery, todayStr, undefined, schoolAnchors);
        if (nextSec) {
          const nextProg = getEffectiveSectionProgress(tempMastery, nextSec, todayStr);
          nextTieredSections[nextSec.sectionId] = nextProg;
          const nextBatch = await buildNextQuestionsForSection({
            sec: nextSec,
            progress: nextProg,
            sourceKind: question.sourceKind,
            todayStr,
            maxBatch: 14,
            track: nextLvTrack[trackKey(nextSec.grade, nextSec.subject)],
          });
          remainingQueue = [...remainingQueue, ...nextBatch];
        }
      } else if (stageChanged) {
        // 例如 probe -> base（免修探底出错转全量 Base）或 base -> extension（解锁拔高）：立即刷新本节队列为新阶段题目！
        remainingQueue = remainingQueue.filter((q) => q.sectionId !== secMeta.sectionId || q.is48hCheck);
        const nextBatch = await buildNextQuestionsForSection({
          sec: secMeta,
          progress: evalRes.nextProgress,
          sourceKind: question.sourceKind,
          todayStr,
          maxBatch: 14,
          track: nextTrack,
        });
        remainingQueue = [...remainingQueue, ...nextBatch];
      } else {
        // 同阶段继续：若本节剩余已排队的题少于 3 道且仍未达标（如需要补出剩余新题或错题重测），立即补齐！
        const leftInSec = remainingQueue.filter((q) => q.sectionId === secMeta.sectionId && !q.is48hCheck && !q.stepDown);
        if (leftInSec.length < 3) {
          const alreadyIds = new Set(leftInSec.map((q) => q.id));
          const extra = await buildNextQuestionsForSection({
            sec: secMeta,
            progress: evalRes.nextProgress,
            sourceKind: question.sourceKind,
            todayStr,
            alreadyQueuedIds: alreadyIds,
            maxBatch: 10,
            track: nextTrack,
          });
          remainingQueue = [...remainingQueue, ...extra];
        }
        const open = (q: AdaptiveMasteryQuestion) =>
          q.sectionId === secMeta.sectionId && !q.is48hCheck && !mastery.lockedProbeWrong?.[q.id]?.loggedAt;
        const arranged = await arrangeSectionQueue({
          sec: secMeta,
          progress: evalRes.nextProgress,
          // 做完一道，刚才跳过的就回到原来的难度位置，不能一直躲在后面
          queue: remainingQueue.filter(open).map((q) => (q.skips && !q.reported ? { ...q, skips: 0 } : q)),
          sourceKind: question.sourceKind,
          todayStr,
          track: nextTrack,
        });
        remainingQueue = [...remainingQueue.filter((q) => !open(q)), ...arranged];
      }
    }
  } else if (!skipped && question.sourceKind === 'frontier_probe') {
    const sameRangeLeft = remainingQueue.filter(
      (q) =>
        q.sourceKind === 'frontier_probe' &&
        q.bookId === question.bookId &&
        q.fromPage === question.fromPage
    );
    if (sameRangeLeft.length === 0) {
      const trackKey = question.subject;
      const prevTrack = nextFrontier[trackKey];
      if (prevTrack) {
        nextFrontier[trackKey] = {
          ...prevTrack,
          currentPage: prevTrack.currentPage + 2,
          reinforcedCount: (prevTrack.reinforcedCount || 0) + 1,
          updatedAt: todayStr,
        };
      }
    }
  }

  // 第 7 天检查通过：从待检查里划掉；全部划完，这一节才是「已掌握」
  if (!skipped && firstTryOk && question.is48hCheck && question.retStage === 7 && question.sectionId) {
    const sec = nextTieredSections[question.sectionId];
    if (sec?.checkIds && !sec.masteredDate) {
      const left = sec.checkIds.filter((id) => id !== checkBaseKey);
      nextTieredSections[question.sectionId] = {
        ...sec,
        checkIds: left,
        ...(left.length === 0 ? { masteredDate: todayStr } : {}),
      };
      if (left.length === 0) {
        frontierAdvanceBanner = `🏅 《${getSectionMetaById(question.sectionId)?.unitTitle || '这一节'}》两次检查都通过，已掌握！`;
      }
    }
  }

  const nextLockedProbeWrong = { ...(mastery.lockedProbeWrong || {}) };
  // 真跳过（未判错，或用过沙漏后又跳过）时保留记录，防止跳一圈回来又能再用一次沙漏
  if (!skipped) delete nextLockedProbeWrong[question.id];

  const nextCompletedMockIds = Array.isArray(mastery.completedMockIds)
    ? [...mastery.completedMockIds]
    : [];
  if (!skipped && (scene === 'mini_mock' || question.sourceKind === 'mini_mock')) {
    const canonMockId = extractCanonicalFallbackId(question.id);
    if (canonMockId && !nextCompletedMockIds.includes(canonMockId)) {
      nextCompletedMockIds.push(canonMockId);
    }
  }

  const nextState = compactAdaptiveMasteryState({
    ...mastery,
    curriculumFrontier: nextFrontier,
    tieredSections: nextTieredSections,
    lvTrack: nextLvTrack,
    dailySolvedStats: nextDailySolved,
    lockedProbeWrong: nextLockedProbeWrong,
    recentOverflowQueue: remainingQueue,
    due48hQueue: nextDue48h,
    tutorList: nextTutorList,
    practiceBackflowItems: nextBackflow,
    completedMockIds: nextCompletedMockIds,
    updatedAt: todayStr,
  });

  return {
    nextMasteryState: nextState,
    newLogEntries: newLogs,
    frontierAdvanceBanner,
    levelNotice,
  };
}

const toRemedyFromBank = (raw: any, subject: 'math' | 'glossa'): RemedyQuestion => ({
  id: String(raw.id),
  subject,
  tier: raw.tier === 'A' ? 'base' : 'extension',
  topicZh: String(raw.topic || ''),
  qType: 'choice',
  promptEl: String(raw.greekStem || ''),
  promptZh: String(raw.zhStem || ''),
  options: (raw.options || []).map(String),
  answerIndex: Number(raw.answerIndex) || 0,
  expectedAnswer: String(raw.options?.[raw.answerIndex] || ''),
  acceptableAnswers: [],
  keyTerms: raw.keyTerms || [],
  explanation: {
    coreRuleZh: String(raw.explanation?.takeaway || raw.explanation?.zhBreakdown || ''),
    stepByStepZh: (raw.explanation?.stepByStep || []).join('\n'),
    trapTipZh: String(raw.explanation?.trapWarning || ''),
  },
  visual: raw.visual || undefined,
  svgDiagram: raw.svgDiagram || undefined,
});

/** 模拟考、回访里的示范中学数学题：按题号和题干取图解（回访会把主题目和同类题对调，要按题干认） */
export function getModelGymVisual(q: { id: string; promptEl: string }): { visual?: MathVisual; svgDiagram?: string } {
  if (!q.id.includes('mg_math_')) return {};
  const raw = (modelGymMathData as any[]).find((x) => x.greekStem === q.promptEl || x.followUp?.promptEl === q.promptEl);
  if (!raw) return {};
  return raw.greekStem === q.promptEl
    ? { visual: raw.visual, svgDiagram: raw.svgDiagram || undefined }
    : { visual: raw.followUp?.visual };
}

/** 示范中学专项：同科同年级的题，供「换新题」和「退一级」挑选 */
export function getModelGymRemedySiblings(id: string, grade: number): RemedyQuestion[] {
  const isMath = /mg_math|mg_ext_g\d-math/.test(id);
  return ((isMath ? modelGymMathData : modelGymGreekData) as any[])
    .filter((x) => x.grade === grade)
    .map((x) => toRemedyFromBank(x, isMath ? 'math' : 'glossa'));
}

/** 同一小节的题；大题库取不到时返回空数组 */
export async function getSectionRemedySiblings(q: Pick<AdaptiveMasteryQuestion, 'bookId' | 'fromPage' | 'toPage'>): Promise<RemedyQuestion[]> {
  const bank = await loadStaticWorkbookBank(q.bookId).catch(() => null);
  return (bank?.questions || []).filter((x) => x.fromPage === q.fromPage && x.toPage === q.toPage);
}

export { toRemedyFromBank, variantFromFollowUp };
