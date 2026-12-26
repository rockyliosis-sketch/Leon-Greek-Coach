import type { SharedState } from '../dbService';
import { extractCanonicalFallbackId } from './adaptiveMasteryService';
import { loadStaticWorkbookBank, type StaticWorkbookQuestion } from './staticWorkbookBankLoader';
import { findWorkbookVisual, loadWorkbookVisuals, type WorkbookVisuals } from './workbookVisuals';
import type { ModelGymQuestion } from '../components/ModelGymnasiumExamPanel';

/** 大题库题进示范中学专项时的题号前缀；以 mg_ 开头才会被永久记住做没做过 */
export const MODEL_GYM_EXT_PREFIX = 'mg_ext_';
/** 某科某年级没做过的启蒙题少于这个数，就把大题库拔高题取来接上 */
const LOW_WATER = 10;

const BOOKS: Array<{ subject: 'math' | 'greek'; grade: 3 | 4; bookIds: string[] }> = [
  { subject: 'math', grade: 3, bookIds: ['g3-math-wb-a', 'g3-math-wb-b', 'g3-math-wb-g', 'g3-math-wb-d'] },
  { subject: 'math', grade: 4, bookIds: ['g4-math-wb-a', 'g4-math-wb-b', 'g4-math-wb-g', 'g4-math-wb-d'] },
  { subject: 'greek', grade: 3, bookIds: ['g3-glossa-wb-a', 'g3-glossa-wb-b'] },
  { subject: 'greek', grade: 4, bookIds: ['g4-glossa-wb-a', 'g4-glossa-wb-b'] },
];

const toModelGymQuestion = (q: StaticWorkbookQuestion, subject: 'math' | 'greek', visuals: WorkbookVisuals | null): ModelGymQuestion => ({
  id: `${MODEL_GYM_EXT_PREFIX}${q.id}`,
  subject,
  grade: q.grade,
  bookId: q.bookId,
  pageRange: [q.fromPage, q.toPage],
  unitTitle: q.unitTitle,
  topic: q.topicZh,
  tier: 'B',
  greekStem: q.promptEl,
  zhStem: q.promptZh,
  keyTerms: q.keyTerms || [],
  options: q.options,
  answerIndex: q.answerIndex,
  followUp: { ...q.followUp, visual: findWorkbookVisual(visuals, q.id, q.followUp) },
  visual: findWorkbookVisual(visuals, q.id, q),
  explanation: {
    zhBreakdown: q.explanation?.coreRuleZh || '',
    trapWarning: q.explanation?.trapTipZh || '',
    stepByStep: String(q.explanation?.stepByStepZh || '').split('\n').map((x) => x.trim()).filter(Boolean),
    wrongOptionsNote: '',
    takeaway: '',
  },
});

/**
 * 示范中学启蒙题快做完时，从 16 册大题库取拔高（Extension）选择题接上。
 * 只取两类小节：已经毕业的（当回头复习），和还没轮到的里最靠前的几节；
 * 正在闯关的小节一律不碰，免得题目提前露底。启蒙题还够用时返回空数组，不下载题库。
 */
export async function loadModelGymExtension(params: {
  bank: ModelGymQuestion[];
  doneIds: Set<string>;
  wrongIds: Set<string>;
  sharedState: SharedState;
  todayStr: string;
  pinnedIds?: string[];
}): Promise<ModelGymQuestion[]> {
  const { bank, doneIds, wrongIds, sharedState, todayStr, pinnedIds = [] } = params;
  const mastery = sharedState.adaptive_mastery_state;
  const sections = Object.values(mastery?.tieredSections || {});
  const keep = new Set([...pinnedIds, ...wrongIds].filter((id) => id.startsWith(MODEL_GYM_EXT_PREFIX)));

  // 闯关、模拟考里做过的不再重复出
  const usedElsewhere = new Set<string>((mastery?.completedMockIds || []).map(extractCanonicalFallbackId));
  for (const q of mastery?.recentOverflowQueue || []) usedElsewhere.add(extractCanonicalFallbackId(q.id));
  for (const e of sharedState.answer_log || []) {
    if (e?.q && e.d < todayStr && !String(e.q).startsWith('mg_')) usedElsewhere.add(extractCanonicalFallbackId(String(e.q)));
  }

  const out: ModelGymQuestion[] = [];
  for (const { subject, grade, bookIds } of BOOKS) {
    const fresh = bank.filter((q) => q.subject === subject && q.grade === grade && !doneIds.has(q.id) && !wrongIds.has(q.id)).length;
    const needsKept = [...keep].some((id) => bookIds.some((b) => id.startsWith(`${MODEL_GYM_EXT_PREFIX}${b}-`)));
    if (fresh >= LOW_WATER && !needsKept) continue;

    const banks = await Promise.all(bookIds.map((b) => loadStaticWorkbookBank(b)));
    const all = banks.flatMap((b) => b?.questions || []);
    const stageOf = (q: StaticWorkbookQuestion) =>
      sections.find((s) => s.bookId === q.bookId && s.sectionId === `${q.bookId}:u${q.unit}:p${q.fromPage}-${q.toPage}`)?.stage;
    const usable = all.filter((q) => q.qType === 'choice' && q.options?.length === 4 && q.answerIndex >= 0 && q.answerIndex < 4);
    const pool = usable.filter((q) => q.tier === 'extension' && !q.hard && !q.retired && !usedElsewhere.has(q.id) &&
      !doneIds.has(`${MODEL_GYM_EXT_PREFIX}${q.id}`));
    const graduated = pool.filter((q) => stageOf(q) === 'graduated');
    const upcoming = pool.filter((q) => stageOf(q) === undefined);
    const chosen = [...graduated, ...upcoming].slice(0, 40);
    const ids = new Set(chosen.map((q) => q.id));
    for (const q of usable) {
      if (keep.has(`${MODEL_GYM_EXT_PREFIX}${q.id}`) && !ids.has(q.id)) chosen.push(q);
    }
    const visuals = new Map(await Promise.all(bookIds.map(async (b) => [b, await loadWorkbookVisuals(b)] as const)));
    out.push(...chosen.map((q) => toModelGymQuestion(q, subject, visuals.get(q.bookId) || null)));
  }
  return out;
}
