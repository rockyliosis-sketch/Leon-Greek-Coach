// 图解的通用检查：启蒙题和练习册题共用（不是单独的测试）
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const src = readFileSync(new URL('../../frontend/src/lib/mathVisual.ts', import.meta.url), 'utf8');
const file = join(mkdtempSync(join(tmpdir(), 'mv-')), 'mathVisual.mjs');
writeFileSync(file, stripTypeScriptTypes(src));
export const M = await import(file);

export const texts = (d) => {
  switch (d.k) {
    case 'bar': return d.rows.flatMap((r) => [r.l, r.t, ...r.s.map((s) => s[1])]);
    case 'line': return [...d.p.map((p) => p[1]), ...d.j.map((j) => j[2])];
    case 'flow': return [...d.b, ...d.f, ...d.r];
    case 'rect': return [d.top, d.left, d.mid, d.inner?.[4] || '', d.gap?.[1] || ''];
    case 'grid': return d.g.map((g) => g.t);
    case 'table': return d.rows.flat();
    case 'coord': return d.t;
    case 'draw': return d.e.map((e) => e.s || '');
    default: return [];
  }
};
const num = (s) => Number(s.replace(',', '.'));
export const count = { sums: 0, n: 0 };
export const check = (id, v, answer, svg) => {
  count.n++;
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
    // 空格后面留着的几个字里，不能有要填的内容
    const tail = M.tailBeforeFill(body.split(']]')[1] || '');
    assert.ok(!tail.includes(blanks[0].blank), `${id} 空格后面露答案：${body}`);
    const full = body.replace(/\[\[([^\]|]*)[^\]]*\]\]/g, '$1');
    for (const m of full.matchAll(/(?<![\d,:/=] ?)([(\d][\d,\s()+\-×÷]*[+\-×÷][\d,\s()+\-×÷]*) = ([\d,]*\d)(?![/\d:]| [-+×÷])/g)) {
      const left = Function(`return ${m[1].replace(/(\d),(\d)/g, '$1.$2').replace(/×/g, '*').replace(/÷/g, '/')}`)();
      assert.ok(Math.abs(left - num(m[2])) < 1e-6, `${id} 算错：${full}`);
      count.sums++;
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
