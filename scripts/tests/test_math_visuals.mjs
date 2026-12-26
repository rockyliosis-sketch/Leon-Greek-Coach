// 数学图解：每题都有、算式对、图不提前露答案、思路确认能过也拦得住
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const src = readFileSync(new URL('../../frontend/src/lib/mathVisual.ts', import.meta.url), 'utf8');
const file = join(mkdtempSync(join(tmpdir(), 'mv-')), 'mathVisual.mjs');
writeFileSync(file, stripTypeScriptTypes(src));
const M = await import(file);
const bank = JSON.parse(readFileSync(new URL('../../frontend/src/data/model_gymnasium_math.json', import.meta.url), 'utf8'));

const texts = (d) => {
  switch (d.k) {
    case 'bar': return d.rows.flatMap((r) => [r.l, r.t, ...r.s.map((s) => s[1])]);
    case 'line': return [...d.p.map((p) => p[1]), ...d.j.map((j) => j[2])];
    case 'flow': return [...d.b, ...d.f, ...d.r];
    case 'rect': return [d.top, d.left, d.mid, d.inner?.[4] || '', d.gap?.[1] || ''];
    case 'grid': return d.g.map((g) => g.t);
    case 'table': return d.rows.flat();
    case 'coord': return d.t;
    default: return [];
  }
};
const num = (s) => Number(s.replace(',', '.'));
let sums = 0;
let n = 0;
const check = (id, v, answer, svg) => {
  n++;
  assert.ok(v, `${id} 没有图解`);
  assert.ok(v.s.length >= 2 && v.s.length <= 4, `${id} 步数`);
  assert.equal(v.o.length, v.s.length, `${id} 先后`);
  if (v.d.k === 'own') assert.ok(svg, `${id} 说用题目的图，但题目没有图`);
  const names = [...v.s.map((s) => M.planName(s[0])), v.x];
  assert.equal(new Set(names).size, names.length, `${id} 思路名重复：${names}`);
  for (const [, body] of v.s) {
    const blanks = M.parseStep(body).filter((p) => 'blank' in p);
    assert.equal(blanks.length, 1, `${id} 每步要正好一个空：${body}`);
    assert.ok(M.sameValue(blanks[0].blank, blanks[0].blank));
    assert.ok(!M.sameValue('', blanks[0].blank));
    const full = body.replace(/\[\[([^\]|]*)[^\]]*\]\]/g, '$1');
    for (const m of full.matchAll(/(?<![\d,:/=] ?)([(\d][\d,\s()+\-×÷]*[+\-×÷][\d,\s()+\-×÷]*) = ([\d,]*\d)(?![/\d:]| [-+×÷])/g)) {
      const left = Function(`return ${m[1].replace(/(\d),(\d)/g, '$1.$2').replace(/×/g, '*').replace(/÷/g, '/')}`)();
      assert.ok(Math.abs(left - num(m[2])) < 1e-6, `${id} 算错：${full}`);
      sums++;
    }
  }
  // 问号都填得上，最后一步之后图里不剩问号（题目本来就写问号的除外）
  for (const t of texts(v.d)) {
    for (const m of t.matchAll(/@(\d)/g)) assert.ok(Number(m[1]) >= 1 && Number(m[1]) <= v.s.length, `${id} @${m[1]}`);
    assert.ok(!M.reveal(t, 9).text.includes('@'), `${id} 露出标记 ${t}`);
  }
  // 按正确顺序点得完；用不上的一步、跳步都拦住
  const picked = [];
  const order = v.o.map((o, i) => [o, i]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  for (const i of order) {
    assert.ok(!M.isNextStep(v, picked, -1));
    assert.ok(M.isNextStep(v, picked, i), `${id} 正确顺序点不通`);
    picked.push(i);
  }
  const last = v.s.length - 1;
  if (v.o[last] > v.o[0]) assert.ok(!M.isNextStep(v, [], last), `${id} 可以跳步`);
};
for (const q of bank) {
  check(q.id, q.visual, q.options[q.answerIndex], q.svgDiagram);
  if (q.followUp) {
    check(`${q.id}_fu`, q.followUp.visual, q.followUp.expectedAnswer);
    assert.equal(q.followUp.options[q.followUp.answerIndex], q.followUp.expectedAnswer);
    assert.notEqual(q.followUp.promptEl, q.greekStem);
  }
  // 提醒在公布答案前就显示
  const a = q.options[q.answerIndex].replace(/[^\d,/:]/g, '');
  if (Number(q.id.slice(-3)) > 60 && a.length > 1) assert.ok(!new RegExp(`(?<![\\d,])${a}(?![\\d,])`).test(q.explanation.trapWarning), `${q.id} 提醒露答案`);
}
assert.ok(M.sameValue('1.625', '1625') && M.sameValue('2.6', '2,60') && M.sameValue('7:40', '07:40') && M.sameValue('3/8', '3/8'));
assert.ok(!M.sameValue('3.07', '3,7') && !M.sameValue('8,6', '86') && !M.sameValue('abc', '28'));
console.log(`数学图解检查通过：${n} 份，核对算式 ${sums} 条`);
