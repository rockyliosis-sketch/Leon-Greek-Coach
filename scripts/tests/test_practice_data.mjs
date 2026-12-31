// 做题数据：该记的都记下了；分析脚本算得对、不重复计数
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { advise, bankId, firstTries, median, mergeLogs, report, subjectOf, summarize, walkSummary } from '../collect_practice_data.mjs';

// ── 1. 结算时写进记录的字段 ──
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fe = path.join(root, 'frontend');
const { rolldown } = await import(createRequire(path.join(fe, 'package.json')).resolve('rolldown'));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leon-data-'));
fs.writeFileSync(path.join(dir, 'e.ts'), `export * from ${JSON.stringify(path.join(fe, 'src/lib/adaptiveMasteryService'))};`);
const bundle = await rolldown({ input: path.join(dir, 'e.ts'), platform: 'node', logLevel: 'silent' });
await bundle.write({ file: path.join(dir, 'o.cjs'), format: 'cjs' });
await bundle.close();
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.fetch = async (u) => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(fe, 'public', String(u)), 'utf8')) });
const A = createRequire(import.meta.url)(path.join(dir, 'o.cjs'));
const q0 = JSON.parse(fs.readFileSync(path.join(fe, 'public/question_banks/g3-math-wb-b.json'), 'utf8')).questions.find((q) => q.id.endsWith('u15-p12_13-e-09'));
const q = { ...q0, sourceKind: 'g3_graduation', sectionId: 'g3-math-wb-b:u15:p12-13', createdDate: '2026-12-27' };
const go = (x) => A.settleMasteryQuestionOutcome({ sharedState: {}, todayStr: '2026-12-27', scene: 'g3_graduation', question: q, elapsedMs: 9000, ...x });
const walk = { s: 40, f: 1, i: 2, p: 0 };
const [good] = (await go({ firstTryOk: true, answer: '447', walk })).newLogEntries;
assert.deepEqual([good.a, good.wk, good.ms, good.w], ['447', walk, 9000, undefined]);
const bad = (await go({ firstTryOk: false, followUpOk: false, answer: '437', remedy: { variantOk: false, retryOk: false, variantAnswer: '600', walk, walk2: walk } })).newLogEntries;
assert.deepEqual([bad[0].w, bad[1].fu, bad[1].w, bad[1].rt, bad[1].wk, bad[1].wk2], [['437'], true, ['600'], false, walk, walk]);
assert.ok(!('wk' in (await go({ firstTryOk: true })).newLogEntries[0]), '没看图解的题不该有图解记录');
// 答对的用时停在交卷那一刻，不含看图解的时间
const arena = fs.readFileSync(path.join(fe, 'src/components/AdaptiveMasteryArena.tsx'), 'utf8');
assert.match(arena, /answeredRef\.current\?\.id === id \? answeredRef\.current\.ms/);

// ── 2. 分析 ──
const e = (o) => ({ d: '2026-12-27', m: 'adaptive_g3', q: 'g3-math-wb-b-u15-p12_13-e-09', ok: true, h: false, ms: 10000, t: 1, ...o });
assert.equal(median([3, 1, 2]), 2);
assert.equal(median([]), null);
assert.equal(mergeLogs([e({})], [e({ wk: walk })]).length, 1, '同一条不能记两次');
assert.deepEqual(mergeLogs([e({ wk: walk })], [e({})])[0].wk, walk, '以字段多的为准');
assert.equal(mergeLogs([e({ t: 1 })], [e({ t: 2 })]).length, 2);
assert.equal(firstTries([e({}), e({ hg: true }), e({ extra: true }), e({ s: true }), e({ fu: true })]).length, 1);
const s = summarize([e({}), e({ ok: false, ms: 2000 }), e({ ok: false, ms: 9000 }), e({})]);
assert.deepEqual([s.n, s.ok, s.sec, s.rush], [4, 0.5, 9.5, 0.5]);
assert.equal(bankId('ret48h_g3-math-wb-b-u15-p12_13-e-02_2026-12-25'), 'g3-math-wb-b-u15-p12_13-e-02');
assert.equal(bankId('ret48h_g4-glossa-wb-a-u6-p57_60-e-11_202'), 'g4-glossa-wb-a-u6-p57_60-e-11');
assert.equal(bankId('ret48h_mg_gr_119_2026-12-24'), 'mg_gr_119');
assert.equal(bankId('mg_gr_120'), 'mg_gr_120');
assert.deepEqual([subjectOf(e({})), subjectOf(e({ m: 'english_b1', q: 'en-1' })), subjectOf(e({ q: 'g3-istoria-wb-u10-p1' })), subjectOf(e({ q: 'mg_gr_001', m: 'mg_greek' }))], ['数学', '英语', '历史', '希腊语']);
const w = walkSummary([e({ wk: walk }), e({ q: 'x', wk: { s: 20, f: 0, p: 0 }, wk2: { s: 60, f: 0, p: 2 } })]);
assert.deepEqual([w.n, w.sec, w.stuck[0][0]], [3, 40, 'g3-math-wb-b-u15-p12_13-e-09']);
assert.ok(advise({ logs: [], first: [], walk: { n: 3 } }).some((x) => x.includes('满 15 次')), '样本少不能下结论');
const md = report({ logs: [e({ wk: walk }), e({ ok: false, w: ['4|5'], t: 2 })], from: '2026-12-27', to: '2026-12-27' });
assert.ok(md.includes('4／5') && md.includes('40 秒'));
assert.ok(report({ logs: [], from: '2026-12-27', to: '2026-12-27' }).includes('还没有记录'));

