// 数学图解：每题都有、算式对、图不提前露答案、思路确认能过也拦得住
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { M, check, count } from './math_visual_check.mjs';

const bank = JSON.parse(readFileSync(new URL('../../frontend/src/data/model_gymnasium_math.json', import.meta.url), 'utf8'));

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
console.log(`数学图解检查通过：${count.n} 份，核对算式 ${count.sums} 条`);
