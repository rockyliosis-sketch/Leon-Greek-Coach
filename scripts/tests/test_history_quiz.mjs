#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  aggregateLessonCloudProgress,
  applyHistoryStepToMission,
  computeHistoryMasteryProgress,
  formatHistoryMasteryLine,
  formatHistoryQuizShortTag,
  isEpisodeCompleteForDay,
  maxAllowedSkips,
  resolveEpisodeStepStatus,
  splitLessonPractice,
} from '../../frontend/src/lib/historyQuizEngine.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const histDir = path.join(root, 'frontend/src/data/history');
const catalogPath = path.join(root, 'frontend/src/data/history_catalog.json');

// 1. Verify all 91 history lessons practice data integrity & splitLessonPractice
const unitFiles = fs
  .readdirSync(histDir)
  .filter((f) => /^g\d+_unit\d+\.json$/.test(f))
  .sort();

const allLessons = [];
for (const f of unitFiles) {
  const arr = JSON.parse(fs.readFileSync(path.join(histDir, f), 'utf8'));
  allLessons.push(...arr);
}
assert.equal(allLessons.length, 91, 'Expected 91 history lessons across G3 + G4');

let totalObj = 0;
let totalPrompt = 0;
for (const lesson of allLessons) {
  const { objective, promptCards } = splitLessonPractice(lesson.practice);
  assert.ok(objective.length >= 2, `${lesson.id} should have >= 2 objective workbook questions`);
  assert.ok(objective.length <= 5, `${lesson.id} should not exceed 5 objective workbook questions`);
  totalObj += objective.length;
  totalPrompt += promptCards.length;
  for (const q of objective) {
    assert.notEqual(q.type, 'prompt_card');
    if (q.type === 'choice' || q.type === 'truefalse') {
      assert.ok(Array.isArray(q.options) && q.options.length >= 2, `${lesson.id} invalid options`);
      assert.ok(q.options.includes(q.answer), `${lesson.id} answer missing from options`);
    } else if (q.type === 'match') {
      assert.ok(Array.isArray(q.pairs) && q.pairs.length >= 2, `${lesson.id} invalid pairs`);
    } else {
      assert.fail(`Unexpected question type ${q.type} in ${lesson.id}`);
    }
  }
}
assert.equal(totalObj + totalPrompt, 475, 'Expected 475 total existing practice questions');

// 2. Skip budget rule: >=4 -> 1 skip allowed; <=3 -> 0 skips allowed
assert.equal(maxAllowedSkips(2), 0);
assert.equal(maxAllowedSkips(3), 0);
assert.equal(maxAllowedSkips(4), 1);
assert.equal(maxAllowedSkips(5), 1);

// 3. 3-step completion state machine (zh + el + quizPassed)
const sampleLesson = allLessons[0];
const today = '2026-12-16';

// Step A: zh only -> not complete
const r1 = applyHistoryStepToMission({
  todayStr: today,
  lesson: sampleLesson,
  allLessons,
  update: { kind: 'audio', track: 'zh', heardSec: 600 },
});
assert.equal(r1.audioBothDone, false);
assert.equal(r1.allThreeDone, false);
assert.equal(r1.nextMission.historyLog?.listened, false);
assert.deepEqual(r1.nextMission.historyLog?.episodeIds, []);

// Step B: el added -> audioBothDone true, still not complete until quiz passed
const r2 = applyHistoryStepToMission({
  todayStr: today,
  prevMission: r1.nextMission,
  lesson: sampleLesson,
  allLessons,
  update: { kind: 'audio', track: 'el', heardSec: 120 },
});
assert.equal(r2.audioBothDone, true);
assert.equal(r2.allThreeDone, false);
assert.equal(r2.nextMission.historyLog?.listened, false);
assert.deepEqual(r2.nextMission.historyLog?.episodeIds, []);

// Step C: quiz passed -> allThreeDone true, listened = true, episodeIds includes lesson, note has quiz score
const r3 = applyHistoryStepToMission({
  todayStr: today,
  prevMission: r2.nextMission,
  lesson: sampleLesson,
  allLessons,
  update: {
    kind: 'quiz',
    outcome: { total: 4, firstTryCorrect: 3, skipped: 0, passedAt: '2026-12-16T09:00:00Z' },
  },
});
assert.equal(r3.allThreeDone, true);
assert.equal(r3.newlyCompletedEpisode, true);
assert.equal(isEpisodeCompleteForDay(r3.entry), true);
assert.equal(r3.nextMission.historyLog?.listened, true);
assert.deepEqual(r3.nextMission.historyLog?.episodeIds, [sampleLesson.id]);
assert.equal(formatHistoryQuizShortTag(r3.entry), '练习 3/4 对 · 75%');
assert.ok(r3.nextMission.historyLog?.episodeNote.includes('练习 3/4 对 · 75%'));

// Step C2: Re-practicing an already passed quiz MUST preserve original first-try accuracy (anti-whitewash lock)
const r3Replay = applyHistoryStepToMission({
  todayStr: today,
  prevMission: r3.nextMission,
  lesson: sampleLesson,
  allLessons,
  update: {
    kind: 'quiz',
    outcome: { total: 4, firstTryCorrect: 4, skipped: 0, passedAt: '2026-12-16T09:10:00Z' },
  },
});
assert.equal(r3Replay.newlyCompletedEpisode, false);
assert.equal(r3Replay.entry.quizFirstTryCorrect, 3, 'Replay must NOT overwrite locked first-try score');
assert.equal(formatHistoryQuizShortTag(r3Replay.entry), '练习 3/4 对 · 75%');

