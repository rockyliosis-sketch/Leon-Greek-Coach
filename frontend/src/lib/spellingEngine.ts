/**
 * 拼字大作战（方案 A）核心引擎：
 * 1. 前置词性 / 单复数 / 词形线索（不剧透拼写答案），消除「一中对多希 / 单复数」歧义；
 * 2. 整词自由输入后统一判题（支持点字母块 + 键盘自由输入，绝不半路锁死按键）；
 * 3. 分层判定：
 *    - 完全命中目标词/双形式/家长白名单/同义词库/希腊语规则单复数配对 → 直接通过；
 *    - 同音异形/仅差 1 字母的目标词拼写错误（如 η/ι/υ、ο/ω 写混）→ 绝不交给 AI 放行，
 *      而是给出逐字母红/黄/绿定位诊断，引导孩子修正拼写；
 *    - 完整拼出词库未收录的另一合法希腊语表达（如「合作」写 συνεργάζομαι、「路标」写 σήμα）
 *      → 交由外部语义校验兜底，确认语义等价且拼写无误后肯定孩子并展示本题原词读音。
 */

export interface SpellingWordInput {
  word_greek?: string;
  greek?: string;
  word_chinese?: string;
  chinese?: string;
  pos?: string;
  tag?: string;
  entry?: string;
  example_greek?: string | null;
  example_chinese?: string | null;
  isGrammar?: boolean;
}

export interface GrammarBadgeInfo {
  label: string;
  articleHint?: string;
  isPlural?: boolean;
  category:
    | 'noun_m'
    | 'noun_f'
    | 'noun_n'
    | 'noun_pl'
    | 'verb'
    | 'adj'
    | 'adv'
    | 'phrase'
    | 'other';
}

export interface LetterCheckCell {
  char: string;
  status: 'correct' | 'misplaced' | 'wrong';
}

export interface SpellingEvaluationResult {
  status:
    | 'empty'
    | 'non_greek'
    | 'exact_pass'
    | 'synonym_pass'
    | 'needs_semantic_check'
    | 'wrong_spelling';
  normalizedInput: string;
  matchedTarget?: string;
  /** 拼写接近目标词时的逐字母红/黄/绿反馈（仅针对孩子实际输入的字母，不泄露未猜出的答案） */
  letterFeedback?: LetterCheckCell[];
  /** 面向孩子的简明中文提示 */
  feedbackZh: string;
  /** 是否属于单复数变体命中 */
  isNumberVariant?: boolean;
}

/** 去除括号内注释（如 [quantitative]、(复数) 等） */
const stripBrackets = (s: string): string =>
  String(s || '')
    .replace(/\(.*?\)/g, '')
    .replace(/\[.*?\]/g, '')
    .replace(/（.*?）/g, '')
    .replace(/【.*?】/g, '')
    .trim();

