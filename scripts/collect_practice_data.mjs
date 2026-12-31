#!/usr/bin/env node
/**
 * 做题数据收集与分析（只读云端，不写任何东西）。
 *   node scripts/collect_practice_data.mjs            # 存一份原始记录，出最近 7 天的分析
 *   node scripts/collect_practice_data.mjs --days 14  # 分析更长时间（靠以前存下的原始记录）
 *
 * 逐题流水在云端只留 7 天，所以至少每 7 天跑一次；存下的记录会一直累加，不会丢。
 * 结果只放本机 过程记录/做题数据/（仓库是公开的，绝不提交）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const day = (offset = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Athens' }).format(Date.now() + offset * 86400000);

// ── 纯计算（测试直接用）──
export const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const sig = (e) => `${e.d}|${e.m}|${e.q}|${e.t || e.ms}|${e.fu ? 1 : 0}`;
/** 同一条记录以字段多的为准（看完图解后会补字段） */
export const mergeLogs = (...lists) => {
  const map = new Map();
  for (const e of lists.flat()) {
    if (!e?.d || !e.q) continue;
    const old = map.get(sig(e));
    if (!old || Object.keys(e).length >= Object.keys(old).length) map.set(sig(e), e);
  }
  return [...map.values()].sort((a, b) => (a.d + (a.t || 0)).localeCompare(b.d + (b.t || 0)));
};
export const isMath = (e) => /math/.test(e.q) || e.m === 'mg_math';
export const subjectOf = (e) =>
  isMath(e) ? '数学' : /^english/.test(e.m) || /agglika/.test(e.q) ? '英语' : /istoria/.test(e.q) || /history/.test(e.m) ? '历史' : '希腊语';
const SCHOOL = /^(adaptive_|mg_|english_)/;
export const sectionOf = (e) => (e.q.match(/g[34]-[a-z]+(?:-wb)?(?:-[a-z])?-u\d+/) || [])[0] || '';

/** 复查题带前缀和（可能被截断的）日期尾巴，还原成题库题号 */
export const bankId = (q) => (/^ret48h_/.test(q) ? q.slice(7).replace(/_20\d{0,2}(-\d{0,2}){0,2}$|_20?$|_$/, '') : q);

