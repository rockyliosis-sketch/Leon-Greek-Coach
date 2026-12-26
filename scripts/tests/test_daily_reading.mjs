// 运行：node --experimental-strip-types scripts/tests/test_daily_reading.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as L from '../../frontend/src/lib/dailyReading.ts';
const { readings } = JSON.parse(fs.readFileSync(new URL('../../frontend/src/data/daily_readings.json', import.meta.url)));
const o = (tier, score, tooHard = false) => ({ tier, score, total: 5, tooHard });
assert.equal(L.nextTier([]), 0);
assert.equal(L.nextTier([o(1, 4), o(1, 2), o(1, 5), o(1, 4)]), 2);
assert.equal(L.nextTier([o(1, 4), o(1, 5)]), 1);
assert.equal(L.nextTier([o(1, 2), o(1, 2)]), 0);
assert.equal(L.nextTier([o(1, 2), o(1, 3)]), 1);
assert.equal(L.nextTier([o(1, 5, true)]), 0);
assert.equal(L.nextTier([o(0, 0), o(0, 0)]), 0);
assert.equal(L.nextTier([o(4, 5), o(4, 5), o(4, 5)]), 4);
assert.equal(L.nextTier([o(0, 5), o(0, 5), o(1, 5)]), 1, '上一级的好成绩不能带到新一级');
for (const r of readings) {
  const right = Object.fromEntries(r.questions.map((q) => [q.id, q.answer]));
  assert.equal(L.independentScore(r, right), 5);
  assert.equal(L.independentScore(r, {}), 0);
  assert.deepEqual(L.reviewQuestions(r, right).map((q) => q.id), [r.checkIfPerfect]);
  assert.equal(L.reviewQuestions(r, {}).length, 5);
  for (const p of r.paragraphs) for (const s of p) {
    assert.equal(L.tokenize(s).join(''), s);
    for (const t of L.tokenize(s).filter(L.isWord)) assert.ok(r.gloss[L.wordKey(t)] || r.small[L.wordKey(t)] || r.small[t], t);
  }
}
console.log('每日一篇规则检查通过');
