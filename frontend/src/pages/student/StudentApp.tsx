import { familyFetch } from '../../lib/familyAuth';
import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { 
  Play, 
  BrainCircuit, 
  ChevronRight,
  ChevronDown,
  Calendar,
  Sparkles,
  Trophy,
  CheckCircle,
  HelpCircle,
  Clock,
  ArrowRight,
  ChevronLeft,
  BookOpen,
  Award,
  Layers,
  Check,
  X,
  Volume2,
  Settings
} from 'lucide-react';

import staticVocabData from '../../data/vocabulary.json';
import vocabV2Data from '../../data/vocabulary_v2.json';
import sentencesData from '../../data/sentences.json';
import glossaryV2 from '../../data/glossary_v2.json';
import bSyllabus from '../../data/b_syllabus.json';
import properNameBlocklist from '../../data/proper_name_blocklist.json';
import zhAcceptData from '../../data/zh_accept.json';
import {
  type PageMark, type V2Word,
  resolveActivationByPage, getPageDate, getBookFrontier, GLOSSARY_RANGE, LOCKED as PAGE_LOCKED
} from '../../lib/pageProgress';
import {
  type ReviewUnit, type UnitBand,
  buildReviewUnits, pickDailyReviewUnits, isUnitDue, daysBetween, EBBINGHAUS_DAYS,
} from '../../lib/reviewUnits';
import { builtinPageDate, hasBuiltinCalendar, BOOK_WINDOW } from '../../lib/studyCalendar';
import examQuestionsData from '../../data/exam_questions.json';
import microReadingWarmupData from '../../data/micro_reading_warmup.json';
import { remedyLogFields, upsertTutorItem } from '../../lib/remedy';
import { ModelGymnasiumExamPanel } from '../../components/ModelGymnasiumExamPanel';
const DailyReadingModule = React.lazy(() => import('../../components/DailyReadingModule'));
import { LiveAccuracyBar } from '../../components/LiveAccuracyBar';
import { hasRealExampleTranslation, pickTfDistractor } from '../../lib/exerciseGuards';
import { AI_NO_RESPONSE_MSG } from '../../lib/holidayService';
import localAlternatives from '../../data/alternative_translations.json';
import unitKnowledgeData from '../../data/unit_knowledge_drills.json';
import { pickGraduatedReviewQuestions } from '../../lib/tieredGraduationEngine';
import type { StaticWorkbookQuestion } from '../../lib/staticWorkbookBankLoader';
import { dispatchTimerGuardCheck } from '../../lib/timerExerciseGuard';
import dailyReadingsIndex from '../../data/daily_readings_index.json';
import { isCoreModuleDone, readingsLeft, thirdModule, type DailyReadingState } from '../../lib/dailyReading';
import { getWeeklyNoteUnit } from '../../lib/dailyMissionHelpers';
import {
  WORD_MODULE_RANK,
  applyBackflowResult,
  assignDrillIds,
  selectDueBackflow,
  selectGrammarRetryKeys,
} from '../../lib/practiceScheduling';
import { computeNextSrs, getFullScoreComboInfo, normalizeGreekKey } from '../../lib/dailyMissionHelpers';
import bGrammarDrills from '../../data/b_grammar_drills.json';
import schoolGlossaGrammarDrills from '../../data/school_glossa_grammar_drills.json';
import a1UnitMap from '../../data/a1_unit_map.json';
import {
  subscribeToSharedState,
  saveSharedState,
  saveUserFeedbackReliable,
  stageAnswerLogEntry,
  appendCustomVocabSafe,
  getInitialLocalState,
  getCurrentSharedState,
  settleDailyXpRewardsAtomic,
  getLocalPracticeProgress,
  savePracticeModuleProgress,
  clearPracticeModuleProgress,
  flushPendingPracticeProgress,
  recordLocalCompletedModule,
  type DbConnectionStatus,
  type GoldSaintSanctuaryState,
  type PracticeModuleProgress,
  type DailyPracticeProgressMap,
  type ModelGymSessionProgress,
} from '../../dbService';
import { isRealTypedAnswer } from '../../lib/feedbackSync';
import {
  containsGreekLetter,
  evaluateSpellingAttempt,
  inferGreekGrammarBadge,
  type LetterCheckCell,
} from '../../lib/spellingEngine';
import { APP_VERSION, LONG_AWAY_MS, reloadToBuild, watchForNewVersion } from '../../lib/autoUpdate';
import { getScoutLevelInfo } from '../../lib/levelSystem';
import {
  consumeHourglassInSanctuary,
  ensureSanctuaryState,
  GOLD_SAINT_UNLOCK_XP,
} from '../../lib/goldSaintSanctuary';
import { LevelRulesModal } from '../../components/LevelRulesModal';

const speakGreek = (text: string) => {
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
    // Strip punctuation or clean it slightly if needed, but speechSynthesis handles it fine.
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'el-GR';
    
    // Find Greek voice
    const voices = window.speechSynthesis.getVoices();
    const greekVoice = voices.find(v => v.lang.includes('el-GR') || v.lang.includes('el_GR'));
    if (greekVoice) {
      utterance.voice = greekVoice;
    }
    window.speechSynthesis.speak(utterance);
  } else {
    alert('您的浏览器不支持语音播放。');
  }
};

/** 教材重建产出的真词库 */
const V2_WORDS = ((vocabV2Data as any).entries || []) as V2Word[];
/** 课本真句子填空题（B本来自PDF文字层解码，逐字精确，非OCR） */
const CLOZE_ALL: any[] = ((sentencesData as any).sentences || []);
/** 官方单词表(按字母序), 由家长在后台标「背到第几个」控制解锁 */
const GLOSS_LISTS: Record<string, any[]> = (glossaryV2 as any).lists || {};
/** 后台的进度键 -> glossary_v2.json 里的词表键 */
const GLOSS_KEY: Record<string, string> = { 'glossary-a1': 'A1', 'glossary-a2': 'A2', 'glossary-b1': 'B1' };

/** B 本教学大纲(单元号 / 页码区间 / 标题 / 中文主题 / 语法点), 与家长端同一份数据 */
const B_SYLLABUS: any[] = (bSyllabus as any).units || [];

/**
 * 一个复习单位在界面上怎么称呼。
 *
 * 家长定的口径: 正在学的那个单元报页码, 已经学过的一律只说单元。
 * A1 儿童版两册教材本身没有可靠的单元页码带(OCR 只认出零星几个锚点),
 * 所以如实写「第 X–Y 页」, 不编造单元号。
 */
const describeReviewUnit = (u: ReviewUnit): { tag: string; title: string; sub: string; grammar: string } => {
  const BOOK = u.bookId.toUpperCase();

  // B 本: 用课本目录原印的教学大纲
  if ((BOOK === 'B1' || BOOK === 'B') && u.unitNo) {
    const su = B_SYLLABUS.find((x: any) => x.unit === u.unitNo);
    const learning = u.kind === 'current';
    const theme = su ? (su.theme_zh || su.title) : '';
    const gram = su && Array.isArray(su.grammar) && su.grammar.length
      ? su.grammar.map((g: any) => g.zh || g.greek).filter(Boolean).join('；')
      : (su && su.is_review
          ? '这是复习单元，课本本身没有新语法点，重点是把前面几个单元的内容合起来练。'
          : getUnitGrammarPoints('B', 39 + u.unitNo));
    return {
      tag: `B U${u.unitNo}`,
      title: learning && u.pages
        ? `第 ${u.unitNo} 单元 · ${theme}（正在学，已上到第 ${u.pages[1]} 页）`
        : `第 ${u.unitNo} 单元 · ${theme}`,
      sub: su ? su.title : '',
      grammar: gram,
    };
  }

  // A2: 词库里已带真实单元号 31–36, 对应课本第 1–6 单元
  if (BOOK === 'A2' && u.unitNo) {
    const full = getUnitChineseName('A2', u.unitNo);
    const m = full.match(/^(.*?)\s*\((.*?)\)\s*$/);
    return {
      tag: `A2 U${u.unitNo - 30}`,
      title: m ? m[1].trim() : full.trim(),
      sub: m ? m[2].trim() : '',
      grammar: getUnitGrammarPoints('A2', u.unitNo),
    };
  }

  // A1 第一分册: 课本自己的 15 个单元。主题名已逐单元用词库内容核对过
  // (U1 人名/你好、U4 课桌/学生、U7 奶奶/父母、U8 眼睛/头发、U9 宝藏/骑士、
  //  U12 书桌/椅子、U13 邮局/银行、U15 小丑/气球 —— 都对得上)
  if (BOOK === 'A1-A' && u.kind === 'unit' && u.unitNo) {
    const full = getUnitChineseName('A1-A', u.unitNo);
    const m = full.match(/^(.*?)\s*\((.*?)\)\s*$/);
    return {
      tag: `A1-A U${u.unitNo}`,
      title: `第 ${u.unitNo} 单元 · ${m ? m[1].trim() : full.trim()}`,
      sub: u.pages ? `A1 第一分册 · 课本第 ${u.pages[0]}–${u.pages[1]} 页` : '',
      grammar: getUnitGrammarPoints('A1-A', u.unitNo),
    };
  }

  // A1 第二分册: 课本实际是第 16–33 单元, 而应用里那份单元名只列到 30,
  // 且主题与实际页码内容对不上(应用说 U24 是「大自然动植物」, 那几页实际在讲天气)。
  // 所以只报真实单元号和页码, 不套用那份对不上的主题名 —— 宁可少说, 不说错。
  if (BOOK === 'A1-B' && u.kind === 'unit' && u.unitNo) {
    return {
      tag: `A1-B U${u.unitNo}`,
      title: `第 ${u.unitNo} 单元`,
      sub: u.pages ? `A1 第二分册 · 课本第 ${u.pages[0]}–${u.pages[1]} 页` : '',
      grammar: '这一单元按课本页码复习词汇。这本教材的单元主题名尚未逐单元核对，先不标，避免标错。',
    };
  }

  // A1 儿童版(以及任何只有页码的书): 按页码区块, 如实写页码
  if (u.kind === 'block' && u.pages) {
    const name = BOOK === 'A1-A' ? 'A1 第一分册' : BOOK === 'A1-B' ? 'A1 第二分册' : BOOK;
    if (BOOK === 'A1-A' && u.unitNo === null && u.pages[0] <= 12) {
      return {
        tag: 'A1-A 字母表',
        title: `字母表教学区 · 课本第 ${u.pages[0]}–${u.pages[1]} 页`,
        sub: 'A1 第一分册 · 第 1 单元之前的部分',
        grammar: '这一段是希腊语字母的认读与书写，课本在正式分单元之前先教完 24 个字母。',
      };
    }
    return {
      tag: `${BOOK} p${u.pages[0]}–${u.pages[1]}`,
      title: `课本第 ${u.pages[0]}–${u.pages[1]} 页`,
      sub: `${name} · 词汇复习`,
      grammar: '这一段是按课本页码复习词汇。儿童版 A1 没有按单元编排的语法专题，重点是把这些页上的词认熟、拼对。',
    };
  }

  // 自定义生词 / 私教课堂笔记 / 历史故事词汇（按周归拢批次）
  if (u.key.includes('#w#') || ['今日生词笔记', '笔记', '历史故事词汇', '学习笔记'].includes(BOOK)) {
    const shortDate = u.studyDate ? u.studyDate.slice(5) : '';
    if (BOOK === '今日生词笔记') {
      return {
        tag: `自录生词 ${shortDate}`,
        title: `日常自录生词（${u.studyDate} 批次）`,
        sub: `共 ${u.wordIds.length} 个词 · 按艾宾浩斯遗忘曲线滚动回访`,
        grammar: '这一批是你日常在课业与阅读中主动查录的生词，按 0/1/2/4/7/15/30/60/90 天节奏反复巩固。',
      };
    }
    if (BOOK === '历史故事词汇') {
      return {
        tag: `历史词 ${shortDate}`,
        title: `希腊历史故事核心词（${u.studyDate} 批次）`,
        sub: `共 ${u.wordIds.length} 个词 · 听说读写联动巩固`,
        grammar: '出自已收听的希腊历史故事馆课程核心词与习语，按遗忘曲线定期唤醒记忆。',
      };
    }
    return {
      tag: `课堂笔记 ${shortDate}`,
      title: `私教课堂笔记（${u.studyDate} 批次）`,
      sub: `共 ${u.wordIds.length} 个词 · 按艾宾浩斯遗忘曲线滚动回访`,
      grammar: '出自私教课手写课堂笔记生词，按遗忘曲线节奏定期穿插进各题型复习。',
    };
  }

  // 兜底: 还在用旧的「按单元解锁」的书
  const full = getUnitChineseName(BOOK, u.unitNo || 0);
  const m = full.match(/^(.*?)\s*\((.*?)\)\s*$/);
  return {
    tag: `${BOOK} U${u.unitNo ?? '?'}`,
    title: m ? m[1].trim() : full.trim(),
    sub: m ? m[2].trim() : '',
    grammar: getUnitGrammarPoints(BOOK, u.unitNo || 0),
  };
};

/** 按页解锁的词, 用「1000+页码」当合成单元号, 显示为「课本第 N 页」 */
export const PAGE_UNIT_BASE = 1000;

/** A1 两册的真实单元页码带, 由 scripts/ocr/build_a1_unit_map.py 从课本文本还原 */
const A1_UNIT_BANDS: Record<string, UnitBand[]> = ((a1UnitMap as any).books || {}) as any;
const v2ToWord = (w: V2Word): any => ({
  id: 100000 + w.id,
  book_id: w.book_id,
  // 单元号只在「旧的按单元解锁」体系里有意义(A2 = 31-36)。
  // B本虽然有真实单元号 1-20, 但这里不能用: 一来家长是按页码记进度的,
  // 二来 1-20 会和 A1-A 的单元号撞车 —— 撞上就会走进
  // getUnitStudyDate 里「单元<=30 按 A1 默认课表自动解锁」那条分支,
  // 结果是 B 本 967 个词不受家长控制、自己全放出来。
  // 所以 b1 一律用「1000+页码」的合成单元号, 走课堂进度那条路。
  unit: (w.unit != null && w.book_id !== 'b1') ? w.unit : PAGE_UNIT_BASE + w.page_number,
  page_number: w.page_number,
  word_greek: w.headword,
  word_chinese: w.word_chinese,
  pronunciation: w.pronunciation,
  example_greek: null,
  example_chinese: null,
});

const getUnitChineseName = (bookId: string, unitNum: number): string => {
  if (unitNum >= PAGE_UNIT_BASE) return `课本第 ${unitNum - PAGE_UNIT_BASE} 页`;
  const bookKey = bookId.toUpperCase();
  const unitNames: Record<string, Record<number, string>> = {
    "A1-A": {
      1: "问候与自我介绍 (Γεια σας)",
      2: "数字、国家与国籍 (Από πού είσαι;)",
      3: "日常活动与常见动词 (Τι κάνεις;)",
      4: "学校课堂与文具物品 (Στο σχολείο)",
      5: "星期时间与课程表 (Το πρόγραμμά μου)",
      6: "玩具、游戏与玩耍 (Παιχνίδια)",
      7: "家庭成员与亲属 (Η οικογένειά μου)",
      8: "颜色服装与外貌描述 (Χρώματα 和 ρούχα)",
      9: "动物王国与童话故事 (Ζώα 和 παραμύθια)",
      10: "日常作息与时间表达 (Η ώρα)",
      11: "房子房间与布局描述 (Το σπίτι μου)",
      12: "家具陈设与空间方位 (Έπιπλα)",
      13: "城市生活与公共场所 (Στην πόλη)",
      14: "期中综合复习与练习 (Επανάληψη)",
      15: "马戏团与娱乐表演 (Στο τσίρκο)"
    },
    "A1-B": {
      16: "天气气候与四季变化 (Ο καιρός)",
      17: "饮食习惯、食物与饮料 (Φαγητό)",
      18: "日常服装与穿戴搭配 (Ρούχα)",
      19: "身体部位与健康医疗 (Υγεία)",
      20: "体育运动、游戏与休闲 (Αθλητισμός)",
      21: "旅行度假与交通出行 (Ταξίδια)",
      22: "商场购物、价格与金钱 (Ψώνια)",
      23: "各行各业与职业工作 (Επαγγέλματα)",
      24: "大自然、动植物与环境 (Φύση)",
      25: "节日庆典与美好祝愿 (Γιορτές)",
      26: "饮食与健康生活 (Διατροφή)",
      27: "闲暇时光与兴趣爱好 (Ελεύθερος χρόνος)",
      28: "日常生活与社区服务 (Υπηρεσίες)",
      29: "朋友社交与人际交往 (Φίλοι)",
      30: "A1阶段终期复习总结 (Επανάληψη)"
    },
    "A2": {
      31: "Ενότητα 1: 我与他人 (Εγώ και οι άλλοι)",
      32: "Ενότητα 2: 广告时间 (Ώρα για διαφημίσεις)",
      33: "Ενότητα 3: 阳光明媚！我们去散步吗？ (Έχει λιακάδα! Πάμε μια βόλτα;)",
      34: "复习时间：1-3单元复习 (Ώρα για επανάληψη: Ενότητες 1-3)",
      35: "Ενότητα 4: 节日快乐！ (Χρόνια πολλά!)",
      36: "Ενότητα 5: 健康第一！ (Υγεία πάνω από όλα!)",
      37: "Ενότητα 6: 读书与学习！ (Γράμματα σπουδάσματα!)",
      38: "复习时间：4-6单元复习 (Ώρα για επανάληψη: Ενότητες 4-6)",
      39: "水平测试：A2级真题演练 (Εξετάσεις Ελληνομάθειας)"
    },
    "B1": {
      40: "Ενότητα 1: 请留下您的留言 (Αφήστε το μήνυμά σας)",
      41: "Ενότητα 2: 温馨的家 (Σπίτι μου σπιτάκι μου)",
      42: "Ενότητα 3: 路上太堵了！ (Είχε τέτοια κίνηση!)",
      43: "Ενότητα 4: 太贵了！ (Είναι πανάκριβα!)",
      44: "阶段复习：1-4单元复习与测试 (Πάμε πάλι!: Ενότητες 1-4)",
      45: "Ενότητα 6: 吃好喝好… (Φάγαμε, ήπιαμε…)",
      46: "Ενότητα 7: 记得那时我们整天玩耍… (Θυμάμαι ότι παίζαμε όλη μέρα…)",
      47: "Ενότητα 8: 天有不测风云 (Έχει ο καιρός γυρίσματα)",
      48: "Ενότητα 9: 改变习惯 (Αλλάζουμε συνήθειες)",
      49: "阶段复习：6-9单元复习与测试 (Πάμε πάλι!: Ενότητες 6-9)",
      50: "Ενότητα 11: 我们去度假吗？ (Πάμε διακοπές;)",
      51: "Ενότητα 12: 马路上的意外 (Ένα ατύχημα στους δρόμους)",
      52: "Ενότητα 13: 请稍等半分钟 (Περιμένετε μισό λεπτό, παρακαλώ)",
      53: "Ενότητα 14: 今天我们庆祝 (Σήμερα γιορτάζουμε)",
      54: "阶段复习：11-14单元复习与测试 (Πάμε πάλι!: Ενότητες 11-14)",
      55: "Ενότητα 16: 我经常看你们的频道 (Παρακολουθώ συχνά το κανάλι σας)",
      56: "Ενότητα 17: 孩子，好好学文化 (Μάθε, παιδί μου, γράμματα)",
      57: "Ενότητα 18: 辛勤工作… (Δουλεύω σαν σκυλί…)",
      58: "Ενότητα 19: 非常具有文化气息 (Είναι πολύ της κουλτούρας)",
      59: "期末综合：B阶段全真总复习与水平测试 (Πάμε πάλι!: Τελική Επανάληψη)"
    },
    "B": {
      40: "Ενότητα 1: 请留下您的留言 (Αφήστε το μήνυμά σας)",
      41: "Ενότητα 2: 温馨的家 (Σπίτι μου σπιτάκι μου)",
      42: "Ενότητα 3: 路上太堵了！ (Είχε τέτοια κίνηση!)",
      43: "Ενότητα 4: 太贵了！ (Είναι πανάκριβα!)",
      44: "阶段复习：1-4单元复习与测试 (Πάμε πάλι!: Ενότητες 1-4)",
      45: "Ενότητα 6: 吃好喝好… (Φάγαμε, ήπιαμε…)",
      46: "Ενότητα 7: 记得那时我们整天玩耍… (Θυμάμαι ότι παίζαμε όλη μέρα…)",
      47: "Ενότητα 8: 天有不测风云 (Έχει ο καιρός γυρίσματα)",
      48: "Ενότητα 9: 改变习惯 (Αλλάζουμε συνήθειες)",
      49: "阶段复习：6-9单元复习与测试 (Πάμε πάλι!: Ενότητες 6-9)",
      50: "Ενότητα 11: 我们去度假吗？ (Πάμε διακοπές;)",
      51: "Ενότητα 12: 马路上的意外 (Ένα ατύχημα στους δρόμους)",
      52: "Ενότητα 13: 请稍等半分钟 (Περιμένετε μισό λεπτό, παρακαλώ)",
      53: "Ενότητα 14: 今天我们庆祝 (Σήμερα γιορτάζουμε)",
      54: "阶段复习：11-14单元复习与测试 (Πάμε πάλι!: Ενότητες 11-14)",
      55: "Ενότητα 16: 我经常看你们的频道 (Παρακολουθώ συχνά το κανάλι σας)",
      56: "Ενότητα 17: 孩子，好好学文化 (Μάθε, παιδί μου, γράμματα)",
      57: "Ενότητα 18: 辛勤工作… (Δουλεύω σαν σκυλί…)",
      58: "Ενότητα 19: 非常具有文化气息 (Είναι πολύ της κουλτούρας)",
      59: "期末综合：B阶段全真总复习与水平测试 (Πάμε πάλι!: Τελική Επανάληψη)"
    }
  };

  return unitNames[bookKey]?.[unitNum] || "新学期课文";
};

const getUnitGrammarPoints = (bookId: string, unitNum: number): string => {
  const bookKey = bookId.toUpperCase();
    const grammarData: Record<string, Record<number, string>> = {
    "A1-A": {
      1: "希腊语字母表 (Α-Ω)、发音规则、基本问候语、自我介绍。语法：动词 είμαι (是) 单数一二人称变化（阳性/阴性/中性称呼区别，如 Γεια σου/σας）。",
      2: "数字 1-10、国家与国籍。语法：定冠词 (ο, η, το) 引入、动词 είμαι 复数人称变化，国家/国籍名词首字母大写规律。",
      3: "日常活动与常见动作。语法：主动语态第一类规则动词现在时单复数变化 (Group A: κάνω, διαβάζω 等词尾 -ω, -εις, -ει, -ουμε, -ετε, -ουν)、人称代词主格。",
      4: "学校教室物品与学习用品。语法：名词的主格单数变化（阳性 -ος / 阴性 -α / 中性 -ο）及三性区分规律，主格冠词的使用。",
      5: "星期表达、基本时间表达。语法：时间介词 στις 的用法、数字 11-20，日常问路与简单方位指示。",
      6: "玩具与游戏表达。语法：物主代词（μου, σου等）、名词的主格复数变化形式（阳性 -ος 变 -οι，阴性 -α 变 -ες，中性 -ο 变 -α）。",
      7: "家庭成员名称、童话角色（如小红帽 Κοκκινοσκουφίτσα）。语法：名词的所有格（属格）表达所有权，形容词与名词的配合规则。",
      8: "服装与颜色描述、基本外貌特征。语法：形容词的性数格一致性（阳性 -ος, 阴性 -η, 中性 -ο），修饰名词时的词尾变化。",
      9: "动物王国与童话。语法：阴性名词的定冠词与变格，阳性、阴性与中性名词复数主格的全面变化规则。",
      10: "日常生活作息、一日三餐。语法：简单现在时动词综合应用、形容词修饰中性名词（如Το αρκουδάκι είναι μικρό）、时间介词规律。",
      11: "房子布局与房间名称。语法：方位介词与处所介词的缩合使用（如 στο, στη, στο复数形式）、形容词阴阳中三性变化。",
      12: "家具陈设、空间方位关系。语法：空间位置介词短语（πάνω σε 在...上, κάτω από 在...下, μέσα σε 在...里, έξω από 在...外）。",
      13: "城市公共场所与方向。语法：宾格冠词与名词宾格单数变化引入，\"πιο... από...\" (比...更...) 比较结构。",
      14: "游乐场活动与动作状态。语法：与游乐场相关的动词变位（如 τρέχω 跑），现在时动词人称词尾与主格/宾格对比。",
      15: "马戏团与娱乐表演。语法：方向介词、基本处所副词、数量词单复数变化（如 ένα εισιτήριο - δύο εισιτήρια）、询问句式（Τι κάνει...）。"
    },
    "A1-B": {
      16: "天气气候与四季变化 (Ο καιρός)。语法：无人称天气动词（βρέχει, χιονίζει）与动词现在时单复数变化（如 παίζω / παίζουν, τρέχω / τρέχουν）。",
      17: "饮食习惯、食物与饮料分类。语法：动词现在时陈述式变位（如 παίζω 的整套变位：-ω, -εις, -ει, -ουμε, -ετε, -ουν），冠词宾格的复数变化。",
      18: "日常服装与穿戴。语法：过去时态的叙述（如 αγόρασα, πήγα, είδα），形容词宾格单复数变化规则与名词修饰。",
      19: "身体部位名称、常见病症与健康状况。语法：疑问代词用法（Τι 问物, Ποιος/Ποια 问人），表达痛觉与身体不适的常用句型（πονάει/πονούν ... μου）。",
      20: "体育运动项目。语法：表达偏好与爱好的动词句型（μου αρέσει / μου αρέσουν）、动词 πηγαίνω (去) 的现在时变位。",
      21: "旅行度假与交通工具。语法：第一人称单数动词变位（如 φοράω, τρέχω, πηγαίνω），介词 με（乘/用）与交通工具的结合。",
      22: "商场购物、健康医疗。语法：表示发烧、血压等医学常用表达（πυρετός, πίεση），名词和形容词在特定语境下的搭配。",
      23: "各行各业与职业工作。语法：将来时 (Μέλλοντας) 的表达方式（结构：θα + 动词现在时变位，如 θα μαγειρέψω），职业名词性尾转换规律。",
      24: "大自然、疑问词提问。语法：疑问词提问句型转换，人称代词的格变化（如 为我/εμένα），中性名词复数修饰形容词规律。",
      25: "节日庆典与美好祝愿。语法：名词的定冠词与单复数（区分阳性 O 和阴性 H），简单将来时表达将要发生的动作。",
      26: "健康饮食建议与语法。语法：动词的“简单过去时”（Aorist）词形变化（如不规则动词 τρώω -> έφαγα），名词复数词尾变化规律（-ο 变 -α, -α 变 -ες）。",
      27: "闲暇活动与兴趣。语法：动词过去时态（完成过去时如 βρήκα 对比未完成过去时如 έψαχνα），地点疑问词 Πού 与介词 Με τι（用什么）用法。",
      28: "公共服务与求助。语法：第一/二变位法动词现在时陈述式变位（如 παίζω 与 τρώω 的变位对比），动词的祈使语气引入。",
      29: "人际交往与朋友相处。语法：动词现在时陈述式与人称搭配，人称代词的弱读宾格形式（με, σε, τον, την, το 等直接宾语代词）。",
      30: "A1终期语法复习。语法：第一变位法动词现在时陈述式变位（如 παίζω 等人称词尾），定冠词与名词的搭配，时态与格系统的全面复习。"
    },
    "A2": {
      31: "希腊语A2核心语法。语法：动词单复数人称词尾变化，定冠词与名词的性一致性配合，关系代词 \"που\" 和 \"ο οποίος\" 的用法。",
      32: "名词词尾与动词变化。语法：名词词尾变化规律（阳性 -ος, 阴性 -η），动词变位练习（包括现在时、将来时和不定过去时）。",
      33: "职业与日常交际语法。语法：区分阳性(ο)、阴性(η)和中性(το)定冠词，动词词尾随人称的变化，称呼与礼貌用语。",
      34: "礼貌用语与疑问句。语法：条件式礼貌表达 \"Θα ήθελα\" (I would like) 的用法，疑问与请求时的礼貌句型。",
      35: "虚词 να 与间接引语。语法：虚词 \"να\" 的用法（用于表示意愿、目的或命令的从句中），不变化名词与间接引语基本规则。",
      36: "面部特征与词汇语法。语法：中性名词的性数变化（如 το πρόσωπο 脸），简单虚拟式与简单命令式的肯定与否定形式。",
      37: "表示地点的介词。语法：表示地点的介词 \"σε\" 的缩合与用法规律（如 θα πάω στην Αθήνα, θα μείνω σε μια φίλη），基本疑问句与日常活动复习。",
      38: "A2阶段4-6单元复习。语法：名词格变化、动词时态（现在/过去/将来）和虚拟式的综合回顾与场景对话。",
      39: "A2级别水平测试模拟。语法：听力与阅读场景中的长难句句法结构解析，各时态与语气的综合考核，复习备考语法点汇总。"
    },
    "B1": {
      40: "人称代词直接与间接宾语弱读形式（Αδύνατοι τύποι προσωπικών αντωνυμιών）、电话通讯用语与留言机表达、阴性名词所有格（-ος / -ου）。",
      41: "物主代词与形容词变化（δικός μου / δική μου）、房屋设施与租赁日常生活表达、疑问代词（ποιανού / τίνος）。",
      42: "城市交通与公共出行表达、方位介词与方向指示、指示代词（τέτοιος / τόσος）与方位副词。",
      43: "形容词比较级与最高级（πανάκριβος, πιο... από, ο καλύτερος）、商场购物议价与退换货流程用语。",
      44: "1-4单元阶段综合复习与自测、动词过去时与形容词比较级综合考核演练。",
      45: "动词不定过去时（Αόριστος）主动语态第一/二类规则与不规则变位、餐厅点餐与就餐文化。",
      46: "动词未完成过去时（Παρατατικός）变位与用法、过去持续动作叙述与童年回忆表达。",
      47: "条件状语从句（Υποθετικές προτάσεις - Τύπος Α: Αν + Ενεστώτας/Αόριστος）、气候与地理环境描述。",
      48: "简单祈使语气（Προστακτική Αορίστου）与否定祈使语气（Μη + Υποτακτική）、健康建议与生活习惯管理。",
      49: "6-9单元阶段综合复习与自测、过去时态（Αόριστος vs Παρατατικός）与祈使语气专项考核演练。",
      50: "简单将来时（Στιγμιαίος Μέλλοντας）与持续将来时对比、度假旅行规划与酒店住宿预订。",
      51: "动词被动语态现在时（Ενεστώτας Παθητικής Φωνής - ρήματα σε -ομαι）、紧急医疗求助与健康状况描述。",
      52: "被动语态简单祈使语气（Προστακτική Παθητικής Φωνής）、公共行政办事与官方申请表格填写。",
      53: "关系代词（Αναφορικές αντωνυμίες - που / ο οποίος）与关系从句、希腊传统节日庆典与民俗风情。",
      54: "11-14单元阶段综合复习与自测、被动语态与关系从句综合考核演练。",
      55: "异相动词（Αποθετικά ρήματα - θυμάμαι, κοιμάμαι, φοβάμαι）、大众传媒、新闻资讯与社会评论。",
      56: "名词呼格（Κλητική πτώση）、动词被动语态不定过去时（Αόριστος Παθητικής Φωνής）、希腊教育体系与求学。",
      57: "现在完成时（Παρακείμενος - έχω + απαρέμφατο）、职场求职、个人履历（CV）与工作面试表达。",
      58: "过去完成时（Υπερσυντέλικος）、将来完成时（Συντελεσμένος Μέλλοντας）、时间状语从句与艺术文化鉴赏。",
      59: "B阶段期末综合总复习与全真水平测试、听说读写四项核心技能全方位考核。"
    },
    "B": {
      40: "人称代词直接与间接宾语弱读形式（Αδύνατοι τύποι προσωπικών αντωνυμιών）、电话通讯用语与留言机表达、阴性名词所有格（-ος / -ου）。",
      41: "物主代词与形容词变化（δικός μου / δική μου）、房屋设施与租赁日常生活表达、疑问代词（ποιανού / τίνος）。",
      42: "城市交通与公共出行表达、方位介词与方向指示、指示代词（τέτοιος / τόσος）与方位副词。",
      43: "形容词比较级与最高级（πανάκριβος, πιο... από, ο καλύτερος）、商场购物议价与退换货流程用语。",
      44: "1-4单元阶段综合复习与自测、动词过去时与形容词比较级综合考核演练。",
      45: "动词不定过去时（Αόριστος）主动语态第一/二类规则与不规则变位、餐厅点餐与就餐文化。",
      46: "动词未完成过去时（Παρατατικός）变位与用法、过去持续动作叙述与童年回忆表达。",
      47: "条件状语从句（Υποθετικές προτάσεις - Τύπος Α: Αν + Ενεστώτας/Αόριστος）、气候与地理环境描述。",
      48: "简单祈使语气（Προστακτική Αορίστου）与否定祈使语气（Μη + Υποτακτική）、健康建议与生活习惯管理。",
      49: "6-9单元阶段综合复习与自测、过去时态（Αόριστος vs Παρατατικός）与祈使语气专项考核演练。",
      50: "简单将来时（Στιγμιαίος Μέλλοντας）与持续将来时对比、度假旅行规划与酒店住宿预订。",
      51: "动词被动语态现在时（Ενεστώτας Παθητικής Φωνής - ρήματα σε -ομαι）、紧急医疗求助与健康状况描述。",
      52: "被动语态简单祈使语气（Προστακτική Παθητικής Φωνής）、公共行政办事与官方申请表格填写。",
      53: "关系代词（Αναφορικές αντωνυμίες - που / ο οποίος）与关系从句、希腊传统节日庆典与民俗风情。",
      54: "11-14单元阶段综合复习与自测、被动语态与关系从句综合考核演练。",
      55: "异相动词（Αποθετικά ρήματα - θυμάμαι, κοιμάμαι, φοβάμαι）、大众传媒、新闻资讯与社会评论。",
      56: "名词呼格（Κλητική πτώση）、动词被动语态不定过去时（Αόριστος Παθητικής Φωνής）、希腊教育体系与求学。",
      57: "现在完成时（Παρακείμενος - έχω + απαρέμφατο）、职场求职、个人履历（CV）与工作面试表达。",
      58: "过去完成时（Υπερσυντέλικος）、将来完成时（Συντελεσμένος Μέλλοντας）、时间状语从句与艺术文化鉴赏。",
      59: "B阶段期末综合总复习与全真水平测试、听说读写四项核心技能全方位考核。"
    }
  };

  return grammarData[bookKey]?.[unitNum] || "主要涵盖当前章节语法知识点及课后练习";
};


/** 前几天出过的题, 今天要避开。三天足以满足「至少连续三次不重样」 */
const LOOKBACK_DAYS = 3;

const MATCHING_PER_DAY = 20;
const TF_PER_DAY = 16;
const TRANS_GR_ZH_PER_DAY = 20;
const TRANS_ZH_GR_PER_DAY = 20;

const MODULE_SPECS_CONST: Array<{ key: string; want: number; ok?: (w: any) => boolean }> = [
  { key: 'matching', want: MATCHING_PER_DAY + 4, ok: w => String(w.word_greek || '').length <= 25 },
  { key: 'spelling', want: 24, ok: w => !String(w.word_greek || '').includes(' ') && String(w.word_greek || '').length <= 15 },
  // 2026-12-15 精准减负提质：削减过量老熟词，将日常刷题收拢至 ~30 分钟高密度区间，腾出时间补强希腊语/历史通关
  { key: 'quiz',     want: 16 },
  // 希译中 20 道（含 4 道示范中学微阅读 + 16 道短句/自录词）
  { key: 'grzh',     want: 16 },
  // 中译希 20 道（含 6 道句法/变位写句 + 14 道核心生词产出）
  { key: 'zhgr',     want: 14 },
  { key: 'tf',       want: TF_PER_DAY },
];

/** 日期加减若干天, 返回 YYYY-MM-DD */
const shiftDateStr = (dateStr: string, delta: number): string => {
  const a = dateStr.split('-');
  const d = new Date(parseInt(a[0], 10), parseInt(a[1], 10) - 1, parseInt(a[2], 10));
  d.setDate(d.getDate() + delta);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * 2026-11-10 修复「每天题目顺序一模一样」的根因:
 * 旧写法 `(a.id * 137 + seed) % 9973` 把 `+ seed` 放在乘法外面,
 * 每天 `seed` 加 1 只会让所有题的余数整体平移 +1, 相对大小顺序几乎 100% 不变!
 * 改为 32 位雪崩哈希混合 (id, seed), 确保日期每换一天, 整张题表彻底重新洗牌。
 */
const dailyHash = (id: number, seed: number): number => {
  let h = Math.imul(id ^ 0x9e3779b9, 2654435761) ^ Math.imul(seed ^ 0x85ebca6b, 2246822519);
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
};

/**
 * 判断一个带 note_date 的自定义词在 dateStr 当天是否处于「艾宾浩斯到期或顺延补考」窗口：
 *   - 精确命中 EBBINGHAUS_DAYS = [0, 1, 2, 4, 7, 15, 30, 60, 90]；
 *   - 或前 1–2 天刚命中节点但因当日 50% 新词上限未排上（!avoid.has(w.id)），自动顺延补考，一词不漏。
 */
const getNoteWordEbbinghausRank = (
  w: any, dateStr: string, avoid: Set<number>, boostIds?: Set<number>
): number | null => {
  if (boostIds?.has(w.id)) return 0; // 前几日错题或闪卡「忘了」到期加练最优先
  if (!w?.note_date) return null;
  const d = daysBetween(w.note_date, dateStr);
  if (d < 0) return null;
  if (d === 0) return 1; // 今日新录词
  if (EBBINGHAUS_DAYS.includes(d)) {
    // 第 4 天及以后的节点若近 3 天刚考过（例如顺延考过），不再重复出；第 1、2 天为标准记忆巩固节点
    if (d >= 4 && avoid.has(w.id)) return null;
    return avoid.has(w.id) ? 3 : 2;
  }
  // 顺延补考：前 1–2 天本该到期但当日被 50% 配额截断未考到的词（!avoid.has）
  if (!avoid.has(w.id) && (EBBINGHAUS_DAYS.includes(d - 1) || EBBINGHAUS_DAYS.includes(d - 2))) {
    return 2;
  }
  return null;
};

/**
 * 把当天的词**分配**给各题型, 互不重叠。
 *
 * 2026-11-26 升级：
 *  1. 各模块按真实可用单词槽位（wantOverrides）精确发牌，杜绝下游 quiz/zhgr 截断吞词；
 *  2. 新词/笔记词与错题加练按艾宾浩斯 [0,1,2,4,7,15,30,60,90] 精准触发，且总量封顶为每日总词位的 50%（约 80 题），
 *     超出部分次日自动顺延（!avoid 优先），保证另外 50% 雷打不动留给课本与远期遗忘曲线复习；
 *  3. 常规复习词严格避开近 3 天已做词（`avoid`）。
 */
const partitionModules = (
  deck: any[],
  fallbackPool: any[],
  dateStr: string,
  avoid: Set<number>,
  opts?: {
    wantOverrides?: Partial<Record<string, number>>;
    priorityBoostIds?: Set<number>;
    /** 错词要回到「不低于当初做错的题型」里考，否则永远在判断题里打转、拼写的账销不掉 */
    boostMinRank?: Map<number, number>;
  }
): Record<string, any[]> => {
  const specs = MODULE_SPECS_CONST.map(m => ({
    ...m,
    want: Math.max(0, opts?.wantOverrides?.[m.key] ?? m.want),
  }));
  const res: Record<string, any[]> = {};
  specs.forEach(m => { res[m.key] = []; });

  const parts = dateStr.split('-');
  const y = parseInt(parts[0], 10) || 2026;
  const mo = parseInt(parts[1], 10) || 7;
  const da = parseInt(parts[2], 10) || 5;
  const daySeed = (y * 372 + mo * 31 + da) * 101;
  const dayCount = Math.floor(new Date(y, mo - 1, da).getTime() / 86400000);

  const totalWant = specs.reduce((s, m) => s + m.want, 0);

  // 1. 拆分「优先队列（错题/SRS加练 + 艾宾浩斯到期自定义词 + 顺延未考词）」与「常规课本/单元复习队列」
  const rawPriority: Array<{ w: any; rank: number; diff: number }> = [];
  const rawRegular: any[] = [];
  deck.forEach(w => {
    const r = getNoteWordEbbinghausRank(w, dateStr, avoid, opts?.priorityBoostIds);
    if (r !== null) {
      const diff = w.note_date ? Math.max(0, daysBetween(w.note_date, dateStr)) : 0;
      rawPriority.push({ w, rank: r, diff });
    } else {
      rawRegular.push(w);
    }
  });

  const isPassiveHistory = (w: any) => w?.source === 'history_story' || w?.book_id === '历史故事词汇';
  rawPriority.sort((a, b) => {
    const ha = isPassiveHistory(a.w) ? 1 : 0;
    const hb = isPassiveHistory(b.w) ? 1 : 0;
    if (a.rank !== b.rank) {
      // 孩子亲手录的生词 / 私教笔记词哪怕是 Day 1/2 复习，也优先于自动同步的附属历史词，绝不喧宾夺主
      if (ha !== hb && a.rank <= 3 && b.rank <= 3) return ha - hb;
      return a.rank - b.rank;
    }
    if (ha !== hb) return ha - hb;
    if (a.diff !== b.diff) return a.diff - b.diff;
    return dailyHash(a.w.id, daySeed) - dailyHash(b.w.id, daySeed);
  });

  const dedupPriorityAll = filterDuplicateTranslations(rawPriority.map(x => x.w));
  // 2026-12-15 升级：大幅压缩 60 天+老熟词占比，优先池（新词 + 近期错题 + 遗忘曲线到期词）配额提至 80%，加速把 0–15 天新词消化率从 50% 拉到 80%
  const priorityRatio = dedupPriorityAll.length > 40 ? 0.8 : 0.72;
  const maxPrioritySlots = Math.floor(totalWant * priorityRatio);
  const cappedPriority = dedupPriorityAll.slice(0, maxPrioritySlots);
  const overflowPriority = dedupPriorityAll.slice(maxPrioritySlots);

  const priorityIdSet = new Set<number>(cappedPriority.map(w => w.id));
  const seenZhFromPriority = new Set<string>(cappedPriority.map(w => cleanChinese(w.word_chinese)));
  const seenGrFromPriority = new Set<string>(cappedPriority.map(w => removeGreekAccents(w.word_greek)));

  const regularFiltered = filterDuplicateTranslations(
    rawRegular.filter(w =>
      !priorityIdSet.has(w.id) &&
      !seenZhFromPriority.has(cleanChinese(w.word_chinese)) &&
      !seenGrFromPriority.has(removeGreekAccents(w.word_greek))
    )
  ).sort((a, b) => {
    const ra = avoid.has(a.id) ? 1 : 0, rb = avoid.has(b.id) ? 1 : 0;
    if (ra !== rb) return ra - rb;
    return dailyHash(a.id, daySeed) - dailyHash(b.id, daySeed);
  });

  // 每天轮换「谁先挑」, 避免同一个题型总是吃到最新学的词
  const rot = dayCount % specs.length;
  const order = [...specs.slice(rot), ...specs.slice(0, rot)];

  // 2026-12-15 分龄题型智能分流：
  //  - 0–3 天刚学新词优先分给「认读/选词/判断/连线/希译中」，先认熟意思降低阻力；
  //  - 4–15 天巩固期词优先分给「拼字/中译希」，扎实锤炼拼写与主动产出！
  const RECOGNITION_KEYS = new Set(['matching', 'tf', 'quiz', 'grzh']);
  const PRODUCTION_KEYS = new Set(['spelling', 'zhgr']);

  const assignWord = (w: any) => {
    const cands = order.filter(m => res[m.key].length < m.want && (!m.ok || m.ok(w)));
    if (cands.length === 0) return false;
    const ageDays = w?.note_date ? daysBetween(w.note_date, dateStr) : 999;
    cands.sort((a, b) => {
      const aFill = res[a.key].length / (a.want || 1);
      const bFill = res[b.key].length / (b.want || 1);
      let aBias = 0;
      let bBias = 0;
      if (ageDays >= 0 && ageDays <= 3) {
        aBias = RECOGNITION_KEYS.has(a.key) ? -0.35 : 0.25;
        bBias = RECOGNITION_KEYS.has(b.key) ? -0.35 : 0.25;
      } else if (ageDays >= 4 && ageDays <= 15) {
        aBias = PRODUCTION_KEYS.has(a.key) ? -0.30 : 0.15;
        bBias = PRODUCTION_KEYS.has(b.key) ? -0.30 : 0.15;
      }
      const minRank = opts?.boostMinRank?.get(w.id);
      if (minRank !== undefined) {
        aBias = WORD_MODULE_RANK[a.key] >= minRank ? -1 : 0;
        bBias = WORD_MODULE_RANK[b.key] >= minRank ? -1 : 0;
      }
      return (aFill + aBias) - (bFill + bBias);
    });
    res[cands[0].key].push(w);
    return true;
  };

  // 先放封顶 50% 的优先词，再放 50%+ 的课本与单元复习词
  cappedPriority.forEach(assignWord);
  regularFiltered.forEach(assignWord);

  // 还没填满的, 先从全量已解锁课本词库（避开近 3 天已做词）补齐；实在还不够再用溢出新词兜底
  const used = new Set<number>();
  const usedZh = new Set<string>();
  const usedGr = new Set<string>();
  Object.values(res).forEach(arr => arr.forEach((w: any) => {
    used.add(w.id);
    usedZh.add(cleanChinese(w.word_chinese));
    usedGr.add(removeGreekAccents(w.word_greek));
  }));

  const extra = filterDuplicateTranslations(
    [...fallbackPool.filter(w => !used.has(w.id)), ...overflowPriority.filter(w => !used.has(w.id))]
      .filter(w => !usedZh.has(cleanChinese(w.word_chinese)) && !usedGr.has(removeGreekAccents(w.word_greek)))
  ).sort((a, b) => {
    const ra = avoid.has(a.id) ? 1 : 0, rb = avoid.has(b.id) ? 1 : 0;
    if (ra !== rb) return ra - rb;
    return dailyHash(a.id, daySeed + 7919) - dailyHash(b.id, daySeed + 7919);
  });

  specs.forEach(m => {
    for (const w of extra) {
      if (res[m.key].length >= m.want) break;
      if (used.has(w.id)) continue;
      if (m.ok && !m.ok(w)) continue;
      used.add(w.id);
      res[m.key].push(w);
    }
  });

  return res;
};


/** 选择题里每天掺多少道课本原句填空（2026-12-04 下线已背熟的私教老原句完形，名额全数归还真词库考核） */
const CLOZE_PER_DAY = 0;

/**
 * 某一天该按什么顺序出「课本原句填空」。
 * 纯函数 —— 只依赖日期和进度, 所以可以拿它重算过去几天出过什么, 用来避重复。
 * 今天复习到的 B 单元排最前(和首页的任务分解对得上), 其余按当天种子轮转。
 */
const orderClozeForDay = (
  all: any[], marks: PageMark[], unitStudyDates: Record<string, string>,
  dateStr: string, units: ReviewUnit[], disabledDrills: Set<string> = new Set()
): any[] => {
  const bm = (marks || []).filter(m => String(m.bookId).toLowerCase() === 'b1');
  const frontier = bm.length ? Math.max(...bm.map(m => m.upToPage)) : 0;
  // 家长停用掉的课本原句, 不再出题(和语法题同一套判断); 同时拦截人名/冷门地名填空
  let items = all.filter(c =>
    (!disabledDrills.size || !isDrillDisabled(c.text, disabledDrills)) &&
    !isBlockedProperName(c.answer || '')
  );
  if (frontier > 0) {
    items = items.filter(s => s.page <= frontier);
  } else {
    items = items.filter(s => {
      if (!s.unit) return false;
      const d = getUnitStudyDate('B1', s.unit, unitStudyDates);
      return d && d !== 'LOCKED';
    });
  }
  const p = dateStr.split('-');
  const seed = (parseInt(p[0], 10) || 2026) * 372 + (parseInt(p[1], 10) || 7) * 31 + (parseInt(p[2], 10) || 5);
  const shuffled = [...items].sort((a, b) => dailyHash(a.id, seed) - dailyHash(b.id, seed));

  // sentences.json 的 unit 是系统单元号(40–59) = B 本第 1–20 单元 + 39
  const todayB = new Set(
    units.filter(u => ['B', 'B1'].includes(u.bookId.toUpperCase()) && u.unitNo)
         .map(u => 39 + (u.unitNo as number))
  );
  if (todayB.size === 0) return shuffled;
  return [...shuffled.filter(s => todayB.has(s.unit)), ...shuffled.filter(s => !todayB.has(s.unit))];
};


/**
 * 语法特训题库（统一表）。
 *
 * 两个来源:
 *   ① unit_knowledge_drills.json —— A1-A / A1-B / A2 共 39 个单元、120 道
 *   ② b_grammar_drills.json      —— B 本 201 道, 由 scripts/ocr/build_b_grammar_drills.py
 *      从课本原文生成: 只挖冠词与「介词+冠词」缩合(答案由后接名词的性/数/格唯一确定),
 *      干扰项经全书语料实证 —— 该冠词在整本书里从未跟过这个词。一个希腊语字符都不自造。
 *
 * 键用「书#单元」而不是单纯的单元号: B 本的单元号是 1–20, 会和 A1-A 的 1–15 撞车。
 */
const DRILL_KEY = (bookId: string, unit: number) => `${String(bookId).toLowerCase()}#${unit}`;

/**
 * B 本成对生成的填空题里，只有「封闭类语法功能词」（冠词、缩合介冠词、人称/疑问/关系代词、小品词、基础介词）
 * 才能在不给词根提示的情况下靠上下文语法唯一推导出答案。
 * 开放类实词（如 #68 παίρνω）或整句口语套话/多空组合（如 #73 Μα τι λέτε）没有括号词根提示时属于盲猜，
 * 只保留它们同题配对的选择题版本（choice），过滤掉无提示手打版（cloze）。
 */
const CLOSED_CLASS_GRAMMAR_FORMS = new Set([
  'ο', 'η', 'το', 'οι', 'τα', 'τον', 'την', 'του', 'της', 'των', 'τους', 'τις',
  'ενας', 'μια', 'ενα', 'εναν', 'μιαν', 'ενος', 'μιας',
  'στο', 'στη', 'στην', 'στον', 'στα', 'στους', 'στις', 'σε', 'απο', 'με', 'για', 'ως', 'μεχρι', 'προς', 'κατα', 'αντι',
  'μου', 'σου', 'μας', 'σας', 'με', 'σε', 'μας', 'σας', 'εμενα', 'εσενα', 'αυτον', 'αυτην', 'αυτο', 'αυτους', 'αυτες', 'αυτα',
  'ποιος', 'ποια', 'ποιο', 'ποιον', 'ποιαν', 'ποιου', 'ποιας', 'ποιων', 'ποιους', 'ποιες', 'ποιανου', 'τι', 'που', 'πως', 'ποσο', 'ποση', 'ποσοι', 'ποσες', 'ποσα',
  'οποιος', 'οποια', 'οποιο', 'οποιου', 'οποιας', 'οποιων', 'οποιους', 'οποιες',
  'να', 'θα', 'ας', 'δεν', 'δε', 'μη', 'μην', 'κι', 'και', 'η', 'ουτε', 'μητε', 'οτι', 'πως', 'αν', 'οταν', 'ενω', 'αφου', 'γιατι', 'επειδη',
]);

const isClosedClassGrammarAnswer = (ans: string): boolean => {
  const norm = String(ans || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?’‘'´«»–—―‐…“”"]/g, ' ')
    .trim();
  if (!norm) return false;
  const parts = norm.split(/\s+/).filter(Boolean);
  return parts.length >= 1 && parts.length <= 2 && parts.every(p => CLOSED_CLASS_GRAMMAR_FORMS.has(p));
};

const ALL_GRAMMAR_DRILLS: any[] = (() => {
  const out: any[] = [];
  (unitKnowledgeData as any[]).forEach(u => {
    (u.drills || []).forEach((d: any) => out.push({
      ...d, book_id: u.book_id, unit: u.unit,
      book_title: u.book_title, unit_title: u.unit_title, badge: u.badge,
      _key: DRILL_KEY(u.book_id, u.unit),
    }));
  });
  ((bGrammarDrills as any).drills || []).forEach((d: any) => out.push({
    ...d, book_title: 'Ελληνικά Β΄', badge: '📘 B',
    _key: DRILL_KEY('b1', d.unit),
  }));
  // 2026-12-04 接入：三/四年级公立学校《Γλώσσα》与模范中学核心语法特训题（变格、过去持续时、异相动词、同根词族、主宾句法、三音节重音律、比喻义）
  ((schoolGlossaGrammarDrills as any).drills || []).forEach((d: any) => out.push({
    ...d,
    book_title: d.book_id === 'g3_glossa' ? 'Γλώσσα Γ΄ Δημοτικού' : 'Γλώσσα Δ΄ · Πρότυπα',
    badge: '🏛️ 校内&升学',
    _key: DRILL_KEY('school_glossa', 1),
    isSchoolGlossa: true,
  }));
  // 选择题成对生成的填空版里:
  //   1. 问「下面哪一句」的题没有选项根本无法作答;
  //   2. B 本无括号词根提示的开放式实词/口语套话填空题(如 #68 παίρνω、#73 Μα τι λέτε),
  //      没有选项只能盲猜课本原词; 保留其配对的选择题版本(choice), 仅过滤无提示的克隆填空版。
  return out.filter(d => {
    const hasOptions = !!(d.options && d.options.length);
    if (hasOptions) return true;
    const q = String(d.question || '');
    if (/下面哪|下列哪|以下哪|哪个选项/.test(q)) return false;
    if (d.id >= 200000 && d.drill_type === 'cloze') {
      // 2026-11-18 (#91): 只检查第一行希腊语题干是否带括号词根提示!
      // 旧写法检查整段 q, 结果第二行中文翻译括号里只要出现希腊语人名(如「（Πόπη，你不能再瘦了…）」),
      // 就会被误判成有词根提示, 导致 72 道带人名的开放式实词题漏进无选项填空池。
      const firstLine = q.split('\n')[0] || '';
      const hasGreekHint = /[（(][^）)]*[\u0370-\u03ff\u1f00-\u1fff][^）)]*[）)]/.test(firstLine);
      if (!hasGreekHint && !isClosedClassGrammarAnswer(d.answer || '')) return false;
    }
    return true;
  });
})();

/**
 * 某一天该按什么顺序出语法题。纯函数, 可用来重算过去几天出过什么。
 *
 * `bFrontier` 是 B 本上到第几页。**必须按页卡住, 不能只按单元放行**:
 * B 第 1 单元横跨第 8–25 页, 课上到第 11 页时这个单元还没学完,
 * 而它名下 46 道语法题里有 38 道出自 12–25 页 —— 全是还没教过的内容。
 * A1/A2 三本已经学完(走内置学习时间轴), 不受这条限制。
 */
/**
 * 这道题是不是被家长停用了。
 *
 * 从前「停用」只作用在**单词**上(过滤 allVocab), 语法题和课本原句填空压根不在那条链路里 ——
 * 孩子在语法特训里点「这道题有问题」, 家长在后台点了停用, 第二天这道题照样出。
 * 报错在这两个模块里等于完全没用。现在按题面(去掉后面那行中文)比对停用清单。
 */
const isDrillDisabled = (text: string, disabled: Set<string>): boolean => {
  if (!disabled.size) return false;
  return disabled.has(grammarNormKey(String(text || '').split('\n')[0]));
};

const orderDrillsForDay = (
  dateStr: string, planKeys: Set<string>, unlockedKeys: Set<string> | null, bFrontier: number,
  disabledDrills: Set<string> = new Set()
): any[] => {
  let hash = 0;
  for (let i = 0; i < dateStr.length; i++) { hash = ((hash << 5) - hash + dateStr.charCodeAt(i)) | 0; }
  hash = Math.abs(hash) + 42;
  const taught = (d: any) =>
    d.isSchoolGlossa
      ? !isDrillDisabled(d.question, disabledDrills)
      : (String(d.book_id || '').toLowerCase() !== 'b1' || !d.page || d.page <= bFrontier
          ? !isDrillDisabled(d.question, disabledDrills)
          : false);
  const pool = unlockedKeys && unlockedKeys.size
    ? ALL_GRAMMAR_DRILLS.filter(d => (d.isSchoolGlossa || unlockedKeys.has(d._key)) && taught(d))
    : ALL_GRAMMAR_DRILLS.filter(taught);
  const base = pool.length ? pool : ALL_GRAMMAR_DRILLS.filter(taught);
  const shuffled = [...base].sort((a, b) =>
    dailyHash(a.id, hash) - dailyHash(b.id, hash));
  // 每日优先混合约 10 道学校《Γλώσσα》&模范中学核心语法题 + 当日复习单元语法题，告别纯私教老句型吃老本
  const schoolCore = shuffled.filter(d => d.isSchoolGlossa).slice(0, 10);
  const schoolCoreIds = new Set(schoolCore.map(d => d.id));
  const rest = shuffled.filter(d => !schoolCoreIds.has(d.id));
  return [
    ...schoolCore,
    ...rest.filter(d => planKeys.has(d._key)),
    ...rest.filter(d => !planKeys.has(d._key)),
  ];
};

/** 今天这批复习单元, 对应语法题库里的哪些「书#单元」 */
const drillKeysOfUnits = (units: ReviewUnit[]): Set<string> => {
  const s = new Set<string>();
  units.forEach(u => {
    if (!u.unitNo) return;                       // A1 儿童版按页码区块, 没有单元号
    const b = u.bookId.toLowerCase();
    if (b === 'b1' || b === 'b') s.add(DRILL_KEY('b1', 39 + u.unitNo));
    else s.add(DRILL_KEY(b, u.unitNo));
  });
  return s;
};

/** 每天出多少道语法题 */
const DRILLS_PER_DAY = 30;

/**
 * 语法题库 2786 道, 从前只有「单元语法与情景特训」一个模块在消费,
 * 每天 30 道要 93 天才轮一遍; 而 B 本每页只有 2.8 个新词, 纯单词模块反复出重复的词。
 * 所以把语法题的一部分掺进另外两个已有模块 —— 数据结构本来就对得上:
 *   choice 题 -> 智能选择题(和课本原句填空同一个通道)
 *   cloze/translate 题 -> 汉译希(本来就是「给中文提示写希腊语」)
 * 掺进去的题占用原模块的名额, 每日总题量不变, 只是把单词题换成语法题。
 */
const GRAMMAR_IN_QUIZ = 8;
const GRAMMAR_IN_ZHGR = 8;

/**
 * 按「种子」洗牌 —— 同一道题永远洗出同一个顺序。
 *
 * 从前选项用 `.sort(() => Math.random() - 0.5)` 洗, 只要页面重新渲染一次就重洗一次。
 * 而云端每写一笔数据(例如作答记录 4 秒后回传)都会触发一次重算,
 * 学生正盯着题看, 选项就当场自己调换位置。改成按题目 id 定死顺序后,
 * 同一道题不管重算多少次, 选项都在原地不动。
 */
const seededShuffle = <T,>(list: T[], seed: number): T[] => {
  const out = [...list];
  let x = (Math.abs(Math.floor(seed)) % 2147483647) || 1;
  for (let i = out.length - 1; i > 0; i--) {
    x = (x * 48271) % 2147483647;          // 经典 Lehmer 伪随机数, 无状态、可复现
    const j = x % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

/** 把一段文字压成一个稳定的数字, 给 seededShuffle 当种子 */
const textSeed = (str: string): number => {
  let h = 0;
  const t = String(str || '');
  for (let i = 0; i < t.length; i++) h = ((h << 5) - h + t.charCodeAt(i)) | 0;
  return Math.abs(h) + 1;
};

/** 语法题按题面去重用的键(去重音、去标点、压空格) */
// 2026-10-01: 去掉的从「几个常见标点」改成「除撇号外所有不是字母数字的符号」。
// 题库 43 道答案里有长横「–」(表示不加冠词: μια / ο / –)、9 道有书名号「«»」,
// 平板键盘打不出来 —— 孩子写「Μια / ο / -」完全正确, 却因为短横≠长横被判错。
// 撇号不能去: 有题考的就是它(Με ακούς -> Μ’ ακούς, 写「Μ」不带撇号是错的)。
// 只把各种撇号(’ ‘ ´ ` ')统一成一个, 孩子用直撇号 ' 写 Μ' 一样对。
const grammarNormKey = (str: string): string =>
  String(str || '').replace(/[’‘´`ʼ′]/g, "'").normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, '').replace(/\s+/g, ' ').trim();

/** 语法题的题面键：作答日志只存题面前 40 个字，题库这边也要先截到 40 个字再比，否则横线、标点多的题对不上 */
const promptKeyOf = (text: string): string =>
  grammarNormKey(String(text || '').split('\n')[0].slice(0, 40)).slice(0, 28);
const grammarPromptKey = (d: any): string => promptKeyOf(d?.question);
const GRAMMAR_PROMPT_KEYS = new Set<string>(ALL_GRAMMAR_DRILLS.map(grammarPromptKey).filter(Boolean));

interface Word {
  id: number;
  book_id: string;
  unit: number;
  word_greek: string;
  word_chinese: string;
  pronunciation?: string;
  example_greek?: string;
  example_chinese?: string;
  page_number?: number;
  note_date?: string;
}

const EBBINGHAUS_INTERVALS = EBBINGHAUS_DAYS;

const START_DATE = "2025-09-06"; // Leon started classes on September 6, 2025

interface UnitSchedule {
  startOffset: number;
  duration: number;
}

const getUnitSchedule = (unit: number): UnitSchedule => {
  if (unit >= 1 && unit <= 30) {
    return { startOffset: (unit - 1) * 7, duration: 7 };
  }
  // For unit >= 31: starts at day 210, each unit has a duration of 14 days
  const offset = 210 + (unit - 31) * 14;
  return { startOffset: offset, duration: 14 };
};

const getUnitForDate = (dateStr: string): { bookId: string; unitNum: number; displayUnitName: string; dateRangeStr: string } => {
  const targetDate = new Date(dateStr);
  targetDate.setHours(0, 0, 0, 0);
  const startDate = new Date(START_DATE);
  startDate.setHours(0, 0, 0, 0);
  
  const diffDays = Math.round((targetDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));
  
  if (diffDays < 0) {
    return {
      bookId: "A1-A",
      unitNum: 1,
      displayUnitName: "A1-A U1",
      dateRangeStr: "未开始"
    };
  }

  let foundUnit = 1;
  for (let u = 1; u <= 39; u++) {
    const { startOffset, duration } = getUnitSchedule(u);
    if (diffDays >= startOffset && diffDays < startOffset + duration) {
      foundUnit = u;
      break;
    }
    if (u === 39 && diffDays >= startOffset) {
      foundUnit = u;
    }
  }
  
  const unitSched = getUnitSchedule(foundUnit);
  const uStart = new Date(startDate);
  uStart.setDate(startDate.getDate() + unitSched.startOffset);
  const uEnd = new Date(uStart);
  uEnd.setDate(uStart.getDate() + unitSched.duration - 1);
  
  const formatDate = (d: Date) => {
    return `${d.getMonth() + 1}/${d.getDate()}`;
  };
  
  const dateRangeStr = `${formatDate(uStart)} - ${formatDate(uEnd)}`;
  
  let bookId = "A1-A";
  let displayUnit = foundUnit;
  if (foundUnit >= 1 && foundUnit <= 15) {
    bookId = "A1-A";
    displayUnit = foundUnit;
  } else if (foundUnit >= 16 && foundUnit <= 30) {
    bookId = "A1-B";
    displayUnit = foundUnit - 15;
  } else {
    bookId = "A2";
    displayUnit = foundUnit - 30;
  }
  
  return {
    bookId,
    unitNum: foundUnit,
    displayUnitName: `${bookId} U${displayUnit}`,
    dateRangeStr
  };
};

const getUnitDateRange = (globalUnit: number): string => {
  const unitSched = getUnitSchedule(globalUnit);
  const startDate = new Date(START_DATE);
  startDate.setHours(0, 0, 0, 0);
  
  const uStart = new Date(startDate);
  uStart.setDate(startDate.getDate() + unitSched.startOffset);
  const uEnd = new Date(uStart);
  uEnd.setDate(uStart.getDate() + unitSched.duration - 1);
  
  const formatDate = (d: Date) => {
    return `${d.getMonth() + 1}/${d.getDate()}`;
  };
  return `${formatDate(uStart)} - ${formatDate(uEnd)}`;
};

const parseLocalDate = (dateStr: string): Date | null => {
  if (!dateStr || dateStr === 'LOCKED') return null;
  const parts = dateStr.split('-');
  if (parts.length !== 3) return null;
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  const d = new Date(year, month, day, 0, 0, 0, 0);
  return isNaN(d.getTime()) ? null : d;
};

const getMondayDateStr = (dateStr: string): string => {
  if (!dateStr || dateStr === 'LOCKED') return 'LOCKED';
  const d = parseLocalDate(dateStr);
  if (!d) return dateStr;
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1); // adjust when day is Sunday
  const monday = new Date(d.setDate(diff));
  const y = monday.getFullYear();
  const m = String(monday.getMonth() + 1).padStart(2, '0');
  const dd = String(monday.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
};

const getWeekRangeStr = (mondayStr: string): string => {
  if (!mondayStr || mondayStr === 'LOCKED') return '';
  const d = parseLocalDate(mondayStr);
  if (!d) return '';
  const sunday = new Date(d);
  sunday.setDate(d.getDate() + 6);
  
  const formatMDay = (date: Date) => `${date.getMonth() + 1}月${date.getDate()}日`;
  return `${formatMDay(d)} - ${formatMDay(sunday)}`;
};

const getUnitStudyDate = (
  bookId: string,
  unitNum: number,
  studyDatesMap: Record<string, string> = {}
): string => {
  // 合成单元号(1000+页码)由「课堂进度」决定, 不受单元解锁日期控制
  if (unitNum >= PAGE_UNIT_BASE) return 'PAGE';
  const key = `${bookId.toUpperCase()}_${unitNum}`;
  if (studyDatesMap[key] !== undefined) {
    return studyDatesMap[key];
  }
  
  // Default behaviors:
  // Units 1 to 30 (A1-A and A1-B) are default unlocked.
  // We compute their default calculated schedule date.
  if (bookId.toUpperCase() === 'A1-A' || bookId.toUpperCase() === 'A1-B' || unitNum <= 30) {
    const { startOffset } = getUnitSchedule(unitNum);
    const d = parseLocalDate(START_DATE);
    if (d) {
      d.setDate(d.getDate() + startOffset);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return getMondayDateStr(`${y}-${m}-${dd}`);
    }
  }
  
  return 'LOCKED';
};

const migrateFromOldActivatedWords = (vocabList: Word[]): Record<string, string> => {
  const studyDates: Record<string, string> = {};
  try {
    const oldStored = localStorage.getItem('leon_activated_words');
    if (!oldStored) return {};
    const oldActivated = JSON.parse(oldStored) || {};
    
    // Group words by book and unit
    const unitWordsMap: Record<string, Word[]> = {};
    vocabList.forEach(w => {
      const key = `${w.book_id.toUpperCase()}_${w.unit}`;
      if (!unitWordsMap[key]) {
        unitWordsMap[key] = [];
      }
      unitWordsMap[key].push(w);
    });

    Object.keys(unitWordsMap).forEach(key => {
      const words = unitWordsMap[key];
      const unlockedWords = words.filter(w => oldActivated[w.id] && oldActivated[w.id] !== 'LOCKED');
      
      const [bookId, unitNumStr] = key.split('_');
      const unitNum = parseInt(unitNumStr, 10);
      
      if (unitNum <= 30) {
        // Default unlocked: only migrate if there was a manual unlock date.
        // If locked/undefined, do not write anything (so they fallback to default unlocked).
        if (unlockedWords.length > 0) {
          const dates = unlockedWords.map(w => oldActivated[w.id]);
          const earliestDate = dates.reduce((min, d) => d < min ? d : min, dates[0]);
          studyDates[key] = getMondayDateStr(earliestDate);
        }
      } else {
        // Default locked: migrate manual dates or lock states
        if (unlockedWords.length > 0) {
          const dates = unlockedWords.map(w => oldActivated[w.id]);
          const earliestDate = dates.reduce((min, d) => d < min ? d : min, dates[0]);
          studyDates[key] = getMondayDateStr(earliestDate);
        } else {
          studyDates[key] = 'LOCKED';
        }
      }
    });
  } catch (e) {}
  return studyDates;
};

const getResolvedActivationDates = (
  vocabList: Word[],
  studyDatesMap: Record<string, string> = {}
): Record<number, string> => {
  const finalDates: Record<number, string> = {};
  
  // Group words by book and unit
  const unitWordsMap: Record<string, Word[]> = {};
  vocabList.forEach(w => {
    if (w.note_date) {
      finalDates[w.id] = w.note_date;
      return;
    }
    const key = `${w.book_id.toUpperCase()}_${w.unit}`;
    if (!unitWordsMap[key]) {
      unitWordsMap[key] = [];
    }
    unitWordsMap[key].push(w);
  });

  Object.keys(unitWordsMap).forEach(key => {
    const [bookId, unitNumStr] = key.split('_');
    const unitNum = parseInt(unitNumStr, 10);
    const words = unitWordsMap[key].sort((a, b) => a.id - b.id);
    const N = words.length;
    
    const studyDateStr = getUnitStudyDate(bookId, unitNum, studyDatesMap);
    
    if (!studyDateStr || studyDateStr === 'LOCKED') {
      words.forEach(w => {
        finalDates[w.id] = 'LOCKED';
      });
      return;
    }

    const baseDate = parseLocalDate(studyDateStr);
    if (!baseDate) {
      words.forEach(w => {
        finalDates[w.id] = 'LOCKED';
      });
      return;
    }

    // Distribute words over the unit's duration
    const duration = (unitNum >= 31) ? 14 : 7;
    words.forEach((w, idx) => {
      const wordOffset = N > 0 ? Math.floor((idx / N) * duration) : 0;
      const actDate = new Date(baseDate);
      actDate.setDate(baseDate.getDate() + wordOffset);
      const y = actDate.getFullYear();
      const m = String(actDate.getMonth() + 1).padStart(2, '0');
      const dd = String(actDate.getDate()).padStart(2, '0');
      finalDates[w.id] = `${y}-${m}-${dd}`;
    });
  });

  return finalDates;
};

const isWordDueToday = (wordId: number, targetDateStr: string, activatedDatesMap: Record<number, string>) => {
  const actDateStr = activatedDatesMap[wordId];
  if (!actDateStr || actDateStr === 'LOCKED') return false;
  const diffDays = daysBetween(actDateStr, targetDateStr);
  return diffDays >= 0 && EBBINGHAUS_INTERVALS.includes(diffDays);
};

// Helper to remove accents and case for safe verification
const cleanChar = (c: string) => {
  return c
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
};

const removeGreekAccents = (str: string): string => {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // remove combining marks
    .toLowerCase()
    .trim()
    .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?]/g, "") // remove punctuation
    .replace(/\s+/g, " "); // consolidate spaces
};

/**
 * 把词条里的斜杠展开成「一整条一整条的完整答案」。
 *
 * 词库用斜杠表示「两种写法都行」, 但从前是直接 `split('/')`, 于是
 *   κάνει/έχει κρύο (天气很冷)  ->  ["κάνει", "έχει κρύο"]
 * 被从中间劈开了 —— 孩子写出完全正确的「κάνει κρύο」反而判错(2026-09-07 家长截图)。
 * 拼字大作战更离谱: χτες/χθες 被当成一个 8 字母的词 χτεςχθες, 必须把两种写法连着拼完。
 *
 * 现在的规矩: 展开后的每一条都是**能单独成立的完整答案**, 写哪一条都算对。
 *   κάνει/έχει κρύο  -> ["κάνει κρύο", "έχει κρύο"]
 *   χτες/χθες        -> ["χτες", "χθες"]
 *   Άγγλος, ο / Αγγλίδα, η -> ["Άγγλος, ο", "Αγγλίδα, η"]
 *   είκοσι ένας/μία/ένα    -> ["είκοσι ένας", "είκοσι μία", "είκοσι ένα"]
 * 第 [0] 条是「标准写法」, 拼字大作战就拿它排字母块。
 */
const expandGreekSlashVariants = (raw: string): string[] => {
  const src = String(raw || '').trim();
  if (!src) return [];
  if (!src.includes('/')) return [src];

  // ① 斜杠两边都有空格 = 整条与整条二选一, 直接按整条拆
  if (/\s\/\s/.test(src)) {
    return Array.from(new Set(src.split(/\s*\/\s*/).map(x => x.trim()).filter(Boolean)));
  }

  // ② 斜杠长在词里面: 只把带斜杠的那个词换成各个选项, 句子其余部分照抄
  const tokens = src.split(/\s+/);
  let combos: string[][] = [[]];
  for (const tok of tokens) {
    const m = tok.match(/^(.*?)([,，;；.。!！?？]*)$/);
    const core = m ? m[1] : tok;
    const tail = m ? m[2] : '';
    let opts = core.includes('/')
      ? core.split('/').map(x => x.trim()).filter(Boolean)
      : [core];
    // 「μαθητής/-τρια」这种只写阴性词尾的简写, 拼不成完整的词, 丢掉不要
    const complete = opts.filter(x => !x.startsWith('-'));
    opts = complete.length ? complete : [opts[0]];
    const next: string[][] = [];
    outer: for (const c of combos) {
      for (const o of opts) {
        if (next.length >= 8) break outer;   // 封顶, 防止组合爆炸
        next.push([...c, o + tail]);
      }
    }
    combos = next;
  }
  return Array.from(new Set(combos.map(c => c.join(' ').trim()).filter(Boolean)));
};

const getSpellingTargetWord = (word: string): string => {
  // Strip parentheses, quotes, periods and punctuation
  let cleaned = word.replace(/\s*\(.*?\)/g, '')
                    .replace(/[“”"'.。!?,;·]/g, '')
                    .trim();
  
  // If there's a comma, take only the first part (e.g. "αβγό, το" -> "αβγό")
  if (cleaned.includes(',')) {
    cleaned = cleaned.split(',')[0];
  }

  // 斜杠 = 两种写法都行, 拼字块只排第一种。
  // 否则 "χτες/χθες" 会被当成一个 8 字母的词, 必须两种写法连着拼完才算对。
  if (cleaned.includes('/')) {
    cleaned = expandGreekSlashVariants(cleaned)[0] || cleaned;
  }
  
  // Also remove common articles from the beginning if any (e.g. "το αεροπλάνο" -> "αεροπλάνο")
  const articles = ['ο', 'η', 'το', 'τα', 'οι', 'της', 'του', 'τον', 'την', 'μας', 'σας', 'μου', 'σου'];
  const words = cleaned.trim().split(/\s+/);
  if (words.length > 1 && articles.includes(words[0].toLowerCase())) {
    words.shift();
  }
  
  return words.join(' ').trim();
};

const removeBracketContents = (str: string): string => {
  return str
    .replace(/\(.*?\)/g, '')
    .replace(/\[.*?\]/g, '')
    .replace(/（.*?）/g, '')
    .replace(/【.*?】/g, '');
};

const cleanGreekForComparison = (str: string): string => {
  let cleaned = removeBracketContents(str);
  cleaned = cleaned
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // remove combining marks (accents)
    .toLowerCase();
  
  // Remove punctuation
  // 2026-10-01 补上平板打不出来的几种: 弯撇号 ’ ‘ (γι’ αυτό)、长横 – —、书名号 « »、省略号、弯引号, 以及直撇号 '。
  // 只补这几个, 不一刀切去掉所有符号 —— 这个函数还是「家长批准的备选答案」的索引键, 键变了旧批准就失效。
  cleaned = cleaned.replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?’‘'´«»–—―‐…“”"]/g, "").trim();

  // Remove common articles and normalize demonstrative pronouns
  const words = cleaned.split(/\s+/);
  const articles = new Set(['ο', 'η', 'το', 'τα', 'οι', 'της', 'του', 'τον', 'την', 'μας', 'σας', 'μου', 'σου']);
  const filteredWords = words
    .filter(w => !articles.has(w))
    .map(w => {
      if (w === 'αυτος' || w === 'αυτη' || w === 'αυτοι' || w === 'αυτες' || w === 'αυτα') {
        return 'αυτο';
      }
      return w;
    });
  
  return filteredWords.join('').trim();
};

const normalizeChineseString = (str: string): string => {
  let s = removeBracketContents(str)
    .toLowerCase()
    .trim()
    .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?，。？！；：]/g, "")
    .replace(/\s+/g, "")
    // 2026-10-01: 只留汉字、英文字母和数字, 其余符号一律不算。
    // 孩子写「法国🇫🇷」(多一个国旗表情)被判错; 标准答案「当……的时候」里的省略号
    // 根本打不出来, 他写「当的时候」也被判错 —— 词库里带「……」的释义有 20 来条, 全是这个坑。
    .replace(/[^㐀-䶿一-鿿a-z0-9]/g, "");

  // 汉字数字 -> 阿拉伯数字 (二十 -> 20, 十九 -> 19, 十二月 -> 12月)。
  // 2026-10-01 前是逐字替换: 十九 -> 「109」、七十 -> 「710」, 孩子打「19」「70」「12月」一律判错。
  // 不带十/百/千的照旧逐字换(一起 -> 1起), 两边同样处理, 不影响比对。
  s = s.replace(/[零〇一二两三四五六七八九十百千]+/g, run => {
    const D: Record<string, number> = { "零": 0, "〇": 0, "一": 1, "二": 2, "两": 2, "三": 3, "四": 4,
      "五": 5, "六": 6, "七": 7, "八": 8, "九": 9 };
    if (!/[十百千]/.test(run)) return run.split('').map(c => String(D[c])).join('');
    let total = 0, digit = 0;
    for (const c of run) {
      if (c in D) { digit = D[c]; continue; }
      const unit = c === '十' ? 10 : c === '百' ? 100 : 1000;
      total += (digit || 1) * unit;
      digit = 0;
    }
    return String(total + digit);
  });

  // Remove common prefixes
  // 只在去掉之后还剩 2 个字以上时才去。2026-10-01 前没有这道限制:
  // 「这里」「那里」都被削成「里」(εδώ 写「那里」也算对), 「我的」「你的」都成了「的」,
  // 「去年」成了「年」 —— 错答案被放过。「这是苹果」->「苹果」这类照旧。
  const prefixes = [
    "这是", "那是", "它是", "这个是", "那个是", "是一只", "一个", "一些",
    "我们", "你们", "他们", "她们", "它们",
    "这", "那", "它", "我", "你", "他", "她", "去", "要", "在"
  ];
  let changedPrefix = true;
  while (changedPrefix) {
    changedPrefix = false;
    for (const prefix of prefixes) {
      if (s.startsWith(prefix) && s.length - prefix.length >= 2) {
        s = s.substring(prefix.length);
        changedPrefix = true;
      }
    }
  }

  // Remove common suffixes
  const suffixes = ["的", "了", "地", "吧", "呀", "啊", "呢"];
  let changedSuffix = true;
  while (changedSuffix) {
    changedSuffix = false;
    for (const suffix of suffixes) {
      if (s.endsWith(suffix) && s.length > suffix.length) {
        s = s.substring(0, s.length - suffix.length);
        changedSuffix = true;
      }
    }
  }

  // Apply synonym replacements
  const synonymGroups = [
    ["确定", "肯定", "一定", "有把握", "确信"],
    ["脸", "面孔", "面部", "人脸"],
    ["人", "人类", "个人", "个体"],
    // 2026-09-07 家长截图: γυναίκα 标准答案写的是「女士」, 孩子答「女人」被判错。
    // 这类只差一个字的称呼词, 写哪个都该算对。
    ["女人", "女士", "妇女", "女性"],
    ["男人", "男士", "男性"],
    ["面具", "面罩"],
    ["公寓", "房屋", "房子", "住宅"],
    ["旧", "老", "破旧"],
    ["暖气", "供暖", "取暖"],
    ["停车场", "车位", "停车位", "泊车場", "泊车"],
    ["自行车", "单车", "脚踏车"],
    ["强烈", "坚定", "坚决", "强力"],
    ["保重", "身体健康", "健康"],
    ["去世", "死", "死亡", "逝世"],
    ["恭喜", "祝贺"],
    ["早日康复", "快点好起来", "早日痊愈"],
    ["旅行", "旅游", "出游"],
    ["冷咖啡", "冰咖啡"],
    ["冰淇淋", "冰激凌", "雪糕"],
    ["散步", "逛街", "走走"],
    ["游泳", "游水"],
    ["干净", "爱干净"]
  ];

  for (const group of synonymGroups) {
    const primary = group[0];
    for (const synonym of group) {
      if (synonym !== primary) {
        s = s.replaceAll(synonym, primary);
      }
    }
  }

  return s;
};

const getLevenshteinDistance = (a: string, b: string): number => {
  const m = a.length, n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) dp[i][j] = dp[i - 1][j - 1];
      else dp[i][j] = Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]) + 1;
    }
  }
  return dp[m][n];
};

const GREEK_INFLECTION_SUFFIX = /(ιμοποιω|αω|αει|ουμε|ατε|ουνε|ουν|ησα|ησε|ηκα|ισα|ισε|ικα|ομαι|εσαι|εται|ομαστε|εστε|ονται|αζω|ιζω|ευω|ωνω|ισμος|ισμοι|ισμα|ισματα|ακι|ακια|ικος|ικη|ικο|ικα|σιες|σεις|ση|ωση|μα|ματα|ως|ες|ος|ης|ας|ου|ων|ους|α|ω|ει|εις|ι|ο)$/;

const normalizeGreekPhoneticVariants = (s: string): string =>
  s
    .replace(/χτ/g, 'χθ')
    .replace(/οχτ/g, 'οκτ')
    .replace(/εφτ/g, 'επτ')
    .replace(/αδερφ/g, 'αδελφ')
    .replace(/ελν/g, 'ελλ')
    .replace(/οκτομβρ/g, 'οκτωβρ')
    .replace(/συνχ/g, 'συγχ');

/** 希腊语同音元音折算（αι↔ε, ει/οι↔ι）：仅在非短词拼写容错时兜底使用（如 βγαίνω 写 Βγένω、ονειρεύομαι 写 Ονοιρεύω） */
const normalizeGreekHomophones = (s: string): string =>
  normalizeGreekPhoneticVariants(s)
    .replace(/αι/g, 'ε')
    .replace(/ει/g, 'ι')
    .replace(/οι/g, 'ι');

const isFuzzyGreekMatch = (userRaw: string, targetRaw: string): boolean => {
  const u = cleanGreekForComparison(userRaw);
  const t = cleanGreekForComparison(targetRaw);
  if (!u || !t) return false;
  if (u === t) return true;
  if (normalizeGreekPhoneticVariants(u) === normalizeGreekPhoneticVariants(t)) return true;
  if (t.length >= 4 && u.length >= 4 && normalizeGreekHomophones(u) === normalizeGreekHomophones(t)) return true;

  // 常见前缀派生词根互通（如 δέχομαι ↔ αποδέχομαι, θυμίζω ↔ υπενθυμίζω, νοικιάζω ↔ ενοικίαση）
  const stripDerivPrefix = (x: string) => x.replace(/^(απο|υπεν|ε)/, '');
  const uNoPre = stripDerivPrefix(u);
  const tNoPre = stripDerivPrefix(t);
  const uStemBase = u.replace(GREEK_INFLECTION_SUFFIX, '');
  const tStemBase = t.replace(GREEK_INFLECTION_SUFFIX, '');
  const sharesLongRoot =
    (u.length >= 5 && t.length >= 5 && u.slice(0, 5) === t.slice(0, 5)) ||
    (uNoPre.length >= 4 && tNoPre.length >= 4 && (uNoPre === tNoPre || uNoPre.slice(0, 5) === tNoPre.slice(0, 5))) ||
    (uStemBase.length >= 4 && tStemBase.length >= 4 && (uStemBase === tStemBase || uStemBase.startsWith(tStemBase) || tStemBase.startsWith(uStemBase)) && Math.abs(uStemBase.length - tStemBase.length) <= 1);

  // 下面几道「差不多就算对」(词形变化 / 包含 / 差一个字母)只原谅手误、变位和同词根词性派生,
  // 不原谅**写成了另一个毫无关系的真词**: Ιούνιος(六月)/Ιούλιος(七月)、
  // γάλα(牛奶)/Γάλλος(法国人)、μήλο(苹果)/μήνας(月)。
  // 若两个词共享 ≥5 字母长词根或词干完全一致(如 μαγειρική/μαγειρεύω、χρήση/χρησιμοποιώ、
  // μετακίνηση/μετακινήσεις、ετοιμάζω/έτοιμος、σπυρί/σπυράκι、άμεσα/αμέσως), 属于同族派生词, 放行。
  const uHit = getDicts().gr.get(u);
  const tHit = getDicts().gr.get(t);
  if (uHit && tHit && !sharesLongRoot) {
    const tSenses = new Set([
      ...splitChineseSenses(tHit.zh),
      ...getExtraChineseAnswers(tHit.greek).flatMap(z => splitChineseSenses(z)),
    ]);
    const uSenses = [
      ...splitChineseSenses(uHit.zh),
      ...getExtraChineseAnswers(uHit.greek).flatMap(z => splitChineseSenses(z)),
    ];
    if (!uSenses.some(x => tSenses.has(x))) return false;
  }

  // 「专名从严」只看标准答案, 且只认真正的人名/地名(名单里的单个词)。
  // 2026-09-27 前是「孩子写的或答案, 任一方大写开头就从严」, 两个大坑:
  //   ① 平板键盘会自动把首字母大写 —— 孩子几乎每个答案都是 Χωριό / Δράκο / Αυτός,
  //      于是全部走「专名从严」, 8 个字母以下一个错字都不许, 词形变化也不认;
  //   ② 句子、月份、星期、国名、Καλή όρεξη! 这类都是大写开头, 一样被从严。
  // 名单里的人名本来就不出题(isBlockedProperName), 这里留着只是兜底。
  const isProper = !/\s/.test(String(targetRaw || '').trim()) && isBlockedProperName(targetRaw);

  if (!isProper) {
    // 1. 词干与同词根词性派生匹配：容忍变位、变格、单复数及同根词性转换
    //    （συζητάω/συζητώ、μαγειρική/μαγειρεύω、χρήση/χρησιμοποιώ、ενοικίαση/νοικιάζω、άμεσα/αμέσως）
    const uStem = uStemBase;
    const tStem = tStemBase;
    if (uStem.length >= 3 && tStem.length >= 3) {
      if (uStem === tStem && Math.abs(u.length - t.length) <= 6) return true;
      const longer = uStem.length >= tStem.length ? uStem : tStem;
      const shorter = uStem.length >= tStem.length ? tStem : uStem;
      if (
        longer !== shorter &&
        longer.startsWith(shorter) &&
        longer.length - shorter.length <= 2 &&
        Math.abs(u.length - t.length) <= 6
      ) {
        return true;
      }
    }
    const uStemNoPre = uNoPre.replace(GREEK_INFLECTION_SUFFIX, '');
    const tStemNoPre = tNoPre.replace(GREEK_INFLECTION_SUFFIX, '');
    if (uStemNoPre.length >= 4 && uStemNoPre === tStemNoPre && Math.abs(u.length - t.length) <= 6) {
      return true;
    }
    if (sharesLongRoot && Math.abs(u.length - t.length) <= 6) {
      return true;
    }

    // 2. 包含匹配：容忍冠词与短语外壳（το σπίτι vs σπίτι、δέχομαι vs αποδέχομαι）
    //    收紧点：较短的一方至少 4 个字母，长度差不超过 4
    const shorterLen = Math.min(u.length, t.length);
    if ((u.includes(t) || t.includes(u)) && shorterLen >= 4 && Math.abs(u.length - t.length) <= 4) {
      return true;
    }
  }

  // 3. 拼写容错：4 个字母及以上允许 1 个错字（AGENTS.md 硬性规则）
  //    专名要求更严：至少 8 个字母才给 1 个错字的余量
  const dist = getLevenshteinDistance(u, t);
  if (isProper) {
    return t.length >= 8 && dist <= 1;
  }
  if (t.length >= 4 && dist <= 1) return true;
  if (t.length >= 8 && dist <= 2) return true;

  return false;
};

const cleanChinese = (str: string): string => {
  return normalizeChineseString(str);
};

// 把一条中文释义拆成若干「义项」：顿号/逗号/斜杠分隔的每一段都算一个可接受答案
// 例：「顶部 / 陀螺」→ ["顶部","陀螺","顶部陀螺"]；「衣架、挂钩」→ ["衣架","挂钩","衣架挂钩"]
/**
 * 「汉译希」题面上该显示的中文。
 *
 * 词库里有 67 条释义把希腊语搭配写在括号里, 例如
 *   πιστωτικός -> 信贷的（πιστωτική κάρτα 信用卡）
 * 直接印在题面上等于把答案抄给学生看。这里只留中文, 括号内容挪到答对之后的释义区。
 * 若去掉括号后什么都不剩(极少数纯希腊语释义), 就退回原文, 宁可泄题也不出空白题。
 */
const promptZhOnly = (raw: string): string => {
  const stripped = removeBracketContents(String(raw || '')).trim();
  return stripped || String(raw || '');
};

/**
 * 单词表复习的题面: 只去掉「里面有希腊字母」的括号, 中文说明的括号留着(元旦（新年第一天）)。
 * B 本单词表有 65 条把希腊语搭配写在括号里(信贷的（πιστωτική κάρτα 信用卡）),
 * 家长一开始标 B 本单词表的进度, 题面就会把要拼的词直接印出来。
 */
const glossaryPromptZh = (raw: string): string => {
  const s = String(raw || '')
    .replace(/[（(][^（）()]*[Ͱ-Ͽἀ-῿][^（）()]*[）)]/g, '')
    .trim();
  return s || String(raw || '');
};

const splitChineseSenses = (raw: string): string[] => {
  if (!raw) return [];
  const senses = removeBracketContents(raw)
    .split(/[，,、;；\/／|｜]+/)
    .map(part => normalizeChineseString(part))
    .filter(Boolean);
  const whole = normalizeChineseString(raw);
  if (whole) senses.push(whole);
  return Array.from(new Set(senses));
};

/**
 * 中文义项 -> 所有释义相同的希腊语词。
 *
 * 用来做「汉译希」的宽容判题: 题目问「但」, 学生打 όμως 而标准答案写的是 αλλά,
 * 必须判对 —— 这是 AGENTS.md 里「广接受边界」那条硬规则的自然延伸。
 * 只在整条义项**完全相等**时成族, 不做包含匹配, 避免「爱丁堡」触发 αγαπάω 那类误伤。
 *
 * 2026-11-05 补齐数据源: 从前只喂了 V2_WORDS 和 staticVocabData, 漏掉了官方单词表 GLOSS_LISTS
 * 和 zh_accept.json 里的同义中文词条 —— 导致单词表考 μαζεύω(收集, #80) 时学生打 συγκεντρώνω(收集) 被判错。
 * 现在把 GLOSS_LISTS 和 ZH_ACCEPT 一并建进索引。
 */
let _zhSenseIndex: Map<string, string[]> | null = null;
const getZhSenseIndex = (): Map<string, string[]> => {
  if (_zhSenseIndex) return _zhSenseIndex;
  const m = new Map<string, Set<string>>();
  const keyToHead = new Map<string, string>();
  const feed = (gr: string, zh: string) => {
    if (!gr || !zh) return;
    const head = String(gr).split(',')[0].trim();
    const k = sameWordKey(head);
    if (k && !keyToHead.has(k)) keyToHead.set(k, head);
    splitChineseSenses(zh).forEach(sense => {
      if (!sense) return;
      if (!m.has(sense)) m.set(sense, new Set());
      m.get(sense)!.add(gr);
      if (head) m.get(sense)!.add(head);
    });
  };
  V2_WORDS.forEach(w => feed(w.headword || w.word_greek, w.word_chinese));
  (staticVocabData.textbook_vocabulary || []).forEach((w: any) => feed(w.word_greek, w.word_chinese));
  Object.values(GLOSS_LISTS).forEach(list => (list || []).forEach((w: any) => feed(w.word_greek, w.word_chinese)));
  Object.entries(ZH_ACCEPT).forEach(([k, alts]) => {
    const head = keyToHead.get(k) || k;
    (alts || []).forEach(zh => feed(head, zh));
  });
  const out = new Map<string, string[]>();
  m.forEach((set, k) => { if (set.size >= 1) out.set(k, [...set]); });
  _zhSenseIndex = out;
  return out;
};

/**
 * 「你写的是另一个真词」查词表 (2026-09-27)。
 *
 * 孩子答错时, 很多时候写的并不是乱码, 而是**意思相近的另一个真词**:
 * 看到「农村」写 χωριό(村子), 看到 φως 写「灯」(灯是 φωτιστικό)。
 * 从前系统只会冷冰冰判错, 他就觉得「我写的明明也对, 是题错了」, 转手就去报错。
 * 现在答错时先查一遍词表, 查到了就直接告诉他「你这个词是存在的, 意思是 X, 但这题要的不是它」——
 * 由系统先承认他写的是真词, 再把两个词的区别摆出来。
 *
 * 词源只用 V2_WORDS(课本真词库) + 官方单词表。旧 vocabulary.json 里有「λέξη 20-36」
 * 这种占位假词, 不能拿来当字典。懒加载, 理由同 getZhSenseIndex。
 */
type DictHit = { greek: string; zh: string };
let _dicts: { gr: Map<string, DictHit>; zh: Map<string, string[]> } | null = null;
const getDicts = () => {
  if (_dicts) return _dicts;
  const gr = new Map<string, DictHit>();
  const zh = new Map<string, Set<string>>();
  const feed = (greekRaw: string, zhRaw: string) => {
    if (!greekRaw || !zhRaw) return;
    const zhShown = promptZhOnly(zhRaw);
    // 「εξοχή, η」只取词头; 斜杠是「两种写法都行」, 每种写法都要能查到
    String(greekRaw).split(',')[0].split('/').map(s => s.trim()).filter(Boolean).forEach(head => {
      const key = cleanGreekForComparison(head);
      if (!key) return;
      if (!gr.has(key)) {
        gr.set(key, { greek: head, zh: zhShown });
      } else {
        const cur = gr.get(key)!;
        if (zhShown && !cur.zh.includes(zhShown)) cur.zh += '；' + zhShown;
      }
      splitChineseSenses(zhRaw).forEach(sense => {
        if (!zh.has(sense)) zh.set(sense, new Set());
        zh.get(sense)!.add(head);
      });
    });
  };
  V2_WORDS.forEach(w => feed(w.headword, w.word_chinese));
  Object.values(GLOSS_LISTS).forEach(list => (list || []).forEach((w: any) => feed(w.word_greek, w.word_chinese)));
  const zhOut = new Map<string, string[]>();
  zh.forEach((set, k) => zhOut.set(k, [...set]));
  _dicts = { gr, zh: zhOut };
  return _dicts;
};

/** 同一个词的几种写法(冠词/重音/斜杠两写), 用来排除「他写的其实就是这个词」 */
const sameWordKeys = (greekRaw: string): string[] =>
  String(greekRaw || '').split(',')[0].split('/').map(s => cleanGreekForComparison(s.trim())).filter(Boolean);

/** 汉译希答错: 他写的是不是词表里**另一个**真词? 是就返回那个词和它的中文意思 */
const lookupOtherGreekWord = (typed: string, targetGreekRaw: string): DictHit | null => {
  const key = cleanGreekForComparison(typed || '');
  if (!key || key.length < 2) return null;
  if (sameWordKeys(targetGreekRaw).includes(key)) return null;
  return getDicts().gr.get(key) || null;
};

/** 希译汉答错: 他写的中文是不是**另一个**希腊语词的意思? 返回那些词(最多 2 个) */
const lookupGreekForChinese = (typedZh: string, targetGreekRaw: string): string[] => {
  const s = normalizeChineseString(typedZh || '');
  if (!s) return [];
  const own = new Set(sameWordKeys(targetGreekRaw));
  return (getDicts().zh.get(s) || []).filter(g => !own.has(cleanGreekForComparison(g))).slice(0, 2);
};

/**
 * 两条中文释义的意思是否对得上: 拆成义项后, 有一项**完全相同**(至少 2 个字)。
 * 「严肃的」对「没有笑容的；严肃的」算; 「回收」对「回收」算。
 * 不用「包含」: 「为什么」包含「什么」, 孩子在 τι(什么) 那题写 γιατί 会被夸「意思没错」。
 */
const chineseMeaningsOverlap = (a: string, b: string): boolean => {
  const sb = new Set(splitChineseSenses(b).filter(x => x.length >= 2));
  return splitChineseSenses(a).some(x => x.length >= 2 && sb.has(x));
};

/**
 * 「希译汉」里, 除了这道题自己那一条中文, 还有哪些中文也算对 (2026-10-01)。
 *
 * 孩子 9/28–30 报了 12 道题, 一多半是写对了被判错: αγόρι 写「男孩」(标准答案「男生」)、
 * υδράργυρος 写「水银」(标准答案「汞」)、χάνω 写「丢」(标准答案「失去」)。
 * 一道题只认它自己那一条中文, 而同一个意思中文有好几种说法, 孩子写哪一种全凭习惯。
 * 两个来源:
 *   ① 同一个希腊语词在别的词表里的中文 —— χάνω 在 A1 写「失去」、在 B 本写「丢失；错过」,
 *      出题时只拿到其中一条。都是这个词的意思, 写哪条都该对。
 *      词源只用 V2_WORDS + 官方单词表 + 课堂笔记, 不用旧 vocabulary.json(有错译和占位假词)。
 *   ② data/zh_accept.json: 逐词审过的「其他常见说法」(男孩、水银、丢、外套…),
 *      由 scripts/build_zh_accept.py 生成, 要加要减改那个脚本的输入再跑一遍。
 * 键是「第一个逗号前的词头, 去括号、去重音、去连字符」(αγόρι, το -> αγορι; μεγάλ-ος -> μεγαλος)。
 * 不能直接用 cleanGreekForComparison: 它把 αυτός/αυτή/αυτοί 都并成 αυτο(那是给希腊语判题用的),
 * 拿来合并中文的话 αυτός(他) 写「她」「这些」也算对了。
 */
const sameWordKey = (greek: string): string =>
  removeBracketContents(String(greek || '').split(',')[0])
    .normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^Ͱ-Ͽἀ-῿]/g, '');
const ZH_ACCEPT: Record<string, string[]> = (zhAcceptData as any).accept || {};
let _sameWordZh: Map<string, string[]> | null = null;
const getSameWordZh = (): Map<string, string[]> => {
  if (_sameWordZh) return _sameWordZh;
  const m = new Map<string, Set<string>>();
  const feed = (gr: string, zh: string) => {
    const k = sameWordKey(gr);
    if (!k || !zh) return;
    if (!m.has(k)) m.set(k, new Set());
    m.get(k)!.add(zh);
  };
  V2_WORDS.forEach(w => feed(w.word_greek, w.word_chinese));
  Object.values(GLOSS_LISTS).forEach(list => (list || []).forEach((w: any) => feed(w.word_greek, w.word_chinese)));
  _sameWordZh = new Map([...m].map(([k, s]) => [k, [...s]]));
  return _sameWordZh;
};
const getExtraChineseAnswers = (greek: string, notes: { word_greek: string; word_chinese: string }[] = []): string[] => {
  const k = sameWordKey(greek);
  if (!k) return [];
  return [
    ...(getSameWordZh().get(k) || []),
    ...(ZH_ACCEPT[k] || []),
    ...notes.filter(n => sameWordKey(n.word_greek) === k).map(n => n.word_chinese),
  ];
};


// 中文答案判定：必须答出某一个完整义项，不再是「命中一个字就算对」
const isChineseAnswerCorrect = (userRaw: string, answerRaw: string): boolean => {
  const user = normalizeChineseString(userRaw);
  if (!user) return false;
  const senses = splitChineseSenses(answerRaw);
  if (senses.length === 0) return false;   // 答案为空时一律判错，绝不放行

  const digitsOf = (x: string) => (x.match(/\d+/g) || []).join(',');
  for (const sense of senses) {
    if (user === sense) return true;
    // 孩子写了数字, 数字就得一个不差。否则「一千」(1000) 写「10」、「三十」写「3」
    // 都能靠下面「少写两个字也算对」放过去。没写数字的不受影响(「点儿」照样对得上「一点儿」)。
    if (/\d/.test(user) && digitsOf(user) !== digitsOf(sense)) continue;
    // 学生少写了修饰字：至少写满 2 字，且最多只能少 2 字
    if (sense.includes(user) && user.length >= 2 && sense.length - user.length <= 2) return true;
    // 学生多写了限定字：义项本身至少 2 字，且最多只能多 3 字
    if (user.includes(sense) && sense.length >= 2 && user.length - sense.length <= 3) return true;

    // 2026-11-05: 词组中间夹入程度/量词修饰字（如「玩得开心」写「我玩得很开心」#64、「1勺」写「1小勺」），
    // 或四字并列/主谓词组前后两字语序对调（如「激烈竞争」写「竞争激烈」#79）
    if (sense.length >= 2 && user.length > sense.length && user.length - sense.length <= 2) {
      if (lcsLength(user, sense) === sense.length) {
        let rem = user;
        for (const ch of sense) { rem = rem.replace(ch, ''); }
        if (rem && /^[很太真非常十分好小大个只条张份点儿子的得地了着过]+$/.test(rem)) return true;
      }
    }
    if (sense.length === 4 && user.length === 4 && user === sense.slice(2, 4) + sense.slice(0, 2)) {
      return true;
    }

    // 2026-09-27 单字义项放宽。词库里 311 个词的标准答案只有一个字(鞋/伞/快/看…),
    // 孩子按说话习惯写成两个字(鞋子/雨伞/快速/看见)从前一律判错 —— 写对了还被冤枉,
    // 这是他觉得「题出错了」的主要来源之一。
    // 单字义项 + 孩子多写 1 个字 -> 算对, 但多出来的那个字不能改掉意思(我们≠我, 不看≠看)。
    // 但孩子写的这两个字若本身就是词表里别的词的意思(海豚≠海、水果≠水、大象≠大), 不放宽 ——
    // 全库扫过, 不加这道闸会误放 1500 对。
    // 单字义项前加量词「一」（normalizeChineseString 已把「一」转为「1」，如「片」写「一片」->「1片」、「滴」写「一滴」->「1滴」）
    if (sense.length === 1 && user === '1' + sense) return true;
    if (sense.length === 1 && user.length === 2 && user.includes(sense)
        && !/[们的不没别非无]/.test(user.replace(sense, '')) && !/\d/.test(user)
        && !getDicts().zh.has(user)) return true;
    // 两字义项 + 孩子只写了其中那个实字(给/给予、坐/坐下、洗/洗掉、难/困难) -> 算对。
    // 只认「实字 + 虚字尾巴」或「同义并列双字取尾字（如困难->难）」这种结构, 大海写成「大」不算。
    if (user.length === 1 && sense.length === 2 && sense[0] === user
        && '予下上起来去子儿头见到着了完掉衣'.includes(sense[1])) return true;
    if (user.length === 1 && sense.length === 2 && sense[1] === user
        && '困寒疼痛喜观穿睡房'.includes(sense[0])) return true;
  }
  return false;
};

/**
 * 句子题的宽容判法 (2026-09-27, 2026-11-05 升级)。
 *
 * 从前句子题和单词题用同一把尺子: 中文必须几乎一字不差, 希腊语必须整句只差一个字母。
 * 2026-11-05 进一步放宽希腊语句子/短语判定:
 *   1. 忽略句中可选虚词(冠词、代词、介词、小品词 στο/στη/στην/μια/ένα/μου/σου/μέσα/πάνω 等);
 *   2. 统一口语变体(μην=μη, δεν=δε, λίγα/λίγη=λίγο, χτες=χθες, οχτώ=οκτώ);
 *   3. 实词比对不仅支持词干/拼写容错(isFuzzyGreekMatch), 还支持同义词互通
 *      (如 θέλω↔ήθελα, ελληνική↔χωριάτικη, παρακαλώ↔ευχαριστώ, χαίρω↔χάρηκα, έργο↔παράσταση 等);
 *   4. 3 个及以上实词的句子, 命中 75% 以上核心实词即算对。
 */
const lcsLength = (a: string, b: string): number => {
  const prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    let diag = 0;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = a[i - 1] === b[j - 1] ? diag + 1 : Math.max(prev[j], prev[j - 1]);
      diag = tmp;
    }
  }
  return prev[b.length];
};

const isChineseSentenceClose = (userRaw: string, answerRaw: string): boolean => {
  const u = normalizeChineseString(userRaw);
  const t = normalizeChineseString(answerRaw);
  if (!u || t.length < 6) return false;          // 太短的不算句子, 交给单词判法
  if (u.length > t.length * 1.4) return false;
  return lcsLength(u, t) >= Math.ceil(t.length * 0.8);
};

const GREEK_SENTENCE_OPTIONAL_WORDS = new Set([
  'ο', 'η', 'το', 'οι', 'τα', 'τον', 'την', 'του', 'της', 'των', 'τους', 'τις',
  'ενας', 'μια', 'ενα', 'εναν', 'μιαν',
  'μου', 'σου', 'μας', 'σας', 'με', 'σε', 'εγω', 'εσυ', 'αυτος', 'αυτη', 'αυτο', 'εκεινος', 'εκεινη',
  'στο', 'στη', 'στην', 'στον', 'στα', 'στους', 'στις', 'απο', 'απ', 'για', 'προς',
  'να', 'θα', 'ας', 'και', 'κι', 'οτι', 'πως', 'μεσα', 'πανω', 'πολυ', 'πιο', 'ηδη', 'τωρα', 'εδω',
]);

const normalizeGreekSentenceToken = (tok: string): string => {
  const c = normalizeGreekPhoneticVariants(cleanGreekForComparison(tok));
  if (!c) return '';
  if (c === 'μην') return 'μη';
  if (c === 'δεν') return 'δε';
  if (c === 'λιγα' || c === 'λιγη' || c === 'λιγες' || c === 'λιγοι') return 'λιγο';
  if (c === 'εχθες') return 'χθες';
  if (c === 'δυο') return '2';
  if (c === 'εκατο') return '100';
  return c;
};

const SENTENCE_SYNONYM_GROUPS: string[][] = [
  ['θελω', 'ηθελα'],
  ['ελληνικη', 'χωριατικη'],
  ['παρακαλω', 'ευχαριστω'],
  ['χαιρω', 'χαρηκα', 'χαιρομαι'],
  ['εργο', 'παρασταση'],
  ['φανταστικο', 'φανταστικη', 'καταπληκτικο', 'καταπληκτικη', 'υπεροχο', 'υπεροχη', 'τελειο', 'τελεια', 'ωραιο', 'ωραια'],
  ['εχεις', 'εχει', 'υπαρχει', 'υπαρχουν'],
  ['μιλαω', 'μιλω', 'μιλησω', 'ξερω', 'μπορω'],
  ['καθηγητης', 'δασκαλος', 'δασκαλα', 'καθηγητρια'],
  ['μενουμε', 'μενω', 'ζω', 'ζουμε'],
  ['σινεμα', 'κινηματογραφο', 'κινηματογραφος'],
  ['κρυο', 'κρυωνω'],
  ['αμεσα', 'αμεσως'],
  ['μαζευω', 'συγκεντρωνω'],
  ['καλω', 'τηλεφωναω', 'τηλεφωνω'],
  ['πολυκαταστημα', 'καταστημα', 'εμπορικο', 'κεντρο'],
  ['γραμμα', 'επιστολη'],
  ['αιτηση', 'εντυπο'],
  ['δοκιμασω', 'προβαρω'],
];

const areGreekSentenceTokensSynonymous = (a: string, b: string): boolean => {
  if (a === b) return true;
  for (const grp of SENTENCE_SYNONYM_GROUPS) {
    if (grp.includes(a) && grp.includes(b)) return true;
  }
  const aHit = getDicts().gr.get(a);
  const bHit = getDicts().gr.get(b);
  if (aHit && bHit) {
    const aSenses = new Set([
      ...splitChineseSenses(aHit.zh),
      ...getExtraChineseAnswers(aHit.greek).flatMap(z => splitChineseSenses(z)),
    ]);
    const bSenses = [
      ...splitChineseSenses(bHit.zh),
      ...getExtraChineseAnswers(bHit.greek).flatMap(z => splitChineseSenses(z)),
    ];
    if (bSenses.some(s => s.length >= 2 && aSenses.has(s))) return true;
  }
  return false;
};

const greekTokens = (s: string): string[] =>
  String(s || '').split(/\s+/).map(w => normalizeGreekSentenceToken(w)).filter(Boolean);

const isGreekSentenceClose = (userRaw: string, answerRaw: string): boolean => {
  const uAll = greekTokens(userRaw);
  const tAll = greekTokens(answerRaw);
  if (tAll.length < 2 || uAll.length === 0) return false;

  const uContent = uAll.filter(w => !GREEK_SENTENCE_OPTIONAL_WORDS.has(w));
  const tContent = tAll.filter(w => !GREEK_SENTENCE_OPTIONAL_WORDS.has(w));
  const u = uContent.length >= 1 ? uContent : uAll;
  const t = tContent.length >= 1 ? tContent : tAll;

  if (u.length - t.length > 3) return false;
  const used = new Set<number>();
  let matched = 0;
  for (const tw of t) {
    const hit = u.findIndex(
      (uw, i) => !used.has(i) && (uw === tw || isFuzzyGreekMatch(uw, tw) || areGreekSentenceTokensSynonymous(uw, tw))
    );
    if (hit >= 0) {
      used.add(hit);
      matched++;
    }
  }
  if (matched === t.length) return true;
  if (t.length >= 3 && matched >= Math.ceil(t.length * 0.75) && u.length >= Math.ceil(t.length * 0.65)) {
    return true;
  }
  return false;
};

// Alternative translations mapping for specific Greek words to support multiple meanings
const GREEK_ALTERNATIVE_TRANSLATIONS: Record<string, string[]> = {
  "προσωπο": ["脸", "面孔", "人", "脸部"],
  "γερα": ["强烈", "坚定", "坚固", "健康"],
  "μασκα": ["面具", "口罩"],
  "σιγουρος": ["一定", "确定", "肯定"],
};

const getCleanSpellingWord = (word: string): string => {
  const target = getSpellingTargetWord(word);
  return removeGreekAccents(target).replace(/\s+/g, '');
};

/**
 * 2026-11-10: 拼字大作战支持「一词多形 / 斜杠双写 / 同义词」（解决 #84 κοτόπουλο/κότα、#85/#86 κομπιούτερ/υπολογιστής、#87/#88 ίντερνετ/διαδίκτυο）。
 * 返回所有可接受的无重音拼写目标（第 0 项为主目标，其余为斜杠并列词、-άω/-ώ 双形式及中文完全同义的单个希腊语词）。
 */
const getSpellingAcceptedTargets = (wordObj: any, approvedAlts?: string[]): string[] => {
  if (!wordObj) return [];
  const rawGr = String(wordObj.word_greek || wordObj.greek || '');
  const rawZh = String(wordObj.word_chinese || wordObj.chinese || '');
  const primary = getCleanSpellingWord(rawGr);
  const out: string[] = [];
  const add = (w: string) => {
    const c = removeGreekAccents(getSpellingTargetWord(w)).replace(/\s+/g, '');
    if (c && c.length >= 2 && !out.includes(c)) out.push(c);
  };
  if (primary) out.push(primary);
  expandGreekSlashVariants(rawGr).forEach(add);
  // 接入家长在后台批准的希腊语备选答案（跳过纯中文译文）
  (approvedAlts || []).forEach(alt => {
    if (containsGreekLetter(alt)) add(alt);
  });
  // 缩合动词 -άω ↔ -ώ 及 -έλνω ↔ -έλλω 双形式互通（仅当原词以 -άω 结尾，或词典中确实存在对应的 -άω 缩合形式时才扩展，避免为普通 -ω 动词虚构 -άω）
  [...out].forEach(w => {
    if (w.endsWith('αω') && w.length >= 4) {
      add(w.slice(0, -2) + 'ω');
    } else if (w.endsWith('ω') && !w.endsWith('αω') && w.length >= 3) {
      const aoCand = w.slice(0, -1) + 'αω';
      if (getDicts().gr.has(aoCand)) add(aoCand);
    }
    if (w.endsWith('ελνω')) add(w.slice(0, -4) + 'ελλω');
    if (w.endsWith('ελλω')) add(w.slice(0, -4) + 'ελνω');
  });
  // 中文义项完全相同的单个希腊语同义词（如 电脑 -> κομπιούτερ / υπολογιστής；互联网 -> ίντερνετ / διαδίκτυο）
  splitChineseSenses(rawZh).forEach(sense => {
    if (sense.length < 2) return;
    (getZhSenseIndex().get(sense) || []).forEach(cand => {
      const t = getSpellingTargetWord(cand);
      if (t && !/\s/.test(t)) add(t);
    });
  });
  return out;
};

/**
 * 语法填空题（cloze）词干手误容错：
 * 语法填空考的是「冠词 + 词尾变格/变位」（如 του λεωφορείου、της Ελλάδας）。
 * 如果学生把冠词和最后 2 个字母的变格词尾完全写对，仅在长词（≥6 字母）词干中间少写/错写 1 个字母
 *（如把 του λεωφορείου 写成 Του λεωφοριου），应判定为正确，避免因词干拼写手误掩盖已经掌握的语法格变！
 */
const isGrammarClozeMatch = (userRaw: string, targetRaw: string): boolean => {
  const u = grammarNormKey(userRaw);
  const t = grammarNormKey(targetRaw);
  if (!u || !t) return false;
  if (u === t) return true;
  const uParts = u.split(' ').filter(Boolean);
  const tParts = t.split(' ').filter(Boolean);
  if (uParts.length !== tParts.length) return false;
  return tParts.every((tp, i) => {
    const up = uParts[i];
    if (up === tp) return true;
    if (tp.length >= 6 && up.length >= 5 && up.slice(-2) === tp.slice(-2) && up[0] === tp[0]) {
      return getLevenshteinDistance(up, tp) <= 1;
    }
    return false;
  });
};

// 判断是不是专有名词（人名/地名）：跳过前导符号后，首个希腊字母是大写
// 专名之间只差一两个字母的情况极多（Πέτρος/πέτρα、Αστερίξ/αστέρι），判题时必须走严格比对
const isGreekProperNoun = (word: string): boolean => {
  const trimmed = (word || '').trim().replace(/^[^Ͱ-Ͽἀ-῿]+/, '');
  const firstChar = trimmed.charAt(0);
  if (!firstChar || !/[Ͱ-Ͽἀ-῿]/.test(firstChar)) return false;
  return firstChar !== firstChar.toLowerCase();
};

/**
 * 「这个词是人名/角色名/冷门地名/冷门音译舞名吗?」—— 是的话整条词不出题。
 *
 * 家长 2026-09-09 的原话:「他现在不需要去背人名字, 因为翻译人名对他来说没有任何意义,
 * 因为他在使用这些人名的时候也没有中文场景。」
 * 「米格尔·德·塞万提斯」「季米特里斯」「亚历克西娅」「科莫蒂米」「泽贝基科(#78)」这类纯音译词条,
 * 背下来既不能用也不能猜, 只会白白占掉当天的题量。
 *
 * 名单在 data/proper_name_blocklist.json, 由 scripts/build_proper_name_blocklist.py 生成,
 * 存的是「去重音、小写、只取第一个词」的词头。要加要减直接改那个 json 即可。
 *
 * person/character/place 只对**大写开头**的词条生效 —— 所以小写的 νίκη(胜利)、ελπίδα(希望)、ειρήνη(和平)
 * 照常出题, 被撤掉的只有大写的同形人名 Νίκη / Ελπίδα / Ειρήνη。
 * translit 是小写纯音译文化专名(如 ζεϊμπέκικο 泽贝基科), 直接按词头过滤。
 */
const BLOCKED_PROPER_NAMES: Set<string> = new Set([
  ...((properNameBlocklist as any).person || []),
  ...((properNameBlocklist as any).character || []),
  ...((properNameBlocklist as any).place || []),
]);
const BLOCKED_TRANSLIT_WORDS: Set<string> = new Set([
  ...((properNameBlocklist as any).translit || []),
]);

/** 取词头: 去括号 -> 逗号前 -> 去重音 -> 只留第一个词 -> 小写 */
const properNameKey = (word: string): string => {
  const noBrackets = removeBracketContents(String(word || ''));
  const head = noBrackets.split(/[,，]/)[0];
  const plain = head
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\u0370-\u03ff\u1f00-\u1fff\s-]/g, ' ')
    .toLowerCase()
    .trim();
  const first = plain.split(/[\s-]+/).filter(Boolean)[0] || '';
  return first;
};

const isBlockedProperName = (word: string): boolean => {
  const key = properNameKey(word);
  if (BLOCKED_TRANSLIT_WORDS.has(key)) return true;
  if (!isGreekProperNoun(word)) return false;
  return BLOCKED_PROPER_NAMES.has(key);
};

const hasGreekCharacters = (text: string): boolean => {
  return /[\u0370-\u03ff\u1f00-\u1fff]/.test(text);
};

const hasChineseCharacters = (text: string): boolean => {
  return /[\u4e00-\u9fa5]/.test(text);
};

/**
 * \u5b98\u65b9\u5355\u8bcd\u8868\u91cc\u6709\u51e0\u6761\u662f PDF \u89e3\u6790\u7684\u6b8b\u6e23 (2026-10-01 \u67e5\u51fa 7 \u6761, \u5168\u5728 A2):
 *   \u300c\u0398\u03b5\u03c3\u03c3\u03b1\u03bb\u03bf\u03bd\u03af\u03ba\u03b7\u03c2)\u300d\u300c\u03a0\u03c1\u03c9\u03c4\u03b5\u03cd\u03bf\u03c5\u03c3\u03b1\u03c2)\u300d\u300c\u03ba\u03b1\u03bb\u03ce]\u300d\u300c\u03c4\u03bf\u300d\u2014\u2014 \u4e2d\u6587\u662f\u7a7a\u7684;
 *   \u300c\u0399\u300d\u300c\u03a1\u300d\u300c\u03bf\u300d\u2014\u2014 \u53ea\u6709\u4e00\u4e2a\u5b57\u6bcd(\u5b57\u6bcd\u540d / \u51a0\u8bcd), \u4e2d\u6587\u5199\u7740\u300c\u03c1\u03bf\u300d\u300c\u5b9a\u51a0\u8bcd\u300d\u3002
 * \u5355\u8bcd\u8868\u590d\u4e60\u4e0d\u7ecf\u8fc7 isValidExerciseWord, \u8fd9\u4e9b\u4f1a\u539f\u6837\u51fa\u6210\u9898: \u9898\u9762\u4e00\u7247\u7a7a\u767d, \u6216\u8005\u8981\u5b69\u5b50\u62fc\u300c\u03c1\u03bf\u300d\u3002
 * A2 \u80cc\u5230\u7b2c 643 \u4e2a\u5c31\u4f1a\u649e\u4e0a\u7b2c\u4e00\u6761(9/30 \u80cc\u5230 545)\u3002\u8bcd\u6761\u4e0d\u5220(\u80cc\u8bcd\u8fdb\u5ea6\u6309\u4f4d\u7f6e\u6570), \u51fa\u9898\u65f6\u8df3\u8fc7\u3002
 */
const isDrillableGlossaryEntry = (w: any): boolean => {
  const gr = String(w?.word_greek || '').trim();
  const zh = String(w?.word_chinese || '').trim();
  if (!gr || !zh) return false;
  if ((gr.match(/[\u0370-\u03ff\u1f00-\u1fff]/g) || []).length < 2) return false;
  if (/^[^(\[]*[)\]]/.test(gr)) return false;   // \u53ea\u6709\u53f3\u62ec\u53f7 = \u4e0a\u4e00\u6761\u7684\u6b8b\u5c3e
  if (!hasChineseCharacters(zh) && !/\d/.test(zh)) return false;   // 「21」这种纯数字释义照常出
  return true;
};

// Check if a word item is clean and suitable for daily exercise modules
const isValidExerciseWord = (
  w: { word_greek: string; word_chinese: string }
): boolean => {
  const gr = (w.word_greek || '').trim();
  const zh = (w.word_chinese || '').trim();

  // Rule 1: No empty/placeholder values
  if (!gr || !zh || gr === '--' || zh === '--' || gr === 'undefined' || zh === 'undefined') {
    return false;
  }

  // Rule 1b: 人名 / 虚构角色 / 冷门地名一律不出题(见 isBlockedProperName 的注释)
  if (isBlockedProperName(gr)) {
    return false;
  }

  // Rule 2: Cannot contain raw grammar markers, parenthesis flags, or English placeholders in translation
  if (gr.includes('结尾的动词') || gr.includes('变位') || gr.includes('（可能有') || gr.includes('(') || gr.includes(')')) {
    return false;
  }

  // Rule 3: Greek-to-Chinese alignment check
  // - The Greek field must contain Greek characters and must NOT contain Chinese characters
  // - The Chinese field must NOT contain Greek characters
  if (hasChineseCharacters(gr)) {
    return false;
  }
  if (hasGreekCharacters(zh)) {
    return false; // Prevents "Greek translating Greek"
  }
  // Rule 4: Disallow stacked word lists / brain-map enumerations
  // A legitimate word is a single word/phrase; a legitimate sentence has normal sentence structure.
  // Stacks of 3+ commas (e.g. "ίσια, σγουρά, κυματιστά, μαύρα...") or 3+ enumeration marks are banned.
  const commaCountGr = (gr.match(/,/g) || []).length;
  const enumCountZh = (zh.match(/、/g) || []).length;
  if (commaCountGr >= 3 || enumCountZh >= 3) {
    return false;
  }

  // Disallow table/list headers with multiple slashes (e.g. "με / σε / τον, την, το...")
  const slashCountGr = (gr.match(/\//g) || []).length;
  if (slashCountGr >= 2) {
    return false;
  }

  return true;
};

const filterDuplicateTranslations = <T extends { word_greek: string; word_chinese: string }>(list: T[]): T[] => {
  const seenChinese = new Set<string>();
  const seenGreek = new Set<string>();
  const result: T[] = [];
  
  const seenPrompt = new Set<string>();

  list.forEach(w => {
    // 填空题 / 语法题的「答案」天然会重复(冠词 την 全书出现几十次),
    // 拿答案去重会把它们几乎全删光。这类题只按题面自身去重。
    if ((w as any).isCloze || (w as any).isGrammar) {
      const key = grammarNormKey(w.word_greek);
      if (!seenPrompt.has(key)) {
        seenPrompt.add(key);
        result.push(w);
      }
      return;
    }
    const cleanZh = cleanChinese(w.word_chinese);
    const cleanGr = removeGreekAccents(w.word_greek);
    if (!seenChinese.has(cleanZh) && !seenGreek.has(cleanGr)) {
      seenChinese.add(cleanZh);
      seenGreek.add(cleanGr);
      result.push(w);
    }
  });
  
  return result;
};

const getGreeceDateString = () => {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Athens',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    return formatter.format(new Date());
  } catch (e) {
    // 兜底路径。从前这里写的是 `getTime() + getTimezoneOffset()*60000`,
    // 但 getTime() 本来就已经是 UTC 毫秒, 再加一次偏移等于按设备时区又挪了一遍 ——
    // 中国的设备和美国的设备会算出不同的「今天」。而且希腊夏令时是 UTC+3、
    // 冬令时是 UTC+2, 写死 +3 每年冬天都会错一个月。
    // 现在: 先用 UTC 拿到绝对时刻, 再按当月实际的希腊偏移换算。
    const now = new Date();
    const m = now.getUTCMonth() + 1;          // 3 月底~10 月底是夏令时(EEST, +3), 其余 +2
    const offsetHours = (m >= 4 && m <= 9) ? 3 : ((m === 3 || m === 10) ? 3 : 2);
    const greece = new Date(now.getTime() + offsetHours * 3600000);
    return `${greece.getUTCFullYear()}-${String(greece.getUTCMonth() + 1).padStart(2, '0')}-${String(greece.getUTCDate()).padStart(2, '0')}`;
  }
};

interface LevelInfo {
  name: string;
  nameEl: string;
  range: string;
  minPoints: number;
  maxPoints: number;
  icon: string;
  color: string;
  gradient: string;
  glowColor: string;
}

const LEVELS: LevelInfo[] = [
  { name: "青铜级别", nameEl: "Χάλκινο", range: "0 - 50 XP", minPoints: 0, maxPoints: 50, icon: "🥉", gradient: "linear-gradient(135deg, #a77044, #cd7f32)", color: "#CD7F32", glowColor: "rgba(205, 127, 50, 0.3)" },
  { name: "白银级别", nameEl: "Ασημένιο", range: "51 - 100 XP", minPoints: 51, maxPoints: 100, icon: "🥈", gradient: "linear-gradient(135deg, #7f8c8d, #bdc3c7)", color: "#C0C0C0", glowColor: "rgba(192, 192, 192, 0.3)" },
  { name: "黄金级别", nameEl: "Χρυσό", range: "101 - 200 XP", minPoints: 101, maxPoints: 200, icon: "🥇", gradient: "linear-gradient(135deg, #d4af37, #ffd700)", color: "#FFD700", glowColor: "rgba(255, 215, 0, 0.4)" },
  { name: "铂金级别", nameEl: "Πλατινένιο", range: "201 - 400 XP", minPoints: 201, maxPoints: 400, icon: "🏆", gradient: "linear-gradient(135deg, #2b5876, #00ced1)", color: "#00CED1", glowColor: "rgba(0, 206, 209, 0.4)" },
  
  // 钻石 1-3星 (401 - 800 XP, 跨度400分, 每星约133分)
  { name: "钻石 1 星", nameEl: "Διαμάντι 1★", range: "401 - 533 XP", minPoints: 401, maxPoints: 533, icon: "💎🌟", gradient: "linear-gradient(135deg, #00c6ff, #0072ff)", color: "#1E90FF", glowColor: "rgba(30, 144, 255, 0.4)" },
  { name: "钻石 2 星", nameEl: "Διαμάντι 2★", range: "534 - 666 XP", minPoints: 534, maxPoints: 666, icon: "💎🌟🌟", gradient: "linear-gradient(135deg, #00b4db, #0083b0)", color: "#0083B0", glowColor: "rgba(0, 180, 219, 0.5)" },
  { name: "钻石 3 星", nameEl: "Διαμάντι 3★", range: "667 - 800 XP", minPoints: 667, maxPoints: 800, icon: "💎🌟🌟🌟", gradient: "linear-gradient(135deg, #4a00e0, #8e2de2)", color: "#8E2DE2", glowColor: "rgba(142, 45, 226, 0.5)" },
  
  // 王者 1-5星 (801 - 1600 XP, 跨度800分, 每星160分)
  { name: "王者 1 星", nameEl: "Βασιλιάς 1★", range: "801 - 960 XP", minPoints: 801, maxPoints: 960, icon: "👑🌟", gradient: "linear-gradient(135deg, #ff416c, #ff4b2b)", color: "#FF4500", glowColor: "rgba(255, 69, 0, 0.4)" },
  { name: "王者 2 星", nameEl: "Βασιλιάς 2★", range: "961 - 1120 XP", minPoints: 961, maxPoints: 1120, icon: "👑🌟🌟", gradient: "linear-gradient(135deg, #f857a6, #ff5858)", color: "#FF5858", glowColor: "rgba(248, 87, 166, 0.5)" },
  { name: "王者 3 星", nameEl: "Βασιλιάς 3★", range: "1121 - 1280 XP", minPoints: 1121, maxPoints: 1280, icon: "👑🌟🌟🌟", gradient: "linear-gradient(135deg, #eb3349, #f45c43)", color: "#EB3349", glowColor: "rgba(235, 51, 73, 0.5)" },
  { name: "王者 4 星", nameEl: "Βασιλιάς 4★", range: "1281 - 1440 XP", minPoints: 1281, maxPoints: 1440, icon: "👑🌟🌟🌟🌟", gradient: "linear-gradient(135deg, #e65c00, #f9d423)", color: "#E65C00", glowColor: "rgba(230, 92, 0, 0.5)" },
  { name: "王者 5 星", nameEl: "Βασιλιάς 5★", range: "1441 - 1600 XP", minPoints: 1441, maxPoints: 1600, icon: "👑🌟🌟🌟🌟🌟", gradient: "linear-gradient(135deg, #b20a2c, #fffbd5)", color: "#B20A2C", glowColor: "rgba(178, 10, 44, 0.6)" },
  
  // 至尊荣耀 1-10星 (1601 - 3600+ XP, 每星200分)
  { name: "至尊荣耀 1 星", nameEl: "Υπέρτατη Δόξα 1★", range: "1601 - 1800 XP", minPoints: 1601, maxPoints: 1800, icon: "🔱🌟", gradient: "linear-gradient(135deg, #f953c6, #b91d73)", color: "#F953C6", glowColor: "rgba(249, 83, 198, 0.5)" },
  { name: "至尊荣耀 2 星", nameEl: "Υπέρτατη Δόξα 2★", range: "1801 - 2000 XP", minPoints: 1801, maxPoints: 2000, icon: "🔱🌟🌟", gradient: "linear-gradient(135deg, #da22ff, #9733ee)", color: "#DA22FF", glowColor: "rgba(218, 34, 255, 0.5)" },
  { name: "至尊荣耀 3 星", nameEl: "Υπέρτατη Δόξα 3★", range: "2001 - 2200 XP", minPoints: 2001, maxPoints: 2200, icon: "🔱🌟🌟🌟", gradient: "linear-gradient(135deg, #7f00ff, #e100ff)", color: "#7F00FF", glowColor: "rgba(127, 0, 255, 0.5)" },
  { name: "至尊荣耀 4 星", nameEl: "Υπέρτατη Δόξα 4★", range: "2201 - 2400 XP", minPoints: 2201, maxPoints: 2400, icon: "🔱🌟🌟🌟🌟", gradient: "linear-gradient(135deg, #833ab4, #fd1d1d)", color: "#FD1D1D", glowColor: "rgba(253, 29, 29, 0.5)" },
  { name: "至尊荣耀 5 星", nameEl: "Υπέρτατη Δόξα 5★", range: "2401 - 2600 XP", minPoints: 2401, maxPoints: 2600, icon: "🔱🌟🌟🌟🌟🌟", gradient: "linear-gradient(135deg, #fc00ff, #00dbde)", color: "#FC00FF", glowColor: "rgba(252, 0, 255, 0.6)" },
  { name: "至尊荣耀 6 星", nameEl: "Υπέρτατη Δόξα 6★", range: "2601 - 2800 XP", minPoints: 2601, maxPoints: 2800, icon: "🔱🌟🌟🌟🌟🌟🌟", gradient: "linear-gradient(135deg, #11998e, #38ef7d)", color: "#11998E", glowColor: "rgba(17, 153, 142, 0.6)" },
  { name: "至尊荣耀 7 星", nameEl: "Υπέρτατη Δόξα 7★", range: "2801 - 3000 XP", minPoints: 2801, maxPoints: 3000, icon: "🔱🌟🌟🌟🌟🌟🌟🌟", gradient: "linear-gradient(135deg, #3a1c71, #d76d77, #ffaf7b)", color: "#D76D77", glowColor: "rgba(215, 109, 119, 0.6)" },
  { name: "至尊荣耀 8 星", nameEl: "Υπέρτατη Δόξα 8★", range: "3001 - 3200 XP", minPoints: 3001, maxPoints: 3200, icon: "🔱🌟🌟🌟🌟🌟🌟🌟🌟", gradient: "linear-gradient(135deg, #20002c, #cbb4d4)", color: "#CBB4D4", glowColor: "rgba(203, 180, 212, 0.6)" },
  { name: "至尊荣耀 9 星", nameEl: "Υπέρτατη Δόξα 9★", range: "3201 - 3400 XP", minPoints: 3201, maxPoints: 3400, icon: "🔱🌟🌟🌟🌟🌟🌟🌟🌟🌟", gradient: "linear-gradient(135deg, #0f0c29, #302b63, #24243e)", color: "#302B63", glowColor: "rgba(48, 43, 99, 0.7)" },
  { name: "至尊荣耀 10 星 · 终极星耀", nameEl: "Υπέρτατη Δόξα 10★ (Ultimate)", range: "3401+ XP", minPoints: 3401, maxPoints: 99999, icon: "🔱🌟🌟🌟🌟🌟🌟🌟🌟🌟🌟", gradient: "linear-gradient(135deg, #f12711, #f5af19)", color: "#F5AF19", glowColor: "rgba(245, 175, 25, 0.8)" }
];

const getLevelInfo = (pts: number): LevelInfo => {
  return getScoutLevelInfo(pts) as unknown as LevelInfo;
};

interface WritingSpeakingChallenge {
  id: number;
  examLevel: 'A1' | 'A2';
  type: 'writing' | 'speaking';
  titleCn: string;
  titleGr: string;
  promptCn: string;
  promptGr: string;
  sceneCards?: { icon: string; title: string; descGr: string; descCn: string }[];
  checklist: string[];
  vocab: string[];
  modelAnswer: string;
  wordCountInfo: string;
}

const WRITING_SPEAKING_CHALLENGES: WritingSpeakingChallenge[] = [
  {
    id: 300001,
    examLevel: 'A2',
    type: 'writing',
    titleCn: '暑假感谢信',
    titleGr: 'Γράμμα Ευχαριστίας για τις Διακοπές',
    promptCn: '你在朋友海边的家里度过了暑假。写一封信感谢他，告诉他你的近况，并邀请他来你居住的城市做客。（要求 80-100 字，署名使用 Δημήτρης 或 Καίτη）',
    promptGr: 'Περάσατε τις καλοκαιρινές διακοπές στο σπίτι του φίλου σας στη θάλασσα. Γράφετε ένα γράμμα, για να τον ευχαριστήσετε, να του πείτε τα νέα σας και να τον προσκαλέσετε να σας επισκεφτεί στην πόλη που μένετε. (80-100 λέξεις). ΠΡΟΣΕΞΤΕ: υπογράψτε με το όνομα Δημήτρης ή Καίτη.',
    checklist: [
      '感谢对方的热情招待 (Ευχαριστώ για τη φιλοξενία)',
      '描述海边度假的快乐时光 (Περάσαμε υπέροχα στη θάλασσα)',
      '汇报你最近在做什么 (Τώρα είμαι πίσω στην πόλη...)',
      '邀请对方来你的城市做客 (Σε προσκαλώ να έρθεις...)',
      '正确署名为 Δημήτρης 或 Καίτη (Δημήτρης / Καίτη)'
    ],
    vocab: [
      'ευχαριστώ (谢谢)',
      'φιλοξενία (招待/款待)',
      'καλοκαίρι (夏天/暑假)',
      'θάλασσα (海/海洋)',
      'προσκαλώ (邀请)',
      'επισκέπτομαι (拜访/访问)'
    ],
    modelAnswer: 'Αγαπητέ μου Νίκο,\nΣου γράφω αυτό το γράμμα για να σε ευχαριστήσω πολύ για τη φιλοξενία στο όμορφο σπίτι σου στη θάλασσα. Περάσαμε υπέροχες καλοκαιρινές διακοπές μαζί! Μου άρεσε πολύ το κολύμπι και το καλό φαγητό.\nΤώρα είμαι πίσω στην Αθήνα. Άρχισα πάλι τα μαθήματα στο σχολείο και έχω πολύ διάβασμα. Όλα τα νέα μου είναι καλά.\nΘέλω πολύ να σε προσκαλέσω να έρθεις να με επισκεφτείς στην πόλη μου τον επόμενο μήνα. Μπορείς να μείνεις στο σπίτι μου.\nΣε περιμένω!\nΦιλιά,\nΔημήτρης',
    wordCountInfo: '字数: 84 字 (符合 80-100 字要求)'
  },
  {
    id: 300002,
    examLevel: 'A2',
    type: 'writing',
    titleCn: '咨询希腊语水平考试',
    titleGr: 'Ερωτήσεις για τις Εξετάσεις Ελληνομάθειας',
    promptCn: '你学习希腊语有一段时间了，想要参加希腊语水平考试。但是你想咨询几个问题。发一封电子邮件给考试部门的主管，询问相关信息（考试日期、报名费用、考点位置等）。（要求 100-120 字，请使用礼貌性笔吻，不要签写自己的真实姓名）',
    promptGr: 'Εδώ και αρκετό καιρό κάνετε μαθήματα ελληνικών και θέλετε να δώσετε εξετάσεις στην ελληνική γλώσσα. Θέλετε, όμως, να κάνετε μερικές ερωτήσεις. Στέλνετε ένα ηλεκτρονικό μήνυμα στον διευθυντή του τμήματος που κάνει τις εξετάσεις και ζητάτε πληροφορίες (ημερομηνίες, χρήματα, εξεταστικά κέντρα κτλ.). (100-120 λέξεις). ΠΡΟΣΕΞΤΕ: μην υπογράψετε με το όνομά σας.',
    checklist: [
      '礼貌地称呼考试部门的主管 (Αξιότιμε κύριε Διευθυντά)',
      '说明写信目的：报名参加 A2 考试 (Θέλω να δώσω εξετάσεις)',
      '具体询问考试的具体日期 (Ποιες είναι οι ακριβείς ημερομηνίες;)',
      '询问报名费用及支付方式 (Πόσο κοστίζει; Πώς μπορώ να πληρώσω;)',
      '询问雅典或其他地方的考点设置 (Πού είναι τα εξεταστικά κέντρα;)',
      '使用商务礼貌结尾署匿名 (Με εκτίμηση, Γιώργος Παπαδόπουλος)'
    ],
    vocab: [
      'διευθυντής (主管/经理)',
      'εξετάσεις (考试/测试)',
      'πληροφορίες (信息/资料)',
      'ημερομηνία (日期)',
      'χρήματα (金钱/费用)',
      'εξεταστικό κέντρο (考点/测试中心)'
    ],
    modelAnswer: 'Αξιότιμε κύριε Διευθυντά,\nΣας στέλνω αυτό το μήνυμα γιατί κάνω μαθήματα ελληνικών εδώ και ένα χρόνο και θέλω να δώσω εξετάσεις για το πιστοποιητικό ελληνομάθειας A2. Θα ήθελα, όμως, να σας κάνω μερικές ερωτήσεις για τη διαδικασία.\nΠρώτον, θα ήθελα να μάθω ποιες είναι οι ακριβείς ημερομηνίες των εξετάσεων φέτος. Επίσης, πόσο κοστίζει η συμμετοχή στις εξετάσεις και πώς μπορώ να κάνω την πληρωμή;\nΤέλος, μπορείτε να μου πείτε πού είναι τα εξεταστικά κέντρα στην Αθήνα;\nΣας ευχαριστώ πολύ για τον χρόνο σας και περιμένω την απάντησή σας.\nΜε εκτίμηση,\nΓιώργος Παπαδόπουλος',
    wordCountInfo: '字数: 101 字 (符合 100-120 字要求)'
  },
  {
    id: 300003,
    examLevel: 'A1',
    type: 'writing',
    titleCn: '度假相册描述',
    titleGr: 'Περιγραφή Φωτογραφιών Διακοπών',
    promptCn: '你有度假的照片并把它们放入相册。在照片旁写下照片中能看到什么，描述照片里的景色、人物及天气。（要求 50-60 字）',
    promptGr: 'Έχεις φωτογραφίες από τις διακοπές σου και τις βάζεις στο άλμπουμ. Δίπλα στις φωτογραφίες από τις διακοπές γράφεις τι βλέπουμε σε κάθε φωτογραφία. Γράψε συνολικά 50-60 λέξεις.',
    sceneCards: [
      {
        icon: '🏡🌺🌳',
        title: 'Φωτογραφία 1 · 照片一：爷爷在乡下的房子',
        descGr: 'Το σπίτι του παππού στο χωριό, με κόκκινα λουλούδια και μεγάλα πράσινα δέντρα.',
        descCn: '画面内容：乡下漂亮的房子，门外盛开着许多红色的花朵和高大的绿树。'
      },
      {
        icon: '🏖️☀️🏊‍♂️',
        title: 'Φωτογραφία 2 · 照片二：和哥哥在海边游泳',
        descGr: 'Στη θάλασσα με τον αδερφό μου· ο καιρός είναι καλός, έχει λιακάδα και κολυμπάμε.',
        descCn: '画面内容：晴朗炎热的夏日海滩，我和哥哥正在海里游泳、在沙滩上玩耍。'
      }
    ],
    checklist: [
      '描述房屋和周围自然景色 (Αυτό είναι το σπίτι του παππού μου)',
      '描述当时的天气或活动 (Κάνει ζέστη / Έχει λιακάδα / Κολυμπάμε)',
      '表达个人感受：很美丽、很快乐 (Είναι πολύ όμορφα / Μας αρέσει πολύ)'
    ],
    vocab: [
      'φωτογραφία (照片)',
      'διακοπές (假期/度假)',
      'σπίτι (房子/家)',
      'λουλούδια (花朵)',
      'δέντρα (树木)',
      'καιρός (天气)'
    ],
    modelAnswer: 'Αυτό είναι το σπίτι του παππού μου στο χωριό. Έξω έχει πολλά κόκκινα λουλούδια και μεγάλα πράσινα δέντρα. Είναι πολύ όμορφο. Εδώ είμαι εγώ με τον αδερφό μου στη θάλασσα. Ο καιρός είναι πολύ καλός και έχει ζέστη. Κολυμπάμε κάθε μέρα. Μας αρέσει πολύ να παίζουμε στην άμμο.',
    wordCountInfo: '字数: 53 字 (符合 50-60 字要求)'
  },
  {
    id: 300004,
    examLevel: 'A1',
    type: 'writing',
    titleCn: '暑假写给朋友的短信',
    titleGr: 'Γράμμα σε μία Φίλη',
    promptCn: '你正在岛上度假，写一封简短的信给你的朋友，告诉她你过得怎么样，描述你每天的活动和天气，并表达对她的想念。（要求 50-60 字，署名使用匿名）',
    promptGr: 'Είσαι διακοπές και γράφεις ένα γράμμα σε μία φίλη σου, για να πεις πώς περνάς. Γράψε συνολικά 50-60 λέξεις. ΠΡΟΣΕΞΤΕ: μην υπογράψετε με το όνομά σας.',
    checklist: [
      '亲切问候朋友 (Μαίρη γεια σου)',
      '说明你现在在哪里度假 (Είμαι για διακοπές στη Νάξο...)',
      '描述度假活动：游泳、去餐馆 (Κάθε πρωί πηγαίνουμε στην παραλία...)',
      '表达对朋友的思念 (Μου λείπεις πολύ)',
      '署写一个假名字 (Φιλιά, Άννα)'
    ],
    vocab: [
      'νησί (岛屿)',
      'παραλία (海滩/沙滩)',
      'κολύμπι (游泳)',
      'ταβέρνα (餐馆/酒馆)',
      'λείπω (想念/铺底)',
      'σύντομα (很快/不久)'
    ],
    modelAnswer: 'Μαίρη γεια σου,\nΣου γράφω από τη Νάξο όπου είμαι για διακοπές με την οικογένειά μου. Περνάω υπέροχα εδώ! Κάθε πρωί πηγαίνουμε στην παραλία για κολύμπι και το βράδυ τρώμε νόστιμο φαγητό στις ταβέρνες. Ο καιρός είναι πολύ ζεστός. Μου λείπεις πολύ και θέλω να σε δω σύντομα.\nΦιλιά,\nΆννα',
    wordCountInfo: '字数: 57 字 (符合 50-60 字要求)'
  },
  {
    id: 300005,
    examLevel: 'A2',
    type: 'speaking',
    titleCn: '口语真题：个人介绍与沟通',
    titleGr: 'Προσωπική Συνέντευξη & Επικοινωνία',
    promptCn: '口语部分第一部分：主考官将对你进行基本提问。请尝试对以下问题给出详细、连贯的希腊语回答。（模拟真实考场答题）',
    promptGr: 'Πώς λέγεστε; Από πού είστε; Ποια είναι τα χόμπι σας; Μιλήστε μου για την οικογένειά σας. Σας αρέσει που μαθαίνετε ελληνικά; Γιατί;',
    checklist: [
      '清晰表达自己的名字与年龄 (Με λένε... Είμαι... χρονών)',
      '说明自己来自哪里、现居地 (Είμαι από την Κίνα...)',
      '具体阐述自己的兴趣爱好与闲暇活动 (Στον ελεύθερο χρόνο μου...)',
      '介绍家庭人数及父母、兄弟姐妹 (Στην οικογένειά μου είμαστε...)',
      '表达对学习希腊语的看法 (Μου αρέσει να μαθαίνω ελληνικά γιατί...)'
    ],
    vocab: [
      'όνομα (名字)',
      'χόμπι (爱好)',
      'οικογένεια (家庭)',
      'αδερφός (兄弟)',
      'ελεύθερος χρόνος (闲暇时间)',
      'ενδιαφέρον (有趣/有意义)'
    ],
    modelAnswer: 'Με λένε Λέον. Είμαι από την Κίνα αλλά μένω στην Αθήνα. Είμαι δώδεκα χρονών. Στον ελεύθερο χρόνο μου, μου αρέσει πολύ να παίζω ποδόσφαιρο με τους φίλους μου και να διαβάζω βιβλία. Στην οικογένειά μου είμαστε τέσσερα άτομα: ο πατέρας μου, η μητέρα μου, ο αδερφός μου κι εγώ. Μας αρέσει να κάνουμε βόλτες μαζί τα Σαββατοκύριακα. Μου αρέσει πολύ να μαθαίνω ελληνικά γιατί είναι μια πολύ ενδιαφέρουσα γλώσσα και θέλω να μιλάω με τους συμμαθητές μου.',
    wordCountInfo: '口语模范表达朗读时长约 45 秒'
  },
  {
    id: 300006,
    examLevel: 'A2',
    type: 'speaking',
    titleCn: '口语真题：看图说话与表达',
    titleGr: 'Περιγραφή Εικόνας (Αθλητές)',
    promptCn: '口语部分第二部分：仔细观察下方场景画面，描述图中的人物、他们的动作、他们所处的位置以及他们的情绪感受，并表达你对该项运动的喜好。（请参考画面卡片与大纲词汇提示）',
    promptGr: 'Τι βλέπετε στην εικόνα; Περιγράψτε τους αθλητές. Πού βρίσκονται; Ποια είναι τα συναισθήματά τους; Σας αρέσει ο αθλητισμός; Ποιο άθλημα σας αρέσει περισσότερο; Γιατί;',
    sceneCards: [
      {
        icon: '🏟️🏃‍♂️🏃‍♀️',
        title: 'Εικόνα · 考题画面：体育场跑道上的两名年轻运动员',
        descGr: 'Δύο νέοι αθλητές (ένα αγόρι και ένα κορίτσι) φοράνε αθλητικά ρούχα και τρέχουν μαζί σε ένα μεγάλο γήπεδο / στάδιο. Είναι λίγο κουρασμένοι αλλά χαμογελαστοί και πολύ χαρούμενοι.',
        descCn: '画面细节：① 人物：一男一女两名年轻运动员（ένα αγόρι και ένα κορίτσι）；② 穿着与动作：身穿运动服（αθλητικά ρούχα），正在大型体育场跑道上并肩跑步（τρέχουν στο γήπεδο）；③ 神态与心情：流汗略显疲惫，但满脸笑容、充满喜悦与自豪（κουρασμένοι αλλά χαρούμενοι και περήφανοι）。'
      }
    ],
    checklist: [
      '描述图中的主要人物（两个运动员，一男一女） (Βλέπω δύο αθλητές...)',
      '描述他们正在做的事情：跑步锻炼 (Τρέχουν στο γήπεδο)',
      '描述他们的穿着（运动服饰） (Φορούν αθλητικά ρούχα)',
      '分析他们此时的情绪：疲倦但喜悦 (Κουρασμένοι αλλά χαρούμενοι)',
      '表达自己对体育运动的看法和最喜欢的项目 (Μου αρέσει ο αθλητισμός / Προτιμώ το μπάσκετ)'
    ],
    vocab: [
      'αθλητής / αθλήτρια (运动员)',
      'γήπεδο / στάδιο (体育场/球场)',
      'τρέχω (跑步)',
      'συναίσθημα (情绪/感受)',
      'χαρούμενος (快乐的)',
      'υγεία (健康)'
    ],
    modelAnswer: 'Στην εικόνα βλέπω δύο αθλητές, ένα αγόρι και ένα κορίτσι, που τρέχουν σε ένα μεγάλο γήπεδο. Φορούν αθλητικά ρούχα. Φαίνονται πολύ κουρασμένοι αλλά χαρούμενοι γιατί κάνουν αυτό που αγαπούν. Πιστεύω ότι νιώθουν περήφανοι για την προσπάθειά τους. Προσωπικά, μου αρέσει πολύ ο αθλητισμός. Παίζω μπάσκετ τρεις φορές την εβδομάδα με τους φίλους μου. Με βοηθάει να είμαι υγιής και να έχω ενέργεια.',
    wordCountInfo: '口语模范表达朗读时长约 40 秒'
  }
];



export default function StudentApp() {
  const [activeModule, setActiveModule] = useState<'dashboard' | 'daily_reading' | 'matching' | 'spelling' | 'quiz' | 'truefalse' | 'translation_gr_zh' | 'translation_zh_gr' | 'writing_speaking' | 'glossary_review' | 'grammar_drill'>('dashboard');
  
  // Grammar & Dialogue Drill States (v2.0 单元核心技能与语法/情景日常特训 - 4大题型 + 错后平行追问防盲点)
  const [grammarDrillIndex, setGrammarDrillIndex] = useState(0);
  const [selectedGrammarOption, setSelectedGrammarOption] = useState<string | null>(null);
  const [userGrammarInput, setUserGrammarInput] = useState('');
  const [isGrammarChecked, setIsGrammarChecked] = useState(false);
  const [isGrammarCorrect, setIsGrammarCorrect] = useState(false);
  const [showGrammarTip, setShowGrammarTip] = useState(false);
  const [grammarDrillScore, setGrammarDrillScore] = useState(0);
  const [grammarFollowUpDrill, setGrammarFollowUpDrill] = useState<any | null>(null);
  const [grammarWrongUnlockAt, setGrammarWrongUnlockAt] = useState<number>(0);
  const [tfWrongUnlockAt, setTfWrongUnlockAt] = useState<number>(0);
  const [isSemanticChecking, setIsSemanticChecking] = useState<boolean>(false);
  const [semanticPassNote, setSemanticPassNote] = useState<string | null>(null);
  const semanticJudgeCacheRef = React.useRef<Map<string, { equivalent: boolean; reasonZh: string }>>(new Map());

  // Glossary Review States (单词表每日必做复习)
  const [glossaryIndex, setGlossaryIndex] = useState(0);
  const [userGlossaryInput, setUserGlossaryInput] = useState('');
  const [glossaryChecked, setGlossaryChecked] = useState(false);
  const [isCorrectGlossaryInput, setIsCorrectGlossaryInput] = useState(false);
  const [isGlossaryRevealed, setIsGlossaryRevealed] = useState(false);
  const [glossarySkippedIds, setGlossarySkippedIds] = useState<string[]>([]);
  const [glossaryScore, setGlossaryScore] = useState(0);
  const [glossaryMistakes, setGlossaryMistakes] = useState(0);
  const [glossaryWrongAttempt, setGlossaryWrongAttempt] = useState(false);
  const [showGlossaryTip, setShowGlossaryTip] = useState(false);
  
  // Writing and Speaking challenge states
  const [currentChallengeIndex, setCurrentChallengeIndex] = useState(0);
  const [userWritingInput, setUserWritingInput] = useState('');
  const [showChallengeTip, setShowChallengeTip] = useState(false);
  
  // Selected review date (defaults to today in Greece timezone, interactive)
  const [selectedDateStr, setSelectedDateStr] = useState<string>(getGreeceDateString);

  /**
   * 2026-11-18 修复「exam_questions.json 每天霸占各模块第 1 题」的 Bug:
   * exam_questions.json 全文件只有 36 道静态样题（其中 A2 汉译希仅 1 道、A2 希译汉仅 2 道、A2 拼写仅 2 道）。
   * 旧逻辑每天必抽 1 道并放在数组第 0 位 (`[...examItems, ...regularItems]`)，导致「不要在网上用你父母的卡付款。」
   * 和「Το διαδίκτυο μορφώνει...」天天霸占第一题，完全绕过艾宾浩斯遗忘曲线。
   * 现改为：
   *   1) 合并 A1 + A2 已学完真题池，不再锁死单一级；
   *   2) 引入 14 天冷却期（EXAM_COOLDOWN_DAYS = 14）：任何一道静态真题 14 天内最多只允许出现 1 次；
   *      处于冷却期时直接返回空数组，把题位 100% 交还给当日艾宾浩斯复习单元！
   */
  // 2026-11-29 升级：下线旧 A1/A2 静态真题插播，原真题位全面升级为「示范中学启蒙题」+ 翻译大类「2–3 句微阅读分析热身（80 题）」
  const getDailyExams = (_level: string, _type: string, _count: number = 1) => {
    void examQuestionsData;
    return [];
  };

  const [microReadSelectedOpt, setMicroReadSelectedOpt] = useState<number | null>(null);

  const [allVocab, setAllVocab] = useState<Word[]>([]);
  const [unitStudyDates, setUnitStudyDates] = useState<Record<string, string>>({});
  const [activatedDates, setActivatedDates] = useState<Record<number, string>>({});
  const [score, setScore] = useState<number>(() => {
    return parseInt(localStorage.getItem('leon_score') || '0', 10);
  });
  const [dbStatus, setDbStatus] = useState<DbConnectionStatus>('connecting');
  const [alternativeTranslations, setAlternativeTranslations] = useState<Record<string, string[]>>({});
  const [userFeedbackList, setUserFeedbackList] = useState<any[]>([]);
  const [disabledWords, setDisabledWords] = useState<string[]>([]);
  const [pageMarksState, setPageMarksState] = useState<PageMark[]>([]);
  const answerLogRef = React.useRef<any[]>([]);
  // 仅保存「今天之前（d < 今日）」的历史作答记录，供 3 天真实防重与错题次日加练使用；
  // 刻意排除今日实时写入的记录，防止孩子做题中途 4 秒落盘回声触发题池重洗牌！
  const [pastAnswerLog, setPastAnswerLog] = useState<any[]>(() => {
    try {
      const today = getGreeceDateString();
      const raw = JSON.parse(localStorage.getItem('leon_answer_log') || '[]');
      return Array.isArray(raw) ? raw.filter((e: any) => e?.d && e.d < today) : [];
    } catch { return []; }
  });
  const pastAnswerLogSigRef = React.useRef<string>('');
  const [vocabSrsState, setVocabSrsState] = useState<Record<string, any>>(() => {
    try { return JSON.parse(localStorage.getItem('leon_vocab_srs') || '{}'); } catch { return {}; }
  });
  const vocabSrsSigRef = React.useRef<string>('');
  const [mistakeLedgerState, setMistakeLedgerState] = useState<Record<string, any>>(() => {
    try { return JSON.parse(localStorage.getItem('leon_mistake_ledger') || '{}'); } catch { return {}; }
  });
  const mistakeLedgerSigRef = React.useRef<string>('');
  const questionStartRef = React.useRef<number>(Date.now());
  const saveTimerRef = React.useRef<any>(null);
  // 报错弹窗：先问原因，再决定怎么处理（使用原生 <dialog> 模态框 + 超时 REST 直连兜底）
  const [feedbackCtx, setFeedbackCtx] = useState<null | {
    questionId: any; greek: string; expected: string; userTyped: string;
  }>(null);
  const [feedbackTypedAnswer, setFeedbackTypedAnswer] = useState('');
  const [feedbackNote, setFeedbackNote] = useState('');
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
  const [feedbackSubmitError, setFeedbackSubmitError] = useState<string | null>(null);
  const [feedbackToast, setFeedbackToast] = useState<{ msg: string; tone?: 'success' | 'warn' } | null>(null);
  const feedbackDialogRef = React.useRef<HTMLDialogElement | null>(null);
  const feedbackBackdropPressedRef = React.useRef(false);
  const feedbackToastTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [submittedFeedbackIds, setSubmittedFeedbackIds] = useState<Record<string, boolean>>({});

  const showFeedbackToast = React.useCallback(
    (msg: string, opts?: { tone?: 'success' | 'warn'; durationMs?: number }) => {
      setFeedbackToast({ msg, tone: opts?.tone || 'success' });
      if (feedbackToastTimerRef.current) clearTimeout(feedbackToastTimerRef.current);
      feedbackToastTimerRef.current = setTimeout(
        () => setFeedbackToast(null),
        opts?.durationMs ?? 5000
      );
    },
    []
  );

  const closeFeedbackModal = React.useCallback(() => {
    if (feedbackSubmitting) return;
    setFeedbackCtx(null);
    setFeedbackNote('');
    setFeedbackTypedAnswer('');
    setFeedbackSubmitError(null);
  }, [feedbackSubmitting]);

  useEffect(() => {
    const dlg = feedbackDialogRef.current;
    if (!dlg) return;
    if (feedbackCtx) {
      if (!dlg.open) {
        try {
          dlg.showModal();
        } catch {
          dlg.setAttribute('open', '');
        }
      }
    } else if (dlg.open) {
      dlg.close();
    }
  }, [feedbackCtx]);

  useEffect(() => {
    return () => {
      if (feedbackToastTimerRef.current) clearTimeout(feedbackToastTimerRef.current);
    };
  }, []);

  const isFeedbackSubmitted = (key: string | number | undefined | null): boolean => {
    if (key === undefined || key === null || key === '') return false;
    return !!submittedFeedbackIds[String(key)];
  };

  const [showRulesModal, setShowRulesModal] = useState(false);
  const [expandedUnits, setExpandedUnits] = useState<Record<string, boolean>>({});
  const [expandedSubsections, setExpandedSubsections] = useState<Record<string, boolean>>({});
  const [completedModulesForDate, setCompletedModulesForDate] = useState<string[]>([]);
  const [dailyReadingState, setDailyReadingState] = useState<DailyReadingState>(() => getCurrentSharedState().daily_reading || {});
  /** 第三个模块：有没读过的短文就是阅读，库存用完换回判断题 */
  const slotThree = thirdModule(getGreeceDateString(), completedModulesForDate, readingsLeft(dailyReadingsIndex, dailyReadingState));

  const toggleUnit = (key: string) => {
    setExpandedUnits(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  const toggleSubsection = (key: string) => {
    setExpandedSubsections(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  // Trial-and-error state trackers for learning assistance (hints triggered after mistakes)
  const [matchErrors, setMatchErrors] = useState<Record<number, number>>({});
  
  // Matching Game States (Restored)
  const [matchingRound, setMatchingRound] = useState(0);
  const [matchedIds, setMatchedIds] = useState<number[]>([]);
  const [selectedGreekId, setSelectedGreekId] = useState<number | null>(null);
  const [selectedChineseId, setSelectedChineseId] = useState<number | null>(null);
  const [matchingPool, setMatchingPool] = useState<Word[]>([]);
  /**
   * 补做模式下「屏幕上这是第几组」对应「原本是第几组」的对照表。
   * 补做时组号从 0 重新数, 没有这张表就会拿新组号去销账, 销错人。
   */
  const [matchingRoundMap, setMatchingRoundMap] = useState<number[] | null>(null);
  const [matchingGreek, setMatchingGreek] = useState<Word[]>([]);
  const [matchingChinese, setMatchingChinese] = useState<Word[]>([]);
  const [wrongMatch, setWrongMatch] = useState(false);
  
  const [spellingMistakes, setSpellingMistakes] = useState(0);
  const [spellingWrongFlash, setSpellingWrongFlash] = useState(false);
  
  const [quizMistakes, setQuizMistakes] = useState(0);
  const [wrongOptionsSelected, setWrongOptionsSelected] = useState<string[]>([]);
  
  const [transGrZhMistakes, setTransGrZhMistakes] = useState(0);
  const [transGrZhWrongAttempt, setTransGrZhWrongAttempt] = useState(false);
  
  const [transZhGrMistakes, setTransZhGrMistakes] = useState(0);
  const [transZhGrWrongAttempt, setTransZhGrWrongAttempt] = useState(false);

  /* ============================================================
   * 「提示要熬出来，答案要更熬」—— 分级解锁 (v2.6.0)
   *
   * 家长要求: 不许一进题就点提示。必须
   *   1) 在这道题上**真的答错够次数**, 而且
   *   2) 在这道题上**待够 3 秒**,
   * 才给看提示; 看完提示之后, 还要再错够次数、再等 3 秒, 才给看答案。
   *
   * 第 2 条是专门防「乱敲几个错答案骗提示」的 —— 错得再快也绕不过秒表。
   *
   * 2026-09-09 调整: 原来是「错 5 次 + 熬 10 秒」, 孩子嫌太久, 在那儿一直敲键盘出气。
   * 家长拍板: 秒表留着但砍到 3 秒, 次数减半(开放题 5->3, 选项题 = ⌈(选项数-1)/2⌉)。
   * 门还在, 只是不再把人晾在那儿。
   * ============================================================ */
  /** 看提示前, 这道题至少要待满多少毫秒 */
  const HINT_MIN_MS = 3000;
  /** 看完提示之后, 再等多少毫秒才给看答案 */
  const ANSWER_MIN_MS = 3000;
  /** 拼字题仍需试错；开放翻译与单词表允许思考 3 秒后直接点词根/语法线索，看完线索再试至少 1 次才给看答案（杜绝为凑 3 次错误乱敲联想词） */
  const OPEN_TRY_NEED = 3;
  const OPEN_ANSWER_TRY_NEED = 1;

  /** 本题是什么时候出现在屏幕上的 —— 题号一变就重置(见下面那个统一 effect) */
  const [qStartAt, setQStartAt] = useState<number>(() => Date.now());
  /** 本题的提示是什么时候点开的; null = 还没看过提示 */
  const [hintOpenedAt, setHintOpenedAt] = useState<number | null>(null);
  /** 点开提示那一刻已经错了几次 —— 用来算「看完提示之后又错了几次」 */
  const [mistakesAtHint, setMistakesAtHint] = useState(0);
  /** 每半秒跳一下, 好让按钮上的倒计时真的在走 */
  const [gateTick, setGateTick] = useState<number>(() => Date.now());

  useEffect(() => {
    if (activeModule === 'dashboard') return;
    const t = setInterval(() => setGateTick(Date.now()), 500);
    return () => clearInterval(t);
  }, [activeModule]);

  // 一回首页就撤掉补做快照: 否则首页统计的「今天一共多少题」会跟着补做子集缩水。
  // 快照在下次 startModule 时按当时的欠账重新算, 不会丢。
  useEffect(() => {
    if (activeModule === 'dashboard') {
      setMakeupSnapshot(null);
    } else {
      dispatchTimerGuardCheck({
        zoneGroup: 'practice',
        zoneTarget: 'block:block_web',
        allowUnstarted: true,
      });
    }
  }, [activeModule]);

  /**
   * 「看提示」放不放行。
   * @param wrongTries 本题已经答错几次
   * @param need       这类题要错几次才够: 开放输入题 3 次;
   *                   选项题 = ⌈(选项数 - 1) / 2⌉;
   *                   只能提交一次的题(判断题/语法题)传 0, 只剩时间这一道锁。
   */
  const hintGate = (wrongTries: number, need: number) => {
    const secLeft = Math.max(0, Math.ceil((HINT_MIN_MS - (gateTick - qStartAt)) / 1000));
    const tryLeft = Math.max(0, need - wrongTries);
    return { unlocked: tryLeft === 0 && secLeft === 0, secLeft, tryLeft };
  };

  /**
   * 「看答案」放不放行 —— 比提示还严一层:
   * 必须先看过提示, 看完之后再错够次数, 并且从点开提示那一刻起再等满 3 秒。
   * @param wrongTries 本题到现在一共错了几次(函数内部会自己减掉看提示前的那些)
   */
  const answerGate = (wrongTries: number, need: number) => {
    if (hintOpenedAt === null) {
      return { unlocked: false, secLeft: Math.ceil(ANSWER_MIN_MS / 1000), tryLeft: need, noHint: true };
    }
    const secLeft = Math.max(0, Math.ceil((ANSWER_MIN_MS - (gateTick - hintOpenedAt)) / 1000));
    const tryLeft = Math.max(0, need - Math.max(0, wrongTries - mistakesAtHint));
    return { unlocked: tryLeft === 0 && secLeft === 0, secLeft, tryLeft, noHint: false };
  };

  /** 锁着的时候按钮上写什么 —— 把「还差几次、还差几秒」明明白白摆出来 */
  const gateLabel = (g: { tryLeft: number; secLeft: number }, what: string) => {
    if (g.tryLeft > 0 && g.secLeft > 0) return `🔒 再试 ${g.tryLeft} 次 · 还要 ${g.secLeft} 秒`;
    if (g.tryLeft > 0) return `🔒 再试 ${g.tryLeft} 次才能看${what}`;
    return `🔒 还要 ${g.secLeft} 秒才能看${what}`;
  };

  /** 点开提示: 记下时刻和当时的错误数, 后面「看答案」按这个起算 */
  const openHint = (currentMistakes: number, setter: (v: boolean) => void) => {
    setHintOpenedAt(Date.now());
    setMistakesAtHint(currentMistakes);
    setter(true);
  };

  /* ============================================================
   * 开放输入题「答错了」统一怎么处理 (2026-09-27)
   *
   * 家长原话:「我不希望孩子总有一种, 只要题不会, 就是题出了错了的那种感觉。」
   * 查云端做题记录, 9/20–9/27 希→中翻译里有 312 次间隔不到 0.6 秒的连续提交。三个原因:
   *   1) 希→中 / 中→希两个模块答错时**屏幕上什么都不显示**, 孩子以为按钮没反应, 就一直按;
   *   2) 同一个错答案连按也算「又错一次」, 按 3 下就把提示刷出来了, 不用动脑;
   *   3) 他写的常常是意思相近的另一个真词, 系统只说错, 他就认定是题错了。
   * 现在: 答错一定有一句话; 同一个答案再交不算次数; 是另一个真词就直接点破。
   * ============================================================ */
  const [attemptNote, setAttemptNote] = useState<{ kind: 'same' | 'other' | 'wrong'; text: string } | null>(null);
  /** 本题上一次交的错答案(归一化后), 用来认出「同一个答案又按了一遍」 */
  const lastWrongKeyRef = React.useRef<string>('');
  /** 跨题检测连续重复敲同一个敷衍词（如连续多题都打「嫉妒」「我」套提示） */
  const crossQuestionProbeRef = React.useRef<{ key: string; streak: number }>({ key: '', streak: 0 });
  /** 本题的作答记录: 交过哪些错答案、有没有已经写进 answer_log(一道题只记一条) */
  const attemptLogRef = React.useRef<{ logged: boolean; wrong: string[] }>({ logged: false, wrong: [] });

  /**
   * 开放输入题答错时调用。
   * @returns false = 这次**不算**新的一次错(和上次交的一模一样), 调用方不要加错误次数
   */
  const registerWrongAttempt = (typed: string, dir: 'toGreek' | 'toChinese',
                                targetGreek: string, isWordItem: boolean, mistakesSoFar: number,
                                promptZh?: string): boolean => {
    const raw = String(typed || '').trim();
    const key = dir === 'toGreek' ? cleanGreekForComparison(raw) : normalizeChineseString(raw);
    if (key && key === lastWrongKeyRef.current) {
      setAttemptNote({ kind: 'same',
        text: `「${raw}」刚才已经交过了，它不对。换一个答案再试 —— 同一个答案再按也不算次数，解不开提示。` });
      return false;
    }
    lastWrongKeyRef.current = key;
    const log = attemptLogRef.current;
    if (raw && !log.wrong.includes(raw.slice(0, 30)) && log.wrong.length < 8) log.wrong.push(raw.slice(0, 30));

    // 2026-10-01 家长同意: 乱敲键盘不算次数。9/28–10/1 的做题记录里, 中文题被敲成
    // 「jjjk」「fklll」「sss and you have」, 每次稍有不同就算错一次, 敲 3 下提示就出来了。
    // 中文题里没有汉字(也没有数字)、希腊语题里没有希腊字母的输入, 不计次(返回 false, 调用方不加次数)。
    // 照样记进作答记录(上面那行), 家长能看到; 「跳过此题」照常可用, 不会卡住。
    const looksReal = dir === 'toChinese'
      ? /[㐀-鿿\d]/.test(raw)
      : /[Ͱ-Ͽἀ-῿]/.test(raw);
    if (!looksReal) {
      setAttemptNote({ kind: 'same', text: dir === 'toChinese'
        ? `「${raw.slice(0, 20)}」里没有中文，不算一次。写一个你觉得对的中文意思再交；真忘了请直接点「🤔 我忘了，看答案」。`
        : `「${raw.slice(0, 20)}」里没有希腊字母，不算一次。用希腊语写一个你觉得对的答案再交；真忘了请直接点「🤔 我忘了，看答案」。` });
      return false;
    }

    // 2026-12-15 堵住单字母试探（如 Η / Σ）与跨题连续重复敷衍词（如连着多题打「嫉妒」「我」）套提示
    if (dir === 'toGreek') {
      const cleanTarget = cleanGreekForComparison(targetGreek || '');
      if (key.length <= 1 && cleanTarget.length >= 3) {
        setAttemptNote({
          kind: 'same',
          text: `只敲单个字母「${raw}」不算认真作答哦！真忘了可以直接点旁边的「🤔 我忘了，看答案」，系统会帮你记住明天再练。`,
        });
        return false;
      }
      if (key.length >= 4 && new Set(key.split('')).size <= 2 && cleanTarget.length >= 4 && new Set(cleanTarget.split('')).size >= 3) {
        setAttemptNote({
          kind: 'same',
          text: `「${raw.slice(0, 16)}」看起来像是重复按了两个键哦！真忘了直接点「🤔 我忘了，看答案」就好，不用凑次数。`,
        });
        return false;
      }
    } else if (key) {
      if (crossQuestionProbeRef.current.key === key) {
        crossQuestionProbeRef.current.streak += 1;
      } else {
        crossQuestionProbeRef.current = { key, streak: 1 };
      }
      if (crossQuestionProbeRef.current.streak >= 2) {
        setAttemptNote({
          kind: 'same',
          text: `连续好几题都填「${raw}」不算认真作答哦！真忘了直接点「🤔 我忘了，看答案」，系统明天会安排你轻松认读巩固。`,
        });
        return false;
      }
    }

    if (isWordItem) {
      if (dir === 'toGreek') {
        const hit = lookupOtherGreekWord(raw, targetGreek);
        if (hit) {
          // 2026-10-04: 题目写「没有笑容的；严肃的」, 他写 σοβαρός(严肃的); 题目写「回收」, 他写动词 ανακυκλώνω。
          // 意思完全对得上, 旧提示却只说「这道题要的是另一个词」, 他觉得自己没错, 就报了错。
          // 意思对得上时先肯定他, 再说清楚差在哪(同词根 -> 换词形; 不同词根 -> 要的是同义的另一个词)。
          // 仍然算一次: 不算的话他只会同义词就永远解不开提示, 只能跳过欠账。
          if (promptZh && chineseMeaningsOverlap(hit.zh, promptZh)) {
            const sameRoot = cleanGreekForComparison(raw).slice(0, 5) === cleanGreekForComparison(targetGreek).slice(0, 5);
            setAttemptNote({ kind: 'other', text: sameRoot
              ? `「${raw}」意思是「${hit.zh}」—— 意思没错，词根也对！不过题目要的是同一个词根的另一种词形（比如名词和动词不一样）。改一改词尾再试。`
              : `「${raw}」意思是「${hit.zh}」—— 意思你没理解错！不过这道题练的是另一个意思相近的词。再想想，或者错够次数后看提示。` });
            return true;
          }
          setAttemptNote({ kind: 'other',
            text: `「${raw}」是一个真的单词，意思是「${hit.zh}」。可这道题要的是另一个词 —— 再对照一下题目的意思想想。` });
          return true;
        }
      } else {
        const others = lookupGreekForChinese(raw, targetGreek);
        if (others.length) {
          const head = String(targetGreek).split(',')[0].trim();
          setAttemptNote({ kind: 'other',
            text: `「${raw}」一般是 ${others.join(' / ')} 的意思。${head} 和它不是同一个词，再想想 ${head} 还能是什么意思。` });
          return true;
        }
      }
    }
    setAttemptNote({ kind: 'wrong', text: `还不对（第 ${mistakesSoFar + 1} 次）。检查一下，改一改再交。` });
    return true;
  };

  /** 答对了: 这道题记一条(ok = 是不是一次就对) */
  const logSolved = (
    moduleKey: string,
    qLabel: string,
    firstTry: boolean,
    hintUsed: boolean,
    typed: string,
    extraMeta?: { ai?: boolean; ageDays?: number }
  ) => {
    if (attemptLogRef.current.logged) return;
    attemptLogRef.current.logged = true;
    logAnswer(moduleKey, qLabel, firstTry, hintUsed, {
      a: typed,
      w: attemptLogRef.current.wrong,
      ai: extraMeta?.ai,
      ageDays: extraMeta?.ageDays,
    });
  };

  /** 没答对就走了(看答案后下一题 / 跳过): 只要错过或跳过, 也记一条错 */
  const logUnsolved = (moduleKey: string, qLabel: string, hintUsed: boolean, skipped: boolean) => {
    const log = attemptLogRef.current;
    if (log.logged || (!skipped && log.wrong.length === 0)) return;
    log.logged = true;
    logAnswer(moduleKey, qLabel, false, hintUsed, { w: log.wrong, s: skipped });
  };

  const renderAttemptNote = () => {
    if (!attemptNote) return null;
    const c = attemptNote.kind === 'other'
      ? { bg: 'rgba(0,113,227,0.07)', bd: 'rgba(0,113,227,0.25)', fg: '#0058B0', icon: '🔎' }
      : attemptNote.kind === 'same'
        ? { bg: '#F5F5F7', bd: '#D2D2D7', fg: '#515154', icon: '🔁' }
        : { bg: '#FFF2E8', bd: '#FFD591', fg: '#D4380D', icon: '✏️' };
    return (
      <div role="status" style={{ background: c.bg, border: `1px solid ${c.bd}`, color: c.fg, padding: '12px 16px',
                                  borderRadius: '10px', margin: '-12px 0 20px 0', fontSize: '13.5px', fontWeight: 650, lineHeight: 1.6 }}>
        {c.icon} {attemptNote.text}
      </div>
    );
  };

  /* ============================================================
   * 今日欠账: 点了「跳过此题」的题, 记在账上。
   *
   * 欠账没销完, 这个模块首页就不给绿勾, 只挂一个红点 + 还欠几道的数字。
   * 账本按希腊日期存云端(skipped_date_modules), 刷新/换设备都还在。
   * ============================================================ */
  const [skippedForDate, setSkippedForDate] = useState<Record<string, string[]>>({});
  /**
   * 账本的同步副本。
   * 走到最后一题时「销账」和「结算打卡」几乎同一瞬间发生, 只读 state 会读到上一拍的
   * 旧账本 —— 明明刚把最后一道补完, 却还判他欠着、不给绿勾。ref 是同步的, 不会错拍。
   */
  const skippedRef = React.useRef<Record<string, string[]>>({});

  const writeSkipped = (next: Record<string, string[]>) => {
    const dateStr = getGreeceDateString();
    const all: Record<string, Record<string, string[]>> = {
      ...(getCurrentSharedState().skipped_date_modules || {}),
    };
    all[dateStr] = next;
    skippedRef.current = next;
    setSkippedForDate(next);
    saveSharedState({ skipped_date_modules: all });
  };

  /** 记一笔: 这道题他跳过了, 欠着 */
  const markSkipped = (mod: string, qid: string | number | null | undefined) => {
    if (qid === null || qid === undefined || qid === '') return;
    const key = String(qid);
    const cur = skippedRef.current[mod] || [];
    if (cur.includes(key)) return;
    writeSkipped({ ...skippedRef.current, [mod]: [...cur, key] });
  };

  /** 销一笔: 这道题他补做了 */
  const clearSkipped = (mod: string, qid: string | number | null | undefined) => {
    if (qid === null || qid === undefined || qid === '') return;
    const key = String(qid);
    const cur = skippedRef.current[mod] || [];
    if (!cur.includes(key)) return;
    const rest = cur.filter(x => x !== key);
    const next = { ...skippedRef.current };
    if (rest.length === 0) delete next[mod]; else next[mod] = rest;
    writeSkipped(next);
  };

  const skippedCount = (mod: string) => (skippedForDate[mod] || []).length;

  const [practiceProgressForDate, setPracticeProgressForDate] = useState<DailyPracticeProgressMap>(() => {
    const today = getGreeceDateString();
    return getLocalPracticeProgress()[today] || {};
  });
  const practiceProgressRef = React.useRef<DailyPracticeProgressMap>(practiceProgressForDate);
  /** 当前会话各模块锁定的题单 ID 顺序与完整题目对象快照，避免云端异步推送导致题池中途重排或原题变词 */
  const activeSessionPinnedIdsRef = React.useRef<Record<string, string[]>>({});
  const activeSessionFrozenPoolRef = React.useRef<Record<string, any[]>>({});
  const activeSessionItemMapRef = React.useRef<Record<string, Map<string, any>>>({});
  useEffect(() => {
    activeSessionPinnedIdsRef.current = {};
    activeSessionFrozenPoolRef.current = {};
    activeSessionItemMapRef.current = {};
  }, [selectedDateStr]);
  /** 云端全量分片是否已完成首次水合（防止刷新后自动恢复模块抢跑在半截数据上算出错误题号） */
  const [cloudShardsReady, setCloudShardsReady] = useState(false);
  /** 黄金十二宫圣域道具背包（支持实时沙漏重做扣减） */
  const [goldSanctuary, setGoldSanctuary] = useState<GoldSaintSanctuaryState>(() =>
    ensureSanctuaryState(getInitialLocalState().gold_saint_sanctuary)
  );
  const goldSanctuaryRef = React.useRef<GoldSaintSanctuaryState>(goldSanctuary);
  goldSanctuaryRef.current = goldSanctuary;
  /** 作答流水更新脉冲，确保实时正确率进度条与沙漏撤销即时重绘 */
  const [answerLogTick, setAnswerLogTick] = useState(0);

  const getModuleProgress = (mod: string): PracticeModuleProgress | undefined => {
    const entry = practiceProgressRef.current[mod];
    if (!entry || !('doneIds' in entry)) return undefined;
    return entry as PracticeModuleProgress;
  };

  /**
   * 实时持久化当前模块的断点进度（本地同步落盘 + 云端异步局部更新）。
   * 补做模式下由 skipped_date_modules 逐题销账追踪，不覆盖首轮进度。
   */
  const recordPracticeProgress = (
    mod: string,
    opts: {
      doneId?: string | number | null;
      undoneId?: string | number | null;
      failedId?: string | number | null;
      unfailId?: string | number | null;
      hourglassId?: string | number | null;
      index?: number;
      score?: number;
      walked?: number;
      matchedIds?: number[];
      skipIfMakeup?: boolean;
    }
  ) => {
    if (opts.skipIfMakeup !== false && isMakeup(mod)) return;
    const dateStr = getGreeceDateString();
    const prev = getModuleProgress(mod) || {
      doneIds: [],
      index: 0,
      score: 0,
      walked: 0,
      updatedAt: 0,
    };
    let nextDone = [...(prev.doneIds || [])];
    if (opts.doneId !== null && opts.doneId !== undefined && opts.doneId !== '') {
      const key = String(opts.doneId);
      if (!nextDone.includes(key)) nextDone.push(key);
    }
    if (opts.undoneId !== null && opts.undoneId !== undefined && opts.undoneId !== '') {
      const key = String(opts.undoneId);
      nextDone = nextDone.filter((x) => x !== key);
    }
    let nextFailed = [...(prev.failedIds || [])];
    if (opts.failedId !== null && opts.failedId !== undefined && opts.failedId !== '') {
      const key = String(opts.failedId);
      if (!nextFailed.includes(key)) nextFailed.push(key);
    }
    if (opts.unfailId !== null && opts.unfailId !== undefined && opts.unfailId !== '') {
      const key = String(opts.unfailId);
      nextFailed = nextFailed.filter((x) => x !== key);
    }
    const nextHourglass = [...(prev.hourglassIds || [])];
    if (opts.hourglassId !== null && opts.hourglassId !== undefined && opts.hourglassId !== '') {
      const key = String(opts.hourglassId);
      if (!nextHourglass.includes(key)) nextHourglass.push(key);
    }
    const walkedFromRef = moduleStepsRef.current.mod === mod ? moduleStepsRef.current.steps : 0;
    const pinnedIds =
      prev.pinnedIds && prev.pinnedIds.length > 0
        ? prev.pinnedIds
        : activeSessionPinnedIdsRef.current[mod];
    const nextEntry: PracticeModuleProgress = {
      doneIds: nextDone,
      index: opts.index !== undefined ? opts.index : prev.index,
      score: opts.score !== undefined ? opts.score : prev.score,
      walked: Math.max(prev.walked || 0, opts.walked ?? walkedFromRef, nextDone.length),
      ...(pinnedIds && pinnedIds.length > 0 ? { pinnedIds } : {}),
      ...(nextFailed.length > 0 ? { failedIds: nextFailed } : {}),
      ...(nextHourglass.length > 0 ? { hourglassIds: nextHourglass } : {}),
      ...(opts.matchedIds !== undefined
        ? { matchedIds: opts.matchedIds }
        : prev.matchedIds !== undefined
          ? { matchedIds: prev.matchedIds }
          : {}),
      updatedAt: Date.now(),
    };
    practiceProgressRef.current = { ...practiceProgressRef.current, [mod]: nextEntry };
    setPracticeProgressForDate(practiceProgressRef.current);
    savePracticeModuleProgress(dateStr, mod, nextEntry);
  };

  const isQuestionLockedFailed = (mod: string, qid: string | number | null | undefined): boolean => {
    if (qid === null || qid === undefined || qid === '') return false;
    const prog = getModuleProgress(mod);
    return Boolean(prog?.failedIds?.includes(String(qid)));
  };

  const isQuestionHourglassUsed = (mod: string, qid: string | number | null | undefined): boolean => {
    if (qid === null || qid === undefined || qid === '') return false;
    const prog = getModuleProgress(mod);
    return Boolean(prog?.hourglassIds?.includes(String(qid)));
  };

  const markQuestionFirstTryFailed = (mod: string, qid: string | number | null | undefined) => {
    if (qid === null || qid === undefined || qid === '' || isMakeup(mod)) return;
    if (isQuestionLockedFailed(mod, qid)) return;
    recordPracticeProgress(mod, { failedId: qid });
  };

  const clearModuleProgress = (mod: string) => {
    const dateStr = getGreeceDateString();
    const next = { ...practiceProgressRef.current };
    delete next[mod];
    delete activeSessionPinnedIdsRef.current[mod];
    delete activeSessionFrozenPoolRef.current[mod];
    practiceProgressRef.current = next;
    setPracticeProgressForDate(next);
    clearPracticeModuleProgress(dateStr, mod);
  };

  const freezeModuleSessionPool = <T,>(
    mod: string,
    items: T[],
    idOf: (x: T) => string,
    saved?: PracticeModuleProgress
  ) => {
    if (!activeSessionItemMapRef.current[mod]) {
      activeSessionItemMapRef.current[mod] = new Map<string, any>();
    }
    const cacheMap = activeSessionItemMapRef.current[mod];
    for (const it of items) {
      cacheMap.set(String(idOf(it)), it);
    }
    activeSessionPinnedIdsRef.current[mod] =
      saved?.pinnedIds && saved.pinnedIds.length > 0
        ? saved.pinnedIds
        : items.map((x) => String(idOf(x)));
    activeSessionFrozenPoolRef.current[mod] = [...items];
  };

  /** 依据已持久化 saved.index 与 doneIds 稳健定位断点题号（优先从 saved.index 往后找未做题，杜绝进度倒退乱跳） */
  const findResumeIndex = <T,>(
    pool: T[],
    idOf: (x: T) => string,
    saved: PracticeModuleProgress | undefined
  ): number => {
    if (!saved || pool.length === 0) return 0;
    const doneSet = new Set(Array.isArray(saved.doneIds) ? saved.doneIds.map(String) : []);
    const savedIdx =
      typeof saved.index === 'number' && Number.isFinite(saved.index)
        ? Math.max(0, Math.min(saved.index, pool.length - 1))
        : 0;
    if (doneSet.size === 0) return savedIdx;
    for (let i = savedIdx; i < pool.length; i++) {
      if (!doneSet.has(idOf(pool[i]))) return i;
    }
    const fallbackIdx = pool.findIndex(item => !doneSet.has(idOf(item)));
    if (fallbackIdx >= 0) return fallbackIdx;
    return Math.max(0, pool.length - 1);
  };

  /**
   * 一道题翻篇了。
   * 正常做完 -> 销账(哪怕答错, 只要他做了就算数);
   * 点了「跳过此题」-> 记账, 这个模块今天就欠着, 首页不给绿勾。
   */
  const noteQuestionDone = (mod: string, qid: any, skipped?: boolean) => {
    if (skipped) markSkipped(mod, qid);
    else clearSkipped(mod, qid);
  };

  /**
   * 补做模式的快照。
   *
   * 进模块那一刻把「今天欠哪几道」冻结下来, 这一趟就**只发这几道题**。
   * 之所以要冻结: 补一道就销一笔账, 账本会边做边变短 —— 直接拿账本当题池,
   * 题池会在做题过程中自己缩水, 当前题号立刻越界, 学生会莫名其妙被弹出去。
   */
  const [makeupSnapshot, setMakeupSnapshot] = useState<{ mod: string; ids: string[] } | null>(null);
  const isMakeup = (mod: string) => !!makeupSnapshot && makeupSnapshot.mod === mod && makeupSnapshot.ids.length > 0;
  const applyMakeup = <T,>(
    mod: string,
    pool: T[],
    idOf: (x: T) => string,
    universe?: T[] | (() => T[])
  ): T[] => {
    if (!activeSessionItemMapRef.current[mod]) {
      activeSessionItemMapRef.current[mod] = new Map<string, any>();
    }
    const sessionCache = activeSessionItemMapRef.current[mod];
    const byId = new Map<string, T>();
    for (const item of pool) {
      const k = String(idOf(item));
      if (!byId.has(k)) byId.set(k, item);
      if (!sessionCache.has(k)) sessionCache.set(k, item);
    }

    let lazyUniverseMap: Map<string, T> | null = null;
    const lookupItem = (key: string): T | undefined => {
      const direct = byId.get(key) || (sessionCache.get(key) as T | undefined);
      if (direct) return direct;
      if (!lazyUniverseMap && universe) {
        lazyUniverseMap = new Map<string, T>();
        const list = typeof universe === 'function' ? universe() : universe;
        for (const u of list) {
          const uk = String(idOf(u));
          if (!lazyUniverseMap.has(uk)) lazyUniverseMap.set(uk, u);
        }
      }
      const fromUniverse = lazyUniverseMap?.get(key);
      if (fromUniverse) sessionCache.set(key, fromUniverse);
      return fromUniverse;
    };

    if (isMakeup(mod)) {
      const sub: T[] = [];
      const seen = new Set<string>();
      for (const rawId of makeupSnapshot!.ids) {
        const key = String(rawId);
        if (seen.has(key)) continue;
        const hit = lookupItem(key);
        if (hit) {
          sub.push(hit);
          seen.add(key);
        }
      }
      return sub.length > 0 ? sub : pool;
    }

    // 模块已进入且尚未通关清空前，100% 返回冻结快照数组，绝不允许任何云端回声在输入中途掉包当前题目
    const frozen = activeSessionFrozenPoolRef.current[mod];
    if (frozen && frozen.length > 0) {
      return frozen as T[];
    }

    const saved = getModuleProgress(mod);
    const pinned =
      saved?.pinnedIds && saved.pinnedIds.length > 0
        ? saved.pinnedIds
        : activeSessionPinnedIdsRef.current[mod];
    if (!pinned || pinned.length === 0) return pool;
    const ordered: T[] = [];
    const used = new Set<string>();
    for (const pid of pinned) {
      const key = String(pid);
      const hit = lookupItem(key);
      if (hit && !used.has(key)) {
        ordered.push(hit);
        used.add(key);
      }
    }
    for (const item of pool) {
      const k = String(idOf(item));
      if (!used.has(k)) {
        ordered.push(item);
        used.add(k);
      }
    }
    const targetLen = pinned.length > 0 ? pinned.length : pool.length;
    return ordered.slice(0, targetLen);
  };

  const [showTip, setShowTip] = useState(false);
  /**
   * 「看答案」是提示之外单独的一层。
   * 家长反馈:「一键填入答案太简单了, 孩子全程不动脑子。」
   * 规矩改成: 先自己试 -> 看提示(不含答案) -> 还是不会才点开答案。
   * showAnswer 由拼写/选择/判断/两种翻译共用, 换题时和 showTip 一起收起。
   */
  const [showAnswer, setShowAnswer] = useState(false);
  const [showGrammarAnswer, setShowGrammarAnswer] = useState(false);
  const [practiceBackflowItems, setPracticeBackflowItems] = useState<any[]>([]);
  const [g3StaticPracticeDrills, setG3StaticPracticeDrills] = useState<any[]>([]);
  const adaptiveMasteryRef = React.useRef<any>(null);
  const vocabInputsSigRef = React.useRef<string>('');
  const g3ReviewSigRef = React.useRef<string>('');
  const mergedAnswerLogSigRef = React.useRef<string>('');

  // Load vocabulary and activation history from Firestore
  useEffect(() => {
    const unsubscribe = subscribeToSharedState(
      (state) => {
        const pageMarks: PageMark[] = Array.isArray(state.page_progress) ? state.page_progress : [];
        const circledMap = state.textbook_preferences?.circledWordsByBookPage;
        // 2026-12-05 升级：同步打通「先测后教 / 周期清账」错题回流池（practiceBackflowItems），让错词进入 /practice 艾宾浩斯滚动复习
        const bfList = Array.isArray(state.adaptive_mastery_state?.practiceBackflowItems)
          ? state.adaptive_mastery_state!.practiceBackflowItems
          : [];
        adaptiveMasteryRef.current = state.adaptive_mastery_state || null;

        let nextVocabSig = '';
        try {
          nextVocabSig = JSON.stringify([
            Boolean(state._shardsHydrated),
            pageMarks,
            state.custom_vocab || [],
            circledMap || null,
            bfList,
            state.unit_study_dates || null,
            state.disabled_words || null,
          ]);
        } catch {
          nextVocabSig = '';
        }

        if (!nextVocabSig || nextVocabSig !== vocabInputsSigRef.current) {
          vocabInputsSigRef.current = nextVocabSig;
          // 只有「新词库里确实有这本书的词」才做替换。
          // B本(b1)目前只有真句子填空题、没有重建词库, 若也替换会让B词汇整本消失。
          const v2Books = new Set(V2_WORDS.map(w => w.book_id));
          // A1 两册和 A2 已经学完, 走**内置学习时间轴**(lib/studyCalendar.ts):
          // 家长口述「2025-09-10 开课, 每周 4 节, 2026-08-25 A2 彻底学完, 时间比较平均」,
          // 这三本的每一页是哪天学的直接算出来, 不需要任何人在后台补记。
          // 从前必须先在后台记一笔页码进度才会启用新词库, 否则整本书按旧的
          // 「单元解锁表」走 —— A2 那张表默认返回 LOCKED, 所以 A2 根本不会出现。
          const pageBooks = new Set(
            [...pageMarks.map(m => String(m.bookId).toLowerCase()),
             ...Object.keys(BOOK_WINDOW)].filter(b => v2Books.has(b))
          );
          // 家长已按页码记录进度的书 -> 换成教材重建产出的真词库; 其余书维持原样, 不影响现有进度
          const oldKept = (staticVocabData.textbook_vocabulary || [])
            .filter((w: any) => !pageBooks.has(String(w.book_id || '').toLowerCase()))
            // 旧词库里打包着一份 7/30 课堂笔记(book_id=学习笔记, 22 条), 是早期转写的草稿:
            // 「κορυφή = 重音在尾部的 ή 上，拼写正确」「καλεσμένος ⇄ = 客人 (Guest)」这种校对备注
            // 被当成中文释义出了题。真正的笔记在云端 custom_vocab(2.8.0 已清洗), 这份一律不用。
            .filter((w: any) => String(w.book_id || '') !== '学习笔记');
          const v2Words = V2_WORDS.filter(w => pageBooks.has(w.book_id)).map(v2ToWord);
          let mergedVocab = [...oldKept, ...v2Words] as Word[];
          let customVocab = state.custom_vocab || [];

          // --- DATA MIGRATION FIX ---
          // Automatically migrate dirty data: notes mistakenly assigned to A2_36 go to A2_35
          let needSave = false;
          customVocab = customVocab.map((w: Word) => {
            // 剥掉开头的冠词括号:「(η) οδός」→「οδός」。
            // 判题规则「希腊语字段含括号即作废」把词表标准写法误伤了 ——
            // 2026-09-13 那批 16 个词有 3 个因此一道题都出不了。中文释义一个字不动。
            const stripped = String(w.word_greek || '').replace(
              /^\s*[（(]\s*(οι|τα|ο|η|το|ένας|μια|μία|ένα)\s*[)）]\s*/i, '').trim();
            if (stripped && stripped !== w.word_greek) {
              needSave = true;
              w = { ...w, word_greek: stripped };
            }
            if (w.book_id && w.book_id.toUpperCase() === 'A2' && w.unit === 36 && w.note_date) {
              needSave = true;
              return { ...w, unit: 35 };
            }
            return w;
          });

          if (needSave && state._shardsHydrated) {
            saveSharedState({ custom_vocab: customVocab });
          }
          // --------------------------

          if (customVocab.length > 0) {
            mergedVocab = [...mergedVocab, ...customVocab];
          }
          // 2026-12-04 升级：同步打通电子课本圈词仓（textbook_notes_0 / circledWordsByBookPage），确保课本上圈出的生词自动进入 /practice 滚动考核
          if (circledMap && typeof circledMap === 'object') {
            const existingGrKeys = new Set(
              mergedVocab.map(w => cleanGreekForComparison(w.word_greek || '')).filter(Boolean)
            );
            let circledSynthIdx = 0;
            Object.entries(circledMap).forEach(([bookPageKey, arr]) => {
              if (!Array.isArray(arr)) return;
              arr.forEach((cw: any) => {
                const gr = String(cw?.lemma || cw?.raw || cw?.greek || cw?.word || '').trim();
                const zh = String(cw?.chinese || cw?.meaning || '').trim();
                const ck = cleanGreekForComparison(gr);
                if (!ck || !zh || existingGrKeys.has(ck)) return;
                existingGrKeys.add(ck);
                circledSynthIdx += 1;
                const addedDate = String(cw?.date || cw?.addedAt || '').slice(0, 10);
                const validDate = /^\d{4}-\d{2}-\d{2}$/.test(addedDate) ? addedDate : getGreeceDateString();
                mergedVocab.push({
                  id: 800000 + (textSeed(`${bookPageKey}:${ck}`) % 180000) + circledSynthIdx,
                  book_id: '今日生词笔记',
                  unit: 900,
                  word_greek: gr,
                  word_chinese: zh,
                  note_date: validDate,
                });
              });
            });
          }
          setPracticeBackflowItems(bfList);
          if (bfList.length > 0) {
            const existingGrKeys = new Set(
              mergedVocab.map(w => cleanGreekForComparison(w.word_greek || '')).filter(Boolean)
            );
            bfList.forEach((bf: any) => {
              if ((bf?.consecutiveOk || 0) >= 2) return;
              const hasKeyTerm = Boolean(bf?.keyTermEl && bf?.keyTermZh);
              const rawEl = String(hasKeyTerm ? bf.keyTermEl : bf?.promptEl || '').trim();
              const rawZh = String(
                hasKeyTerm ? bf.keyTermZh : String(bf?.promptZh || '').replace(/^核心词义巩固：/, '')
              ).trim();
              // 短词或 3 词以内词组直接进入词汇全题型滚动库
              if (!rawEl || !rawZh || rawEl.includes('_') || rawEl.split(/\s+/).length > 3) return;
              const ck = cleanGreekForComparison(rawEl);
              if (!ck || existingGrKeys.has(ck)) return;
              existingGrKeys.add(ck);
              const addedDate = String(bf?.addedDate || '').slice(0, 10);
              mergedVocab.push({
                // 仅按归一化希腊词生成稳定确定性 ID（去掉会随数组增删漂移的 + bIdx）
                id: 760000 + (textSeed(`bf:${ck}`) % 39000),
                book_id: '今日生词笔记',
                unit: 901,
                word_greek: rawEl,
                word_chinese: rawZh,
                note_date: /^\d{4}-\d{2}-\d{2}$/.test(addedDate) ? addedDate : getGreeceDateString(),
              });
            });
          }
          const validatedVocab = mergedVocab.filter(w => isValidExerciseWord(w));
          setAllVocab(validatedVocab);
          setUnitStudyDates(state.unit_study_dates || {});
          setDisabledWords(Array.isArray(state.disabled_words) ? state.disabled_words : []);
          setPageMarksState(pageMarks);

          const finalActivated = getResolvedActivationDates(mergedVocab, state.unit_study_dates || {});
          // 按页码解锁的词, 用课堂进度覆盖掉按单元算出来的日期
          const byPage = resolveActivationByPage(
            V2_WORDS.filter(w => pageBooks.has(w.book_id)), pageMarks);
          Object.keys(byPage).forEach(k => {
            finalActivated[100000 + Number(k)] = byPage[Number(k)];
          });
          // 已学完的三本书: 家长真的一次课一次课记过(>=3 笔)就以他的记录为准,
          // 否则一律用内置时间轴 —— 包括「整本学完」那种只有一笔的情况,
          // 那一笔会把整本书几百个词全压成同一天, 艾宾浩斯就废了。
          const markCount: Record<string, number> = {};
          pageMarks.forEach(m => {
            const b = String(m.bookId).toLowerCase();
            markCount[b] = (markCount[b] || 0) + 1;
          });
          V2_WORDS.forEach(w => {
            if (!hasBuiltinCalendar(w.book_id)) return;
            if ((markCount[w.book_id] || 0) >= 3) return;
            const d = builtinPageDate(w.book_id, w.page_number);
            if (d) finalActivated[100000 + w.id] = d;
          });
          setActivatedDates(finalActivated);
        }

        setScore(state.score || 0);
        const mergedAlts = {
          ...localAlternatives,
          ...(state.alternative_translations || {})
        };
        setAlternativeTranslations((prev) =>
          JSON.stringify(prev) === JSON.stringify(mergedAlts) ? prev : mergedAlts
        );
        const nextFeedback = state.user_feedback || [];
        setUserFeedbackList((prev) =>
          prev.length === nextFeedback.length && JSON.stringify(prev) === JSON.stringify(nextFeedback)
            ? prev
            : nextFeedback
        );
        // 作答记录是「攒 4 秒再写一次」的, 快照回来时本地往往还有没写上去的几条。
        // 从前这里直接 `= state.answer_log` 整个盖掉 —— 一个模块做完立刻写打卡记录,
        // 那次写入的回声就把这个模块刚做的几十条作答记录全抹了(每周正确率报告因此是空的)。
        // 改成按「日期+模块+题目+耗时」并集合并, 只补不删。
        if (Array.isArray(state.answer_log)) {
          const sig = (e: any) => `${e?.d}|${e?.m}|${e?.q}|${e?.ms}`;
          const localHgSigs = new Set(
            (answerLogRef.current || []).filter((e: any) => e?.hg).map(sig)
          );
          const localWalks = new Map(
            (answerLogRef.current || []).filter((e: any) => e?.wk).map((e: any) => [sig(e), e.wk])
          );
          const remoteNormalized = state.answer_log.map((e: any) => {
            const wk = !e?.wk && localWalks.get(sig(e));
            const kept = wk ? { ...e, wk } : e;
            return localHgSigs.has(sig(e)) ? { ...kept, hg: true } : kept;
          });
          const seen = new Set(remoteNormalized.map(sig));
          const todayNow = getGreeceDateString();
          const minPendingDate = shiftDateStr(todayNow, -1);
          // 仅合并今天（或跨零点昨天）尚未同步完的本地新题，绝不把更早旧缓存倒灌回云端
          const pendingLocal = (answerLogRef.current || []).filter(
            (e: any) => e?.d && e.d >= minPendingDate && !seen.has(sig(e))
          );
          const mergedLogs = [...remoteNormalized, ...pendingLocal].slice(-12000);
          answerLogRef.current = mergedLogs;
          let nextMergedLogSig = '';
          try {
            nextMergedLogSig = `${mergedLogs.length}:${localHgSigs.size}:${localWalks.size}:${JSON.stringify(mergedLogs.slice(-8))}`;
          } catch {
            nextMergedLogSig = '';
          }
          if (!nextMergedLogSig || nextMergedLogSig !== mergedAnswerLogSigRef.current) {
            mergedAnswerLogSigRef.current = nextMergedLogSig;
            try {
              localStorage.setItem('leon_answer_log', JSON.stringify(mergedLogs));
            } catch {}
            setAnswerLogTick((t) => t + 1);
          }
          // 若刷新页面截断了上一轮尚未落云的今日作答，云端分片水合完成后自动补传，防止刷新丢题
          if (state._shardsHydrated && pendingLocal.length > 0 && !saveTimerRef.current) {
            saveTimerRef.current = setTimeout(() => {
              saveTimerRef.current = null;
              void saveSharedState({ answer_log: answerLogRef.current });
            }, 600);
          }
          const pastOnly = answerLogRef.current.filter((e: any) => e?.d && e.d < todayNow);
          const nextPastSig = `${pastOnly.length}:${pastOnly[pastOnly.length - 1]?.d || ''}:${pastOnly[pastOnly.length - 1]?.q || ''}`;
          if (nextPastSig !== pastAnswerLogSigRef.current) {
            pastAnswerLogSigRef.current = nextPastSig;
            setPastAnswerLog(pastOnly);
          }
        }
        // 2026-12-15 升级：将三年级希腊语 & 历史的 6 道静态大题库题（附完整三步中文解析）接入 /practice 语法特训，让每日刷题真正同步补齐薄弱语史进度
        if (state.adaptive_mastery_state) {
          const mSt = state.adaptive_mastery_state;
          const todayS = getGreeceDateString();
          // 2026-12-25：改从「已毕业小节」抽，当作回头复习。从前抽的是正在闯关的小节，
          // 题目先在这里露过答案，转头又在闯关区当「第一次做」计分；而且固定取前几题，天天一样。
          const seenPrompts = new Set(
            (answerLogRef.current || [])
              .filter((e: any) => e?.d && e.d < todayS && e.m === 'grammar_drill')
              .map((e: any) => promptKeyOf(e.q))
          );
          const gradSecs = Object.entries(mSt.tieredSections || {})
            .filter(([, p]: [string, any]) => p?.stage === 'graduated' && String(p.graduatedDate || '') < todayS)
            .map(([id, p]: [string, any]) => `${id}:${p.graduatedDate || ''}`)
            .sort()
            .join(',');
          const nextG3ReviewSig = `${todayS}|${seenPrompts.size}|${gradSecs}`;
          if (nextG3ReviewSig !== g3ReviewSigRef.current) {
            g3ReviewSigRef.current = nextG3ReviewSig;
            Promise.all([
              pickGraduatedReviewQuestions({ mastery: mSt, subject: 'glossa', todayStr: todayS, count: 4, isSeen: (q) => seenPrompts.has(promptKeyOf(q.promptEl)) }),
              pickGraduatedReviewQuestions({ mastery: mSt, subject: 'istoria', todayStr: todayS, count: 2, isSeen: (q) => seenPrompts.has(promptKeyOf(q.promptEl)) }),
            ]).then(([gl, hi]) => {
              const toDrill = (q: StaticWorkbookQuestion, label: string) => {
                const ans = q.options[q.answerIndex];
                return {
                  srcId: q.id,
                  book_id: `static_${q.subject}`,
                  unit: q.unit,
                  drill_type: 'choice',
                  skill_type: q.conceptSlug || `${q.subject}_review`,
                  question: `${q.promptEl}\n（${q.promptZh || ''}）`,
                  translation: `${label} · ${q.unitTitle} (P.${q.fromPage}-${q.toPage})`,
                  options: q.options,
                  answer: ans,
                  acceptable_answers: q.acceptableAnswers?.length ? q.acceptableAnswers : [ans],
                  detailed_tip: `🎯 ${q.explanation?.coreRuleZh || ''}\n🪜 ${q.explanation?.stepByStepZh || ''}\n⚠️ ${q.explanation?.trapTipZh || ''}`.trim(),
                };
              };
              setG3StaticPracticeDrills(assignDrillIds([
                ...gl.map((q) => toDrill(q, '📘 三年级希腊语回头复习')),
                ...hi.map((q) => toDrill(q, '📙 三年级历史回头复习')),
              ], 970000, 25000));
            }).catch(() => {});
          }
        }
        if (state.gold_saint_sanctuary) {
          const ensured = ensureSanctuaryState(state.gold_saint_sanctuary);
          goldSanctuaryRef.current = ensured;
          setGoldSanctuary((prev) =>
            JSON.stringify(prev) === JSON.stringify(ensured) ? prev : ensured
          );
        }
        if (state.vocab_srs) {
          let nextSrsSig = '';
          try { nextSrsSig = JSON.stringify(state.vocab_srs); } catch { nextSrsSig = ''; }
          if (nextSrsSig !== vocabSrsSigRef.current) {
            vocabSrsSigRef.current = nextSrsSig;
            setVocabSrsState(state.vocab_srs);
          }
        }
        if (state.mistake_ledger) {
          let nextMistakeSig = '';
          try {
            const rawLedger = JSON.stringify(state.mistake_ledger);
            nextMistakeSig = `${Object.keys(state.mistake_ledger).length}:${rawLedger.length}:${textSeed(rawLedger)}`;
          } catch {
            nextMistakeSig = '';
          }
          if (nextMistakeSig !== mistakeLedgerSigRef.current) {
            mistakeLedgerSigRef.current = nextMistakeSig;
            setMistakeLedgerState(state.mistake_ledger);
          }
        }

        const dateStr = getGreeceDateString();
        const currentCompleted = state.completed_date_modules || {};
        try {
          localStorage.setItem('leon_completed_date_modules', JSON.stringify(currentCompleted));
        } catch {}
        const nextCompletedToday = currentCompleted[dateStr] || [];
        setCompletedModulesForDate((prev) =>
          JSON.stringify(prev) === JSON.stringify(nextCompletedToday) ? prev : nextCompletedToday
        );
        const nextDailyReading = state.daily_reading || {};
        setDailyReadingState((prev) =>
          JSON.stringify(prev) === JSON.stringify(nextDailyReading) ? prev : nextDailyReading
        );
        const currentSkipped = state.skipped_date_modules || {};
        const nextSkippedToday = currentSkipped[dateStr] || {};
        skippedRef.current = nextSkippedToday;
        setSkippedForDate((prev) =>
          JSON.stringify(prev) === JSON.stringify(nextSkippedToday) ? prev : nextSkippedToday
        );
        const currentPP = (state.practice_progress || {})[dateStr] || {};
        practiceProgressRef.current = currentPP;
        setPracticeProgressForDate((prev) =>
          JSON.stringify(prev) === JSON.stringify(currentPP) ? prev : currentPP
        );
        if (state._shardsHydrated) {
          setCloudShardsReady(true);
        }
      },
      (status) => {
        setDbStatus(status);
      }
    );

    return () => unsubscribe();
  }, []);

  // Filter allVocab to only contain unlocked words as of selectedDateStr
  /** 家长停用的词 —— 不再出现在任何题目里 */
  const disabledSet = useMemo(
    () => new Set(disabledWords.map(w => cleanGreekForComparison(String(w)))),
    [disabledWords]
  );

  /**
   * 同一张停用清单, 换一套归一化, 用来停语法题/课本原句填空。
   * 单词按 cleanGreekForComparison 比, 整句题面按 grammarNormKey 比(去重音去标点压空格)。
   */
  const disabledDrillSet = useMemo(
    () => new Set(disabledWords.map(w => grammarNormKey(String(w).split('\n')[0]))),
    [disabledWords]
  );

  const unlockedVocab = useMemo(() => {
    return allVocab.filter(word => {
      if (disabledSet.has(cleanGreekForComparison(word.word_greek))) return false;
      const actDateStr = activatedDates[word.id];
      if (!actDateStr || actDateStr === 'LOCKED') return false;
      const activationDate = new Date(actDateStr);
      activationDate.setHours(0, 0, 0, 0);
      const targetDate = new Date(selectedDateStr);
      targetDate.setHours(0, 0, 0, 0);
      return activationDate <= targetDate;
    });
  }, [allVocab, activatedDates, selectedDateStr, disabledSet]);

  /**
   * 某个单元(或按页解锁的那一页)是哪天学的。
   *
   * 合成单元号(1000+页码)走「课堂进度」: 家长记的「今天上到第几页」就是这一页的学习日期。
   * 从前这里回一个假字符串 'PAGE', 一路漏进日期计算 ——
   * 首页「记忆横跨周期」算出 ~NaN 个月、复习卡片的日期区间是空的, 根子都在这。
   */

  /**
   * 今天要复习哪几个「单元」。
   *
   * 从前这里选的是**页**：一页平均 3–4 个词, 选 6 页只有 20 多个词,
   * 却要支撑 260 道题, 于是八成题目只能从全库随机补 —— 首页说的和实际做的对不上。
   * 现在改成按单元选(A2 用教材真单元, B 已学完的用真单元、在学的按页,
   * A1 儿童版教材没有可靠单元页码带, 按 20 页一块), 6 个单位能供 400+ 个词。
   *
   * 选谁也不再看「在列表里排第几」, 而是先看**今天到没到艾宾浩斯的复习节点**,
   * 并且 A2 每天保底占一席(刚学完、难度最大, 家长指定优先)。
   */
  /** 全部已学过的复习单位（不分今天明天）—— 前几天出过什么, 也要拿它重算 */
  const allReviewUnits = useMemo(() => buildReviewUnits({
    words: unlockedVocab,
    activatedDates,
    marks: pageMarksState,
    syllabusB: B_SYLLABUS,
    unitBands: A1_UNIT_BANDS,
    today: selectedDateStr,
  }), [unlockedVocab, activatedDates, pageMarksState, selectedDateStr]);

  const todayReviewUnits = useMemo(
    () => pickDailyReviewUnits(allReviewUnits, selectedDateStr, 6),
    [allReviewUnits, selectedDateStr]);


  /**
   * 从「今天之前最近 3 天」的真实做题记录（pastAnswerLog）与闪卡记忆库（vocab_srs）提取：
   *  1. 近 3 天真实答对过的单词 / 单词表词 / 填空原句 / 语法题 —— 用于 100% 精准避重，不受今日新录词影响；
   *  2. 近 3 天最后一次作答仍为错（ok=false）的词 + 闪卡标了「忘了」（level=0 且已到期）的词 —— 今日优先加练！
   */
  const pastAnswerInsights = useMemo(() => {
    const minDate = shiftDateStr(selectedDateStr, -LOOKBACK_DAYS);
    const recentSolvedWordKeys = new Set<string>();
    const lastWordOutcome = new Map<string, boolean>();
    const recentGlossarySolvedKeys = new Set<string>();
    const lastGlossaryOutcome = new Map<string, boolean>();
    const recentClozePrefixes = new Set<string>();
    // 语法题按「最近一次对没对」记：答对的避开，答错的要优先回来（从前不分对错一律躲开 3 天）
    const recentGrammarOutcome = new Map<string, boolean>();
    /** 错词 -> 当初做错的最难题型 */
    const wrongWordMinRank = new Map<string, number>();
    const noteWrongRank = (ck: string, mod: string) => {
      const r = WORD_MODULE_RANK[mod];
      if (r !== undefined) wrongWordMinRank.set(ck, Math.max(wrongWordMinRank.get(ck) ?? 0, r));
    };

    (pastAnswerLog || []).forEach((e: any) => {
      const d = String(e?.d || '');
      if (!d || d < minDate || d >= selectedDateStr) return;
      const mod = String(e?.m || '');
      const rawQ = String(e?.q || '');
      if (!rawQ) return;

      if (mod === 'cloze') {
        recentClozePrefixes.add(rawQ.split('\n')[0].trim().slice(0, 32));
        return;
      }
      if (mod === 'grammar_drill' || mod === 'quiz_grammar') {
        const gk = promptKeyOf(rawQ);
        if (gk) recentGrammarOutcome.set(gk, !!e.ok);
        return;
      }
      if (mod === 'zhgr') {
        // 中译希里穿插的语法填空题，记在 zhgr 名下，同样要能回来
        const gk = promptKeyOf(rawQ);
        if (gk && GRAMMAR_PROMPT_KEYS.has(gk)) {
          recentGrammarOutcome.set(gk, !!e.ok);
          return;
        }
      }
      if (mod === 'glossary') {
        const k = cleanGreekForComparison(rawQ);
        if (!k) return;
        lastGlossaryOutcome.set(k, !!e.ok);
        if (e.ok) recentGlossarySolvedKeys.add(k);
        return;
      }
      // 单词模块（spelling / grzh / zhgr / quiz / tf）
      const k = cleanGreekForComparison(rawQ);
      if (!k) return;
      lastWordOutcome.set(k, !!e.ok);
      if (!e.ok) noteWrongRank(k, mod);
      if (e.ok) recentSolvedWordKeys.add(k);
    });

    const unresolvedWrongWordKeys = new Set<string>();
    lastWordOutcome.forEach((ok, k) => { if (!ok) unresolvedWrongWordKeys.add(k); });

    const unresolvedGlossaryWrongKeys = new Set<string>();
    lastGlossaryOutcome.forEach((ok, k) => { if (!ok) unresolvedGlossaryWrongKeys.add(k); });

    // 长期易错本（answer_log_mistakes）：即使 7 天前流水日志已清理，仍持续提升历史高频错词权重；
    // 已跨日连续 2 次零提示答对(consecutiveOk>=2)则毕业移出紧急加练池。
    // 注意：与 pastAnswerLog 一致，今日（selectedDateStr）刚刚触发毕业（lastOkDate===今日）或刚刚满 2 错（wrongCount===2 且 lastDate===今日）
    // 的条目一律在次日生效，确保全天各模块题单从早到晚 100% 恒定，绝不在做题中途抽走已排入的题目！
    const grammarLedger: Parameters<typeof selectGrammarRetryKeys>[0]['ledger'] = [];
    Object.values(mistakeLedgerState || {}).forEach((entry: any) => {
      if (!entry || !entry.q) return;
      const em = String(entry.m || '');
      if (em === 'grammar_drill' || em === 'quiz_grammar' || em === 'zhgr') {
        const gk = promptKeyOf(entry.q);
        if (em !== 'zhgr' || GRAMMAR_PROMPT_KEYS.has(gk)) {
          grammarLedger.push({ ...entry, key: gk });
          return;
        }
      }
      const wCount = Number(entry.wrongCount) || 0;
      const cOk = Number(entry.consecutiveOk) || 0;
      if (wCount < 2) return;
      if (wCount === 2 && String(entry.lastDate || '') === selectedDateStr) return;
      if (cOk >= 2 && String(entry.lastOkDate || '') !== selectedDateStr) return;
      const ck = cleanGreekForComparison(String(entry.q));
      if (!ck) return;
      if (String(entry.m || '') === 'glossary') {
        if (!recentGlossarySolvedKeys.has(ck)) unresolvedGlossaryWrongKeys.add(ck);
      } else if (!['cloze', 'grammar_drill', 'quiz_grammar', 'mg_math', 'mg_greek'].includes(String(entry.m || ''))) {
        if (!recentSolvedWordKeys.has(ck)) {
          unresolvedWrongWordKeys.add(ck);
          noteWrongRank(ck, em);
        }
      }
    });

    const srsForgotKeys = new Set<string>();
    Object.entries(vocabSrsState || {}).forEach(([k, entry]: [string, any]) => {
      if (entry && ((entry.level === 0 && String(entry.nextDue || '') <= selectedDateStr) || entry.clearedOn === selectedDateStr)) {
        const ck = cleanGreekForComparison(k);
        if (ck) srsForgotKeys.add(ck);
      }
    });

    return {
      recentSolvedWordKeys,
      unresolvedWrongWordKeys,
      recentGlossarySolvedKeys,
      unresolvedGlossaryWrongKeys,
      srsForgotKeys,
      wrongWordMinRank,
      recentClozePrefixes,
      recentGrammarOutcome,
      grammarRetryKeys: selectGrammarRetryKeys({
        recentOutcome: recentGrammarOutcome,
        ledger: grammarLedger,
        isKnown: (k) => GRAMMAR_PROMPT_KEYS.has(k),
        today: selectedDateStr,
      }),
    };
  }, [pastAnswerLog, vocabSrsState, mistakeLedgerState, selectedDateStr]);

  const priorityBoostIds = useMemo(() => {
    const boost = new Set<number>();
    const { unresolvedWrongWordKeys, srsForgotKeys } = pastAnswerInsights;
    if (unresolvedWrongWordKeys.size === 0 && srsForgotKeys.size === 0) return boost;
    unlockedVocab.forEach(w => {
      const ck = cleanGreekForComparison(w.word_greek);
      if (ck && (unresolvedWrongWordKeys.has(ck) || srsForgotKeys.has(ck))) {
        boost.add(w.id);
      }
    });
    return boost;
  }, [unlockedVocab, pastAnswerInsights]);

  const boostMinRank = useMemo(() => {
    const m = new Map<number, number>();
    unlockedVocab.forEach(w => {
      if (!priorityBoostIds.has(w.id)) return;
      const r = pastAnswerInsights.wrongWordMinRank.get(cleanGreekForComparison(w.word_greek));
      if (r !== undefined) m.set(w.id, r);
    });
    return m;
  }, [unlockedVocab, priorityBoostIds, pastAnswerInsights]);

  // 今天的卡组 = 今天这几个复习单元里的词 + 所有命中艾宾浩斯节点(0/1/2/4/7/15/30/60/90天及1-2天顺延)的自定义词 + 错题/闪卡加练词
  const dailyDeck = useMemo(() => {
    if (todayReviewUnits.length === 0 && unlockedVocab.length === 0) return [];
    const byId = new Map<number, Word>();
    unlockedVocab.forEach(w => byId.set(w.id, w));

    const deck: Word[] = [];
    const inDeck = new Set<number>();
    const addWord = (w?: Word) => {
      if (w && !inDeck.has(w.id)) {
        inDeck.add(w.id);
        deck.push(w);
      }
    };

    todayReviewUnits.forEach(u => {
      u.wordIds.forEach(id => addWord(byId.get(id)));
    });

    // 所有带 note_date 的自定义词（自录生词 / 私教笔记 / 历史故事词）：
    // 按其自身精确 note_date 检查是否命中 [0, 1, 2, 4, 7, 15, 30, 60, 90] 遗忘曲线节点或前 1-2 天未考顺延窗口；
    // 同时纳入前几日错题与闪卡「忘了」加练词，彻底打通 7 天后的长期记忆曲线！
    unlockedVocab.forEach(w => {
      if (priorityBoostIds.has(w.id)) {
        addWord(w);
        return;
      }
      if (!w.note_date) return;
      const diffDays = daysBetween(w.note_date, selectedDateStr);
      if (
        diffDays >= 0 &&
        (EBBINGHAUS_INTERVALS.includes(diffDays) ||
          EBBINGHAUS_INTERVALS.includes(diffDays - 1) ||
          EBBINGHAUS_INTERVALS.includes(diffDays - 2))
      ) {
        addWord(w);
      }
    });

    // 排序: 今天到期的排最前, 其余按 A1-A -> A1-B -> A2 -> B 的学习顺序
    const sortBooks = (a: Word, b: Word) => {
      const dueA = priorityBoostIds.has(a.id) || isWordDueToday(a.id, selectedDateStr, activatedDates);
      const dueB = priorityBoostIds.has(b.id) || isWordDueToday(b.id, selectedDateStr, activatedDates);
      if (dueA && !dueB) return -1;
      if (!dueA && dueB) return 1;

      if (dueA && dueB) {
        const dateParts = selectedDateStr.split('-');
        const y = parseInt(dateParts[0], 10) || 2026;
        const m = parseInt(dateParts[1], 10) || 6;
        const d = parseInt(dateParts[2], 10) || 20;
        const dateSeed = y * 372 + m * 31 + d;
        return dailyHash(a.id, dateSeed) - dailyHash(b.id, dateSeed);
      }

      const order: Record<string, number> = { 'A1-A': 1, 'A1-B': 2, 'A2': 3, 'B1': 4, 'B': 4 };
      const bookA = order[a.book_id.toUpperCase()] || 99;
      const bookB = order[b.book_id.toUpperCase()] || 99;
      if (bookA !== bookB) return bookA - bookB;
      if (a.unit !== b.unit) return a.unit - b.unit;
      return a.id - b.id;
    };

    return deck.sort(sortBooks);
  }, [todayReviewUnits, unlockedVocab, activatedDates, selectedDateStr, priorityBoostIds]);


  // Determine if active level is A1 or A2 based on current active vocabulary
  const activeExamLevel = useMemo(() => {
    if (dailyDeck.length === 0) return 'A1';
    const hasA2 = dailyDeck.some(w => w.book_id.toLowerCase() === 'a2');
    return hasA2 ? 'A2' : 'A1';
  }, [dailyDeck]);

  // Helper to dynamically build tips for regular vocabulary
  const getDynamicTip = (wordObj: any): string => {
    if (!wordObj) return '';
    let tip = '';
    if (wordObj.isExam && wordObj.detailed_tip) {
      tip = wordObj.detailed_tip;
    } else {
      const isSentence = wordObj.type === 'sentence' || (wordObj.example_greek && wordObj.example_greek.trim().length > 0);
      const gr = wordObj.greek || wordObj.word_greek || '';
      const zh = wordObj.chinese || wordObj.word_chinese || '';
      const pron = wordObj.pronunciation ? `[发音: ${wordObj.pronunciation}]` : '';
      
      tip = `【学习解析】\n- 希腊语原词/句: ${gr}\n- 中文释义: ${zh} ${pron}\n`;
      if (wordObj.example_greek && wordObj.example_greek !== gr) {
        tip += `- 对应例句: ${wordObj.example_greek}\n`;
        if (wordObj.example_chinese) {
          tip += `- ${hasRealExampleTranslation(wordObj) ? '例句意思' : '词形说明'}: ${wordObj.example_chinese}\n`;
        }
      }
      
      const cleanGr = gr.toLowerCase().trim();
      if (cleanGr.endsWith('ω')) {
        tip += `- 语法特征: 这是一个以 -ω 结尾的一类主动语态动词现在时。`;
      } else if (cleanGr.endsWith('ος') || cleanGr.endsWith('ης')) {
        tip += `- 语法特征: 这是一个阳性名词，修饰冠词通常用 ο。`;
      } else if (cleanGr.endsWith('α') || cleanGr.endsWith('η')) {
        tip += `- 语法特征: 这是一个阴性名词，修饰冠词通常用 η。`;
      } else if (cleanGr.endsWith('ο') || cleanGr.endsWith('ι') || cleanGr.endsWith('μα')) {
        tip += `- 语法特征: 这是一个中性名词，修饰冠词通常用 το。`;
      }
    }
    return tip.replace(/\*\*/g, '');
  };

  /** 是不是希腊/拉丁字母 —— 用来判断「词边界」, 中文没有这种边界 */
  const isLetterChar = (ch: string) => !!ch && /[A-Za-z\u0370-\u03FF\u1F00-\u1FFF]/.test(ch);

  /**
   * 把文本里出现的标准答案全部盖成 ▢▢▢。
   *
   * 提示框里绝对不能露答案。希腊语/拉丁词按「词边界」匹配 ——
   * 否则答案是 ο / η 这种冠词时, 会把整段解析打成马赛克;
   * 中文没有空格边界, 直接按子串盖, 多盖一点不亏。
   */
  const maskAnswerInText = (text: string, answers: (string | undefined | null)[]): string => {
    let out = String(text || '');
    const list = Array.from(new Set(
      (answers || [])
        .filter(Boolean)
        .flatMap(a => String(a).split(/[\/、，,;；|]/))
        .map(a => a.trim())
        .filter(a => a.length > 0)
    )).sort((a, b) => b.length - a.length);   // 先盖长的, 免得长答案只被盖掉一半

    // 去重音 + 转小写, 并记住每个字符原来在第几位 —— 全项目的规矩就是先归一化再比对,
    // 否则 καμιά 和 καμία 会被当成两个词, 提示里照样把答案说出来。
    const foldWithMap = (t: string) => {
      const chars: string[] = [];
      const map: number[] = [];
      for (let k = 0; k < t.length; k++) {
        const dec = t[k].normalize('NFD').replace(/[̀-ͯͅ]/g, '').toLowerCase();
        for (const c of dec) { chars.push(c); map.push(k); }
      }
      return { folded: chars.join(''), map };
    };

    for (const ans of list) {
      const foldedAns = foldWithMap(ans).folded;
      if (!foldedAns) continue;
      const hasCJK = /[一-龥]/.test(ans);
      const { folded, map } = foldWithMap(out);

      // 先在归一化后的文本上找出所有要盖掉的区间, 再回到原文一次性替换
      const spans: Array<[number, number]> = [];
      let i = 0;
      while (i <= folded.length - foldedAns.length) {
        if (folded.startsWith(foldedAns, i)) {
          const from = map[i];
          const to = map[i + foldedAns.length - 1] + 1;
          const before = from > 0 ? out[from - 1] : '';
          const after = out[to] || '';
          if (hasCJK || (!isLetterChar(before) && !isLetterChar(after))) {
            spans.push([from, to]);
            i += foldedAns.length;
            continue;
          }
        }
        i++;
      }
      if (spans.length === 0) continue;

      let res = '';
      let cursor = 0;
      for (const [from, to] of spans) {
        if (from < cursor) continue;          // 区间重叠时以先找到的为准
        res += out.slice(cursor, from) + '▢▢▢';
        cursor = to;
      }
      res += out.slice(cursor);
      out = res;
    }
    return out;
  };

  /**
   * 「提示」= 引导他自己想出来, 里面绝不出现答案。
   *
   * answerSide 说明这道题要学生产出哪一边:
   *   'greek'   -> 学生要写希腊语(拼写 / 汉译希), 希腊语是答案, 中文可以给
   *   'chinese' -> 学生要写中文(选择 / 希译汉), 中文是答案, 希腊语本来就在题面上
   *   'judge'   -> 判断题, 答案是「对/错」, 真实释义一律不能露
   */
  const getGuidingHint = (wordObj: any, answerSide: 'greek' | 'chinese' | 'judge'): string => {
    if (!wordObj) return '';
    const gr = String(wordObj.greek || wordObj.word_greek || '');
    const zh = String(wordObj.chinese || wordObj.word_chinese || '');
    const secret = answerSide === 'greek' ? [gr] : [zh];
    const lines: string[] = [];

    if (answerSide === 'greek') {
      const letters = gr.replace(/[^\p{L}]/gu, '');
      if (letters.length >= 2 && !wordObj.hideLetterHint) {
        lines.push(`- 首字母是 ${letters[0]}，一共 ${letters.length} 个字母（不数空格和标点）。`);
      }
      if (zh && !wordObj.isGrammar) lines.push(`- 中文意思：${zh}`);
    } else {
      if (gr) lines.push(`- 希腊语原文：${gr}`);
      if (wordObj.pronunciation) lines.push(`- 读音：${wordObj.pronunciation}`);
      if (answerSide === 'chinese') {
        const zhChars = zh.replace(/[^\u4e00-\u9fa5]/g, '');
        if (zhChars.length > 0 && zhChars.length <= 8) {
          lines.push(`- 中文答案是 ${zhChars.length} 个字，第一个字是「${zhChars[0]}」。`);
        }
      }
    }

    // 词形线索: 只说「这是什么词」, 不说是哪个词。整句题不给这条(词尾判断会误导)
    if (!wordObj.isGrammar) {
      const badge = inferGreekGrammarBadge(wordObj);
      if (badge) {
        lines.push(`- 词形线索：${badge.label}。`);
      }
    }

    // 课本例句: 先把答案挖掉再给
    if (wordObj.example_greek && wordObj.example_greek !== gr) {
      lines.push(`- 课本例句：${maskAnswerInText(String(wordObj.example_greek), secret)}`);
      if (wordObj.example_chinese) {
        lines.push(`  （${maskAnswerInText(String(wordObj.example_chinese), secret)}）`);
      }
    }

    // 语法题自带的解析删掉【课本原句】再盖掉答案, 就是一条很好的引导。
    // 但 A1/A2 真题的 detailed_tip 是逐字母、逐词的答案详解(连 σ-χ-ο-λ-ε-ί-ο 都拆好了),
    // 盖不干净 —— 那种整段只放进「查看答案」, 提示里一个字都不给。
    if (wordObj.detailed_tip && wordObj.isGrammar) {
      const stripped = String(wordObj.detailed_tip)
        .split('\n')
        .filter(l => l.indexOf('【课本原句】') === -1)
        .join('\n')
        .replace(/\*\*/g, '')
        .trim();
      if (stripped) {
        const masked = maskAnswerInText(stripped, [...secret, wordObj.answer, gr, zh]);
        lines.push('');
        lines.push(masked);
      }
    }

    if (wordObj.isExam && !wordObj.isGrammar) {
      lines.push('');
      lines.push('- 这题出自真题课文，先回想课文里出现过的那一句；实在想不起来再点下面的「查看答案」。');
    }

    // 兜底再盖一次: 上面任何一行(包括我们自己写的词形线索)都不许把答案说出来
    const text = maskAnswerInText(lines.join('\n').trim(), secret);
    return text || '这道题没有额外线索了，回想一下课本里出现过的那一句。';
  };

  /** 「查看答案」里展示什么: 标准答案 + 完整解析(含课本原句) */
  const getAnswerReveal = (wordObj: any, answerSide: 'greek' | 'chinese' | 'judge'): string => {
    if (!wordObj) return '';
    const gr = String(wordObj.greek || wordObj.word_greek || '');
    const zh = String(wordObj.chinese || wordObj.word_chinese || '');
    const head = answerSide === 'greek' ? `标准答案：${gr}`
      : answerSide === 'chinese' ? `标准答案：${zh}`
      : `正确的释义是：${zh}`;
    const full = getDynamicTip(wordObj);
    return full ? `${head}\n\n${full}` : head;
  };

  /**
   * 提示框的统一正文: 先给引导提示; 看完还不会, 再点一下才展开答案。
   * 换题时 showAnswer 会被统一收起, 下一题不会带着答案进场。
   */
  const renderHintWithAnswer = (
    hintText: string,
    answerText: string,
    revealed: boolean,
    onReveal: () => void,
    /**
     * 答案的第二道闸门(不传就是不设限, 给「已经提交过」的题用)。
     * 传进来的话: 看完提示还得再错够次数、再等满 3 秒, 才点得开。
     */
    gate?: { unlocked: boolean; secLeft: number; tryLeft: number }
  ) => {
    const locked = !!gate && !gate.unlocked;
    return (
    <>
      <div style={{ fontSize: '13px', color: '#1D1D1F', whiteSpace: 'pre-wrap', lineHeight: '1.6' }}>
        {hintText}
      </div>
      {!revealed ? (
        <button
          type="button"
          onClick={() => { if (!locked) onReveal(); }}
          disabled={locked}
          className="btn-premium"
          style={{
            marginTop: '12px', width: 'auto', padding: '8px 14px', fontSize: '13px', fontWeight: 700,
            border: `1px dashed ${locked ? '#D2D2D7' : '#D4380D'}`,
            background: locked ? '#F5F5F7' : '#FFFFFF',
            color: locked ? '#AEAEB2' : '#D4380D',
            cursor: locked ? 'not-allowed' : 'pointer'
          }}
          title={locked ? '答案要再熬一会儿：提示看完还得再试几次、再等几秒' : '看完提示还是想不出来，才点这里'}
        >
          {locked ? gateLabel(gate!, '答案') : '🔑 还是不会？查看答案'}
        </button>
      ) : (
        <div style={{
          marginTop: '12px', padding: '12px 14px', background: '#FFFFFF',
          border: '1px solid #FFD591', borderRadius: '10px'
        }}>
          <div style={{ fontSize: '12px', fontWeight: 800, color: '#D4380D', marginBottom: '6px' }}>
            ✅ 标准答案 / Απάντηση
          </div>
          <div style={{ fontSize: '13.5px', color: '#1D1D1F', whiteSpace: 'pre-wrap', lineHeight: '1.6', fontWeight: 600 }}>
            {answerText}
          </div>
        </div>
      )}
    </>
    );
  };

  // Compute Ebbinghaus counts per interval dynamically for visualization
  const ebbinghausStats = useMemo(() => {
    const targetDate = new Date(selectedDateStr);
    targetDate.setHours(0, 0, 0, 0);

    const counts: Record<number, number> = {};
    const dates: Record<number, string> = {};

    EBBINGHAUS_INTERVALS.forEach(interval => {
      counts[interval] = 0;
      const pastDate = new Date(targetDate);
      pastDate.setDate(targetDate.getDate() - interval);
      dates[interval] = pastDate.toISOString().split('T')[0];
    });

    allVocab.forEach(word => {
      const actDateStr = activatedDates[word.id];
      if (!actDateStr || actDateStr === 'LOCKED') return;

      const activationDate = new Date(actDateStr);
      activationDate.setHours(0, 0, 0, 0);

      const diffTime = targetDate.getTime() - activationDate.getTime();
      const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

      if (EBBINGHAUS_INTERVALS.includes(diffDays)) {
        counts[diffDays] = (counts[diffDays] || 0) + 1;
      }
    });

    return { counts, dates };
  }, [allVocab, activatedDates, selectedDateStr]);

  // Compute new words vs review words for selected date
  const { newWords, reviewWords } = useMemo(() => {
    const targetDate = new Date(selectedDateStr);
    targetDate.setHours(0, 0, 0, 0);

    const newW: Word[] = [];
    const revW: Word[] = [];

    allVocab.forEach((word) => {
      const actDateStr = activatedDates[word.id];
      if (!actDateStr || actDateStr === 'LOCKED') return;

      const activationDate = new Date(actDateStr);
      activationDate.setHours(0, 0, 0, 0);

      const diffTime = targetDate.getTime() - activationDate.getTime();
      const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

      if (diffDays === 0) {
        newW.push(word);
      } else if (diffDays > 0 && EBBINGHAUS_INTERVALS.includes(diffDays)) {
        revW.push(word);
      }
    });

    return { newWords: newW, reviewWords: revW };
  }, [allVocab, activatedDates, selectedDateStr]);
  const spannedMonths = useMemo(() => {
    if (todayReviewUnits.length === 0) return 0;
    // 今天这批复习里, 最早的那个单元是哪天学完的
    const oldest = todayReviewUnits
      .map(u => u.studyDate)
      .filter(Boolean)
      .reduce((a, c) => (c < a ? c : a), '9999-99-99');
    const diffDays = daysBetween(oldest, selectedDateStr);
    if (diffDays < 0) return 1;
    return Math.max(1, Math.round(diffDays / 30.4));
  }, [todayReviewUnits, selectedDateStr]);

  /**
   * 六张复习卡片的展示口径(家长定的):
   *   正在学的那个单元 —— 精确到课本第几页, 页码对得上课堂
   *   已经学过的      —— 一律只说第几单元, 不再报页码
   *   A1 儿童版       —— 教材没有可靠的单元页码带, 如实写「第 X–Y 页」, 不假装成单元
   *
   * 从前这里有两个坑, 一并修掉:
   *   1. 把合成单元号(1000+页码)当单元号印出来 -> 显示成「B1 U1186」
   *   2. 拿 B 本的目录去解释任何一本书的页码 ->「A1 第一分册第 174 页」
   *      被标成 B 本的「第 11 单元 旅行·假期」, 语法点也一起串台
   */
  const uniqueUnitsList = useMemo(() => {
    const N = todayReviewUnits.length;

    return todayReviewUnits.map((u, i) => {
      let labelCn = '', labelGr = '';
      if (i === 0) { labelCn = '最近的复习'; labelGr = 'Νεότερη Επανάληψη'; }
      else if (i === 1) { labelCn = '稍近的复习'; labelGr = 'Πρόσφατη Επανάληψη'; }
      else if (i >= N - 2 && N >= 5) { labelCn = '最遥远的复习'; labelGr = 'Αρχική Επανάληψη'; }
      else if (i === N - 1) { labelCn = '最遥远的复习'; labelGr = 'Αρχική Επανάληψη'; }
      else { labelCn = '稍远的复习'; labelGr = 'Παλαιότερη Επανάληψη'; }

      const info = describeReviewUnit(u);
      const days = daysBetween(u.studyDate, selectedDateStr);

      return {
        unitKey: u.key,
        bookId: u.bookId,
        unitNum: u.unitNo ?? 0,
        displayUnit: info.tag,
        dateRange: getWeekRangeStr(getMondayDateStr(u.studyDate)),
        mainTitle: info.title,
        translationText: info.sub,
        labelCn,
        labelGr,
        count: u.wordIds.length,
        isDue: isUnitDue(u, selectedDateStr),
        daysAgo: days,
      };
    });
  }, [todayReviewUnits, selectedDateStr]);




  // Matching game setups and helpers
  const setupMatchingRound = (pool: Word[], round: number, initialMatchedIds: number[] = []) => {
    const startIdx = round * 5;
    const roundWords = pool.slice(startIdx, startIdx + 5);
    const baseSeed = textSeed(`${selectedDateStr}:matching:${round}:${roundWords.map(w => w.id).join(',')}`);
    setMatchingGreek(seededShuffle([...roundWords], baseSeed + 17));
    setMatchingChinese(seededShuffle([...roundWords], baseSeed + 97));
    // 每重新发一次牌, 就把「已配对」重置为本组已持久化的进度（新一组为空数组）。
    const validIds = new Set(roundWords.map(w => w.id));
    setMatchedIds(initialMatchedIds.filter(id => validIds.has(id)));
    setSelectedGreekId(null);
    setSelectedChineseId(null);
    setMatchErrors({});
  };

  /**
   * 连连看今天一共几组: 按题池真实长度算, 不再写死 8 组。
   * 词不够 40 个的日子, 写死 8 会凭空多出几组空白卡片。
   */
  const matchingTotalRounds = Math.max(1, Math.ceil(matchingPool.length / 5));

  /**
   * 进入下一组 (最后一组则收尾)。
   * 自动推进和「跳过本组」都走这一个出口, 免得两边各写各的、其中一边漏了发牌。
   */
  const goToNextMatchingRound = (opt?: { skipped?: boolean }) => {
    // 连连看没有「单题」, 一组就是一笔账。跳过本组 = 欠一组, 全连完 = 销一组。
    const realRound = matchingRoundMap ? (matchingRoundMap[matchingRound] ?? matchingRound) : matchingRound;
    noteQuestionDone('matching', `r${realRound}`, opt?.skipped);
    if (matchingRound + 1 < matchingTotalRounds) {
      const next = matchingRound + 1;
      recordPracticeProgress('matching', { doneId: `r${realRound}`, index: next, matchedIds: [] });
      setMatchingRound(next);
      setupMatchingRound(matchingPool, next);
    } else {
      handleGameComplete(40, matchingPool.length);
    }
  };

  /**
   * 「屏幕上这一组连完了, 就自动进下一组」。
   *
   * 从前这个判断写在 checkMatch 里, 拿 matchingPool.slice(matchingRound * 5) 去比对。
   * 一旦「组号」和「屏幕上真正发出来的牌」对不上, 这个判断就永远为假 ——
   * 典型触发路径: 点一次「跳过本组」, 组号 +1 了却没重新发牌, 于是屏幕上还是上一组的牌;
   * 学生把它们全连完, 程序却在拿下一组的词做检查, 自然永远不推进;
   * 再点「跳过本组」也只是组号继续 +1, 牌一张没换, 全灰、连不动、跳不走, 彻底卡死。
   *
   * 现在直接看**屏幕上这一组的牌**是不是都配对完了, 组号对不对都不影响结果。
   */
  React.useEffect(() => {
    if (activeModule !== 'matching') return;
    if (matchingGreek.length === 0) return;
    if (!matchingGreek.every(w => matchedIds.includes(w.id))) return;
    const timer = setTimeout(() => goToNextMatchingRound(), 600);
    return () => clearTimeout(timer);
  }, [activeModule, matchingGreek, matchedIds, matchingRound, matchingPool]);

  /**
   * 回车 = 点屏幕上那个蓝色主按钮(确认提交 / 检查答案 / 验证答案 / 下一题)。
   *
   * 各模块主按钮名字不一样, 所以不去一个个绑函数, 而是统一给它们打上
   * data-primary-action 标记, 回车时点「页面上第一个没被禁用的那一个」——
   * 按钮自己的禁用条件(没选选项、没输入答案)照常生效, 回车绕不过校验。
   */
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat) return;              // 按住不放不许连点
      if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.isComposing || (e as any).keyCode === 229) return; // 中文输入法选字中的回车不算提交
      if (feedbackCtx) return;                                 // 报错弹窗开着时不穿透到底下的按钮
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.isContentEditable)) return; // 多行输入回车要换行
      const btn = document.querySelector<HTMLButtonElement>('[data-primary-action]:not([disabled])');
      if (!btn) return;
      e.preventDefault();   // 顺手挡掉「焦点还停在某个按钮上, 回车把它又点一次」
      btn.click();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [feedbackCtx]);

  const handleSelectCard = (type: 'greek' | 'chinese', id: number) => {
    if (wrongMatch || matchedIds.includes(id)) return;
    
    if (type === 'greek') {
      if (selectedGreekId === id) {
        setSelectedGreekId(null);
      } else {
        setSelectedGreekId(id);
        const wordObj = matchingPool.find(w => w.id === id);
        if (wordObj) {
          speakGreek(wordObj.word_greek);
        }
        if (selectedChineseId !== null) {
          checkMatch(id, selectedChineseId);
        }
      }
    } else {
      if (selectedChineseId === id) {
        setSelectedChineseId(null);
      } else {
        setSelectedChineseId(id);
        if (selectedGreekId !== null) {
          checkMatch(selectedGreekId, id);
        }
      }
    }
  };

  const checkMatch = (gId: number, cId: number) => {
    if (gId === cId) {
      // 每连对一对就记一步并记入刷题日志（完整覆盖 9/9 模块题数、正确率与易错词沉淀）
      bumpModuleStep('matching');
      const matchedWord = matchingPool.find(w => w.id === gId);
      const hadPriorError = (matchErrors[gId] || 0) > 0 || isQuestionLockedFailed('matching', gId);
      if (matchedWord) {
        logAnswer('matching', matchedWord.word_greek || '', !hadPriorError, false);
      }
      const newMatched = [...matchedIds, gId];
      setMatchedIds(newMatched);
      const realRound = matchingRoundMap ? (matchingRoundMap[matchingRound] ?? matchingRound) : matchingRound;
      const roundComplete = matchingGreek.length > 0 && matchingGreek.every(w => newMatched.includes(w.id));
      recordPracticeProgress('matching', {
        doneId: roundComplete ? `r${realRound}` : undefined,
        index: roundComplete ? matchingRound + 1 : matchingRound,
        matchedIds: roundComplete ? [] : newMatched,
      });
      setSelectedGreekId(null);
      setSelectedChineseId(null);
      
      setMatchErrors(prev => {
        const next = { ...prev };
        delete next[gId];
        return next;
      });

      // 「这一组连完了没有」的判断统一放在上面那个 useEffect 里做:
      // 它看的是屏幕上真实发出来的牌, 不会因为组号和牌错位就永远推不动。
    } else {
      setWrongMatch(true);
      markQuestionFirstTryFailed('matching', gId);
      markQuestionFirstTryFailed('matching', cId);
      setMatchErrors(prev => ({
        ...prev,
        [gId]: (prev[gId] || 0) + 1,
        [cId]: (prev[cId] || 0) + 1
      }));
      setTimeout(() => {
        setSelectedGreekId(null);
        setSelectedChineseId(null);
        setWrongMatch(false);
      }, 800);
    }
  };

  // 2. Spelling Game (40 words limit — 方案 A：前置词性线索 + 整词自由拼写后核对 + 同义词/语义兜底)
  const [spellingIndex, setSpellingIndex] = useState(0);
  const [spellText, setSpellText] = useState('');
  const [scrambledLetters, setScrambledLetters] = useState<string[]>([]);
  const [spellingCompleted, setSpellingCompleted] = useState(false);
  const [spellingCompletedKey, setSpellingCompletedKey] = useState<string | null>(null);
  const [spellingChecking, setSpellingChecking] = useState(false);
  const [spellingWrongList, setSpellingWrongList] = useState<string[]>([]);
  const [spellingFeedback, setSpellingFeedback] = useState<null | {
    kind: 'exact_pass' | 'synonym_pass' | 'wrong_spelling' | 'info' | 'ai_offline';
    text: string;
    letterFeedback?: LetterCheckCell[];
    usedAi?: boolean;
    matchedInput?: string;
  }>(null);
  const spellingInputRef = React.useRef<HTMLInputElement | null>(null);

  // Helper to shuffle and rotate word pools deterministically by date and module seed
  // This guarantees that every day, different words and question types are selected for each practice module!
  const getRotatedModulePool = (deck: Word[], limit: number, moduleSeed: number) => {
    let pool = [...deck];
    pool = filterDuplicateTranslations(pool);
    if (pool.length < limit) {
      const extraNeeded = limit - pool.length;
      const fallbackList = filterDuplicateTranslations(
        unlockedVocab.filter(w => !pool.some(p => p.id === w.id))
      );
      pool = [...pool, ...fallbackList.slice(0, extraNeeded)];
    }
    const parts = selectedDateStr.split('-');
    const y = parseInt(parts[0], 10) || 2026;
    const m = parseInt(parts[1], 10) || 7;
    const d = parseInt(parts[2], 10) || 5;
    const daySeed = (y * 372 + m * 31 + d) * 101 + moduleSeed * 37;

    return pool.sort((a, b) => {
      const hashA = ((a.id * 137 + daySeed) ^ (moduleSeed * 19)) % 10000;
      const hashB = ((b.id * 137 + daySeed) ^ (moduleSeed * 19)) % 10000;
      return hashA - hashB;
    }).slice(0, limit);
  };


  /**
   * 把当天的词**分配**给各题型，互不重叠。
   * 旧做法是每个题型都从同一副 dailyDeck 里重新抽一遍（只是换了随机种子），
   * 于是同一个词必然在拼写/选择/连连看/两种翻译里反复出现 —— 这就是「老做重复题」的根因。
   */
  const MODULE_SPECS: Array<{ key: string; want: number; ok?: (w: any) => boolean }> = MODULE_SPECS_CONST;

  /**
   * 今天这一天, 整个语法题库该按什么顺序出。
   * 同时结合「前 3 天纯函数递推 + 真实 pastAnswerLog 已做题面」双重避重，确保当天录新词也绝不会让语法题重样。
   */
  const grammarOrderedForDay = useMemo(() => {
    const bFrontier = getBookFrontier(pageMarksState, 'b1');
    const unlocked = new Set<string>();
    (unitKnowledgeData as any[]).forEach(u => {
      const d = getUnitStudyDate(u.book_id, u.unit, unitStudyDates);
      if (d !== 'LOCKED' && d <= selectedDateStr) unlocked.add(DRILL_KEY(u.book_id, u.unit));
    });
    allReviewUnits.forEach(u => {
      if (!u.unitNo) return;
      const b = u.bookId.toLowerCase();
      unlocked.add(DRILL_KEY(b === 'b' ? 'b1' : b, (b === 'b1' || b === 'b') ? 39 + u.unitNo : u.unitNo));
    });

    const avoid = new Set<number>();
    for (let back = LOOKBACK_DAYS; back >= 1; back--) {
      const dstr = shiftDateStr(selectedDateStr, -back);
      const past = pickDailyReviewUnits(allReviewUnits, dstr, 6);
      const pastOrdered = orderDrillsForDay(dstr, drillKeysOfUnits(past), unlocked, bFrontier, disabledDrillSet);
      const pastDayList = [...pastOrdered.filter(d => !avoid.has(d.id)), ...pastOrdered.filter(d => avoid.has(d.id))];
      pastDayList.slice(0, DRILLS_PER_DAY + GRAMMAR_IN_QUIZ + GRAMMAR_IN_ZHGR).forEach(d => avoid.add(d.id));
    }
    if (pastAnswerInsights.recentGrammarOutcome.size > 0) {
      ALL_GRAMMAR_DRILLS.forEach(d => {
        if (pastAnswerInsights.recentGrammarOutcome.has(grammarPromptKey(d))) avoid.add(d.id);
      });
    }

    const ordered = orderDrillsForDay(selectedDateStr, drillKeysOfUnits(todayReviewUnits), unlocked, bFrontier, disabledDrillSet);
    const fresh = ordered.filter(d => !avoid.has(d.id));
    const reused = ordered.filter(d => avoid.has(d.id));

    // 做错过的语法题专门占名额回来（ordered 已过滤没教到的页码和家长停用的题）
    const orderedByKey = new Map<string, any>();
    ordered.forEach(d => {
      const gk = grammarPromptKey(d);
      if (!orderedByKey.has(gk)) orderedByKey.set(gk, d);
    });
    const retryDrills = pastAnswerInsights.grammarRetryKeys
      .map(k => orderedByKey.get(k)).filter(Boolean);

    // 将先测后教回流的句子/语法错题优先置顶合入今日语法池；排不上的次日继续排
    const dueBackflowDrills = assignDrillIds(selectDueBackflow((practiceBackflowItems || [])
      .filter((bf: any) => {
        // 仅语文与历史题回流到希腊语语法特训；数学/英语不混入希腊语语法模块（其词汇已通过 keyTermEl 进入词库）
        if (bf?.subject && bf.subject !== 'glossa' && bf.subject !== 'istoria') return false;
        // 拦截旧版因 keyTerms 覆盖题面导致的损坏条目（防平板本地旧缓存残留）
        if (String(bf?.promptZh || '').startsWith('核心词义巩固：')) return false;
        const rawEl = String(bf?.promptEl || '').trim();
        const expected = String(bf?.expectedAnswer || '').trim();
        if (!rawEl || !expected) return false;
        if (bf?.qType === 'choice') {
          const opts = Array.isArray(bf.options) ? bf.options : [];
          if (opts.length < 2 || !opts.includes(expected)) return false;
        } else if (rawEl.split(/\s+/).length <= 3 && !rawEl.includes('_')) {
          return false;
        }
        return true;
      }), selectedDateStr)
      .map((bf: any, idx: number) => ({
        srcId: String(bf.id || idx),
        bfId: String(bf.id || ''),
        book_id: 'adaptive_backflow',
        unit: 1,
        drill_type: bf.qType === 'choice' && Array.isArray(bf.options) && bf.options.length >= 2 ? 'choice' : 'cloze',
        skill_type: bf.conceptSlug || 'backflow_review',
        question: `${bf.promptEl}\n（${bf.promptZh || ''}）`,
        translation: `先测后教错题回流 · ${bf.bookCode || ''}`,
        options: bf.options || [],
        answer: bf.expectedAnswer || '',
        acceptable_answers: bf.acceptableAnswers || [bf.expectedAnswer || ''],
        detailed_tip: bf.tipZh || '来自区块一/三先测后教错题回流，巩固吃透！',
      })), 950000, 20000);

    const isValidChoiceDrill = (d: any) =>
      d?.drill_type !== 'choice' ||
      (Array.isArray(d.options) && d.options.length >= 2 && d.options.includes(d.answer));

    // 去重合并：先测后教错题回流 -> 三年级语/史静态核心补基题 -> 常规语法特训
    const seenPrompt = new Set<string>();
    const merged: any[] = [];
    for (const d of [...dueBackflowDrills, ...retryDrills, ...g3StaticPracticeDrills, ...fresh, ...reused]) {
      if (!isValidChoiceDrill(d)) continue;
      const pk = grammarNormKey(String(d?.question || '').split('\n')[0]).slice(0, 32);
      if (pk && seenPrompt.has(pk)) continue;
      if (pk) seenPrompt.add(pk);
      merged.push(d);
    }
    return merged;
  }, [selectedDateStr, unitStudyDates, todayReviewUnits, allReviewUnits, pageMarksState, disabledDrillSet, pastAnswerInsights, practiceBackflowItems, g3StaticPracticeDrills]);

  // v2.0 Grammar & Communicative Dialogue Daily Pool (30 Questions Daily Workout)
  const grammarDrillPoolAll = useMemo(
    () => grammarOrderedForDay.slice(0, DRILLS_PER_DAY),
    [grammarOrderedForDay]);
  const grammarDrillPool = useMemo(
    () => applyMakeup('grammar_drill', grammarDrillPoolAll, (x: any) => String(x.id), grammarOrderedForDay),
    [grammarDrillPoolAll, grammarOrderedForDay, makeupSnapshot]);

  const grammarSpillover = useMemo(() => {
    const usedId = new Set<number>(grammarDrillPoolAll.map((d: any) => d.id));
    const seen = new Set<string>(grammarDrillPoolAll.map((d: any) => grammarNormKey(d.question)));
    const choice: any[] = [];
    const cloze: any[] = [];
    for (const d of grammarOrderedForDay) {
      if (choice.length >= GRAMMAR_IN_QUIZ && cloze.length >= GRAMMAR_IN_ZHGR) break;
      if (usedId.has(d.id)) continue;
      const key = grammarNormKey(d.question);
      if (seen.has(key)) continue;
      if (d.drill_type === 'choice' && Array.isArray(d.options) && d.options.length > 1 && d.options.includes(d.answer)) {
        if (choice.length >= GRAMMAR_IN_QUIZ) continue;
        choice.push(d);
      } else if ((d.drill_type === 'cloze' || d.drill_type === 'translate') && d.answer) {
        if (cloze.length >= GRAMMAR_IN_ZHGR) continue;
        cloze.push(d);
      } else {
        continue;
      }
      seen.add(key);
    }
    return { choice, cloze };
  }, [grammarOrderedForDay, grammarDrillPoolAll]);

  /** 已解锁的课本填空题：同时结合「前 3 天历史单元递推 + 真实 pastAnswerLog 已做原句」双重避重 */
  const clozePool = useMemo(() => {
    const avoid = new Set<number>();
    for (let back = LOOKBACK_DAYS; back >= 1; back--) {
      const d = shiftDateStr(selectedDateStr, -back);
      const units = pickDailyReviewUnits(allReviewUnits, d, 6);
      const pastOrdered = orderClozeForDay(CLOZE_ALL, pageMarksState, unitStudyDates, d, units, disabledDrillSet);
      const pastDayList = [...pastOrdered.filter((c: any) => !avoid.has(c.id)), ...pastOrdered.filter((c: any) => avoid.has(c.id))];
      pastDayList.slice(0, CLOZE_PER_DAY).forEach((c: any) => avoid.add(c.id));
    }
    if (pastAnswerInsights.recentClozePrefixes.size > 0) {
      CLOZE_ALL.forEach((c: any) => {
        const pref = String(c?.cloze || '').trim().slice(0, 32);
        if (pref && pastAnswerInsights.recentClozePrefixes.has(pref)) avoid.add(c.id);
      });
    }
    const ordered = orderClozeForDay(CLOZE_ALL, pageMarksState, unitStudyDates, selectedDateStr, todayReviewUnits, disabledDrillSet);
    return [...ordered.filter((c: any) => !avoid.has(c.id)), ...ordered.filter((c: any) => avoid.has(c.id))];
  }, [pageMarksState, unitStudyDates, selectedDateStr, todayReviewUnits, allReviewUnits, disabledDrillSet, pastAnswerInsights]);

  /**
   * 前 3 天已经出过哪些单词：
   *  1. 直接采信真实做题日志（pastAnswerLog 中答对过的词），即使当天新录再多生词也绝不会冲掉真实历史；
   *  2. 按当时真实已解锁词表重算前 3 天（含连连看等未记单题日志的模块），补齐完整防重集合。
   */
  const recentlyUsedWordIds = useMemo(() => {
    const used = new Set<number>();
    if (pastAnswerInsights.recentSolvedWordKeys.size > 0) {
      unlockedVocab.forEach(w => {
        const ck = cleanGreekForComparison(w.word_greek);
        if (ck && pastAnswerInsights.recentSolvedWordKeys.has(ck)) used.add(w.id);
      });
    }
    if (allReviewUnits.length === 0) return used;
    for (let back = LOOKBACK_DAYS; back >= 1; back--) {
      const d = shiftDateStr(selectedDateStr, -back);
      const poolOnD = unlockedVocab.filter(w => {
        const a = w.note_date || activatedDates[w.id];
        return !!a && a !== 'LOCKED' && a <= d;
      });
      if (poolOnD.length === 0) continue;
      const unitsOnD = buildReviewUnits({
        words: poolOnD,
        activatedDates,
        marks: pageMarksState,
        syllabusB: B_SYLLABUS,
        unitBands: A1_UNIT_BANDS,
        today: d,
      });
      const units = pickDailyReviewUnits(unitsOnD, d, 6);
      const ids = new Set<number>();
      units.forEach(u => u.wordIds.forEach(id => ids.add(id)));
      poolOnD.forEach(w => {
        if (!w.note_date) return;
        const diff = daysBetween(w.note_date, d);
        if (
          diff >= 0 &&
          (EBBINGHAUS_INTERVALS.includes(diff) ||
            EBBINGHAUS_INTERVALS.includes(diff - 1) ||
            EBBINGHAUS_INTERVALS.includes(diff - 2))
        ) {
          ids.add(w.id);
        }
      });
      const deckOnD = poolOnD.filter(w => ids.has(w.id));
      const part = partitionModules(deckOnD, poolOnD, d, used);
      Object.values(part).forEach(arr => arr.forEach((w: any) => used.add(w.id)));
    }
    return used;
  }, [allReviewUnits, unlockedVocab, activatedDates, pageMarksState, selectedDateStr, pastAnswerInsights]);

  const modulePartition = useMemo(() => {
    const level = activeExamLevel;
    const clozeToday = clozePool.slice(0, CLOZE_PER_DAY);
    const clozeSrc = new Set(clozeToday.map((c: any) => grammarNormKey(c.text)));
    const grammarQuizCount = grammarSpillover.choice.filter((d: any) => {
      const m = /【课本原句】(.+)/.exec(d.detailed_tip || '');
      const t = m ? grammarNormKey(m[1]) : '';
      return !t || !clozeSrc.has(t);
    }).length;
    const grammarZhgrCount = grammarSpillover.cloze.length;

    const wantOverrides: Partial<Record<string, number>> = {
      matching: Math.max(MATCHING_PER_DAY, MATCHING_PER_DAY + 4 - getDailyExams(level, 'matching', 1).length),
      spelling: Math.max(20, 40 - getDailyExams(level, 'spelling', 1).length),
      quiz: Math.max(15, 30 - clozeToday.length - grammarQuizCount - getDailyExams(level, 'quiz', 2).length),
      grzh: Math.max(15, TRANS_GR_ZH_PER_DAY - 4 - getDailyExams(level, 'translation_gr_zh', 1).length),
      zhgr: Math.max(12, TRANS_ZH_GR_PER_DAY - grammarZhgrCount - getDailyExams(level, 'translation_zh_gr', 1).length),
      // 今天读短文就不给判断题分词，这些词分到别的题型
      tf: slotThree === 'daily_reading' ? 0 : Math.max(15, TF_PER_DAY - getDailyExams(level, 'truefalse', 1).length),
    };

    return partitionModules(dailyDeck, unlockedVocab, selectedDateStr, recentlyUsedWordIds, {
      wantOverrides,
      priorityBoostIds,
      boostMinRank,
    });
  }, [dailyDeck, unlockedVocab, selectedDateStr, recentlyUsedWordIds, activeExamLevel, clozePool, grammarSpillover, priorityBoostIds, boostMinRank, slotThree]);

  const spellingPool = useMemo(() => {
    const pool = modulePartition.spelling || [];
    const toSpellItem = (w: Word) => ({
      ...w,
      isExam: false,
      detailed_tip: ''
    });
    const spellingItems = pool.map(toSpellItem);

    const level = activeExamLevel;
    const exams = getDailyExams(level, 'spelling', 1);
    const examItems = exams.map((q: any) => ({
      id: q.id,
      isExam: true,
      word_greek: q.greek,
      word_chinese: q.chinese,
      pronunciation: q.pronunciation || '',
      detailed_tip: q.detailed_tip
    }));

    const combined = [...spellingItems, ...examItems];
    return applyMakeup(
      'spelling',
      filterDuplicateTranslations(combined).slice(0, 40),
      (x: any) => String(x.id),
      () => [...combined, ...unlockedVocab.map(toSpellItem)]
    );
  }, [modulePartition, unlockedVocab, activeExamLevel, selectedDateStr, makeupSnapshot]);

  const currentSpellingWord = spellingPool[spellingIndex] || null;

  const spellingWordKey = currentSpellingWord
    ? `${currentSpellingWord.word_greek || ''}|${currentSpellingWord.word_chinese || ''}`
    : '';
  // 严格绑定题键：哪怕任何异步重绘发生在 useEffect 清理之前，也绝不允许把上一题的完成态串到下一题从而闪现答案
  const isCurrentSpellingCompleted = Boolean(
    spellingCompleted && spellingWordKey && spellingCompletedKey === spellingWordKey
  );
  const getSpellingTargetsForWord = (wordObj: any) => {
    if (!wordObj) return { primaryTargets: [] as string[], synonymTargets: [] as string[] };
    const rawGr = String(wordObj.word_greek || wordObj.greek || '');
    const rawZh = String(wordObj.word_chinese || wordObj.chinese || '');
    const approvedAlts = [
      ...(alternativeTranslations[cleanGreekForComparison(rawGr)] || []),
      ...(alternativeTranslations[cleanGreekForComparison(rawZh)] || []),
    ].filter(containsGreekLetter);

    const primaryTargets = getSpellingAcceptedTargets(wordObj, approvedAlts);
    const synonymTargets = getAcceptableGreekTranslations(rawGr, rawZh).filter(containsGreekLetter);
    return { primaryTargets, synonymTargets };
  };

  useEffect(() => {
    if (!spellingWordKey || !currentSpellingWord) return;
    const rawGr = String(currentSpellingWord.word_greek || '');
    const cleanWord = getCleanSpellingWord(rawGr);
    const chars = cleanWord.split('');
    // 字母块只放入主目标及其斜杠/-άω/-ώ 变体字母，避免把无关同义词塞进字母盘导致太杂乱
    const trayWords: string[] = [cleanWord];
    expandGreekSlashVariants(rawGr).forEach(v => {
      const c = removeGreekAccents(getSpellingTargetWord(v)).replace(/\s+/g, '');
      if (c && c.length >= 2 && !trayWords.includes(c)) trayWords.push(c);
    });
    if (cleanWord.endsWith('αω') && cleanWord.length >= 4) {
      trayWords.push(cleanWord.slice(0, -2) + 'ω');
    } else if (cleanWord.endsWith('ω') && !cleanWord.endsWith('αω') && cleanWord.length >= 3) {
      const aoCand = cleanWord.slice(0, -1) + 'αω';
      if (getDicts().gr.has(aoCand)) trayWords.push(aoCand);
    }
    trayWords.forEach(t => {
      for (const ch of t) {
        if (!chars.includes(ch)) chars.push(ch);
      }
    });
    const greekAlphabet = 'αβγδεζηθικλμνξοπρστυφχψω';
    const seed = textSeed(cleanWord);
    let k = 0;
    while (chars.length < Math.max(8, cleanWord.length + 3)) {
      const randChar = greekAlphabet[(seed + k * 31) % greekAlphabet.length];
      k++;
      if (!chars.includes(randChar)) {
        chars.push(randChar);
      }
      if (k > 200) break;
    }
    setScrambledLetters(seededShuffle(chars, seed));
    setSpellText('');
    setSpellingCompleted(false);
    setSpellingCompletedKey(null);
    setSpellingMistakes(0);
    setSpellingWrongFlash(false);
    setSpellingChecking(false);
    setSpellingFeedback(null);
    setSpellingWrongList([]);
    setShowTip(false);
    setShowAnswer(false);
  }, [spellingWordKey]);

  const handleCheckSpelling = async () => {
    if (!currentSpellingWord || isCurrentSpellingCompleted || spellingChecking) return;
    const rawTrim = spellText.trim();
    const { primaryTargets, synonymTargets } = getSpellingTargetsForWord(currentSpellingWord);
    const evalRes = evaluateSpellingAttempt({
      rawInput: rawTrim,
      primaryTargets,
      synonymTargets,
      chineseMeaning: currentSpellingWord.word_chinese || '',
    });

    if (evalRes.status === 'empty' || evalRes.status === 'non_greek') {
      setSpellingFeedback({ kind: 'info', text: evalRes.feedbackZh });
      return;
    }

    let passKind: 'exact_pass' | 'synonym_pass' | null =
      evalRes.status === 'exact_pass' || evalRes.status === 'synonym_pass'
        ? evalRes.status
        : null;
    let passNote = evalRes.feedbackZh;
    let usedSemanticAi = false;
    let wrongReason = evalRes.feedbackZh;

    if (evalRes.status === 'needs_semantic_check') {
      // 仅在孩子完整输入了另一个不同的希腊词（已排除同音拼错与差 1 字母手误）时，调用严格拼写语义校验兜底
      setSpellingChecking(true);
      const aiRes = await judgeTranslationSemanticApi(
        'zh_to_gr',
        String(currentSpellingWord.word_chinese || ''),
        String(currentSpellingWord.word_greek || ''),
        rawTrim,
        { strictSpelling: true }
      );
      setSpellingChecking(false);
      if (!aiRes) {
        setSpellingFeedback({ kind: 'ai_offline', text: AI_NO_RESPONSE_MSG });
        return;
      }
      if (aiRes.equivalent) {
        passKind = 'synonym_pass';
        usedSemanticAi = true;
        passNote = aiRes.reasonZh
          ? `拼得对！${aiRes.reasonZh}`
          : `拼得对！「${rawTrim}」也是「${currentSpellingWord.word_chinese}」的正确希腊语表达！`;
      } else if (aiRes.reasonZh) {
        wrongReason = `${aiRes.reasonZh}（对照上方词性标签和下方字母块再试试吧）`;
      }
    }

    if (passKind) {
      setSpellingCompleted(true);
      setSpellingCompletedKey(spellingWordKey);
      setSpellingWrongFlash(false);
      setSpellingFeedback({
        kind: passKind,
        text: passNote,
        usedAi: usedSemanticAi,
        matchedInput: rawTrim,
      });
      noteQuestionDone('spelling', currentSpellingWord?.id, false);
      recordPracticeProgress('spelling', {
        doneId: currentSpellingWord?.id,
        index: spellingIndex + 1,
      });
      const lockedFailed = isQuestionLockedFailed('spelling', currentSpellingWord?.id);
      logAnswer(
        'spelling',
        currentSpellingWord?.word_greek || '',
        !lockedFailed && spellingMistakes === 0 && !showAnswer,
        showTip || showAnswer,
        {
          a: rawTrim,
          ...(spellingWrongList.length > 0 ? { w: spellingWrongList } : {}),
          ...(spellingMistakes > 0 ? { slips: spellingMistakes } : {}),
          ...(usedSemanticAi ? { ai: true } : {}),
        }
      );
      return;
    }

    const nextMistakes = spellingMistakes + 1;
    setSpellingMistakes(nextMistakes);
    setSpellingWrongList(prev => (prev.includes(rawTrim) ? prev : [...prev, rawTrim].slice(-8)));
    markQuestionFirstTryFailed('spelling', currentSpellingWord?.id);
    setSpellingWrongFlash(true);
    setSpellingFeedback({
      kind: 'wrong_spelling',
      text: wrongReason,
      letterFeedback: evalRes.letterFeedback,
    });
    setTimeout(() => setSpellingWrongFlash(false), 500);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // 报错弹窗打开、中文/希腊语输入法组字中、或焦点已在输入框内时，绝不拦截键盘！
      if (activeModule !== 'spelling' || !currentSpellingWord || feedbackCtx) return;
      if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (isCurrentSpellingCompleted) return;
      if (e.key === 'Backspace') {
        e.preventDefault();
        setSpellText(prev => prev.slice(0, -1));
        setSpellingFeedback(prev => (prev?.kind === 'wrong_spelling' || prev?.kind === 'info' ? null : prev));
        spellingInputRef.current?.focus();
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        void handleCheckSpelling();
        return;
      }
      if (e.key.length === 1 && (containsGreekLetter(e.key) || e.key === ' ')) {
        e.preventDefault();
        setSpellText(prev => prev + e.key);
        setSpellingFeedback(prev => (prev?.kind === 'wrong_spelling' || prev?.kind === 'info' ? null : prev));
        spellingInputRef.current?.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeModule, currentSpellingWord, feedbackCtx, isCurrentSpellingCompleted, spellText, spellingMistakes, spellingChecking, showTip, showAnswer]);

  const isSentenceItem = (item: any) => {
    if (!item) return false;
    if (item.type === 'sentence') return true;
    const g = (item.greek || item.word_greek || '').trim();
    const c = (item.chinese || item.word_chinese || '').trim();
    return g.includes(' ') || g.length > 15 || c.length > 12;
  };

  const translationGrZhPool = useMemo(() => {
    const pool = modulePartition.grzh || [];
    let promotedSentenceCount = 0;
    const toGrZhWordItem = (word: Word, allowPromote = false) => {
      // 优先利用自带课本例句或短语升级为「语境句子翻译」，告别纯孤立单词死记
      const hasExamplePair =
        allowPromote &&
        promotedSentenceCount < 6 &&
        hasRealExampleTranslation(word) &&
        word.example_greek!.trim().length >= 8 &&
        word.example_chinese!.trim().length >= 3;
      if (hasExamplePair) promotedSentenceCount += 1;
      const useExample = hasExamplePair;
      const greekPrompt = useExample ? word.example_greek!.trim() : word.word_greek;
      const chineseTarget = useExample ? word.example_chinese!.trim() : word.word_chinese;
      const isSentence = useExample || isSentenceItem(word);
      return {
        id: word.id,
        isExam: false,
        type: isSentence ? 'sentence' : 'word',
        greek: greekPrompt,
        chinese: chineseTarget,
        wordGreek: word.word_greek,
        wordChinese: word.word_chinese,
        word_greek: word.word_greek,
        word_chinese: word.word_chinese,
        pronunciation: useExample ? '' : (word.pronunciation || ''),
        detailed_tip: ''
      };
    };
    const transItems = pool.map((word) => toGrZhWordItem(word, true));

    // 每日翻译大类固定混入 4 道「示范中学热身 · 2–3 句微阅读理解与分析题」（80 题轮换零重复）
    const mrList = (microReadingWarmupData as any[]) || [];
    const dateParts = selectedDateStr.split('-').map((x) => parseInt(x, 10) || 0);
    const dayNumber = dateParts[0] * 372 + dateParts[1] * 31 + dateParts[2];
    const mrPicked: any[] = [];
    if (mrList.length > 0) {
      const startIdx = (dayNumber * 4) % mrList.length;
      for (let k = 0; k < Math.min(4, mrList.length); k++) {
        const m = mrList[(startIdx + k) % mrList.length];
        mrPicked.push({
          id: m.id,
          isExam: false,
          isMicroReading: true,
          type: 'micro_reading',
          greek: m.passageGreek,
          chinese: m.passageZh,
          wordGreek: '',
          wordChinese: '',
          word_greek: m.passageGreek,
          word_chinese: m.passageZh,
          pronunciation: '',
          detailed_tip: m.analysisZh,
          microReading: m,
        });
      }
    }

    const baseTrans = filterDuplicateTranslations(transItems).slice(0, TRANS_GR_ZH_PER_DAY - mrPicked.length);
    const combined = [...baseTrans, ...mrPicked];
    return applyMakeup(
      'translation_gr_zh',
      combined.slice(0, TRANS_GR_ZH_PER_DAY),
      (x: any) => String(x.id),
      () => [...transItems, ...mrPicked, ...unlockedVocab.map((w) => toGrZhWordItem(w, false))]
    );
  }, [modulePartition, unlockedVocab, activeExamLevel, selectedDateStr, makeupSnapshot]);

  const translationZhGrPool = useMemo(() => {
    const pool = modulePartition.zhgr || [];
    const toZhGrWordItem = (word: Word) => {
      const isSentence = isSentenceItem(word);
      return {
        id: word.id,
        isExam: false,
        type: isSentence ? 'sentence' : 'word',
        greek: word.word_greek,
        chinese: word.word_chinese,
        wordGreek: word.word_greek,
        wordChinese: word.word_chinese,
        word_greek: word.word_greek,
        word_chinese: word.word_chinese,
        pronunciation: word.pronunciation || '',
        detailed_tip: ''
      };
    };
    const transItems = pool.map(toZhGrWordItem);

    const level = activeExamLevel;
    const exams = getDailyExams(level, 'translation_zh_gr', 1);
    const examItems = exams.map((q: any) => {
      const isExamSentence = (q.greek && q.greek.trim().includes(' ')) || (q.chinese && q.chinese.trim().length > 10);
      return {
        id: q.id,
        isExam: true,
        type: isExamSentence ? 'sentence' : 'exam',
        greek: q.greek,
        chinese: q.chinese,
        wordGreek: '',
        wordChinese: '',
        word_greek: q.greek,
        word_chinese: q.chinese,
        pronunciation: '',
        detailed_tip: q.detailed_tip
      };
    });

    // 语法填空/汉译希特训题: 本来就是「给提示写希腊语」, 跟这个模块干的是同一件事
    const toZhGrGrammarItem = (d: any) => ({
      id: d.id,
      isExam: true,          // 让提示框直接用题库自带的详细解析
      isGrammar: true,
      drillType: d.drill_type,
      type: 'grammar',
      greek: d.answer,
      chinese: d.question,   // 题面: cloze 是挖空的希腊语句子, translate 是中文句子
      hintZh: d.translation || '',
      wordGreek: '',
      wordChinese: '',
      word_greek: d.question,
      word_chinese: d.answer,
      pronunciation: '',
      detailed_tip: d.detailed_tip,
      acceptableAnswers: d.acceptable_answers || [d.answer],
    });
    const grammarItems = grammarSpillover.cloze.map(toZhGrGrammarItem);

    const combined = [...grammarItems, ...transItems, ...examItems];
    return applyMakeup(
      'translation_zh_gr',
      filterDuplicateTranslations(combined).slice(0, TRANS_ZH_GR_PER_DAY),
      (x: any) => String(x.id),
      () => [
        ...combined,
        ...grammarOrderedForDay
          .filter((d: any) => (d.drill_type === 'cloze' || d.drill_type === 'translate') && d.answer)
          .map(toZhGrGrammarItem),
        ...unlockedVocab.map(toZhGrWordItem),
      ]
    );
  }, [modulePartition, unlockedVocab, activeExamLevel, selectedDateStr, grammarSpillover, grammarOrderedForDay, makeupSnapshot]);

  // Glossary Review Pool（单词表每日必做复习 24 词：接入 3 天真实防重 + 错题次日加练 + 艾宾浩斯配额封顶与顺延 + 跨级同词去重 + 全库 ID 回查锁题）
  const glossaryReviewPool = useMemo(() => {
    const gKeys = Object.keys(GLOSSARY_RANGE);
    const marked = gKeys.filter(g => getBookFrontier(pageMarksState, g) > 0);
    if (marked.length === 0) {
      const masterList: any[] = (staticVocabData as any).master_glossary || [];
      const drillableMaster = masterList
        .filter((w: any) => !isBlockedProperName(w.word_greek || '') && isDrillableGlossaryEntry(w));
      return applyMakeup(
        'glossary_review',
        drillableMaster.filter((w: any) => w.scheduled_date === selectedDateStr).slice(0, 40),
        (x: any) => String(x.id),
        drillableMaster
      );
    }

    const out: any[] = [];
    marked.forEach(g => {
      const list = GLOSS_LISTS[GLOSS_KEY[g]] || [];
      const front = getBookFrontier(pageMarksState, g);
      list.slice(0, front).forEach((w: any) => {
        const d = getPageDate(pageMarksState, g, w.idx);
        if (!d) return;
        if (isBlockedProperName(w.word_greek || '')) return;
        if (!isDrillableGlossaryEntry(w)) return;
        out.push({ ...w, letter: (w.word_greek || '?')[0], tag: w.pos || '词', activated_on: d });
      });
    });

    const pickGlossaryForDate = (targetDate: string, avoidIds: Set<number>, boostKeys?: Set<string>) => {
      const p = targetDate.split('-');
      const daySeed = (parseInt(p[0], 10) || 2026) * 372 + (parseInt(p[1], 10) || 7) * 31 + (parseInt(p[2], 10) || 5);
      // A1/A2/B1 词表存在重复收录词（如 κατάσταση / βαθμός / αντικείμενο / καίω）：
      // 抽题时按 B1 > A2 > A1 保留首选词条去重，避免单轮 24 题重复考同一希腊词；out 全表仍保留全部 ID 供断点回查
      const seenGreekInDay = new Set<string>();
      const unlocked = out.filter(w => {
        if (w.activated_on > targetDate) return false;
        const ck = cleanGreekForComparison(w.word_greek || '');
        if (ck && seenGreekInDay.has(ck)) return false;
        if (ck) seenGreekInDay.add(ck);
        return true;
      });
      const prio: Array<{ w: any; rank: number; diff: number }> = [];
      const reg: any[] = [];

      unlocked.forEach(w => {
        const ck = cleanGreekForComparison(w.word_greek || '');
        if (boostKeys && ck && boostKeys.has(ck)) {
          prio.push({ w, rank: 0, diff: 0 });
          return;
        }
        const diff = daysBetween(w.activated_on, targetDate);
        if (diff === 0) {
          prio.push({ w, rank: 1, diff });
          return;
        }
        if (diff > 0 && EBBINGHAUS_INTERVALS.includes(diff)) {
          if (diff >= 4 && avoidIds.has(w.id)) {
            reg.push(w);
          } else {
            prio.push({ w, rank: avoidIds.has(w.id) ? 3 : 2, diff });
          }
          return;
        }
        if (diff > 0 && !avoidIds.has(w.id) && (EBBINGHAUS_INTERVALS.includes(diff - 1) || EBBINGHAUS_INTERVALS.includes(diff - 2))) {
          prio.push({ w, rank: 2, diff });
          return;
        }
        reg.push(w);
      });

      prio.sort((a, b) => {
        if (a.rank !== b.rank) return a.rank - b.rank;
        if (a.diff !== b.diff) return a.diff - b.diff;
        return dailyHash(a.w.id, daySeed) - dailyHash(b.w.id, daySeed);
      });
      // 2026-12-15 减负提质：每日词表特训收拢至 24 词（16 个新背/近期错题到期词 + 8 个远期巩固词），拒绝老熟词灌水
      const topPrio = prio.slice(0, 16).map(x => x.w);
      const overflowPrio = prio.slice(16).map(x => x.w);
      const sortedReg = [...reg].sort((a, b) => {
        const aa = avoidIds.has(a.id) ? 1 : 0, ab = avoidIds.has(b.id) ? 1 : 0;
        if (aa !== ab) return aa - ab;
        return dailyHash(a.id, daySeed) - dailyHash(b.id, daySeed);
      });
      return [...topPrio, ...sortedReg, ...overflowPrio].slice(0, 24);
    };

    const avoidIds = new Set<number>();
    if (pastAnswerInsights.recentGlossarySolvedKeys.size > 0) {
      out.forEach(w => {
        const ck = cleanGreekForComparison(w.word_greek || '');
        if (ck && pastAnswerInsights.recentGlossarySolvedKeys.has(ck)) avoidIds.add(w.id);
      });
    }
    for (let back = LOOKBACK_DAYS; back >= 1; back--) {
      const d = shiftDateStr(selectedDateStr, -back);
      pickGlossaryForDate(d, avoidIds).forEach(w => avoidIds.add(w.id));
    }

    const chosen = pickGlossaryForDate(selectedDateStr, avoidIds, pastAnswerInsights.unresolvedGlossaryWrongKeys);
    const due = (w: any) => isWordDueToday(w.id, selectedDateStr, { [w.id]: w.activated_on });
    const ranked = chosen.map((w: any) => ({ ...w, status: due(w) ? 'upcoming' : 'mastered' }));
    return applyMakeup(
      'glossary_review',
      ranked,
      (x: any) => String(x.id),
      () => out.map((w: any) => ({ ...w, status: due(w) ? 'upcoming' : 'mastered' }))
    );
  }, [pageMarksState, selectedDateStr, makeupSnapshot, pastAnswerInsights]);

  const currentGlossaryWord = glossaryReviewPool[glossaryIndex] || null;

  /**
   * 记一条作答记录：对错 / 有没有看提示 / 花了多久。
   * 攒够或 4 秒后批量写云端，避免每题一次网络请求。
   */
  /**
   * @param extra 开放输入题额外记下孩子**实际写了什么** (2026-09-27 起):
   *   a = 最后答对时写的; w = 这道题上交过的错答案(去重, 最多 8 个); s = 最后是跳过的。
   *   从前只记对错, 孩子报「我的答案也对」时根本没法回头查他当时写了什么,
   *   「是题错还是孩子错」只能靠猜。
   */
  /** 计算词条距首次入库/解锁的天数，供周报「隔期冷启动裸测留存率」探针使用 */
  const resolveItemAgeDays = (qLabel: string): number | undefined => {
    const ck = cleanGreekForComparison(qLabel || '');
    if (!ck) return undefined;
    const today = getGreeceDateString();
    const hit = allVocab.find(w => cleanGreekForComparison(w.word_greek || '') === ck);
    if (!hit) return undefined;
    const act = hit.note_date || activatedDates[hit.id];
    if (!act || act === 'LOCKED') return undefined;
    const diff = daysBetween(act, today);
    return diff >= 0 ? diff : undefined;
  };

  const logAnswer = (
    moduleKey: string,
    qLabel: string,
    ok: boolean,
    hintUsed: boolean,
    extra?: {
      a?: string;
      w?: string[];
      s?: boolean;
      fu?: boolean;
      ai?: boolean;
      ageDays?: number;
      msOverride?: number;
      csOverride?: boolean;
      bfId?: string;
      slips?: number;
      forgot?: boolean;
      extra?: boolean;
      chk?: 1 | 7;
      rs?: 'read' | 'rule' | 'slip';
      nt?: boolean;
      fuAttempts?: number;
      /** 看图解的过程等，原样写进记录 */
      more?: Record<string, unknown>;
    }
  ) => {
    const now = Date.now();
    const ms =
      typeof extra?.msOverride === 'number'
        ? Math.max(0, Math.min(extra.msOverride, 10 * 60 * 1000))
        : Math.max(0, Math.min(now - (questionStartRef.current || now), 10 * 60 * 1000));
    questionStartRef.current = now;
    const today = getGreeceDateString();
    const entry: any = {
      d: today,
      m: moduleKey,
      q: String(qLabel || '').slice(0, 40),
      ok,
      h: !!hintUsed,
      ms,
      t: now,
      v: APP_VERSION,
    };
    if (extra?.a) entry.a = String(extra.a).trim().slice(0, 40);
    if (extra?.w && extra.w.length) entry.w = extra.w.slice(0, 8);
    if (extra?.s) entry.s = true;
    if (extra?.fu) entry.fu = true;
    if (extra?.ai) entry.ai = true;
    if (extra?.extra) entry.extra = true;
    if (extra?.chk) entry.chk = extra.chk;
    if (extra?.rs) entry.rs = extra.rs;
    if (extra?.nt) entry.nt = true;
    if (extra?.fuAttempts) entry.fuAttempts = extra.fuAttempts;
    if (typeof extra?.slips === 'number' && extra.slips > 0) entry.slips = extra.slips;
    if (extra?.forgot) entry.forgot = true;
    if (extra?.more) Object.assign(entry, extra.more);
    const ageDays = extra?.ageDays !== undefined ? extra.ageDays : resolveItemAgeDays(qLabel);
    if (!extra?.fu && (extra?.csOverride || (typeof ageDays === 'number' && ageDays >= 3))) {
      entry.cs = true;
      if (typeof ageDays === 'number' && ageDays >= 1) entry.age = ageDays;
    } else if (!extra?.fu && typeof ageDays === 'number' && ageDays >= 1) {
      entry.age = ageDays;
    }
    if (!ok && !extra?.s && moduleKey !== 'matching' && ms > 0 && ms < 2500) {
      entry.bc = true;
    }
    const next = [...answerLogRef.current, entry].slice(-12000);
    answerLogRef.current = next;
    stageAnswerLogEntry(entry);
    // v2.44.2：同步立即落盘 localStorage，彻底杜绝答错后 4 秒内刷新页面导致错题记录蒸发！
    try {
      localStorage.setItem('leon_answer_log', JSON.stringify(next));
    } catch {}
    if (!entry.fu) {
      setAnswerLogTick((t) => t + 1);
    }
    // 若当前回答命中了先测后教回流项（practiceBackflowItems），同步更新连对次数，连对 2 次即真销账毕业！
    if (!extra?.s && adaptiveMasteryRef.current?.practiceBackflowItems?.length) {
      const qNorm = cleanGreekForComparison(String(qLabel || ''));
      let touched = false;
      const updatedBf = adaptiveMasteryRef.current.practiceBackflowItems.map((bf: any) => {
        const bfPromptNorm = cleanGreekForComparison(String(bf?.promptEl || bf?.expectedAnswer || ''));
        const bfKeyTermNorm = cleanGreekForComparison(String(bf?.keyTermEl || ''));
        const matched =
          (extra?.bfId && String(bf.id) === String(extra.bfId)) ||
          (qNorm && bfKeyTermNorm && qNorm === bfKeyTermNorm) ||
          (qNorm &&
            bfPromptNorm &&
            (qNorm === bfPromptNorm || (qNorm.length >= 12 && bfPromptNorm.startsWith(qNorm)))) ||
          (qLabel && String(qLabel).includes(String(bf.id)));
        if (matched) {
          touched = true;
          return applyBackflowResult(bf, ok && !hintUsed, today);
        }
        return bf;
      });
      if (touched) {
        const nextMastery = { ...adaptiveMasteryRef.current, practiceBackflowItems: updatedBf };
        adaptiveMasteryRef.current = nextMastery;
        setPracticeBackflowItems(updatedBf);
        saveSharedState({ adaptive_mastery_state: nextMastery });
      }
    }
    // 闪卡点过「忘了」的词，在练习里不看提示答对就算想起来了：升到第 1 级，次日起不再天天加练
    if (ok && !hintUsed && !extra?.s && (moduleKey === 'glossary' || moduleKey in WORD_MODULE_RANK)) {
      const shared = getCurrentSharedState();
      const srsKey = normalizeGreekKey(String(qLabel || ''));
      const srs = shared.vocab_srs?.[srsKey];
      if (shared._shardsHydrated && srs && srs.level === 0) {
        saveSharedState({
          vocab_srs: {
            ...shared.vocab_srs,
            [srsKey]: { ...computeNextSrs(srs, 'good', today), clearedOn: today },
          },
        });
      }
    }
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      saveSharedState({ answer_log: answerLogRef.current });
    }, 2500);
  };

  /** 答对后看完图解，把过程补到刚才那条记录上 */
  const patchLatestLog = (moduleKey: string, qLabel: string, patch: Record<string, unknown>) => {
    const today = getGreeceDateString();
    const cur = [...(answerLogRef.current || [])];
    for (let i = cur.length - 1; i >= 0; i--) {
      const e = cur[i];
      if (e?.d !== today || e.m !== moduleKey || e.q !== qLabel.slice(0, 40) || e.fu || e.s) continue;
      cur[i] = { ...e, ...patch };
      answerLogRef.current = cur;
      try {
        localStorage.setItem('leon_answer_log', JSON.stringify(cur));
      } catch { /* 本机存不下时，云端那份照样会存 */ }
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      saveSharedState({ answer_log: cur });
      return;
    }
  };

  /** 消耗时空逆转沙漏时，把刚产生的那一条当日错题流水标为 hg: true 并立即同步落盘 */
  const undoLatestWrongLog = (moduleKeys: string[], qLabel?: string) => {
    const today = getGreeceDateString();
    const qSlice = qLabel ? String(qLabel).slice(0, 40) : '';
    const cur = [...(answerLogRef.current || [])];
    let changed = false;
    for (let i = cur.length - 1; i >= 0; i--) {
      const e = cur[i];
      if (
        e &&
        e.d === today &&
        moduleKeys.includes(String(e.m || '')) &&
        !e.fu &&
        !e.s &&
        !e.extra &&
        !e.hg &&
        !e.ok &&
        (!qSlice || e.q === qSlice)
      ) {
        cur[i] = { ...e, hg: true };
        changed = true;
        break;
      }
    }
    if (changed) {
      answerLogRef.current = cur;
      try {
        localStorage.setItem('leon_answer_log', JSON.stringify(cur));
      } catch {}
      setAnswerLogTick((t) => t + 1);
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      saveSharedState({ answer_log: cur });
    }
  };

  // 页面切走/刷新瞬间立即强刷尚未上传的 answer_log 与 practice_progress
  useEffect(() => {
    const flushNow = () => {
      flushPendingPracticeProgress();
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        void saveSharedState({ answer_log: answerLogRef.current });
      }
    };
    const onVis = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  // ── 网站更新了, 把开着的旧页面换成新版(见 lib/autoUpdate.ts) ──
  // 只在「安全」的时候刷新: 回到首页且没开报错弹窗, 或者离开超过 30 分钟再回来(算新的一次学习)。
  // 做题做到一半不刷 —— 顶上挂一条提示, 回首页时自动刷。刷之前先把还没上传的作答记录立刻存掉。
  const [pendingBuild, setPendingBuild] = useState<string | null>(null);
  const reloadForUpdate = React.useCallback(async (build: string) => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      // 最多等 5 秒：没存完的已在待存清单里，刷新后自动补传。以前这里会一直等，连不上时永远换不了新版
      await Promise.race([
        saveSharedState({ answer_log: answerLogRef.current }),
        new Promise((r) => setTimeout(r, 5000)),
      ]).catch(() => {});
    }
    reloadToBuild(build);
  }, []);
  useEffect(() => watchForNewVersion((build, awayMs) => {
    setPendingBuild(build);
    if (awayMs >= LONG_AWAY_MS) reloadForUpdate(build);
  }), [reloadForUpdate]);
  useEffect(() => {
    if (pendingBuild && activeModule === 'dashboard' && !feedbackCtx) reloadForUpdate(pendingBuild);
  }, [pendingBuild, activeModule, feedbackCtx, reloadForUpdate]);

  /** 点「一键报错」不再直接提交，而是先问清楚是哪种情况（并允许在弹窗里补充/修改自己想写的答案） */
  const handleReportFeedback = (questionId: any, greek: string, expected: string, userTyped: string) => {
    if (!greek || !expected) return;
    const rawTyped = (userTyped || '').trim();
    setFeedbackNote('');
    setFeedbackSubmitError(null);
    setFeedbackTypedAnswer(isRealTypedAnswer(rawTyped) ? rawTyped : '');
    setFeedbackCtx({
      questionId: String(questionId || Date.now()),
      // 语法题的题面现在带一行中文, 报到后台只留希腊语那一行, 免得清单里全是长段落
      greek: String(greek).split('\n')[0].trim(),
      expected,
      userTyped: rawTyped,
    });
  };

  /** 阅读题报错：直接送家长后台，不弹窗，也不放答案 */
  const reportReadingQuestion = (questionId: string, greek: string, expected: string) => {
    const item = {
      id: Date.now().toString(), questionId, greek, expected, userTyped: '', wordKey: questionId,
      reason: 'other' as const, note: '每日一篇阅读题', date: getGreeceDateString(), status: 'pending' as const, v: APP_VERSION,
    };
    void saveUserFeedbackReliable(item, userFeedbackList)
      .then(({ mergedList }) => setUserFeedbackList(mergedList))
      .catch(err => console.error('reportReadingQuestion failed:', err));
  };

  /** 短文里存的词进自录词库，按遗忘曲线复习；词库里已有的词不重复加 */
  const saveReadingWords = (words: { el: string; zh: string; ex: string }[]) => {
    const today = getGreeceDateString();
    const unit = getWeeklyNoteUnit(today, 200);
    const base = Math.max(90000, ...(getCurrentSharedState().custom_vocab || []).map((w: any) => Number(w?.id) || 0));
    void appendCustomVocabSafe(words.map((w, i) => ({
      id: base + 1 + i, book_id: '今日生词笔记', unit, word_greek: w.el, word_chinese: w.zh, pronunciation: 'new',
      example_greek: '', example_chinese: '', note_date: today, source: 'daily_reading',
    })), { [`今日生词笔记_${unit}`]: today });
  };

  const submitFeedback = async (reason: 'alt_answer' | 'bad_word' | 'other') => {
    if (!feedbackCtx || feedbackSubmitting) return;
    const { questionId, greek, expected } = feedbackCtx;
    const editedAnswer = feedbackTypedAnswer.trim();
    if (reason === 'alt_answer' && !isRealTypedAnswer(editedAnswer)) {
      setFeedbackSubmitError('请先在上方「你认为对的答案」框里写上你的答案，再点「我的答案也是对的」。');
      return;
    }
    if (reason === 'other' && !feedbackNote.trim()) {
      setFeedbackSubmitError('请先写一句话说明哪儿不对，再点提交。');
      return;
    }
    const item = {
      id: Date.now().toString(),
      questionId,
      greek,
      expected,
      userTyped: reason === 'alt_answer' ? editedAnswer : (reason === 'other' && isRealTypedAnswer(editedAnswer) ? editedAnswer : ''),
      wordKey: greek,
      reason,
      // 孩子自己描述的问题。家长后台光看「这题有问题」根本判断不了到底哪儿有问题,
      // 有这一句才知道是乱码、翻译错、还是他压根没看懂题。
      note: feedbackNote.trim().slice(0, 200),
      date: getGreeceDateString(),
      status: 'pending' as const,
      v: APP_VERSION,
    };
    setFeedbackSubmitting(true);
    setFeedbackSubmitError(null);
    try {
      const { mergedList, syncedVia } = await saveUserFeedbackReliable(item, userFeedbackList);
      setUserFeedbackList(mergedList);
      setSubmittedFeedbackIds(prev => ({ ...prev, [questionId]: true }));
      setFeedbackCtx(null);
      setFeedbackNote('');
      setFeedbackTypedAnswer('');
      setFeedbackSubmitError(null);
      showFeedbackToast(
        syncedVia === 'queued'
          ? '现在连不上网，你写的话已经存在这台设备上，连上后会自动送给爸爸妈妈。可以接着做题。'
          : reason === 'alt_answer'
          ? '已同步给爸爸妈妈：他们会核对你的答案是不是也对。这道题可以接着想，也可以点「跳过此题」。'
          : '已同步给爸爸妈妈：这道题会交给他们检查。这道题可以接着想，也可以点「跳过此题」。'
      );
    } catch (err: any) {
      setFeedbackSubmitError(
        err instanceof Error && err.message
          ? err.message
          : '云端提交失败，你的留言已保留在窗口里，请检查网络后再点一次提交。'
      );
    } finally {
      setFeedbackSubmitting(false);
    }
  };

  const handleLetterClick = (letter: string, _idx: number) => {
    if (!currentSpellingWord || isCurrentSpellingCompleted || spellingChecking) return;
    setSpellText(prev => prev + letter);
    setSpellingFeedback(prev => (prev?.kind === 'wrong_spelling' || prev?.kind === 'info' ? null : prev));
  };

  const handleSpellingBackspace = () => {
    if (!currentSpellingWord || isCurrentSpellingCompleted || spellingChecking) return;
    setSpellText(prev => prev.slice(0, -1));
    setSpellingFeedback(prev => (prev?.kind === 'wrong_spelling' || prev?.kind === 'info' ? null : prev));
  };

  const resetSpell = () => {
    if (isCurrentSpellingCompleted) return;
    setSpellText('');
    setSpellingFeedback(null);
    setSpellingWrongFlash(false);
    spellingInputRef.current?.focus();
  };

  const nextSpelling = (opt?: { skipped?: boolean }) => {
    noteQuestionDone('spelling', currentSpellingWord?.id, opt?.skipped);
    bumpModuleStep('spelling');
    if (spellingIndex < spellingPool.length - 1) {
      recordPracticeProgress('spelling', {
        doneId: currentSpellingWord?.id,
        index: spellingIndex + 1,
      });
      setSpellingIndex(prev => prev + 1);
      setSpellText('');
      setSpellingCompleted(false);
      setSpellingCompletedKey(null);
      setSpellingMistakes(0);
      setSpellingWrongFlash(false);
      setSpellingChecking(false);
      setSpellingFeedback(null);
      setSpellingWrongList([]);
      setShowTip(false);
      setShowAnswer(false);
    } else {
      handleGameComplete(40, spellingPool.length);
    }
  };

  // 3. Multiple Choice Quiz (30 questions limit)
  const [quizIndex, setQuizIndex] = useState(0);
  const [quizScore, setQuizScore] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [answerChecked, setAnswerChecked] = useState(false);

  const quizPool = useMemo(() => {
    const pool = modulePartition.quiz || [];
    const toQuizWordItem = (w: Word) => ({
      ...w,
      isExam: false,
      detailed_tip: ''
    });
    const quizItems = pool.map(toQuizWordItem);

    const level = activeExamLevel;
    const exams = getDailyExams(level, 'quiz', 2);
    const examItems = exams.map((q: any) => ({
      id: q.id,
      isExam: true,
      word_greek: q.greek,
      word_chinese: q.answer, // the correct choice
      options: q.options,
      detailed_tip: q.detailed_tip
    }));

    // 课本真句子填空题：占选择题的一半，把「全是单词题」拉回到语境里。
    // 2026-11-10 (#83): 开放实词填空如果没有词义线索，多个词性相同的选项放进句中都讲得通。
    // 自动从词典补上挖空词的中文词义提示，让孩子考的是「认出该希腊语词形」，而不是盲猜课文原句。
    const toQuizClozeItem = (c: any) => {
      const ansKey = cleanGreekForComparison(c.answer || c.blank_word || '');
      const dictHit = ansKey ? getDicts().gr.get(ansKey) : null;
      const zhHint = dictHit?.zh ? promptZhOnly(dictHit.zh).split(/[；;]/)[0].trim() : '';
      return {
        id: c.id,
        isExam: true,
        isCloze: true,
        word_greek: zhHint ? `${c.cloze}\n（提示词义：${zhHint}）` : c.cloze,
        word_chinese: c.answer,
        options: c.options,
        detailed_tip: `【课本原句】${c.text}\n【出处】${c.unit_title || ''}（课本第 ${c.page} 页）`,
      };
    };
    const clozeItems = clozePool.slice(0, CLOZE_PER_DAY).map(toQuizClozeItem);

    // 语法选择题: 冠词的性数格、动词变位、课本原题精练 ——
    // 数据结构和上面的课本填空题完全一致(题面/选项/答案/解析), 直接掺进来。
    // 两边都取材自课本原文, 同一句可能被挖了不同的空 —— 同一个模块里出两遍很怪, 去掉。
    const clozeSrc = new Set(
      clozePool.slice(0, CLOZE_PER_DAY).map((c: any) => grammarNormKey(c.text)));
    const sourceSentenceOf = (d: any): string => {
      const m = /【课本原句】(.+)/.exec(d.detailed_tip || '');
      return m ? grammarNormKey(m[1]) : '';
    };
    const toQuizGrammarItem = (d: any) => ({
      id: d.id,
      isExam: true,
      isGrammar: true,
      word_greek: d.question,
      word_chinese: d.answer,
      options: d.options,
      detailed_tip: d.detailed_tip,
    });
    const grammarItems = grammarSpillover.choice
      .filter((d: any) => { const t = sourceSentenceOf(d); return !t || !clozeSrc.has(t); })
      .map(toQuizGrammarItem);

    const combined = [...clozeItems, ...grammarItems, ...quizItems, ...examItems];
    return applyMakeup<any>(
      'quiz',
      filterDuplicateTranslations(combined).slice(0, 30),
      (x: any) => String(x.id),
      () => [
        ...combined,
        ...clozePool.map(toQuizClozeItem),
        ...grammarOrderedForDay
          .filter((d: any) => d.drill_type === 'choice' && Array.isArray(d.options) && d.options.length > 1)
          .map(toQuizGrammarItem),
        ...unlockedVocab.map(toQuizWordItem),
      ]
    );
  }, [modulePartition, unlockedVocab, activeExamLevel, selectedDateStr, clozePool, grammarSpillover, grammarOrderedForDay, makeupSnapshot]);

  const currentQuizWord = quizPool[quizIndex] || null;
  const quizOptions = useMemo(() => {
    if (!currentQuizWord) return [];
    // 种子只跟「这是哪一道题」有关, 跟渲染了几次无关 —— 选项因此不会自己乱跳
    const optSeed = textSeed(
      `${(currentQuizWord as any).id}|${currentQuizWord.word_greek}|${quizIndex}`);
    if (currentQuizWord.isExam) {
      return seededShuffle([...(currentQuizWord as any).options], optSeed);
    }
    const correct = currentQuizWord.word_chinese;
    const targetIsProper = isGreekProperNoun(currentQuizWord.word_greek);
    
    const correctLen = correct.length;
    let candidates = unlockedVocab.filter(w => {
      if (cleanChinese(w.word_chinese) === cleanChinese(correct)) return false;
      if (removeGreekAccents(w.word_greek) === removeGreekAccents(currentQuizWord.word_greek)) return false;
      
      const isCandProper = isGreekProperNoun(w.word_greek);
      if (isCandProper !== targetIsProper) return false;

      // Distractor length matching logic:
      const candLen = w.word_chinese.length;
      if (correctLen <= 8) {
        return candLen <= 12; // Keep distractors short if correct is short
      } else if (correctLen <= 18) {
        return candLen > 4 && candLen <= 25;
      } else {
        return candLen >= 12; // Keep distractors longer if correct is a sentence
      }
    });

    if (candidates.length < 3) {
      candidates = unlockedVocab.filter(w => {
        if (cleanChinese(w.word_chinese) === cleanChinese(correct)) return false;
        if (removeGreekAccents(w.word_greek) === removeGreekAccents(currentQuizWord.word_greek)) return false;
        
        const candLen = w.word_chinese.length;
        if (correctLen <= 8) {
          return candLen <= 12;
        } else if (correctLen <= 18) {
          return candLen > 4 && candLen <= 25;
        } else {
          return candLen >= 12;
        }
      });
      if (candidates.length < 3) {
        candidates = unlockedVocab.filter(w => {
          if (cleanChinese(w.word_chinese) === cleanChinese(correct)) return false;
          if (removeGreekAccents(w.word_greek) === removeGreekAccents(currentQuizWord.word_greek)) return false;
          return true;
        });
      }
      if (candidates.length < 3) {
        candidates = allVocab.filter(w => {
          if (cleanChinese(w.word_chinese) === cleanChinese(correct)) return false;
          if (removeGreekAccents(w.word_greek) === removeGreekAccents(currentQuizWord.word_greek)) return false;
          return true;
        });
      }
    }

    const distractors = candidates.map(w => w.word_chinese);
    const uniqueDistractors = seededShuffle(
      Array.from(new Set(distractors)), optSeed + 7).slice(0, 3);
    return seededShuffle([correct, ...uniqueDistractors], optSeed);
  }, [quizIndex, currentQuizWord, allVocab]);

  /**
   * 「查看提示 / 答案」要不要放行。
   *
   * 家长反馈:「孩子就一直看着提示做题。」这些提示框里直接写着标准答案,
   * 一进题就能点开, 等于抄。规则改成: **本题至少认真试过一次**才给看
   * (填了字 / 选了选项 / 已提交都算)。真不会也永远不会卡死 —— 旁边一直有「跳过此题」。
   */
  // (旧的 hintLockedNote 已废弃: 从「试过一次就给看」升级成 hintGate —— 错够次数 + 待够 3 秒)

  const handleSelectOption = (opt: string) => {
    if (answerChecked) return;
    const correctAns = currentQuizWord.isExam ? currentQuizWord.word_chinese : currentQuizWord.word_chinese;
    if (opt === correctAns) {
      setSelectedOption(opt);
    } else {
      markQuestionFirstTryFailed('quiz', currentQuizWord?.id);
      if (!wrongOptionsSelected.includes(opt)) {
        setWrongOptionsSelected(prev => [...prev, opt]);
        setQuizMistakes(prev => {
          const next = prev + 1;
          return next;
        });
      }
    }
  };

  const checkQuizAnswer = () => {
    if (!selectedOption) return;
    setAnswerChecked(true);
    const lockedFailed = isQuestionLockedFailed('quiz', currentQuizWord?.id);
    const firstTryOk = !lockedFailed && quizMistakes === 0 && !showTip && !showAnswer;
    const points = firstTryOk ? 5 : (quizMistakes === 1 ? 3 : 1);
    const nextScore = quizScore + points;
    setQuizScore(nextScore);
    noteQuestionDone('quiz', currentQuizWord?.id, false);
    recordPracticeProgress('quiz', {
      doneId: currentQuizWord?.id,
      index: quizIndex + 1,
      score: nextScore,
    });
    logAnswer((currentQuizWord as any)?.isGrammar ? 'quiz_grammar'
        : (currentQuizWord?.isCloze ? 'cloze' : 'quiz'),
      currentQuizWord?.word_greek || '', firstTryOk, showTip || showAnswer);
  };

  const nextQuiz = (opt?: { skipped?: boolean }) => {
    noteQuestionDone('quiz', currentQuizWord?.id, opt?.skipped);
    bumpModuleStep('quiz');
    if (quizIndex < quizPool.length - 1) {
      recordPracticeProgress('quiz', {
        doneId: currentQuizWord?.id,
        index: quizIndex + 1,
        score: quizScore,
      });
      setQuizIndex(prev => prev + 1);
      setSelectedOption(null);
      setAnswerChecked(false);
      setQuizMistakes(0);
      setWrongOptionsSelected([]);
      setShowTip(false);
      setShowAnswer(false);
    } else {
      handleGameComplete(quizScore, quizPool.length);
    }
  };

  // 4. True/False Module (40 questions limit)
  const [tfIndex, setTfIndex] = useState(0);
  const [tfScore, setTfScore] = useState(0);
  const [tfChecked, setTfChecked] = useState(false);
  const [userTfChoice, setUserTfChoice] = useState<boolean | null>(null);
  const [tfIsCorrect, setTfIsCorrect] = useState(false);

  const tfPool = useMemo(() => {
    const pool = modulePartition.tf || [];
    const toTfWordItem = (word: Word, idx: number) => {
      const hasSentence = hasRealExampleTranslation(word);
      const testSentence = hasSentence && (idx % 2 === 1);
      return {
        id: word.id,
        isExam: false,
        type: testSentence ? 'sentence' : 'word',
        greek: testSentence ? word.example_greek! : word.word_greek,
        chinese: testSentence ? word.example_chinese! : word.word_chinese,
        wordGreek: word.word_greek,
        wordChinese: word.word_chinese,
        word_greek: word.word_greek,
        word_chinese: word.word_chinese,
        pronunciation: word.pronunciation || '',
        detailed_tip: ''
      };
    };
    const tfItems = pool.map(toTfWordItem);

    const level = activeExamLevel;
    const exams = getDailyExams(level, 'truefalse', 1);
    const examItems = exams.map((q: any) => ({
      id: q.id,
      isExam: true,
      type: 'exam',
      greek: q.greek,
      chinese: q.chinese,
      wordGreek: '',
      wordChinese: '',
      word_greek: q.greek,
      word_chinese: q.chinese,
      pronunciation: '',
      detailed_tip: q.detailed_tip,
      answer: q.answer
    }));

    const combined = [...tfItems, ...examItems];
    return applyMakeup(
      'truefalse',
      filterDuplicateTranslations(combined).slice(0, TF_PER_DAY),
      (x: any) => String(x.id),
      () => [...combined, ...unlockedVocab.map(toTfWordItem)]
    );
  }, [modulePartition, unlockedVocab, activeExamLevel, selectedDateStr, makeupSnapshot]);


  const currentGrammarDrill = grammarDrillPool[grammarDrillIndex] || null;
  const activeGrammarDrill = grammarFollowUpDrill || currentGrammarDrill;

  /** 错后同类平行追问题挑选器：从同 skill_type 中抽一道不在今日池内的平行题，检验看完解析是否当场一点就透 */
  const pickParallelGrammarFollowUp = (failedDrill: any): any | null => {
    if (!failedDrill) return null;
    const todayIds = new Set(grammarDrillPool.map((d: any) => d.id));
    todayIds.add(failedDrill.id);
    const bFrontier = getBookFrontier(pageMarksState, 'b1');
    const cands = ALL_GRAMMAR_DRILLS.filter((d: any) => {
      if (todayIds.has(d.id)) return false;
      if (d.skill_type !== failedDrill.skill_type) return false;
      if (isDrillDisabled(d.question, disabledDrillSet)) return false;
      if (!d.isSchoolGlossa && String(d.book_id || '').toLowerCase() === 'b1' && d.page && d.page > bFrontier) {
        return false;
      }
      return true;
    });
    if (cands.length === 0) return null;
    const seed = textSeed(`${selectedDateStr}:fu:${failedDrill.id}:${grammarDrillIndex}`);
    return cands[seed % cands.length];
  };

  /**
   * 今天一共要做多少道题。
   * 首页从前显示的是「今日卡组的词数」, 而实际八大模块出的题远不止那个数,
   * 家长看着 26 却要做 260, 对不上。这里按各题池的真实长度加总。
   */
  const todayQuestionCount = useMemo(() =>
    (modulePartition.matching || []).slice(0, MATCHING_PER_DAY).length +
    spellingPool.length + quizPool.length + tfPool.length +
    translationGrZhPool.length + translationZhGrPool.length +
    glossaryReviewPool.length + grammarDrillPool.length,
  [modulePartition, spellingPool, quizPool, tfPool, translationGrZhPool,
   translationZhGrPool, glossaryReviewPool, grammarDrillPool]);

  // Randomized Options for choice questions (guarantees option 0 is NEVER predictable)
  const currentGrammarOptions = useMemo(() => {
    if (!activeGrammarDrill || !activeGrammarDrill.options) return [];
    const opts = [...activeGrammarDrill.options];
    const seed = activeGrammarDrill.id * 37 + grammarDrillIndex * 13 + (grammarFollowUpDrill ? 101 : 0);
    for (let i = opts.length - 1; i > 0; i--) {
      const j = (seed + i * 7) % (i + 1);
      [opts[i], opts[j]] = [opts[j], opts[i]];
    }
    return opts;
  }, [activeGrammarDrill, grammarDrillIndex, grammarFollowUpDrill]);

  const currentTfWord = tfPool[tfIndex] || null;

  const tfQuestionData = useMemo(() => {
    if (!currentTfWord) return { translation: '', isCorrect: true };
    if (currentTfWord.isExam) {
      return { translation: currentTfWord.chinese, isCorrect: (currentTfWord as any).answer };
    }
    const seed = (currentTfWord.id * 17 + tfIndex * 31) % 100;
    const shouldBeCorrect = seed >= 50;
    if (shouldBeCorrect) {
      return { translation: currentTfWord.chinese, isCorrect: true };
    } else {
      const others = tfPool.filter(item => item.id !== currentTfWord.id && item.type === currentTfWord.type);
      const wrongZh = pickTfDistractor(
        currentTfWord.chinese, others.map(item => item.chinese), seed, chineseMeaningsOverlap);
      return wrongZh
        ? { translation: wrongZh, isCorrect: false }
        : { translation: currentTfWord.chinese, isCorrect: true };
    }
  }, [currentTfWord, tfIndex, tfPool]);

  const handleTfChoice = (choice: boolean) => {
    if (tfChecked) return;
    setUserTfChoice(choice);
    setTfChecked(true);
    const lockedFailed = isQuestionLockedFailed('truefalse', currentTfWord?.id);
    const correct = choice === tfQuestionData.isCorrect && !lockedFailed && !showAnswer;
    setTfIsCorrect(correct);
    logAnswer('tf', currentTfWord?.word_greek || '', correct, showTip || showAnswer);
    const nextScore = correct ? tfScore + 5 : tfScore;
    if (correct) {
      setTfScore(nextScore);
      setTfWrongUnlockAt(0);
    } else {
      setShowTip(true);
      setTfWrongUnlockAt(Date.now() + 2500);
      setGateTick(Date.now());
    }
    noteQuestionDone('truefalse', currentTfWord?.id, false);
    recordPracticeProgress('truefalse', {
      doneId: currentTfWord?.id,
      index: tfIndex + 1,
      score: nextScore,
    });
  };

  const nextTf = (opt?: { skipped?: boolean }) => {
    noteQuestionDone('truefalse', currentTfWord?.id, opt?.skipped);
    bumpModuleStep('truefalse');
    if (tfIndex < tfPool.length - 1) {
      recordPracticeProgress('truefalse', {
        doneId: currentTfWord?.id,
        index: tfIndex + 1,
        score: tfScore,
      });
      setTfIndex(prev => prev + 1);
      setUserTfChoice(null);
      setTfChecked(false);
      setShowTip(false);
      setShowAnswer(false);
    } else {
      handleGameComplete(tfScore, tfPool.length);
    }
  };

  // 5. Greek to Chinese Translation (20 questions limit)
  const [transGrZhIndex, setTransGrZhIndex] = useState(0);
  const [userTransGrZhInput, setUserTransGrZhInput] = useState('');
  const [transGrZhChecked, setTransGrZhChecked] = useState(false);
  const [isCorrectTransGrZh, setIsCorrectTransGrZh] = useState(false);
  const [transGrZhScore, setTransGrZhScore] = useState(0);

  // 6. Chinese to Greek Translation (20 questions limit)
  const [transZhGrIndex, setTransZhGrIndex] = useState(0);
  const [userTransZhGrInput, setUserTransZhGrInput] = useState('');
  const [transZhGrChecked, setTransZhGrChecked] = useState(false);
  const [isCorrectTransZhGrInput, setIsCorrectTransZhGrInput] = useState(false);
  const [transZhGrScore, setTransZhGrScore] = useState(0);

  /**
   * 只要换了题(或换了模块), 所有提示一律收起。
   *
   * 家长反馈:「提示只要打开一次, 后面每一题都默认是打开的, 孩子就一直看着提示做题。」
   * 从前靠每个模块的「下一题」函数各自记得 setShowTip(false), 漏一个就粘住;
   * 而 showTip 还是拼写/选择/判断/两种翻译**共用**的一个状态, 跨模块也会带过去。
   * 这里改成由题号统一兜底: 题号一变就强制收起, 结构上不可能再粘。
   */
  useEffect(() => {
    setShowTip(false);
    setShowAnswer(false);
    setShowGlossaryTip(false);
    setShowGrammarTip(false);
    setShowGrammarAnswer(false);
    // 秒表也在这里归零: 新的一道题, 3 秒重新数起, 「看过提示」的记录也清掉。
    // 挂在题号上而不是各模块的「下一题」函数里 —— 漏写一处就等于白锁。
    setQStartAt(Date.now());
    setHintOpenedAt(null);
    setMistakesAtHint(0);
    setGateTick(Date.now());
    // 答错提示、「同一个答案」记忆、本题作答记录, 也跟着题号走
    setAttemptNote(null);
    setSemanticPassNote(null);
    setIsSemanticChecking(false);
    lastWrongKeyRef.current = '';
    attemptLogRef.current = { logged: false, wrong: [] };
  }, [activeModule, spellingIndex, quizIndex, tfIndex,
      transGrZhIndex, transZhGrIndex, glossaryIndex, grammarDrillIndex]);

  const currentTransGrZh = translationGrZhPool[transGrZhIndex] || null;
  const currentTransZhGr = translationZhGrPool[transZhGrIndex] || null;

  const judgeTranslationSemanticApi = async (
    direction: 'gr_to_zh' | 'zh_to_gr',
    sourceText: string,
    expectedTarget: string,
    studentAnswer: string,
    opts?: { strictSpelling?: boolean }
  ): Promise<{ equivalent: boolean; reasonZh: string } | null> => {
    const strict = Boolean(opts?.strictSpelling);
    const cacheKey = `${direction}|${strict ? 'sp' : 'tr'}|${sourceText}|${expectedTarget}|${studentAnswer.trim()}`;
    const cached = semanticJudgeCacheRef.current.get(cacheKey);
    if (cached) return cached;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const resp = await familyFetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'semantic_judge',
          direction,
          sourceText,
          expectedTarget,
          studentAnswer: studentAnswer.trim(),
          ...(strict ? { strictSpelling: true } : {}),
        }),
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (!resp.ok) return null;
      const data = await resp.json();
      const out = {
        equivalent: Boolean(data?.equivalent),
        reasonZh: String(data?.reasonZh || '').trim(),
      };
      semanticJudgeCacheRef.current.set(cacheKey, out);
      return out;
    } catch {
      clearTimeout(timer);
      return null;
    }
  };

  // 2026-12-25: AI 判对只算这一次，不再自动写进 alternative_translations 白名单。
  // 从前 AI 判错一次就永久算对（如 χάρηκα πολύ = χαιρετε πολυ）；白名单只由家长在后台批准。

  const handleCheckTransGrZh = async () => {
    if (!currentTransGrZh || isSemanticChecking || transGrZhChecked) return;
    let correct = isChineseAnswerCorrect(userTransGrZhInput, currentTransGrZh.chinese)
      || (isSentenceItem(currentTransGrZh) && isChineseSentenceClose(userTransGrZhInput, currentTransGrZh.chinese));

    if (!correct) {
      const cleanGreekKey = cleanGreekForComparison(currentTransGrZh.greek);
      const alternatives = [
        ...(GREEK_ALTERNATIVE_TRANSLATIONS[cleanGreekKey] || []),
        ...(alternativeTranslations[cleanGreekKey] || []),
        ...(currentTransGrZh.isExam ? []
            : getExtraChineseAnswers(currentTransGrZh.greek, allVocab.filter((w: any) => w.note_date)))
      ];
      for (const alt of alternatives) {
        if (isChineseAnswerCorrect(userTransGrZhInput, alt)) {
          correct = true;
          break;
        }
      }
    }

    let usedSemanticAi = false;
    let semanticWrongReason = '';
    if (!correct) {
      const rawTrim = userTransGrZhInput.trim();
      const normKey = normalizeChineseString(rawTrim);
      const looksReal = /[㐀-鿿\d]/.test(rawTrim) && normKey && normKey !== lastWrongKeyRef.current;
      if (looksReal) {
        setIsSemanticChecking(true);
        const aiRes = await judgeTranslationSemanticApi(
          'gr_to_zh',
          currentTransGrZh.greek,
          currentTransGrZh.chinese,
          rawTrim
        );
        setIsSemanticChecking(false);
        if (!aiRes) {
          setAttemptNote({ kind: 'same', text: AI_NO_RESPONSE_MSG });
          return;
        }
        if (aiRes?.equivalent) {
          correct = true;
          usedSemanticAi = true;
          setSemanticPassNote(aiRes.reasonZh || '同义中文表达准确，算你答对！');
        } else if (aiRes?.reasonZh) {
          semanticWrongReason = aiRes.reasonZh;
        }
      }
    }

    if (correct) {
      const lockedFailed = isQuestionLockedFailed('translation_gr_zh', currentTransGrZh?.id);
      logSolved(
        'grzh',
        currentTransGrZh?.wordGreek || currentTransGrZh?.greek || '',
        !lockedFailed && transGrZhMistakes === 0 && !showTip && !showAnswer,
        showTip || showAnswer,
        userTransGrZhInput,
        { ai: usedSemanticAi }
      );
      setAttemptNote(null);
      setTransGrZhChecked(true);
      setIsCorrectTransGrZh(true);
      const nextScore = transGrZhScore + 5;
      setTransGrZhScore(nextScore);
      setTransGrZhWrongAttempt(false);
      noteQuestionDone('translation_gr_zh', currentTransGrZh?.id, false);
      recordPracticeProgress('translation_gr_zh', {
        doneId: currentTransGrZh?.id,
        index: transGrZhIndex + 1,
        score: nextScore,
      });
    } else {
      if (!registerWrongAttempt(userTransGrZhInput, 'toChinese', currentTransGrZh.greek,
                                !isSentenceItem(currentTransGrZh), transGrZhMistakes)) return;
      markQuestionFirstTryFailed('translation_gr_zh', currentTransGrZh?.id);
      if (semanticWrongReason) {
        setAttemptNote({
          kind: 'other',
          text: `✨ 智能点评：${semanticWrongReason}`,
        });
      }
      setTransGrZhWrongAttempt(true);
      setTransGrZhMistakes(prev => prev + 1);
    }
  };

  const handleForgotTransGrZh = () => {
    if (!currentTransGrZh || transGrZhChecked) return;
    if (!attemptLogRef.current.logged) {
      attemptLogRef.current.logged = true;
      logAnswer('grzh', currentTransGrZh?.wordGreek || currentTransGrZh?.greek || '', false, true, {
        forgot: true,
        w: attemptLogRef.current.wrong,
      });
    }
    setShowAnswer(true);
    setTransGrZhChecked(true);
    setIsCorrectTransGrZh(false);
    setTransGrZhWrongAttempt(false);
    setAttemptNote({
      kind: 'other',
      text: `没关系，记住这个意思：${currentTransGrZh.chinese}。系统已记入明日认读复习！`,
    });
    noteQuestionDone('translation_gr_zh', currentTransGrZh?.id, false);
    recordPracticeProgress('translation_gr_zh', {
      doneId: currentTransGrZh?.id,
      index: transGrZhIndex + 1,
      score: transGrZhScore,
    });
  };

  const handleNextTransGrZh = (opt?: { skipped?: boolean }) => {
    logUnsolved('grzh', currentTransGrZh?.greek || '', showTip || showAnswer, !!opt?.skipped);
    noteQuestionDone('translation_gr_zh', currentTransGrZh?.id, opt?.skipped);
    bumpModuleStep('translation_gr_zh');
    if (transGrZhIndex < translationGrZhPool.length - 1) {
      recordPracticeProgress('translation_gr_zh', {
        doneId: currentTransGrZh?.id,
        index: transGrZhIndex + 1,
        score: transGrZhScore,
      });
      setTransGrZhIndex(prev => prev + 1);
      setUserTransGrZhInput('');
      setTransGrZhChecked(false);
      setTransGrZhWrongAttempt(false);
      setTransGrZhMistakes(0);
      setShowTip(false);
      setShowAnswer(false);
    } else {
      handleGameComplete(transGrZhScore, translationGrZhPool.length);
    }
  };



  const getAcceptableGreekTranslations = (rawGreek: string, rawChinese: string): string[] => {
    const list: string[] = [];
    if (rawGreek) {
      list.push(...getExpandedGlossaryVariants(rawGreek));
    }
    const cleanGr = cleanGreekForComparison(rawGreek);
    const senses = [
      ...splitChineseSenses(rawChinese || ''),
      ...getExtraChineseAnswers(rawGreek, allVocab.filter((w: any) => w.note_date)).flatMap(z => splitChineseSenses(z)),
    ];

    // 同义词族。旧版用「中文里含有某个字」来触发，导致「去爱」触发 πάω、
    // 「爱丁堡」触发 αγαπάω、「访问」触发 ρωτάω。现在必须整条义项完全等于关键词才触发。
    const SAY = ['λέω', 'μιλάω', 'μιλώ', 'πες', 'πείτε', 'λες'];
    const SEE = ['βλέπω', 'κοιτάζω', 'κοιτώ', 'δες', 'αντικρίζω'];
    const EAT = ['τρώω', 'τρώγω', 'φάε'];
    const DRINK = ['πίνω', 'πιες'];
    const BUY = ['αγοράζω', 'ψωνίζω', 'πάω για ψώνια', 'πηγαίνω για ψώνια', 'κάνω ψώνια'];
    const DISCUSS = ['συζητάω', 'συζητώ'];
    const LOVE = ['αγαπάω', 'αγαπώ'];
    const ASK = ['ρωτάω', 'ρωτώ'];
    const GO = ['πάω', 'πηγαίνω'];
    const COLLECT = ['μαζεύω', 'συγκεντρώνω'];
    const CALL = ['καλώ', 'τηλεφωνάω', 'τηλεφωνώ', 'παίρνω τηλέφωνο'];
    const MALL = ['πολυκατάστημα', 'εμπορικό κέντρο', 'κατάστημα'];
    const IMMEDIATELY = ['άμεσα', 'αμέσως'];
    const COLD = ['κρύο', 'κρυώνω', 'κάνει κρύο', 'έχει κρύο'];
    const WASH_CLOTHES = ['βάζω πλυντήριο', 'πλένω τα ρούχα', 'πλένω ρούχα'];
    const THIN = ['λεπτός', 'λεπτή', 'λεπτό', 'αδύνατος', 'αδύνατη', 'αδύνατο'];
    const DAY_BEFORE = ['παραμονή', 'προηγούμενη μέρα', 'την προηγούμενη μέρα', 'η προηγούμενη μέρα'];
    const DISAGREE = ['διαφωνώ', 'δεν συμφωνώ', 'δε συμφωνώ'];

    const ZH_SENSE_SYNONYMS: Record<string, string[]> = {
      '说': SAY, '说话': SAY, '讲': SAY, '告诉': SAY,
      '看': SEE, '看见': SEE, '观看': SEE, '瞧': SEE,
      '吃': EAT, '吃饭': EAT,
      '喝': DRINK, '喝水': DRINK,
      '买': BUY, '购买': BUY, '买东西': BUY, '去购物': BUY, '购物': BUY,
      '讨论': DISCUSS, '商量': DISCUSS,
      '爱': LOVE, '喜欢': LOVE, '喜爱': LOVE,
      '问': ASK, '提问': ASK, '询问': ASK,
      '去': GO, '走': GO, '前往': GO,
      '收集': COLLECT, '聚集': COLLECT, '集中': COLLECT,
      '打电话': CALL, '呼叫': CALL,
      '商场': MALL, '百货商店': MALL, '购物中心': MALL,
      '立刻': IMMEDIATELY, '马上': IMMEDIATELY, '直接': IMMEDIATELY,
      '冷': COLD, '寒冷': COLD, '天气很冷': COLD,
      '洗衣服': WASH_CLOTHES,
      '瘦': THIN, '瘦的': THIN, '苗条': THIN, '苗条的': THIN,
      '前一天': DAY_BEFORE, '前夕': DAY_BEFORE, '节日前夕': DAY_BEFORE,
      '不同意': DISAGREE,
    };

    const GR_LEMMA_SYNONYMS: Record<string, string[]> = {
      'λεω': SAY, 'μιλαω': SAY, 'μιλω': SAY, 'πες': SAY, 'πειτε': SAY, 'λες': SAY,
      'βλεπω': SEE, 'κοιταζω': SEE, 'κοιτω': SEE, 'δες': SEE, 'αντικριζω': SEE,
      'τρωω': EAT, 'τρωγω': EAT, 'φαε': EAT,
      'πινω': DRINK, 'πιες': DRINK,
      'αγοραζω': BUY, 'ψωνιζω': BUY, 'παωγιαψωνια': BUY,
      'συζηταω': DISCUSS, 'συζητω': DISCUSS,
      'αγαπαω': LOVE, 'αγαπω': LOVE,
      'ρωταω': ASK, 'ρωτω': ASK,
      'παω': GO, 'πηγαινω': GO,
      'μαζευω': COLLECT, 'συγκεντρωνω': COLLECT,
      'καλω': CALL, 'τηλεφωναω': CALL, 'τηλεφωνω': CALL, 'παιρνωτηλεφωνο': CALL,
      'πολυκαταστημα': MALL, 'εμπορικοκεντρο': MALL,
      'αμεσα': IMMEDIATELY, 'αμεσως': IMMEDIATELY,
      'κρυο': COLD, 'κρυωνω': COLD, 'κανεικρυο': COLD, 'εχεικρυο': COLD,
      'βαζωπλυντηριο': WASH_CLOTHES, 'πλενωταρουχα': WASH_CLOTHES,
      'λεπτος': THIN, 'λεπτη': THIN, 'λεπτο': THIN, 'αδυνατος': THIN, 'αδυνατη': THIN, 'αδυνατο': THIN,
      'παραμονη': DAY_BEFORE, 'προηγουμενημερα': DAY_BEFORE,
      'διαφωνω': DISAGREE, 'δενσυμφωνω': DISAGREE,
      'οσα': ['όλα', 'όλα αυτά', 'όλους', 'ότι', 'ό,τι'],
      'οποιος': ['κάποιος', 'κανένας', 'όποιος'],
      'παλιος': ['ηλικιωμένος', 'γέρος', 'μεγάλος', 'παλαιός'],
      'πασχα': ['ανάσταση', 'καλό πάσχα', 'καλή ανάσταση'],
      'εμενα': ['μένα', 'με'],
      'οκτωβριος': ['οκτώβρης', 'οκτόμβριος'],
      'ταβερνα': ['ουζερί', 'εστιατόριο'],
      'κιτρινος': ['χρυσός', 'χρυσό', 'χρυσαφί'],
      'εδωκαιπολυκαιρο': ['πολύ καιρό', 'πολύ χρόνο', 'παλαιότερα'],
      'αποτοτε': ['μετά', 'από μετά'],
      // 单词表常见口语短语/缩写等价写法
      'κινητοτηλεφωνο': ['κινητό', 'τηλέφωνο'],
      'δημοτικοσχολειο': ['δημοτικό'],
      'τσαντασχολικη': ['σχολική τσάντα', 'τσάντα'],
      'ταυτοτητααστυνομικη': ['αστυνομική ταυτότητα', 'ταυτότητα'],
      'τμημααστυνομικο': ['αστυνομικό τμήμα'],
      'σκουπαηλεκτρικη': ['ηλεκτρική σκούπα', 'σκούπα'],
      'κουζιναηλεκτρικη': ['ηλεκτρική κουζίνα', 'κουζίνα'],
      'γλωσσαμητρικη': ['μητρική γλώσσα'],
      'λεωφορειοσχολικο': ['σχολικό λεωφορείο'],
      'εργοθεατρικο': ['θεατρικό έργο', 'παράσταση', 'θεατρική παράσταση'],
      'θεατρικοεργο': ['έργο θεατρικό', 'παράσταση', 'θεατρική παράσταση'],
      'εξωαπο': ['έξω'],
      'μεσασε': ['μέσα'],
      'κατωαπο': ['κάτω'],
      'μπροστααπο': ['μπροστά'],
      'πισωαπο': ['πίσω'],
      'διπλασε': ['δίπλα'],
      'γυρωαπο': ['γύρω'],
      'μαζιμε': ['μαζί'],
      'πανωσε': ['πάνω'],
      'μενωσπιτι': ['μένω στο σπίτι', 'είμαι στο σπίτι', 'είμαι σπίτι'],
      'ειμαισπιτι': ['είμαι στο σπίτι', 'μένω σπίτι', 'μένω στο σπίτι'],
      'μελενε': ['το όνομά μου είναι', 'είμαι ο', 'είμαι η'],
      'καληεπιτυχια': ['καλή τύχη'],
      'καλοπασχα': ['καλή ανάσταση'],
      'καληανασταση': ['καλό πάσχα'],
      'μμ': ['απόγευμα', 'μεσημέρι', 'μετά μεσημβρίας'],
      'πμ': ['πρωί', 'προ μεσημβρίας'],
      'τμ': ['τετραγωνικά μέτρα', 'τετραγωνικό μέτρο'],
      'κτλ': ['και τα λοιπά'],
      'ξαναβλεπω': ['ξανασυναντάω', 'ξανασυναντώ', 'βλέπω ξανά', 'συναντώ ξανά'],
      'ξανασυνανταω': ['ξαναβλέπω', 'ξανασυναντώ'],
      'ξανασυναντω': ['ξαναβλέπω', 'ξανασυναντάω'],
      'ξαναλεω': ['ξαναμιλάω', 'ξαναμιλώ', 'λέω ξανά'],
      'μακρυς': ['μακριά', 'μακρύ'],
      'μακρια': ['μακρύς', 'μακρύ'],
    };

    const senseSet = new Set(senses);
    senses.forEach(sense => {
      const family = ZH_SENSE_SYNONYMS[sense];
      if (family) list.push(...family);
      // 整个词库自动成族: 同一条中文义项下的希腊语词互相接受
      const auto = getZhSenseIndex().get(sense);
      if (auto) list.push(...auto);
    });
    // 课堂笔记(custom_vocab)里同义的希腊语词也一并纳入
    if (senseSet.size > 0) {
      allVocab.forEach((w: any) => {
        if (!w?.word_greek || !w?.word_chinese) return;
        if (splitChineseSenses(w.word_chinese).some(s => s.length >= 2 && senseSet.has(s))) {
          list.push(w.word_greek);
          const head = String(w.word_greek).split(',')[0].trim();
          if (head) list.push(head);
        }
      });
    }
    const grFamily = GR_LEMMA_SYNONYMS[cleanGr];
    if (grFamily) list.push(...grFamily);

    return Array.from(new Set(list));
  };

  const handleCheckTransZhGr = async () => {
    if (!currentTransZhGr || isSemanticChecking || transZhGrChecked) return;
    const isGrammarItem = !!(currentTransZhGr as any).isGrammar;
    const drillType = (currentTransZhGr as any).drillType || '';
    const isTranslateOrQaDrill = isGrammarItem && (drillType === 'translate' || drillType === 'qa' || !currentTransZhGr.chinese?.includes('____'));
    const acceptable = isGrammarItem
      ? [currentTransZhGr.greek, ...((currentTransZhGr as any).acceptableAnswers || [])]
      : getAcceptableGreekTranslations(currentTransZhGr.greek, currentTransZhGr.chinese);
    const approvedAlts = [
      ...(alternativeTranslations[cleanGreekForComparison(currentTransZhGr.greek)] || []),
      ...(alternativeTranslations[cleanGreekForComparison(currentTransZhGr.chinese)] || []),
    ];
    const allTargets = [...acceptable, ...approvedAlts];
    let correct = (isGrammarItem && !isTranslateOrQaDrill)
      ? allTargets.some((ans: string) => isGrammarClozeMatch(userTransZhGrInput, ans))
      : (allTargets.some((ans: string) =>
           isGrammarClozeMatch(userTransZhGrInput, ans)
           || isFuzzyGreekMatch(userTransZhGrInput, ans)
           || ((isTranslateOrQaDrill || isSentenceItem(currentTransZhGr) || /\s/.test(ans.trim())) && isGreekSentenceClose(userTransZhGrInput, ans))
         )
         || isFuzzyGreekMatch(userTransZhGrInput, currentTransZhGr.greek)
         || ((isTranslateOrQaDrill || isSentenceItem(currentTransZhGr)) && isGreekSentenceClose(userTransZhGrInput, currentTransZhGr.greek)));

    let usedSemanticAi = false;
    let semanticWrongReason = '';
    if (!correct && !(isGrammarItem && !isTranslateOrQaDrill)) {
      const rawTrim = userTransZhGrInput.trim();
      const normKey = cleanGreekForComparison(rawTrim);
      const looksReal = /[Ͱ-Ͽἀ-῿]/.test(rawTrim) && normKey && normKey !== lastWrongKeyRef.current;
      if (looksReal) {
        setIsSemanticChecking(true);
        const aiRes = await judgeTranslationSemanticApi(
          'zh_to_gr',
          currentTransZhGr.chinese,
          currentTransZhGr.greek,
          rawTrim
        );
        setIsSemanticChecking(false);
        if (!aiRes) {
          setAttemptNote({ kind: 'same', text: AI_NO_RESPONSE_MSG });
          return;
        }
        if (aiRes?.equivalent) {
          correct = true;
          usedSemanticAi = true;
          setSemanticPassNote(aiRes.reasonZh || '同义希腊语表达准确，算你答对！');
        } else if (aiRes?.reasonZh) {
          semanticWrongReason = aiRes.reasonZh;
        }
      }
    }

    if (correct) {
      const zhgrLogLabel = isGrammarItem
        ? String(currentTransZhGr.word_greek || currentTransZhGr.greek || '').split('\n')[0]
        : String(currentTransZhGr.greek || '').split('\n')[0];
      const lockedFailed = isQuestionLockedFailed('translation_zh_gr', currentTransZhGr?.id);
      logSolved('zhgr', zhgrLogLabel, !lockedFailed && transZhGrMistakes === 0 && !showTip && !showAnswer,
                showTip || showAnswer, userTransZhGrInput, { ai: usedSemanticAi });
      setAttemptNote(null);
      setTransZhGrChecked(true);
      setIsCorrectTransZhGrInput(true);
      const nextScore = transZhGrScore + 5;
      setTransZhGrScore(nextScore);
      setTransZhGrWrongAttempt(false);
      noteQuestionDone('translation_zh_gr', currentTransZhGr?.id, false);
      recordPracticeProgress('translation_zh_gr', {
        doneId: currentTransZhGr?.id,
        index: transZhGrIndex + 1,
        score: nextScore,
      });
    } else {
      if (!registerWrongAttempt(userTransZhGrInput, 'toGreek', currentTransZhGr.greek,
                                !isGrammarItem && !isSentenceItem(currentTransZhGr), transZhGrMistakes,
                                currentTransZhGr.chinese)) return;
      markQuestionFirstTryFailed('translation_zh_gr', currentTransZhGr?.id);
      if (semanticWrongReason) {
        setAttemptNote({
          kind: 'other',
          text: `✨ 智能点评：${semanticWrongReason}`,
        });
      }
      setTransZhGrWrongAttempt(true);
      setTransZhGrMistakes(prev => prev + 1);
    }
  };

  const handleForgotTransZhGr = () => {
    if (!currentTransZhGr || transZhGrChecked) return;
    const isGrammarItem = !!(currentTransZhGr as any)?.isGrammar;
    const zhgrLogLabel = isGrammarItem
      ? String(currentTransZhGr?.word_greek || currentTransZhGr?.greek || '').split('\n')[0]
      : String(currentTransZhGr?.greek || '').split('\n')[0];
    if (!attemptLogRef.current.logged) {
      attemptLogRef.current.logged = true;
      logAnswer('zhgr', zhgrLogLabel, false, true, {
        forgot: true,
        w: attemptLogRef.current.wrong,
      });
    }
    setShowAnswer(true);
    setTransZhGrChecked(true);
    setIsCorrectTransZhGrInput(false);
    setTransZhGrWrongAttempt(false);
    setAttemptNote({
      kind: 'other',
      text: `没关系，记住它的希腊语说法：${currentTransZhGr.greek}。系统已排入明日认读巩固！`,
    });
    noteQuestionDone('translation_zh_gr', currentTransZhGr?.id, false);
    recordPracticeProgress('translation_zh_gr', {
      doneId: currentTransZhGr?.id,
      index: transZhGrIndex + 1,
      score: transZhGrScore,
    });
  };

  const handleNextTransZhGr = (opt?: { skipped?: boolean }) => {
    const isGrammarItem = !!(currentTransZhGr as any)?.isGrammar;
    const zhgrLogLabel = isGrammarItem
      ? String(currentTransZhGr?.word_greek || currentTransZhGr?.greek || '').split('\n')[0]
      : String(currentTransZhGr?.greek || '').split('\n')[0];
    logUnsolved('zhgr', zhgrLogLabel, showTip || showAnswer, !!opt?.skipped);
    noteQuestionDone('translation_zh_gr', currentTransZhGr?.id, opt?.skipped);
    bumpModuleStep('translation_zh_gr');
    if (transZhGrIndex < translationZhGrPool.length - 1) {
      recordPracticeProgress('translation_zh_gr', {
        doneId: currentTransZhGr?.id,
        index: transZhGrIndex + 1,
        score: transZhGrScore,
      });
      setTransZhGrIndex(prev => prev + 1);
      setUserTransZhGrInput('');
      setTransZhGrChecked(false);
      setTransZhGrWrongAttempt(false);
      setTransZhGrMistakes(0);
      setShowTip(false);
      setShowAnswer(false);
    } else {
      handleGameComplete(transZhGrScore, translationZhGrPool.length);
    }
  };

  const getCleanGlossaryLemma = (str: string): string => {
    if (!str) return '';
    let cleaned = str
      .replace(/\(.*?\)|\[.*?\]|（.*?）|【.*?】/g, '')
      .replace(/,.*$/, '')
      .trim();
    if (cleaned.includes('/')) {
      cleaned = cleaned.split('/')[0].trim();
    }
    return cleaned;
  };

  const getExpandedGlossaryVariants = (wordGreek: string): string[] => {
    const variants: string[] = [];
    if (!wordGreek) return variants;

    // 1. Raw string
    variants.push(wordGreek);

    // 2. Remove all brackets
    const noBrackets = wordGreek.replace(/\(.*?\)|\[.*?\]|（.*?）|【.*?】/g, '').trim();
    if (noBrackets) variants.push(noBrackets);

    // 3. Verb variants with (-ώ) / (-ω) e.g. "συζητάω (-ώ)" -> "συζητάω" and "συζητώ"
    if (wordGreek.includes('(-ώ)') || wordGreek.includes('(-ω)') || wordGreek.includes('( -ώ )')) {
      const base = wordGreek.replace(/\(.*?\)|\[.*?\]|（.*?）|【.*?】/g, '').trim();
      if (base.endsWith('άω')) {
        variants.push(base.slice(0, -2) + 'ώ');
      } else if (base.endsWith('αω')) {
        variants.push(base.slice(0, -2) + 'ω');
      }
    }

    // 4. 斜杠: 展开成一条条完整答案, 写哪一条都算对
    //    (从前是直接 split('/'), 把 "κάνει/έχει κρύο" 劈成了 "κάνει" 和 "έχει κρύο",
    //     正确答案 "κάνει κρύο" 反而不在名单里 —— 见 expandGreekSlashVariants 的注释)
    for (const sp of [...expandGreekSlashVariants(wordGreek), ...expandGreekSlashVariants(noBrackets)]) {
      variants.push(sp);
      const spHead = sp.split(',')[0].trim();
      if (spHead) variants.push(spHead);
    }

    // 5. Comma parts & articles e.g. "συλλαβή, η" -> "συλλαβή", "η συλλαβή"
    const commaParts = noBrackets.split(',').map(p => p.trim()).filter(Boolean);
    if (commaParts.length > 0) {
      variants.push(commaParts[0]);
      if (commaParts.length > 1) {
        const article = commaParts[1].toLowerCase().trim();
        if (['ο', 'η', 'το', 'τα', 'οι', 'του', 'της', 'των', 'τους', 'τις'].includes(article)) {
          variants.push(`${article} ${commaParts[0]}`);
          variants.push(commaParts[0]);
        }
      }
    }

    // 6. Adjective forms e.g. "καλός, -ή, -ό" -> "καλός"
    if (wordGreek.includes(', -') || wordGreek.includes(',-')) {
      const parts = wordGreek.split(',').map(p => p.trim());
      if (parts.length > 0) {
        variants.push(parts[0]);
      }
    }

    return Array.from(new Set(variants.filter(Boolean)));
  };

  const checkGlossaryAnswer = (userRaw: string, wordObj: any): boolean => {
    if (!userRaw || !wordObj) return false;
    // 2026-09-27: 从前只认这一个词的几种写法。汉译希模块早在 2.5.0 就接上了两样东西,
    // 这里一直漏着 ——
    //   ① 中文释义完全相同的同义词(题目给「但」, 写 όμως 或 αλλά 都对);
    //   ② 家长在后台批准过的备选答案(不接的话, 家长批了孩子下次照样被判错)。
    const variants = getAcceptableGreekTranslations(wordObj.word_greek || '', wordObj.word_chinese || '');
    const approvedAlts = alternativeTranslations[cleanGreekForComparison(wordObj.word_greek || '')] || [];
    const allTargets = [...variants, ...approvedAlts];
    if (allTargets.some(v => isFuzzyGreekMatch(userRaw, v))) return true;
    // 2026-10-01 / 2026-11-05: 单词表里的短语(η ώρα είναι τέσσερις)和汉译希的句子题用同一把宽尺子 ——
    // 实词都写到了、语序不同或多一两个词也算对(Είναι τέσσερις η ώρα)。单个词不走这里。
    const head = String(wordObj.word_greek || '').split(',')[0].trim();
    if (/\s/.test(head) && isGreekSentenceClose(userRaw, head)) return true;
    return allTargets.some(v => /\s/.test(String(v || '').trim()) && isGreekSentenceClose(userRaw, v));
  };

  const handleCheckGlossary = async () => {
    if (!currentGlossaryWord || isSemanticChecking) return;
    const targetWord = currentGlossaryWord;
    const targetIdx = glossaryIndex;
    const submittedInput = userGlossaryInput;
    let correct = checkGlossaryAnswer(submittedInput, targetWord);
    let usedSemanticAi = false;
    let semanticWrongReason = '';

    // 2026-12-15 补齐单词表默写 Gemini AI 语义宽容判卷（消除同义词误杀，如 άδειος vs κενό、σινεμά vs κινηματογράφος）
    if (!correct) {
      const rawTrim = submittedInput.trim();
      const normKey = cleanGreekForComparison(rawTrim);
      const looksReal = /[Ͱ-Ͽἀ-῿]/.test(rawTrim) && normKey.length >= 2 && normKey !== lastWrongKeyRef.current;
      if (looksReal) {
        setIsSemanticChecking(true);
        const aiRes = await judgeTranslationSemanticApi(
          'zh_to_gr',
          glossaryPromptZh(targetWord.word_chinese || ''),
          targetWord.word_greek || '',
          rawTrim
        );
        setIsSemanticChecking(false);
        if (!aiRes) {
          setAttemptNote({ kind: 'same', text: AI_NO_RESPONSE_MSG });
          return;
        }
        if (aiRes?.equivalent) {
          correct = true;
          usedSemanticAi = true;
          setSemanticPassNote(aiRes.reasonZh || '同义希腊语表达准确，算你答对！');
        } else if (aiRes?.reasonZh) {
          semanticWrongReason = aiRes.reasonZh;
        }
      }
    }

    if (correct) {
      const lockedFailed = isQuestionLockedFailed('glossary_review', targetWord?.id);
      logSolved('glossary', targetWord.word_greek || '',
                !lockedFailed && glossaryMistakes === 0 && !showGlossaryTip && !isGlossaryRevealed,
                showGlossaryTip || isGlossaryRevealed, submittedInput, { ai: usedSemanticAi });
      setAttemptNote(null);
      setGlossaryChecked(true);
      setIsCorrectGlossaryInput(true);
      setIsGlossaryRevealed(false);
      const nextScore = glossaryScore + 5;
      setGlossaryScore(nextScore);
      setGlossaryWrongAttempt(false);
      noteQuestionDone('glossary_review', targetWord?.id, false);
      recordPracticeProgress('glossary_review', {
        doneId: targetWord?.id,
        index: targetIdx + 1,
        score: nextScore,
      });
    } else {
      if (!registerWrongAttempt(submittedInput, 'toGreek', targetWord.word_greek || '',
                                true, glossaryMistakes, targetWord.word_chinese)) return;
      markQuestionFirstTryFailed('glossary_review', targetWord?.id);
      if (semanticWrongReason) {
        setAttemptNote({
          kind: 'other',
          text: `✨ 智能点评：${semanticWrongReason}`,
        });
      }
      setGlossaryWrongAttempt(true);
      setGlossaryMistakes(prev => {
        const next = prev + 1;
        return next;
      });
    }
  };

  const handleForgotGlossary = () => {
    if (!currentGlossaryWord || glossaryChecked) return;
    if (!attemptLogRef.current.logged) {
      attemptLogRef.current.logged = true;
      logAnswer('glossary', currentGlossaryWord.word_greek || '', false, true, {
        forgot: true,
        w: attemptLogRef.current.wrong,
      });
    }
    setIsGlossaryRevealed(true);
    setGlossaryChecked(true);
    setIsCorrectGlossaryInput(false);
    setGlossaryWrongAttempt(false);
    setAttemptNote({
      kind: 'other',
      text: `没关系，记住这个词：${currentGlossaryWord.word_greek}（${glossaryPromptZh(currentGlossaryWord.word_chinese || '')}），明天再轻松练一次！`,
    });
    noteQuestionDone('glossary_review', currentGlossaryWord?.id, false);
    recordPracticeProgress('glossary_review', {
      doneId: currentGlossaryWord?.id,
      index: glossaryIndex + 1,
      score: glossaryScore,
    });
  };

  const handleRevealGlossary = () => {
    if (!currentGlossaryWord) return;
    setIsGlossaryRevealed(true);
    setGlossaryChecked(true);
    setIsCorrectGlossaryInput(false);
    setGlossaryWrongAttempt(false);
    noteQuestionDone('glossary_review', currentGlossaryWord?.id, false);
    recordPracticeProgress('glossary_review', {
      doneId: currentGlossaryWord?.id,
      index: glossaryIndex + 1,
      score: glossaryScore,
    });
  };

  const handleSkipGlossary = () => {
    if (!currentGlossaryWord) return;
    setGlossarySkippedIds(prev => [...prev, String(currentGlossaryWord.id)]);
    handleNextGlossary({ skipped: true });
  };

  const handleReportGlossaryProblem = async () => {
    if (!currentGlossaryWord) return;
    await handleReportFeedback(
      currentGlossaryWord.id,
      currentGlossaryWord.word_greek,
      currentGlossaryWord.word_chinese,
      userGlossaryInput ? userGlossaryInput.trim() : '(学生一键报错纠错)'
    );
    // 2026-09-27 家长拍板: 报错之后**不再放出答案**。
    // 从前这里一点「报错」就直接亮答案(而且弹窗还没提交就亮了), 报错成了拿答案的捷径。
    // 不卡人的保证交给「跳过此题」, 报错只负责把问题送到家长那里。
  };

  const handleNextGlossary = (opt?: { skipped?: boolean }) => {
    logUnsolved('glossary', currentGlossaryWord?.word_greek || '', showGlossaryTip || isGlossaryRevealed, !!opt?.skipped);
    noteQuestionDone('glossary_review', currentGlossaryWord?.id, opt?.skipped);
    bumpModuleStep('glossary_review');
    if (glossaryIndex < glossaryReviewPool.length - 1) {
      recordPracticeProgress('glossary_review', {
        doneId: currentGlossaryWord?.id,
        index: glossaryIndex + 1,
        score: glossaryScore,
      });
      setGlossaryIndex(prev => prev + 1);
      setUserGlossaryInput('');
      setGlossaryChecked(false);
      setIsCorrectGlossaryInput(false);
      setIsGlossaryRevealed(false);
      setGlossaryWrongAttempt(false);
      setGlossaryMistakes(0);
      setShowGlossaryTip(false);
    } else {
      handleGameComplete(glossaryScore, glossaryReviewPool.length);
    }
  };

  const handleSkipMatching = () => {
    bumpModuleStep('matching');
    // 出口只有 goToNextMatchingRound 一个 —— 它负责重新发牌。
    // 老版本这里只把组号 +1、忘了发牌, 屏幕上还是上一组的牌, 学生直接卡死在这一屏。
    goToNextMatchingRound({ skipped: true });
  };

  const handleSkipSpelling = () => {
    nextSpelling({ skipped: true });
  };

  const handleSkipQuiz = () => {
    nextQuiz({ skipped: true });
  };

  const handleSkipTf = () => {
    nextTf({ skipped: true });
  };

  const handleSkipTransGrZh = () => {
    handleNextTransGrZh({ skipped: true });
  };

  const handleSkipTransZhGr = () => {
    handleNextTransZhGr({ skipped: true });
  };

  const handleSkipGrammarDrill = () => {
    if (grammarFollowUpDrill) {
      logAnswer(
        'grammar_drill',
        String(grammarFollowUpDrill.question || grammarFollowUpDrill.id || '').slice(0, 40),
        false,
        showGrammarTip,
        { s: true, fu: true }
      );
      setGrammarFollowUpDrill(null);
      setGrammarWrongUnlockAt(0);
      if (grammarDrillIndex + 1 < grammarDrillPool.length) {
        setGrammarDrillIndex(prev => prev + 1);
        setSelectedGrammarOption(null);
        setUserGrammarInput('');
        setIsGrammarChecked(false);
        setIsGrammarCorrect(false);
        setShowGrammarTip(false);
        setShowGrammarAnswer(false);
      } else {
        handleGameComplete(grammarDrillScore * 15, grammarDrillPool.length);
        setActiveModule('dashboard');
      }
      return;
    }

    bumpModuleStep('grammar_drill');
    noteQuestionDone('grammar_drill', currentGrammarDrill?.id, true);
    if (currentGrammarDrill) {
      logAnswer(
        'grammar_drill',
        String(currentGrammarDrill.question || currentGrammarDrill.id || '').slice(0, 40),
        false,
        showGrammarTip,
        { s: true }
      );
    }
    if (grammarDrillIndex + 1 < grammarDrillPool.length) {
      recordPracticeProgress('grammar_drill', {
        doneId: currentGrammarDrill?.id,
        index: grammarDrillIndex + 1,
        score: grammarDrillScore,
      });
      setGrammarDrillIndex(prev => prev + 1);
      setSelectedGrammarOption(null);
      setUserGrammarInput('');
      setIsGrammarChecked(false);
      setIsGrammarCorrect(false);
      setShowGrammarTip(false);
      setShowGrammarAnswer(false);
    } else {
      handleGameComplete(grammarDrillScore * 15, grammarDrillPool.length);
      setActiveModule('dashboard');
    }
  };

  const handleSkipChallenge = () => {
    if (currentChallengeIndex < WRITING_SPEAKING_CHALLENGES.length - 1) {
      setCurrentChallengeIndex(prev => prev + 1);
      setUserWritingInput('');
      setShowChallengeTip(false);
    } else {
      setActiveModule('dashboard');
    }
  };

  /** 当日已完成且无跳过欠账的核心模块立即锁定，禁止重复重刷稀释正确率 */
  const isModuleLockedCompleted = (mod: string): boolean => {
    const owedIds = skippedRef.current[mod] || [];
    if (owedIds.length > 0) return false;
    return completedModulesForDate.includes(mod);
  };

  const openDailyReading = () => {
    if (!isModuleLockedCompleted('daily_reading')) setActiveModule('daily_reading');
  };

  // Switch Module handler
  const startModule = (module: 'matching' | 'spelling' | 'quiz' | 'truefalse' | 'translation_gr_zh' | 'translation_zh_gr' | 'glossary_review' | 'grammar_drill') => {
    if (isModuleLockedCompleted(module)) {
      return;
    }
    const saved = getModuleProgress(module);
    const hasSavedProgress = !!saved && (
      (Array.isArray(saved.doneIds) && saved.doneIds.length > 0) ||
      (Array.isArray(saved.matchedIds) && saved.matchedIds.length > 0)
    );

    /* 若首轮尚未走完（存在断点进度），优先按断点继续首轮，不提前切入补做模式；
     * 只有首轮已走完且账上仍欠着跳过题时，才进入补做模式只发欠的那几道。 */
    const owedIds = skippedRef.current[module] || [];
    const enterMakeup = !hasSavedProgress && owedIds.length > 0;
    setMakeupSnapshot(enterMakeup ? { mod: module, ids: [...owedIds] } : null);

    setActiveModule(module);
    setShowTip(false);

    // 恢复已走步数，保证断点续做收尾时不会被打卡闸门误拒
    if (hasSavedProgress && saved) {
      const restoredSteps = module === 'matching'
        ? Math.max(saved.walked || 0, (saved.doneIds?.length || 0) * 5 + (saved.matchedIds?.length || 0))
        : Math.max(saved.walked || 0, saved.doneIds?.length || 0);
      moduleStepsRef.current = { mod: module, steps: restoredSteps };
    } else {
      moduleStepsRef.current = { mod: module, steps: 0 };
    }
    
    // Reset / Restore specific states
    if (module === 'matching') {
      setSelectedGreekId(null);
      setSelectedChineseId(null);
      setMatchErrors({});
      
      const pool = modulePartition.matching || [];
      const matchingItems = pool.map(w => ({
        ...w,
        isExam: false,
        detailed_tip: ''
      }));

      const level = activeExamLevel;
      const exams = getDailyExams(level, 'matching', 1);
      const examItems = exams.map((q: any) => ({
        id: q.id,
        book_id: 'exam',
        unit: 0,
        isExam: true,
        word_greek: q.greek,
        word_chinese: q.chinese,
        pronunciation: q.pronunciation || '',
        detailed_tip: q.detailed_tip
      }));

      let combined = [...examItems, ...matchingItems];
      combined = filterDuplicateTranslations(combined).slice(0, MATCHING_PER_DAY);
      // 防止极端情况下去重后尾组只剩 1–2 词（闭眼也能对）：若总数 > 5 且余数为 1 或 2，收拢到 5 的整倍数
      if (combined.length > 5 && combined.length % 5 > 0 && combined.length % 5 <= 2) {
        combined = combined.slice(0, combined.length - (combined.length % 5));
      }

      const owedRounds = enterMakeup
        ? owedIds
            .map(k => parseInt(String(k).replace(/^r/, ''), 10))
            .filter(n => !isNaN(n) && n >= 0)
            .sort((a, b) => a - b)
        : [];
      if (owedRounds.length > 0) {
        const sub = owedRounds.flatMap(r => combined.slice(r * 5, r * 5 + 5));
        if (sub.length > 0) {
          setMatchingRound(0);
          setMatchingRoundMap(owedRounds);
          setMatchingPool(sub);
          setupMatchingRound(sub, 0);
        } else {
          setMatchingRound(0);
          setMatchingRoundMap(null);
          setMatchingPool(combined);
          setupMatchingRound(combined, 0);
        }
      } else {
        const totalRounds = Math.max(1, Math.ceil(combined.length / 5));
        let resumeRound = 0;
        let resumeMatched: number[] = [];
        if (hasSavedProgress && saved) {
          const doneSet = new Set((saved.doneIds || []).map(String));
          let firstUnfinished = -1;
          for (let r = 0; r < totalRounds; r++) {
            if (!doneSet.has(`r${r}`)) {
              firstUnfinished = r;
              break;
            }
          }
          resumeRound = firstUnfinished >= 0 ? firstUnfinished : Math.max(0, totalRounds - 1);
          if (saved.index === resumeRound && Array.isArray(saved.matchedIds)) {
            resumeMatched = saved.matchedIds;
          }
        }
        setMatchingRound(resumeRound);
        setMatchingRoundMap(null);
        setMatchingPool(combined);
        setupMatchingRound(combined, resumeRound, resumeMatched);
      }
    }
    else if (module === 'spelling') {
      if (!enterMakeup) {
        freezeModuleSessionPool('spelling', spellingPool, (x: any) => String(x.id), saved);
      }
      const resumeIdx = hasSavedProgress ? findResumeIndex(spellingPool, (x: any) => String(x.id), saved) : 0;
      setSpellingIndex(resumeIdx);
      setSpellText('');
      setSpellingCompleted(false);
      setSpellingCompletedKey(null);
      setSpellingMistakes(0);
      setSpellingWrongFlash(false);
      setSpellingChecking(false);
      setSpellingFeedback(null);
      setSpellingWrongList([]);
      setShowTip(false);
      setShowAnswer(false);
    }
    else if (module === 'quiz') {
      if (!enterMakeup) {
        freezeModuleSessionPool('quiz', quizPool, (x: any) => String(x.id), saved);
      }
      const resumeIdx = hasSavedProgress ? findResumeIndex(quizPool, (x: any) => String(x.id), saved) : 0;
      setQuizIndex(resumeIdx);
      setQuizScore(hasSavedProgress ? (saved?.score || 0) : 0);
      setSelectedOption(null);
      setAnswerChecked(false);
      setQuizMistakes(0);
      setWrongOptionsSelected([]);
      setShowTip(false);
      setShowAnswer(false);
    }
    else if (module === 'truefalse') {
      if (!enterMakeup) {
        freezeModuleSessionPool('truefalse', tfPool, (x: any) => String(x.id), saved);
      }
      const resumeIdx = hasSavedProgress ? findResumeIndex(tfPool, (x: any) => String(x.id), saved) : 0;
      setTfIndex(resumeIdx);
      setTfScore(hasSavedProgress ? (saved?.score || 0) : 0);
      setUserTfChoice(null);
      setTfChecked(false);
      setShowTip(false);
      setShowAnswer(false);
    }
    else if (module === 'translation_gr_zh') {
      if (!enterMakeup) {
        freezeModuleSessionPool('translation_gr_zh', translationGrZhPool, (x: any) => String(x.id), saved);
      }
      const resumeIdx = hasSavedProgress ? findResumeIndex(translationGrZhPool, (x: any) => String(x.id), saved) : 0;
      setTransGrZhIndex(resumeIdx);
      setUserTransGrZhInput('');
      setTransGrZhChecked(false);
      setMicroReadSelectedOpt(null);
      setTransGrZhScore(hasSavedProgress ? (saved?.score || 0) : 0);
      setTransGrZhMistakes(0);
      setTransGrZhWrongAttempt(false);
      setShowTip(false);
      setShowAnswer(false);
    }
    else if (module === 'translation_zh_gr') {
      if (!enterMakeup) {
        freezeModuleSessionPool('translation_zh_gr', translationZhGrPool, (x: any) => String(x.id), saved);
      }
      const resumeIdx = hasSavedProgress ? findResumeIndex(translationZhGrPool, (x: any) => String(x.id), saved) : 0;
      setTransZhGrIndex(resumeIdx);
      setUserTransZhGrInput('');
      setTransZhGrChecked(false);
      setTransZhGrScore(hasSavedProgress ? (saved?.score || 0) : 0);
      setTransZhGrMistakes(0);
      setShowTip(false);
      setShowAnswer(false);
    }
    else if (module === 'glossary_review') {
      if (!enterMakeup) {
        freezeModuleSessionPool('glossary_review', glossaryReviewPool, (x: any) => String(x.id), saved);
      }
      const resumeIdx = hasSavedProgress ? findResumeIndex(glossaryReviewPool, (x: any) => String(x.id), saved) : 0;
      setGlossaryIndex(resumeIdx);
      setUserGlossaryInput('');
      setGlossaryChecked(false);
      setIsCorrectGlossaryInput(false);
      setIsGlossaryRevealed(false);
      setGlossaryScore(hasSavedProgress ? (saved?.score || 0) : 0);
      setGlossaryMistakes(0);
      setGlossaryWrongAttempt(false);
      setShowGlossaryTip(false);
    }
    else if (module === 'grammar_drill') {
      if (!enterMakeup) {
        freezeModuleSessionPool('grammar_drill', grammarDrillPool, (x: any) => String(x.id), saved);
      }
      const resumeIdx = hasSavedProgress ? findResumeIndex(grammarDrillPool, (x: any) => String(x.id), saved) : 0;
      setGrammarDrillIndex(resumeIdx);
      setGrammarFollowUpDrill(null);
      setGrammarWrongUnlockAt(0);
      setSelectedGrammarOption(null);
      setUserGrammarInput('');
      setIsGrammarChecked(false);
      setIsGrammarCorrect(false);
      setShowGrammarTip(false);
      setShowGrammarAnswer(false);
      setGrammarDrillScore(hasSavedProgress ? (saved?.score || 0) : 0);
    }
  };

  // 记录当前打开的模块到 sessionStorage：刷新网页时自动恢复回原模块原题号；点击返回首页时清除
  const didAutoRestoreModuleRef = React.useRef(false);
  useEffect(() => {
    try {
      if (activeModule === 'dashboard') {
        sessionStorage.removeItem('leon_practice_active_module');
        const latestPP = getLocalPracticeProgress()[getGreeceDateString()] || {};
        practiceProgressRef.current = latestPP;
        setPracticeProgressForDate(latestPP);
      } else {
        sessionStorage.setItem('leon_practice_active_module', JSON.stringify({
          date: getGreeceDateString(),
          module: activeModule,
        }));
      }
    } catch (e) {}
  }, [activeModule]);

  // 断网/弱网兜底：词库已有本地缓存后最多等 2 秒即放行自动恢复，正常联网通常 200~400ms 内全量分片就绪即刻放行
  useEffect(() => {
    if (cloudShardsReady || allVocab.length === 0) return;
    const timer = window.setTimeout(() => setCloudShardsReady(true), 2000);
    return () => window.clearTimeout(timer);
  }, [cloudShardsReady, allVocab.length]);

  useEffect(() => {
    if (didAutoRestoreModuleRef.current) return;
    if (allVocab.length === 0 || !cloudShardsReady) return;
    didAutoRestoreModuleRef.current = true;
    try {
      const raw = sessionStorage.getItem('leon_practice_active_module');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed?.date !== getGreeceDateString()) {
        sessionStorage.removeItem('leon_practice_active_module');
        return;
      }
      const mod = parsed?.module;
      if (mod === 'writing_speaking') {
        setActiveModule('writing_speaking');
      } else if (mod === 'daily_reading') {
        openDailyReading();
      } else if (
        mod === 'matching' ||
        mod === 'spelling' ||
        mod === 'quiz' ||
        mod === 'truefalse' ||
        mod === 'translation_gr_zh' ||
        mod === 'translation_zh_gr' ||
        mod === 'glossary_review' ||
        mod === 'grammar_drill'
      ) {
        if (isModuleLockedCompleted(mod)) {
          sessionStorage.removeItem('leon_practice_active_module');
          return;
        }
        startModule(mod);
      }
    } catch (e) {}
  }, [allVocab.length, cloudShardsReady]);

  /**
   * 打卡闸门。
   *
   * 每个模块都是「index 走到题池最后一道」就调用 handleGameComplete。
   * 万一题池是空的或者只有一两道(词不够、筛重把题删光、数据没加载完),
   * 学生一进来点一下就直接「完成」, 首页立刻打上绿勾 —— 事实上一道题没做。
   * 这里记下本次进入模块后真正走过几道题, 没走够就只回主页、不打卡。
   */
  const moduleStepsRef = React.useRef<{ mod: string; steps: number }>({ mod: '', steps: 0 });
  const bumpModuleStep = (mod: string) => {
    if (moduleStepsRef.current.mod !== mod) moduleStepsRef.current = { mod, steps: 0 };
    moduleStepsRef.current.steps += 1;
  };

  /**
   * @param poolSize 这个模块今天一共几道题。题池是空的、或者学生实际走过的题数
   *                 远少于题池, 就说明这次「完成」不是真做完的, 不给打卡。
   *                 题池本来就只有两三道的日子照样能打卡, 不会误伤。
   */
  const handleGameComplete = (earnedPoints: number, poolSize?: number) => {
    const dateStr = getGreeceDateString();
    const savedProg = getModuleProgress(activeModule);
    const savedWalked = savedProg
      ? Math.max(savedProg.walked || 0, activeModule === 'matching' ? (savedProg.doneIds?.length || 0) * 5 : (savedProg.doneIds?.length || 0))
      : 0;
    const walked = Math.max(
      moduleStepsRef.current.mod === activeModule ? moduleStepsRef.current.steps : 0,
      savedWalked
    );
    const need = poolSize === undefined ? 1 : Math.min(poolSize, 5);
    if (poolSize === 0 || walked < need) {
      moduleStepsRef.current = { mod: '', steps: 0 };
      setActiveModule('dashboard');
      showFeedbackToast(
        '这个模块今天没有题可做（或者还没真正做起来），先不给你算打卡，等有题了再来。',
        { tone: 'warn', durationMs: 6500 }
      );
      return;
    }
    moduleStepsRef.current = { mod: '', steps: 0 };
    // 本轮已走完，清空该模块的断点进度（如有跳过的题，由 skipped_date_modules 接管补做）
    clearModuleProgress(activeModule);

    /* 跳过的题不算做完。
     * 走完一轮但账上还欠着几道 -> 这个模块今天不给绿勾, 首页改挂红点 + 还欠几道。
     * (真题「写作与口语」不在八大核心里, 本来就不受这条管。) */
    const owed = (skippedRef.current[activeModule] || []).length;
    if (owed > 0) {
      setMakeupSnapshot(null);
      setActiveModule('dashboard');
      showFeedbackToast(
        `这一轮走完了，但还跳过了 ${owed} 道没做。首页卡片已挂红圈标明欠题数，点进去把这 ${owed} 道补完就会亮绿对勾！`,
        { tone: 'warn', durationMs: 8500 }
      );
      return;
    }

    finalizeModuleCompletion(activeModule);
  };

  const CORE_NINE_MODULES = [
    'matching',           // 1. 单词连连看
    'spelling',           // 2. 拼字大作战
    'truefalse',          // 3. 每日一篇阅读（库存用完时是判断对错），完成判定见 isCoreModuleDone
    'quiz',               // 4. 智能选择题
    'translation_gr_zh',  // 5. 希腊语翻译汉语
    'translation_zh_gr',  // 6. 汉语翻译希腊语
    'writing_speaking',   // 7. 示范中学双主科专项
    'glossary_review',    // 8. 单词表每日复习
    'grammar_drill',      // 9. 单元语法与情景特训
  ];

  const finalizeModuleCompletion = (modName: string, opts?: { stayInModule?: boolean }): Promise<void> => {
    const dateStr = getGreeceDateString();
    recordLocalCompletedModule(dateStr, modName);
    const currentCompleted: Record<string, string[]> = {};
    const liveCompletedMap = getCurrentSharedState().completed_date_modules || {};
    for (const [d, arr] of Object.entries(liveCompletedMap)) {
      if (Array.isArray(arr)) currentCompleted[d] = [...arr];
    }
    try {
      const localMap = JSON.parse(localStorage.getItem('leon_completed_date_modules') || '{}') || {};
      for (const [d, arr] of Object.entries(localMap)) {
        if (Array.isArray(arr)) {
          currentCompleted[d] = Array.from(new Set([...(currentCompleted[d] || []), ...arr]));
        }
      }
    } catch {
      // ignore localStorage parse error
    }
    const mergedForToday = Array.from(
      new Set([...(currentCompleted[dateStr] || []), ...completedModulesForDate])
    );

    let updated = mergedForToday;
    const updates: any = {};

    if (!mergedForToday.includes(modName)) {
      updated = [...mergedForToday, modName];
      currentCompleted[dateStr] = updated;
      updates.completed_date_modules = currentCompleted;
      setCompletedModulesForDate(updated);
    } else if (
      !Array.isArray(currentCompleted[dateStr]) ||
      currentCompleted[dateStr].length !== mergedForToday.length
    ) {
      currentCompleted[dateStr] = mergedForToday;
      updates.completed_date_modules = currentCompleted;
    }

    // 模块通关瞬间立刻把尚未发出的 answer_log 与打卡状态一起冲刷入云，彻底杜绝刷新丢整轮成绩
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (Array.isArray(answerLogRef.current) && answerLogRef.current.length > 0) {
      updates.answer_log = answerLogRef.current;
    }

    // Check if all 9 core modules (including 示范中学双主科专项) are completed today
    const allCoreDone = CORE_NINE_MODULES.every(mod => isCoreModuleDone(mod, updated));

    const savePromise =
      Object.keys(updates).length > 0 ? saveSharedState(updates) : Promise.resolve();

    let pointsEarnedText = "";
    let syncPromise: Promise<void> = savePromise;

    if (allCoreDone) {
      const liveRewards = getCurrentSharedState().daily_rewards_awarded || {};
      const drillsRewardKey = `${dateStr}:drills`;
      const alreadyAwardedLocally = Boolean(liveRewards[drillsRewardKey]);
      if (!alreadyAwardedLocally) {
        pointsEarnedText = `\n🌟 太棒了！今天你已完成了全部九大核心刷题模块（含示范中学双主科专项），正在原子入账 +4 XP！当前总积分: ${score + 4} XP`;
      } else {
        pointsEarnedText = `\n🌟 太棒了！今天九大核心刷题模块全部通关（今日刷题 +4 XP 已到账）！当前总积分: ${score} XP`;
      }
      // 统一走 Firestore 原子事务结算 +4 XP 与满分 Combo，绝不拿旧 localStorage 覆写云端 daily_rewards_awarded 与 score
      syncPromise = savePromise.then(async () => {
        const committed = await settleDailyXpRewardsAtomic((serverState) => {
          const baseRewards = { ...(serverState.daily_rewards_awarded || {}) };
          if (baseRewards[drillsRewardKey]) {
            return { newlyEarnedXp: 0, nextDailyRewardsAwarded: baseRewards, hasMissingFlag: false };
          }
          let addedXp = 4;
          baseRewards[drillsRewardKey] = true;
          const reportGateOk =
            dateStr < '2026-12-03' ||
            Boolean(
              baseRewards[`${dateStr}:report_png`] ||
                serverState.daily_missions?.[dateStr]?.reportExportedAt
            );
          const allFiveDone = Boolean(
            baseRewards[`${dateStr}:drills`] &&
              baseRewards[`${dateStr}:history`] &&
              baseRewards[`${dateStr}:vocab_3x`] &&
              baseRewards[`${dateStr}:vocab_30m`] &&
              baseRewards[`${dateStr}:blocks_120m`] &&
              reportGateOk
          );
          if (allFiveDone) {
            baseRewards[`${dateStr}:full_20`] = true;
            if (!baseRewards[`${dateStr}:combo_bonus`]) {
              const comboInfo = getFullScoreComboInfo(baseRewards, dateStr, serverState.makeup_requests);
              baseRewards[`${dateStr}:combo_bonus`] = true;
              if (comboInfo.comboBonusXp > 0) addedXp += comboInfo.comboBonusXp;
            }
          }
          return {
            newlyEarnedXp: addedXp,
            nextDailyRewardsAwarded: baseRewards,
            hasMissingFlag: true,
          };
        });
        if (committed) {
          setScore(committed.nextScore);
        }
      });
    } else {
      pointsEarnedText = `\n今日已完成核心刷题模块: ${CORE_NINE_MODULES.filter((m) => isCoreModuleDone(m, updated)).length} / 9 · 当前总积分: ${score} XP`;
    }

    setMakeupSnapshot(null);
    // 先立即切回主页再弹非阻塞庆祝提示，绝不用 window.alert 卡死或被 Safari 拦截导致「点完成没反应」
    if (!opts?.stayInModule) {
      setActiveModule('dashboard');
      showFeedbackToast(`🎉 恭喜完成本模块练习！已保存打卡。${pointsEarnedText}`, {
        tone: 'success',
        durationMs: 8500,
      });
    } else if (allCoreDone) {
      showFeedbackToast(
        `🎉 恭喜完成${modName === 'daily_reading' ? '今天的阅读' : '示范中学双主科专项'}！${pointsEarnedText}`,
        { tone: 'success', durationMs: 8500 }
      );
    }
    return syncPromise;
  };

  /**
   * 首页卡片右上角的状态圈。
   *   欠着题(跳过没做)  -> 红圈, 里面是还欠几道, 点进去直接补;
   *   干干净净做完      -> 绿对勾;
   *   还没做            -> 什么都不显示。
   * 红圈优先于绿勾 —— 打过勾之后又跳过了题, 也要退回红圈。
   */
  const renderModuleBadge = (mod: string) => {
    const owed = skippedCount(mod);
    const prog = practiceProgressForDate[mod] as PracticeModuleProgress | undefined;
    const doneCount = prog && 'doneIds' in prog ? (prog.doneIds?.length || 0) : 0;
    const matchedPartial = mod === 'matching' && prog && 'matchedIds' in prog ? (prog.matchedIds?.length || 0) : 0;
    const hasInProgress = doneCount > 0 || matchedPartial > 0;

    if (owed > 0 && !hasInProgress) {
      return (
        <div style={{
          position: 'absolute',
          top: '16px',
          right: '16px',
          background: '#FF3B30',
          color: '#FFFFFF',
          borderRadius: '50%',
          width: '24px',
          height: '24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 2px 8px rgba(255,59,48,0.35)',
          fontWeight: 'bold',
          fontSize: '12px',
          zIndex: 3
        }} title={`还有 ${owed} 道跳过了没做。点「开始」会直接把这几道端出来，做完才变绿对勾。`}>
          {owed}
        </div>
      );
    }
    if (hasInProgress) {
      const label = mod === 'matching'
        ? (doneCount > 0 ? `${doneCount}组` : `${matchedPartial}/5`)
        : `${doneCount}`;
      return (
        <div style={{
          position: 'absolute',
          top: '16px',
          right: '16px',
          background: '#0071E3',
          color: '#FFFFFF',
          borderRadius: '999px',
          padding: '2px 8px',
          height: '24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 2px 8px rgba(0,113,227,0.32)',
          fontWeight: 800,
          fontSize: '11px',
          zIndex: 3
        }} title="已自动保存做题断点，点「继续做题」无缝续做">
          已做 {label}
        </div>
      );
    }
    if (!completedModulesForDate.includes(mod)) return null;
    return (
      <div style={{
        position: 'absolute',
        top: '16px',
        right: '16px',
        background: '#34C759',
        color: '#FFFFFF',
        borderRadius: '50%',
        width: '24px',
        height: '24px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: '0 2px 8px rgba(52,199,89,0.3)',
        fontWeight: 'bold',
        fontSize: '12px',
        zIndex: 3
      }} title="今日已完成">
        ✓
      </div>
    );
  };

  const MODULE_TO_LOG_KEYS: Record<string, string[]> = {
    matching: ['matching'],
    spelling: ['spelling'],
    quiz: ['quiz', 'cloze', 'quiz_grammar'],
    truefalse: ['tf'],
    daily_reading: ['reading'],
    translation_gr_zh: ['grzh'],
    translation_zh_gr: ['zhgr'],
    glossary_review: ['glossary'],
    grammar_drill: ['grammar_drill'],
    writing_speaking: ['mg_math', 'mg_greek'],
  };

  const getTodayModuleAccPct = (mod: string): { ok: number; total: number; pct: number } | null => {
    void answerLogTick;
    const keys = MODULE_TO_LOG_KEYS[mod];
    if (!keys) return null;
    const todayS = getGreeceDateString();
    const entries = (answerLogRef.current || []).filter(
      (e: any) =>
        e &&
        e.d === todayS &&
        !e.fu &&
        !e.s &&
        !e.extra &&
        !e.hg &&
        keys.includes(String(e.m || ''))
    );
    if (entries.length === 0) return null;
    const ok = entries.filter((e: any) => e.ok).length;
    return { ok, total: entries.length, pct: Math.round((ok / entries.length) * 100) };
  };

  const getModuleActionText = (mod: string, defaultLabel = '开始') => {
    if (isModuleLockedCompleted(mod)) {
      const acc = getTodayModuleAccPct(mod);
      return acc ? `🔒 今日已锁定 · 正确率 ${acc.pct}%` : '🔒 今日已完成（已锁定）';
    }
    const prog = practiceProgressForDate[mod] as PracticeModuleProgress | undefined;
    if (prog && 'doneIds' in prog) {
      const done = prog.doneIds?.length || 0;
      const partial = mod === 'matching' ? (prog.matchedIds?.length || 0) : 0;
      if (done > 0 || partial > 0) {
        if (mod === 'matching') {
          return done > 0 ? `继续做题 (已完成 ${done} 组)` : `继续做题 (第 1 组 ${partial}/5)`;
        }
        return `继续做题 (已做 ${done} 题)`;
      }
    }
    const owed = skippedCount(mod);
    if (owed > 0) return `补做跳过的 ${owed} 题`;
    return defaultLabel;
  };

  const renderCoreModuleButton = (
    mod: 'matching' | 'spelling' | 'quiz' | 'truefalse' | 'translation_gr_zh' | 'translation_zh_gr' | 'glossary_review' | 'grammar_drill',
    defaultLabel = '开始',
    customStyle?: React.CSSProperties
  ) => {
    const locked = isModuleLockedCompleted(mod);
    return (
      <button
        type="button"
        disabled={locked}
        onClick={() => startModule(mod)}
        className="btn-premium btn-blue-filled"
        style={
          locked
            ? {
                background: '#ecfdf5',
                color: '#065f46',
                border: '1.5px solid #86efac',
                boxShadow: 'none',
                cursor: 'default',
                opacity: 0.95,
              }
            : customStyle
        }
        title={locked ? '今日已完成并锁定成绩，明天希腊午夜自动开启新一轮练习' : undefined}
      >
        {getModuleActionText(mod, defaultLabel)} {!locked && <ChevronRight size={16} />}
      </button>
    );
  };

  // --- Views ---
  const renderDashboard = () => {
    // 今日学习导学: 一个复习单元一张卡, 和上面的「今日复习任务分解」是同一批单元
    const byId = new Map<number, Word>();
    dailyDeck.forEach(w => byId.set(w.id, w));
    const todayUnits = todayReviewUnits.map(u => ({
      unit: u,
      unitKey: u.key,
      bookId: u.bookId,
      info: describeReviewUnit(u),
      words: u.wordIds.map(id => byId.get(id)).filter(Boolean) as Word[],
    }));


    return (
      <div className="dashboard-view animate-fade-in">
        {/* Style tag containing keyframe animations */}
        <style>{`
          @keyframes pulse {
            0% { transform: scale(0.9); opacity: 0.9; }
            50% { transform: scale(1.4); opacity: 0.2; }
            100% { transform: scale(0.9); opacity: 0.9; }
          }
          @keyframes pulseGold {
            0% { transform: scale(1); box-shadow: 0 0 4px rgba(255, 215, 0, 0.4); border-color: #FFD700; }
            50% { transform: scale(1.03); box-shadow: 0 0 16px rgba(255, 215, 0, 0.8); border-color: #FFA500; }
            100% { transform: scale(1); box-shadow: 0 0 4px rgba(255, 215, 0, 0.4); border-color: #FFD700; }
          }
          @keyframes shake {
            0%, 100% { transform: translateX(0); }
            20%, 60% { transform: translateX(-6px); }
            40%, 80% { transform: translateX(6px); }
          }
          @media (max-w: 800px) {
            .ebbinghaus-container {
              grid-template-columns: 1fr !important;
              gap: 24px !important;
            }
            .welcome-banner {
              flex-direction: column !important;
              align-items: flex-start !important;
              gap: 20px !important;
            }
            .welcome-banner-decor {
              display: none !important;
            }
            .greek-companions-card {
              flex-direction: column !important;
              text-align: center !important;
            }
          }
        `}</style>

        {/* Top Banner with Leon Scout Portrait */}
        <div className="welcome-banner" style={{
          background: 'linear-gradient(135deg, #0071E3, #2563EB)',
          borderRadius: '28px',
          padding: '36px',
          color: '#FFFFFF',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          boxShadow: '0 8px 32px rgba(0, 113, 227, 0.12)',
          marginBottom: '40px',
          position: 'relative',
          overflow: 'hidden'
        }}>
          <div className="welcome-banner-content">
            {/* Scout Avatar */}
            <img 
              src="/leon_avatar.png" 
              alt="Leon Scout Avatar" 
              className="welcome-avatar"
              style={{ cursor: 'pointer' }}
              onClick={() => window.location.href = '/admin'}
              title="进入家长控制后台"
            />
            <div className="welcome-text">
              <h1 className="welcome-title">
                Leon 的希腊语学习中心
              </h1>
              <p style={{ fontSize: '12px', color: 'rgba(255,255,255,0.85)', fontWeight: 700, margin: '2px 0 6px 0', textTransform: 'uppercase' }}>
                Κέντρο Εκμάθησης Ελληνικών του Leon
              </p>
              <p className="welcome-subtitle">
                智能记忆曲线调度 · 每日自适应复习空间
              </p>
              <p style={{ fontSize: '12px', color: 'rgba(255,255,255,0.8)', margin: '2px 0 0 0' }}>
                Έξυπνος Προγραμματισμός Καμπύλης Μνήμης · Καθημερινός Χώρος Προσαρμοστικής Επανάληψης
              </p>
            </div>
          </div>
          {/* Creative CSS Greek Flag Wave SVG Overlay */}
          <div className="welcome-banner-decor" style={{
            position: 'absolute',
            right: 0,
            top: 0,
            bottom: 0,
            width: '45%',
            minWidth: '320px',
            opacity: 1.0,
            zIndex: 1,
            pointerEvents: 'none'
          }}>
            <svg viewBox="0 0 500 200" width="100%" height="100%" preserveAspectRatio="none" style={{ overflow: 'visible' }}>
              <defs>
                <clipPath id="flagClip">
                  <rect width="120" height="80" rx="8" />
                </clipPath>
                <linearGradient id="flagShading" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#000000" stopOpacity="0.2" />
                  <stop offset="25%" stopColor="#FFFFFF" stopOpacity="0.25" />
                  <stop offset="50%" stopColor="#000000" stopOpacity="0.25" />
                  <stop offset="75%" stopColor="#FFFFFF" stopOpacity="0.2" />
                  <stop offset="100%" stopColor="#000000" stopOpacity="0.15" />
                </linearGradient>
                <linearGradient id="bannerFlagBlue" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#0071E3" stopOpacity="0" />
                  <stop offset="25%" stopColor="#0071E3" stopOpacity="0.15" />
                  <stop offset="60%" stopColor="#0D5EAF" stopOpacity="0.75" />
                  <stop offset="100%" stopColor="#0A4B8F" stopOpacity="0.95" />
                </linearGradient>
                <linearGradient id="bannerFlagWhite" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
                  <stop offset="35%" stopColor="#FFFFFF" stopOpacity="0.08" />
                  <stop offset="70%" stopColor="#FFFFFF" stopOpacity="0.55" />
                  <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.85" />
                </linearGradient>
                <filter id="bannerGlow" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="5" result="blur" />
                  <feComposite in="SourceGraphic" in2="blur" operator="over" />
                </filter>
              </defs>
              
              {/* Flowing blue background wave */}
              <path d="M 80,0 C 220,-20 280,120 420,30 C 470,0 520,20 500,0 L 500,200 L 80,200 Z" fill="url(#bannerFlagBlue)" />
              
              {/* Flowing white stripes */}
              <path d="M 120,40 C 240,0 300,140 440,50 C 480,20 520,40 500,30 L 500,200 L 120,200 Z" fill="url(#bannerFlagWhite)" opacity="0.3" />
              <path d="M 160,80 C 270,30 330,160 460,90 C 490,65 520,80 500,75 L 500,200 L 160,200 Z" fill="url(#bannerFlagWhite)" opacity="0.25" />
              <path d="M 200,120 C 300,70 370,180 480,130 C 500,115 520,125 500,122 L 500,200 L 200,200 Z" fill="url(#bannerFlagWhite)" opacity="0.2" />
 
              {/* Waving/3D Greek Flag Card */}
              <g transform="translate(260, 45) rotate(-3) scale(1.25)" filter="url(#bannerGlow)">
                {/* Flag shadow */}
                <rect width="120" height="80" rx="8" fill="rgba(0,0,0,0.2)" transform="translate(3, 4)" />
                {/* Flag Clip Group */}
                <g clipPath="url(#flagClip)">
                  {/* White base */}
                  <rect width="120" height="80" fill="#FFFFFF" />
                  {/* 5 Blue Stripes */}
                  <rect y="0" width="120" height="8.89" fill="#0D5EAF" />
                  <rect y="17.78" width="120" height="8.89" fill="#0D5EAF" />
                  <rect y="35.56" width="120" height="8.89" fill="#0D5EAF" />
                  <rect y="53.33" width="120" height="8.89" fill="#0D5EAF" />
                  <rect y="71.11" width="120" height="8.89" fill="#0D5EAF" />
                  {/* Canton */}
                  <rect x="0" y="0" width="44.44" height="44.44" fill="#0D5EAF" />
                  {/* Canton Cross */}
                  <rect x="0" y="17.78" width="44.44" height="8.89" fill="#FFFFFF" />
                  <rect x="17.78" y="0" width="8.89" height="44.44" fill="#FFFFFF" />
                  {/* Shading overlay (simulates waviness) */}
                  <rect width="120" height="80" fill="url(#flagShading)" opacity="0.35" />
                </g>
              </g>
            </svg>
          </div>
        </div>

        {/* Return to Daily Mission Home & History Hall Entry Cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14, marginBottom: 24 }}>
          <Link to="/" style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            gap: 16, padding: '18px 22px', borderRadius: 16,
            color: '#0b4f9c', background: 'linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%)', border: '1.5px solid #93c5fd',
            textDecoration: 'none', boxShadow: '0 4px 14px rgba(0, 113, 227, 0.08)',
          }}>
            <span>
              <strong style={{ display: 'block', fontSize: 20 }}>← 返回今日学习通关首页</strong>
              <span style={{ fontSize: 13 }}>3×40分区块清单 · 语音录学校生词/笔记 · 每日3次闪卡</span>
            </span>
            <ChevronRight aria-hidden="true" style={{ flexShrink: 0 }} />
          </Link>

          <Link to="/history" style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            gap: 16, padding: '18px 22px', borderRadius: 16,
            color: '#224943', background: '#edf5f0', border: '1px solid #c9ddd4',
            textDecoration: 'none',
          }}>
            <span>
              <strong style={{ display: 'block', fontSize: 20 }}>🏛️ 希腊历史故事馆</strong>
              <span style={{ fontSize: 13 }}>三年级神话 · 四年级古希腊 · 睡前听故事 &amp; 重点小课堂</span>
            </span>
            <ChevronRight aria-hidden="true" style={{ flexShrink: 0 }} />
          </Link>
        </div>
        <div className="stats-grid">
          <div className="stat-card">
            <div className="stat-header">
              <div>
                <span className="stat-badge badge-blue">今日特训卡组</span>
                <div style={{ fontSize: '9px', color: '#0071E3', fontWeight: 700, marginTop: '2px' }}>ΣΕΤ ΕΚΠΑΙΔΕΥΣΗΣ</div>
              </div>
              <Clock size={16} className="text-blue" />
            </div>
            <div className="stat-value">{todayQuestionCount}</div>
            <div className="stat-desc">今日八大模块题目总数</div>
            <div style={{ fontSize: '11px', color: '#86868B', marginTop: '2px' }}>
              取自今日 {todayReviewUnits.length} 个复习单元共 {dailyDeck.length} 词
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-header">
              <div>
                <span className="stat-badge badge-green">记忆横跨周期</span>
                <div style={{ fontSize: '9px', color: '#34C759', fontWeight: 700, marginTop: '2px' }}>ΧΡΟΝΙΚΟ ΕΥΡΟΣ</div>
              </div>
              <Calendar size={16} className="text-green" />
            </div>
            <div className="stat-value">~{spannedMonths} 个月</div>
            <div className="stat-desc">今日横跨遗忘曲线大致几个月</div>
            <div style={{ fontSize: '11px', color: '#86868B', marginTop: '2px' }}>Χρονική κάλυψη επανάληψης</div>
          </div>

          <div className="stat-card">
            <div className="stat-header">
              <div>
                <span className="stat-badge badge-orange">遗忘曲线复习</span>
                <div style={{ fontSize: '9px', color: '#FF9500', fontWeight: 700, marginTop: '2px' }}>ΚΑΜΠΥΛΗ ΛΗΘΗΣ</div>
              </div>
              <BrainCircuit size={16} className="text-orange" />
            </div>
            <div className="stat-value">{reviewWords.length}</div>
            <div className="stat-desc">根据记忆节点自动调度</div>
            <div style={{ fontSize: '11px', color: '#86868B', marginTop: '2px' }}>Αυτόματος προγραμματισμός</div>
          </div>
        </div>

        {/* Quick Navigation Anchors */}
        <div className="quick-nav-container">
          <button 
            onClick={() => document.getElementById('today-guide')?.scrollIntoView({ behavior: 'smooth' })}
            className="btn-premium"
            style={{
              flex: 1,
              background: 'rgba(0, 113, 227, 0.06)',
              color: '#0071E3',
              border: '1px solid rgba(0, 113, 227, 0.1)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              padding: '16px',
              borderRadius: '16px',
              cursor: 'pointer'
            }}
          >
            <span style={{ fontSize: '15px', fontWeight: 700 }}>一键直达“今日导学与词汇”</span>
            <span style={{ fontSize: '11px', color: '#86868B', marginTop: '2px' }}>Μετάβαση στον Καθημερινό Οδηγό & Λεξιλόγιο</span>
          </button>
          <button 
            onClick={() => document.getElementById('adaptive-training')?.scrollIntoView({ behavior: 'smooth' })}
            className="btn-premium"
            style={{
              flex: 1,
              background: 'rgba(52, 199, 89, 0.06)',
              color: '#34C759',
              border: '1px solid rgba(52, 199, 89, 0.1)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              padding: '16px',
              borderRadius: '16px',
              cursor: 'pointer'
            }}
          >
            <span style={{ fontSize: '15px', fontWeight: 700 }}>一键直达“自适应特训模块”</span>
            <span style={{ fontSize: '11px', color: '#86868B', marginTop: '2px' }}>Μετάβαση στις Ενότητες Εκπαίδευσης</span>
          </button>
        </div>

        {/* Ebbinghaus Forgetting Curve Tracking Chart */}
        <div style={{
          background: '#FFFFFF',
          border: '1px solid rgba(0, 0, 0, 0.04)',
          borderRadius: '28px',
          padding: '32px',
          boxShadow: '0 4px 20px rgba(0, 0, 0, 0.02)',
          marginBottom: '40px',
          display: 'grid',
          gridTemplateColumns: '1.2fr 1.8fr',
          gap: '32px',
          position: 'relative'
        }} className="ebbinghaus-container">
          {/* Left: SVG Line Chart */}
          <div className="section-header-with-icon" style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '12px' }}>
              <img 
                src="/zeus.png" 
                alt="Zeus" 
                className="header-char-img"
              />
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#1D1D1F', margin: 0, display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                  <span>艾宾浩斯遗忘曲线智能追踪</span>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '12px', color: '#86868B', fontWeight: 600 }}>当前日期 / Ημερομηνία:</span>
                <span style={{
                  padding: '4px 10px',
                  borderRadius: '8px',
                  border: '1px solid rgba(0,113,227,0.1)',
                  fontSize: '13px',
                  fontWeight: 700,
                  color: '#0071E3',
                  background: 'rgba(0,113,227,0.04)',
                  fontFamily: 'monospace'
                }}>
                  {selectedDateStr}
                </span>
              </div>
            </h3>
            <p style={{ fontSize: '11px', color: '#0071E3', fontWeight: 700, margin: '0 0 6px 0', textTransform: 'uppercase' }}>
              Αναλυτής Καμπύλης Λήθης Ebbinghaus
            </p>
          </div>
        </div>
            <p style={{ fontSize: '13px', color: '#86868B', margin: '0 0 20px 0', lineHeight: 1.5 }}>
              动态追踪今日复习词汇的记忆留存率。绿色发光的节点表示今日正在激活调度的记忆周期。
              <span style={{ display: 'block', fontSize: '11.5px', color: '#86868B', marginTop: '4px' }}>
                Επιστημονική ανάλυση της ημερήσιας επανάληψης και της καμπύλης λήθης.
              </span>
            </p>

            <div style={{ background: '#F5F5F7', padding: '20px', borderRadius: '20px' }}>
              <svg viewBox="0 0 440 180" style={{ width: '100%', height: 'auto', overflow: 'visible' }}>
                <defs>
                  <linearGradient id="curveGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0071E3" stopOpacity="0.15" />
                    <stop offset="100%" stopColor="#0071E3" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                {/* Grid Lines */}
                <line x1="40" y1="30" x2="400" y2="30" stroke="rgba(0,0,0,0.06)" strokeDasharray="3" />
                <line x1="40" y1="70" x2="400" y2="70" stroke="rgba(0,0,0,0.06)" strokeDasharray="3" />
                <line x1="40" y1="120" x2="400" y2="120" stroke="rgba(0,0,0,0.06)" strokeDasharray="3" />

                {/* Y-axis Labels */}
                <text x="10" y="34" fontSize="10" fill="#86868B" fontWeight="bold">100%</text>
                <text x="15" y="74" fontSize="10" fill="#86868B" fontWeight="bold">60%</text>
                <text x="15" y="124" fontSize="10" fill="#86868B" fontWeight="bold">20%</text>

                {/* Area under curve */}
                <path 
                  d="M 40,30 C 70,55 90,65 100,70 C 130,80 150,83 160,85 C 190,92 210,93 220,95 C 250,98 270,99 280,100 C 310,106 330,108 340,110 C 370,116 390,118 400,120 L 400,150 L 40,150 Z" 
                  fill="url(#curveGradient)" 
                />

                {/* Main line */}
                <path 
                  d="M 40,30 C 70,55 90,65 100,70 C 130,80 150,83 160,85 C 190,92 210,93 220,95 C 250,98 270,99 280,100 C 310,106 330,108 340,110 C 370,116 390,118 400,120" 
                  fill="none" 
                  stroke="#0071E3" 
                  strokeWidth="3.5" 
                />

                {/* Render Nodes */}
                {[
                  { day: 0, x: 40, y: 30, retention: '100%' },
                  { day: 1, x: 100, y: 70, retention: '58%' },
                  { day: 2, x: 160, y: 85, retention: '44%' },
                  { day: 4, x: 220, y: 95, retention: '36%' },
                  { day: 7, x: 280, y: 100, retention: '33%' },
                  { day: 15, x: 340, y: 110, retention: '28%' },
                  { day: 30, x: 400, y: 120, retention: '21%' }
                ].map((node, i) => {
                  const unitIndex = [0, 0, 0, 0, 1, 2, 3][i];
                  const unitItem = uniqueUnitsList[unitIndex];
                  const isActive = !!(unitItem && unitItem.count > 0);
                  const unitNameLabel = unitItem ? unitItem.displayUnit : `D${node.day}`;
                  const dateRangeStr = unitItem ? unitItem.dateRange : '';
                  const wordCount = unitItem ? unitItem.count : 0;

                  return (
                    <g key={i}>
                      {isActive && (
                        <circle 
                          cx={node.x} 
                          cy={node.y} 
                          r="14" 
                          fill="#34C759" 
                          opacity="0.35"
                          style={{ animation: 'pulse 2s infinite', transformOrigin: `${node.x}px ${node.y}px` }}
                        />
                      )}
                      <circle 
                        cx={node.x} 
                        cy={node.y} 
                        r={isActive ? "6.5" : "4.5"} 
                        fill={isActive ? "#34C759" : "#0071E3"} 
                        stroke="#FFFFFF" 
                        strokeWidth="2.5" 
                      />
                      <text x={node.x} y={node.y - 12} fontSize="9.5" fontWeight="800" fill={isActive ? "#34C759" : "#1D1D1F"} textAnchor="middle">
                        {node.retention}
                      </text>
                      <text x={node.x} y="152" fontSize="9.5" fontWeight="bold" fill={isActive ? "#34C759" : "#86868B"} textAnchor="middle">
                        {unitNameLabel}
                      </text>
                      <text x={node.x} y="163" fontSize="7.5" fill="#86868B" textAnchor="middle">
                        {dateRangeStr}
                      </text>
                      {isActive && (
                        <text x={node.x} y="174" fontSize="8.5" fontWeight="900" fill="#34C759" textAnchor="middle">
                          ({wordCount} 词)
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Right: Detailed List */}
          <div className="ebbinghaus-right-col" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            <h4 style={{ fontSize: '15px', fontWeight: 800, color: '#1D1D1F', marginBottom: '2px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span>今日复习任务分解</span>
              <span style={{
                fontSize: '11px',
                fontWeight: 700,
                color: '#34C759',
                background: 'rgba(52,199,89,0.08)',
                padding: '2px 6px',
                borderRadius: '6px',
                fontFamily: 'monospace'
              }}>
                {selectedDateStr}
              </span>
            </h4>
            <div style={{ fontSize: '11px', color: '#86868B', fontWeight: 650, textTransform: 'uppercase', marginBottom: '16px' }}>
              Ανάλυση Επαναλήψεων Σήμερα
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {uniqueUnitsList.map(item => {
                const isRecent = item.labelCn === "最近的复习";
                const isModeratelyRecent = item.labelCn === "稍近的复习";
                const isModeratelyRemote = item.labelCn === "稍远的复习";
                
                let pillStyle = { background: 'rgba(175, 82, 222, 0.08)', color: '#AF52DE', border: '1px solid rgba(175, 82, 222, 0.15)' };
                if (isRecent) {
                  pillStyle = { background: 'rgba(255, 59, 48, 0.08)', color: '#FF3B30', border: '1px solid rgba(255, 59, 48, 0.15)' };
                } else if (isModeratelyRecent) {
                  pillStyle = { background: 'rgba(255, 149, 0, 0.08)', color: '#FF9500', border: '1px solid rgba(255, 149, 0, 0.15)' };
                } else if (isModeratelyRemote) {
                  pillStyle = { background: 'rgba(0, 113, 227, 0.08)', color: '#0071E3', border: '1px solid rgba(0, 113, 227, 0.15)' };
                }

                return (
                  <div key={item.unitKey} className="review-task-item" style={{
                    background: item.count > 0 ? 'rgba(52, 199, 89, 0.05)' : '#F5F5F7',
                    border: item.count > 0 ? '1px solid rgba(52, 199, 89, 0.15)' : '1px solid rgba(0,0,0,0.02)'
                  }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', width: '75%', textAlign: 'left' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '2px' }}>
                        <span style={{
                          fontSize: '9.5px',
                          fontWeight: 750,
                          padding: '2px 6px',
                          borderRadius: '4px',
                          textTransform: 'uppercase',
                          ...pillStyle
                        }}>
                          {item.labelCn}
                        </span>
                        <span style={{ fontSize: '13.5px', fontWeight: 800, color: '#1D1D1F' }}>
                          {item.displayUnit} - {item.mainTitle}
                        </span>
                        {/* 为什么今天选中它: 到了艾宾浩斯的复习节点, 还是只是轮到它了 */}
                        {item.isDue && (
                          <span style={{
                            fontSize: '9.5px', fontWeight: 800, padding: '2px 6px', borderRadius: '4px',
                            background: 'rgba(52,199,89,0.12)', color: '#34C759',
                            border: '1px solid rgba(52,199,89,0.25)'
                          }}>
                            遗忘曲线第 {item.daysAgo} 天 · 今天该复习
                          </span>
                        )}
                      </div>
                      {item.translationText && (
                        <span style={{ fontSize: '11px', color: '#86868B', lineHeight: 1.3 }}>
                          {item.translationText}
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{
                        padding: '4px 8px',
                        borderRadius: '8px',
                        fontSize: '11px',
                        fontWeight: 800,
                        background: item.count > 0 ? '#34C759' : 'rgba(0,0,0,0.04)',
                        color: item.count > 0 ? '#FFFFFF' : '#86868B',
                        whiteSpace: 'nowrap'
                      }}>
                        {item.count > 0 ? `${item.count} 词 / Λέξεις` : '0 词'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          
        </div>

        <div id="today-guide" style={{
          background: '#FFFFFF',
          border: '1px solid rgba(0, 0, 0, 0.04)',
          borderRadius: '28px',
          padding: '32px',
          boxShadow: '0 4px 20px rgba(0, 0, 0, 0.02)',
          marginBottom: '48px',
          position: 'relative'
        }}>
          {/* Left Column: Title and Content */}
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div className="section-header-with-icon" style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '24px' }}>
              <img 
                src="/poseidon.png" 
                alt="Poseidon" 
                className="header-char-img"
              />
              <div>
                <h2 style={{ fontSize: '22px', fontWeight: 800, color: '#1D1D1F', margin: 0 }}>今日学习导学与调度复习词汇</h2>
              <p style={{ fontSize: '13px', color: '#86868B', margin: '4px 0 0 0', fontWeight: 550 }}>
                Καθημερινός Οδηγός Μελέτης & Λεξιλόγιο Επανάληψης
              </p>
              <p style={{ fontSize: '12px', color: '#86868B', margin: '2px 0 0 0' }}>
                已按 A1-A → A1-B → A2 → B 学习顺序智能编排，同步当前单元重点语法与词汇 | Έξυπνα οργανωμένα με σειρά εκμάθησης A1-A → A1-B → A2 → B
              </p>
            </div>
          </div>

          {todayUnits.length === 0 ? (
            <div>
              <p style={{ color: '#86868B', fontStyle: 'italic', margin: 0 }}>今日暂无激活的课程内容，请前往后台激活单元。</p>
              <p style={{ color: '#86868B', fontStyle: 'italic', fontSize: '12px', margin: '4px 0 0 0' }}>
                Δεν υπάρχουν ενεργοποιημένα μαθήματα για σήμερα.
              </p>
            </div>
          ) : (
            <div className="today-units-list" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {todayUnits.map(unitGroup => {
                const bookChinese = unitGroup.bookId.toUpperCase();
                const u = unitGroup.unit;
                const info = unitGroup.info;

                // 已学过的 -> 只说单元; 正在学的 -> 单元 + 上到第几页;
                // A1 儿童版没有单元结构 -> 如实写页码区间。全部由 describeReviewUnit 统一口径,
                // 不再拿 B 本目录去解释别的书的页码。
                const headingCn = info.title;
                const headingGr = info.sub;
                const rangeStr = (() => {
                  const w = getWeekRangeStr(getMondayDateStr(u.studyDate));
                  if (!w) return '';
                  const d = daysBetween(u.studyDate, selectedDateStr);
                  const due = isUnitDue(u, selectedDateStr);
                  const ago = d <= 0 ? '今天刚学' : `${d} 天前学的`;
                  return `${u.kind === 'current' ? '本周课上到这里' : ago}${due ? ' · 今天该复习' : ''}`;
                })();

                const grammarText = info.grammar;
                const wordsWithExamples = unitGroup.words.filter(w => w.example_greek);
                const unitKey = unitGroup.unitKey;
                const isUnitExpanded = expandedUnits[unitKey] || false;

                return (
                  <div key={unitKey} style={{
                    background: '#FFFFFF',
                    border: '1px solid rgba(0, 0, 0, 0.05)',
                    borderRadius: '20px',
                    overflow: 'hidden',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.01)'
                  }}>
                    {/* Unit Header (Collapsible trigger) */}
                    <div 
                      onClick={() => toggleUnit(unitKey)}
                      style={{
                        background: isUnitExpanded ? '#F8F9FA' : '#FFFFFF',
                        padding: '18px 24px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        cursor: 'pointer',
                        userSelect: 'none',
                        transition: 'background 0.2s'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <span style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          background: 'rgba(0,113,227,0.08)',
                          color: '#0071E3',
                          padding: '3px 8px',
                          borderRadius: '6px',
                          textTransform: 'uppercase',
                          letterSpacing: '0.05em'
                        }}>{bookChinese}</span>
                        <span style={{ fontSize: '16px', fontWeight: 800, color: '#1D1D1F' }}>
                          {headingCn}
                        </span>
                        <span style={{ fontSize: '13px', color: '#86868B', fontWeight: 650 }}>
                          | {headingGr}
                        </span>
                        {rangeStr && (
                          <span style={{
                            fontSize: '11.5px',
                            color: '#FF9500',
                            background: 'rgba(255,149,0,0.08)',
                            padding: '2px 8px',
                            borderRadius: '6px',
                            fontWeight: 600
                          }}>
                            {rangeStr}
                          </span>
                        )}
                      </div>
                      <div>
                        {isUnitExpanded ? <ChevronDown size={20} style={{ color: '#86868B' }} /> : <ChevronRight size={20} style={{ color: '#86868B' }} />}
                      </div>
                    </div>

                    {/* Unit Content */}
                    {isUnitExpanded && (
                      <div style={{ padding: '8px 24px 20px 24px', background: '#FFFFFF', borderTop: '1px solid rgba(0, 0, 0, 0.03)' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                          
                          {/* Subsection 1: Grammar */}
                          <div style={{ border: '1px solid rgba(0, 0, 0, 0.04)', borderRadius: '14px', overflow: 'hidden' }}>
                            <div 
                              onClick={() => toggleSubsection(`${unitKey}-grammar`)}
                              style={{
                                background: 'rgba(255,149,0,0.03)',
                                padding: '12px 18px',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                cursor: 'pointer',
                                userSelect: 'none'
                              }}
                            >
                              <h4 style={{ fontSize: '13.5px', fontWeight: 700, color: '#FF9500', margin: 0, display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <BrainCircuit size={15} /> 核心语法重点 | Κύρια Σημεία Γραμματικής
                              </h4>
                              {expandedSubsections[`${unitKey}-grammar`] ? <ChevronDown size={16} style={{ color: '#FF9500' }} /> : <ChevronRight size={16} style={{ color: '#FF9500' }} />}
                            </div>
                            {expandedSubsections[`${unitKey}-grammar`] && (
                              <div style={{ padding: '16px 20px', background: '#FFFFFF', borderTop: '1px solid rgba(0,0,0,0.02)' }}>
                                <p style={{ fontSize: '13.5px', color: '#48484B', lineHeight: 1.6, margin: 0 }}>
                                  {grammarText}
                                </p>
                              </div>
                            )}
                          </div>

                          {/* Subsection 2: Key sentences */}
                          <div style={{ border: '1px solid rgba(0, 0, 0, 0.04)', borderRadius: '14px', overflow: 'hidden' }}>
                            <div 
                              onClick={() => toggleSubsection(`${unitKey}-examples`)}
                              style={{
                                background: 'rgba(52,199,89,0.03)',
                                padding: '12px 18px',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                cursor: 'pointer',
                                userSelect: 'none'
                              }}
                            >
                              <h4 style={{ fontSize: '13.5px', fontWeight: 700, color: '#34C759', margin: 0, display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <CheckCircle size={15} /> 重点课文例句 | Βασικές Προτάσεις Παραδείγματος
                              </h4>
                              {expandedSubsections[`${unitKey}-examples`] ? <ChevronDown size={16} style={{ color: '#34C759' }} /> : <ChevronRight size={16} style={{ color: '#34C759' }} />}
                            </div>
                            {expandedSubsections[`${unitKey}-examples`] && (
                              <div style={{ padding: '16px 20px', background: '#FFFFFF', borderTop: '1px solid rgba(0,0,0,0.02)' }}>
                                {wordsWithExamples.length === 0 ? (
                                  <div>
                                    <p style={{ fontSize: '13px', color: '#86868B', margin: 0, fontStyle: 'italic' }}>本单元暂无配套例句 | Δεν υπάρχουν παραδείγματα.</p>
                                  </div>
                                ) : (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                    {wordsWithExamples.map((word, wIdx) => (
                                      <div key={wIdx} style={{ fontSize: '13.5px', borderBottom: wIdx < wordsWithExamples.length - 1 ? '1px dashed rgba(0,0,0,0.04)' : 'none', paddingBottom: wIdx < wordsWithExamples.length - 1 ? '8px' : '0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <div style={{ textAlign: 'left' }}>
                                          <p style={{ fontWeight: 700, color: '#1D1D1F', margin: 0 }}>{word.example_greek}</p>
                                          <p style={{ color: '#86868B', margin: '2px 0 0 0', fontSize: '12px' }}>{word.example_chinese}</p>
                                        </div>
                                        <button 
                                          onClick={() => word.example_greek && speakGreek(word.example_greek)}
                                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#0071E3', padding: '6px', display: 'flex', alignItems: 'center' }}
                                          title="播放例句读音"
                                        >
                                          <Volume2 size={16} />
                                        </button>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Subsection 3: Words */}
                          <div style={{ border: '1px solid rgba(0, 0, 0, 0.04)', borderRadius: '14px', overflow: 'hidden' }}>
                            <div 
                              onClick={() => toggleSubsection(`${unitKey}-words`)}
                              style={{
                                background: 'rgba(0,113,227,0.03)',
                                padding: '12px 18px',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                cursor: 'pointer',
                                userSelect: 'none'
                              }}
                            >
                              <h4 style={{ fontSize: '13.5px', fontWeight: 700, color: '#0071E3', margin: 0, display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <Layers size={15} /> 本单元单词 | Λέξεις Επανάληψης ({unitGroup.words.length} 个单词)
                              </h4>
                              {expandedSubsections[`${unitKey}-words`] ? <ChevronDown size={16} style={{ color: '#0071E3' }} /> : <ChevronRight size={16} style={{ color: '#0071E3' }} />}
                            </div>
                            {expandedSubsections[`${unitKey}-words`] && (
                              <div style={{ padding: '16px 20px', background: '#FFFFFF', borderTop: '1px solid rgba(0,0,0,0.02)' }}>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '12px' }}>
                                  {unitGroup.words.map(word => (
                                    <div key={word.id} style={{
                                      background: '#F8F9FA',
                                      border: '1px solid rgba(0,0,0,0.04)',
                                      padding: '12px 16px',
                                      borderRadius: '14px',
                                      fontSize: '13.5px',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: '4px'
                                    }}>
                                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                          <span style={{ color: '#0071E3', fontWeight: 700, fontSize: '14.5px' }}>{word.word_greek}</span>
                                          <button 
                                            onClick={() => speakGreek(word.word_greek)}
                                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#0071E3', padding: '2px', display: 'inline-flex', alignItems: 'center' }}
                                            title="播放读音"
                                          >
                                            <Volume2 size={13} style={{ flexShrink: 0 }} />
                                          </button>
                                        </div>
                                        <span style={{ color: '#1D1D1F', fontWeight: 600 }}>{word.word_chinese}</span>
                                      </div>
                                      {word.pronunciation && (
                                        <span style={{ color: '#86868B', fontSize: '11px', fontFamily: 'monospace' }}>/{word.pronunciation}/</span>
                                      )}
                                      {word.example_greek && (
                                        <div style={{ marginTop: '4px', borderTop: '1px dashed rgba(0,0,0,0.04)', paddingTop: '4px' }}>
                                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            <p style={{ color: '#48484B', fontSize: '11.5px', margin: 0, fontWeight: 550 }}>{word.example_greek}</p>
                                            <button 
                                              onClick={() => word.example_greek && speakGreek(word.example_greek)}
                                              style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#86868B', padding: '2px', display: 'inline-flex', alignItems: 'center' }}
                                              title="播放例句读音"
                                            >
                                              <Volume2 size={12} style={{ flexShrink: 0 }} />
                                            </button>
                                          </div>
                                          <p style={{ color: '#86868B', fontSize: '11px', margin: '2px 0 0 0' }}>{word.example_chinese}</p>
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>

                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          </div>
        </div>

        <div id="adaptive-training" style={{
          position: 'relative',
          marginTop: '60px'
        }}>
          {/* Left Column: Title and Content */}
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div className="section-header-with-icon" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '24px', flexWrap: 'wrap', gap: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                <img 
                  src="/hades.png" 
                  alt="Hades" 
                  className="header-char-img"
                />
                <div>
                  <h2 className="section-title" style={{ margin: 0, fontSize: '24px', fontWeight: 800 }}>自适应特训模块</h2>
                  <p style={{ fontSize: '14px', color: '#86868B', fontWeight: 600, margin: '4px 0 0 0', textTransform: 'uppercase' }}>
                    Ενότητες Προσαρμοστικής Εκπαίδευσης
                  </p>
                </div>
              </div>

              {/* Daily 9 Core Tasks Completion Progress Badge */}
              {(() => {
                const coreKeys = CORE_NINE_MODULES;
                const doneCount = coreKeys.filter(k => isCoreModuleDone(k, completedModulesForDate)).length;
                const isAllDone = doneCount === 9;
                return (
                  <div style={{
                    background: isAllDone ? 'rgba(52, 199, 89, 0.08)' : 'rgba(0, 113, 227, 0.06)',
                    border: `1.5px solid ${isAllDone ? 'rgba(52, 199, 89, 0.3)' : 'rgba(0, 113, 227, 0.15)'}`,
                    padding: '8px 16px',
                    borderRadius: '16px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px'
                  }}>
                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '13px', fontWeight: 750, color: isAllDone ? '#34C759' : '#0071E3' }}>
                          今日九大核心特训: {doneCount} / 9
                        </span>
                        {isAllDone && <span style={{ fontSize: '13px' }}>🎉</span>}
                      </div>
                      <span style={{ fontSize: '11px', color: '#86868B', marginTop: '1px' }}>
                        {isAllDone ? '已达成今日刷题 +4 XP 奖励！' : '做完九项（含示范中学双主科专项）即可获得今日 +4 XP 奖励'}
                      </span>
                      {/* 跳过的题不算做完 —— 这条规矩要写在孩子看得见的地方, 否则红圈冒出来他不知道为什么 */}
                      <span style={{ fontSize: '10.5px', color: '#FF9500', marginTop: '1px', fontWeight: 650 }}>
                        🔴 红圈 = 有题跳过没做，补完才变绿勾
                      </span>
                      {/* 打卡按希腊日历日清零。孩子在希腊、家长可能在中国或美国登录,
                          三边看到的必须是同一个「今天」—— 索性直接写出来, 不让人猜。 */}
                      <span style={{ fontSize: '10.5px', color: '#AEAEB2', marginTop: '1px' }}>
                        🇬🇷 当前学习日（希腊时间）：{getGreeceDateString()} · 每项完成后当日自动锁账
                      </span>
                    </div>
                    {/* Mini Progress Bar */}
                    <div style={{
                      width: '64px',
                      height: '6px',
                      background: 'rgba(0,0,0,0.06)',
                      borderRadius: '3px',
                      overflow: 'hidden'
                    }}>
                      <div style={{
                        width: `${(doneCount / 9) * 100}%`,
                        height: '100%',
                        background: isAllDone ? '#34C759' : 'linear-gradient(90deg, #0071E3, #34C759)',
                        borderRadius: '3px',
                        transition: 'width 0.3s ease'
                      }} />
                    </div>
                  </div>
                );
              })()}
            </div>
          
          <div className="game-hub-grid">
            
            {/* Card Matching */}
            <div className="game-card border-blue" style={{ position: 'relative', paddingRight: '90px' }}>
              {renderModuleBadge('matching')}
              <img 
                src="/hephaestus.png" 
                alt="Hephaestus" 
                className="game-character-img"
              />
              <h3 className="game-title" style={{ marginBottom: '2px' }}>单词连连看</h3>
              <div style={{ fontSize: '11px', color: '#0071E3', fontWeight: 700, marginBottom: '8px' }}>
                ΤΑΙΡΙΑΣΜΑ ΛΕΞΕΩΝ
              </div>
              <p className="game-description" style={{ marginBottom: '16px' }}>
                左右对对碰！快速找出希腊语单词与中文释义的正确对应。
                <span style={{ display: 'block', fontSize: '12px', color: '#86868B', marginTop: '4px' }}>
                  Συνδέστε αριστερά και δεξιά! Βρείτε γρήγορα την αντιστοιχία ελληνικών λέξεων και κινεζικών σημασιών.
                </span>
              </p>
              <div style={{ fontSize: '13px', color: '#1D1D1F', marginBottom: '16px', fontWeight: 650 }}>
                题量：5 组对碰 (共 25 词 · 精选热身)
              </div>
              {renderCoreModuleButton('matching')}
            </div>

            {/* Spelling */}
            <div className="game-card border-green" style={{ position: 'relative', paddingRight: '90px' }}>
              {renderModuleBadge('spelling')}
              <img 
                src="/athena.png" 
                alt="Athena" 
                className="game-character-img"
              />
              <h3 className="game-title" style={{ marginBottom: '2px' }}>拼字大作战</h3>
              <div style={{ fontSize: '11px', color: '#34C759', fontWeight: 700, marginBottom: '8px' }}>
                ΜΑΧΗ ΟΡΘΟΓΡΑΦΙΑΣ
              </div>
              <p className="game-description" style={{ marginBottom: '16px' }}>
                根据中文释义拼写希腊语单词。支持键盘打字或点击字母卡片。
                <span style={{ display: 'block', fontSize: '12px', color: '#86868B', marginTop: '4px' }}>
                  Γράψτε την ελληνική λέξη σύμφωνα με την κινεζική σημασία. Υποστηρίζει πληκτρολόγηση ή κλικ σε κάρτες.
                </span>
              </p>
              <div style={{ fontSize: '13px', color: '#1D1D1F', marginBottom: '16px', fontWeight: 650 }}>
                题量：40 道题
              </div>
              {renderCoreModuleButton('spelling')}
            </div>

            {/* MCQ */}
            <div className="game-card border-orange" style={{ position: 'relative', paddingRight: '90px' }}>
              {renderModuleBadge('quiz')}
              <img 
                src="/apollo.png" 
                alt="Apollo" 
                className="game-character-img"
              />
              <h3 className="game-title" style={{ marginBottom: '2px' }}>智能选择题</h3>
              <div style={{ fontSize: '11px', color: '#FF9500', fontWeight: 700, marginBottom: '8px' }}>
                ΕΡΩΤΗΣΕΙΣ ΠΟΛΛΑΠΛΗΣ ΕΠΙΛΟΓΗΣ
              </div>
              <p className="game-description" style={{ marginBottom: '16px' }}>
                四选一测试。快速检测你对希腊语核心词汇释义的掌握程度。
                <span style={{ display: 'block', fontSize: '12px', color: '#86868B', marginTop: '4px' }}>
                  Τεστ πολλαπλής επιλογής. Γρήγορος έλεγχος της κατανόησης των ελληνικών λέξεων.
                </span>
              </p>
              <div style={{ fontSize: '13px', color: '#1D1D1F', marginBottom: '16px', fontWeight: 650 }}>
                题量：30 道题
              </div>
              {renderCoreModuleButton('quiz')}
            </div>

            {/* 第三个模块：每日一篇阅读；库存用完换回判断对错 */}
            {slotThree === 'daily_reading' ? (
            <div className="game-card border-blue" style={{ position: 'relative', paddingRight: '90px' }}>
              {renderModuleBadge('daily_reading')}
              <img
                src="/ares.png"
                alt="Ares"
                className="game-character-img"
              />
              <h3 className="game-title" style={{ marginBottom: '2px' }}>每日一篇阅读</h3>
              <div style={{ fontSize: '11px', color: '#0071E3', fontWeight: 700, marginBottom: '8px' }}>
                ΚΑΘΕ ΜΕΡΑ ΜΙΑ ΙΣΤΟΡΙΑ
              </div>
              <p className="game-description" style={{ marginBottom: '16px' }}>
                选一个故事读两遍：第一遍靠自己，第二遍可以查词。读完解锁下一集。
                <span style={{ display: 'block', fontSize: '12px', color: '#86868B', marginTop: '4px' }}>
                  Διάλεξε μια ιστορία. Διάβασέ τη δύο φορές και ξεκλείδωσε το επόμενο μέρος.
                </span>
              </p>
              <div style={{ fontSize: '13px', color: '#1D1D1F', marginBottom: '16px', fontWeight: 650 }}>
                题量：1 篇短文，5 道题
              </div>
              <button
                type="button"
                disabled={isModuleLockedCompleted('daily_reading')}
                onClick={openDailyReading}
                className="btn-premium btn-blue-filled"
                style={isModuleLockedCompleted('daily_reading')
                  ? { background: '#ecfdf5', color: '#065f46', border: '1.5px solid #86efac', boxShadow: 'none', cursor: 'default' }
                  : undefined}
              >
                {getModuleActionText('daily_reading', '开始读')} {!isModuleLockedCompleted('daily_reading') && <ChevronRight size={16} />}
              </button>
            </div>
            ) : (
            <div className="game-card border-blue" style={{ position: 'relative', paddingRight: '90px' }}>
              {renderModuleBadge('truefalse')}
              <img 
                src="/ares.png" 
                alt="Ares" 
                className="game-character-img"
              />
              <h3 className="game-title" style={{ marginBottom: '2px' }}>判断对错</h3>
              <div style={{ fontSize: '11px', color: '#0071E3', fontWeight: 700, marginBottom: '8px' }}>
                ΣΩΣΤΟ Η ΛΑΘΟΣ
              </div>
              <p className="game-description" style={{ marginBottom: '16px' }}>
                快速判断中文翻译与希腊语单词是否匹配。锻炼即时词义与句子理解。
                <span style={{ display: 'block', fontSize: '12px', color: '#86868B', marginTop: '4px' }}>
                  Κρίνετε γρήγορα αν η κινεζική μετάφραση ταιριάζει με την ελληνική λέξη ή πρόταση.
                </span>
              </p>
              <div style={{ fontSize: '13px', color: '#1D1D1F', marginBottom: '16px', fontWeight: 650 }}>
                题量：25 道题 (防盲点 · 词义与句子辨析)
              </div>
              {renderCoreModuleButton('truefalse')}
            </div>
            )}

            {/* Greek to Chinese Translation */}
            <div className="game-card border-green" style={{ position: 'relative', paddingRight: '90px' }}>
              {renderModuleBadge('translation_gr_zh')}
              <img 
                src="/hermes.png" 
                alt="Hermes" 
                className="game-character-img"
              />
              <h3 className="game-title" style={{ marginBottom: '2px' }}>希腊语翻译汉语</h3>
              <div style={{ fontSize: '11px', color: '#34C759', fontWeight: 700, marginBottom: '8px' }}>
                ΜΕΤΑΦΡΑΣΗ ΑΠΟ ΕΛΛΗΝΙΚΑ ΣΕ ΚΙΝΕΖΙΚΑ
              </div>
              <p className="game-description" style={{ marginBottom: '16px' }}>
                希译中特训。包含单词、短语及课文重点句子的双向互译练习。
                <span style={{ display: 'block', fontSize: '12px', color: '#86868B', marginTop: '4px' }}>
                  Εκπαίδευση μετάφρασης από ελληνικά σε κινεζικά.
                </span>
              </p>
              <div style={{ fontSize: '13px', color: '#1D1D1F', marginBottom: '16px', fontWeight: 650 }}>
                题量：25 道题 (短句语境 + 4 道微阅读 + AI 宽容判分)
              </div>
              {renderCoreModuleButton('translation_gr_zh')}
            </div>

            {/* Chinese to Greek Translation */}
            <div className="game-card border-orange" style={{ position: 'relative', paddingRight: '90px' }}>
              {renderModuleBadge('translation_zh_gr')}
              <img 
                src="/artemis.png" 
                alt="Artemis" 
                className="game-character-img"
              />
              <h3 className="game-title" style={{ marginBottom: '2px' }}>汉语翻译希腊语</h3>
              <div style={{ fontSize: '11px', color: '#FF9500', fontWeight: 700, marginBottom: '8px' }}>
                ΜΕΤΑΦΡΑΣΗ ΑΠΟ ΚΙΝΕΖΙΚΑ ΣΕ ΕΛΛΗΝΙΚΑ
              </div>
              <p className="game-description" style={{ marginBottom: '16px' }}>
                中译希特训。从汉语释义拼写完整的希腊语单词、短语或句子。
                <span style={{ display: 'block', fontSize: '12px', color: '#86868B', marginTop: '4px' }}>
                  Εκπαίδευση μετάφρασης από κινεζικά σε ελληνικά.
                </span>
              </p>
              <div style={{ fontSize: '13px', color: '#1D1D1F', marginBottom: '16px', fontWeight: 650 }}>
                题量：25 道题 (含 8 道句法写句 + AI 语义宽容判分)
              </div>
              {renderCoreModuleButton('translation_zh_gr')}
            </div>

            {/* Writing & Speaking Challenge */}
            <div className="game-card border-blue" style={{ position: 'relative', paddingRight: '90px' }}>
              {completedModulesForDate.includes('writing_speaking') && (
                <div style={{
                  position: 'absolute',
                  top: '16px',
                  right: '16px',
                  background: '#34C759',
                  color: '#FFFFFF',
                  borderRadius: '50%',
                  width: '24px',
                  height: '24px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 2px 8px rgba(52,199,89,0.3)',
                  fontWeight: 'bold',
                  fontSize: '12px',
                  zIndex: 3
                }} title="今日已完成">
                  ✓
                </div>
              )}
              <img 
                src="/aphrodite.png" 
                alt="Aphrodite" 
                className="game-character-img"
              />
              <h3 className="game-title" style={{ marginBottom: '2px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                示范中学双主科专项
                <span style={{
                  fontSize: '9.5px',
                  fontWeight: 800,
                  background: '#d97706',
                  color: '#FFFFFF',
                  padding: '2px 6px',
                  borderRadius: '4px',
                  textTransform: 'uppercase'
                }}>Πρότυπα</span>
              </h3>
              <div style={{ fontSize: '11px', color: '#d97706', fontWeight: 700, marginBottom: '8px' }}>
                ΜΑΘΗΜΑΤΙΚΑ & ΝΕΟΕΛΛΗΝΙΚΗ ΓΛΩΣΣΑ
              </div>
              <p className="game-description" style={{ marginBottom: '16px' }}>
                仿照希腊示范中学的考法，按三、四年级难度出题：数学思维（含图示）与现代希腊语专项，自动同步学习进度并配超细致精讲。
                <span style={{ display: 'block', fontSize: '12px', color: '#86868B', marginTop: '4px' }}>
                  Προετοιμασία για Πρότυπα Γυμνάσια — Μαθηματικά & Γλώσσα.
                </span>
              </p>
              <div style={{ fontSize: '13px', color: '#1D1D1F', marginBottom: '16px', fontWeight: 650 }}>
                每日必做：8 题双科锁单（四年级 3数+3语 · 三年级 1数+1语）
              </div>
              <button 
                onClick={() => {
                  setActiveModule('writing_speaking');
                }} 
                className="btn-premium btn-blue-filled"
              >
                {(() => {
                  if (completedModulesForDate.includes('writing_speaking')) {
                    const acc = getTodayModuleAccPct('writing_speaking');
                    return acc
                      ? `🔒 必做已锁定 (${acc.pct}%) · 自由加练`
                      : '🔒 必做已锁定 · 自由加练';
                  }
                  const mg = practiceProgressForDate['model_gymnasium'] as ModelGymSessionProgress | undefined;
                  if (mg && Array.isArray(mg.roundQuestionIds) && mg.roundQuestionIds.length > 0 && !mg.roundDone) {
                    const doneInRound = mg.qIdx + (mg.selectedOpt !== null ? 1 : 0);
                    if (doneInRound > 0) {
                      return `继续冲刺 (本轮 ${doneInRound}/${mg.roundQuestionIds.length})`;
                    }
                  }
                  return '开始冲刺';
                })()} <ChevronRight size={16} />
              </button>
            </div>

            {/* 8. Glossary Knowledge Base Daily Review (单词表每日必做复习) */}
            <div className="game-card border-purple" style={{ position: 'relative', paddingRight: '90px' }}>
              {renderModuleBadge('glossary_review')}
              <img 
                src="/athena.png" 
                alt="Athena" 
                className="game-character-img"
              />
              <h3 className="game-title" style={{ marginBottom: '2px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                单词表每日复习
                <span style={{
                  fontSize: '9.5px',
                  fontWeight: 800,
                  background: '#9333EA',
                  color: '#FFFFFF',
                  padding: '2px 6px',
                  borderRadius: '4px',
                  textTransform: 'uppercase'
                }}>每日必做</span>
              </h3>
              <div style={{ fontSize: '11px', color: '#9333EA', fontWeight: 700, marginBottom: '8px' }}>
                ΕΠΑΝΑΛΗΨΗ ΛΕΞΙΛΟΓΙΟΥ (A1 & A2)
              </div>
              <p className="game-description" style={{ marginBottom: '16px' }}>
                专属 A1/A2 单词表知识库每日复习。中译希填空，涵盖当日新学词与艾宾浩斯抗遗忘记忆曲线到期词。
                <span style={{ display: 'block', fontSize: '12px', color: '#86868B', marginTop: '4px' }}>
                  Ημερήσια επανάληψη λεξιλογίου από τη βάση γνώσεων με καμπύλη λήθης.
                </span>
              </p>
              <div style={{ fontSize: '13px', color: '#1D1D1F', marginBottom: '16px', fontWeight: 650 }}>
                题量：40 道词汇填空题 (智能记忆排期)
              </div>
              {renderCoreModuleButton('glossary_review', '开始复习', {
                background: 'linear-gradient(135deg, #9333EA 0%, #7E22CE 100%)',
                borderColor: '#7E22CE',
              })}
            </div>

            {/* 9. Daily Grammar & Communicative Drills (v2.0 单元语法与情景特训) */}
            <div className="game-card border-blue" style={{ position: 'relative', paddingRight: '90px' }}>
              {renderModuleBadge('grammar_drill')}
              <img 
                src="/poseidon.png" 
                alt="Poseidon" 
                className="game-character-img"
              />
              <h3 className="game-title" style={{ marginBottom: '2px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                单元语法与情景特训
                <span style={{
                  fontSize: '9.5px',
                  fontWeight: 850,
                  background: 'linear-gradient(135deg, #0071E3 0%, #00C7BE 100%)',
                  color: '#FFFFFF',
                  padding: '2px 6px',
                  borderRadius: '4px',
                  textTransform: 'uppercase'
                }}>v2.0 核心突破</span>
              </h3>
              <div style={{ fontSize: '11px', color: '#0071E3', fontWeight: 700, marginBottom: '8px' }}>
                ΓΡΑΜΜΑΤΙΚΗ & ΕΠΙΚΟΙΝΩΝΙΑ
              </div>
              <p className="game-description" style={{ marginBottom: '16px' }}>
                针对 A1/A2 各单元核心动词变位、名词变格、常用从句与生活情境对话进行专项突破，特别是针对低生词高语法单元的黄金句型实战演练！
                <span style={{ display: 'block', fontSize: '12px', color: '#86868B', marginTop: '4px' }}>
                  Ειδικές ασκήσεις γραμματικής, κλίσης ρημάτων/ουσιαστικών και καθημερινής επικοινωνίας.
                </span>
              </p>
              <div style={{ fontSize: '13px', color: '#1D1D1F', marginBottom: '16px', fontWeight: 650 }}>
                题量：{grammarDrillPool.length} 道多维核心能力特训题
              </div>
              {renderCoreModuleButton('grammar_drill', '开始特训', {
                background: 'linear-gradient(135deg, #0071E3 0%, #00C7BE 100%)',
                borderColor: '#0071E3',
              })}
            </div>
          </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="app-container">
      {/* Navigation Header */}
      <nav className="navbar">
        <div className="navbar-container">
          <div className="navbar-left" style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            {activeModule !== 'dashboard' && (
              <button onClick={() => setActiveModule('dashboard')} className="btn-back">
                <ChevronLeft size={16} /> 
                <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                  <span>返回控制台</span>
                  <span style={{ fontSize: '10px', color: '#86868B', fontWeight: 500 }}>Επιστροφή</span>
                </span>
              </button>
            )}
            <span className="navbar-brand">Leon Greek Coach</span>
            {(() => {
              let dotColor = '#007AFF';
              let statusText = '连接中';
              if (dbStatus === 'connected-server') {
                dotColor = '#34C759';
                statusText = '已同步';
              } else if (dbStatus === 'connected-cache') {
                dotColor = '#FF9500';
                statusText = '本地模式';
              } else if (dbStatus === 'error') {
                dotColor = '#FF3B30';
                statusText = '离线/未同步';
              }
              return (
                <div 
                  style={ {
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '11px',
                    fontWeight: 600,
                    color: '#86868B',
                    background: 'rgba(0,0,0,0.03)',
                    padding: '4px 8px',
                    borderRadius: '8px',
                    marginLeft: '8px',
                    border: '1px solid rgba(0,0,0,0.03)'
                  } }
                  title={ dbStatus === 'error' ? '云端数据库未启用，数据保存在此电脑本地' : '学习进度实时云端同步状态' }
                >
                  <span 
                    style={ {
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      background: dotColor,
                      display: 'inline-block'
                    } } 
                  />
                  <span>{statusText}</span>
                </div>
              );
            })()}
          </div>

          <div className="navbar-right">
            <div className="navbar-stats-row">
              <span className="score-label">
                <span>学习总积分</span>
                <span className="score-label-gr">Συνολικοί Πόντοι</span>
              </span>
              <div className="score-badge">
                <Trophy size={13} />
                <span>{score} XP</span>
              </div>
              {(() => {
                const currentLevel = getLevelInfo(score);
                return (
                  <div className="level-badge" style={{
                    background: currentLevel.gradient,
                    boxShadow: `0 4px 10px ${currentLevel.glowColor}`
                  }}>
                    <span>{currentLevel.icon}</span>
                    <span>{currentLevel.name}</span>
                  </div>
                );
              })()}
            </div>
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
              <button 
                onClick={() => setShowRulesModal(true)} 
                className="rules-button"
                style={{ margin: 0 }}
              >
                积分规则 & 升级进度 | Κανόνες & Πρόοδος
              </button>
              <button 
                onClick={() => window.location.href = '/admin'} 
                className="rules-button"
                style={{ 
                  margin: 0, 
                  background: 'rgba(255, 149, 0, 0.08)', 
                  color: '#FF9500', 
                  border: '1px solid rgba(255, 149, 0, 0.2)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontWeight: 600
                }}
              >
                <Settings size={13} />
                <span>家长通道 | Γονείς</span>
              </button>
            </div>
          </div>
        </div>
      </nav>

      {/* 网站已更新、这一页还是旧的: 做题中途不打断, 只提示一句; 回首页会自动换新 */}
      {pendingBuild && activeModule !== 'dashboard' && (
        <div style={{ background: '#FFF4E5', color: '#8A4B00', fontSize: '13px', padding: '8px 16px',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <span>🔄 网站刚更新了。做完这题点「返回控制台」，会自动换成新版。</span>
          <button onClick={() => reloadForUpdate(pendingBuild)}
                  style={{ border: '1px solid #E0A458', background: '#fff', color: '#8A4B00', borderRadius: '6px',
                           padding: '2px 10px', fontSize: '12px', cursor: 'pointer' }}>
            现在更新
          </button>
        </div>
      )}

      {/* Main Container */}
      <main
        className="main-content"
        data-timer-guard-zone={activeModule !== 'dashboard' ? 'practice' : undefined}
        data-timer-guard-target={activeModule !== 'dashboard' ? 'block:block_web' : undefined}
      >
        {activeModule === 'dashboard' && renderDashboard()}

        {/* 1. Card Matching Module */}
        {activeModule === 'matching' && (
          <div className="game-module animate-fade-in" style={{ maxWidth: '800px' }}>
            <h2 className="module-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span>单词连连看对对碰</span>
              <span style={{ fontSize: '15px', color: '#86868B', fontWeight: 600 }}>当前进度: 组 {matchingRound + 1} / {matchingTotalRounds} (总共 {matchingPool.length} 词)</span>
            </h2>
            <div style={{ textAlign: 'right', fontSize: '11px', color: '#86868B', fontWeight: 700, textTransform: 'uppercase', marginBottom: '24px', marginRight: '4px' }}>
              Πρόοδος: Γύρος {matchingRound + 1} / {matchingTotalRounds} ({matchingPool.length} λέξεις συνολικά)
            </div>
            <div className="game-container-card" style={{ padding: '32px' }}>
              <div className="matching-game-grid">
                {/* Greek Cards */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <h4 style={{ fontWeight: 'bold', color: '#1D1D1F', marginBottom: '2px' }}>希腊语</h4>
                  <div style={{ fontSize: '11.5px', color: '#86868B', fontWeight: 700, marginBottom: '8px', textTransform: 'uppercase' }}>Ελληνικά</div>
                  {matchingGreek.map((word) => {
                    const isMatched = matchedIds.includes(word.id);
                    const isSelected = selectedGreekId === word.id;
                    return (
                      <button
                        key={`g-${word.id}`}
                        disabled={isMatched}
                        onClick={() => handleSelectCard('greek', word.id)}
                        style={{
                          padding: '16px',
                          borderRadius: '12px',
                          border: isSelected ? '2px solid #0071E3' : '1px solid rgba(0,0,0,0.1)',
                          background: isMatched ? '#E5E5EA' : isSelected ? 'rgba(0,113,227,0.06)' : '#FFFFFF',
                          color: isMatched ? '#86868B' : '#1D1D1F',
                          fontWeight: 'bold',
                          cursor: isMatched ? 'default' : 'pointer',
                          transition: 'all 0.2s',
                          opacity: isMatched ? 0.5 : 1
                        }}
                      >
                        {word.word_greek}
                      </button>
                    );
                  })}
                </div>

                {/* Chinese Cards */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <h4 style={{ fontWeight: 'bold', color: '#1D1D1F', marginBottom: '2px' }}>中文释义</h4>
                  <div style={{ fontSize: '11.5px', color: '#86868B', fontWeight: 700, marginBottom: '8px', textTransform: 'uppercase' }}>Κινεζικά</div>
                  {matchingChinese.map((word) => {
                    const isMatched = matchedIds.includes(word.id);
                    const isSelected = selectedChineseId === word.id;
                    return (
                      <button
                        key={`c-${word.id}`}
                        disabled={isMatched}
                        onClick={() => handleSelectCard('chinese', word.id)}
                        style={{
                          padding: '16px',
                          borderRadius: '12px',
                          border: isSelected ? '2px solid #0071E3' : '1px solid rgba(0,0,0,0.1)',
                          background: isMatched ? '#E5E5EA' : isSelected ? 'rgba(0,113,227,0.06)' : '#FFFFFF',
                          color: isMatched ? '#86868B' : '#1D1D1F',
                          fontWeight: 'bold',
                          cursor: isMatched ? 'default' : 'pointer',
                          transition: 'all 0.2s',
                          opacity: isMatched ? 0.5 : 1
                        }}
                      >
                        {word.word_chinese}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Action Toolbar */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '24px', flexWrap: 'wrap', gap: '12px' }}>
                <button
                  type="button"
                  onClick={() => {
                    const firstWord = matchingPool[0];
                    if (firstWord) {
                      handleReportFeedback(
                        firstWord.id,
                        firstWord.word_greek,
                        firstWord.word_chinese,
                        `连连看第 ${matchingRound + 1} 组报错`
                      );
                    }
                  }}
                  className="btn-premium"
                  style={{
                    background: 'rgba(255,149,0,0.08)',
                    borderColor: 'rgba(255,149,0,0.3)',
                    color: '#D97706',
                    padding: '8px 16px',
                    fontSize: '13px',
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  🚩 一键报错 / 纠错
                </button>

                <button
                  type="button"
                  onClick={handleSkipMatching}
                  className="btn-premium"
                  style={{
                    background: '#F5F5F7',
                    borderColor: 'rgba(0,0,0,0.12)',
                    color: '#515154',
                    padding: '10px 20px',
                    fontSize: '14px',
                    fontWeight: 700
                  }}
                >
                  ⏭️ 跳过本组 (进入下一组 →)
                </button>
              </div>

              {/* Matching Mistakes Hint Box */}
              {Object.keys(matchErrors).some(id => matchErrors[parseInt(id)] >= 2) && (
                <div style={{ marginTop: '24px', padding: '16px', background: '#FFF2E8', border: '1px solid #FFD591', borderRadius: '16px', textAlign: 'left' }}>
                  <h5 style={{ margin: '0 0 8px 0', color: '#D4380D', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '14px' }}>
                    <span>💡 连连看智能提示 / Συμβουλή:</span>
                  </h5>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {Object.keys(matchErrors).map(idStr => {
                      const id = parseInt(idStr);
                      if (matchErrors[id] < 2) return null;
                      const word = matchingPool.find(w => w.id === id);
                      if (!word) return null;
                      return (
                        <div key={id} style={{ fontSize: '13px', color: '#1D1D1F', borderBottom: '1px dashed rgba(0,0,0,0.06)', paddingBottom: '6px' }}>
                          <strong style={{ color: '#0071E3' }}>{word.word_greek}</strong>
                          {word.pronunciation && <span style={{ color: '#86868B', marginLeft: '6px' }}>(/{word.pronunciation}/)</span>}
                          {" = "}{word.word_chinese}
                          <div style={{ color: '#D4380D', fontSize: '12.5px', marginTop: '4px', fontStyle: 'italic', whiteSpace: 'pre-wrap' }}>
                            {getDynamicTip(word)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 2. Spelling Bee Module — 方案 A：词性/单复数前置 + 整词自由输入核对 + 同义词/语义兜底 */}
        {activeModule === 'spelling' && currentSpellingWord && (() => {
          const grammarBadge = inferGreekGrammarBadge(currentSpellingWord);
          const primaryLen = getCleanSpellingWord(currentSpellingWord.word_greek || '').length;
          const targetWords = getSpellingTargetsForWord(currentSpellingWord);
          const multiTargetCount = new Set([...targetWords.primaryTargets, ...targetWords.synonymTargets]).size;
          return (
          <div className="game-module animate-fade-in" style={{ maxWidth: '640px' }}>
            <h2 className="module-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span>拼字大作战</span>
              <span style={{ fontSize: '15px', color: '#86868B', fontWeight: 600 }}>当前进度: {spellingIndex + 1} / {spellingPool.length}</span>
            </h2>
            <div style={{ textAlign: 'right', fontSize: '11px', color: '#86868B', fontWeight: 700, textTransform: 'uppercase', marginBottom: '20px', marginRight: '4px' }}>
              Πρόοδος: {spellingIndex + 1} / {spellingPool.length}
            </div>
            <div className="game-container-card" style={{ padding: '28px 24px', textAlign: 'center' }}>
              <div style={{ fontSize: '26px', fontWeight: 'bold', color: '#FF9500', marginBottom: '10px' }}>
                {currentSpellingWord.word_chinese}
              </div>

              {/* 前置词性/单复数与词长标签：消除「一中对多希 / 单复数」歧义，且绝不泄露拼写 */}
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '8px', marginBottom: '10px' }}>
                {grammarBadge && (
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', gap: '4px',
                    padding: '4px 12px', borderRadius: '999px',
                    background: '#F3EEFF', color: '#5B21B6', border: '1px solid #DDD6FE',
                    fontSize: '13px', fontWeight: 700
                  }}>
                    🏷️ {grammarBadge.label}
                  </span>
                )}
                {primaryLen > 0 && (
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', gap: '4px',
                    padding: '4px 12px', borderRadius: '999px',
                    background: '#EDF5FF', color: '#005BB5', border: '1px solid #BFDBFE',
                    fontSize: '13px', fontWeight: 700
                  }}>
                    🔤 本题原词：{primaryLen} 个字母
                  </span>
                )}
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: '4px',
                  padding: '4px 12px', borderRadius: '999px',
                  background: '#ECFEFF', color: '#0E7490', border: '1px solid #A5F3FC',
                  fontSize: '12.5px', fontWeight: 700
                }}>
                  ✨ {multiTargetCount > 1 ? `已内置 ${multiTargetCount} 种写法 · 也识别其他正确同义词` : '自由拼写 · 拼对的同义词/单复数也能识别'}
                </span>
              </div>

              <div style={{ color: '#6E6E73', fontSize: '13px', marginBottom: '6px', fontWeight: 600 }}>
                可点下方字母块，也可直接用键盘打完整单词后再点「核对拼写」
              </div>
              <div style={{ color: '#86868B', fontSize: '11.5px', marginBottom: '20px', textTransform: 'uppercase' }}>
                Γράψτε την αντίστοιχη ελληνική λέξη
              </div>

              {/* Whole-word Free Input Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (isCurrentSpellingCompleted) {
                    nextSpelling();
                  } else {
                    void handleCheckSpelling();
                  }
                }}
                style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', marginBottom: '22px' }}
              >
                <label htmlFor="spelling-word-input" className="visually-hidden">
                  拼写对应的希腊语单词
                </label>
                <input
                  id="spelling-word-input"
                  ref={spellingInputRef}
                  type="text"
                  name="spelling_greek_word"
                  lang="el"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  enterKeyHint="done"
                  disabled={isCurrentSpellingCompleted || spellingChecking}
                  value={spellText}
                  onChange={(e) => {
                    setSpellText(e.target.value);
                    setSpellingFeedback(prev => (prev?.kind === 'wrong_spelling' || prev?.kind === 'info' ? null : prev));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && e.nativeEvent.isComposing) {
                      e.preventDefault();
                    }
                  }}
                  placeholder="点字母块，或直接用键盘打完整单词…"
                  className={`spelling-word-input${isCurrentSpellingCompleted ? ' is-correct' : spellingWrongFlash || spellingFeedback?.kind === 'wrong_spelling' ? ' is-wrong' : ''}`}
                />

                {!isCurrentSpellingCompleted && (
                  <button
                    type="submit"
                    disabled={spellingChecking}
                    className="btn-premium btn-blue-filled"
                    style={{ width: 'auto', minWidth: '190px', minHeight: '48px', padding: '10px 26px', fontSize: '15px', fontWeight: 700 }}
                  >
                    {spellingChecking ? '⏳ 正在语义核对…' : '✅ 核对拼写 / Έλεγχος'}
                  </button>
                )}
              </form>

              {/* Status & Letter Diagnostic Feedback */}
              <div role="status" aria-live="polite">
                {isCurrentSpellingCompleted && (
                  <div style={{
                    margin: '0 auto 22px', padding: '14px 16px', maxWidth: '480px',
                    borderRadius: '14px', background: '#E9F9EE', border: '1px solid #A7E5B9',
                    color: '#166534', textAlign: 'center'
                  }}>
                    <div style={{ fontSize: '14.5px', fontWeight: 700, marginBottom: '6px' }}>
                      ✅ {spellingFeedback?.text || '拼写完全正确！'}
                    </div>
                    <div style={{ fontSize: '21px', fontWeight: 800, color: '#15803D', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      {spellingFeedback?.kind === 'synonym_pass' && (
                        <span style={{ fontSize: '13px', fontWeight: 600, color: '#166534' }}>本题词卡原词：</span>
                      )}
                      <span>{currentSpellingWord.word_greek}</span>
                      <button
                        type="button"
                        onClick={() => speakGreek(currentSpellingWord.word_greek)}
                        style={{ background: '#FFFFFF', border: '1px solid #BBF7D0', borderRadius: '999px', cursor: 'pointer', color: '#0071E3', display: 'inline-flex', alignItems: 'center', padding: '6px 10px', gap: '4px', fontSize: '13px', fontWeight: 700 }}
                        title="播放读音"
                      >
                        <Volume2 size={18} /> 听读音
                      </button>
                    </div>
                  </div>
                )}

                {!isCurrentSpellingCompleted && spellingFeedback?.kind === 'wrong_spelling' && (
                  <div style={{
                    margin: '0 auto 20px', padding: '14px 16px', maxWidth: '480px',
                    borderRadius: '14px', background: '#FFF5F5', border: '1px solid #FECACA',
                    color: '#991B1B', textAlign: 'center'
                  }}>
                    {spellingFeedback.letterFeedback && spellingFeedback.letterFeedback.length > 0 && (
                      <>
                        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '6px', marginBottom: '8px' }}>
                          {spellingFeedback.letterFeedback.map((cell, idx) => (
                            <span key={idx} className={`spelling-letter-cell ${cell.status}`}>
                              {cell.char}
                            </span>
                          ))}
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#6E6E73', marginBottom: '6px' }}>
                          绿色 = 字母和位置都对 · 黄色 = 词里有但位置不对 · 红色 = 这里写错了
                        </div>
                      </>
                    )}
                    <div style={{ fontSize: '13.5px', fontWeight: 700, lineHeight: 1.5 }}>
                      {spellingFeedback.text}
                    </div>
                  </div>
                )}

                {!isCurrentSpellingCompleted && (spellingFeedback?.kind === 'info' || spellingFeedback?.kind === 'ai_offline') && (
                  <div style={{
                    margin: '0 auto 18px', padding: '10px 14px', maxWidth: '460px',
                    borderRadius: '12px', background: '#FFFBEB', border: '1px solid #FDE68A',
                    color: '#92400E', fontSize: '13px', fontWeight: 600
                  }}>
                    {spellingFeedback.text}
                  </div>
                )}
              </div>

              {/* Letter Buttons (点击字母块拼接，也可用键盘自由打其他同义词) */}
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '10px', marginBottom: '26px' }}>
                {scrambledLetters.map((letter, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={isCurrentSpellingCompleted || spellingChecking}
                    onClick={() => handleLetterClick(letter, idx)}
                    style={{
                      width: '48px',
                      height: '48px',
                      borderRadius: '12px',
                      border: '1px solid rgba(0,0,0,0.12)',
                      background: isCurrentSpellingCompleted ? '#F5F5F7' : '#FFFFFF',
                      fontSize: '19px',
                      fontWeight: 'bold',
                      cursor: isCurrentSpellingCompleted ? 'default' : 'pointer',
                      opacity: isCurrentSpellingCompleted ? 0.55 : 1,
                      boxShadow: '0 2px 4px rgba(0,0,0,0.03)'
                    }}
                  >
                    {letter}
                  </button>
                ))}
              </div>

              <div style={{ display: 'flex', justifyContent: 'center', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                {!isCurrentSpellingCompleted && (
                  <>
                    <button
                      type="button"
                      onClick={handleSpellingBackspace}
                      disabled={!spellText || spellingChecking}
                      className="btn-premium"
                      style={{ width: 'auto', minHeight: '44px', padding: '10px 14px', border: '1px solid rgba(0,0,0,0.15)', background: '#FFFFFF', color: '#1D1D1F', fontWeight: 650, opacity: !spellText ? 0.5 : 1 }}
                    >
                      ⌫ 退格
                    </button>
                    <button
                      type="button"
                      onClick={resetSpell}
                      disabled={!spellText || spellingChecking}
                      className="btn-premium"
                      style={{ width: 'auto', minHeight: '44px', padding: '10px 16px', border: '1px solid rgba(0,0,0,0.15)', background: '#FFFFFF', color: '#86868B', fontWeight: 650, opacity: !spellText ? 0.5 : 1 }}
                    >
                      重置 / Επαναφορά
                    </button>
                  </>
                )}
                  {(() => {
                    // 拼写是自己敲单词的开放题 -> 要错满 3 次, 还要在这道题上待够 3 秒
                    const gate = hintGate(spellingMistakes, OPEN_TRY_NEED);
                    const tried = gate.unlocked || isCurrentSpellingCompleted;
                    const lockLabel = gateLabel(gate, '提示');
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          if (!tried) return;
                          if (showTip) setShowTip(false); else openHint(spellingMistakes, setShowTip);
                        }}
                        disabled={!tried}
                        className="btn-premium"
                        title={tried ? '' : lockLabel}
                        style={{ width: 'auto', minHeight: '44px', padding: '10px 16px', border: `1px solid ${tried ? '#FF9500' : '#D2D2D7'}`,
                                 background: !tried ? '#F5F5F7' : (showTip ? 'rgba(255,149,0,0.12)' : 'rgba(255,149,0,0.05)'),
                                 color: tried ? '#FF9500' : '#AEAEB2', fontWeight: 700,
                                 cursor: tried ? 'pointer' : 'not-allowed' }}
                      >
                        {!tried ? lockLabel : (showTip ? '收起提示 / Απόκρυψη' : '💡 查看提示 / Συμβουλή')}
                      </button>
                    );
                  })()}
                <button
                  type="button"
                  onClick={() => handleReportFeedback(
                    currentSpellingWord.id,
                    currentSpellingWord.word_greek,
                    currentSpellingWord.word_chinese,
                    spellText.trim() || '(学生一键报错)'
                  )}
                  disabled={isFeedbackSubmitted(currentSpellingWord?.id)}
                  className="btn-premium"
                  style={{
                    width: 'auto',
                    minHeight: '44px',
                    padding: '10px 16px',
                    border: '1px solid #FF9500',
                    background: isFeedbackSubmitted(currentSpellingWord?.id) ? 'rgba(0,0,0,0.05)' : 'rgba(255,149,0,0.08)',
                    color: isFeedbackSubmitted(currentSpellingWord?.id) ? '#86868B' : '#FF9500',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontWeight: 700
                  }}
                >
                  🚩 {isFeedbackSubmitted(currentSpellingWord?.id) ? '已上报' : '一键报错'}
                </button>
                <button
                  type="button"
                  onClick={handleSkipSpelling}
                  className="btn-premium"
                  style={{ width: 'auto', minHeight: '44px', padding: '10px 16px', background: '#F5F5F7', border: '1px solid rgba(0,0,0,0.12)', color: '#515154', fontWeight: 700 }}
                  title="跳过就不算做完：这个模块今天拿不到绿对勾，首页会挂一个红圈，得回来把它补上"
                >
                  ⏭️ 跳过此题
                </button>
                {isCurrentSpellingCompleted && (
                  <button type="button" data-primary-action onClick={() => nextSpelling()} className="btn-premium btn-blue-filled" style={{ width: 'auto', minHeight: '46px', padding: '10px 24px', fontWeight: 700 }}>
                    {spellingIndex === spellingPool.length - 1 ? '完成拼写 / Ολοκλήρωση' : '下一个 / Επόμενο →'}
                  </button>
                )}
              </div>

              {/* Spelling Game Hint Box */}
              {(spellingMistakes >= 2 || showTip) && (
                <div style={{ marginTop: '24px', padding: '16px', background: '#FFF2E8', border: '1px solid #FFD591', borderRadius: '16px', textAlign: 'left' }}>
                  <h5 style={{ margin: '0 0 8px 0', color: '#D4380D', fontWeight: 'bold', fontSize: '14px' }}>💡 拼字大作战提示 / Συμβουλή:</h5>
                  {renderHintWithAnswer(
                    getGuidingHint(currentSpellingWord, 'greek'),
                    getAnswerReveal(currentSpellingWord, 'greek'),
                    showAnswer || isCurrentSpellingCompleted,
                    () => {
                      setShowAnswer(true);
                      markQuestionFirstTryFailed('spelling', currentSpellingWord?.id);
                    },
                    answerGate(spellingMistakes, OPEN_TRY_NEED)
                  )}
                  <button
                    type="button"
                    onClick={() => handleReportFeedback(
                      currentSpellingWord.id,
                      currentSpellingWord.word_greek,
                      currentSpellingWord.word_chinese,
                      spellText.trim()
                    )}
                    disabled={isFeedbackSubmitted(currentSpellingWord?.id)}
                    className="btn-premium"
                    style={{
                      marginTop: '12px',
                      padding: '6px 12px',
                      fontSize: '13px',
                      width: 'auto',
                      border: '1px solid #FF9500',
                      background: isFeedbackSubmitted(currentSpellingWord?.id) ? 'rgba(0,0,0,0.05)' : 'rgba(255,149,0,0.08)',
                      color: isFeedbackSubmitted(currentSpellingWord?.id) ? '#86868B' : '#FF9500',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px'
                    }}
                  >
                    <span>💡 {isFeedbackSubmitted(currentSpellingWord?.id) ? '反馈已提交' : '一键反馈 / 题目报错'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
          );
        })()}

        {/* 3. MCQ Quiz Module */}
        {activeModule === 'quiz' && currentQuizWord && (
          <div className="game-module animate-fade-in" style={{ maxWidth: '600px' }}>
            <h2 className="module-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span>智能选择题</span>
              <span style={{ fontSize: '15px', color: '#86868B', fontWeight: 600 }}>当前进度: {quizIndex + 1} / {quizPool.length}</span>
            </h2>
            <div style={{ textAlign: 'right', fontSize: '11px', color: '#86868B', fontWeight: 700, textTransform: 'uppercase', marginBottom: '24px', marginRight: '4px' }}>
              Πρόοδος: {quizIndex + 1} / {quizPool.length}
            </div>
            <div className="game-container-card" style={{ padding: '32px' }}>
              <div style={{ textAlign: 'center', marginBottom: '32px' }}>
                <span style={{ fontSize: '14px', color: '#86868B', fontWeight: 'bold' }}>
                  {((currentQuizWord as any).isCloze || (currentQuizWord as any).isGrammar) ? '选择正确的希腊语形式填空' : '选择对应的中文释义'}
                </span>
                <div style={{ fontSize: '11px', color: '#86868B', fontWeight: 700, textTransform: 'uppercase', marginTop: '2px' }}>
                  {((currentQuizWord as any).isCloze || (currentQuizWord as any).isGrammar) ? 'Επιλέξτε τον σωστό τύπο' : 'Επιλέξτε την αντίστοιχη κινεζική μετάφραση'}
                </div>
                {/* 填空题/语法题的题面是一整句, 36px 会撑爆手机屏, 降到 22px 并允许折行 */}
                <h3 style={{ fontSize: ((currentQuizWord as any).isCloze || (currentQuizWord as any).isGrammar) ? '22px' : '36px', lineHeight: '1.5', fontWeight: 800, color: '#0071E3', marginTop: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  {/* 语法题的题面自带换行和中文注释, 按原样折行显示(和语法特训模块一致) */}
                  <span style={{ whiteSpace: 'pre-line' }}>{currentQuizWord.word_greek}</span>
                  <button 
                    onClick={() => speakGreek(
                      ((currentQuizWord as any).isCloze || (currentQuizWord as any).isGrammar)
                        ? removeBracketContents(currentQuizWord.word_greek).replace(/\*\*/g, '')  // 别把中文注释也念出来
                        : currentQuizWord.word_greek
                    )}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#0071E3', display: 'inline-flex', alignItems: 'center', padding: '4px' }}
                    title="播放读音"
                  >
                    <Volume2 size={24} />
                  </button>
                </h3>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '32px' }}>
                {quizOptions.map((opt, i) => {
                  const isSelected = selectedOption === opt;
                  const isCorrect = opt === currentQuizWord.word_chinese;
                  const isWrongTried = !answerChecked && wrongOptionsSelected.includes(opt);
                  
                  let cardBg = '#FFFFFF';
                  let cardBorder = '1px solid rgba(0,0,0,0.1)';
                  
                  if (answerChecked) {
                    if (isCorrect) {
                      cardBg = 'rgba(52,199,89,0.08)';
                      cardBorder = '2px solid #34C759';
                    } else if (isSelected) {
                      cardBg = 'rgba(255,59,48,0.08)';
                      cardBorder = '2px solid #FF3B30';
                    }
                  } else if (isWrongTried) {
                    cardBg = 'rgba(255,59,48,0.06)';
                    cardBorder = '2px solid #FF3B30';
                  } else if (isSelected) {
                    cardBorder = '2px solid #0071E3';
                    cardBg = 'rgba(0,113,227,0.04)';
                  }

                  return (
                    <button
                      key={i}
                      disabled={answerChecked}
                      onClick={() => handleSelectOption(opt)}
                      style={{
                        padding: '16px 20px',
                        borderRadius: '14px',
                        border: cardBorder,
                        background: cardBg,
                        textAlign: 'left',
                        fontSize: '16px',
                        fontWeight: '600',
                        color: isWrongTried ? '#D4380D' : '#1D1D1F',
                        cursor: answerChecked ? 'default' : 'pointer',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        transition: 'all 0.2s'
                      }}
                    >
                      <span>{opt}</span>
                      {answerChecked && isCorrect && <Check size={18} style={{ color: '#34C759' }} />}
                      {((answerChecked && isSelected && !isCorrect) || isWrongTried) && <X size={18} style={{ color: '#FF3B30' }} />}
                    </button>
                  );
                })}
              </div>

              <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
                {!answerChecked ? (
                  <>
                    {(() => {
                      // 选了任意一个选项(哪怕选错)就算试过, 才给看提示
                      // 选择题错不满 3 次(选项就那么几个) -> 改成「把一半错选项点一遍」+ 3 秒
                      const gate = hintGate(quizMistakes, Math.max(1, Math.ceil((quizOptions.length - 1) / 2)));
                      const tried = gate.unlocked || answerChecked;
                      const lockLabel = gateLabel(gate, '提示');
                      return (
                        <button
                          onClick={() => {
                          if (!tried) return;
                          // 点开提示的这一刻要记下来: 「看答案」的 3 秒从这里才开始数
                          if (showTip) setShowTip(false); else openHint(quizMistakes, setShowTip);
                        }}
                          disabled={!tried}
                          className="btn-premium"
                          title={tried ? '' : lockLabel}
                          style={{ width: 'auto', padding: '12px 18px',
                                   border: `1px solid ${tried ? '#FF9500' : '#D2D2D7'}`,
                                   background: !tried ? '#F5F5F7' : (showTip ? 'rgba(255,149,0,0.12)' : 'rgba(255,149,0,0.05)'),
                                   color: tried ? '#FF9500' : '#AEAEB2', fontWeight: 700,
                                   cursor: tried ? 'pointer' : 'not-allowed' }}
                        >
                          {!tried ? lockLabel : (showTip ? '收起提示 / Απόκρυψη' : '💡 查看提示 / Συμβουλή')}
                        </button>
                      );
                    })()}
                    <button
                      type="button"
                      onClick={() => handleReportFeedback(
                        currentQuizWord.id,
                        currentQuizWord.word_greek,
                        currentQuizWord.word_chinese,
                        selectedOption || '(学生一键报错)'
                      )}
                      disabled={isFeedbackSubmitted(currentQuizWord?.id)}
                      className="btn-premium"
                      style={{
                        width: 'auto',
                        padding: '12px 18px',
                        border: '1px solid #FF9500',
                        background: isFeedbackSubmitted(currentQuizWord?.id) ? 'rgba(0,0,0,0.05)' : 'rgba(255,149,0,0.08)',
                        color: isFeedbackSubmitted(currentQuizWord?.id) ? '#86868B' : '#FF9500',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontWeight: 700
                      }}
                    >
                      🚩 {isFeedbackSubmitted(currentQuizWord?.id) ? '已上报' : '一键报错'}
                    </button>
                    <button 
                      onClick={handleSkipQuiz} 
                      className="btn-premium" 
                      style={{ width: 'auto', padding: '12px 18px', background: '#F5F5F7', border: '1px solid rgba(0,0,0,0.12)', color: '#515154', fontWeight: 700 }}
                      title="跳过就不算做完：这个模块今天拿不到绿对勾，首页会挂一个红圈，得回来把它补上"
                    >
                      ⏭️ 跳过此题
                    </button>
                    <button 
                      disabled={!selectedOption} 
                      onClick={checkQuizAnswer} 
                      data-primary-action
                      className="btn-premium btn-blue-filled"
                      style={{ width: 'auto', padding: '12px 32px', opacity: selectedOption ? 1 : 0.5, fontWeight: 700 }}
                    >
                      检查答案 / Έλεγχος
                    </button>
                  </>
                ) : (
                  <button data-primary-action onClick={() => nextQuiz()} className="btn-premium btn-blue-filled" style={{ width: 'auto', padding: '12px 40px', fontWeight: 700 }}>
                    {quizIndex === quizPool.length - 1 ? '完成测试 / Ολοκλήρωση' : '下一题 / Επόμενο →'}
                  </button>
                )}
              </div>

              {/* Quiz Game Hint Box */}
              {(quizMistakes >= 2 || showTip || answerChecked) && (
                <div style={{ marginTop: '24px', padding: '16px', background: '#FFF2E8', border: '1px solid #FFD591', borderRadius: '16px', textAlign: 'left' }}>
                  <h5 style={{ margin: '0 0 8px 0', color: '#D4380D', fontWeight: 'bold', fontSize: '14px' }}>💡 选择题智能提示 / Συμβουλή:</h5>
                  {renderHintWithAnswer(
                    getGuidingHint(currentQuizWord, 'chinese'),
                    getAnswerReveal(currentQuizWord, 'chinese'),
                    showAnswer || answerChecked,
                    () => {
                      setShowAnswer(true);
                      markQuestionFirstTryFailed('quiz', currentQuizWord?.id);
                    },
                    answerGate(quizMistakes, 0)
                  )}
                  <button
                    onClick={() => handleReportFeedback(
                      currentQuizWord.id,
                      currentQuizWord.word_greek,
                      currentQuizWord.word_chinese,
                      selectedOption || ''
                    )}
                    disabled={isFeedbackSubmitted(currentQuizWord?.id)}
                    className="btn-premium"
                    style={{
                      marginTop: '12px',
                      padding: '6px 12px',
                      fontSize: '13px',
                      width: 'auto',
                      border: '1px solid #FF9500',
                      background: isFeedbackSubmitted(currentQuizWord?.id) ? 'rgba(0,0,0,0.05)' : 'rgba(255,149,0,0.08)',
                      color: isFeedbackSubmitted(currentQuizWord?.id) ? '#86868B' : '#FF9500',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px'
                    }}
                  >
                    <span>💡 {isFeedbackSubmitted(currentQuizWord?.id) ? '反馈已提交' : '一键反馈 / 题目报错'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 4. 每日一篇阅读 */}
        {activeModule === 'daily_reading' && (
          <React.Suspense fallback={<p style={{ padding: 40, textAlign: 'center' }}>正在打开短文…</p>}>
            <DailyReadingModule
              today={getGreeceDateString()}
              state={dailyReadingState}
              onSave={(id, record) => {
                setDailyReadingState((prev) => ({ ...prev, [id]: record }));
                void saveSharedState({ daily_reading: { [id]: record } });
              }}
              onLog={(q, ok, ms, skipped) => logAnswer('reading', q, ok, false, { msOverride: ms, s: skipped })}
              onFlush={() => {
                if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
                saveTimerRef.current = null;
                void saveSharedState({ answer_log: answerLogRef.current });
              }}
              onWords={saveReadingWords}
              onReport={reportReadingQuestion}
              onComplete={() => { void finalizeModuleCompletion('daily_reading', { stayInModule: true }); }}
              onExit={() => setActiveModule('dashboard')}
            />
          </React.Suspense>
        )}

        {/* 4b. True/False Module（阅读库存用完时顶替） */}
        {activeModule === 'truefalse' && currentTfWord && (
          <div className="game-module animate-fade-in" style={{ maxWidth: '600px' }}>
            <h2 className="module-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span>判断对错</span>
              <span style={{ fontSize: '15px', color: '#86868B', fontWeight: 600 }}>当前进度: {tfIndex + 1} / {tfPool.length}</span>
            </h2>
            <div style={{ textAlign: 'right', fontSize: '11px', color: '#86868B', fontWeight: 700, textTransform: 'uppercase', marginBottom: '24px', marginRight: '4px' }}>
              Πρόοδος: {tfIndex + 1} / {tfPool.length}
            </div>
            <div className="game-container-card" style={{ padding: '40px 32px', textAlign: 'center' }}>
              <div style={{ marginBottom: '40px' }}>
                <span style={{ fontSize: '14px', color: '#86868B', fontWeight: 'bold' }}>
                  {currentTfWord.isExam 
                    ? '根据真题背景，判断该希腊语句子的叙述是否正确（正确=符合背景，错误=不符）' 
                    : '判断中文翻译是否与希腊语单词或句子匹配'}
                </span>
                <div style={{ fontSize: '11px', color: '#86868B', fontWeight: 700, textTransform: 'uppercase', marginTop: '2px', marginBottom: '24px' }}>
                  {currentTfWord.isExam 
                    ? 'Κρίνετε εάν η πρόταση είναι σωστή ή λάθος σύμφωνα με το κείμενο' 
                    : 'Κρίνετε εάν η κινεζική μετάφραση ταιριάζει με την ελληνική λέξη ή πρόταση'}
                </div>

                {currentTfWord.isExam && (currentTfWord as any).context && (
                  <div style={{
                    background: 'rgba(0,113,227,0.04)',
                    border: '1px solid rgba(0,113,227,0.12)',
                    borderRadius: '16px',
                    padding: '16px',
                    fontSize: '14.5px',
                    color: '#1D1D1F',
                    textAlign: 'left',
                    margin: '0 auto 24px auto',
                    maxWidth: '480px',
                    lineHeight: '1.6',
                    fontFamily: 'Inter, sans-serif'
                  }}>
                    <strong style={{ color: '#0071E3', display: 'block', marginBottom: '6px', fontSize: '15px' }}>📖 閱讀背景 / Κείμενο:</strong>
                    {(currentTfWord as any).context}
                  </div>
                )}
                
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', marginTop: '12px', marginBottom: '16px' }}>
                  <h3 style={{ 
                    fontSize: currentTfWord.type === 'sentence' ? '28px' : '44px', 
                    fontWeight: 800, 
                    color: '#0071E3', 
                    margin: 0,
                    fontFamily: 'Inter, sans-serif',
                    lineHeight: '1.4'
                  }}>
                    {currentTfWord.greek}
                  </h3>
                  <button 
                    onClick={() => speakGreek(currentTfWord.greek)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#0071E3', display: 'inline-flex', alignItems: 'center', padding: '4px' }}
                    title="播放读音"
                  >
                    <Volume2 size={currentTfWord.type === 'sentence' ? 22 : 26} />
                  </button>
                </div>
                
                {currentTfWord.type === 'word' && currentTfWord.pronunciation && (
                  <p style={{ fontSize: '15px', color: '#86868B', fontStyle: 'italic', margin: '0 0 24px 0' }}>
                    /{currentTfWord.pronunciation}/
                  </p>
                )}

                <div style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  background: currentTfWord.type === 'sentence' ? 'rgba(255,149,0,0.08)' : 'rgba(0,113,227,0.08)',
                  color: currentTfWord.type === 'sentence' ? '#FF9500' : '#0071E3',
                  padding: '4px 10px',
                  borderRadius: '6px',
                  display: 'inline-block',
                  marginBottom: '16px',
                  textTransform: 'uppercase'
                }}>
                  {currentTfWord.type === 'sentence' ? '句子 / Πρόταση' : '单词 / Λέξη'}
                </div>
                
                <div>
                  <div style={{
                    display: 'inline-block',
                    background: '#F5F5F7',
                    border: '1px solid rgba(0,0,0,0.06)',
                    padding: '16px 32px',
                    borderRadius: '16px',
                    fontSize: '20px',
                    fontWeight: 700,
                    color: '#1D1D1F',
                    marginTop: '4px',
                    lineHeight: '1.4'
                  }}>
                    {currentTfWord.isExam ? '叙述内容' : '中文翻译'}: {tfQuestionData.translation}
                  </div>
                </div>

                {currentTfWord.isExam && (showAnswer || tfChecked) && (
                  <div style={{ maxWidth: '480px', margin: '16px auto 0 auto' }}>
                    
                    <details style={{
                      marginTop: '12px',
                      textAlign: 'left',
                      background: '#FFF2E8',
                      border: '1px solid #FFD591',
                      borderRadius: '12px',
                      padding: '12px 14px',
                      cursor: 'pointer'
                    }}>
                      <summary style={{
                        fontWeight: 700,
                        color: '#D4380D',
                        fontSize: '13.5px',
                        outline: 'none',
                        userSelect: 'none'
                      }}>
                        📖 查看課文背景與線索 / Δείτε το κείμενο
                      </summary>
                      <div style={{
                        marginTop: '8px',
                        fontSize: '12.5px',
                        color: '#1D1D1F',
                        lineHeight: '1.5',
                        whiteSpace: 'pre-wrap',
                        cursor: 'text'
                      }}>
                        {currentTfWord.detailed_tip || '本題無背景線索提示。'}
                      </div>
                    </details>
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              {!tfChecked ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'center', gap: '20px' }}>
                    <button 
                      onClick={() => handleTfChoice(true)}
                      className="btn-premium"
                      style={{ 
                        flex: 1, 
                        padding: '16px', 
                        fontSize: '18px', 
                        fontWeight: 'bold', 
                        background: '#34C759', 
                        color: '#FFFFFF',
                        border: 'none',
                        borderRadius: '16px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexDirection: 'column',
                        gap: '2px',
                        boxShadow: '0 4px 12px rgba(52, 199, 89, 0.2)'
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}><Check size={22} /> 正确</span>
                      <span style={{ fontSize: '11px', color: 'rgba(255,255,255,0.8)', fontWeight: 550 }}>Σωστό</span>
                    </button>
                    <button 
                      onClick={() => handleTfChoice(false)}
                      className="btn-premium"
                      style={{ 
                        flex: 1, 
                        padding: '16px', 
                        fontSize: '18px', 
                        fontWeight: 'bold', 
                        background: '#FF3B30', 
                        color: '#FFFFFF',
                        border: 'none',
                        borderRadius: '16px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexDirection: 'column',
                        gap: '2px',
                        boxShadow: '0 4px 12px rgba(255, 59, 48, 0.2)'
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}><X size={22} /> 错误</span>
                      <span style={{ fontSize: '11px', color: 'rgba(255,255,255,0.8)', fontWeight: 550 }}>Λάθος</span>
                    </button>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', flexWrap: 'wrap', alignItems: 'center', marginTop: '8px' }}>
                    {(() => {
                      // 判断题只能提交一次, 没有「再试一次」可言 -> 只剩 3 秒这一道锁
                      const gate = hintGate(0, 0);
                      const tried = gate.unlocked || tfChecked;
                      const lockLabel = gateLabel(gate, '提示');
                      return (
                        <button
                          onClick={() => {
                          if (!tried) return;
                          // 点开提示的这一刻要记下来: 「看答案」的 3 秒从这里才开始数
                          if (showTip) setShowTip(false); else openHint(0, setShowTip);
                        }}
                          disabled={!tried}
                          className="btn-premium"
                          title={tried ? '' : lockLabel}
                          style={{ width: 'auto', padding: '10px 18px', border: `1px solid ${tried ? '#FF9500' : '#D2D2D7'}`,
                                   background: !tried ? '#F5F5F7' : (showTip ? 'rgba(255,149,0,0.12)' : 'rgba(255,149,0,0.05)'),
                                   color: tried ? '#FF9500' : '#AEAEB2', fontWeight: 700,
                                   cursor: tried ? 'pointer' : 'not-allowed' }}
                        >
                          {!tried ? lockLabel : (showTip ? '收起提示 / Απόκρυψη' : '💡 查看提示 / Συμβουλή')}
                        </button>
                      );
                    })()}
                    <button
                      type="button"
                      onClick={() => handleReportFeedback(
                        currentTfWord.id,
                        currentTfWord.greek,
                        currentTfWord.chinese,
                        '(学生判断题一键报错)'
                      )}
                      disabled={isFeedbackSubmitted(currentTfWord?.id)}
                      className="btn-premium"
                      style={{
                        width: 'auto',
                        padding: '10px 18px',
                        border: '1px solid #FF9500',
                        background: isFeedbackSubmitted(currentTfWord?.id) ? 'rgba(0,0,0,0.05)' : 'rgba(255,149,0,0.08)',
                        color: isFeedbackSubmitted(currentTfWord?.id) ? '#86868B' : '#FF9500',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontWeight: 700
                      }}
                    >
                      🚩 {isFeedbackSubmitted(currentTfWord?.id) ? '已上报' : '一键报错'}
                    </button>
                    <button 
                      onClick={handleSkipTf} 
                      className="btn-premium" 
                      style={{ width: 'auto', padding: '10px 18px', background: '#F5F5F7', border: '1px solid rgba(0,0,0,0.12)', color: '#515154', fontWeight: 700 }}
                      title="跳过就不算做完：这个模块今天拿不到绿对勾，首页会挂一个红圈，得回来把它补上"
                    >
                      ⏭️ 跳过此题
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ marginBottom: '24px' }}>
                  <div style={{ 
                    background: tfIsCorrect ? 'rgba(52,199,89,0.08)' : 'rgba(255,59,48,0.08)',
                    color: tfIsCorrect ? '#34C759' : '#FF3B30',
                    padding: '20px',
                    borderRadius: '16px',
                    fontWeight: 'bold',
                    fontSize: '17px',
                    textAlign: 'center',
                    marginBottom: '24px',
                    border: tfIsCorrect ? '1px solid rgba(52,199,89,0.2)' : '1px solid rgba(255,59,48,0.2)'
                  }}>
                    {tfIsCorrect ? (
                      <div>
                        <span>🎉 回答正确！</span>
                        <div style={{ fontSize: '11.5px', color: '#34C759', fontWeight: 650, marginTop: '2px' }}>ΣΩΣΤΗ ΑΠΑΝΤΗΣΗ!</div>
                      </div>
                    ) : (
                      <div>
                        <span>❌ 判断错误</span>
                        <div style={{ fontSize: '11.5px', color: '#FF3B30', fontWeight: 650, marginTop: '2px' }}>ΛΑΘΟΣ ΚΡΙΣΗ</div>
                      </div>
                    )}
                    <div style={{ fontSize: '13.5px', fontWeight: 500, color: '#86868B', marginTop: '12px' }}>
                      {currentTfWord.isExam ? (
                        <>
                          本题叙述正确性是 / Η σωστή απάντηση είναι: 
                          <div style={{ color: '#1D1D1F', fontWeight: 700, fontSize: '18px', marginTop: '4px' }}>
                            {tfQuestionData.isCorrect ? '正确 (Σωστό)' : '错误 (Λάθος)'}
                          </div>
                        </>
                      ) : (
                        <>
                          正确的中文释义是 / Η σωστή σημασία είναι: 
                          <div style={{ color: '#1D1D1F', fontWeight: 700, fontSize: '16px', marginTop: '4px' }}>{currentTfWord.chinese}</div>
                        </>
                      )}
                    </div>
                  </div>

                  {(() => {
                    const tfWaitSec = !tfIsCorrect ? Math.max(0, Math.ceil((tfWrongUnlockAt - gateTick) / 1000)) : 0;
                    const tfLocked = tfWaitSec > 0;
                    return (
                      <button
                        data-primary-action
                        disabled={tfLocked}
                        onClick={() => nextTf()}
                        className="btn-premium btn-blue-filled"
                        style={{
                          width: 'auto',
                          padding: '12px 48px',
                          margin: '0 auto',
                          fontWeight: 700,
                          opacity: tfLocked ? 0.6 : 1,
                          cursor: tfLocked ? 'not-allowed' : 'pointer',
                        }}
                      >
                        {tfLocked
                          ? `📖 先看清正确释义 (${tfWaitSec}s)`
                          : tfIndex === tfPool.length - 1
                            ? '完成测试 / Ολοκλήρωση'
                            : '下一题 / Επόμενο →'}
                      </button>
                    );
                  })()}
                </div>
              )}

              {/* TF Game Hint Box */}
              {(showTip || tfChecked) && (
                <div style={{ marginTop: '24px', padding: '16px', background: '#FFF2E8', border: '1px solid #FFD591', borderRadius: '16px', textAlign: 'left' }}>
                  <h5 style={{ margin: '0 0 8px 0', color: '#D4380D', fontWeight: 'bold', fontSize: '14px' }}>💡 判断题智能提示 / Συμβουλή:</h5>
                  {renderHintWithAnswer(
                    getGuidingHint(currentTfWord, 'judge'),
                    getAnswerReveal(currentTfWord, 'judge'),
                    showAnswer || tfChecked,
                    () => {
                      setShowAnswer(true);
                      markQuestionFirstTryFailed('truefalse', currentTfWord?.id);
                    },
                    answerGate(0, 0)
                  )}
                  <button
                    onClick={() => handleReportFeedback(
                      currentTfWord.id,
                      currentTfWord.greek,
                      currentTfWord.chinese,
                      tfChecked ? (tfIsCorrect ? '正确' : '错误') : '(查看提示)'
                    )}
                    disabled={isFeedbackSubmitted(currentTfWord?.id)}
                    className="btn-premium"
                    style={{
                      marginTop: '12px',
                      padding: '6px 12px',
                      fontSize: '13px',
                      width: 'auto',
                      border: '1px solid #FF9500',
                      background: isFeedbackSubmitted(currentTfWord?.id) ? 'rgba(0,0,0,0.05)' : 'rgba(255,149,0,0.08)',
                      color: isFeedbackSubmitted(currentTfWord?.id) ? '#86868B' : '#FF9500',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px'
                    }}
                  >
                    <span>💡 {isFeedbackSubmitted(currentTfWord?.id) ? '反馈已提交' : '一键反馈 / 题目报错'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 5. Greek to Chinese Translation Module (with 3 daily Model Gymnasium Micro-Reading Warm-Up Qs!) */}
        {activeModule === 'translation_gr_zh' && currentTransGrZh && (currentTransGrZh as any).isMicroReading && (currentTransGrZh as any).microReading && (() => {
          const mr = (currentTransGrZh as any).microReading;
          const letters = ['Α', 'Β', 'Γ', 'Δ'];
          const answered = microReadSelectedOpt !== null;
          const isOk = microReadSelectedOpt === mr.answerIndex;
          return (
            <div className="game-module animate-fade-in" style={{ maxWidth: '720px', width: '100%' }}>
              <h2 className="module-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <span>希腊语翻译汉语</span>
                  <span style={{ fontSize: 12, fontWeight: 800, background: '#fffbeb', color: '#b45309', border: '1px solid #fcd34d', padding: '3px 9px', borderRadius: 999 }}>
                    🏛️ 示范中学微阅读热身
                  </span>
                </span>
                <span style={{ fontSize: '15px', color: '#86868B', fontWeight: 600 }}>当前进度: {transGrZhIndex + 1} / {translationGrZhPool.length}</span>
              </h2>
              <div className="game-container-card" style={{ padding: '26px', display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <span style={{ fontSize: 12, fontWeight: 800, color: '#0369a1', background: '#e0f2fe', padding: '4px 10px', borderRadius: 999 }}>
                    {mr.grade}年级 · {mr.topic} · 2–3 句理解与分析
                  </span>
                  <button
                    type="button"
                    onClick={() => speakGreek(mr.passageGreek)}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 11px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#0f172a', fontWeight: 700, fontSize: 12.5, cursor: 'pointer' }}
                  >
                    <Volume2 size={15} color="#0071E3" /> 朗读短段
                  </button>
                </div>

                <div style={{ padding: '15px 18px', borderRadius: 14, background: '#f8fafc', border: '1.5px solid #e2e8f0', fontSize: 17, lineHeight: 1.75, color: '#0f172a', fontWeight: 700 }}>
                  {mr.passageGreek}
                </div>

                {Array.isArray(mr.keyTerms) && mr.keyTerms.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                    <span style={{ fontSize: 12, fontWeight: 800, color: '#64748b' }}>重点提示词：</span>
                    {mr.keyTerms.map((kt: any, ki: number) => (
                      <button
                        key={ki}
                        type="button"
                        onClick={() => speakGreek(kt.el)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 9px', borderRadius: 999, border: '1px solid #cbd5e1', background: '#fff', fontSize: 12, cursor: 'pointer' }}
                      >
                        <Volume2 size={11} color="#0071E3" />
                        <strong>{kt.el}</strong>
                        <span style={{ color: '#475569' }}>{kt.zh}</span>
                      </button>
                    ))}
                  </div>
                )}

                <div style={{ fontSize: 15.5, fontWeight: 800, color: '#1e293b' }}>
                  ❓ {mr.questionZh}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {(mr.options || []).map((opt: string, oIdx: number) => {
                    const isSel = microReadSelectedOpt === oIdx;
                    const isRight = oIdx === mr.answerIndex;
                    let bg = '#fff';
                    let border = '#cbd5e1';
                    let color = '#0f172a';
                    if (answered) {
                      if (isRight) {
                        bg = '#dcfce7';
                        border = '#16a34a';
                        color = '#14532d';
                      } else if (isSel && !isRight) {
                        bg = '#fee2e2';
                        border = '#dc2626';
                        color = '#7f1d1d';
                      }
                    }
                    return (
                      <button
                        key={oIdx}
                        type="button"
                        disabled={answered}
                        onClick={() => {
                          setMicroReadSelectedOpt(oIdx);
                          const isMrCorrect = oIdx === mr.answerIndex;
                          const nextScore = isMrCorrect ? transGrZhScore + 1 : transGrZhScore;
                          if (isMrCorrect) {
                            setTransGrZhScore(nextScore);
                          }
                          logAnswer(
                            'grzh',
                            currentTransGrZh?.wordGreek || currentTransGrZh?.greek || String(currentTransGrZh?.id || ''),
                            isMrCorrect,
                            false
                          );
                          noteQuestionDone('translation_gr_zh', currentTransGrZh?.id, false);
                          recordPracticeProgress('translation_gr_zh', {
                            doneId: currentTransGrZh?.id,
                            index: transGrZhIndex + 1,
                            score: nextScore,
                          });
                        }}
                        style={{
                          padding: '12px 14px',
                          borderRadius: 12,
                          border: `2px solid ${border}`,
                          background: bg,
                          color,
                          fontWeight: 700,
                          fontSize: 14.5,
                          textAlign: 'left',
                          cursor: answered ? 'default' : 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                        }}
                      >
                        <span style={{ width: 24, height: 24, borderRadius: 999, background: '#e2e8f0', color: '#334155', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 900, flexShrink: 0 }}>
                          {letters[oIdx]}
                        </span>
                        <span>{opt}</span>
                      </button>
                    );
                  })}
                </div>

                {answered && (
                  <div style={{ padding: 15, borderRadius: 12, background: isOk ? '#f0fdf4' : '#fef2f2', border: `1.5px solid ${isOk ? '#86efac' : '#fca5a5'}`, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <strong style={{ fontSize: 15, color: isOk ? '#15803d' : '#b91c1c' }}>
                      {isOk ? '🎉 分析准确！+15 积分' : `❌ 答错了，正确答案是：${mr.options[mr.answerIndex]}`}
                    </strong>
                    <div style={{ fontSize: 13.5, color: '#0f172a', lineHeight: 1.6 }}>
                      <strong>📖 整段中文翻译：</strong>{mr.passageZh}
                    </div>
                    <div style={{ fontSize: 13.5, color: '#1e3a8a', background: '#eff6ff', padding: '8px 10px', borderRadius: 8, lineHeight: 1.6 }}>
                      <strong>🔍 逻辑与语篇分析：</strong>{mr.analysisZh}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        onClick={() => {
                          setMicroReadSelectedOpt(null);
                          handleNextTransGrZh({ skipped: false });
                        }}
                        className="btn-premium btn-blue-filled"
                        style={{ width: 'auto', padding: '10px 22px', fontWeight: 800 }}
                      >
                        下一题 →
                      </button>
                    </div>
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6, borderTop: '1px dashed #e2e8f0' }}>
                  <button
                    type="button"
                    onClick={() => handleReportFeedback(mr.id, mr.passageGreek, mr.questionZh, '微阅读热身题报错')}
                    disabled={isFeedbackSubmitted(mr.id)}
                    className="btn-premium"
                    style={{ width: 'auto', padding: '8px 14px', border: '1px solid #FF9500', background: 'rgba(255,149,0,0.08)', color: '#FF9500', fontWeight: 700, fontSize: 13 }}
                  >
                    🚩 {isFeedbackSubmitted(mr.id) ? '已上报' : '一键报错'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMicroReadSelectedOpt(null);
                      handleSkipTransGrZh();
                    }}
                    className="btn-premium"
                    style={{ width: 'auto', padding: '8px 14px', background: '#F5F5F7', border: '1px solid rgba(0,0,0,0.12)', color: '#515154', fontWeight: 700, fontSize: 13 }}
                  >
                    ⏭️ 跳过此题
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* 5b. Standard Greek to Chinese Translation Module */}
        {activeModule === 'translation_gr_zh' && currentTransGrZh && !(currentTransGrZh as any).isMicroReading && (
          <div className="game-module animate-fade-in" style={{ maxWidth: '650px' }}>
            <h2 className="module-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span>希腊语翻译汉语</span>
              <span style={{ fontSize: '15px', color: '#86868B', fontWeight: 600 }}>当前进度: {transGrZhIndex + 1} / {translationGrZhPool.length}</span>
            </h2>
            <div style={{ textAlign: 'right', fontSize: '11px', color: '#86868B', fontWeight: 700, textTransform: 'uppercase', marginBottom: '24px', marginRight: '4px' }}>
              Πρόοδος: {transGrZhIndex + 1} / {translationGrZhPool.length}
            </div>
            <div className="game-container-card" style={{ padding: '32px' }}>
              <div style={{ textAlign: 'center', marginBottom: '32px' }}>
                <span style={{ 
                  fontSize: '12px', 
                  fontWeight: 700, 
                  background: isSentenceItem(currentTransGrZh) ? 'rgba(255,149,0,0.08)' : 'rgba(0,113,227,0.08)',
                  color: isSentenceItem(currentTransGrZh) ? '#FF9500' : '#0071E3',
                  padding: '4px 10px',
                  borderRadius: '6px',
                  textTransform: 'uppercase'
                }}>
                  {isSentenceItem(currentTransGrZh) ? '句子 / 短语翻译 (Πρόταση)' : '单词翻译 (Λέξη)'}
                </span>
                
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', marginTop: '16px' }}>
                  <h3 style={{ 
                    fontSize: isSentenceItem(currentTransGrZh) ? '28px' : '40px', 
                    fontWeight: 800, 
                    color: '#1D1D1F', 
                    margin: 0,
                    lineHeight: '1.4',
                    fontFamily: 'Inter, sans-serif'
                  }}>
                    {currentTransGrZh.greek}
                  </h3>
                  <button 
                    onClick={() => speakGreek(currentTransGrZh.greek)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#0071E3', display: 'inline-flex', alignItems: 'center', padding: '4px' }}
                    title="播放读音"
                  >
                    <Volume2 size={isSentenceItem(currentTransGrZh) ? 22 : 26} />
                  </button>
                </div>

                {!isSentenceItem(currentTransGrZh) && currentTransGrZh.pronunciation && (
                  <p style={{ color: '#86868B', fontStyle: 'italic', marginTop: '4px' }}>/{currentTransGrZh.pronunciation}/</p>
                )}
              </div>

              <div className="admin-input-group" style={{ marginBottom: '32px' }}>
                <label className="admin-label" style={{ fontWeight: 600 }}>
                  请输入中文翻译 / Εισάγετε την κινεζική μετάφραση：
                </label>
                <input
                  type="text"
                  placeholder="在此输入中文翻译..."
                  value={userTransGrZhInput}
                  onChange={e => setUserTransGrZhInput(e.target.value)}
                  className="admin-input"
                  disabled={transGrZhChecked}
                  style={{ width: '100%', padding: '16px', fontSize: '16px', borderRadius: '12px' }}
                />
              </div>

              {/* 答错一定要有一句话。从前这里什么都不显示, 孩子以为按钮坏了, 一直连按 */}
              {!transGrZhChecked && renderAttemptNote()}

              {transGrZhChecked && (
                <div style={{ 
                  background: isCorrectTransGrZh ? 'rgba(52,199,89,0.08)' : 'rgba(255,59,48,0.08)',
                  color: isCorrectTransGrZh ? '#34C759' : '#FF3B30',
                  padding: '18px',
                  borderRadius: '12px',
                  marginBottom: '32px',
                  fontWeight: 'bold',
                  border: isCorrectTransGrZh ? '1px solid rgba(52,199,89,0.2)' : '1px solid rgba(255,59,48,0.2)'
                }}>
                  <p style={{ margin: 0, fontSize: '16px' }}>
                    {isCorrectTransGrZh ? '🎉 回答正确！' : '❌ 回答错误'}
                  </p>
                  {isCorrectTransGrZh && semanticPassNote && (
                    <p style={{ margin: '4px 0 0 0', fontSize: '12.5px', color: '#15803d', fontWeight: 700 }}>
                      ✨ AI 语义宽容判分通过：{semanticPassNote}
                    </p>
                  )}
                  <p style={{ fontSize: '11px', textTransform: 'uppercase', margin: '2px 0 6px 0', opacity: 0.9 }}>
                    {isCorrectTransGrZh ? 'ΣΩΣΤΗ ΑΠΑΝΤΗΣΗ!' : 'ΛΑΘΟΣ ΑΠΑΝΤΗΣΗ'}
                  </p>
                  <p style={{ color: '#1D1D1F', fontSize: '14.5px', marginTop: '6px', fontWeight: 600 }}>
                    标准答案 / Σωστή Απάντηση: {currentTransGrZh.chinese}
                  </p>
                  {isSentenceItem(currentTransGrZh) && (
                    <p style={{ color: '#86868B', fontSize: '12.5px', marginTop: '4px', fontWeight: 500 }}>
                      单词释义 / Λεξιλόγιο: {currentTransGrZh.wordGreek} → {currentTransGrZh.wordChinese}
                    </p>
                  )}
                  {!isCorrectTransGrZh && (
                    <button
                      onClick={() => handleReportFeedback(
                        currentTransGrZh.id,
                        currentTransGrZh.greek,
                        currentTransGrZh.chinese,
                        userTransGrZhInput
                      )}
                      disabled={isFeedbackSubmitted(currentTransGrZh?.id)}
                      className="btn-premium"
                      style={{
                        marginTop: '12px',
                        padding: '6px 12px',
                        fontSize: '13px',
                        width: 'auto',
                        border: '1px solid #FF9500',
                        background: isFeedbackSubmitted(currentTransGrZh?.id) ? 'rgba(0,0,0,0.05)' : 'rgba(255,149,0,0.08)',
                        color: isFeedbackSubmitted(currentTransGrZh?.id) ? '#86868B' : '#FF9500',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px'
                      }}
                    >
                      <span>💡 {isFeedbackSubmitted(currentTransGrZh?.id) ? '反馈已提交' : '我写的对，提交家长审核纠错'}</span>
                    </button>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
                {!transGrZhChecked ? (
                  <>
                    {(() => {
                      const gate = hintGate(0, 0);
                      const tried = gate.unlocked || transGrZhChecked;
                      const lockLabel = gateLabel(gate, '线索');
                      return (
                        <button
                          onClick={() => {
                          if (!tried) return;
                          if (showTip) setShowTip(false); else openHint(transGrZhMistakes, setShowTip);
                        }}
                          disabled={!tried}
                          className="btn-premium"
                          title={tried ? '' : lockLabel}
                          style={{ width: 'auto', padding: '12px 18px', border: `1px solid ${tried ? '#FF9500' : '#D2D2D7'}`,
                                   background: !tried ? '#F5F5F7' : (showTip ? 'rgba(255,149,0,0.12)' : 'rgba(255,149,0,0.05)'),
                                   color: tried ? '#FF9500' : '#AEAEB2', fontWeight: 700,
                                   cursor: tried ? 'pointer' : 'not-allowed' }}
                        >
                          {!tried ? lockLabel : (showTip ? '收起线索 / Απόκρυψη' : '💡 查看词根/语法线索')}
                        </button>
                      );
                    })()}
                    <button
                      onClick={() => handleReportFeedback(
                        currentTransGrZh.id,
                        currentTransGrZh.greek,
                        currentTransGrZh.chinese,
                        userTransGrZhInput.trim() || '(题目类型报错/格式异常)'
                      )}
                      disabled={isFeedbackSubmitted(currentTransGrZh?.id)}
                      className="btn-premium"
                      style={{
                        width: 'auto',
                        padding: '12px 18px',
                        border: '1px solid #FF9500',
                        background: isFeedbackSubmitted(currentTransGrZh?.id) ? 'rgba(0,0,0,0.05)' : 'rgba(255,149,0,0.08)',
                        color: isFeedbackSubmitted(currentTransGrZh?.id) ? '#86868B' : '#FF9500',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontWeight: 700
                      }}
                      title="任何题目问题均可一键反馈给家长后台"
                    >
                      🚩 {isFeedbackSubmitted(currentTransGrZh?.id) ? '已上报' : '一键报错'}
                    </button>
                    <button
                      onClick={handleForgotTransGrZh}
                      className="btn-premium"
                      style={{ width: 'auto', padding: '12px 16px', background: '#EFF6FF', border: '1px solid #93C5FD', color: '#1D4ED8', fontWeight: 700 }}
                      title="真忘了就老实点这里：直接看中文意思，系统自动安排明天轻松认读"
                    >
                      🤔 我忘了，看答案
                    </button>
                    <button 
                      onClick={handleSkipTransGrZh} 
                      className="btn-premium" 
                      style={{ width: 'auto', padding: '12px 18px', background: '#F5F5F7', border: '1px solid rgba(0,0,0,0.12)', color: '#515154', fontWeight: 700 }}
                      title="跳过就不算做完：这个模块今天拿不到绿对勾，首页会挂一个红圈，得回来把它补上"
                    >
                      ⏭️ 跳过此题
                    </button>
                    <button 
                      disabled={!userTransGrZhInput.trim() || isSemanticChecking} 
                      onClick={handleCheckTransGrZh} 
                      data-primary-action
                      className="btn-premium btn-blue-filled"
                      style={{ width: 'auto', padding: '12px 32px', opacity: (userTransGrZhInput.trim() && !isSemanticChecking) ? 1 : 0.5, fontWeight: 700 }}
                    >
                      {isSemanticChecking ? '✨ 智能判分中...' : '验证答案 / Επαλήθευση'}
                    </button>
                  </>
                ) : (
                  <button data-primary-action onClick={() => handleNextTransGrZh()} className="btn-premium btn-blue-filled" style={{ width: 'auto', padding: '12px 48px', fontWeight: 700 }}>
                    {transGrZhIndex === translationGrZhPool.length - 1 ? '收集积分 / Ολοκλήρωση' : '下一题 / Επόμενο →'}
                  </button>
                )}
              </div>

              {/* Translation Hint Box */}
              {(transGrZhMistakes >= 2 || showTip || transGrZhChecked) && (
                <div style={{ marginTop: '24px', padding: '16px', background: '#FFF2E8', border: '1px solid #FFD591', borderRadius: '16px', textAlign: 'left' }}>
                  <h5 style={{ margin: '0 0 8px 0', color: '#D4380D', fontWeight: 'bold', fontSize: '14px' }}>💡 翻译提示 / Συμβουλή:</h5>
                  {renderHintWithAnswer(
                    getGuidingHint(currentTransGrZh, 'chinese'),
                    getAnswerReveal(currentTransGrZh, 'chinese'),
                    showAnswer || transGrZhChecked,
                    () => {
                      setShowAnswer(true);
                      markQuestionFirstTryFailed('translation_gr_zh', currentTransGrZh?.id);
                    },
                    answerGate(transGrZhMistakes, OPEN_ANSWER_TRY_NEED)
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 6. Chinese to Greek Translation Module */}
        {activeModule === 'translation_zh_gr' && currentTransZhGr && (
          <div className="game-module animate-fade-in" style={{ maxWidth: '650px' }}>
            <h2 className="module-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span>汉语翻译希腊语</span>
              <span style={{ fontSize: '15px', color: '#86868B', fontWeight: 600 }}>当前进度: {transZhGrIndex + 1} / {translationZhGrPool.length}</span>
            </h2>
            <div style={{ textAlign: 'right', fontSize: '11px', color: '#86868B', fontWeight: 700, textTransform: 'uppercase', marginBottom: '24px', marginRight: '4px' }}>
              Πρόοδος: {transZhGrIndex + 1} / {translationZhGrPool.length}
            </div>
            <div className="game-container-card" style={{ padding: '32px' }}>
              <div style={{ textAlign: 'center', marginBottom: '32px' }}>
                <span style={{ 
                  fontSize: '12px', 
                  fontWeight: 700, 
                  background: (currentTransZhGr as any).isGrammar ? 'rgba(88,86,214,0.10)' : (isSentenceItem(currentTransZhGr) ? 'rgba(255,149,0,0.08)' : 'rgba(0,113,227,0.08)'),
                  color: (currentTransZhGr as any).isGrammar ? '#5856D6' : (isSentenceItem(currentTransZhGr) ? '#FF9500' : '#0071E3'),
                  padding: '4px 10px',
                  borderRadius: '6px',
                  textTransform: 'uppercase'
                }}>
                  {(currentTransZhGr as any).isGrammar
                    ? '语法特训 (Γραμματική)'
                    : (isSentenceItem(currentTransZhGr) ? '句子 / 短语翻译 (Πρόταση)' : '单词翻译 (Λέξη)')}
                </span>
                
                <h3 style={{ 
                  fontSize: (currentTransZhGr as any).isGrammar ? '24px' : '28px', 
                  fontWeight: 800, 
                  color: '#1D1D1F', 
                  marginTop: '16px',
                  lineHeight: '1.5',
                  whiteSpace: 'pre-wrap'
                }}>
                  {/* 语法题的题面是希腊语挖空句, 不能拿「只留中文」那套去洗, 会把括号里的提示删掉 */}
                  {(currentTransZhGr as any).isGrammar ? currentTransZhGr.chinese : promptZhOnly(currentTransZhGr.chinese)}
                </h3>
                {(currentTransZhGr as any).isGrammar && (currentTransZhGr as any).hintZh && (
                  <div style={{ fontSize: '14px', color: '#86868B', fontWeight: 600, marginTop: '10px' }}>
                    考点：{(currentTransZhGr as any).hintZh}
                  </div>
                )}
              </div>

              <div className="admin-input-group" style={{ marginBottom: '32px' }}>
                <label className="admin-label" style={{ fontWeight: 600 }}>
                  请输入希腊语翻译 / Εισάγετε την ελληνική μετάφραση：
                </label>
                <div style={{ fontSize: '11px', color: '#86868B', fontWeight: 550, marginBottom: '6px' }}>
                  (系统将智能忽略大小写、标点和重音/音标输入差错 | Το σύστημα θα αγνοήσει τόνους και στίξη)
                </div>
                <input
                  type="text"
                  placeholder="在此输入希腊语翻译..."
                  value={userTransZhGrInput}
                  onChange={e => setUserTransZhGrInput(e.target.value)}
                  className="admin-input"
                  disabled={transZhGrChecked}
                  style={{ width: '100%', padding: '16px', fontSize: '16px', borderRadius: '12px' }}
                />
              </div>

              {!transZhGrChecked && renderAttemptNote()}

              {transZhGrChecked && (
                <div style={{ 
                  background: isCorrectTransZhGrInput ? 'rgba(52,199,89,0.08)' : 'rgba(255,59,48,0.08)',
                  color: isCorrectTransZhGrInput ? '#34C759' : '#FF3B30',
                  padding: '18px',
                  borderRadius: '12px',
                  marginBottom: '32px',
                  fontWeight: 'bold',
                  border: isCorrectTransZhGrInput ? '1px solid rgba(52,199,89,0.2)' : '1px solid rgba(255,59,48,0.2)'
                }}>
                  <p style={{ margin: 0, fontSize: '16px' }}>
                    {isCorrectTransZhGrInput ? '🎉 回答正确！' : '❌ 回答错误'}
                  </p>
                  {isCorrectTransZhGrInput && semanticPassNote && (
                    <p style={{ margin: '4px 0 0 0', fontSize: '12.5px', color: '#15803d', fontWeight: 700 }}>
                      ✨ AI 语义宽容判分通过：{semanticPassNote}
                    </p>
                  )}
                  <p style={{ fontSize: '11px', textTransform: 'uppercase', margin: '2px 0 6px 0', opacity: 0.9 }}>
                    {isCorrectTransZhGrInput ? 'ΣΩΣΤΗ ΑΠΑΝΤΗΣΗ!' : 'ΛΑΘΟΣ ΑΠΑΝΤΗΣΗ'}
                  </p>
                  <p style={{ color: '#1D1D1F', fontSize: '15px', marginTop: '6px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span>标准答案 / Σωστή Απάντηση: {currentTransZhGr.greek}</span>
                    <button 
                      onClick={() => speakGreek(currentTransZhGr.greek)}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#0071E3', display: 'inline-flex', alignItems: 'center', padding: '4px' }}
                      title="播放读音"
                    >
                      <Volume2 size={18} />
                    </button>
                  </p>
                  {isSentenceItem(currentTransZhGr) && (
                    <p style={{ color: '#86868B', fontSize: '12.5px', marginTop: '4px', fontWeight: 500 }}>
                      单词释义 / Λεξιλόγιο: {currentTransZhGr.wordChinese} → {currentTransZhGr.wordGreek}
                    </p>
                  )}
                  {!isCorrectTransZhGrInput && (
                    <button
                      onClick={() => handleReportFeedback(
                        currentTransZhGr.id,
                        currentTransZhGr.greek,
                        currentTransZhGr.type === 'word' ? currentTransZhGr.wordChinese : currentTransZhGr.chinese,
                        userTransZhGrInput
                      )}
                      disabled={isFeedbackSubmitted(currentTransZhGr?.id)}
                      className="btn-premium"
                      style={{
                        marginTop: '12px',
                        padding: '6px 12px',
                        fontSize: '13px',
                        width: 'auto',
                        border: '1px solid #FF9500',
                        background: isFeedbackSubmitted(currentTransZhGr?.id) ? 'rgba(0,0,0,0.05)' : 'rgba(255,149,0,0.08)',
                        color: isFeedbackSubmitted(currentTransZhGr?.id) ? '#86868B' : '#FF9500',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px'
                      }}
                    >
                      <span>💡 {isFeedbackSubmitted(currentTransZhGr?.id) ? '反馈已提交' : '我写的对，提交家长审核纠错'}</span>
                    </button>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
                {!transZhGrChecked ? (
                  <>
                    {(() => {
                      const gate = hintGate(0, 0);
                      const tried = gate.unlocked || transZhGrChecked;
                      const lockLabel = gateLabel(gate, '线索');
                      return (
                        <button
                          onClick={() => {
                          if (!tried) return;
                          if (showTip) setShowTip(false); else openHint(transZhGrMistakes, setShowTip);
                        }}
                          disabled={!tried}
                          className="btn-premium"
                          title={tried ? '' : lockLabel}
                          style={{ width: 'auto', padding: '12px 18px', border: `1px solid ${tried ? '#FF9500' : '#D2D2D7'}`,
                                   background: !tried ? '#F5F5F7' : (showTip ? 'rgba(255,149,0,0.12)' : 'rgba(255,149,0,0.05)'),
                                   color: tried ? '#FF9500' : '#AEAEB2', fontWeight: 700,
                                   cursor: tried ? 'pointer' : 'not-allowed' }}
                        >
                          {!tried ? lockLabel : (showTip ? '收起线索 / Απόκρυψη' : '💡 查看词根/语法线索')}
                        </button>
                      );
                    })()}
                    <button
                      onClick={() => handleReportFeedback(
                        currentTransZhGr.id,
                        currentTransZhGr.greek,
                        currentTransZhGr.type === 'word' ? currentTransZhGr.wordChinese : currentTransZhGr.chinese,
                        userTransZhGrInput.trim() || '(题目类型报错/格式异常)'
                      )}
                      disabled={isFeedbackSubmitted(currentTransZhGr?.id)}
                      className="btn-premium"
                      style={{
                        width: 'auto',
                        padding: '12px 18px',
                        border: '1px solid #FF9500',
                        background: isFeedbackSubmitted(currentTransZhGr?.id) ? 'rgba(0,0,0,0.05)' : 'rgba(255,149,0,0.08)',
                        color: isFeedbackSubmitted(currentTransZhGr?.id) ? '#86868B' : '#FF9500',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontWeight: 700
                      }}
                      title="任何题目问题均可一键反馈给家长后台"
                    >
                      🚩 {isFeedbackSubmitted(currentTransZhGr?.id) ? '已上报' : '一键报错'}
                    </button>
                    <button
                      onClick={handleForgotTransZhGr}
                      className="btn-premium"
                      style={{ width: 'auto', padding: '12px 16px', background: '#EFF6FF', border: '1px solid #93C5FD', color: '#1D4ED8', fontWeight: 700 }}
                      title="真忘了就老实点这里：直接看希腊语答案，系统自动安排明天认读巩固"
                    >
                      🤔 我忘了，看答案
                    </button>
                    <button 
                      onClick={handleSkipTransZhGr} 
                      className="btn-premium" 
                      style={{ width: 'auto', padding: '12px 18px', background: '#F5F5F7', border: '1px solid rgba(0,0,0,0.12)', color: '#515154', fontWeight: 700 }}
                      title="跳过就不算做完：这个模块今天拿不到绿对勾，首页会挂一个红圈，得回来把它补上"
                    >
                      ⏭️ 跳过此题
                    </button>
                    <button 
                      disabled={!userTransZhGrInput.trim() || isSemanticChecking} 
                      onClick={handleCheckTransZhGr} 
                      data-primary-action
                      className="btn-premium btn-blue-filled"
                      style={{ width: 'auto', padding: '12px 32px', opacity: (userTransZhGrInput.trim() && !isSemanticChecking) ? 1 : 0.5, fontWeight: 700 }}
                    >
                      {isSemanticChecking ? '✨ 智能判分中...' : '验证答案 / Επαλήθευση'}
                    </button>
                  </>
                ) : (
                  <button data-primary-action onClick={() => handleNextTransZhGr()} className="btn-premium btn-blue-filled" style={{ width: 'auto', padding: '12px 48px', fontWeight: 700 }}>
                    {transZhGrIndex === translationZhGrPool.length - 1 ? '收集积分 / Ολοκλήρωση' : '下一题 / Επόμενο →'}
                  </button>
                )}
              </div>

              {/* Translation Hint Box */}
              {(transZhGrMistakes >= 2 || showTip || transZhGrChecked) && (
                <div style={{ marginTop: '24px', padding: '16px', background: '#FFF2E8', border: '1px solid #FFD591', borderRadius: '16px', textAlign: 'left' }}>
                  <h5 style={{ margin: '0 0 8px 0', color: '#D4380D', fontWeight: 'bold', fontSize: '14px' }}>💡 翻译提示 / Συμβουλή:</h5>
                  {renderHintWithAnswer(
                    getGuidingHint(currentTransZhGr, 'greek'),
                    getAnswerReveal(currentTransZhGr, 'greek'),
                    showAnswer || transZhGrChecked,
                    () => {
                      setShowAnswer(true);
                      markQuestionFirstTryFailed('translation_zh_gr', currentTransZhGr?.id);
                    },
                    answerGate(transZhGrMistakes, OPEN_ANSWER_TRY_NEED)
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 7. Model Gymnasium Dual-Subject Exam Module (示范中学双主科专项：每日锁定 4+4 双科 8 题 + 自由加练区) */}
        {activeModule === 'writing_speaking' && (
          <ModelGymnasiumExamPanel
            onBack={() => setActiveModule('dashboard')}
            isDailyCompleted={completedModulesForDate.includes('writing_speaking')}
            savedProgress={
              practiceProgressForDate['model_gymnasium'] &&
              'roundQuestionIds' in practiceProgressForDate['model_gymnasium']
                ? (practiceProgressForDate['model_gymnasium'] as ModelGymSessionProgress)
                : null
            }
            todayLockedLogs={(answerLogRef.current || []).filter(
              (e: any) =>
                e &&
                e.d === getGreeceDateString() &&
                !e.fu &&
                !e.s &&
                !e.extra &&
                !e.hg &&
                (String(e.m || '') === 'mg_math' || String(e.m || '') === 'mg_greek')
            )}
            hourglassCount={score >= GOLD_SAINT_UNLOCK_XP ? goldSanctuary.items.hourglass : 0}
            onUseHourglass={(qId, subj) => {
              const todayS = getGreeceDateString();
              const nextSanctuary = consumeHourglassInSanctuary(goldSanctuaryRef.current, todayS, score);
              if (!nextSanctuary) return false;
              goldSanctuaryRef.current = nextSanctuary;
              setGoldSanctuary(nextSanctuary);
              saveSharedState({ gold_saint_sanctuary: nextSanctuary });
              undoLatestWrongLog([`mg_${subj}`], qId);
              return true;
            }}
            onAwardPoints={(_delta, isCorrect, qId, subj, meta) => {
              logAnswer(`mg_${subj}`, qId, isCorrect, Boolean(meta?.hintUsed), {
                s: meta?.skipped,
                msOverride: meta?.ms,
                csOverride: meta?.coldStart,
                extra: meta?.extra,
                chk: meta?.chk,
                ...(meta?.answer ? (isCorrect ? { a: meta.answer } : { w: [meta.answer.trim().slice(0, 40)] }) : {}),
              });
            }}
            onWalked={(q, stats) => patchLatestLog(`mg_${q.subject}`, q.id, { wk: stats })}
            onRemedyDone={(q, r, isExtra) => {
              logAnswer(`mg_${q.subject}`, `${q.id.slice(0, 36)}_fu`, r.variantOk, false, {
                fu: true,
                msOverride: r.elapsedMs,
                rs: r.reason,
                nt: r.needsTutor,
                fuAttempts: r.attempts,
                extra: isExtra,
                more: remedyLogFields(r),
              });
              if (!r.needsTutor) return;
              const liveState =
                cloudShardsReady && adaptiveMasteryRef.current
                  ? { _shardsHydrated: true, adaptive_mastery_state: adaptiveMasteryRef.current }
                  : getCurrentSharedState();
              if (!liveState._shardsHydrated) return;
              const mastery = liveState.adaptive_mastery_state;
              if (!mastery) return;
              const nextMastery = {
                ...mastery,
                tutorList: upsertTutorItem(mastery.tutorList, {
                  id: q.id,
                  date: getGreeceDateString(),
                  topicZh: q.topic,
                  promptEl: q.greekStem.slice(0, 400),
                  promptZh: q.zhStem.slice(0, 300),
                  bookCode: `${q.bookId}:p${q.pageRange[0]}-${q.pageRange[1]}`,
                }),
              };
              adaptiveMasteryRef.current = nextMastery;
              void saveSharedState({ adaptive_mastery_state: nextMastery });
            }}
            onRoundComplete={(_rc, _tot, isMandatoryRound) => {
              if (isMandatoryRound || !completedModulesForDate.includes('writing_speaking')) {
                return finalizeModuleCompletion('writing_speaking', { stayInModule: true });
              }
              return Promise.resolve();
            }}
            onReportQuestion={(qId, prompt, detail) => {
              handleReportFeedback(qId, prompt, '示范中学专项题', detail);
            }}
          />
        )}

        {/* 8. Daily Glossary Vocabulary Review Question Screen (单词表每日复习填空) */}
        {activeModule === 'glossary_review' && currentGlossaryWord && (
          <div className="game-module animate-fade-in" style={{ maxWidth: '680px', width: '100%' }}>
            <h2 className="module-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span>单词表每日复习</span>
                <span style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  background: 'linear-gradient(135deg, #9333EA 0%, #7E22CE 100%)',
                  color: '#FFFFFF',
                  padding: '2px 8px',
                  borderRadius: '6px'
                }}>知识库特训</span>
              </span>
              <span style={{ fontSize: '15px', color: '#86868B', fontWeight: 600 }}>当前进度: {glossaryIndex + 1} / {glossaryReviewPool.length}</span>
            </h2>
            <div style={{ textAlign: 'right', fontSize: '11px', color: '#86868B', fontWeight: 700, textTransform: 'uppercase', marginBottom: '24px', marginRight: '4px' }}>
              Πρόοδος Λεξιλογίου: {glossaryIndex + 1} / {glossaryReviewPool.length}
            </div>

            <div className="game-container-card" style={{ padding: '32px' }}>
              {/* Word Header with Badges */}
              <div style={{ textAlign: 'center', marginBottom: '28px' }}>
                <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
                  <span style={{ 
                    fontSize: '11.5px', 
                    fontWeight: 750, 
                    background: 'rgba(147,51,234,0.1)', 
                    color: '#9333EA',
                    padding: '4px 10px',
                    borderRadius: '6px'
                  }}>
                    {currentGlossaryWord.level || 'A1'} 词汇 · {currentGlossaryWord.letter || '核心词'}
                  </span>
                  {currentGlossaryWord.tag && (
                    <span style={{ 
                      fontSize: '11.5px', 
                      fontWeight: 750, 
                      background: 'rgba(0,113,227,0.1)', 
                      color: '#0071E3',
                      padding: '4px 10px',
                      borderRadius: '6px'
                    }}>
                      [{currentGlossaryWord.tag}] {
                        currentGlossaryWord.tag === '中' ? '中性名词' :
                        currentGlossaryWord.tag === '阳' ? '阳性名词' :
                        currentGlossaryWord.tag === '阴' ? '阴性名词' :
                        currentGlossaryWord.tag === '动' ? '动词' :
                        currentGlossaryWord.tag === '形' ? '形容词' :
                        currentGlossaryWord.tag === '副' ? '副词' :
                        currentGlossaryWord.tag === '复' ? '复数名词' : '词汇'
                      }
                    </span>
                  )}
                  {currentGlossaryWord.status === 'upcoming' && (
                    <span style={{ 
                      fontSize: '11px', 
                      fontWeight: 700, 
                      background: 'rgba(52,199,89,0.12)', 
                      color: '#16A34A',
                      padding: '4px 8px',
                      borderRadius: '6px'
                    }}>
                      ✨ 当日新词
                    </span>
                  )}
                </div>
                
                <h3 style={{ 
                  fontSize: '32px', 
                  fontWeight: 850, 
                  color: '#1D1D1F', 
                  margin: '12px 0 6px 0',
                  letterSpacing: '-0.5px'
                }}>
                  {glossaryPromptZh(currentGlossaryWord.word_chinese)}
                </h3>
                {currentGlossaryWord.word_english && (
                  <div style={{ fontSize: '15px', color: '#86868B', fontWeight: 600 }}>
                    ({currentGlossaryWord.word_english})
                  </div>
                )}
              </div>

              {(() => {
                const cleanLemma = getCleanGlossaryLemma(currentGlossaryWord.word_greek);
                const letterCount = cleanLemma.length;
                const variants = getExpandedGlossaryVariants(currentGlossaryWord.word_greek);
                const isFeedbackSent = isFeedbackSubmitted(currentGlossaryWord.id);

                return (
                  <div>
                    {/* Input Group */}
                    <div className="admin-input-group" style={{ marginBottom: '20px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                        <label className="admin-label" style={{ fontWeight: 700, fontSize: '13.5px', color: '#1D1D1F', margin: 0 }}>
                          请输入对应的希腊语单词 / Πληκτρολογήστε την ελληνική λέξη:
                        </label>
                        <button
                          type="button"
                          onClick={handleReportGlossaryProblem}
                          style={{
                            background: isFeedbackSent ? 'rgba(0,0,0,0.05)' : 'rgba(255,149,0,0.1)',
                            border: '1px solid rgba(255,149,0,0.3)',
                            color: isFeedbackSent ? '#86868B' : '#D97706',
                            borderRadius: '6px',
                            padding: '3px 8px',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}
                          title="上报此题问题给家长审核（不会显示答案）"
                        >
                          🚩 {isFeedbackSent ? '已上报家长' : '一键报错 / 纠错'}
                        </button>
                      </div>

                      <input
                        type="text"
                        placeholder="在此输入希腊语单词拼写..."
                        value={userGlossaryInput}
                        onChange={e => setUserGlossaryInput(e.target.value)}
                        className="admin-input"
                        disabled={glossaryChecked && !isGlossaryRevealed}
                        autoFocus
                        style={{ width: '100%', padding: '16px', fontSize: '18px', fontWeight: 650, borderRadius: '14px' }}
                      />

                      {/* Quick Greek Special Characters Keyboard */}
                      {!glossaryChecked && (
                        <div style={{ marginTop: '10px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '11px', color: '#86868B', fontWeight: 600 }}>重音辅助键:</span>
                          {['ά', 'έ', 'ή', 'ί', 'ό', 'ύ', 'ώ', 'ΐ', 'ΰ', 'ς'].map(char => (
                            <button
                              key={char}
                              type="button"
                              onClick={() => setUserGlossaryInput(prev => prev + char)}
                              style={{
                                background: '#F5F5F7',
                                border: '1px solid rgba(0,0,0,0.08)',
                                borderRadius: '6px',
                                padding: '3px 8px',
                                fontSize: '13px',
                                fontWeight: 700,
                                color: '#1D1D1F',
                                cursor: 'pointer',
                                transition: 'background 0.15s'
                              }}
                            >
                              {char}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 答错提示: 同一个答案重交 / 写了另一个真词 / 普通答错, 三种说法 */}
                    {!glossaryChecked && glossaryWrongAttempt && renderAttemptNote()}

                    {/* Answer & Feedback box */}
                    {glossaryChecked && (
                      <div style={{ 
                        background: isCorrectGlossaryInput ? 'rgba(52,199,89,0.08)' : 'rgba(255,149,0,0.08)',
                        color: isCorrectGlossaryInput ? '#34C759' : '#D97706',
                        padding: '20px',
                        borderRadius: '14px',
                        marginBottom: '24px',
                        fontWeight: 'bold',
                        border: isCorrectGlossaryInput ? '1.5px solid rgba(52,199,89,0.25)' : '1.5px solid rgba(255,149,0,0.25)'
                      }}>
                        <p style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>
                          {isCorrectGlossaryInput ? '🎉 回答正确！' : (isGlossaryRevealed ? '💡 标准词条与可接受拼写' : '❌ 拼写未通过，请参考标准答案')}
                        </p>
                        <p style={{ fontSize: '11px', textTransform: 'uppercase', margin: '3px 0 8px 0', opacity: 0.9 }}>
                          {isCorrectGlossaryInput ? 'ΣΩΣΤΗ ΑΠΑΝΤΗΣΗ!' : (isGlossaryRevealed ? 'ΠΡΟΒΟΛΗ ΑΠΑΝΤΗΣΗΣ' : 'ΛΑΘΟΣ ΟΡΘΟΓΡΑΦΙΑ')}
                        </p>
                        
                        <div style={{ color: '#1D1D1F', fontSize: '18px', marginTop: '10px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span>标准写法: <strong style={{ color: '#0071E3' }}>{cleanLemma}</strong></span>
                          {currentGlossaryWord.word_greek !== cleanLemma && (
                            <span style={{ fontSize: '14px', color: '#6B7280', fontWeight: 600 }}>({currentGlossaryWord.word_greek})</span>
                          )}
                          <button 
                            onClick={() => speakGreek(cleanLemma)}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#0071E3', display: 'inline-flex', alignItems: 'center', padding: '4px' }}
                            title="播放读音"
                          >
                            <Volume2 size={20} />
                          </button>
                        </div>

                        {variants.length > 1 && (
                          <div style={{ marginTop: '8px', fontSize: '13px', color: '#4B5563', fontWeight: 550 }}>
                            <span style={{ color: '#16A34A', fontWeight: 700 }}>✓ 系统支持的所有有效输入：</span>
                            {variants.slice(0, 4).map((v, i) => (
                              <span key={i} style={{ display: 'inline-block', margin: '2px 4px', padding: '2px 8px', background: '#FFFFFF', border: '1px solid rgba(0,0,0,0.08)', borderRadius: '6px', color: '#1F2937' }}>
                                {v}
                              </span>
                            ))}
                          </div>
                        )}

                        {!isCorrectGlossaryInput && (
                          <div style={{ display: 'flex', gap: '8px', marginTop: '14px', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              onClick={handleReportGlossaryProblem}
                              disabled={isFeedbackSent}
                              className="btn-premium"
                              style={{
                                padding: '6px 14px',
                                fontSize: '12.5px',
                                fontWeight: 700,
                                border: '1px solid #FF9500',
                                background: isFeedbackSent ? 'rgba(0,0,0,0.05)' : 'rgba(255,149,0,0.08)',
                                color: isFeedbackSent ? '#86868B' : '#FF9500'
                              }}
                            >
                              🚩 {isFeedbackSent ? '已上报家长审核' : '题目有误？一键上报'}
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Action Buttons */}
                    <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', marginTop: '20px', flexWrap: 'wrap', alignItems: 'center' }}>
                      {!glossaryChecked ? (
                        <>
                          {(() => {
                            const gate = hintGate(0, 0);
                            const tried = gate.unlocked || glossaryChecked;
                            const lockLabel = gateLabel(gate, '提示');
                            return (
                              <button
                                type="button"
                                onClick={() => {
                                  if (!tried) return;
                                  if (showGlossaryTip) setShowGlossaryTip(false);
                                  else openHint(glossaryMistakes, setShowGlossaryTip);
                                }}
                                disabled={!tried}
                                className="btn-premium"
                                title={tried ? '提示里想不出来，还有一个「查看答案」' : lockLabel}
                                style={{
                                  background: '#F5F5F7',
                                  border: `1px solid ${tried ? 'rgba(0,0,0,0.12)' : '#E5E5EA'}`,
                                  color: tried ? '#6B7280' : '#AEAEB2',
                                  padding: '12px 18px',
                                  fontSize: '14px',
                                  fontWeight: 700,
                                  cursor: tried ? 'pointer' : 'not-allowed'
                                }}
                              >
                                {!tried ? lockLabel : (showGlossaryTip ? '收起提示' : '💡 查看提示')}
                              </button>
                            );
                          })()}

                          <button
                            type="button"
                            onClick={handleForgotGlossary}
                            className="btn-premium"
                            style={{
                              background: '#EFF6FF',
                              border: '1px solid #93C5FD',
                              color: '#1D4ED8',
                              padding: '12px 16px',
                              fontSize: '14px',
                              fontWeight: 700
                            }}
                            title="真忘了就老实点这里：直接看答案，系统自动排进明天巩固"
                          >
                            🤔 我忘了，看答案
                          </button>

                          <button
                            type="button"
                            onClick={handleSkipGlossary}
                            className="btn-premium"
                            style={{ 
                              background: '#F5F5F7',
                              border: '1px solid rgba(0,0,0,0.12)',
                              color: '#6B7280',
                              padding: '12px 18px',
                              fontSize: '14px',
                              fontWeight: 700
                            }}
                            title="跳过就不算做完：这个模块今天拿不到绿对勾，首页会挂一个红圈，得回来把它补上"
                          >
                            ⏭️ 跳过此题 (稍后复习)
                          </button>

                          <button
                            type="button"
                            onClick={handleCheckGlossary}
                            disabled={!userGlossaryInput.trim() || isSemanticChecking}
                            data-primary-action
                            className="btn-premium btn-blue-filled"
                            style={{ 
                              background: (userGlossaryInput.trim() && !isSemanticChecking) ? 'linear-gradient(135deg, #9333EA 0%, #7E22CE 100%)' : '#E5E5EA',
                              borderColor: (userGlossaryInput.trim() && !isSemanticChecking) ? '#7E22CE' : '#E5E5EA',
                              padding: '12px 28px',
                              fontSize: '15px',
                              fontWeight: 700
                            }}
                          >
                            {isSemanticChecking ? '✨ 智能判分中...' : '检查答案 / Έλεγχος'}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleNextGlossary()}
                          data-primary-action
                          className="btn-premium btn-blue-filled"
                          style={{ 
                            background: isCorrectGlossaryInput ? '#34C759' : 'linear-gradient(135deg, #0071E3 0%, #0056B3 100%)',
                            borderColor: isCorrectGlossaryInput ? '#34C759' : '#0071E3',
                            padding: '12px 32px',
                            fontSize: '15px',
                            fontWeight: 700
                          }}
                        >
                          {glossaryIndex === glossaryReviewPool.length - 1 ? '收集积分 / 完成特训 🎉' : '下一题 / Επόμενο →'}
                        </button>
                      )}
                    </div>

                    {/* Tip Box */}
                    {showGlossaryTip && !glossaryChecked && (
                      <div style={{ marginTop: '20px', padding: '16px', background: '#F5F5F7', border: '1px solid rgba(0,0,0,0.06)', borderRadius: '12px' }}>
                        <h5 style={{ margin: '0 0 6px 0', color: '#9333EA', fontWeight: 'bold', fontSize: '13px' }}>💡 词汇提示 / Συμβουλή:</h5>
                        <div style={{ fontSize: '13px', color: '#1D1D1F', lineHeight: '1.6' }}>
                          首字母提示：<strong>{cleanLemma[0]}</strong> ...，标准总长度为 <strong>{letterCount}</strong> 个字母。
                          {currentGlossaryWord.word_chinese && (
                            <div style={{ marginTop: '4px' }}>中文意思：{glossaryPromptZh(currentGlossaryWord.word_chinese)}</div>
                          )}
                        </div>
                        {(() => {
                          // 单词表的「查看答案」也走第二道闸门: 看完提示后再错满 3 次、再等 3 秒
                          const aGate = answerGate(glossaryMistakes, OPEN_ANSWER_TRY_NEED);
                          const locked = !aGate.unlocked;
                          return (
                            <button
                              type="button"
                              onClick={() => { if (!locked) handleRevealGlossary(); }}
                              disabled={locked}
                              className="btn-premium"
                              style={{
                                marginTop: '12px', width: 'auto', padding: '8px 14px',
                                fontSize: '13px', fontWeight: 700,
                                border: `1px dashed ${locked ? '#D2D2D7' : '#9333EA'}`,
                                background: locked ? '#F5F5F7' : '#FFFFFF',
                                color: locked ? '#AEAEB2' : '#9333EA',
                                cursor: locked ? 'not-allowed' : 'pointer'
                              }}
                              title={locked ? '答案要再熬一会儿：提示看完还得再试几次、再等几秒' : '看完提示还是想不出来，才点这里'}
                            >
                              {locked ? gateLabel(aGate, '答案') : '🔑 还是不会？查看答案'}
                            </button>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {/* 8.1 Fallback Screen if glossary review pool is empty */}
        {activeModule === 'glossary_review' && !currentGlossaryWord && (
          <div className="game-module animate-fade-in" style={{ maxWidth: '680px', width: '100%', textAlign: 'center', padding: '40px 20px' }}>
            <div className="game-container-card" style={{ padding: '40px 24px' }}>
              <div style={{ fontSize: '48px', marginBottom: '16px' }}>🎉</div>
              <h3 style={{ fontSize: '24px', fontWeight: 800, color: '#1D1D1F', marginBottom: '8px' }}>
                今日词汇表特训已全部完成！
              </h3>
              <p style={{ color: '#86868B', fontSize: '15px', marginBottom: '24px' }}>
                你已熟练掌握所有已解锁的词汇，可以前往其他练习模块或者返回主页。
              </p>
              <button 
                data-timer-guard-ignore="true"
                onClick={() => setActiveModule('dashboard')}
                data-primary-action
                className="btn-premium btn-blue-filled"
                style={{ padding: '12px 32px', fontSize: '16px' }}
              >
                返回主面板 / Επιστροφή
              </button>
            </div>
          </div>
        )}

        {/* 9. Daily Grammar & Communicative Drills Screen (v3.0 校内&模范中学语法 + 错后平行追问防盲点) */}
        {activeModule === 'grammar_drill' && activeGrammarDrill && (
          <div className="game-module animate-fade-in" style={{ maxWidth: '680px', width: '100%' }}>
            <h2 className="module-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span>单元语法与情景特训</span>
                <span style={{
                  fontSize: '11px',
                  fontWeight: 850,
                  background: grammarFollowUpDrill
                    ? 'linear-gradient(135deg, #7C3AED 0%, #DB2777 100%)'
                    : 'linear-gradient(135deg, #0071E3 0%, #00C7BE 100%)',
                  color: '#FFFFFF',
                  padding: '2px 8px',
                  borderRadius: '6px'
                }}>
                  {grammarFollowUpDrill ? '🔄 错后同类巩固追问' : '校内 & 升学核心语法 (30题)'}
                </span>
              </span>
              <span style={{ fontSize: '15px', color: '#86868B', fontWeight: 600 }}>
                当前进度: {grammarDrillIndex + 1} / {grammarDrillPool.length}
              </span>
            </h2>
            <div style={{ textAlign: 'right', fontSize: '11px', color: '#86868B', fontWeight: 700, textTransform: 'uppercase', marginBottom: '24px', marginRight: '4px' }}>
              ΓΡΑΜΜΑΤΙΚΗ & ΕΠΙΚΟΙΝΩΝΙΑ: {grammarDrillIndex + 1} / {grammarDrillPool.length}
            </div>

            <div className="game-container-card" style={{ padding: '32px' }}>
              {grammarFollowUpDrill && (
                <div style={{
                  background: 'linear-gradient(135deg, #F5F3FF 0%, #FDF2F8 100%)',
                  border: '1.5px solid #C4B5FD',
                  color: '#5B21B6',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  marginBottom: '18px',
                  fontSize: '13px',
                  fontWeight: 800,
                  textAlign: 'center'
                }}>
                  🎯 平行变式验证（检验刚才的语法解析是否真看懂 · 本题不额外增加总题数）
                </div>
              )}

              {/* Drill Header with Badges */}
              <div style={{ textAlign: 'center', marginBottom: '24px' }}>
                <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
                  <span style={{
                    fontSize: '11.5px',
                    fontWeight: 750,
                    background: 'rgba(0,113,227,0.1)',
                    color: '#0071E3',
                    padding: '4px 10px',
                    borderRadius: '6px'
                  }}>
                    {activeGrammarDrill.book_title} · 第 {activeGrammarDrill.unit} 单元
                  </span>
                  <span style={{
                    fontSize: '11.5px',
                    fontWeight: 750,
                    background: 'rgba(52,199,89,0.1)',
                    color: '#34C759',
                    padding: '4px 10px',
                    borderRadius: '6px'
                  }}>
                    {activeGrammarDrill.badge}
                  </span>
                  <span style={{
                    fontSize: '11.5px',
                    fontWeight: 800,
                    background: 'rgba(88,86,214,0.1)',
                    color: '#5856D6',
                    padding: '4px 10px',
                    borderRadius: '6px'
                  }}>
                    {activeGrammarDrill.drill_type === 'choice' ? '📝 【选择题】' :
                     activeGrammarDrill.drill_type === 'cloze' ? '✏️ 【填空题】' :
                     activeGrammarDrill.drill_type === 'qa' ? '💬 【情景问答】' : '🌐 【句子翻译】'}
                  </span>
                  <span style={{
                    fontSize: '11.5px',
                    fontWeight: 750,
                    background: 'rgba(255,149,0,0.1)',
                    color: '#D97706',
                    padding: '4px 10px',
                    borderRadius: '6px'
                  }}>
                    {activeGrammarDrill.skill_type === 'conjugation' ? '动词变位与时态' :
                     activeGrammarDrill.skill_type === 'declension' ? '名词/形容词变格' :
                     activeGrammarDrill.skill_type === 'dialogue' ? '情境交际金句' :
                     activeGrammarDrill.skill_type === 'syntax' ? '句式与同根词族' :
                     activeGrammarDrill.skill_type === 'article' ? '冠词的性数格' :
                     activeGrammarDrill.skill_type === 'contraction' ? '介词+冠词缩合' :
                     activeGrammarDrill.skill_type === 'pronoun' ? '人称代词强式与弱式' :
                     activeGrammarDrill.skill_type === 'fem_os' ? '-ος 结尾的阴性名词' :
                     activeGrammarDrill.skill_type === 'u1_exercise' ? '修辞与课本精练' : '微阅读理解'}
                  </span>
                </div>

                <div style={{
                  fontSize: '22px',
                  fontWeight: 800,
                  color: '#1D1D1F',
                  lineHeight: '1.45',
                  marginBottom: '10px',
                  whiteSpace: 'pre-line'
                }}>
                  {activeGrammarDrill.question}
                </div>
                <div style={{ fontSize: '14.5px', color: '#86868B', fontWeight: 550 }}>
                  考点：{activeGrammarDrill.translation}
                </div>
              </div>

              {/* Multi-Type Interaction Area */}
              {/* Type 1: Choice Question */}
              {activeGrammarDrill.drill_type === 'choice' && currentGrammarOptions.length > 0 && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '24px' }}>
                  {currentGrammarOptions.map((opt: string, idx: number) => {
                    const isSelected = selectedGrammarOption === opt;
                    const isCorrect = opt === activeGrammarDrill.answer;
                    
                    let btnBg = '#F2F2F7';
                    let btnColor = '#1D1D1F';
                    let btnBorder = '1.5px solid transparent';

                    if (isGrammarChecked) {
                      if (isCorrect) {
                        btnBg = 'rgba(52,199,89,0.15)';
                        btnColor = '#248A3D';
                        btnBorder = '1.5px solid #34C759';
                      } else if (isSelected && !isCorrect) {
                        btnBg = 'rgba(255,59,48,0.15)';
                        btnColor = '#FF3B30';
                        btnBorder = '1.5px solid #FF3B30';
                      }
                    } else if (isSelected) {
                      btnBg = 'rgba(0,113,227,0.1)';
                      btnColor = '#0071E3';
                      btnBorder = '1.5px solid #0071E3';
                    }

                    return (
                      <button
                        key={idx}
                        disabled={isGrammarChecked}
                        onClick={() => setSelectedGrammarOption(opt)}
                        style={{
                          padding: '16px',
                          borderRadius: '14px',
                          background: btnBg,
                          color: btnColor,
                          border: btnBorder,
                          fontSize: '16px',
                          fontWeight: 750,
                          cursor: isGrammarChecked ? 'default' : 'pointer',
                          transition: 'all 0.15s ease',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '8px',
                          boxShadow: isSelected && !isGrammarChecked ? '0 4px 12px rgba(0,113,227,0.15)' : 'none'
                        }}
                      >
                        <span>{opt}</span>
                        {isGrammarChecked && isCorrect && <Check size={18} color="#34C759" />}
                        {isGrammarChecked && isSelected && !isCorrect && <X size={18} color="#FF3B30" />}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Type 2: QA with Options */}
              {activeGrammarDrill.drill_type === 'qa' && currentGrammarOptions.length > 0 && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '10px', marginBottom: '24px' }}>
                  {currentGrammarOptions.map((opt: string, idx: number) => {
                    const isSelected = selectedGrammarOption === opt;
                    const isCorrect = opt === activeGrammarDrill.answer;
                    
                    let btnBg = '#F2F2F7';
                    let btnColor = '#1D1D1F';
                    let btnBorder = '1.5px solid transparent';

                    if (isGrammarChecked) {
                      if (isCorrect) {
                        btnBg = 'rgba(52,199,89,0.15)';
                        btnColor = '#248A3D';
                        btnBorder = '1.5px solid #34C759';
                      } else if (isSelected && !isCorrect) {
                        btnBg = 'rgba(255,59,48,0.15)';
                        btnColor = '#FF3B30';
                        btnBorder = '1.5px solid #FF3B30';
                      }
                    } else if (isSelected) {
                      btnBg = 'rgba(0,113,227,0.1)';
                      btnColor = '#0071E3';
                      btnBorder = '1.5px solid #0071E3';
                    }

                    return (
                      <button
                        key={idx}
                        disabled={isGrammarChecked}
                        onClick={() => setSelectedGrammarOption(opt)}
                        style={{
                          padding: '14px 20px',
                          borderRadius: '12px',
                          background: btnBg,
                          color: btnColor,
                          border: btnBorder,
                          fontSize: '15.5px',
                          fontWeight: 700,
                          textAlign: 'left',
                          cursor: isGrammarChecked ? 'default' : 'pointer',
                          transition: 'all 0.15s ease',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px'
                        }}
                      >
                        <span>{opt}</span>
                        {isGrammarChecked && isCorrect && <Check size={18} color="#34C759" />}
                        {isGrammarChecked && isSelected && !isCorrect && <X size={18} color="#FF3B30" />}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Type 3 & 4: Text Input for Cloze, Translate, or open QA */}
              {(activeGrammarDrill.drill_type === 'cloze' || activeGrammarDrill.drill_type === 'translate' || (activeGrammarDrill.drill_type === 'qa' && currentGrammarOptions.length === 0)) && (
                <div style={{ marginBottom: '24px' }}>
                  <div className="admin-input-group" style={{ marginBottom: '12px' }}>
                    <input
                      type="text"
                      placeholder={activeGrammarDrill.drill_type === 'cloze' ? '在此输入缺失的希腊语词汇/变位形式...' : '在此输入希腊语回答或翻译...'}
                      value={userGrammarInput}
                      onChange={e => setUserGrammarInput(e.target.value)}
                      className="admin-input"
                      disabled={isGrammarChecked}
                      style={{ width: '100%', padding: '16px', fontSize: '18px', fontWeight: 650, borderRadius: '12px' }}
                    />
                  </div>

                  {/* Greek Accents Virtual Toolbar */}
                  {!isGrammarChecked && (
                    <div style={{ display: 'flex', gap: '6px', justifyContent: 'center', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '12px', color: '#86868B', fontWeight: 600, display: 'flex', alignItems: 'center', marginRight: '4px' }}>
                        重音快捷输入：
                      </span>
                      {['ά', 'έ', 'ή', 'ί', 'ό', 'ύ', 'ώ', 'ς'].map(char => (
                        <button
                          key={char}
                          type="button"
                          onClick={() => setUserGrammarInput(prev => prev + char)}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '6px',
                            background: '#F2F2F7',
                            border: '1px solid #E5E5EA',
                            fontSize: '14px',
                            fontWeight: 700,
                            color: '#0071E3',
                            cursor: 'pointer'
                          }}
                        >
                          {char}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Checked Feedback Banner */}
              {isGrammarChecked && (
                <div style={{
                  background: isGrammarCorrect ? 'rgba(52,199,89,0.1)' : 'rgba(255,59,48,0.1)',
                  color: isGrammarCorrect ? '#34C759' : '#FF3B30',
                  padding: '16px 20px',
                  borderRadius: '12px',
                  marginBottom: '20px',
                  fontWeight: 'bold',
                  border: isGrammarCorrect ? '1px solid rgba(52,199,89,0.25)' : '1px solid rgba(255,59,48,0.25)'
                }}>
                  <p style={{ margin: 0, fontSize: '16px' }}>
                    {isGrammarCorrect
                      ? (grammarFollowUpDrill ? '🎉 同类追问一次攻克！你已经真正吃透这条语法啦！' : '🎉 回答正确！')
                      : (grammarFollowUpDrill ? '❌ 这道平行题也选错了，请再细看一遍下方规律总结' : '❌ 回答错误 · 请先看懂下方解析，再做 1 道同类题过关')}
                  </p>
                  <p style={{ color: '#1D1D1F', fontSize: '14.5px', marginTop: '6px', fontWeight: 650 }}>
                    标准答案 / Σωστή Απάντηση: <span style={{ color: '#0071E3' }}>{activeGrammarDrill.answer}</span>
                  </p>
                </div>
              )}

              {/* Action Buttons */}
              <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', marginBottom: '16px', flexWrap: 'wrap', alignItems: 'center' }}>
                {!isGrammarChecked ? (
                  <>
                    <button
                      type="button"
                      onClick={handleSkipGrammarDrill}
                      className="btn-premium"
                      style={{
                        padding: '12px 20px',
                        fontSize: '15px',
                        background: '#F5F5F7',
                        border: '1px solid rgba(0,0,0,0.12)',
                        color: '#515154',
                        fontWeight: 700
                      }}
                      title={grammarFollowUpDrill ? '跳过这道同类巩固追问，继续下一题' : '跳过就不算做完：这个模块今天拿不到绿对勾，首页会挂一个红圈，得回来把它补上'}
                    >
                      {grammarFollowUpDrill ? '⏭️ 跳过追问' : '⏭️ 跳过此题'}
                    </button>
                    <button
                      disabled={
                        (activeGrammarDrill.drill_type === 'choice' || (activeGrammarDrill.drill_type === 'qa' && currentGrammarOptions.length > 0))
                          ? !selectedGrammarOption
                          : !userGrammarInput.trim()
                      }
                      onClick={() => {
                        let correct = false;
                        if (activeGrammarDrill.drill_type === 'choice' || (activeGrammarDrill.drill_type === 'qa' && currentGrammarOptions.length > 0)) {
                          correct = (selectedGrammarOption === activeGrammarDrill.answer);
                        } else {
                          const normUser = grammarNormKey(userGrammarInput);
                          const isTranslateOrQa =
                            activeGrammarDrill.drill_type === 'translate' ||
                            activeGrammarDrill.drill_type === 'qa' ||
                            !String(activeGrammarDrill.question || '').includes('____');
                          const approved = [
                            ...(alternativeTranslations[cleanGreekForComparison(activeGrammarDrill.answer || '')] || []),
                            ...(alternativeTranslations[cleanGreekForComparison(activeGrammarDrill.question || '')] || []),
                          ];
                          const allTargets = [
                            activeGrammarDrill.answer || '',
                            ...(activeGrammarDrill.acceptable_answers || []),
                            ...approved,
                          ].filter(Boolean);
                          for (const alt of allTargets) {
                            const normAlt = grammarNormKey(alt);
                            if ((normUser === normAlt && normUser.length > 0) || isGrammarClozeMatch(userGrammarInput, alt)) {
                              correct = true;
                              break;
                            }
                            if (isTranslateOrQa && (isFuzzyGreekMatch(userGrammarInput, alt) || isGreekSentenceClose(userGrammarInput, alt))) {
                              correct = true;
                              break;
                            }
                          }
                        }

                        setIsGrammarChecked(true);
                        setIsGrammarCorrect(correct);
                        if (!grammarFollowUpDrill) {
                          const nextScore = correct ? grammarDrillScore + 1 : grammarDrillScore;
                          if (correct) {
                            setGrammarDrillScore(nextScore);
                            setGrammarWrongUnlockAt(0);
                          } else {
                            setShowGrammarTip(true);
                            setShowGrammarAnswer(true);
                            setGrammarWrongUnlockAt(Date.now() + 3000);
                            setGateTick(Date.now());
                          }
                          noteQuestionDone('grammar_drill', currentGrammarDrill?.id, false);
                          logAnswer(
                            'grammar_drill',
                            String(activeGrammarDrill.question || activeGrammarDrill.id || '').slice(0, 40),
                            correct,
                            showGrammarTip,
                            {
                              a: correct ? (selectedGrammarOption || userGrammarInput.trim()) : undefined,
                              bfId: (activeGrammarDrill as any)?.bfId,
                            }
                          );
                          recordPracticeProgress('grammar_drill', {
                            doneId: currentGrammarDrill?.id,
                            index: grammarDrillIndex + 1,
                            score: nextScore,
                          });
                        } else {
                          if (!correct) {
                            setShowGrammarTip(true);
                            setShowGrammarAnswer(true);
                            setGrammarWrongUnlockAt(Date.now() + 2500);
                            setGateTick(Date.now());
                          } else {
                            setGrammarWrongUnlockAt(0);
                          }
                          logAnswer(
                            'grammar_drill',
                            String(activeGrammarDrill.question || activeGrammarDrill.id || '').slice(0, 40),
                            correct,
                            showGrammarTip,
                            {
                              a: correct ? (selectedGrammarOption || userGrammarInput.trim()) : undefined,
                              fu: true,
                            }
                          );
                        }
                      }}
                      data-primary-action
                      className="btn-premium btn-blue-filled"
                      style={{
                        padding: '12px 36px',
                        fontSize: '16px',
                        fontWeight: 700,
                        opacity: (
                          (activeGrammarDrill.drill_type === 'choice' || (activeGrammarDrill.drill_type === 'qa' && currentGrammarOptions.length > 0))
                            ? selectedGrammarOption
                            : userGrammarInput.trim()
                        ) ? 1 : 0.5,
                        cursor: (
                          (activeGrammarDrill.drill_type === 'choice' || (activeGrammarDrill.drill_type === 'qa' && currentGrammarOptions.length > 0))
                            ? selectedGrammarOption
                            : userGrammarInput.trim()
                        ) ? 'pointer' : 'not-allowed'
                      }}
                    >
                      确认提交 / Έλεγχος
                    </button>
                  </>
                ) : (
                  (() => {
                    const waitSec = !isGrammarCorrect ? Math.max(0, Math.ceil((grammarWrongUnlockAt - gateTick) / 1000)) : 0;
                    const locked = waitSec > 0;
                    const needFollowUp = !isGrammarCorrect && !grammarFollowUpDrill && !!pickParallelGrammarFollowUp(currentGrammarDrill);
                    return (
                      <button
                        disabled={locked}
                        onClick={() => {
                          if (locked) return;
                          if (needFollowUp) {
                            const fu = pickParallelGrammarFollowUp(currentGrammarDrill);
                            if (fu) {
                              setGrammarFollowUpDrill(fu);
                              setSelectedGrammarOption(null);
                              setUserGrammarInput('');
                              setIsGrammarChecked(false);
                              setIsGrammarCorrect(false);
                              setShowGrammarTip(false);
                              setShowGrammarAnswer(false);
                              setQStartAt(Date.now());
                              questionStartRef.current = Date.now();
                              return;
                            }
                          }
                          setGrammarFollowUpDrill(null);
                          setGrammarWrongUnlockAt(0);
                          bumpModuleStep('grammar_drill');
                          noteQuestionDone('grammar_drill', currentGrammarDrill?.id, false);
                          if (grammarDrillIndex + 1 < grammarDrillPool.length) {
                            recordPracticeProgress('grammar_drill', {
                              doneId: currentGrammarDrill?.id,
                              index: grammarDrillIndex + 1,
                              score: grammarDrillScore,
                            });
                            setGrammarDrillIndex(prev => prev + 1);
                            setSelectedGrammarOption(null);
                            setUserGrammarInput('');
                            setIsGrammarChecked(false);
                            setIsGrammarCorrect(false);
                            setShowGrammarTip(false);
                            setShowGrammarAnswer(false);
                          } else {
                            handleGameComplete(grammarDrillScore * 15, grammarDrillPool.length);
                            setActiveModule('dashboard');
                          }
                        }}
                        data-primary-action
                        className="btn-premium btn-blue-filled"
                        style={{
                          background: locked
                            ? '#94A3B8'
                            : needFollowUp
                              ? 'linear-gradient(135deg, #7C3AED 0%, #2563EB 100%)'
                              : (isGrammarCorrect ? '#34C759' : '#0071E3'),
                          borderColor: locked ? '#94A3B8' : (isGrammarCorrect ? '#34C759' : '#0071E3'),
                          padding: '12px 32px',
                          fontSize: '15.5px',
                          fontWeight: 750,
                          cursor: locked ? 'not-allowed' : 'pointer',
                        }}
                      >
                        {locked
                          ? `📖 请先细读下方语法解析 (${waitSec}s)`
                          : needFollowUp
                            ? '🎯 看懂解析了，做 1 道同类题验证过关 →'
                            : (grammarDrillIndex + 1 < grammarDrillPool.length ? '下一题 / Επόμενο →' : '完成特训 / Τέλος 🎉')}
                      </button>
                    );
                  })()
                )}
              </div>

              {/* Detailed Grammar Tip & Error Report */}
              <div style={{ marginTop: '20px', borderTop: '1px solid #E5E5EA', paddingTop: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                {(() => {
                  const gate = hintGate(0, 0);
                  const tried = gate.unlocked || isGrammarChecked;
                  const lockLabel = gateLabel(gate, '提示');
                  return (
                    <button
                      onClick={() => {
                        if (!tried) return;
                        if (showGrammarTip) setShowGrammarTip(false);
                        else openHint(0, setShowGrammarTip);
                      }}
                      disabled={!tried}
                      title={tried ? '' : lockLabel}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: tried ? '#0071E3' : '#AEAEB2',
                        fontSize: '13px',
                        fontWeight: 650,
                        cursor: tried ? 'pointer' : 'not-allowed',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px'
                      }}
                    >
                      {!tried ? lockLabel
                        : `💡 ${showGrammarTip ? '收起提示' : '查看提示 / Συμβουλή'}`}
                    </button>
                  );
                })()}

                <button
                  onClick={() => handleReportFeedback(
                    activeGrammarDrill.id,
                    activeGrammarDrill.question,
                    activeGrammarDrill.answer,
                    selectedGrammarOption || userGrammarInput || '未作答'
                  )}
                  disabled={isFeedbackSubmitted(activeGrammarDrill?.id)}
                  style={{
                    background: isFeedbackSubmitted(activeGrammarDrill?.id) ? 'rgba(0,0,0,0.05)' : 'rgba(255,149,0,0.08)',
                    border: '1px solid rgba(255,149,0,0.2)',
                    color: isFeedbackSubmitted(activeGrammarDrill?.id) ? '#86868B' : '#D97706',
                    fontSize: '12px',
                    fontWeight: 650,
                    padding: '4px 10px',
                    borderRadius: '6px',
                    cursor: isFeedbackSubmitted(activeGrammarDrill?.id) ? 'default' : 'pointer'
                  }}
                >
                  {isFeedbackSubmitted(activeGrammarDrill?.id) ? '✓ 已上报' : '💡 错题反馈 / 报错'}
                </button>
              </div>

              {showGrammarTip && (
                <div className="animate-fade-in" style={{
                  marginTop: '12px',
                  background: '#F8F9FA',
                  borderLeft: '4px solid #0071E3',
                  borderRadius: '8px',
                  padding: '12px 16px',
                  fontSize: '13px',
                  lineHeight: '1.5',
                  color: '#1D1D1F'
                }}>
                  {renderHintWithAnswer(
                    getGuidingHint({
                      greek: activeGrammarDrill.answer,
                      chinese: activeGrammarDrill.translation,
                      isGrammar: true,
                      hideLetterHint: activeGrammarDrill.drill_type === 'choice',
                      detailed_tip: activeGrammarDrill.detailed_tip,
                      answer: activeGrammarDrill.answer,
                    }, 'greek'),
                    `标准答案：${activeGrammarDrill.answer}\n\n${activeGrammarDrill.detailed_tip || ''}`.trim(),
                    showGrammarAnswer || isGrammarChecked,
                    () => setShowGrammarAnswer(true),
                    answerGate(0, 0)
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 9.1 Fallback / Completion Screen for Grammar Drills */}
        {activeModule === 'grammar_drill' && (!activeGrammarDrill || grammarDrillIndex >= grammarDrillPool.length) && (
          <div className="game-module animate-fade-in" style={{ maxWidth: '680px', width: '100%', textAlign: 'center', padding: '40px 20px' }}>
            <div className="game-container-card" style={{ padding: '40px 24px' }}>
              <div style={{ fontSize: '48px', marginBottom: '16px' }}>🏛️</div>
              <h3 style={{ fontSize: '24px', fontWeight: 800, color: '#1D1D1F', marginBottom: '8px' }}>
                今日单元语法与情景特训已全部完成！
              </h3>
              <p style={{ color: '#86868B', fontSize: '15px', marginBottom: '24px' }}>
                你已成功攻坚今日所有核心变位、名词变格与生活情境金句，语言能力持续飞跃！
              </p>
              <button 
                data-timer-guard-ignore="true"
                onClick={() => setActiveModule('dashboard')}
                data-primary-action
                className="btn-premium btn-blue-filled"
                style={{ padding: '12px 32px', fontSize: '16px' }}
              >
                返回主面板 / Επιστροφή
              </button>
            </div>
          </div>
        )}
        {/* 实时正确率进度条（在九大日常模块作答时常驻下方，支持黄金十二宫沙漏单题撤销重做） */}
        {activeModule !== 'dashboard' && (() => {
          void answerLogTick;
          const modKeyMap: Record<string, { logKeys: string[]; label: string; target?: number }> = {
            matching: { logKeys: ['matching'], label: '配对连连看', target: matchingPool.length || MATCHING_PER_DAY },
            spelling: { logKeys: ['spelling'], label: '拼字大作战', target: spellingPool.length || 24 },
            quiz: { logKeys: ['quiz', 'cloze', 'quiz_grammar'], label: '词义选择题', target: quizPool.length || 30 },
            truefalse: { logKeys: ['tf'], label: '词义判断题', target: tfPool.length || TF_PER_DAY },
            translation_gr_zh: { logKeys: ['grzh'], label: '希→中翻译', target: translationGrZhPool.length || TRANS_GR_ZH_PER_DAY },
            translation_zh_gr: { logKeys: ['zhgr'], label: '中→希翻译', target: translationZhGrPool.length || TRANS_ZH_GR_PER_DAY },
            glossary_review: { logKeys: ['glossary'], label: '单词表默写', target: glossaryReviewPool.length || 24 },
            grammar_drill: { logKeys: ['grammar_drill'], label: '语法与句型特训', target: grammarDrillPool.length || DRILLS_PER_DAY },
          };
          const meta = modKeyMap[activeModule];
          if (!meta) return null;
          const todayS = getGreeceDateString();
          const modLogs = (answerLogRef.current || []).filter(
            (e: any) =>
              e &&
              e.d === todayS &&
              !e.fu &&
              !e.s &&
              !e.extra &&
              !e.hg &&
              meta.logKeys.includes(String(e.m || ''))
          );
          const okCnt = modLogs.filter((e: any) => e.ok).length;
          const hourglassCount = score >= GOLD_SAINT_UNLOCK_XP ? goldSanctuary.items.hourglass : 0;

          let canUseHourglass = false;
          let onUseHourglass: (() => void) | undefined;

          if (hourglassCount > 0 && !isMakeup(activeModule)) {
            const spendHourglass = (): boolean => {
              const nextS = consumeHourglassInSanctuary(goldSanctuaryRef.current, todayS, score);
              if (!nextS) return false;
              goldSanctuaryRef.current = nextS;
              setGoldSanctuary(nextS);
              saveSharedState({ gold_saint_sanctuary: nextS });
              return true;
            };

            if (
              activeModule === 'truefalse' &&
              currentTfWord &&
              tfChecked &&
              !tfIsCorrect &&
              !isQuestionHourglassUsed('truefalse', currentTfWord.id)
            ) {
              canUseHourglass = true;
              onUseHourglass = () => {
                if (!spendHourglass()) return;
                undoLatestWrongLog(['tf'], currentTfWord.word_greek);
                recordPracticeProgress('truefalse', {
                  undoneId: currentTfWord.id,
                  unfailId: currentTfWord.id,
                  hourglassId: currentTfWord.id,
                  index: tfIndex,
                });
                setTfChecked(false);
                setUserTfChoice(null);
                setTfIsCorrect(false);
                setTfWrongUnlockAt(0);
                setShowTip(false);
                setShowAnswer(false);
              };
            } else if (
              activeModule === 'quiz' &&
              currentQuizWord &&
              (quizMistakes > 0 || isQuestionLockedFailed('quiz', currentQuizWord.id)) &&
              !isQuestionHourglassUsed('quiz', currentQuizWord.id)
            ) {
              canUseHourglass = true;
              onUseHourglass = () => {
                if (!spendHourglass()) return;
                if (answerChecked) {
                  undoLatestWrongLog(['quiz', 'cloze', 'quiz_grammar'], currentQuizWord.word_greek);
                }
                recordPracticeProgress('quiz', {
                  undoneId: currentQuizWord.id,
                  unfailId: currentQuizWord.id,
                  hourglassId: currentQuizWord.id,
                  index: quizIndex,
                });
                setSelectedOption(null);
                setAnswerChecked(false);
                setQuizMistakes(0);
                setWrongOptionsSelected([]);
                setShowTip(false);
                setShowAnswer(false);
              };
            } else if (
              activeModule === 'spelling' &&
              currentSpellingWord &&
              (spellingMistakes > 0 || isQuestionLockedFailed('spelling', currentSpellingWord.id)) &&
              !isQuestionHourglassUsed('spelling', currentSpellingWord.id)
            ) {
              canUseHourglass = true;
              onUseHourglass = () => {
                if (!spendHourglass()) return;
                if (isCurrentSpellingCompleted) {
                  undoLatestWrongLog(['spelling'], currentSpellingWord.word_greek);
                }
                recordPracticeProgress('spelling', {
                  undoneId: currentSpellingWord.id,
                  unfailId: currentSpellingWord.id,
                  hourglassId: currentSpellingWord.id,
                  index: spellingIndex,
                });
                setSpellText('');
                setSpellingCompleted(false);
                setSpellingCompletedKey(null);
                setSpellingMistakes(0);
                setSpellingWrongFlash(false);
                setSpellingChecking(false);
                setSpellingFeedback(null);
                setSpellingWrongList([]);
                setShowTip(false);
                setShowAnswer(false);
              };
            } else if (
              activeModule === 'translation_gr_zh' &&
              currentTransGrZh &&
              !isQuestionHourglassUsed('translation_gr_zh', currentTransGrZh.id)
            ) {
              const mr = (currentTransGrZh as any).microReading;
              const mrWrong = mr && microReadSelectedOpt !== null && microReadSelectedOpt !== mr.answerIndex;
              const normalWrong =
                !mr &&
                (transGrZhMistakes > 0 ||
                  isQuestionLockedFailed('translation_gr_zh', currentTransGrZh.id) ||
                  (transGrZhChecked && !isCorrectTransGrZh));
              if (mrWrong || normalWrong) {
                canUseHourglass = true;
                onUseHourglass = () => {
                  if (!spendHourglass()) return;
                  if (mrWrong || transGrZhChecked || attemptLogRef.current.logged) {
                    undoLatestWrongLog(
                      ['grzh'],
                      currentTransGrZh.wordGreek || currentTransGrZh.greek || String(currentTransGrZh.id || '')
                    );
                  }
                  recordPracticeProgress('translation_gr_zh', {
                    undoneId: currentTransGrZh.id,
                    unfailId: currentTransGrZh.id,
                    hourglassId: currentTransGrZh.id,
                    index: transGrZhIndex,
                  });
                  attemptLogRef.current = { logged: false, wrong: [] };
                  setMicroReadSelectedOpt(null);
                  setUserTransGrZhInput('');
                  setTransGrZhChecked(false);
                  setIsCorrectTransGrZh(false);
                  setTransGrZhWrongAttempt(false);
                  setTransGrZhMistakes(0);
                  setShowTip(false);
                  setShowAnswer(false);
                  setAttemptNote({
                    kind: 'other',
                    text: '🔄 时空逆转沙漏已生效！本次失误已撤销，请认真再作答一次！',
                  });
                };
              }
            } else if (
              activeModule === 'translation_zh_gr' &&
              currentTransZhGr &&
              (transZhGrMistakes > 0 ||
                isQuestionLockedFailed('translation_zh_gr', currentTransZhGr.id) ||
                (transZhGrChecked && !isCorrectTransZhGrInput)) &&
              !isQuestionHourglassUsed('translation_zh_gr', currentTransZhGr.id)
            ) {
              canUseHourglass = true;
              onUseHourglass = () => {
                if (!spendHourglass()) return;
                const isGrammarItem = !!(currentTransZhGr as any)?.isGrammar;
                const zhgrLogLabel = isGrammarItem
                  ? String(currentTransZhGr.word_greek || currentTransZhGr.greek || '').split('\n')[0]
                  : String(currentTransZhGr.greek || '').split('\n')[0];
                if (transZhGrChecked || attemptLogRef.current.logged) {
                  undoLatestWrongLog(['zhgr'], zhgrLogLabel);
                }
                recordPracticeProgress('translation_zh_gr', {
                  undoneId: currentTransZhGr.id,
                  unfailId: currentTransZhGr.id,
                  hourglassId: currentTransZhGr.id,
                  index: transZhGrIndex,
                });
                attemptLogRef.current = { logged: false, wrong: [] };
                setUserTransZhGrInput('');
                setTransZhGrChecked(false);
                setIsCorrectTransZhGrInput(false);
                setTransZhGrWrongAttempt(false);
                setTransZhGrMistakes(0);
                setShowTip(false);
                setShowAnswer(false);
                setAttemptNote({
                  kind: 'other',
                  text: '🔄 时空逆转沙漏已生效！本次失误已撤销，请认真再作答一次！',
                });
              };
            } else if (
              activeModule === 'glossary_review' &&
              currentGlossaryWord &&
              (glossaryMistakes > 0 ||
                isQuestionLockedFailed('glossary_review', currentGlossaryWord.id) ||
                (glossaryChecked && !isCorrectGlossaryInput)) &&
              !isQuestionHourglassUsed('glossary_review', currentGlossaryWord.id)
            ) {
              canUseHourglass = true;
              onUseHourglass = () => {
                if (!spendHourglass()) return;
                if (glossaryChecked || attemptLogRef.current.logged) {
                  undoLatestWrongLog(['glossary'], currentGlossaryWord.word_greek || '');
                }
                recordPracticeProgress('glossary_review', {
                  undoneId: currentGlossaryWord.id,
                  unfailId: currentGlossaryWord.id,
                  hourglassId: currentGlossaryWord.id,
                  index: glossaryIndex,
                });
                attemptLogRef.current = { logged: false, wrong: [] };
                setUserGlossaryInput('');
                setGlossaryChecked(false);
                setIsCorrectGlossaryInput(false);
                setIsGlossaryRevealed(false);
                setGlossaryWrongAttempt(false);
                setGlossaryMistakes(0);
                setShowGlossaryTip(false);
                setAttemptNote({
                  kind: 'other',
                  text: '🔄 时空逆转沙漏已生效！本次失误已撤销，请认真再作答一次！',
                });
              };
            } else if (
              activeModule === 'grammar_drill' &&
              currentGrammarDrill &&
              !grammarFollowUpDrill &&
              isGrammarChecked &&
              !isGrammarCorrect &&
              !isQuestionHourglassUsed('grammar_drill', currentGrammarDrill.id)
            ) {
              canUseHourglass = true;
              onUseHourglass = () => {
                if (!spendHourglass()) return;
                undoLatestWrongLog(
                  ['grammar_drill'],
                  String(currentGrammarDrill.question || currentGrammarDrill.id || '')
                );
                recordPracticeProgress('grammar_drill', {
                  undoneId: currentGrammarDrill.id,
                  unfailId: currentGrammarDrill.id,
                  hourglassId: currentGrammarDrill.id,
                  index: grammarDrillIndex,
                });
                setIsGrammarChecked(false);
                setIsGrammarCorrect(false);
                setSelectedGrammarOption(null);
                setUserGrammarInput('');
                setShowGrammarTip(false);
                setShowGrammarAnswer(false);
                setGrammarWrongUnlockAt(0);
              };
            }
          }

          return (
            <div style={{ maxWidth: 680, margin: '18px auto 0 auto' }}>
              <LiveAccuracyBar
                label={meta.label}
                correct={okCnt}
                total={modLogs.length}
                targetPct={75}
                minRequired={6}
                goalTarget={meta.target}
                hourglassCount={hourglassCount}
                canUseHourglass={canUseHourglass}
                onUseHourglass={onUseHourglass}
              />
            </div>
          );
        })()}
      </main>

      {/* Premium Footer with Parent Portal Link */}
      <footer style={{
        padding: '24px 16px 40px 16px',
        textAlign: 'center',
        borderTop: '1px solid rgba(0, 0, 0, 0.05)',
        marginTop: '40px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '12px'
      }}>
        <p style={{ fontSize: '12px', color: '#86868B', margin: 0, fontWeight: 500 }}>
          © 2026 Leon Greek Coach · 智能希腊语自适应学习空间
        </p>
        <button 
          onClick={() => window.location.href = '/admin'}
          style={{
            background: 'rgba(255, 149, 0, 0.08)',
            color: '#FF9500',
            border: '1px solid rgba(255, 149, 0, 0.2)',
            borderRadius: '12px',
            padding: '8px 24px',
            fontSize: '13px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            cursor: 'pointer',
            boxShadow: '0 4px 12px rgba(255, 149, 0, 0.05)',
            transition: 'all 0.2s ease'
          }}
          className="parent-portal-footer-btn"
        >
          <Settings size={14} />
          <span>进入家长控制后台 | Διαχείριση Γονέων</span>
        </button>
      </footer>

      {/* 4. Score Rules & 12 Gold Saints Level Progress Modal */}
      {showRulesModal && (
        <LevelRulesModal
          score={score}
          dailyRewardClaimedToday={Boolean(
            JSON.parse(localStorage.getItem('leon_daily_rewards_awarded') || '{}')[selectedDateStr]
          )}
          onClose={() => setShowRulesModal(false)}
        />
      )}
      {false && (() => {
        const currentLevel = getLevelInfo(score);
        return (
          <div style={{
            position: 'fixed',
            top: 0,
            left: 0,
            width: '100vw',
            height: '100vh',
            background: 'rgba(0,0,0,0.4)',
            backdropFilter: 'blur(10px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '20px'
          }}>
            <div style={{
              background: '#FFFFFF',
              borderRadius: '30px',
              maxWidth: '600px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              boxShadow: '0 20px 50px rgba(0,0,0,0.15)',
              border: '1px solid rgba(255,255,255,0.8)',
              display: 'flex',
              flexDirection: 'column',
              position: 'relative',
              animation: 'modalSlideIn 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards'
            }}>
              <style>{`
                @keyframes modalSlideIn {
                  from { opacity: 0; transform: translateY(30px) scale(0.95); }
                  to { opacity: 1; transform: translateY(0) scale(1); }
                }
              `}</style>
              
              <div style={{
                padding: '24px 32px',
                borderBottom: '1px solid rgba(0,0,0,0.06)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center'
              }}>
                <div>
                  <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#1D1D1F', margin: 0 }}>
                    积分规则 & 升级进度
                  </h3>
                  <span style={{ fontSize: '11px', color: '#86868B', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Κανόνες Πόντων & Πρόοδος Αναβάθμισης
                  </span>
                </div>
                <button 
                  onClick={() => setShowRulesModal(false)}
                  style={{
                    background: '#F5F5F7',
                    border: 'none',
                    borderRadius: '50%',
                    width: '32px',
                    height: '32px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    color: '#86868B'
                  }}
                >
                  <X size={16} />
                </button>
              </div>

              <div style={{ padding: '32px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
                
                <div style={{
                  background: 'linear-gradient(135deg, rgba(0,113,227,0.02), rgba(129,140,248,0.02))',
                  border: '1px solid rgba(0,113,227,0.06)',
                  borderRadius: '20px',
                  padding: '20px',
                  display: 'flex',
                  gap: '12px'
                }}>
                  <Award size={24} style={{ color: '#0071E3', flexShrink: 0, marginTop: '2px' }} />
                  <div>
                    <h4 style={{ fontSize: '14px', fontWeight: 700, color: '#1D1D1F', margin: '0 0 6px 0' }}>今日积分奖励规则（每日满分 20 XP）</h4>
                    <p style={{ fontSize: '13px', color: '#48484B', lineHeight: 1.6, margin: 0 }}>
                      1. 每日网站刷题（完成全部九大必做特训模块，含示范中学双主科专项）：<strong>+4 XP</strong><br />
                      2. 希腊历史故事（听 1 集及以上）：<strong>+1 XP</strong><br />
                      3. 完成 3 次背单词打卡，并背完当天英语单词：<strong>+4 XP</strong>；3 次累计满 30 分钟再加 <strong>+1 XP</strong><br />
                      4. 三大攻坚区块全部完成且满 40 分钟/区块（共 120 分钟），并做完区块四英语：<strong>+10 XP</strong>
                    </p>
                    <p style={{ fontSize: '12px', color: '#86868B', lineHeight: 1.5, margin: '6px 0 0 0', fontStyle: 'italic' }}>
                      * 连续每日 20 分满分触发 Combo 倍率：第 1 天 1.0×（20 分），第 2 天 1.1×（22 分），每天 +0.1×，第 11 天起锁定 2.0×（40 分）；若断签则回第 1 天 1.0× 重新开始。
                    </p>
                  </div>
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: '8px' }}>
                    <div>
                      <span style={{ fontSize: '12px', color: '#86868B', fontWeight: 600 }}>当前等级段位</span>
                      <div style={{ fontSize: '15px', fontWeight: 800, color: '#1D1D1F', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <span>{currentLevel.icon} {currentLevel.name}</span>
                        <span style={{ fontSize: '11px', color: '#86868B', fontWeight: 550 }}>({currentLevel.nameEl})</span>
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <span style={{ fontSize: '16px', fontWeight: 850, color: '#0071E3' }}>{score} XP</span>
                      {score <= currentLevel.maxPoints && currentLevel.maxPoints < 99999 ? (
                        <span style={{ display: 'block', fontSize: '11px', color: '#86868B', fontWeight: 600 }}>
                          距离升星还差 {currentLevel.maxPoints - score + 1} 分
                        </span>
                      ) : (
                        <span style={{ display: 'block', fontSize: '11px', color: '#FFD700', fontWeight: 700 }}>
                          已达终极至尊星耀段位！
                        </span>
                      )}
                    </div>
                  </div>
                  
                  <div style={{
                    background: '#F5F5F7',
                    height: '14px',
                    borderRadius: '980px',
                    overflow: 'hidden',
                    position: 'relative',
                    border: '1px solid rgba(0,0,0,0.03)'
                  }}>
                    <div style={{
                      background: currentLevel.gradient,
                      width: `${currentLevel.maxPoints >= 99999 ? 100 : Math.min(100, Math.max(5, ((score - currentLevel.minPoints) / Math.max(1, currentLevel.maxPoints - currentLevel.minPoints + 1)) * 100))}%`,
                      height: '100%',
                      borderRadius: '980px',
                      transition: 'width 0.5s ease-out',
                      boxShadow: `0 0 8px ${currentLevel.glowColor}`
                    }} />
                  </div>
                </div>

                <div>
                  <h4 style={{ fontSize: '13px', fontWeight: 700, color: '#86868B', margin: '0 0 12px 0', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    等级段位划分 | Επίπεδα
                  </h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {LEVELS.map((lvl, lIdx) => {
                      const isCurrent = currentLevel.name === lvl.name;
                      return (
                        <div key={lIdx} style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '10px 16px',
                          borderRadius: '14px',
                          background: isCurrent ? 'rgba(0,113,227,0.05)' : '#F8F9FA',
                          border: isCurrent ? '1.5px solid #0071E3' : '1px solid rgba(0,0,0,0.03)',
                          boxShadow: isCurrent ? '0 4px 12px rgba(0,113,227,0.08)' : 'none'
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                            <span style={{ fontSize: '16px', letterSpacing: '0.5px', flexShrink: 0 }}>{lvl.icon}</span>
                            <span style={{ fontSize: '13.5px', fontWeight: isCurrent ? 700 : 600, color: '#1D1D1F', whiteSpace: 'nowrap' }}>
                              {lvl.name} {isCurrent && <span style={{ fontSize: '10px', color: '#0071E3', fontWeight: 700, background: 'rgba(0,113,227,0.1)', padding: '2px 6px', borderRadius: '4px', marginLeft: '4px' }}>当前段位</span>}
                            </span>
                          </div>
                          <span style={{ fontSize: '13px', fontWeight: 700, color: isCurrent ? '#0071E3' : '#6E6E73' }}>
                            {lvl.range}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

              </div>
            </div>
          </div>
        );
      })()}

      {/* ===== 报错弹窗（原生 <dialog>）：允许自填/修改「我想写的答案」，带超时 REST 兜底与清晰状态提示 ===== */}
      <dialog
        ref={feedbackDialogRef}
        className="feedback-modal-dialog"
        aria-labelledby="feedback-dialog-title"
        onCancel={(e) => {
          e.preventDefault();
          closeFeedbackModal();
        }}
        onPointerDown={(e) => {
          const dlg = feedbackDialogRef.current;
          if (!dlg) return;
          const r = dlg.getBoundingClientRect();
          feedbackBackdropPressedRef.current =
            e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        }}
        onPointerUp={(e) => {
          const dlg = feedbackDialogRef.current;
          if (!dlg || !feedbackBackdropPressedRef.current) return;
          feedbackBackdropPressedRef.current = false;
          const r = dlg.getBoundingClientRect();
          const isOutside =
            e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
          if (isOutside) closeFeedbackModal();
        }}
      >
        {feedbackCtx && (
          <div style={{ padding: '22px' }}>
            <h1 id="feedback-dialog-title" style={{ margin: '0 0 6px', fontSize: '18px', fontWeight: 800, color: '#1D1D1F' }}>
              🚩 这道题怎么了？
            </h1>
            <div style={{ fontSize: '12.5px', color: '#86868B', marginBottom: '14px', lineHeight: 1.55 }}>
              {/* 2026-09-27: 孩子这边绝不印题目和标准答案，只展示和收集孩子自己的想法。 */}
              报错不会显示答案。真的不会做，可以点「跳过此题」。
            </div>

            {/* 允许孩子直接填写或修改自己认为对的答案（彻底解决拼字题「我想写的写不上去」痛点） */}
            <div style={{ marginBottom: '12px' }}>
              <label
                htmlFor="feedback-typed-answer"
                style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#1D1D1F', marginBottom: '5px' }}
              >
                ✍️ 你填的 / 你认为对的答案（可直接补写或修改）
              </label>
              <input
                id="feedback-typed-answer"
                type="text"
                name="feedback_typed_answer"
                value={feedbackTypedAnswer}
                onChange={(e) => {
                  setFeedbackTypedAnswer(e.target.value.slice(0, 120));
                  if (feedbackSubmitError) setFeedbackSubmitError(null);
                }}
                disabled={feedbackSubmitting}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="例如：συνεργάζομαι / πινακίδα / 你的中文或希腊语答案"
                style={{
                  width: '100%', boxSizing: 'border-box', minHeight: '46px',
                  padding: '10px 12px', fontSize: '16px', fontWeight: 600,
                  borderRadius: '10px', border: '1.5px solid #D2D2D7',
                  color: '#1D1D1F', background: '#FBFBFD', fontFamily: 'inherit',
                }}
              />
            </div>

            {feedbackSubmitError && (
              <div
                role="alert"
                style={{
                  marginBottom: '12px', padding: '10px 12px', borderRadius: '10px',
                  background: '#FFF1F0', border: '1px solid #FFCCC7',
                  color: '#B91C1C', fontSize: '13px', fontWeight: 600, lineHeight: 1.5,
                }}
              >
                ⚠️ {feedbackSubmitError}
              </div>
            )}

            <button
              type="button"
              onClick={() => void submitFeedback('alt_answer')}
              disabled={feedbackSubmitting || !isRealTypedAnswer(feedbackTypedAnswer)}
              style={{
                width: '100%', textAlign: 'left', padding: '13px 14px', marginBottom: '10px',
                borderRadius: '12px', border: '1px solid #D2D2D7',
                background: !feedbackSubmitting && isRealTypedAnswer(feedbackTypedAnswer) ? '#FFF' : '#F5F5F7',
                cursor: !feedbackSubmitting && isRealTypedAnswer(feedbackTypedAnswer) ? 'pointer' : 'not-allowed',
                opacity: !feedbackSubmitting && isRealTypedAnswer(feedbackTypedAnswer) ? 1 : 0.6,
              }}
            >
              <div style={{ fontSize: '15px', fontWeight: 700, color: '#1D1D1F' }}>
                {feedbackSubmitting ? '⏳ 正在同步到云端…' : '✅ 我的答案也是对的'}
              </div>
              <div style={{ fontSize: '12px', color: '#86868B', marginTop: '3px' }}>
                {isRealTypedAnswer(feedbackTypedAnswer)
                  ? `把「${feedbackTypedAnswer.trim()}」交给爸爸妈妈确认，通过后以后也算对`
                  : '先在上面框里写上你的答案，就可以点这一项'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => void submitFeedback('bad_word')}
              disabled={feedbackSubmitting}
              style={{
                width: '100%', textAlign: 'left', padding: '13px 14px', marginBottom: '10px',
                borderRadius: '12px', border: '1px solid #D2D2D7',
                background: feedbackSubmitting ? '#F5F5F7' : '#FFF',
                cursor: feedbackSubmitting ? 'wait' : 'pointer',
                opacity: feedbackSubmitting ? 0.65 : 1,
              }}
            >
              <div style={{ fontSize: '15px', fontWeight: 700, color: '#1D1D1F' }}>
                {feedbackSubmitting ? '⏳ 正在同步到云端…' : '⚠️ 这道题本身有问题'}
              </div>
              <div style={{ fontSize: '12px', color: '#86868B', marginTop: '3px' }}>
                单词是乱码、中文翻译不对、或者题目看不懂 —— 爸爸妈妈可以直接修正或停用这道题
              </div>
            </button>

            {/* 让孩子自己写一句, 后台清单里直接显示出来。 */}
            <div style={{ marginBottom: '10px' }}>
              <label
                htmlFor="feedback-note-textarea"
                style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#1D1D1F', marginBottom: '5px' }}
              >
                ✏️ 哪儿不对？写一句话告诉爸爸妈妈（可以不写）
              </label>
              <textarea
                id="feedback-note-textarea"
                name="feedback_note"
                value={feedbackNote}
                onChange={(e) => {
                  setFeedbackNote(e.target.value.slice(0, 200));
                  if (feedbackSubmitError) setFeedbackSubmitError(null);
                }}
                disabled={feedbackSubmitting}
                rows={2}
                placeholder="例如：这个词是乱码 / 中文意思不对 / 题目我看不懂 / 还有别的写法"
                style={{
                  width: '100%', boxSizing: 'border-box', padding: '10px 12px', fontSize: '16px',
                  borderRadius: '10px', border: '1px solid #D2D2D7', resize: 'vertical',
                  fontFamily: 'inherit', lineHeight: 1.5,
                }}
              />
              <div style={{ fontSize: '11px', color: '#86868B', textAlign: 'right', marginTop: '2px' }}>
                {feedbackNote.length} / 200
              </div>
            </div>

            <button
              type="button"
              onClick={() => void submitFeedback('other')}
              disabled={feedbackSubmitting || !feedbackNote.trim()}
              style={{
                width: '100%', textAlign: 'left', padding: '13px 14px', marginBottom: '10px',
                borderRadius: '12px', border: '1px solid #D2D2D7',
                background: !feedbackSubmitting && feedbackNote.trim() ? '#FFF' : '#F5F5F7',
                cursor: !feedbackSubmitting && feedbackNote.trim() ? 'pointer' : 'not-allowed',
                opacity: !feedbackSubmitting && feedbackNote.trim() ? 1 : 0.6,
              }}
            >
              <div style={{ fontSize: '15px', fontWeight: 700, color: '#1D1D1F' }}>
                {feedbackSubmitting ? '⏳ 正在同步到云端…' : '💬 就照我写的这个报上去'}
              </div>
              <div style={{ fontSize: '12px', color: '#86868B', marginTop: '3px' }}>
                {feedbackNote.trim()
                  ? '上面两种都不算 —— 把你写的这句话直接交给爸爸妈妈看'
                  : '先在上面写一句话，再选这一项'}
              </div>
            </button>

            <button
              type="button"
              disabled={feedbackSubmitting}
              onClick={closeFeedbackModal}
              style={{
                width: '100%', minHeight: '46px', padding: '12px', borderRadius: '12px', border: 'none',
                background: '#F5F5F7', color: '#6E6E73', fontSize: '14px', fontWeight: 700,
                cursor: feedbackSubmitting ? 'not-allowed' : 'pointer',
                opacity: feedbackSubmitting ? 0.6 : 1,
              }}
            >
              先不报，我再想想
            </button>
            <div style={{ fontSize: '11.5px', color: '#86868B', textAlign: 'center', marginTop: '10px' }}>
              不会做也没关系，直接点题目下面的「跳过 / 下一题」就行
            </div>
          </div>
        )}
      </dialog>

      {/* 非阻塞页内反馈与通关轻提示（替代 window.alert，避免 iPad/Mac Safari 弹窗卡顿或拦截） */}
      {feedbackToast && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'fixed', left: '50%', bottom: '24px', transform: 'translateX(-50%)',
            zIndex: 10000, maxWidth: 'min(540px, calc(100vw - 24px))', width: 'max-content',
            padding: '13px 18px', borderRadius: '14px',
            background: feedbackToast.tone === 'warn' ? '#92400E' : '#166534',
            color: '#FFFFFF', fontSize: '13.5px', fontWeight: 700,
            boxShadow: '0 12px 32px rgba(0, 0, 0, 0.24)',
            display: 'flex', alignItems: 'center', gap: '12px', lineHeight: 1.55,
          }}
        >
          <span style={{ whiteSpace: 'pre-line' }}>
            {feedbackToast.tone === 'warn' ? '⚠️ ' : '✅ '}
            {feedbackToast.msg}
          </span>
          <button
            type="button"
            onClick={() => setFeedbackToast(null)}
            aria-label="关闭提示"
            style={{
              background: 'rgba(255,255,255,0.2)', border: 'none', color: '#FFFFFF',
              borderRadius: '8px', padding: '5px 10px', cursor: 'pointer', fontSize: '12px', fontWeight: 700,
              flexShrink: 0,
            }}
          >
            知道了
          </button>
        </div>
      )}
    </div>
  );
}
