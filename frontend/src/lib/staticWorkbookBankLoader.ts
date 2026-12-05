import type { AdaptiveMasteryQuestion } from '../dbService';

export interface StaticWorkbookQuestion {
  id: string;
  tier: 'base' | 'extension';
  subject: 'glossa' | 'math' | 'istoria' | 'agglika';
  grade: 3 | 4;
  bookId: string;
  unit: number;
  unitTitle: string;
  fromPage: number;
  toPage: number;
  conceptSlug: string;
  topicZh: string;
  qType: 'choice' | 'short_el' | 'short_zh' | 'short_en' | 'math_input';
  promptEl: string;
  promptZh: string;
  options: string[];
  answerIndex: number;
  expectedAnswer: string;
  acceptableAnswers: string[];
  keyTerms?: Array<{ el: string; zh: string }>;
  explanation: {
    coreRuleZh: string;
    stepByStepZh: string;
    trapTipZh: string;
  };
  followUp: {
    qType: 'choice' | 'short_el' | 'short_zh' | 'short_en' | 'math_input';
    promptEl: string;
    promptZh: string;
    options: string[];
    answerIndex: number;
    expectedAnswer: string;
    acceptableAnswers: string[];
    explanationZh: string;
  };
}

export interface StaticWorkbookBankFile {
  schemaVersion: string;
  bookId: string;
  subject: 'glossa' | 'math' | 'istoria' | 'agglika';
  grade: 3 | 4;
  shortTitle?: string;
  zhTitle?: string;
  totalQuestions: number;
  baseCount: number;
  extensionCount: number;
  questions: StaticWorkbookQuestion[];
}

export const STATIC_WORKBOOK_BANK_IDS = new Set<string>([
  'g3-glossa-wb-a',
  'g3-glossa-wb-b',
  'g3-math-wb-a',
  'g3-math-wb-b',
  'g3-math-wb-g',
  'g3-math-wb-d',
  'g4-glossa-wb-a',
  'g4-glossa-wb-b',
  'g4-math-wb-a',
  'g4-math-wb-b',
  'g4-math-wb-g',
  'g4-math-wb-d',
  'g4-istoria-wb',
  'g3-istoria-wb',
  'g4-agglika',
  'g4-agglika-wb',
]);

const bankCache = new Map<string, Promise<StaticWorkbookBankFile | null>>();

export function loadStaticWorkbookBank(bookId: string): Promise<StaticWorkbookBankFile | null> {
  if (!STATIC_WORKBOOK_BANK_IDS.has(bookId)) {
    return Promise.resolve(null);
  }
  const cached = bankCache.get(bookId);
  if (cached) return cached;

  const promise = (async () => {
    try {
      const resp = await fetch(`/question_banks/${bookId}.json`, { cache: 'force-cache' });
      if (!resp.ok) return null;
      const data = (await resp.json()) as StaticWorkbookBankFile;
      if (!data || !Array.isArray(data.questions)) return null;
      return data;
    } catch {
      return null;
    }
  })();

  bankCache.set(bookId, promise);
  return promise;
}

function toAdaptiveMasteryQuestion(
  q: StaticWorkbookQuestion,
  sourceKind: AdaptiveMasteryQuestion['sourceKind'],
  createdDate: string
): AdaptiveMasteryQuestion {
  return {
    id: q.id,
    sourceKind,
    subject: q.subject,
    grade: q.grade,
    bookId: q.bookId,
    fromPage: q.fromPage,
    toPage: q.toPage,
    conceptSlug: q.conceptSlug,
    topicZh: q.topicZh,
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

/**
 * Pull balanced unseen questions (interleaving base & extension tiers) from an
 * on-demand static workbook JSON bank for a given page range.
 */
export async function pullStaticMasteryQuestions(params: {
  bookId: string;
  fromPage: number;
  toPage: number;
  sourceKind: AdaptiveMasteryQuestion['sourceKind'];
  createdDate: string;
  count: number;
  excludeIds?: Set<string>;
  preferExtensionFirst?: boolean;
}): Promise<AdaptiveMasteryQuestion[]> {
  const {
    bookId,
    fromPage,
    toPage,
    sourceKind,
    createdDate,
    count,
    excludeIds,
    preferExtensionFirst = false,
  } = params;

  if (count <= 0 || !STATIC_WORKBOOK_BANK_IDS.has(bookId)) {
    return [];
  }

  const bank = await loadStaticWorkbookBank(bookId);
  if (!bank || bank.questions.length === 0) return [];

  const isExcluded = (q: StaticWorkbookQuestion) => Boolean(excludeIds?.has(q.id));

  // 1) Exact overlapping page windows first
  let candidates = bank.questions.filter(
    (q) => !isExcluded(q) && q.toPage >= fromPage && q.fromPage <= toPage
  );

  // 2) Expand to neighboring pages within +-6 pages (same unit context) if range has < count
  if (candidates.length < count) {
    const picked = new Set(candidates.map((q) => q.id));
    const nearby = bank.questions.filter(
      (q) =>
        !isExcluded(q) &&
        !picked.has(q.id) &&
        q.toPage >= Math.max(1, fromPage - 6) &&
        q.fromPage <= toPage + 6
    );
    candidates = [...candidates, ...nearby];
  }

  // 3) Expand to any remaining unseen question in the same workbook if still short
  if (candidates.length < count) {
    const picked = new Set(candidates.map((q) => q.id));
    const rest = bank.questions.filter((q) => !isExcluded(q) && !picked.has(q.id));
    candidates = [...candidates, ...rest];
  }

  if (candidates.length === 0) return [];

  // Interleave base (1x) and extension (1x) strictly so Leon always gets balanced coverage
  const basePool = candidates.filter((q) => q.tier === 'base');
  const extPool = candidates.filter((q) => q.tier === 'extension');
  const primary = preferExtensionFirst ? extPool : basePool;
  const secondary = preferExtensionFirst ? basePool : extPool;

  const selected: StaticWorkbookQuestion[] = [];
  let i = 0;
  let j = 0;
  while (selected.length < count && (i < primary.length || j < secondary.length)) {
    if (i < primary.length) {
      selected.push(primary[i++]);
    }
    if (selected.length < count && j < secondary.length) {
      selected.push(secondary[j++]);
    }
  }

  return selected.map((q) => toAdaptiveMasteryQuestion(q, sourceKind, createdDate));
}
