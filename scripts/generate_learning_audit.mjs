#!/usr/bin/env node
/**
 * Leon 定期学情抓取、学习习惯体检与错题趋势归档脚本（v1.0）
 *
 * 用法：
 *   node scripts/generate_learning_audit.mjs            # 默认抓取近 14 天，输出大白话复盘报告 + 趋势历史 JSON
 *   node scripts/generate_learning_audit.mjs --days 7   # 抓取近 7 天周报与错题巩固清单
 *
 * 输出目录：docs/analytics/
 *   - 学情复盘_YYYY-MM-DD.md           （家长大白话完整复盘报告：习惯、偏科警报、真实正确率、薄弱点清单）
 *   - 错题巩固清单_YYYY-MM-DD.md       （按近 N 天真实错题汇总，可直接用于每周生成两套巩固卷）
 *   - trend_history.json               （跨周/跨双周长期趋势数据库，支持对比历史进步曲线）
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const firebaseTs = fs.readFileSync(path.join(repoRoot, 'frontend/src/firebase.ts'), 'utf8');
const apiKey = firebaseTs.match(/apiKey:\s*"([^"]+)"/)?.[1];
const projectId = firebaseTs.match(/projectId:\s*"([^"]+)"/)?.[1] || 'leon-greek-coach';
const BASE = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/leon_greek_coach`;

const daysIdx = process.argv.indexOf('--days');
const WINDOW_DAYS = daysIdx >= 0 ? Math.max(1, Math.min(60, Number(process.argv[daysIdx + 1]) || 14)) : 14;

function fromFsVal(v) {
  if (!v || typeof v !== 'object') return null;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('stringValue' in v) return v.stringValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFsVal);
  if ('mapValue' in v) {
    const out = {};
    for (const [k, fv] of Object.entries(v.mapValue.fields || {})) out[k] = fromFsVal(fv);
    return out;
  }
  return null;
}

function fetchDoc(docId) {
  const url = `${BASE}/${encodeURIComponent(docId)}?key=${encodeURIComponent(apiKey)}`;
  const raw = execFileSync('curl', ['-sS', '-w', '\n%{http_code}', url], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  const idx = raw.lastIndexOf('\n');
  const status = Number(raw.slice(idx + 1).trim());
  const body = raw.slice(0, idx);
  if (status === 404) return null;
  if (status < 200 || status >= 300) throw new Error(`GET ${docId} HTTP ${status}`);
  return fromFsVal({ mapValue: { fields: JSON.parse(body).fields || {} } });
}

function stripAccents(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function getGreeceDateStr(offsetDays = 0) {
  const now = new Date();
  const ms = now.getTime() + 2 * 3600 * 1000 + offsetDays * 86400000;
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

const todayStr = getGreeceDateStr(0);
const startStr = getGreeceDateStr(-(WINDOW_DAYS - 1));

const mainDoc = fetchDoc('shared_state') || {};
const mf = mainDoc.shard_manifest || {};
const monthsToRead = Array.from(
  new Set([
    todayStr.slice(0, 7).replace('-', '_'),
    startStr.slice(0, 7).replace('-', '_'),
    ...(mf.activeAnswerMonths || []).slice(-2),
  ])
);

const allLogs = [];
const allMissions = { ...(mainDoc.daily_missions || {}) };

for (const mKey of monthsToRead) {
  const aDoc = fetchDoc(`answer_log_${mKey}`);
  if (aDoc?.entries) allLogs.push(...aDoc.entries);
  const mDoc = fetchDoc(`missions_${mKey}`);
  if (mDoc?.missions) {
    for (const [dt, rec] of Object.entries(mDoc.missions)) {
      if (!allMissions[dt]) allMissions[dt] = rec;
    }
  }
}

const masteryDoc = fetchDoc('model_gym_mastery') || {};
const mastery = masteryDoc.state || {};
const vocabDoc = fetchDoc('vocab_bank_0') || {};
const vocabWords = vocabDoc.words || [];
const fbDoc = fetchDoc('user_feedback_0') || {};
const feedbacks = fbDoc.user_feedback || [];

// Load static bank question map for readable topic labels
const qMap = new Map();
const bankDir = path.join(repoRoot, 'frontend/public/question_banks');
if (fs.existsSync(bankDir)) {
  for (const fn of fs.readdirSync(bankDir)) {
    if (!fn.endsWith('.json')) continue;
    try {
      const j = JSON.parse(fs.readFileSync(path.join(bankDir, fn), 'utf8'));
      for (const q of j.questions || []) qMap.set(q.id, q);
    } catch {}
  }
}

// Filter logs inside [startStr, todayStr]
const seenLogKeys = new Set();
const logs = [];
for (const e of allLogs) {
  const dt = String(e?.d || '');
  if (dt < startStr || dt > todayStr) continue;
  const lk = `${dt}|${e.m}|${e.q}|${e.t || ''}`;
  if (seenLogKeys.has(lk)) continue;
  seenLogKeys.add(lk);
  logs.push(e);
}

// Compute core metrics
const totalQ = logs.length;
const okQ = logs.filter((e) => e.ok).length;
const overallAccPct = totalQ > 0 ? Number(((okQ / totalQ) * 100).toFixed(1)) : 0;

// Module breakdown
const MOD_LABEL = {
  spelling: '拼字大作战',
  glossary: '单词表默写',
  grammar_drill: '语法与句型特训',
  zhgr: '中译希',
  grzh: '希译中',
  quiz: '词义四选一',
  tf: '词义判断题',
  matching: '配对连连看',
  adaptive_g3: '三年级阶梯通关',
  adaptive_frontier: '四年级同步/超前闯关',
  mg_math: '示范中学·数学',
  mg_greek: '示范中学·希腊语',
};

const byMod = {};
for (const e of logs) {
  const m = e.m || 'other';
  if (!byMod[m]) byMod[m] = { total: 0, ok: 0, hinted: 0, forgot: 0, aiPass: 0, totalMs: 0, slips: 0 };
  byMod[m].total++;
  if (e.ok) byMod[m].ok++;
  if (e.h) byMod[m].hinted++;
  if (e.forgot) byMod[m].forgot++;
  if (e.ai) byMod[m].aiPass++;
  if (e.slips) byMod[m].slips += Number(e.slips) || 0;
  byMod[m].totalMs += Math.min(Number(e.ms) || 0, 120000);
}

// Subject distribution inside adaptive_g3 & adaptive_frontier
function subjectOfQ(qId) {
  const s = String(qId || '');
  if (s.includes('glossa')) return '希腊语';
  if (s.includes('math')) return '数学';
  if (s.includes('istoria')) return '历史';
  if (s.includes('agglika')) return '英语';
  return '其他';
}

const g3Subj = {};
const g4Subj = {};
let g3FuOk = 0, g3FuTot = 0, g4FuOk = 0, g4FuTot = 0;
for (const e of logs) {
  if (e.m === 'adaptive_g3') {
    const sub = subjectOfQ(e.q);
    g3Subj[sub] = (g3Subj[sub] || 0) + 1;
    if (e.fu || String(e.q).endsWith('_fu')) {
      g3FuTot++;
      if (e.ok) g3FuOk++;
    }
  } else if (e.m === 'adaptive_frontier') {
    const sub = subjectOfQ(e.q);
    g4Subj[sub] = (g4Subj[sub] || 0) + 1;
    if (e.fu || String(e.q).endsWith('_fu')) {
      g4FuTot++;
      if (e.ok) g4FuOk++;
    }
  }
}

// Habit signals: spelling slips, honest forgot vs mashing, MG Chinese hint reliance
const mgLogs = logs.filter((e) => e.m === 'mg_math' || e.m === 'mg_greek');
const mgHintRatePct = mgLogs.length
  ? Number(((mgLogs.filter((e) => e.h).length / mgLogs.length) * 100).toFixed(1))
  : 0;

const openWrongs = logs.filter((e) => ['zhgr', 'grzh', 'glossary'].includes(e.m) && !e.ok);
const honestForgotCnt = openWrongs.filter((e) => e.forgot).length;
const suspectedMashCnt = openWrongs.filter((e) => {
  const ws = Array.isArray(e.w) ? e.w.map((x) => String(x || '').trim()) : [];
  return ws.some(
    (x) =>
      ['Η', 'η', 'Σ', 'σ', 'Ης', 'Σησηση', 'Σηησης', 'Ησιης', 'Ηση', '嫉妒', '我', '男'].includes(x) ||
      (e.m !== 'grzh' && x.length <= 1)
  );
}).length;

// Word age retention
const ageBuckets = { '0-7天新词': [0, 0], '8-15天巩固词': [0, 0], '16-30天词': [0, 0], '60天+老熟词': [0, 0] };
for (const e of logs) {
  if (typeof e.age !== 'number') continue;
  let k = '60天+老熟词';
  if (e.age <= 7) k = '0-7天新词';
  else if (e.age <= 15) k = '8-15天巩固词';
  else if (e.age <= 30) k = '16-30天词';
  else if (e.age < 60) continue;
  ageBuckets[k][0]++;
  if (e.ok) ageBuckets[k][1]++;
}

// Top stubborn words & adaptive wrong topics for weekly quiz generation
const wrongVocabCount = new Map();
const wrongAdaptiveTopics = new Map();
for (const e of logs) {
  if (e.ok || e.fu || String(e.q || '').endsWith('_fu')) continue;
  if (['adaptive_g3', 'adaptive_frontier'].includes(e.m)) {
    const meta = qMap.get(e.q);
    const label = meta
      ? `[${subjectOfQ(e.q)}] ${meta.topicZh} (${meta.bookId} P.${meta.fromPage}-${meta.toPage})`
      : `${e.q}`;
    wrongAdaptiveTopics.set(label, (wrongAdaptiveTopics.get(label) || 0) + 1);
  } else if (['zhgr', 'grzh', 'glossary', 'spelling', 'quiz', 'tf', 'matching'].includes(e.m)) {
    // Ignore spelling 1-slip exact matches from legacy logs
    if (e.m === 'spelling' && e.a && stripAccents(e.a) === stripAccents(e.q)) continue;
    const key = String(e.q || '').trim();
    if (key) wrongVocabCount.set(key, (wrongVocabCount.get(key) || 0) + 1);
  }
}

const topWrongVocab = Array.from(wrongVocabCount.entries()).sort((a, b) => b[1] - a[1]).slice(0, 25);
const topWrongAdaptive = Array.from(wrongAdaptiveTopics.entries()).sort((a, b) => b[1] - a[1]).slice(0, 20);

// Attendance, history real distinct episodes, block question volume & tutor notes
let activeMissionDays = 0;
let vocabFullDays = 0;
let historyDays = 0;
const historyEpFreq = {};
let lowVolBlockDays = 0;
const tutorNotes = [];
for (let i = 0; i < WINDOW_DAYS; i++) {
  const dt = getGreeceDateStr(-i);
  const m = allMissions[dt];
  if (!m) continue;
  activeMissionDays++;
  const vc = m.vocabChecks || {};
  if (vc.morning && vc.afternoon && vc.night) vocabFullDays++;
  if (m.historyLog?.listened) {
    historyDays++;
    for (const eid of m.historyLog.episodeIds || []) {
      historyEpFreq[eid] = (historyEpFreq[eid] || 0) + 1;
    }
  }
  const dayG3 = logs.filter((e) => e.d === dt && !e.fu && !e.s && ['adaptive_g3', 'adaptive_b1', 'adaptive_cycle'].includes(e.m)).length;
  const dayG4 = logs.filter((e) => e.d === dt && !e.fu && !e.s && e.m === 'adaptive_frontier').length;
  if (m.blocks?.block_school?.status === 'done' && dayG3 < 10 && logs.some((e) => e.d === dt)) lowVolBlockDays++;
  if (m.blocks?.block_preview?.status === 'done' && dayG4 < 10 && logs.some((e) => e.d === dt)) lowVolBlockDays++;
  const tut = m.blockLogs?.tutor;
  if (tut && (tut.extraContent || tut.summary || tut.advancedToPage)) {
    tutorNotes.push(`${dt}: ${tut.pages || 'B册'}${tut.advancedToPage ? ` (推至P.${tut.advancedToPage})` : tut.noPageAdvance ? ' (页码未推进)' : ''} · ${tut.extraContent || tut.summary || ''}`);
  }
}
const distinctHistoryEps = Object.keys(historyEpFreq).length;
const stuckHistoryEntry = Object.entries(historyEpFreq).sort((a, b) => b[1] - a[1])[0];

// Tiered section graduation snapshot
const ts = mastery.tieredSections || {};
const gradByGS = {};
for (const sp of Object.values(ts)) {
  if (!sp || sp.stage !== 'graduated') continue;
  const k = `G${sp.grade}_${sp.subject}`;
  gradByGS[k] = (gradByGS[k] || 0) + 1;
}

const pendingFb = feedbacks.filter((f) => f && f.status === 'pending').length;

// Build structured snapshot for trend_history.json
const snapshot = {
  date: todayStr,
  windowDays: WINDOW_DAYS,
  range: `${startStr} ~ ${todayStr}`,
  totalQuestions: totalQ,
  overallAccPct,
  activeMissionDays,
  vocabFullDays,
  historyDays,
  distinctHistoryEps,
  lowVolBlockDays,
  g3SubjectMix: g3Subj,
  g4SubjectMix: g4Subj,
  g3FollowUpAccPct: g3FuTot ? Number(((g3FuOk / g3FuTot) * 100).toFixed(1)) : null,
  g4FollowUpAccPct: g4FuTot ? Number(((g4FuOk / g4FuTot) * 100).toFixed(1)) : null,
  mgChineseHintRatePct: mgHintRatePct,
  honestForgotCnt,
  suspectedMashCnt,
  graduatedByGradeSubject: gradByGS,
  vocabBankSize: vocabWords.length,
  pendingFeedbackCount: pendingFb,
};

const outDir = path.join(repoRoot, 'docs/analytics');
fs.mkdirSync(outDir, { recursive: true });

// Update trend_history.json (append or replace same date+window)
const trendPath = path.join(outDir, 'trend_history.json');
let history = [];
if (fs.existsSync(trendPath)) {
  try {
    history = JSON.parse(fs.readFileSync(trendPath, 'utf8'));
  } catch {
    history = [];
  }
}
const prevIdx = history.findIndex((h) => h.date === todayStr && h.windowDays === WINDOW_DAYS);
if (prevIdx >= 0) history[prevIdx] = snapshot;
else history.push(snapshot);
history.sort((a, b) => a.date.localeCompare(b.date));
fs.writeFileSync(trendPath, JSON.stringify(history, null, 2));

// Write plain-Chinese parent report
const fmtMix = (obj) => {
  const tot = Object.values(obj).reduce((s, v) => s + v, 0);
  if (!tot) return '暂无作答';
  return Object.entries(obj)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k} ${v}题 (${Math.round((v / tot) * 100)}%)`)
    .join(' / ');
};

const reportLines = [
  `# Leon 学情定期体检报告（${startStr} ～ ${todayStr}）`,
  '',
  `> 自动抓取自云端真实作答记录（统计窗口：近 ${WINDOW_DAYS} 天）。用于定期检查学习习惯、防偏科进度与弱项变化。`,
  '',
  '## 一、总体打卡与做题表现',
  `- **出勤与习惯**：统计期内有记录 **${activeMissionDays}** 天；早中晚三次背词全勤 **${vocabFullDays}** 天；历史音频打卡 **${historyDays}** 天。`,
  `- **总题量与正确率**：日志记录共 **${totalQ}** 题，整体首答正确率 **${overallAccPct}%**。`,
  `- **词库与待办健康度**：线上词库共 **${vocabWords.length}** 词；待处理孩子报错 **${pendingFb}** 条；回流池 **${(mastery.practiceBackflowItems || []).length}** 条；48h 复查池 **${(mastery.due48hQueue || []).length}** 条。`,
  '',
  '## 二、防偏科与各科通关进度检查',
  `- **三年级补基础出题分布**：${fmtMix(g3Subj)}`,
  `- **四年级同步/超前出题分布**：${fmtMix(g4Subj)}`,
  `- **累计已毕业小节**：三年级希腊语 **${gradByGS.G3_glossa || 0}** 节 ｜ 三年级历史 **${gradByGS.G3_istoria || 0}** 节 ｜ 三年级数学 **${gradByGS.G3_math || 0}** 课 ｜ 四年级希腊语 **${gradByGS.G4_glossa || 0}** 节 ｜ 四年级数学 **${gradByGS.G4_math || 0}** 课 ｜ 四年级历史 **${gradByGS.G4_istoria || 0}** 节 ｜ 四年级英语 **${gradByGS.G4_agglika || 0}** 节。`,
  '',
  '## 三、学习习惯关键预警指标',
  `- **历史故事真实推进核查**：统计期内打卡 **${historyDays}** 天，实际覆盖不同集数 **${distinctHistoryEps}** 集${stuckHistoryEntry && stuckHistoryEntry[1] >= 3 ? `（⚠️ 警惕：\`${stuckHistoryEntry[0]}\` 重复出现 **${stuckHistoryEntry[1]}** 天）` : '（推进正常）'}`,
  `- **区块一/三题量饱满度**：通关区块中当日真实作答低于 10 题的区块次为 **${lowVolBlockDays}** 次`,
  `- **错题变式追问掌握率**：三年级 **${snapshot.g3FollowUpAccPct ?? '暂无'}%**（${g3FuOk}/${g3FuTot}） ｜ 四年级 **${snapshot.g4FollowUpAccPct ?? '暂无'}%**（${g4FuOk}/${g4FuTot}）`,
  `- **示范中学题中文提示依赖率**：**${mgHintRatePct}%**（目标逐步压到 40% 以下）`,
  `- **开放默写题习惯**：诚实点「我忘了」 **${honestForgotCnt}** 次 ｜ 疑似套提示乱敲 **${suspectedMashCnt}** 次`,
  ...(tutorNotes.length ? ['', '### 私教课（B 册与额外补充）近期记录', ...tutorNotes.slice(0, 10).map((t) => `- ${t}`)] : []),
  '',
  '### 新词 vs 老熟词掌握对比',
  ...Object.entries(ageBuckets).map(([label, [t, o]]) =>
    `- **${label}**：${t ? `${o}/${t}（${Math.round((o / t) * 100)}%）` : '暂无样本'}`
  ),
  '',
  '## 四、各练习模块明细',
  '| 模块 | 题量 | 正确率 | AI 宽容救回 | 有效耗时（分） |',
  '| --- | ---: | ---: | ---: | ---: |',
  ...Object.entries(byMod)
    .sort((a, b) => b[1].totalMs - a[1].totalMs)
    .map(([m, st]) => {
      const pct = st.total ? `${((st.ok / st.total) * 100).toFixed(1)}%` : '-';
      return `| ${MOD_LABEL[m] || m} | ${st.total} | ${pct} | ${st.aiPass} | ${(st.totalMs / 60000).toFixed(1)} |`;
    }),
  '',
  '## 五、近期高频薄弱点（供下阶段调整与组卷）',
  '### 1. 学科练习册高频错题考点',
  ...(topWrongAdaptive.length
    ? topWrongAdaptive.map(([k, v], i) => `${i + 1}. ${k} — 错 **${v}** 次`)
    : ['- 统计窗口内无高频重复学科错题']),
  '',
  '### 2. 词汇高频错词（已剔除拼字误触假错）',
  ...(topWrongVocab.length
    ? topWrongVocab.map(([k, v], i) => `${i + 1}. \`${k}\` — 错 **${v}** 次`)
    : ['- 统计窗口内无高频错词']),
  '',
];

const reportPath = path.join(outDir, `学情复盘_${todayStr}.md`);
fs.writeFileSync(reportPath, reportLines.join('\n'));

// Also output a clean quiz-ready weak-point checklist
const quizLines = [
  `# Leon 本期真实错题巩固清单（${startStr} ～ ${todayStr}）`,
  '',
  '> 已剔除拼字手误假错与敷衍追问，可直接用于给孩子出周末巩固卷。',
  '',
  '## 一、学科必考重测考点（语文 / 历史 / 数学）',
  ...(topWrongAdaptive.length
    ? topWrongAdaptive.map(([k, v], i) => `- [ ] ${i + 1}. ${k}（本期错 ${v} 次）`)
    : ['- 暂无']),
  '',
  '## 二、必背高频生词默写清单',
  ...(topWrongVocab.length
    ? topWrongVocab.map(([k, v], i) => `- [ ] ${i + 1}. **${k}**（本期错 ${v} 次）`)
    : ['- 暂无']),
  '',
];
const quizPath = path.join(outDir, `错题巩固清单_${todayStr}.md`);
fs.writeFileSync(quizPath, quizLines.join('\n'));

console.log(`✓ Written audit report : ${path.relative(repoRoot, reportPath)}`);
console.log(`✓ Written quiz sheet   : ${path.relative(repoRoot, quizPath)}`);
console.log(`✓ Updated trend history: ${path.relative(repoRoot, trendPath)} (${history.length} snapshots)`);
