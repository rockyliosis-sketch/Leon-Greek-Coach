import { familyFetch } from './familyAuth';
import { compactAiAssistCache, type SharedState, type TextbookPreferencesState } from '../dbService';
import { addDaysStr, getTodayStr, stripLeadingArticleParens } from './dailyMissionHelpers';
import { getBookFrontier } from './pageProgress';
import {
  callTextbookAssist,
  getBookById,
  getDefaultBookIdForSubject,
  loadBookPages,
  peekTextbookAssistCache,
  recordGeminiTokenUsage,
} from './textbookService';
import vocabV2Data from '../data/vocabulary_v2.json';
import glossaryV2Data from '../data/glossary_v2.json';
import bSyllabusData from '../data/b_syllabus.json';
import historyCatalogData from '../data/history_catalog.json';
import historyVocabIndexData from '../data/history_vocab_index.json';
import zhAcceptData from '../data/zh_accept.json';
import localAltTransData from '../data/alternative_translations.json';
import { APP_VERSION } from './autoUpdate';

// ---------------------------------------------------------------------------
// Interfaces
// ---------------------------------------------------------------------------

export interface HolidayVocabCandidate {
  greek: string;
  chinese: string;
  sourceTag: string;
  noteDate?: string;
  exampleEl?: string;
  formNote?: string;
  priority: number; // smaller = higher priority (recent weekday new words first!)
}

export interface HolidayMatchingItem {
  id: string;
  greek: string;
  chinese: string;
  sourceTag: string;
  note?: string;
}

export interface HolidaySpellingItem {
  id: string;
  greek: string;
  chinese: string;
  sourceTag: string;
  hint?: string;
  note?: string;
}

export interface HolidayTrueFalseItem {
  id: string;
  greek: string;
  statementZh: string;
  isTrue: boolean;
  hint: string;
  explanation: string;
}

export interface HolidayGrToZhItem {
  id: string;
  greek: string;
  expectedZh: string;
  acceptZh: string[];
  isSentence: boolean;
  hint: string;
  explanation: string;
}

export interface HolidayZhToGrItem {
  id: string;
  chinese: string;
  expectedEl: string;
  acceptEl: string[];
  isSentence: boolean;
  hint: string;
  explanation: string;
}

export interface HolidayGrammarSentenceItem {
  id: string;
  subType: 'cloze' | 'write_sentence';
  promptZh: string;
  promptEl: string;
  targetWord: string;
  expectedEl: string;
  acceptEl: string[];
  hint: string;
  explanation: string;
}

export interface HolidayBlock1Pack {
  generatedDate: string;
  focusSummary: string;
  sourceSummary: string;
  sourceWordsCount: number;
  matching: HolidayMatchingItem[]; // 10 items (2 rounds x 5 pairs)
  spelling: HolidaySpellingItem[]; // 10 items
  trueFalse: HolidayTrueFalseItem[]; // 10 items
  grToZh: HolidayGrToZhItem[]; // 10 items
  zhToGr: HolidayZhToGrItem[]; // 10 items
  grammarSentence: HolidayGrammarSentenceItem[]; // 10 items
}

export interface HolidayGreekQaItem {
  id: string;
  questionEl: string;
  questionZh: string;
  expectedEl: string;
  acceptEl: string[];
  hintEl: string;
  evidenceEl: string;
  explanation: string;
}

export interface HolidayReadingHistoryPack {
  generatedDate: string;
  historyRefLabel: string;
  reading: {
    titleEl: string;
    titleZh: string;
    passageEl: string;
    passageZh: string;
    featuredWords: Array<{ word: string; chinese: string }>;
    questions: HolidayGreekQaItem[]; // 5 Greek Q&As
  };
  history: {
    topicTitleEl: string;
    topicTitleZh: string;
    excerptEl: string;
    excerptZh: string;
    keyTerms: Array<{ el: string; zh: string }>;
    questions: HolidayGreekQaItem[]; // 5 Greek Q&As
  };
}

export interface HolidayPreviewDrillItem {
  id: string;
  qType: 'find_word' | 'gr_to_zh' | 'zh_to_gr' | 'true_false' | 'greek_qa';
  prompt: string;
  subPrompt: string;
  expected: string;
  accept: string[];
  isTrue: boolean;
  answerLang: 'el' | 'zh' | 'bool';
  hint: string;
  explanation: string;
}

export interface HolidayPreviewPack {
  bookId: string;
  fromPage: number;
  toPage: number;
  storyHook: string;
  keyNewWords: Array<{
    word: string;
    lemma: string;
    chinese: string;
    note: string;
  }>;
  questions: HolidayPreviewDrillItem[]; // 6 non-MCQ preview drills
}

export interface OnlineGreekGradeResult {
  isAcceptable: boolean;
  feedbackZh: string;
  polishedEl: string;
}

// ---------------------------------------------------------------------------
// Greek & Chinese Lenient Normalization & Broad-Acceptance Matchers (Rule A)
// ---------------------------------------------------------------------------

const ZH_ACCEPT_MAP: Record<string, string[]> = ((zhAcceptData as any)?.accept || {}) as Record<
  string,
  string[]
>;
const LOCAL_ALT_MAP: Record<string, string[]> = (localAltTransData || {}) as Record<string, string[]>;

const GREEK_OPTIONAL_STOPWORDS = new Set([
  'ο', 'η', 'το', 'οι', 'τα', 'τον', 'την', 'του', 'της', 'των', 'τους', 'τις',
  'ενας', 'μια', 'ενα', 'εναν', 'μιαν',
  'στο', 'στη', 'στην', 'στον', 'στα', 'στους', 'στις', 'σε', 'απο', 'απ', 'για', 'προς', 'με',
  'μου', 'σου', 'του', 'της', 'μας', 'σας', 'εγω', 'εσυ', 'αυτος', 'αυτη', 'αυτο',
  'να', 'θα', 'και', 'κι', 'οτι', 'πως',
  'πμ', 'μμ',
]);

