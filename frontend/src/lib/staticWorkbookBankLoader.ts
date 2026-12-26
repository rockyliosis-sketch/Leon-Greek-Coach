import type { AdaptiveMasteryQuestion } from '../dbService';

export interface StaticWorkbookQuestion {
  id: string;
  tier: 'base' | 'extension';
  /** 第 4 级综合题（来自 challenge_l4.json） */
  hard?: boolean;
  /** 太简单、已被综合题换下，闯关不再出；旧记录和复查仍能查到 */
  retired?: boolean;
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

interface ChallengeFile {
  retired: string[];
  questions: StaticWorkbookQuestion[];
}

let challengeCache: Promise<ChallengeFile | null> | null = null;

/** 综合题单独放一个文件。取不到时照常用原题库，下次再试 */
function loadChallenge(): Promise<ChallengeFile | null> {
  if (challengeCache) return challengeCache;
  const promise = (async () => {
    try {
      const url = '/question_banks/challenge_l4.json';
      const resp = await fetch(url, { cache: 'no-cache' }).catch(() => fetch(url, { cache: 'force-cache' }));
      if (!resp.ok) return null;
      const data = (await resp.json()) as ChallengeFile;
      return Array.isArray(data?.questions) && Array.isArray(data?.retired) ? data : null;
    } catch {
      return null;
    }
  })();
  challengeCache = promise;
  void promise.then((d) => {
    if (!d) challengeCache = null;
  });
  return promise;
}

const bankCache = new Map<string, Promise<StaticWorkbookBankFile | null>>();

export function loadStaticWorkbookBank(bookId: string): Promise<StaticWorkbookBankFile | null> {
  if (!STATIC_WORKBOOK_BANK_IDS.has(bookId)) {
    return Promise.resolve(null);
  }
  const cached = bankCache.get(bookId);
  if (cached) return cached;

  const promise = (async () => {
    try {
      const url = `/question_banks/${bookId}.json`;
      // no-cache = 每次先问服务器「变了没有」，没变就用本地那份（几乎不费流量）；断网时才直接用旧的。
      // 从前用 force-cache，题库修好了平板也永远拿旧题。
      const [resp, challenge] = await Promise.all([
        fetch(url, { cache: 'no-cache' }).catch(() => fetch(url, { cache: 'force-cache' })),
        loadChallenge(),
      ]);
      if (!resp.ok) return null;
      const data = (await resp.json()) as StaticWorkbookBankFile;
      if (!data || !Array.isArray(data.questions)) return null;
      if (!challenge) return data;
      const retired = new Set(challenge.retired);
      return {
        ...data,
        questions: [
          ...data.questions.map((q) => (retired.has(q.id) ? { ...q, retired: true } : q)),
          ...challenge.questions.filter((q) => q.bookId === bookId),
        ],
      };
    } catch {
      return null;
    }
  })();

  bankCache.set(bookId, promise);
  // 加载失败不留缓存，下次再试；否则网络抖一下，这本书要刷新网页才回得来
  void promise.then((bank) => {
    if (!bank) bankCache.delete(bookId);
  });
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

  const isExcluded = (q: StaticWorkbookQuestion) => Boolean(q.retired || excludeIds?.has(q.id));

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

const MOCK_EXTENSION_BOOKS: Record<'math' | 'glossa', Record<3 | 4, string[]>> = {
  math: {
    4: ['g4-math-wb-a', 'g4-math-wb-b', 'g4-math-wb-g', 'g4-math-wb-d'],
    3: ['g3-math-wb-a', 'g3-math-wb-b', 'g3-math-wb-g', 'g3-math-wb-d'],
  },
  glossa: {
    4: ['g4-glossa-wb-a', 'g4-glossa-wb-b'],
    3: ['g3-glossa-wb-a', 'g3-glossa-wb-b'],
  },
};

/**
 * 为「结营 BOSS 示范中学双主科模拟考」从 16 册 6,005 题静态大题库中抽取未做过的 Extension（拔高拓展题），
 * 实现与 240 题示范中学真题思维库无缝衔接，永不重复且保持跨单元阶梯进阶。
 */
export async function pullUnseenExtensionMockQuestions(params: {
  grade: 3 | 4;
  subject: 'math' | 'glossa';
  count: number;
  excludeIds: Set<string>;
  createdDate: string;
  roundSeed?: number;
}): Promise<AdaptiveMasteryQuestion[]> {
  const { grade, subject, count, excludeIds, createdDate, roundSeed = 0 } = params;
  if (count <= 0) return [];

  const bookIds = MOCK_EXTENSION_BOOKS[subject]?.[grade] || [];
  if (bookIds.length === 0) return [];

  const banks = await Promise.all(bookIds.map((bid) => loadStaticWorkbookBank(bid)));
  const allUnseenExt: StaticWorkbookQuestion[] = [];
  const allUnseenBase: StaticWorkbookQuestion[] = [];

  for (const bank of banks) {
    if (!bank || !Array.isArray(bank.questions)) continue;
    for (const q of bank.questions) {
      // 综合题留给对应小节，模拟考不提前用掉
      if (!q || !q.id || q.retired || q.hard || excludeIds.has(q.id)) continue;
      if (q.tier === 'extension') allUnseenExt.push(q);
      else allUnseenBase.push(q);
    }
  }

  // 优先抽拔高拓展题（extension）；仅当该年级全部拔高题已做完时才补抽未做过的官方练习册同型 base 题
  const pickDiverse = (pool: StaticWorkbookQuestion[], need: number): StaticWorkbookQuestion[] => {
    if (pool.length === 0 || need <= 0) return [];
    // 按单元分组并跨单元轮转，避免同一套卷子连续出同页题
    const byUnit = new Map<string, StaticWorkbookQuestion[]>();
    for (const q of pool) {
      const uk = `${q.bookId}:u${q.unit}`;
      const list = byUnit.get(uk) || [];
      list.push(q);
      byUnit.set(uk, list);
    }
    const unitKeys = Array.from(byUnit.keys());
    const offset = unitKeys.length > 0 ? Math.abs(roundSeed) % unitKeys.length : 0;
    const rotatedKeys = [...unitKeys.slice(offset), ...unitKeys.slice(0, offset)];

    const out: StaticWorkbookQuestion[] = [];
    const usedIds = new Set<string>();
    let depth = 0;
    while (out.length < need) {
      let addedThisPass = false;
      for (const uk of rotatedKeys) {
        if (out.length >= need) break;
        const list = byUnit.get(uk) || [];
        if (depth < list.length) {
          const item = list[depth];
          if (!usedIds.has(item.id)) {
            usedIds.add(item.id);
            out.push(item);
            addedThisPass = true;
          }
        }
      }
      if (!addedThisPass) break;
      depth++;
    }
    return out;
  };

  const pickedExt = pickDiverse(allUnseenExt, count);
  const remaining = count - pickedExt.length;
  const pickedBase = remaining > 0 ? pickDiverse(allUnseenBase, remaining) : [];
  const chosen = [...pickedExt, ...pickedBase];
  for (const q of chosen) excludeIds.add(q.id);

  return chosen.map((q) => toAdaptiveMasteryQuestion(q, 'mini_mock', createdDate));
}

