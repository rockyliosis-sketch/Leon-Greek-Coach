// 练习册数学图解：整节都有、算式对、最后算到的就是标准答案、图和文字都不提前露出要填的数
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { M, check, count, texts } from './math_visual_check.mjs';

const root = new URL('../../frontend/', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const hash = (s) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return String(h >>> 0);
};
const books = readdirSync(new URL('public/question_banks/visuals/', root)).map((f) => f.replace('.json', ''));
const listed = read('src/lib/workbookVisuals.ts').match(/WORKBOOK_VISUAL_BOOKS = new Set<string>\(\[([^\]]*)\]/)[1].match(/[\w-]+/g);
assert.deepEqual([...listed].sort(), [...books].sort(), '登记的书和图解文件对不上');

// 答案是上一步结果里的一位，图上本来就看得到
const DIGIT_OF = new Set(['g3-math-wb-b-u15-p12_13-e-01_fu']);

// 1.200 和 1200 当成同一个数
const tokens = (s) => new Set((String(s).match(/\d+(?:[.,]\d+)*/g) || []).map((n) => (/^\d{1,3}(\.\d{3})+$/.test(n) ? n.replaceAll('.', '') : n)));
const plain = (s) => s.replace(/\[\[([^\]|]*)[^\]]*\]\]/g, '$1');
const challenge = JSON.parse(read('public/question_banks/challenge_l4.json'));
const retired = new Set(challenge.retired); // 已经不出的题不用做图解
const sections = new Map();
const problems = [];

function one(id, q, v) {
  check(id, v, q.expectedAnswer);
  const known = tokens(`${q.promptEl} ${q.promptZh}`);
  v.s.forEach(([, body], i) => {
    const blank = M.parseStep(body).find((p) => 'blank' in p);
    if (!blank.choices.length) {
      const shown = [
        ...texts(v.d).map((t) => M.reveal(t, i).text),
        `${body.split('[[')[0]} ${M.tailBeforeFill(body.split(']]')[1] || '')}`,
      ];
      const small = /^\d$/.test(blank.blank); // 一位数常和别的数位撞上，靠人看
      if (!small && !known.has(blank.blank) && !DIGIT_OF.has(id))
        for (const t of shown) assert.ok(!tokens(t).has(blank.blank), `${id} 第 ${i + 1} 步提前露出 ${blank.blank}：${t}`);
      assert.ok(!tokens(shown.at(-1)).has(blank.blank) || known.has(blank.blank) || small, `${id} 第 ${i + 1} 步文字里就有答案`);
    }
    assert.ok(!/[A-DΑ-Δ] ?项|选 ?[A-D]\b/.test(body), `${id} 提到选项字母`);
    known.add(blank.blank);
    for (const t of tokens(plain(body))) known.add(t);
  });
  // 答案里有数的，最后一步填的数要在答案里；排大小、选一句话的题最后一步是选择
  const last = M.parseStep(v.s.at(-1)[1]).find((p) => 'blank' in p);
  const want = [...tokens(q.expectedAnswer)];
  if (!last.choices.length && !q.expectedAnswer.includes('<'))
    assert.ok(want.length ? want.some((n) => M.sameValue(n, last.blank)) : v.s.some(([, b]) => b.includes('|')), `${id} 最后填的是 ${last.blank}，标准答案是 ${q.expectedAnswer}`);
}

for (const book of books) {
  const visuals = JSON.parse(read(`public/question_banks/visuals/${book}.json`));
  const bank = [...JSON.parse(read(`public/question_banks/${book}.json`)).questions, ...challenge.questions.filter((q) => q.bookId === book)].filter((q) => !retired.has(q.id));
  const byId = new Map(bank.map((q) => [q.id, q]));
  for (const [id, entry] of Object.entries(visuals)) {
    const q = byId.get(id);
    assert.ok(q, `${id} 题库里没有`);
    const sec = id.replace(/-[a-z]-\d+$/, '');
    sections.set(sec, bank.filter((x) => x.id.startsWith(`${sec}-`)).length);
    for (const [name, x] of [[id, q], [`${id}_fu`, q.followUp]]) {
      const v = entry[hash(`${x.promptEl}|${x.expectedAnswer}`)];
      assert.ok(v, `${name} 图解和题目对不上，重跑 scripts/workbook_visuals/build.py`);
      try { one(name, x, v); } catch (e) { problems.push(e.message); }
    }
  }
  for (const [sec, want] of sections) {
    if (!sec.startsWith(book)) continue;
    assert.equal(Object.keys(visuals).filter((id) => id.startsWith(`${sec}-`)).length, want, `${sec} 没做全`);
  }
}
const demo = { s: [['先算', '148 + 275 = [[423]]']] };
assert.ok(M.tipGivesAway('算 500 - 423 时注意退位', demo, '148 275 500') && !M.tipGivesAway('不要漏掉 275', demo, '148 275 500'));
assert.equal(M.tailBeforeFill('，▲ 是 7'), '');
assert.equal(M.tailBeforeFill(' 本，再分'), ' 本');
assert.equal(problems.length, 0, `\n${problems.join('\n')}`);
console.log(`练习册图解检查通过：${sections.size} 节 ${count.n} 份，核对算式 ${count.sums} 条`);