export function cleanGreekToken(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘`´']/g, "'")
    .replace(/\b(\d{1,2}):00\b/g, '$1')
    .replace(/(^|[^α-ω])π\.\s*μ\.?(?=$|[^α-ω])/g, '$1 πμ ')
    .replace(/(^|[^α-ω])μ\.\s*μ\.?(?=$|[^α-ω])/g, '$1 μμ ')
    .replace(/[.,!?;:«»"()（）\[\]—–\-…·]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sameGreekKey(raw: string): string {
  return cleanGreekToken(raw).replace(/[\s']/g, '');
}

function unifyVerbDualEnding(word: string): string {
  if (word.length >= 4 && word.endsWith('αω')) {
    return word.slice(0, -2) + 'ω';
  }
  if (word === 'μην') return 'μη';
  if (word === 'δεν') return 'δε';
  if (word === 'εχθες' || word === 'χτες') return 'χθες';
  if (word === 'οχτω') return 'οκτω';
  return word;
}

export function levenshteinDist(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] =
        a[i - 1] === b[j - 1]
          ? prev
          : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return dp[b.length];
}

/** 抽出文本里的阿拉伯数字（保留小数逗号、分数线、时间冒号；千分位与整点 :00 归一），用于数字一个都不能错的判分闸 */
function numericTokens(raw: string): string[] {
  const found = String(raw || '')
    .replace(/(\d)\s+(?=\d{3}(?!\d))/g, '$1')
    .match(/\d+(?:[.,:\/]\d+)*/g);
  return (found || [])
    .map((t) => {
      if (/^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/.test(t)) t = t.replace(/\./g, '');
      return t.replace(/^(\d{1,2}):00$/, '$1').replace(/\./g, ',');
    })
    .sort();
}

/** 同一个数的不同写法：3,20 = 3,2；标准答案是四位以上整数时，按中文习惯写的 1,250 也认 */
function sameNumber(user: string, target: string): boolean {
  if (user === target) return true;
  const trim = (x: string) => (/^\d+,\d+$/.test(x) ? x.replace(/0+$/, '').replace(/,$/, '') : x);
  if (trim(user) === trim(target)) return true;
  return /^\d{4,}$/.test(target) && /^\d{1,3}(?:,\d{3})+$/.test(user) && user.replace(/,/g, '') === target;
}

/**
 * 两边都写了数字时，数字必须完全一致，否则任何「差一个字也算对」的宽容规则都不许放行。
 * 2026-12-25 查实：标准答案 5 写 15、4,35 写 435、3/4 只写 3、125000 写 125900 从前都会被判对。
 */
function numbersConflict(userRaw: string, targetRaw: string): boolean {
  const u = numericTokens(userRaw);
  const t = numericTokens(targetRaw);
  if (u.length === 0 || t.length === 0) return false;
  return u.length !== t.length || !u.every((x, i) => sameNumber(x, t[i]));
}

export function isSingleGreekWordMatch(userRaw: string, targetRaw: string): boolean {
  const u = unifyVerbDualEnding(cleanGreekToken(userRaw).replace(/^['\s]+|['\s]+$/g, ''));
  const t = unifyVerbDualEnding(cleanGreekToken(targetRaw).replace(/^['\s]+|['\s]+$/g, ''));
  if (!u || !t) return false;
  if (u === t) return true;
  // Strip leading single article if target didn't have it or vice versa
  const stripArt = (s: string) => s.replace(/^(ο|η|το|οι|τα|τον|την)\s+/, '').trim();
  const us = unifyVerbDualEnding(stripArt(u));
  const ts = unifyVerbDualEnding(stripArt(t));
  if (us && ts && us === ts) return true;
  if (ts.length >= 4 && Math.abs(us.length - ts.length) <= 1 && levenshteinDist(us, ts) <= 1) {
    return true;
  }
  return false;
}

/**
 * 宽容希腊语单词/短语/句子匹配（遵循 AGENTS.md Rule A）：
 * - 忽略重音、大小写、标点符号
 * - 兼容 -άω / -ώ 动词双形式
 * - 4 字母以上单词允许 1 个拼写小误（Levenshtein <= 1）
 * - 句子/短语忽略可选虚词（冠词/介词），命中 75%+ 核心实词即判对
 */
export function isLenientGreekMatch(
  userRaw: string,
  expectedRaw: string,
  acceptList: string[] = []
): boolean {
  const uClean = cleanGreekToken(userRaw);
  if (!uClean || !/[\u0370-\u03FF\u1F00-\u1FFF]/.test(userRaw)) return false;

  const candidates = [expectedRaw, ...(acceptList || [])].filter(Boolean);
  for (const cand of candidates) {
    if (numbersConflict(userRaw, cand)) continue;
    if (isSingleGreekWordMatch(userRaw, cand)) return true;

    const uToksAll = uClean.split(' ').map(unifyVerbDualEnding).filter(Boolean);
    const tToksAll = cleanGreekToken(cand).split(' ').map(unifyVerbDualEnding).filter(Boolean);
    if (tToksAll.length === 0) continue;

    // Single-token target compared with short phrase containing article/preposition
    if (tToksAll.length === 1 && uToksAll.length <= 3) {
      const uContent = uToksAll.filter((w) => !GREEK_OPTIONAL_STOPWORDS.has(w));
      if (uContent.length === 1 && isSingleGreekWordMatch(uContent[0], tToksAll[0])) {
        return true;
      }
    }

    if (tToksAll.length >= 2) {
      const uContent = uToksAll.filter((w) => !GREEK_OPTIONAL_STOPWORDS.has(w));
      const tContent = tToksAll.filter((w) => !GREEK_OPTIONAL_STOPWORDS.has(w));
      const uArr = uContent.length >= 1 ? uContent : uToksAll;
      const tArr = tContent.length >= 1 ? tContent : tToksAll;
      if (uArr.length === 0) continue;

      let matched = 0;
      const used = new Set<number>();
      for (const tw of tArr) {
        const idx = uArr.findIndex(
          (uw, i) => !used.has(i) && isSingleGreekWordMatch(uw, tw)
        );
        if (idx >= 0) {
          used.add(idx);
          matched++;
        }
      }
      const need = tArr.length <= 2 ? tArr.length : Math.ceil(tArr.length * 0.75);
      if (matched >= need && uArr.length <= tArr.length + 4) {
        return true;
      }
    }
  }
  return false;
}

function normalizeZhText(raw: string): string {
  return String(raw || '')
    .replace(/\([^)]*\)|（[^）]*）|\[[^\]]*\]|【[^】]*】/g, '')
    .replace(/[，。！？、；：“”‘’"',.!?;:\s~～—–\-·]/g, '')
    .replace(/一/g, '1')
    .replace(/二|两/g, '2')
    .trim();
}

function lcsLen(a: string, b: string): number {
  const dp = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    let prev = 0;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev + 1 : Math.max(dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return dp[b.length];
}

/**
 * 宽容中文释义/句子匹配（接入 zh_accept.json 与 alternative_translations）
 */
export function isLenientChineseMatch(
  userRaw: string,
  expectedZh: string,
  acceptZh: string[] = [],
  greekSource?: string,
  cloudAltMap?: Record<string, string[]>
): boolean {
  const u = normalizeZhText(userRaw);
  if (!u || !/[\u4e00-\u9fa50-9]/.test(u)) return false;

  const extraPool: string[] = [];
  if (greekSource) {
    const gKey = sameGreekKey(stripLeadingArticleParens(greekSource));
    if (ZH_ACCEPT_MAP[gKey]) extraPool.push(...ZH_ACCEPT_MAP[gKey]);
    if (LOCAL_ALT_MAP[greekSource]) extraPool.push(...LOCAL_ALT_MAP[greekSource]);
    if (cloudAltMap?.[greekSource]) extraPool.push(...cloudAltMap[greekSource]);
  }

  const rawTargets = [expectedZh, ...(acceptZh || []), ...extraPool].filter(Boolean);
  const senses = new Set<string>();
  for (const r of rawTargets) {
    const bare = String(r).replace(/\([^)]*\)|（[^）]*）/g, '');
    // 数字之间的 / 和 , 是分数线和小数点（3/4、4,35），不是「两种说法」的分隔符，不许拆
    const parts = bare
      .replace(/(\d)\/(?=\d)/g, '$1\u0001')
      .replace(/(\d),(?=\d)/g, '$1\u0002')
      .split(/[\/；;、，,|]+/)
      .map((x) => x.replace(/\u0001/g, '/').replace(/\u0002/g, ','));
    for (const part of [...parts, bare]) {
      const p = normalizeZhText(part);
      if (p && !numbersConflict(userRaw, part)) senses.add(p);
    }
  }

  for (const s of senses) {
    if (u === s) return true;
    // Strip trailing particles 的/地/得/了
    const uBase = u.replace(/[的地得了]+$/g, '');
    const sBase = s.replace(/[的地得了]+$/g, '');
    if (uBase && sBase && uBase === sBase) return true;

    // Single-char expansion (如 鞋 -> 鞋子)
    if (s.length === 1 && u.length === 2 && u.includes(s) && !/\d\d/.test(u) && !/[不没无非别们]/.test(u.replace(s, ''))) {
      return true;
    }
    // Sentence fuzzy LCS >= 75%
    if (s.length >= 6 && u.length >= Math.floor(s.length * 0.6) && u.length <= Math.ceil(s.length * 1.45)) {
      if (lcsLen(u, s) >= Math.ceil(s.length * 0.75)) return true;
    }
  }
  return false;
}

/** 拦截乱敲键盘凑次数：不仅检查语种，还拦截单字母敷衍、无元音乱按及左手区 αψφ/啊1 凑次数 */
export function validateSeriousAttempt(
  input: string,
  lang: 'el' | 'zh' | 'en' | 'math',
  expectedSample?: string
): { ok: true } | { ok: false; reason: string } {
  const s = String(input || '').trim();
  if (!s) {
    return { ok: false, reason: '请先输入答案再提交哦（实在不会可点提示或跳过）！' };
  }
  if (lang === 'math') {
    const expHasDigit = /\d/.test(String(expectedSample || ''));
    if (expHasDigit && !/\d/.test(s)) {
      return { ok: false, reason: '这道数学题需要填写数字算式结果哦，请先在草稿纸算一算再填数字！' };
    }
    return { ok: true };
  }
  if (lang === 'en') {
    if (!/[A-Za-z0-9]/.test(s)) {
      return { ok: false, reason: '请切换英文键盘输入英语单词或短语哦！' };
    }
    const cleanEn = s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const cleanExpEn = String(expectedSample || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (cleanExpEn.length >= 3 && cleanEn.length < 2 && cleanEn !== 'a' && cleanEn !== 'i') {
      return { ok: false, reason: '只按 1 个字母不算作答哦，请试着拼出完整英语单词！' };
    }
    return { ok: true };
  }
  if (lang === 'el') {
    if (!/[\u0370-\u03FF\u1F00-\u1FFF]/.test(s)) {
      return { ok: false, reason: '请切换希腊语键盘输入希腊字母哦！' };
    }
    const cleanU = cleanGreekToken(s).replace(/[\s']/g, '');
    const cleanExp = cleanGreekToken(expectedSample || '').replace(/[\s']/g, '');
    // 正确答案或宽容匹配命中的作答永远直接放行，绝不被防乱按启发式误拦（如 κόμικς / σάντουιτς / τεστ / σας 等）
    if (expectedSample && cleanU && (cleanU === cleanExp || isLenientGreekMatch(s, expectedSample))) {
      return { ok: true };
    }

    const normLowerU = s
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[’‘`´']/g, "'");
    const normLowerExp = String(expectedSample || '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[’‘`´']/g, "'");

    // 识别标准希腊语带点/无点缩写（如 π.μ. / π.μ / μ.μ. / μ.μ / π.χ. / μ.Χ. / κ.λπ. / κ.ά. / χλμ. / δηλ. 等）
    const COMMON_GREEK_ABBREVS = new Set([
      'πμ', 'μμ', 'πχ', 'μχ', 'κλπ', 'κα', 'κκ', 'δηλ',
      'χλμ', 'σελ', 'αριθ', 'τηλ', 'εκ', 'χιλ', 'λεπ', 'αι',
    ]);
    const dottedAbbrevDetectRe =
      /(^|[^α-ω])(?:κ\.\s*λπ\.?|(?:[α-ω]\.\s*)+[α-ω]\.?|[α-ω]{2,4}\.)(?=$|[^α-ω])/;
    const knownAbbrevWordRe =
      /(^|[^α-ω])(πμ|μμ|πχ|μχ|κλπ|κα|κκ|δηλ|χλμ|σελ|αριθ|τηλ|εκ|χιλ|λεπ|αι)\.?(?=$|[^α-ω])/;
    const hasRecognizedAbbrev =
      dottedAbbrevDetectRe.test(normLowerU) || knownAbbrevWordRe.test(normLowerU);

    // 剥离带点缩写后再按独立希腊语词切分（保留词尾省音符 ' 以豁免 αλλ' 等合法省音），
    // 彻底杜绝 10:00 拼成 1000 误触三连字符、或 π.μ. / μ.μ. 拼成 πμ / μμ 误触无效词尾乱码！
    const strippedAbbrevU = normLowerU.replace(
      /(^|[^α-ω])(?:κ\.\s*λπ\.?|(?:[α-ω]\.\s*)+[α-ω]\.?)(?=$|[^α-ω])/g,
      '$1 '
    );
    const rawGreekTokensU = strippedAbbrevU.match(/[α-ω]+'?/g) || [];
    const greekWordTokensU = rawGreekTokensU.filter(
      (tok) => !COMMON_GREEK_ABBREVS.has(tok.replace(/'$/g, ''))
    );
    const greekLettersOnlyU = greekWordTokensU.join('').replace(/'/g, '');
    const rawGreekTokensExp = normLowerExp.match(/[α-ω]+'?/g) || [];
    const expNormWords = rawGreekTokensExp.map((w) => w.replace(/'$/g, '').replace(/ς/g, 'σ'));
    const expNormWordsSet = new Set(expNormWords);

    if (cleanExp.length >= 3 && cleanU.length < 2 && !hasRecognizedAbbrev) {
      return { ok: false, reason: '只按 1 个字母不算作答哦，请试着拼出完整单词（不会可先看提示）！' };
    }
    const expWords = cleanGreekToken(expectedSample || '').split(' ').filter(Boolean);
    if (
      expWords.length >= 3 &&
      cleanExp.length >= 10 &&
      cleanU.length < 4 &&
      !(hasRecognizedAbbrev && /\d/.test(normLowerU))
    ) {
      return { ok: false, reason: '这是一道短句题，输入太短不算作答次数哦，请试着写出关键词或句子！' };
    }
    // 含元音检查（现代希腊语正常实词必含元音 αεηιουω，拦截 σδφγ 等纯辅音乱敲；纯合法缩写如 10:00 π.μ. / 5 χλμ. 豁免）
    if (
      greekLettersOnlyU.length >= 2 &&
      /[αεηιουω]/.test(cleanExp || 'α') &&
      !/[αεηιουω]/.test(greekLettersOnlyU)
    ) {
      return { ok: false, reason: '这串字母缺少希腊语元音，像是随手按到的乱码哦，请认真拼写试一试！' };
    }
    // 拦截左手键盘连排乱按（α, σ, δ, φ, ψ, ζ, ξ）如 αψφ / ψαφ / αψδφσ / αψφαψφασ（放行常见真词 σας/ας/φας/φαξ）
    const REAL_LEFT_HAND_WORDS = new Set(['σας', 'ας', 'φας', 'φαξ']);
    if (
      greekLettersOnlyU.length >= 2 &&
      !greekWordTokensU.every((tok) => REAL_LEFT_HAND_WORDS.has(tok.replace(/'$/g, ''))) &&
      (!cleanExp || !cleanExp.includes(greekLettersOnlyU))
    ) {
      const leftMashChars = Array.from(greekLettersOnlyU).filter((ch) => 'ασδφψζξς'.includes(ch)).length;
      if (leftMashChars === greekLettersOnlyU.length) {
        return { ok: false, reason: '检测到键盘左手区连按乱码（如 αψφ），不计作答次数哦，请认真拼写或点提示！' };
      }
    }
    // 逐词拦截同一希腊字母连按 >=3 次（如 ααα / σσσ，绝不误判 10:00 / 1000 等数字或跨词边界）
    // 及单个实词末尾相同双辅音乱按（如 γβηκκ / μασς，豁免 π.μ./μ.μ. 缩写、αλλ' 省音词与拼写题短词素）
    const expHasTripleGreek = expNormWords.some((w) => /([α-ω])\1\1/.test(w));
    const hasTripleRepeat =
      !expHasTripleGreek &&
      greekWordTokensU.some((rawTok) => {
        const normTok = rawTok.replace(/'$/g, '').replace(/ς/g, 'σ');
        return /([α-ω])\1\1/.test(normTok);
      });
    const ORTHO_MORPHEMES = new Set([
      'αλλ', 'πολλ', 'συλλ', 'γραμμ', 'συγγ', 'ενν', 'ιππ', 'γλωσσ', 'ισσ',
    ]);
    const hasSameDoubleConsonantEnd =
      cleanExp.length >= 3 &&
      greekWordTokensU.some((rawTok) => {
        if (rawTok.endsWith("'")) return false;
        const normTok = rawTok.replace(/ς/g, 'σ');
        if (normTok.length < 3) return false;
        if (ORTHO_MORPHEMES.has(normTok) || expNormWordsSet.has(normTok)) return false;
        return /([βγδζθκλμνξπρστφχψ])\1$/.test(normTok);
      });
    if (hasTripleRepeat || hasSameDoubleConsonantEnd) {
      return { ok: false, reason: '检测到重复乱按字母或无效词尾乱码，请认真作答哦！' };
    }
    return { ok: true };
  }

  // 中文检验
  if (!/[\u4e00-\u9fa50-9]/.test(s)) {
    return { ok: false, reason: '请输入中文汉字作答（纯字母或空白不计次数哦）！' };
  }
  const cleanZh = normalizeZhText(s);
  const cleanExpZh = normalizeZhText(expectedSample || '');
  if (/^[啊哦噢喔额嗯唔哈呀啦唉喂欸1-9]+$/.test(cleanZh) && (!cleanExpZh || !cleanExpZh.includes(cleanZh))) {
    return { ok: false, reason: '输入语气词（如“啊/嗯/啊1”）不算作答哦，请写出真实的中文意思！' };
  }
  return { ok: true };
}

export function isValidScriptInput(input: string, lang: 'el' | 'zh' | 'en', expectedSample?: string): boolean {
  return validateSeriousAttempt(input, lang, expectedSample).ok;
}

// ---------------------------------------------------------------------------
// Weekly Study Signal Aggregator (新单词优先 + 新课本 + 新语法 + 历史专题 + 下周预习推算)
// ---------------------------------------------------------------------------

function hashStringSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function deterministicShuffle<T>(arr: T[], seedStr: string): T[] {
  const out = [...arr];
  let s = hashStringSeed(seedStr) || 1234567;
  for (let i = out.length - 1; i > 0; i--) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    const j = (s >>> 0) % (i + 1);
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function daysAgo(fromDate: string, toDate: string): number {
  const [y1, m1, d1] = fromDate.split('-').map(Number);
  const [y2, m2, d2] = toDate.split('-').map(Number);
  if (!y1 || !y2) return 999;
  const t1 = Date.UTC(y1, (m1 || 1) - 1, d1 || 1);
  const t2 = Date.UTC(y2, (m2 || 1) - 1, d2 || 1);
  return Math.round((t2 - t1) / 86400000);
}

function isDrillableWordPair(greekRaw: string, chineseRaw: string, disabledSet: Set<string>): boolean {
  const gr = stripLeadingArticleParens(greekRaw);
  const zh = String(chineseRaw || '')
    .replace(/\([^)]*\)|（[^）]*）/g, '')
    .replace(/[\u0370-\u03FF\u1F00-\u1FFF]/g, '')
    .trim();
  if (!gr || !zh) return false;
  if (!/[\u0370-\u03FF\u1F00-\u1FFF]/.test(gr)) return false;
  if (!/[\u4e00-\u9fa5]/.test(zh)) return false;
  if (gr.length < 2 || gr.length > 34) return false;
  const norm = cleanGreekToken(gr);
  if (!norm || disabledSet.has(norm) || disabledSet.has(sameGreekKey(gr))) return false;
  return true;
}

export async function collectHolidayStudyContext(
  sharedState: SharedState,
  todayStr: string
): Promise<{
  candidates: HolidayVocabCandidate[];
  recentNewWordsCount: number;
  sourceSummary: string;
  textbookContextText: string;
  languageExcerptText: string;
  avoidItemsText: string;
  avoidWordKeys: Set<string>;
}> {
  const disabledSet = new Set<string>(
    (sharedState.disabled_words || []).flatMap((w) => [cleanGreekToken(w), sameGreekKey(w)])
  );

  // Collect words tested in yesterday's or 2-days-ago holiday pack to avoid consecutive-holiday repeats
  const aiCache = sharedState.textbook_preferences?.aiAssistCache || {};
  const avoidWordKeys = new Set<string>();
  const avoidSentences: string[] = [];
  for (let back = 1; back <= 2; back++) {
    const prevDate = addDaysStr(todayStr, -back);
    const prevPack = peekTextbookAssistCache<HolidayBlock1Pack>(
      `holiday_b1:v1:${prevDate}`,
      aiCache
    );
    if (prevPack) {
      for (const m of prevPack.matching || []) avoidWordKeys.add(sameGreekKey(m.greek));
      for (const sp of prevPack.spelling || []) avoidWordKeys.add(sameGreekKey(sp.greek));
      for (const tf of (prevPack.trueFalse || []).slice(0, 6)) avoidSentences.push(tf.greek);
      for (const gz of (prevPack.grToZh || []).slice(0, 6)) avoidSentences.push(gz.greek);
      for (const zg of (prevPack.zhToGr || []).slice(0, 6)) avoidSentences.push(zg.expectedEl);
    }
  }

  const seenKey = new Set<string>();
  const seenZh = new Set<string>();
  const rawCandidates: HolidayVocabCandidate[] = [];

  const pushCandidate = (c: HolidayVocabCandidate) => {
    const gr = stripLeadingArticleParens(c.greek);
    const zhClean = String(c.chinese || '')
      .replace(/\([^)]*\)|（[^）]*）/g, '')
      .replace(/[\u0370-\u03FF\u1F00-\u1FFF]/g, '')
      .trim();
    if (!isDrillableWordPair(gr, zhClean, disabledSet)) return;
    const key = sameGreekKey(gr);
    if (!key || seenKey.has(key)) return;
    seenKey.add(key);
    rawCandidates.push({
      ...c,
      greek: gr,
      chinese: zhClean,
    });
    seenZh.add(normalizeZhText(zhClean));
  };

  // 1. Circled words inside interactive textbooks (highest context relevance!)
  const circledMap = sharedState.textbook_preferences?.circledWordsByBookPage || {};
  for (const [, arr] of Object.entries(circledMap)) {
    for (const cw of arr || []) {
      const age = cw.date ? daysAgo(cw.date, todayStr) : 5;
      if (age < 0) continue;
      pushCandidate({
        greek: cw.lemma || cw.raw,
        chinese: cw.chinese,
        sourceTag: age <= 10 ? '本周课本点选新词' : '课本圈词',
        noteDate: cw.date,
        exampleEl: cw.sentence,
        formNote: cw.formNote,
        priority: age <= 10 ? 1 : 3,
      });
    }
  }

  // 2. Custom vocab (今日生词笔记 / 私教课堂笔记 / 历史故事词汇), sorted newest note_date first!
  const customSorted = [...(sharedState.custom_vocab || [])].sort((a: any, b: any) => {
    const da = String(a?.note_date || '');
    const db = String(b?.note_date || '');
    if (da !== db) return db.localeCompare(da);
    return (Number(b?.id) || 0) - (Number(a?.id) || 0);
  });

  let recentNewWordsCount = 0;
  for (const w of customSorted) {
    const dStr = String(w?.note_date || '');
    const age = dStr ? daysAgo(dStr, todayStr) : 20;
    if (age < 0) continue;
    const isHistory = w?.source === 'history_story' || w?.book_id === '历史故事词汇';
    const isSelfNote = w?.book_id === '今日生词笔记';
    let prio = 4;
    let tag = '课堂笔记词';
    if (age <= 9 && !isHistory) {
      prio = 1;
      tag = isSelfNote ? `近期自录新词 (${dStr.slice(5)})` : `近期私教新词 (${dStr.slice(5)})`;
      recentNewWordsCount++;
    } else if (age <= 16 && !isHistory) {
      prio = 2;
      tag = isSelfNote ? `两周内新词 (${dStr.slice(5)})` : `私教笔记 (${dStr.slice(5)})`;
      recentNewWordsCount++;
    } else if (age <= 14 && isHistory) {
      prio = 3;
      tag = '近期历史核心词';
    }
    pushCandidate({
      greek: w?.word_greek || '',
      chinese: w?.word_chinese || '',
      sourceTag: tag,
      noteDate: dStr,
      exampleEl: w?.example_greek || '',
      priority: prio,
    });
  }

  // 3. Recent mistakes in answer_log (last 10 days) -> boost weak words!
  const wrongQueries = new Set<string>();
  for (const entry of (sharedState.answer_log || []).slice(-600)) {
    if (!entry || entry.ok) continue;
    if (entry.d && daysAgo(entry.d, todayStr) <= 10 && entry.q) {
      wrongQueries.add(sameGreekKey(entry.q));
    }
  }

  // 4. Supplement with active B1 textbook frontier words & A2 glossary frontier words so pool is always >= 65 words
  const b1Front = getBookFrontier(sharedState.page_progress || [], 'b1') || 95;
  const v2Entries = ((vocabV2Data as any).entries || []) as Array<any>;
  const b1Recent = v2Entries
    .filter((e) => String(e.book_id || '').toLowerCase() === 'b1' && e.page && e.page <= b1Front && e.page >= Math.max(1, b1Front - 18))
    .reverse();
  for (const e of b1Recent) {
    const gk = sameGreekKey(e.headword || e.word_greek || '');
    pushCandidate({
      greek: e.headword || e.word_greek || '',
      chinese: e.word_chinese || '',
      sourceTag: wrongQueries.has(gk) ? '近期刷题错词' : `B本近期新词 (P.${e.page})`,
      priority: wrongQueries.has(gk) ? 2 : 4,
    });
  }

  const a2Front = getBookFrontier(sharedState.page_progress || [], 'glossary-a2') || 1477;
  const a2List = (((glossaryV2Data as any).lists || {}).A2 || []) as Array<any>;
  if (a2Front > 0 && a2List.length > 0) {
    const sliceStart = Math.max(0, a2Front - 45);
    for (const g of a2List.slice(sliceStart, a2Front).reverse()) {
      const gk = sameGreekKey(g.word_greek || '');
      pushCandidate({
        greek: g.word_greek || '',
        chinese: g.word_chinese || '',
        sourceTag: wrongQueries.has(gk) ? '词表错词重练' : `A2新背词 (#${g.idx})`,
        priority: wrongQueries.has(gk) ? 2 : 5,
      });
    }
  }

  // Group by priority, shuffle deterministically per todayStr within each priority tier, and demote yesterday-used words
  const tiers = [1, 2, 3, 4, 5];
  const orderedFresh: HolidayVocabCandidate[] = [];
  const orderedYesterdayFallback: HolidayVocabCandidate[] = [];
  for (const t of tiers) {
    const group = deterministicShuffle(
      rawCandidates.filter((c) => c.priority === t),
      `${todayStr}:tier:${t}`
    );
    for (const item of group) {
      if (avoidWordKeys.has(sameGreekKey(item.greek))) {
        orderedYesterdayFallback.push(item);
      } else {
        orderedFresh.push(item);
      }
    }
  }
  const finalCandidates = [...orderedFresh, ...orderedYesterdayFallback].slice(0, 80);

  // 5. Gather recent textbook pages & grammar points from last 14 days of daily_missions + B1 syllabus
  const missions = sharedState.daily_missions || {};
  const recentDates = Object.keys(missions)
    .filter((d) => d <= todayStr && daysAgo(d, todayStr) <= 14)
    .sort()
    .reverse();

  const pageRequests: Array<{ bookId: string; label: string; from: number; to: number; isLang?: boolean }> = [];
  const seenBookSpan = new Set<string>();

  for (const d of recentDates) {
    const m = missions[d];
    for (const it of m?.blockLogs?.school?.items || []) {
      const bkId =
        it.bookId ||
        getDefaultBookIdForSubject(it.subject, false, sharedState.textbook_preferences?.selectedBookBySubject);
      if (bkId && it.fromPage && pageRequests.length < 4) {
        const spanKey = `${bkId}:${it.fromPage}`;
        if (!seenBookSpan.has(spanKey)) {
          seenBookSpan.add(spanKey);
          pageRequests.push({
            bookId: bkId,
            label: `${it.subject} P.${it.fromPage}-${it.toPage || it.fromPage}`,
            from: it.fromPage,
            to: Math.min((it.fromPage || 1) + 1, it.toPage || it.fromPage),
            isLang: it.subject.includes('Γλώσσα'),
          });
        }
      }
    }
    const tut = m?.blockLogs?.tutor;
    if (tut?.fromPage && pageRequests.length < 5) {
      const tBk = tut.book?.includes('A2') ? 'tutor-a2' : 'tutor-b';
      const spanKey = `${tBk}:${tut.fromPage}`;
      if (!seenBookSpan.has(spanKey)) {
        seenBookSpan.add(spanKey);
        pageRequests.push({
          bookId: tBk,
          label: `私教《${tut.book || 'B本'}》P.${tut.fromPage}-${tut.toPage || tut.fromPage}`,
          from: tut.fromPage,
          to: Math.min(tut.fromPage + 1, tut.toPage || tut.fromPage),
        });
      }
    }
  }

  // Always include current B1 frontier page & syllabus grammar if tutor pages weren't logged in daily_missions
  if (!pageRequests.some((r) => r.bookId === 'tutor-b')) {
    pageRequests.push({
      bookId: 'tutor-b',
      label: `《私教 B 本》近期进度 P.${Math.max(1, b1Front - 1)}-${b1Front}`,
      from: Math.max(1, b1Front - 1),
      to: b1Front,
    });
  }

  const bUnits = ((bSyllabusData as any).units || []) as Array<any>;
  const currentBUnit =
    bUnits.find((u) => Array.isArray(u.pages) && u.pages[0] <= b1Front && u.pages[1] >= b1Front) ||
    bUnits[bUnits.length - 1];
  const bGrammarDesc = currentBUnit
    ? `《私教 B 本》第 ${currentBUnit.unit} 单元（${currentBUnit.theme_zh || currentBUnit.title}）核心语法：` +
      ((currentBUnit.grammar || []).map((g: any) => `${g.zh}（${g.greek}）`).join('；') || '综合运用')
    : '';

  const excerptChunks: string[] = [];
  if (bGrammarDesc) excerptChunks.push(bGrammarDesc);
  let languageExcerptText = '';

  for (const req of pageRequests.slice(0, 4)) {
    try {
      const pagesMap = await loadBookPages(req.bookId);
      const lines: string[] = [];
      for (let p = req.from; p <= req.to; p++) {
        if (pagesMap[String(p)]) {
          lines.push(pagesMap[String(p)].slice(0, 750));
        }
      }
      if (lines.length > 0) {
        const joined = `【${req.label}】\n${lines.join('\n')}`;
        excerptChunks.push(joined);
        if (req.isLang && !languageExcerptText) {
          languageExcerptText = joined;
        }
      }
    } catch {
      // ignore single book load failure
    }
  }

  const summaryParts: string[] = [];
  const tier1Count = finalCandidates.filter((c) => c.priority <= 2).length;
  if (tier1Count > 0) summaryParts.push(`近期新增生词/错词 ${tier1Count} 个`);
  if (pageRequests.length > 0) {
    summaryParts.push(pageRequests.slice(0, 3).map((r) => r.label).join(' · '));
  }

  return {
    candidates: finalCandidates,
    recentNewWordsCount: Math.max(recentNewWordsCount, tier1Count),
    sourceSummary: summaryParts.join(' ＋ ') || '近期新词库与《私教 B 本》核心语法',
    textbookContextText: excerptChunks.join('\n\n').slice(0, 3500),
    languageExcerptText: languageExcerptText.slice(0, 2200),
    avoidItemsText: avoidSentences.join(' | ').slice(0, 1100),
    avoidWordKeys,
  };
}

/**
 * 构建或读取「假日板块一：6 种题型 × 10 题 = 60 题」完整数据包（云端缓存，同日跨设备 0 重复调用）
 */
export async function loadOrGenerateHolidayBlock1Pack(params: {
  sharedState: SharedState;
  todayStr: string;
  forceRefresh?: boolean;
  onSaveCloudCache?: (nextCloudCache: Record<string, any>) => void;
}): Promise<HolidayBlock1Pack> {
  const { sharedState, todayStr, forceRefresh = false, onSaveCloudCache } = params;
  const cacheKey = `holiday_b1:v1:${todayStr}`;
  const cloudCache = sharedState.textbook_preferences?.aiAssistCache;

  if (!forceRefresh) {
    const cached = peekTextbookAssistCache<HolidayBlock1Pack>(cacheKey, cloudCache);
    if (
      cached &&
      Array.isArray(cached.matching) &&
      cached.matching.length >= 6 &&
      Array.isArray(cached.trueFalse) &&
      cached.trueFalse.length >= 6 &&
      Array.isArray(cached.grammarSentence) &&
      cached.grammarSentence.length >= 6
    ) {
      return cached;
    }
  }

  const ctx = await collectHolidayStudyContext(sharedState, todayStr);

  // Pick 10 distinct words for Matching (distinct Chinese glosses to prevent ambiguous pairs!)
  const matching: HolidayMatchingItem[] = [];
  const usedGreekKeys = new Set<string>();
  const usedMatchingZh = new Set<string>();
  for (const c of ctx.candidates) {
    if (matching.length >= 10) break;
    const gk = sameGreekKey(c.greek);
    const zk = normalizeZhText(c.chinese);
    if (usedGreekKeys.has(gk) || usedMatchingZh.has(zk)) continue;
    // Prefer single/two-word clean entries for matching cards
    if (c.greek.split(/\s+/).length > 3) continue;
    usedGreekKeys.add(gk);
    usedMatchingZh.add(zk);
    matching.push({
      id: `m_${matching.length + 1}`,
      greek: c.greek,
      chinese: c.chinese,
      sourceTag: c.sourceTag,
      note: c.formNote || c.exampleEl || '',
    });
  }

  // Pick next 10 distinct single-word entries (2–14 Greek letters, no spaces) for Spelling!
  const spelling: HolidaySpellingItem[] = [];
  for (const c of ctx.candidates) {
    if (spelling.length >= 10) break;
    const gk = sameGreekKey(c.greek);
    if (usedGreekKeys.has(gk)) continue;
    const cleanWord = c.greek.trim();
    if (cleanWord.includes(' ') || cleanWord.length < 2 || cleanWord.length > 15) continue;
    usedGreekKeys.add(gk);
    spelling.push({
      id: `sp_${spelling.length + 1}`,
      greek: cleanWord,
      chinese: c.chinese,
      sourceTag: c.sourceTag,
      hint: `首字母：${cleanWord[0]}…（共 ${cleanWord.length} 个字母）`,
      note: c.formNote || c.exampleEl || `来源：${c.sourceTag}`,
    });
  }

  // Build compact vocab list string for Gemini Part A & Part B (top 45 words)
  const vocabLines = ctx.candidates
    .slice(0, 48)
    .map((c, idx) => `${idx + 1}. ${c.greek} = ${c.chinese} [${c.sourceTag}]${c.exampleEl ? ` 例:${c.exampleEl}` : ''}`)
    .join('\n');

  // Parallel call Part A (10 True/False + 10 Gr->Zh) & Part B (10 Zh->Gr + 10 Grammar/WriteSentence) for ~2x speed!
  const [partA, partB] = await Promise.all([
    callTextbookAssist<{
      focusSummary: string;
      trueFalse: Array<Omit<HolidayTrueFalseItem, 'id'>>;
      grToZh: Array<Omit<HolidayGrToZhItem, 'id'>>;
    }>(
      `${cacheKey}:partA`,
      {
        mode: 'holiday_block1_partA',
        vocabList: vocabLines,
        textbookContext: ctx.textbookContextText,
        avoidItems: ctx.avoidItemsText,
      },
      { forceRefresh, cloudCache }
    ),
    callTextbookAssist<{
      zhToGr: Array<Omit<HolidayZhToGrItem, 'id'>>;
      grammarSentence: Array<Omit<HolidayGrammarSentenceItem, 'id'>>;
    }>(
      `${cacheKey}:partB`,
      {
        mode: 'holiday_block1_partB',
        vocabList: vocabLines,
        textbookContext: ctx.textbookContextText,
        avoidItems: ctx.avoidItemsText,
      },
      { forceRefresh, cloudCache }
    ),
  ]);

  const fullPack: HolidayBlock1Pack = {
    generatedDate: todayStr,
    focusSummary: partA.focusSummary || '围绕近期工作日新增生词与课本核心语法定制生成',
    sourceSummary: ctx.sourceSummary,
    sourceWordsCount: Math.min(ctx.candidates.length, 48),
    matching,
    spelling,
    trueFalse: (partA.trueFalse || []).slice(0, 10).map((it, i) => ({
      ...it,
      id: `tf_${i + 1}`,
    })),
    grToZh: (partA.grToZh || []).slice(0, 10).map((it, i) => ({
      ...it,
      acceptZh: Array.isArray(it.acceptZh) ? it.acceptZh : [],
      id: `gz_${i + 1}`,
    })),
    zhToGr: (partB.zhToGr || []).slice(0, 10).map((it, i) => ({
      ...it,
      acceptEl: Array.isArray(it.acceptEl) ? it.acceptEl : [],
      id: `zg_${i + 1}`,
    })),
    grammarSentence: (partB.grammarSentence || []).slice(0, 10).map((it, i) => ({
      ...it,
      subType: it.subType === 'write_sentence' ? 'write_sentence' : 'cloze',
      acceptEl: Array.isArray(it.acceptEl) ? it.acceptEl : [],
      id: `gs_${i + 1}`,
    })),
  };

  // Persist combined pack into dedicated cloud ai_cache_current doc so subsequent loads are 0ms
  const latestPrefs: TextbookPreferencesState = sharedState.textbook_preferences || {};
  const mergedCache = compactAiAssistCache(
    {
      ...(latestPrefs.aiAssistCache || {}),
      [cacheKey]: fullPack,
    },
    todayStr
  );
  try {
    localStorage.setItem(
      'leon_tb_page_assist_cache_v2',
      JSON.stringify({
        ...JSON.parse(localStorage.getItem('leon_tb_page_assist_cache_v2') || '{}'),
        [cacheKey]: fullPack,
      })
    );
  } catch {}
  if (onSaveCloudCache) {
    onSaveCloudCache(mergedCache);
  }

  return fullPack;
}

/**
 * 自动推算「假日板块三 · 历史专题」默认教材与页码（优先取近期学校历史课页码或最近听过的历史故事对应单元）
 */
export function inferHolidayHistoryTarget(
  sharedState: SharedState,
  todayStr: string
): {
  bookId: 'g4-istoria' | 'g3-istoria';
  fromPage: number;
  toPage: number;
  episodeTitle?: string;
  recentEpisodeIds: string[];
} {
  const savedLog = sharedState.daily_missions?.[todayStr]?.blockLogs?.holidayBlock3;
  if (
    (savedLog?.historyBookId === 'g4-istoria' || savedLog?.historyBookId === 'g3-istoria') &&
    savedLog.historyFromPage
  ) {
    return {
      bookId: savedLog.historyBookId,
      fromPage: savedLog.historyFromPage,
      toPage: savedLog.historyToPage || savedLog.historyFromPage + 1,
      recentEpisodeIds: [],
    };
  }

  const missions = sharedState.daily_missions || {};
  const dates = Object.keys(missions)
    .filter((d) => d <= todayStr)
    .sort()
    .reverse();

  const recentEpisodeIds: string[] = [];
  for (const d of dates.slice(0, 14)) {
    for (const epId of missions[d]?.historyLog?.episodeIds || []) {
      if (!recentEpisodeIds.includes(epId)) recentEpisodeIds.push(epId);
    }
    for (const it of missions[d]?.blockLogs?.school?.items || []) {
      if (it.subject.includes('Ιστορία') && it.fromPage) {
        const bk = it.bookId === 'g3-istoria' ? 'g3-istoria' : 'g4-istoria';
        return {
          bookId: bk,
          fromPage: it.fromPage,
          toPage: Math.min(it.fromPage + 2, it.toPage || it.fromPage + 1),
          recentEpisodeIds,
        };
      }
    }
  }

  // Rotate Grade 4 History core chapters across holiday dates if no school history page was logged yet
  const g4CoreSpans: Array<[number, number, string]> = [
    [13, 15, '几何时期与多利安人南下'],
    [25, 27, '古风时期与城邦兴起'],
    [35, 37, '斯巴达的社会与教育'],
    [39, 42, '雅典与梭伦、克里斯提尼民主改革'],
    [49, 52, '希波战争：马拉松战役'],
  ];
  const idx = hashStringSeed(todayStr) % g4CoreSpans.length;
  const pick = g4CoreSpans[idx];
  return {
    bookId: 'g4-istoria',
    fromPage: pick[0],
    toPage: pick[1],
    episodeTitle: pick[2],
    recentEpisodeIds,
  };
}

/**
 * 构建或读取「假日板块三：希腊语阅读理解（5题）+ 希腊历史专题（5题）」（希腊语出题、希腊语作答、逐题精讲）
 */
export async function loadOrGenerateHolidayReadingHistory(params: {
  sharedState: SharedState;
  todayStr: string;
  historyBookId: 'g4-istoria' | 'g3-istoria';
  historyFromPage: number;
  historyToPage: number;
  forceRefresh?: boolean;
  onSaveCloudCache?: (nextCloudCache: Record<string, any>) => void;
}): Promise<HolidayReadingHistoryPack> {
  const {
    sharedState,
    todayStr,
    historyBookId,
    historyFromPage,
    historyToPage,
    forceRefresh = false,
    onSaveCloudCache,
  } = params;

  const cacheKey = `holiday_b3_rh:v1:${todayStr}:${historyBookId}:${historyFromPage}-${historyToPage}`;
  const cloudCache = sharedState.textbook_preferences?.aiAssistCache;

  if (!forceRefresh) {
    const cached = peekTextbookAssistCache<HolidayReadingHistoryPack>(cacheKey, cloudCache);
    if (
      cached &&
      cached.reading?.questions?.length >= 3 &&
      cached.history?.questions?.length >= 3
    ) {
      return cached;
    }
  }

  const ctx = await collectHolidayStudyContext(sharedState, todayStr);
  const vocabLines = ctx.candidates
    .slice(0, 32)
    .map((c) => `${c.greek} (${c.chinese})`)
    .join('、');

  // Load actual Greek History textbook pages
  const histBook = getBookById(historyBookId);
  let historyPageText = '';
  try {
    const pagesMap = await loadBookPages(historyBookId);
    const chunks: string[] = [];
    for (let p = historyFromPage; p <= historyToPage; p++) {
      if (pagesMap[String(p)]) {
        chunks.push(`【第 ${p} 页】\n${pagesMap[String(p)]}`);
      }
    }
    historyPageText = chunks.join('\n\n');
  } catch {}

  // Gather recent history story vocabulary from history_vocab_index.json
  const histTarget = inferHolidayHistoryTarget(sharedState, todayStr);
  const vocabIdx = historyVocabIndexData as Record<string, Array<{ el: string; zh: string }>>;
  const catalogArr = historyCatalogData as Array<{
    id: string;
    grade: number;
    unit: number;
    lesson: number;
    titleZh: string;
  }>;
  const termPairs: string[] = [];
  for (const epId of histTarget.recentEpisodeIds.slice(0, 3)) {
    const epMeta = catalogArr.find((x) => x.id === epId);
    const words = vocabIdx[epId] || [];
    if (words.length > 0) {
      termPairs.push(
        `${epMeta ? `《${epMeta.titleZh}》：` : ''}` +
          words
            .slice(0, 12)
            .map((w) => `${w.el}=${w.zh}`)
            .join('，')
      );
    }
  }

  const historyRefLabel = `${histBook?.shortTitle || '四年级历史课本'} P.${historyFromPage}-${historyToPage}`;
  const raw = await callTextbookAssist<{
    reading: HolidayReadingHistoryPack['reading'];
    history: HolidayReadingHistoryPack['history'];
  }>(
    cacheKey,
    {
      mode: 'holiday_reading_history',
      vocabList: vocabLines,
      languageText: ctx.languageExcerptText,
      historyTitle: historyRefLabel,
      historyText: historyPageText || '古希腊城邦、雅典民主与斯巴达生活',
      historyTerms: termPairs.join('\n'),
    },
    {
      forceRefresh,
      cloudCache,
      onSaveCloudCache,
    }
  );

  const normalized: HolidayReadingHistoryPack = {
    generatedDate: todayStr,
    historyRefLabel,
    reading: {
      ...raw.reading,
      featuredWords: Array.isArray(raw.reading?.featuredWords) ? raw.reading.featuredWords : [],
      questions: (raw.reading?.questions || []).slice(0, 5).map((q, i) => ({
        ...q,
        acceptEl: Array.isArray(q.acceptEl) ? q.acceptEl : [],
        id: `rq_${i + 1}`,
      })),
    },
    history: {
      ...raw.history,
      keyTerms: Array.isArray(raw.history?.keyTerms) ? raw.history.keyTerms : [],
      questions: (raw.history?.questions || []).slice(0, 5).map((q, i) => ({
        ...q,
        acceptEl: Array.isArray(q.acceptEl) ? q.acceptEl : [],
        id: `hq_${i + 1}`,
      })),
    },
  };

  return normalized;
}

/**
 * 自动推算下周学校新课预习目标（取最近一次学校语言课或预习记录往后顺延 2 页）
 */
export function inferHolidayPreviewTarget(
  sharedState: SharedState,
  todayStr: string
): {
  subject: string;
  bookId: string;
  fromPage: number;
  toPage: number;
} {
  const savedLog = sharedState.daily_missions?.[todayStr]?.blockLogs?.holidayBlock3;
  if (savedLog?.previewBookId && savedLog.previewFromPage) {
    return {
      subject: savedLog.previewSubject || '希腊语 (Γλώσσα)',
      bookId: savedLog.previewBookId,
      fromPage: savedLog.previewFromPage,
      toPage: savedLog.previewToPage || savedLog.previewFromPage + 1,
    };
  }

  const missions = sharedState.daily_missions || {};
  const dates = Object.keys(missions)
    .filter((d) => d < todayStr)
    .sort()
    .reverse();

  for (const d of dates.slice(0, 14)) {
    const m = missions[d];
    // Check last weekday preview first
    for (const pv of m?.blockLogs?.previews || []) {
      if (pv.subject && pv.toPage && (pv.subject.includes('Γλώσσα') || pv.subject.includes('Ιστορία'))) {
        const bkId =
          pv.bookId ||
          getDefaultBookIdForSubject(pv.subject, false, sharedState.textbook_preferences?.selectedBookBySubject) ||
          'g4-glossa-a';
        const meta = getBookById(bkId);
        const maxP = meta?.maxPage || 96;
        const fp = Math.min(maxP, pv.toPage + 1);
        const tp = Math.min(maxP, fp + 1);
        return { subject: pv.subject, bookId: bkId, fromPage: fp, toPage: tp };
      }
    }
    // Check last school lesson
    for (const it of m?.blockLogs?.school?.items || []) {
      if (it.subject && it.toPage && (it.subject.includes('Γλώσσα') || it.subject.includes('Ιστορία'))) {
        const bkId =
          it.bookId ||
          getDefaultBookIdForSubject(it.subject, false, sharedState.textbook_preferences?.selectedBookBySubject) ||
          'g4-glossa-a';
        const meta = getBookById(bkId);
        const maxP = meta?.maxPage || 96;
        const fp = Math.min(maxP, it.toPage + 1);
        const tp = Math.min(maxP, fp + 1);
        return { subject: it.subject, bookId: bkId, fromPage: fp, toPage: tp };
      }
    }
  }

  const fallbackBookId =
    sharedState.textbook_preferences?.selectedBookBySubject?.['希腊语 (Γλώσσα)'] || 'g4-glossa-a';
  return {
    subject: '希腊语 (Γλώσσα)',
    bookId: fallbackBookId,
    fromPage: 25,
    toPage: 26,
  };
}

/**
 * 构建或读取「假日板块三 Step 3：下周新课导读 + 6 道非选择题预习探路题」
 */
export async function loadOrGenerateHolidayPreviewPack(params: {
  sharedState: SharedState;
  bookId: string;
  fromPage: number;
  toPage: number;
  forceRefresh?: boolean;
  onSaveCloudCache?: (nextCloudCache: Record<string, any>) => void;
}): Promise<HolidayPreviewPack> {
  const { sharedState, bookId, fromPage, toPage, forceRefresh = false, onSaveCloudCache } = params;
  const cacheKey = `holiday_preview:v1:${bookId}:${fromPage}-${toPage}`;
  const cloudCache = sharedState.textbook_preferences?.aiAssistCache;

  if (!forceRefresh) {
    const cached = peekTextbookAssistCache<HolidayPreviewPack>(cacheKey, cloudCache);
    if (cached && Array.isArray(cached.questions) && cached.questions.length >= 4) {
      return cached;
    }
  }

  const bookMeta = getBookById(bookId);
  const pagesMap = await loadBookPages(bookId);
  const slice: string[] = [];
  for (let p = fromPage; p <= toPage; p++) {
    if (pagesMap[String(p)]) {
      slice.push(`【第 ${p} 页】\n${pagesMap[String(p)]}`);
    }
  }
  const pageText = slice.join('\n\n');
  if (!pageText.trim()) {
    throw new Error('所选页码暂无课文文本，请调整页码后再试');
  }

  const raw = await callTextbookAssist<{
    storyHook: string;
    keyNewWords: HolidayPreviewPack['keyNewWords'];
    questions: Array<Omit<HolidayPreviewDrillItem, 'id'>>;
  }>(
    cacheKey,
    {
      mode: 'holiday_preview_drills',
      bookTitle: bookMeta?.zhTitle || bookMeta?.shortTitle || bookId,
      pageRange: `第 ${fromPage}${toPage > fromPage ? `–${toPage}` : ''} 页`,
      pageText,
    },
    {
      forceRefresh,
      cloudCache,
      onSaveCloudCache,
    }
  );

  return {
    bookId,
    fromPage,
    toPage,
    storyHook: raw.storyHook || '',
    keyNewWords: Array.isArray(raw.keyNewWords) ? raw.keyNewWords : [],
    questions: (raw.questions || []).slice(0, 6).map((q, i) => ({
      ...q,
      accept: Array.isArray(q.accept) ? q.accept : [],
      id: `pvq_${i + 1}`,
    })),
  };
}

export interface SemanticJudgeResult {
  equivalent: boolean;
  reasonZh: string;
}

/** AI 没回应（断网 / 超时 / 服务故障）≠ 答错：调用方必须用这句话请孩子再交一次，不计错、不亮答案 */
export const AI_NO_RESPONSE_MSG =
  '老师（AI）刚才没回应，这次不算错！请再交一次；如果还是没反应，先点「跳过」，一会儿再回来做。';
/** 英语写句页没有「跳过」按钮，要指到页面上真有的那个 */
export const AI_NO_RESPONSE_WRITE_MSG =
  '老师（AI）刚才没回应，这次不算错！请再交一次；还是没反应，就点「先存下这句，往下做」。';

const semanticJudgeLocalCache = new Map<string, SemanticJudgeResult>();

/**
 * 希译中 / 中译希轻量 AI 语义等价判卷（复用 /api/translate mode=semantic_judge，与主练习区统一标准）：
 * - 放行真实同义表达（如 σε άριστη κατάσταση：极好的状态 ≈ 处于极佳状态）
 * - 严格拦住不同概念（如 κόμικς：动画 ≠ 漫画）
 */
export async function judgeSemanticTranslationOnline(params: {
  direction: 'gr_to_zh' | 'zh_to_gr';
  sourceText: string;
  expectedTarget: string;
  studentAnswer: string;
}): Promise<SemanticJudgeResult | null> {
  const sourceText = String(params.sourceText || '').trim();
  const expectedTarget = String(params.expectedTarget || '').trim();
  const studentAnswer = String(params.studentAnswer || '').trim();
  if (!sourceText || !expectedTarget || !studentAnswer) return null;

  const cacheKey = `${params.direction}|${sourceText}|${expectedTarget}|${studentAnswer}`;
  const cached = semanticJudgeLocalCache.get(cacheKey);
  if (cached) return cached;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const resp = await familyFetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'semantic_judge',
        direction: params.direction,
        sourceText,
        expectedTarget,
        studentAnswer,
      }),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || typeof json?.equivalent !== 'boolean') return null;
    if (json.usage) {
      recordGeminiTokenUsage(json.usage);
    }
    const out: SemanticJudgeResult = {
      equivalent: Boolean(json.equivalent),
      reasonZh: String(json.reasonZh || '').trim(),
    };
    semanticJudgeLocalCache.set(cacheKey, out);
    return out;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

/**
 * 开放式希腊语造句 / 阅读与历史希腊语答句在线智能批改（Flash-Lite 极速宽容模式）
 */
export async function gradeGreekAnswerOnline(params: {
  contextText: string;
  questionEl: string;
  questionZh?: string;
  expectedEl: string;
  studentAnswer: string;
}): Promise<OnlineGreekGradeResult | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const resp = await familyFetch('/api/textbook-assist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'grade_greek_answer',
        contextText: params.contextText,
        questionEl: params.questionEl,
        questionZh: params.questionZh || '',
        expectedEl: params.expectedEl,
        studentAnswer: params.studentAnswer,
      }),
      signal: ctrl.signal,
    });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || !json?.data) return null;
    if (json.usage) {
      recordGeminiTokenUsage(json.usage);
    }
    return json.data as OnlineGreekGradeResult;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 批改他自己写的一句英语。没回应就返回 null */
export async function gradeEnglishSentenceOnline(params: {
  questionEn: string;
  questionZh: string;
  mustZh: string;
  sample: string;
  studentAnswer: string;
}): Promise<{ isAcceptable: boolean; feedbackZh: string; polishedEn: string } | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const resp = await familyFetch('/api/textbook-assist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'grade_english_sentence', ...params }),
      signal: ctrl.signal,
    });
    const json = await resp.json().catch(() => ({}));
    if (json?.usage) recordGeminiTokenUsage(json.usage);
    if (!resp.ok || typeof json?.data?.isAcceptable !== 'boolean') return null;
    return {
      isAcceptable: json.data.isAcceptable,
      feedbackZh: String(json.data.feedbackZh || '').trim(),
      polishedEn: String(json.data.polishedEn || '').trim(),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 新题又做错时，请 Gemini 针对他的错答案换个讲法。没回应就返回 null，界面只用题库讲解 */
export async function explainMistakeOnline(params: {
  questionEl: string;
  questionZh: string;
  expected: string;
  studentAnswer: string;
  explanationZh: string;
}): Promise<{ whyWrongZh: string; newWayZh: string } | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const resp = await familyFetch('/api/textbook-assist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'explain_mistake', ...params }),
      signal: ctrl.signal,
    });
    const json = await resp.json().catch(() => ({}));
    const whyWrongZh = String(json?.data?.whyWrongZh || '').trim();
    const newWayZh = String(json?.data?.newWayZh || '').trim();
    if (json?.usage) recordGeminiTokenUsage(json.usage);
    if (!resp.ok || newWayZh.length < 8 || newWayZh.length > 400 || whyWrongZh.length > 200) return null;
    return { whyWrongZh, newWayZh };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 构造符合全站规范的「🚩 一键报错」条目（严守 AGENTS.md Rule B：只上报到家长后台队列，绝不直接泄露答案！）
 */
export function buildHolidayFeedbackEntry(params: {
  questionId: string;
  greek: string;
  expected: string;
  userTyped: string;
  note?: string;
}) {
  return {
    id: `fb_hol_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    questionId: params.questionId,
    greek: params.greek,
    expected: params.expected,
    userTyped: params.userTyped || '（假日模块上报）',
    date: getTodayStr(),
    status: 'pending' as const,
    reason: 'other' as const,
    note: params.note || '假日板块题目报错',
    v: APP_VERSION,
  };
}