/** 去希腊语重音、小写、统一词尾 ς -> σ */
export const normalizeGreekSpelling = (raw: string): string => {
  const cleaned = stripBrackets(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/ς/g, 'σ')
    .replace(/[.,!?;:«»"'`~@#$%^&*+={}\\/<>|_—–-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned;
};

/** 去掉可选前导希腊语冠词（如孩子看到「配 η / 配 οι」顺手敲了 η συνεργασία / οι πινακίδες） */
const OPTIONAL_LEADING_ARTICLES = new Set([
  'ο', 'η', 'το', 'οι', 'τα', 'τον', 'την', 'τη', 'του', 'της', 'των', 'τους', 'τις', 'ενα', 'ενας', 'μια',
]);

export const stripOptionalLeadingArticle = (raw: string): string => {
  const norm = normalizeGreekSpelling(raw);
  const parts = norm.split(' ').filter(Boolean);
  if (parts.length >= 2 && OPTIONAL_LEADING_ARTICLES.has(parts[0])) {
    return parts.slice(1).join('');
  }
  return parts.join('');
};

/** 检测是否包含至少一个希腊字母 */
export const containsGreekLetter = (raw: string): boolean => /[Ͱ-Ͽἀ-῿]/.test(String(raw || ''));

/**
 * 现代希腊语读音骨架（用于识别「孩子在拼本题目标词，但把同音字母 η/ι/υ/ει/οι、ο/ω、αι/ε 或双辅音写错了」）。
 * 同音骨架相同但拼写不同 → 100% 是拼写错（orthography error），绝不交给语义 AI 放水！
 */
export const greekPhoneticSkeleton = (raw: string): string => {
  const s = stripOptionalLeadingArticle(raw);
  return s
    .replace(/ει|οι|υι/g, 'ι')
    .replace(/[ηυ]/g, 'ι')
    .replace(/ω/g, 'ο')
    .replace(/αι/g, 'ε')
    .replace(/([βγδζθκλμνξπρστφχψ])\1+/g, '$1');
};

/** 经典编辑距离（用于短词防漏/错字母放水） */
export const greekEditDistance = (a: string, b: string): number => {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return dp[b.length];
};

/**
 * 判断两个希腊语单词是否构成「规则单复数配对」（要求词干长度 ≥ 3 且完全一致）：
 * 例如 πινακίδα ↔ πινακίδες、προφύλαξη ↔ προφυλάξεις、δρόμος ↔ δρόμοι、βιβλίο ↔ βιβλία、σήμα ↔ σήματα。
 */
export const isGreekSingularPluralPair = (aRaw: string, bRaw: string): boolean => {
  const a = stripOptionalLeadingArticle(aRaw);
  const b = stripOptionalLeadingArticle(bRaw);
  if (!a || !b || a === b) return false;

  const pairs: Array<[string, string]> = [
    ['α', 'εσ'],       // πινακίδα ↔ πινακίδες
    ['η', 'εσ'],       // φωνή ↔ φωνές
    ['η', 'εισ'],      // πόλη ↔ πόλεις, προφύλαξη ↔ προφυλάξεις
    ['οσ', 'οι'],      // δρόμος ↔ δρόμοι, παλαβός ↔ παλαβοί
    ['ασ', 'εσ'],      // άντρας ↔ άντρες
    ['ησ', 'εσ'],      // μαθητής ↔ μαθητές
    ['εασ', 'εισ'],    // γονέας ↔ γονείς
    ['ο', 'α'],        // βιβλίο ↔ βιβλία
    ['ι', 'ια'],       // παιδί ↔ παιδιά, σπίτι ↔ σπίτια
    ['μα', 'ματα'],    // σήμα ↔ σήματα, πράγμα ↔ πράγματα
    ['μο', 'ματα'],    // γράψιμο ↔ γραψίματα
  ];

  const matchOneWay = (sg: string, pl: string): boolean => {
    for (const [sgEnd, plEnd] of pairs) {
      if (sg.endsWith(sgEnd) && pl.endsWith(plEnd)) {
        const sgStem = sg.slice(0, -sgEnd.length);
        const plStem = pl.slice(0, -plEnd.length);
        if (sgStem.length >= 3 && sgStem === plStem) return true;
      }
    }
    return false;
  };

  return matchOneWay(a, b) || matchOneWay(b, a);
};

// 高频封闭类副词/连词/介词/代词（避免按末尾 -α/-η/-ο 误标成名词）
const CLOSED_CLASS_ADVERBS = new Set([
  'ακομη', 'ακομα', 'εδω', 'εκει', 'τωρα', 'πριν', 'μετα', 'μαζι', 'πολυ', 'λιγο',
  'ομωσ', 'αλλα', 'γιατι', 'οταν', 'οτι', 'πωσ', 'που', 'ποτε', 'σιγουρα', 'φυσικα',
  'ηδη', 'μονο', 'σχεδον', 'παντα', 'ποτε', 'ξανα', 'παλι', 'βερεσε', 'αμεσωσ', 'αμεσα',
  'καθολου', 'ισωσ', 'μαλιστα', 'επισησ', 'δηλαδη', 'λοιπον', 'γρηγορα', 'αργα', 'καλα',
  'ασχημα', 'ψηλα', 'χαμηλα', 'μακρια', 'κοντα', 'μεσα', 'εξω', 'πανω', 'κατω', 'μπροστα',
  'πισω', 'διπλα', 'γυρω', 'απεναντι', 'αναμεσα', 'χθεσ', 'χτεσ', 'σημερα', 'αυριο',
  'πρωι', 'βραδυ', 'νυχτα', 'νωρισ', 'αργα',
]);

const CLOSED_CLASS_PRONOUNS = new Set([
  'εγω', 'εσυ', 'αυτοσ', 'αυτη', 'αυτο', 'εμεισ', 'εσεισ', 'αυτοι', 'αυτεσ', 'αυτα',
  'ποιοσ', 'ποια', 'ποιο', 'ποιοι', 'ποιεσ', 'ποια', 'καποιοσ', 'κανεισ', 'κανενασ',
  'τιποτα', 'καθε', 'ολοσ', 'ολη', 'ολο', 'ολοι', 'ολεσ', 'ολα', 'αλλοσ', 'ιδιοσ', 'εμενα',
]);

/**
 * 推导前置词性/单复数徽章（绝不泄露任何拼写字母本身）：
 * 优先读显式词性/冠词标注（如 `συνεργασία, η`、`pos: "动"`、`formNote`），
 * 其次结合希腊语规则词尾（完整覆盖单复数、主动/被动动词、形容词、副词）。
 */
export const inferGreekGrammarBadge = (wordObj: SpellingWordInput | null | undefined): GrammarBadgeInfo | null => {
  if (!wordObj || wordObj.isGrammar) return null;
  const rawGr = String(wordObj.entry || wordObj.word_greek || wordObj.greek || '').trim();
  const rawZh = String(wordObj.word_chinese || wordObj.chinese || '').trim();
  const pos = String(wordObj.pos || wordObj.tag || '').trim();
  const formNote = String(wordObj.example_chinese || '').trim();
  if (!rawGr) return null;

  // 1. 先检查逗号后显式冠词（如 "συνεργασία, η" / "συνεργείο, το" / "πινακίδες, οι"）
  const commaMatch = rawGr.match(/,\s*(ο|η|το|οι|τα)\b/i);
  const commaArt = commaMatch ? commaMatch[1].toLowerCase() : '';
  const leadRaw = stripBrackets(rawGr.split('/')[0].split(',')[0]).trim();
  const leadTokens = leadRaw.split(/\s+/).filter(Boolean);
  const leadingArt =
    leadTokens.length >= 2 && OPTIONAL_LEADING_ARTICLES.has(normalizeGreekSpelling(leadTokens[0]))
      ? normalizeGreekSpelling(leadTokens[0])
      : '';
  const art = commaArt || leadingArt;

  const coreTokens = leadingArt ? leadTokens.slice(1) : leadTokens;
  const coreNorm = normalizeGreekSpelling(coreTokens.join(' '));
  if (!coreNorm) return null;

  // 短语（多词）
  if (coreTokens.length > 1) {
    return { label: '希腊语短语', category: 'phrase' };
  }

  // 2. 检查显式 pos/tag 或括号说明
  if (/\[quantitative\]|\[temporal\]/i.test(rawGr) || pos === '副' || CLOSED_CLASS_ADVERBS.has(coreNorm)) {
    return { label: '副词 / 虚词', category: 'adv' };
  }
  if (CLOSED_CLASS_PRONOUNS.has(coreNorm) || pos === '代') {
    return { label: '代词', category: 'other' };
  }
  if (pos === '连' || pos === '介') {
    return { label: pos === '连' ? '连词' : '介词', category: 'other' };
  }
  if (pos === '形') {
    return { label: '形容词', category: 'adj' };
  }
  if (pos === '动') {
    if (coreNorm.endsWith('ομαι') || coreNorm.endsWith('αμαι') || coreNorm.endsWith('ιεμαι') || coreNorm.endsWith('ουμαι')) {
      return { label: '动词（被动/反身）', category: 'verb' };
    }
    if (coreNorm.endsWith('εστε') || coreNorm.endsWith('αστε')) {
      return { label: '动词（你们 · 复数）', category: 'verb' };
    }
    return { label: '动词', category: 'verb' };
  }

  // 3. 显式冠词或名词性数（最可靠）
  if (art === 'οι' || pos === '复') {
    return { label: '复数名词（配 οι）', articleHint: 'οι', isPlural: true, category: 'noun_pl' };
  }
  if (art === 'τα') {
    return { label: '中性复数名词（配 τα）', articleHint: 'τα', isPlural: true, category: 'noun_pl' };
  }
  if (art === 'η' || pos === '阴') {
    return { label: '阴性名词（配 η）', articleHint: 'η', isPlural: false, category: 'noun_f' };
  }
  if (art === 'ο' || pos === '阳') {
    return { label: '阳性名词（配 ο）', articleHint: 'ο', isPlural: false, category: 'noun_m' };
  }
  if (art === 'το' || pos === '中') {
    return { label: '中性名词（配 το）', articleHint: 'το', isPlural: false, category: 'noun_n' };
  }

  // 4. 电子课本圈词自带的语法说明（如 "是阴性名词 ... 的复数" / "是动词 ... 的简单过去时"）
  if (formNote) {
    if (/复数/.test(formNote) && /名词/.test(formNote)) {
      return { label: '复数名词', isPlural: true, category: 'noun_pl' };
    }
    if (/阴性名词/.test(formNote)) {
      return { label: '阴性名词（配 η）', articleHint: 'η', isPlural: false, category: 'noun_f' };
    }
    if (/阳性名词/.test(formNote)) {
      return { label: '阳性名词（配 ο）', articleHint: 'ο', isPlural: false, category: 'noun_m' };
    }
    if (/中性名词/.test(formNote)) {
      return { label: '中性名词（配 το）', articleHint: 'το', isPlural: false, category: 'noun_n' };
    }
    if (/动词/.test(formNote)) {
      if (/过去时/.test(formNote)) return { label: '动词（过去时）', category: 'verb' };
      return { label: '动词', category: 'verb' };
    }
    if (/形容词/.test(formNote)) {
      return { label: '形容词', category: 'adj' };
    }
  }

  // 5. 根据现代希腊语规则词尾安全推断
  if (
    coreNorm.endsWith('ομαι') ||
    coreNorm.endsWith('αμαι') ||
    coreNorm.endsWith('ιεμαι') ||
    coreNorm.endsWith('ουμαι')
  ) {
    return { label: '动词（被动/反身）', category: 'verb' };
  }
  if (coreNorm.endsWith('ομαστε') || coreNorm.endsWith('ιομαστε')) {
    return { label: '动词（我们 · 复数）', category: 'verb' };
  }
  if (coreNorm.endsWith('εστε') || coreNorm.endsWith('αστε')) {
    return { label: '动词（你们 · 复数）', category: 'verb' };
  }
  if (coreNorm.endsWith('ονταν') || coreNorm.endsWith('οταν')) {
    return { label: '动词（过去时）', category: 'verb' };
  }
  if (coreNorm.endsWith('σαμε') || coreNorm.endsWith('καμε') || coreNorm.endsWith('γαμε') || coreNorm.endsWith('ταμε')) {
    return { label: '动词（过去时 · 我们）', category: 'verb' };
  }
  if (coreNorm.endsWith('ω')) {
    return { label: '动词（现在时）', category: 'verb' };
  }
  if (coreNorm.endsWith('ωσ') && coreNorm.length >= 4) {
    return { label: '副词', category: 'adv' };
  }
  // 复数名词/形容词高频词尾（如 πινακίδες、προφυλάξεις、καρέκλες、εικόνες）
  if (
    coreNorm.endsWith('ιδεσ') ||
    coreNorm.endsWith('αδεσ') ||
    coreNorm.endsWith('ουδεσ') ||
    coreNorm.endsWith('ησεισ') ||
    coreNorm.endsWith('αξεισ') ||
    coreNorm.endsWith('ωσεισ') ||
    coreNorm.endsWith('εξεισ') ||
    coreNorm.endsWith('υσεισ') ||
    coreNorm.endsWith('ιψεισ') ||
    coreNorm.endsWith('οτητεσ') ||
    (coreNorm.endsWith('εσ') && coreNorm.length >= 5)
  ) {
    if (rawZh.endsWith('的')) {
      return { label: '复数形容词（配 οι）', articleHint: 'οι', isPlural: true, category: 'noun_pl' };
    }
    return { label: '复数名词（配 οι）', articleHint: 'οι', isPlural: true, category: 'noun_pl' };
  }
  if (coreNorm.endsWith('οι') && coreNorm.length >= 4) {
    return {
      label: rawZh.endsWith('的') ? '复数形容词（配 οι）' : '复数词（配 οι）',
      articleHint: 'οι',
      isPlural: true,
      category: 'noun_pl',
    };
  }
  if ((coreNorm.endsWith('ματα') || coreNorm.endsWith('ακια')) && coreNorm.length >= 5) {
    return { label: '中性复数名词（配 τα）', articleHint: 'τα', isPlural: true, category: 'noun_pl' };
  }
  if (coreNorm.endsWith('οσ') || coreNorm.endsWith('ησ') || coreNorm.endsWith('εασ')) {
    if (rawZh.endsWith('的')) {
      return { label: '形容词（阳性单数）', category: 'adj' };
    }
    return { label: '阳性名词（配 ο）', articleHint: 'ο', isPlural: false, category: 'noun_m' };
  }
  if (coreNorm.endsWith('μα') || coreNorm.endsWith('σιμο') || coreNorm.endsWith('ειο') || coreNorm.endsWith('ακι') || coreNorm.endsWith('ο') || coreNorm.endsWith('ι')) {
    return { label: '中性名词（配 το）', articleHint: 'το', isPlural: false, category: 'noun_n' };
  }
  if (coreNorm.endsWith('α') || coreNorm.endsWith('η')) {
    if (rawZh.endsWith('地')) {
      return { label: '副词', category: 'adv' };
    }
    if (rawZh.endsWith('的')) {
      return { label: '形容词（阴性）', category: 'adj' };
    }
    return { label: '阴性名词（配 η）', articleHint: 'η', isPlural: false, category: 'noun_f' };
  }

  return null;
};

/**
 * 计算孩子输入的每个字母与最接近目标词的逐字母诊断（绿 / 黄 / 红）。
 * 严格遵循 Wordle 频次计数，且只回显孩子自己敲的字母，绝不泄露未猜出的正确字母。
 */
export const computeLetterFeedback = (
  typedRaw: string,
  targetRaw: string
): LetterCheckCell[] => {
  const rawTokens = String(typedRaw || '').trim().split(/\s+/).filter(Boolean);
  const coreDisplay =
    rawTokens.length >= 2 && OPTIONAL_LEADING_ARTICLES.has(normalizeGreekSpelling(rawTokens[0]))
      ? rawTokens.slice(1).join('')
      : rawTokens.join('');
  const displayChars = coreDisplay.split('');
  const typedNorm = displayChars.map((ch) => normalizeGreekSpelling(ch));
  const targetNorm = stripOptionalLeadingArticle(targetRaw).split('');

  const result: LetterCheckCell[] = displayChars.map((char) => ({
    char,
    status: 'wrong',
  }));
  const remaining = new Map<string, number>();

  // 第一轮：标出位置和字母完全一致的绿块
  for (let i = 0; i < targetNorm.length; i++) {
    if (i < typedNorm.length && typedNorm[i] === targetNorm[i]) {
      result[i].status = 'correct';
    } else {
      const ch = targetNorm[i];
      remaining.set(ch, (remaining.get(ch) || 0) + 1);
    }
  }

  // 第二轮：未完全对齐的字母中，若目标词还有剩余频次，标为黄块（位置错/有错位）
  for (let i = 0; i < typedNorm.length; i++) {
    if (result[i].status === 'correct') continue;
    const ch = typedNorm[i];
    const count = remaining.get(ch) || 0;
    if (count > 0) {
      result[i].status = 'misplaced';
      remaining.set(ch, count - 1);
    }
  }

  return result;
};

/**
 * 拼字大作战（方案 A）同步本地判题：
 * - `primaryTargets`：本题直接目标（原词 + 斜杠并列 + -άω/-ώ 双形式 + 家长批准白名单）；
 * - `synonymTargets`：词库/云端笔记/同义词表里中文完全等价的希腊语同义词。
 */
export const evaluateSpellingAttempt = (params: {
  rawInput: string;
  primaryTargets: string[];
  synonymTargets?: string[];
  chineseMeaning?: string;
}): SpellingEvaluationResult => {
  const rawTrim = String(params.rawInput || '').trim();
  if (!rawTrim) {
    return {
      status: 'empty',
      normalizedInput: '',
      feedbackZh: '先点下面的字母块，或者直接在输入框里打完希腊语单词，再点「核对拼写」。',
    };
  }
  if (!containsGreekLetter(rawTrim)) {
    return {
      status: 'non_greek',
      normalizedInput: '',
      feedbackZh: '请切换成希腊语键盘，或者直接点下面的字母块拼写（不算错误）。',
    };
  }

  const typedNorm = stripOptionalLeadingArticle(rawTrim);
  const primaries = Array.from(
    new Set((params.primaryTargets || []).map(stripOptionalLeadingArticle).filter(Boolean))
  );
  const synonyms = Array.from(
    new Set((params.synonymTargets || []).map(stripOptionalLeadingArticle).filter(Boolean))
  );

  // 1. 精确命中目标词（含斜杠并列、-άω/-ώ、家长批准白名单）
  for (const t of primaries) {
    if (typedNorm === t) {
      return {
        status: 'exact_pass',
        normalizedInput: typedNorm,
        matchedTarget: t,
        feedbackZh: '拼写完全正确！',
      };
    }
  }

  // 2. 精确命中已知同义词（静态词典 + 云端笔记词库 + 词族表）
  for (const s of synonyms) {
    if (typedNorm === s) {
      return {
        status: 'synonym_pass',
        normalizedInput: typedNorm,
        matchedTarget: s,
        feedbackZh: `拼得对！「${rawTrim}」也是「${params.chineseMeaning || '这个词'}」的正确写法！`,
      };
    }
  }

  // 3. 精确命中规则单复数变体（如 πινακίδα ↔ πινακίδες、προφύλαξη ↔ προφυλάξεις）
  for (const t of primaries) {
    if (isGreekSingularPluralPair(typedNorm, t)) {
      return {
        status: 'synonym_pass',
        normalizedInput: typedNorm,
        matchedTarget: t,
        isNumberVariant: true,
        feedbackZh: `拼得对！「${rawTrim}」是这个词的单/复数合法形式！`,
      };
    }
  }

  // 4. 选出与孩子输入最接近的目标词，判断是「目标词拼写错误」还是「另一个候选词（送 AI 语义校验）」
  const allKnown = [...primaries, ...synonyms];
  let closestTarget = primaries[0] || allKnown[0] || '';
  let bestDist = closestTarget ? greekEditDistance(typedNorm, closestTarget) : 99;
  for (const cand of allKnown) {
    const d = greekEditDistance(typedNorm, cand);
    if (d < bestDist) {
      bestDist = d;
      closestTarget = cand;
    }
  }

  const typedPhonetic = greekPhoneticSkeleton(typedNorm);
  const nearTargetSpellingError = allKnown.some((cand) => {
    if (!cand) return false;
    // 同音不同形（如 συνεργασηα vs συνεργασια，或 ο/ω、αι/ε、双辅音写错）→ 铁定是拼写错误，绝不让 AI 放水
    if (typedPhonetic && typedPhonetic === greekPhoneticSkeleton(cand)) return true;
    // 差 1 个字母（如缺字母 συγκρισ vs συγκριση）→ 拼写错误，绝不让 AI 放水
    const dist = greekEditDistance(typedNorm, cand);
    if (dist <= 1) return true;
    return false;
  });

  const letterFeedback = closestTarget ? computeLetterFeedback(rawTrim, closestTarget) : [];
  const primaryLen = (primaries[0] || '').length;

  const buildSpellingHint = (): string => {
    if (typedPhonetic && primaries[0] && typedPhonetic === greekPhoneticSkeleton(primaries[0])) {
      return '读音完全对啦，但有同音字母写混了（比如 η/ι/υ/ει/οι、ο/ω、αι/ε 或双写字母），看标红的位置改一下！';
    }
    if (primaryLen > 0 && typedNorm.length !== primaryLen) {
      return `你写了 ${typedNorm.length} 个字母，本题原词是 ${primaryLen} 个字母（注意词尾或单复数），看标红的位置改一下！`;
    }
    const wrongPositions = letterFeedback
      .map((cell, idx) => (cell.status !== 'correct' ? idx + 1 : -1))
      .filter((p) => p > 0);
    if (wrongPositions.length > 0 && wrongPositions.length <= 3) {
      return `很接近啦！检查第 ${wrongPositions.join('、')} 个字母，改对后再点核对。`;
    }
    return '拼写还不太对，对照下方字母块和词性提示再检查一下。';
  };

  if (nearTargetSpellingError || typedNorm.length < 2) {
    return {
      status: 'wrong_spelling',
      normalizedInput: typedNorm,
      matchedTarget: closestTarget,
      letterFeedback,
      feedbackZh: buildSpellingHint(),
    };
  }

  // 5. 孩子完整拼出了一个和目标词明显不同的希腊词（如 συνεργάζομαι vs συνεργασία、σήμα vs πινακίδες）
  // 交给语义 AI 复核：确认拼写规范且语义等价即通过，否则退回 wrong_spelling
  return {
    status: 'needs_semantic_check',
    normalizedInput: typedNorm,
    matchedTarget: closestTarget,
    letterFeedback,
    feedbackZh: buildSpellingHint(),
  };
};
