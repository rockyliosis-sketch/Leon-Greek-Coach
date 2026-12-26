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
console.log('做题数据检查通过');
