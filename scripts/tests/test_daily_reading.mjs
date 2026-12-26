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
// 每日任务里的位置
const index = JSON.parse(fs.readFileSync(new URL('../../frontend/src/data/daily_readings_index.json', import.meta.url)));
assert.equal(index.length, 14);
assert.equal(L.thirdModule('2026-12-26', [], 14), 'truefalse', '开始日期前不变');
assert.equal(L.thirdModule('2026-12-27', [], 14), 'daily_reading');
assert.equal(L.thirdModule('2026-12-27', ['truefalse'], 14), 'truefalse', '已做过判断题的不用再读');
assert.equal(L.thirdModule('2027-01-10', [], 0), 'truefalse', '库存用完换回判断题');
assert.equal(L.thirdModule('2027-01-09', ['daily_reading'], 0), 'daily_reading', '刚读完最后一篇的当天不变');
assert.ok(L.isCoreModuleDone('truefalse', ['truefalse']) && L.isCoreModuleDone('truefalse', ['daily_reading']) && !L.isCoreModuleDone('truefalse', ['quiz']));
// 连读到用完：集数按顺序，不重复，每天都有得读；隔天先回想
let state = {}, days = 0, day = 27, seen = [];
const date = (n) => new Date(Date.UTC(2026, 11, n)).toISOString().slice(0, 10);
while (L.readingsLeft(index, state) > 0) {
  const plan = L.planReadings(index, state, date(day));
  assert.ok(plan.offered.length >= 1 && plan.offered.length <= 2);
  assert.equal(Boolean(plan.recallId), days > 0);
  if (plan.recallId) state = { ...state, [plan.recallId]: { ...state[plan.recallId], recallD: date(day) } };
  assert.equal(L.planReadings(index, state, date(day)).recallId, undefined, '一篇只回想一次');
  const id = plan.offered[days % plan.offered.length];
  const item = index.find((x) => x.id === id);
  assert.ok(index.filter((x) => x.series === item.series && x.part < item.part).every((x) => state[x.id]?.doneD), '不能跳集');
  // 先交第一遍，没读完：第二天只能接着读这一篇
  state = { ...state, [id]: { d: date(day), first: {}, score: 4, total: 5, sec: 200, tier: 1 } };
  assert.deepEqual(L.planReadings(index, state, date(day + 1)), { offered: [id], resumeId: id });
  state = { ...state, [id]: { ...state[id], doneD: date(day) } };
  seen.push(id); days += 1; day += 1;
}
assert.equal(days, 14); assert.equal(new Set(seen).size, 14);
assert.deepEqual(L.planReadings(index, state, date(day)).offered, []);
assert.equal(L.suggestedTier(state), 2);
console.log('每日一篇规则检查通过，14 篇够 14 天');