/** 只算第一次作答：去掉沙漏撤销、自由加练、跳过、重学后的同类题 */
export const firstTries = (logs) => logs.filter((e) => !e.hg && !e.extra && !e.s && !e.fu);
export function summarize(list) {
  const n = list.length;
  const ms = list.map((e) => e.ms).filter((x) => x > 0 && x < 300000);
  const wrong = list.filter((e) => !e.ok);
  return {
    n,
    ok: n ? list.filter((e) => e.ok).length / n : null,
    sec: ms.length ? median(ms) / 1000 : null,
    // 几秒就答错，多半是没读题
    rush: wrong.length ? wrong.filter((e) => e.ms < 4000).length / wrong.length : null,
    hint: n ? list.filter((e) => e.h || e.pk).length / n : null,
  };
}
export function walkSummary(logs) {
  const w = logs.flatMap((e) => [e.wk, e.wk2]).filter(Boolean);
  const stuck = {};
  for (const e of logs) if (e.wk?.f || e.wk?.p) (stuck[e.q.replace(/_fu$/, '')] ??= { f: 0, p: 0, i: e.wk.i }).f += e.wk.f, (stuck[e.q.replace(/_fu$/, '')].p += e.wk.p);
  return {
    n: w.length,
    sec: median(w.map((x) => x.s)),
    clean: w.length ? w.filter((x) => !x.f && !x.p).length / w.length : null,
    f: w.length ? w.reduce((s, x) => s + x.f, 0) / w.length : null,
    p: w.length ? w.reduce((s, x) => s + x.p, 0) / w.length : null,
    stuck: Object.entries(stuck).sort((a, b) => b[1].f + b[1].p - a[1].f - a[1].p).slice(0, 10),
  };
}
const groupBy = (xs, f) => xs.reduce((m, x) => ((m[f(x)] ??= []).push(x), m), {});
const pct = (x) => (x === null || x === undefined ? '—' : `${Math.round(x * 100)}%`);
const num = (x, u = '') => (x === null || x === undefined ? '—' : `${Math.round(x * 10) / 10}${u}`);
const table = (head, rows) => [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.join(' | ')} |`), ''].join('\n');
const MOD = { adaptive_g3: '三年级闯关', adaptive_frontier: '四年级闯关', adaptive_mock: '结营模拟考', adaptive_cycle: '错题复查', mg_math: '示范中学数学', mg_greek: '示范中学希腊语', english_b1: '学校英语（上学日）', english_b3: '学校英语（假日）', english_core: '英语区块四', spelling: '拼字', grammar_drill: '语法', glossary: '单词表', quiz: '选择', quiz_grammar: '选择·语法', zhgr: '汉译希', grzh: '希译汉', matching: '连连看', tf: '判断', g4_warmup: '四年级热身' };

/** 答错重学后的同类题。英语课程里单词再考的是同一个词、写句子是改到对，都不是同类题 */
const isParallel = (e) => e.fu && e.fuAttempts && !(e.m === 'english_core' && !/_fu$/.test(e.q));

export function englishCoreSummary(ec, asOfDate) {
  if (!ec || typeof ec !== 'object') return null;
  const cards = Object.values(ec.cards || {});
  return {
    totalCards: cards.length,
    box3Plus: cards.filter((c) => (Number(c?.b) || 0) >= 2).length,
    overdue: cards.filter((c) => c?.d && c.d <= asOfDate).length,
    week: Math.floor(((Number(ec.lesson) || 1) - 1) / 6) + 1,
  };
}

/** 按数字给出下一步建议；样本太少的不下结论 */
export function advise({ logs, first, walk }) {
  const out = [];
  const math = first.filter((e) => isMath(e) && SCHOOL.test(e.m));
  if (walk.n >= 15) {
    if (walk.sec > 120) out.push(`图解一次中位 ${Math.round(walk.sec)} 秒，偏长。先把最卡的几道拆细或减一步。`);
    if (walk.sec < 15) out.push(`图解一次只要 ${Math.round(walk.sec)} 秒，可能太容易，可以少给提示。`);
    if (walk.p > 0.5) out.push('思路确认平均每两次就排错一次以上，步骤名可能不清楚，要改写。');
  } else out.push(`图解只有 ${walk.n} 次，满 15 次再判断长短和难度。`);
  const lv = groupBy(first.filter((e) => e.lv >= 3), (e) => (e.lv === 4 ? '综合题' : '换情境题'));
  for (const [name, xs] of Object.entries(lv)) {
    const s = summarize(xs);
    if (s.n >= 20 && s.ok < 0.7) out.push(`${name}首答 ${pct(s.ok)}，低于 70%，先补基础或降难度。`);
    if (s.n >= 20 && s.ok > 0.85) out.push(`${name}首答 ${pct(s.ok)}，高于 85%，可以更难。`);
  }
  for (const [name, xs] of Object.entries(groupBy(first.filter((e) => SCHOOL.test(e.m)), subjectOf))) {
    const s = summarize(xs);
    const wrong = xs.filter((e) => !e.ok).length;
    if (wrong >= 10 && s.rush > 0.3) out.push(`${name}的错题里 ${pct(s.rush)} 不到 4 秒就交了，像是没读题。`);
  }
  const fu = logs.filter(isParallel);
  if (fu.length >= 15) {
    const once = fu.filter((e) => e.ok && e.fuAttempts === 1).length / fu.length;
    out.push(`答错重学后，同类题一次做对 ${pct(once)}（目标 65%）。${once < 0.65 ? '讲解还没讲透，挑没过的题改。' : '达标。'}`);
  }
  if (math.length < 20) out.push(`数学首答只有 ${math.length} 题，数字先看看，别急着改。`);
  return out;
}

export function report({ logs, from, to, topics = {}, extra = {} }) {
  const inWin = logs.filter((e) => e.d >= from && e.d <= to);
  const first = firstTries(inWin);
  const school = first.filter((e) => SCHOOL.test(e.m));
  const walk = walkSummary(inWin);
  const row = (name, xs) => {
    const s = summarize(xs);
    return [name, s.n, pct(s.ok), num(s.sec, ' 秒'), pct(s.rush), pct(s.hint)];
  };
  const H = ['', '题数', '首答对', '每题用时（中位）', '错题里不到 4 秒的', '看提示'];
  const fu = inWin.filter(isParallel);
  const chk = first.filter((e) => e.chk);
  const reason = groupBy(inWin.filter((e) => e.rs), (e) => e.rs);
  const RS = { read: '没看懂题目', rule: '方法不会', slip: '粗心' };
  const bySec = Object.entries(groupBy(school.filter(sectionOf), sectionOf)).map(([k, xs]) => [k, summarize(xs)]).filter(([, s]) => s.n >= 5).sort((a, b) => a[1].ok - b[1].ok);
  const weak = Object.entries(groupBy(school.filter((e) => !e.ok), (e) => bankId(e.q))).sort((a, b) => b[1].length - a[1].length).slice(0, 15);
  const L = [`# 做题数据分析 ${from} ～ ${to}`, '', `> 自动生成：\`node scripts/collect_practice_data.mjs\`。只留本机。首答 ${first.length} 题；已去掉沙漏撤销、自由加练和跳过。`, ''];
  L.push('## 一、下一步建议', '', ...advise({ logs: inWin, first, walk }).map((x) => `- ${x}`), '');
  L.push('## 二、每天', '', table(['日期', ...H.slice(1), '答题共几分钟', '页面版本'], Object.entries(groupBy(first, (e) => e.d)).sort().map(([d, xs]) => [...row(d, xs), Math.round(inWin.filter((e) => e.d === d).reduce((t, e) => t + Math.min(e.ms || 0, 300000), 0) / 60000), [...new Set(xs.map((e) => e.v).filter(Boolean))].join('、') || '—'])));
  L.push('## 三、各科（闯关、示范中学、学校英语）', '', table(H, Object.entries(groupBy(school, subjectOf)).map(([k, xs]) => row(k, xs))));
  L.push('## 四、各模块', '', table(H, Object.entries(groupBy(first, (e) => e.m)).sort((a, b) => b[1].length - a[1].length).map(([k, xs]) => row(MOD[k] || k, xs))));
  L.push('## 五、难度', '', table(H, Object.entries(groupBy(first.filter((e) => e.lv), (e) => e.lv)).map(([k, xs]) => row(['', '1 认得', '2 自己写', '3 换情境', '4 综合题'][k], xs))));
  L.push('## 六、数学图解', '', walk.n
    ? table(['看了几次', '每次用时（中位）', '一次没错的', '平均填错', '平均思路排错'], [[walk.n, num(walk.sec, ' 秒'), pct(walk.clean), num(walk.f), num(walk.p)]])
    : '还没有记录（2026-12-26 起才开始记）。\n');
  if (walk.stuck.length) L.push('最卡的题：', '', table(['题号', '考点', '填错', '最先卡在第几步', '思路排错'], walk.stuck.map(([q, s]) => [q, topics[q] || '', s.f, s.i || '—', s.p])));
  L.push('## 七、答错以后', '', table(['重学次数', '再试一次就对', '同类题一次做对', '重学用时（中位）', '进「请私教讲」'], [[fu.length, pct(fu.some((e) => 'rt' in e) ? fu.filter((e) => e.rt).length / fu.filter((e) => 'rt' in e).length : null), pct(fu.length ? fu.filter((e) => e.ok && e.fuAttempts === 1).length / fu.length : null), num(fu.length ? median(fu.map((e) => e.ms)) / 1000 : null, ' 秒'), fu.filter((e) => e.nt).length]]));
  if (Object.keys(reason).length) L.push(`他自己选的原因：${Object.entries(reason).map(([k, xs]) => `${RS[k]} ${xs.length} 次`).join('，')}。`, '');
  L.push(`隔天再考做对 ${pct(summarize(chk.filter((e) => e.chk === 1)).ok)}（${chk.filter((e) => e.chk === 1).length} 题）；第 7 天再考做对 ${pct(summarize(chk.filter((e) => e.chk === 7)).ok)}（${chk.filter((e) => e.chk === 7).length} 题）。`, '');
  L.push('## 八、最弱的小节（至少 5 题）', '', table(['小节', '题数', '首答对', '每题用时'], bySec.slice(0, 12).map(([k, s]) => [k, s.n, pct(s.ok), num(s.sec, ' 秒')])));
  L.push('## 九、答错的题（最多 15 道）', '', table(['题号', '考点', '错几次', '他的答案', '用时'], weak.map(([q, xs]) => [q, topics[q.replace(/#\w+$/, '')] || xs[0].conceptSlug || '', xs.length, xs.flatMap((e) => e.w || []).join('；').replace(/\|/g, '／') || '—', num(median(xs.map((e) => e.ms)) / 1000, ' 秒')])));
  if (extra.feedback) L.push('## 十、他的报错和正在等的', '', ...extra.feedback, '');
  const ec = englishCoreSummary(extra.englishCore, to);
  if (ec) {
    L.push(
      '## 十一、英语区块四',
      '',
      table(['英语复习卡总数', '第 3 格以上', '到期没复习', '现在第几周'], [[ec.totalCards, ec.box3Plus, ec.overdue, `第 ${ec.week} 周`]])
    );
  }
  return L.join('\n');
}

// ── 读云端、存本机 ──
function main() {
  const src = fs.readFileSync(path.join(repo, 'frontend/src/firebase.ts'), 'utf8');
  const key = src.match(/apiKey:\s*"([^"]+)"/)[1];
  const base = 'https://firestore.googleapis.com/v1/projects/leon-greek-coach/databases/(default)/documents/leon_greek_coach';
  const val = (v) => {
    const [k, x] = Object.entries(v)[0];
    if (k === 'mapValue') return Object.fromEntries(Object.entries(x.fields || {}).map(([a, b]) => [a, val(b)]));
    if (k === 'arrayValue') return (x.values || []).map(val);
    return k === 'integerValue' || k === 'doubleValue' ? Number(x) : k === 'nullValue' ? null : x;
  };
  const get = (id) => {
    const raw = execFileSync('curl', ['-sS', '--compressed', '-w', '\n%{http_code}', `${base}/${id}?key=${key}`], { encoding: 'utf8', maxBuffer: 64e6 });
    const cut = raw.lastIndexOf('\n');
    const code = Number(raw.slice(cut + 1));
    if (code === 404) return null;
    if (code !== 200) throw new Error(`读 ${id} 失败：HTTP ${code}`);
    return val({ mapValue: { fields: JSON.parse(raw.slice(0, cut)).fields || {} } });
  };
  const i = process.argv.indexOf('--days');
  const days = i > 0 ? Math.max(1, Number(process.argv[i + 1]) || 7) : 7;
  // 记录放主项目文件夹，不放 worktree，免得清理时丢
  const home = path.dirname(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: repo, encoding: 'utf8' }).trim());
  const dir = path.join(home, '过程记录/做题数据');
  const rawFile = path.join(dir, '原始记录.json');
  fs.mkdirSync(dir, { recursive: true });

  const months = [...new Set([day(-7), day()].map((d) => d.slice(0, 7).replace('-', '_')))];
  const cloud = months.flatMap((m) => get(`answer_log_${m}`)?.entries || []);
  const old = fs.existsSync(rawFile) ? JSON.parse(fs.readFileSync(rawFile, 'utf8')) : [];
  const logs = mergeLogs(old, cloud);
  if (logs.length < old.length) throw new Error('合并后反而变少，先不覆盖');
  fs.writeFileSync(rawFile, JSON.stringify(logs));

  const topics = {};
  const banks = path.join(repo, 'frontend/public/question_banks');
  for (const f of fs.readdirSync(banks).filter((x) => x.endsWith('.json'))) {
    const j = JSON.parse(fs.readFileSync(path.join(banks, f), 'utf8'));
    for (const q of j.questions || j.items || []) topics[q.id] = q.topicZh || '';
    if (f === 'english_core.json') for (const w of j.words) topics[w.id] = `${w.en} ${w.zh}`;
  }
  for (const f of ['model_gymnasium_math.json', 'model_gymnasium_greek.json'])
    for (const q of JSON.parse(fs.readFileSync(path.join(repo, 'frontend/src/data', f), 'utf8'))) topics[q.id] = q.topic || '';

  const mastery = get('model_gym_mastery')?.state || {};
  const from = day(-(days - 1));
  const fb = (get('user_feedback_0')?.user_feedback || []).filter((x) => (x.date || '') >= from);
  const feedback = [
    `- 这段时间报错 ${fb.length} 条，待处理 ${fb.filter((x) => x.status === 'pending').length} 条。`,
    ...fb.slice(-15).map((x) => `  - ${x.date} ${x.questionId || ''}：${String(x.greek || '').slice(0, 60)}（他写：${x.userTyped || '—'}）`),
    `- 请私教讲：${(mastery.tutorList || []).length} 条${(mastery.tutorList || []).slice(-8).map((x) => `；${x.topicZh}`).join('')}`,
    `- 放到后面还没回来做的题：${(mastery.recentOverflowQueue || []).filter((q) => q.skips).length} 道；等着复查的错题：${(mastery.due48hQueue || []).length} 道。`,
  ];
  const md = report({ logs, from, to: day(), topics, extra: { feedback, englishCore: mastery.englishCore } });
  const out = path.join(dir, `做题数据分析_${day()}.md`);
  fs.writeFileSync(out, md);
  console.log(`云端 ${cloud.length} 条，本机累计 ${logs.length} 条（${logs[0]?.d} ～ ${logs.at(-1)?.d}）\n报告：${out}`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