// ── 3. 批次 4：英语区块四日报、周报、数据分析口径一致 ──
const dir4 = fs.mkdtempSync(path.join(os.tmpdir(), 'leon-b4-'));
fs.writeFileSync(
  path.join(dir4, 'entry.ts'),
  [
    `export * from ${JSON.stringify(path.join(fe, 'src/lib/dailyReportData'))};`,
    `export * from ${JSON.stringify(path.join(fe, 'src/lib/weeklyReportEngine'))};`,
    `export * from ${JSON.stringify(path.join(fe, 'src/lib/dailyMissionHelpers'))};`,
  ].join('\n')
);
const b4 = await rolldown({ input: path.join(dir4, 'entry.ts'), platform: 'node', logLevel: 'silent' });
await b4.write({ file: path.join(dir4, 'out.cjs'), format: 'cjs' });
await b4.close();
const R = createRequire(import.meta.url)(path.join(dir4, 'out.cjs'));

const D4 = '2027-01-12'; // Tuesday of week 2027-01-11..2027-01-17
const nonEnglishLogs = [
  // 区块一（2 主干，对 1 错 1）
  { d: D4, m: 'adaptive_g3', q: 'g3-math-wb-b-u15-p12_13-b-01', ok: true, h: false, ms: 6000, t: 1799740800001 },
  { d: D4, m: 'adaptive_g3', q: 'g3-math-wb-b-u15-p12_13-b-02', ok: false, h: false, ms: 7000, t: 1799740800002 },
  // 区块二（2 题，对 2）
  { d: D4, m: 'quiz', q: 'σπίτι', ok: true, h: false, ms: 3000, t: 1799740800003 },
  { d: D4, m: 'spelling', q: 'νερό', ok: true, h: false, ms: 4000, t: 1799740800004 },
  // 区块三（1 主干，对 1）
  { d: D4, m: 'adaptive_frontier', q: 'g4-glossa-wb-b-u17-p10_11-b-01', ok: true, h: false, ms: 8000, t: 1799740800005 },
];
const englishLogs = [
  // 学校英语（上学日 + 假日：共 3 道首答，对 2 错 1；另 1 道 fu 重学 + 1 道跳过）
  { d: D4, m: 'english_b1', q: 'en-b1-01', ok: true, h: false, ms: 5000, t: 1799740800101 },
  { d: D4, m: 'english_b1', q: 'en-b1-02', ok: false, h: false, ms: 5000, t: 1799740800102 },
  { d: D4, m: 'english_b1', q: 'en-b1-02_fu', ok: true, h: false, fu: true, fuAttempts: 1, ms: 4000, t: 1799740800103 },
  { d: D4, m: 'english_b3', q: 'en-b3-01', ok: true, h: false, ms: 5000, t: 1799740800104 },
  { d: D4, m: 'english_b1', q: 'en-b1-skip', ok: false, h: false, s: true, ms: 0, t: 1799740800105 },
  // 英语区块四课程（共 4 道首答，对 3 错 1；另摸底 extra、跟读 extra、单词重考 fu、重学 fu）
  { d: D4, m: 'english_core', q: 'ep-1-01', ok: true, h: false, extra: true, ms: 3000, t: 1799740800201 },
  { d: D4, m: 'english_core', q: 'ew-01-01#mean', ok: true, h: false, ms: 4000, t: 1799740800202 },
  { d: D4, m: 'english_core', q: 'ew-01-01#spell', ok: false, h: false, ms: 6000, t: 1799740800203 },
  { d: D4, m: 'english_core', q: 'ew-01-01#spell', ok: true, h: false, fu: true, fuAttempts: 1, ms: 5000, t: 1799740800204 },
  { d: D4, m: 'english_core', q: 'ec-listen-01-1', ok: true, h: false, ms: 5000, t: 1799740800205 },
  { d: D4, m: 'english_core', q: 'ec-pattern-01-1', ok: true, h: false, ms: 5000, t: 1799740800206 },
  { d: D4, m: 'english_core', q: 'ec-pattern-01-1_fu', ok: true, h: false, fu: true, fuAttempts: 1, ms: 4000, t: 1799740800207 },
  { d: D4, m: 'english_core', q: 'ec-speak-01-1', ok: true, h: false, extra: true, ms: 5000, t: 1799740800208 },
];