// Step D: Reverse order (quiz first, then zh, then el) also completes properly
const qFirst = applyHistoryStepToMission({
  todayStr: today,
  lesson: allLessons[1],
  allLessons,
  update: { kind: 'quiz', outcome: { total: 5, firstTryCorrect: 5, skipped: 0 } },
});
assert.equal(qFirst.allThreeDone, false);
assert.equal(qFirst.nextMission.historyLog?.listened, false);
const qZh = applyHistoryStepToMission({
  todayStr: today,
  prevMission: qFirst.nextMission,
  lesson: allLessons[1],
  allLessons,
  update: { kind: 'audio', track: 'zh', heardSec: 500 },
});
assert.equal(qZh.allThreeDone, false);
const qAll = applyHistoryStepToMission({
  todayStr: today,
  prevMission: qZh.nextMission,
  lesson: allLessons[1],
  allLessons,
  update: { kind: 'audio', track: 'el', heardSec: 110 },
});
assert.equal(qAll.allThreeDone, true);
assert.equal(qAll.nextMission.historyLog?.listened, true);
assert.deepEqual(qAll.nextMission.historyLog?.episodeIds, [allLessons[1].id]);

// 4. Multi-grade mastery progress & future G5 extensibility
const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
assert.equal(catalog.length, 91);

const partialMastery = computeHistoryMasteryProgress(
  {
    '2026-12-15': { historyLog: { listened: true, episodesCount: 1, episodeNote: '', episodeIds: ['g3_u1_l1'] } },
    '2026-12-16': { historyLog: { listened: true, episodesCount: 1, episodeNote: '', episodeIds: ['g4_u1_l1'] } },
  },
  catalog
);
assert.equal(partialMastery.completedTotal, 2);
assert.equal(partialMastery.totalLessons, 91);
assert.equal(partialMastery.allGraduated, false);
assert.equal(formatHistoryMasteryLine(partialMastery), '三年级 1/47 · 四年级 1/44（共 2/91 集）');

// All 91 completed -> allGraduated true
const fullMastery = computeHistoryMasteryProgress(
  {
    '2026-12-16': {
      historyLog: { listened: true, episodesCount: 91, episodeNote: '', episodeIds: catalog.map((c) => c.id) },
    },
  },
  catalog
);
assert.equal(fullMastery.allGraduated, true);
assert.ok(formatHistoryMasteryLine(fullMastery).includes('全 91 集首轮已全通'));

// Hypothetical Grade 5 added later -> auto-expands without code change
const withG5 = computeHistoryMasteryProgress(
  {
    '2026-12-16': {
      historyLog: { listened: true, episodesCount: 91, episodeNote: '', episodeIds: catalog.map((c) => c.id) },
    },
  },
  [...catalog, { id: 'g5_u1_l1', grade: 5 }]
);
assert.equal(withG5.totalLessons, 92);
assert.equal(withG5.allGraduated, false);
assert.equal(withG5.byGrade.length, 3);
assert.equal(withG5.byGrade[2].grade, 5);
assert.equal(withG5.byGrade[2].completed, 0);

// 5. Cross-day / cross-device progress aggregation & carryover (e.g. Phone Chrome listened zh+el yesterday, Computer opens today)
const crossDayMissions = {
  '2026-12-18': r2.nextMission, // zh=true, el=true, quizPassed=false on Day 1
};
const aggCross = aggregateLessonCloudProgress(crossDayMissions, sampleLesson.id);
assert.equal(aggCross.zh, true);
assert.equal(aggCross.el, true);
assert.equal(aggCross.quizPassed, false);
assert.equal(aggCross.hasAnyCloudProgress, true);

const resolvedDay2 = resolveEpisodeStepStatus(crossDayMissions, sampleLesson.id, '2026-12-19');
assert.equal(resolvedDay2.zh, true, 'Day 2 on computer must still see Day 1 zh completion');
assert.equal(resolvedDay2.el, true, 'Day 2 on computer must still see Day 1 el completion');
assert.equal(resolvedDay2.quizPassed, false);

// Completing quiz on Day 2 with priorEntry from Day 1 completes the episode for Day 2
const day2Complete = applyHistoryStepToMission({
  todayStr: '2026-12-19',
  priorEntry: { zh: aggCross.zh, el: aggCross.el, zhHeardSec: aggCross.zhHeardSec, elHeardSec: aggCross.elHeardSec },
  lesson: sampleLesson,
  allLessons,
  update: { kind: 'quiz', outcome: { total: 4, firstTryCorrect: 4, skipped: 0 } },
});
assert.equal(day2Complete.allThreeDone, true);
assert.equal(day2Complete.nextMission.historyLog?.listened, true);
assert.deepEqual(day2Complete.nextMission.historyLog?.episodeIds, [sampleLesson.id]);

// 6. Isolation guarantee: verify goldSaintSanctuary.ts does NOT reference history_quiz or historyLog
const sanctuarySrc = fs.readFileSync(
  path.join(root, 'frontend/src/lib/goldSaintSanctuary.ts'),
  'utf8'
);
assert.ok(!sanctuarySrc.includes('history_quiz'), 'Gold Saints must stay isolated from history_quiz');
assert.ok(!sanctuarySrc.includes('historyLog'), 'Gold Saints must stay isolated from historyLog');

console.log(
  `✅ ALL history quiz tests passed! (91 lessons, ${totalObj} objective Qs + ${totalPrompt} optional prompt cards = 475, 3-step state machine, multi-grade/G5 extensibility, Gold Saints isolation)`
);