const missionWithEnglish = {
  date: D4,
  hasTutorClass: false,
  lightPreviewMode: false,
  vocabChecks: { morning: false, afternoon: false, night: false },
  blocks: {
    block_school: { status: 'done', currentStep: 3, elapsedSec: 1800, runningSinceMs: null, extraMinutes: 0 },
    block_web: { status: 'done', currentStep: 2, elapsedSec: 1500, runningSinceMs: null, extraMinutes: 0 },
    block_preview: { status: 'done', currentStep: 2, elapsedSec: 1200, runningSinceMs: null, extraMinutes: 0 },
    block_english: { status: 'done', currentStep: 0, elapsedSec: 900, runningSinceMs: null, extraMinutes: 0 },
  },
  blockLogs: {},
};

// 3a) 同一天有学校英语、英语课程、摸底、跟读、重考、跳过：区块四应为 7 题、首答对 5 题、用时 900 秒
const repWith = R.buildDailyReportData({
  todayStr: D4,
  mission: missionWithEnglish,
  todayWords: [],
  pageProgress: [],
  answerLog: [...nonEnglishLogs, ...englishLogs],
});
assert.deepEqual(repWith.englishBlock, {
  total: 7, correct: 5, elapsedSec: 900, blockDone: true,
  parts: [{ label: '单词', total: 2, correct: 1 }, { label: '听力', total: 1, correct: 1 }, { label: '句型', total: 1, correct: 1 }, { label: '跟读', total: 1 }, { label: '学校英语', total: 3, correct: 2 }],
}, '日报区块四题数、首答对数、各部分或用时不对');
assert.equal(
  R.formatEnglishBlockReportLines(repWith.englishBlock, R.formatElapsedHuman).join('；'),
  '区块四（英语 · 用时 15 分钟 · 做了 7 题，首答对 5 题），今天已完成；练了什么：单词 2 题对 1，听力 1 题对 1，句型 1 题对 1，跟读 1 句，学校英语 3 题对 2',
  '日报区块四展示文案格式不对'
);
// 区块一、二、三的题数（除了移走的英语）必须与完全没有英语日志时完全一致
const repWithout = R.buildDailyReportData({
  todayStr: D4,
  mission: { ...missionWithEnglish, blocks: { ...missionWithEnglish.blocks, block_english: undefined } },
  todayWords: [],
  pageProgress: [],
  answerLog: nonEnglishLogs,
});
assert.equal(repWith.adaptiveBlock1.mainTotal, repWithout.adaptiveBlock1.mainTotal, '区块一题数被英语影响了');
assert.equal(repWith.practice.total, repWithout.practice.total, '区块二题数被英语影响了');
assert.equal(repWith.adaptiveBlock3.mainTotal, repWithout.adaptiveBlock3.mainTotal, '区块三题数被英语影响了');
assert.equal(repWith.adaptiveBlock1.mainTotal, 2);
assert.equal(repWith.practice.total, 2);
assert.equal(repWith.adaptiveBlock3.mainTotal, 1);

// 3a-2) 英语单词必做后：日报写背完没有，列出一次默写对的和写错过的词
const DW = '2027-01-10';
const repWords = (englishWordsDone, answerLog, day = DW, english = undefined) => R.formatEnglishBlockReportLines(R.buildDailyReportData({
  todayStr: day, mission: { ...missionWithEnglish, date: day, blocks: { ...missionWithEnglish.blocks, block_english: english } }, todayWords: [], pageProgress: [], answerLog, englishWordsDone,
}).englishBlock, R.formatElapsedHuman).join('；');
assert.equal(repWords(false, []), '区块四（英语），今天没做完；英语单词没背完');
// 连词成句、听写句子单独列
assert.ok(repWords(true, [{ d: DW, m: 'english_core', q: 'es-order-05-01', ok: true, h: false, ms: 9000, t: 1 }, { d: DW, m: 'english_core', q: 'es-dict-05-01', ok: false, h: false, ms: 9000, t: 2 }]).includes('连词成句 1 题对 1，听写句子 1 题对 0'));
const wl = (q, ok, x) => ({ d: DW, m: 'english_core', q, ok, h: false, ms: 5000, t: 1799740800300, ...x });
assert.ok(repWords(true, [
  wl('ew-01-01#spell', false, { w: ['nam'] }), wl('ew-01-01#spell', true, { a: 'name', fu: true }), wl('ew-01-02#spell', true, { a: 'boy' }),
]).endsWith('英语单词已背完；默写一次就对：boy；写错过的：name'));
// 必做以前的日子：没做英语就不提
assert.equal(repWords(false, [], '2026-12-30'), '');

// 3b) 必做以后没做英语：要写明今天没做完
assert.equal(repWithout.englishBlock.total, 0);
assert.deepEqual(R.formatEnglishBlockReportLines(repWithout.englishBlock, R.formatElapsedHuman), ['区块四（英语），今天没做完'], '必做的日子没做英语，日报要写出来');

// 3c) 周报口径与日报一致：REPORT_MODULE_LABELS 含 english_core，英语合计也是 7 题、首答对 5 题
assert.equal(R.REPORT_MODULE_LABELS.english_core, '英语区块四');
const wkRep = R.computeWeeklyDiagnosticReport({
  sharedState: { daily_missions: { [D4]: missionWithEnglish } },
  answerLog: [...nonEnglishLogs, ...englishLogs],
  weekStartDate: '2027-01-11',
});
const wkEngMods = wkRep.retentionStandard.practiceModuleStats.filter((m) => /^english_/.test(m.moduleKey));
const wkEngTotal = wkEngMods.reduce((s, m) => s + m.total, 0);
const wkEngCorrect = wkEngMods.reduce((s, m) => s + m.correct, 0);
assert.deepEqual([wkEngTotal, wkEngCorrect], [7, 5], '周报英语题数或首答对数与日报不一致');

// 3c-2) 英语重考、重学不参与「一点就透率」和四年级推进节奏；英语单独一列，不混进「先测后教池」
assert.equal(wkRep.advanceStandard.followUpTotal, 0, '英语重考混进了一点就透率');
assert.equal(wkRep.advanceStandard.paceVerdict.code, 'insufficient_data', '四年级推进节奏被英语影响了');
assert.deepEqual([wkRep.overview.adaptiveQuestions, wkRep.overview.englishQuestions], [3, 7], '先测后教池混进了英语');
const wkDay = wkRep.dailyRows.find((r) => r.date === D4);
assert.deepEqual([wkDay.practiceCount, wkDay.adaptiveCount, wkDay.englishCount, wkDay.englishAccPct], [2, 3, 7, 71], '每日明细英语没有单独列');
assert.ok(R.buildWeeklyReportMarkdown(wkRep).includes('| 7题 (71%) |') && R.buildWeeklyReportEmailHtml(wkRep).includes('7 题 (71%)'), '文字版和邮件版缺英语列');
// 只做英语的一天也算有学习
const wkOnlyEn = R.computeWeeklyDiagnosticReport({ sharedState: { daily_missions: {} }, answerLog: englishLogs, weekStartDate: '2027-01-11' });
assert.equal(wkOnlyEn.overview.activeDays, 1);

// 3d) collect_practice_data.mjs：MOD 含 english_core，且报告包含英语复习卡 4 项统计
const mdCore = report({
  logs: englishLogs,
  from: D4,
  to: D4,
  extra: {
    englishCore: {
      placed: '2027-01-10',
      lesson: 13, // 第 3 周
      cards: {
        'ew-01-01': { b: 0, d: '2027-01-12' }, // 到期
        'ew-01-02': { b: 2, d: '2027-01-11' }, // 第 3 格且到期
        'ew-01-03': { b: 3, d: '2027-01-20' }, // 第 4 格未到期
        'ew-01-04': { b: 4, d: '2027-02-01' }, // 第 5 格未到期
      },
      due: [],
      days: {},
    },
  },
});
assert.ok(mdCore.includes('英语区块四'), 'collect_practice_data MOD 缺少英语区块四');
assert.ok(mdCore.includes('英语复习卡总数') && mdCore.includes('第 3 格以上') && mdCore.includes('到期没复习') && mdCore.includes('第 3 周'), `collect_practice_data 缺少英语复习卡统计:\n${mdCore}`);
// 3e) 单词再考一次考的是同一个词，不是「同类题」；答错的单词要写出是哪个词
const mdEn = report({ logs: englishLogs, from: D4, to: D4, topics: { 'ew-01-01': 'name 名字' } });
const redo = mdEn.split('## 七、答错以后')[1].split('\n').find((l) => /^\| \d/.test(l));
assert.ok(redo.startsWith('| 2 |'), `答错以后只该算两道同类题（学校英语、课程各一道），实际：${redo}`);
assert.ok(mdEn.includes('| ew-01-01#spell | name 名字 |'), '答错的单词没写出是哪个词');
console.log('做题数据检查通过');
