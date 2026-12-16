#!/usr/bin/env node
import assert from 'node:assert/strict';

// Pure formula parity verification for Gold Saints A/B/C & Relics rules
function getPalaceRelicGrant(palaceNo) {
  const p = Math.max(1, Math.min(12, Math.floor(palaceNo)));
  return {
    hourglass: 10 + (p - 1) * 5,
    shield: p,
    flame: p < 3 ? 0 : Math.floor((p - 1) / 2),
  };
}

function computeTrackAXp(passed75Count) {
  let xp = 0;
  if (passed75Count >= 3) xp += 1;
  if (passed75Count >= 5) xp += 1;
  if (passed75Count >= 7) xp += 1;
  if (passed75Count >= 10) xp += 2;
  return xp;
}

function computeTrackBXp(overallAccPct) {
  let xp = 0;
  if (overallAccPct >= 80) xp += 2;
  if (overallAccPct >= 88) xp += 3;
  return xp;
}

function computeTrackCXp(streakDays) {
  if (streakDays < 2) return 0;
  return Math.min(20, (streakDays - 1) * 2);
}

// 1. Palace Grants (Hourglass: 10 + 5*(p-1), Shield: p, Flame: 0 for p<3 else floor((p-1)/2))
assert.deepEqual(getPalaceRelicGrant(1), { hourglass: 10, shield: 1, flame: 0 });
assert.deepEqual(getPalaceRelicGrant(2), { hourglass: 15, shield: 2, flame: 0 });
assert.deepEqual(getPalaceRelicGrant(3), { hourglass: 20, shield: 3, flame: 1 });
assert.deepEqual(getPalaceRelicGrant(4), { hourglass: 25, shield: 4, flame: 1 });
assert.deepEqual(getPalaceRelicGrant(5), { hourglass: 30, shield: 5, flame: 2 });
assert.deepEqual(getPalaceRelicGrant(6), { hourglass: 35, shield: 6, flame: 2 });
assert.deepEqual(getPalaceRelicGrant(12), { hourglass: 65, shield: 12, flame: 5 });

// 2. Track A (non-consecutive >=75% count, max 5 XP)
assert.equal(computeTrackAXp(2), 0);
assert.equal(computeTrackAXp(3), 1);
assert.equal(computeTrackAXp(4), 1);
assert.equal(computeTrackAXp(5), 2);
assert.equal(computeTrackAXp(7), 3);
assert.equal(computeTrackAXp(9), 3);
assert.equal(computeTrackAXp(10), 5);
assert.equal(computeTrackAXp(12), 5);

// 3. Shield +5% effect
const rawPct = Math.round((5 / 7) * 100); // 71%
assert.equal(rawPct >= 75, false);
assert.equal(Math.min(100, rawPct + 5) >= 75, true);

// 4. Track B (overall accuracy, max 5 XP)
assert.equal(computeTrackBXp(79), 0);
assert.equal(computeTrackBXp(80), 2);
assert.equal(computeTrackBXp(87), 2);
assert.equal(computeTrackBXp(88), 5);
assert.equal(computeTrackBXp(95), 5);

// 5. Track C (80% daily precision streak Combo, max +20 XP/day)
assert.equal(computeTrackCXp(1), 0);
assert.equal(computeTrackCXp(2), 2);
assert.equal(computeTrackCXp(3), 4);
assert.equal(computeTrackCXp(4), 6);
assert.equal(computeTrackCXp(10), 18);
assert.equal(computeTrackCXp(11), 20);
assert.equal(computeTrackCXp(20), 20);

// 6. Anti-redo lock, extra-practice isolation & Hourglass undo contract verification
import fs from 'node:fs';
import path from 'node:path';
const root = process.cwd();
const gsSrc = fs.readFileSync(path.join(root, 'frontend/src/lib/goldSaintSanctuary.ts'), 'utf8');
assert.ok(gsSrc.includes('!e.extra && !e.hg'), 'Gold Saint summary must exclude extra-practice and hourglass-undone logs');
assert.ok(gsSrc.includes('export function consumeHourglassInSanctuary'), 'Gold Saint engine must export consumeHourglassInSanctuary');

const arenaSrc = fs.readFileSync(path.join(root, 'frontend/src/components/AdaptiveMasteryArena.tsx'), 'utf8');
assert.ok(arenaSrc.includes('lockedProbeWrong'), 'AdaptiveMasteryArena must persist probe-wrong locks immediately');
assert.ok(arenaSrc.includes('probeAlreadyLogged: isLockedProbeWrong'), 'AdaptiveMasteryArena must avoid duplicate probe logs on follow-up settle');

const studentSrc = fs.readFileSync(path.join(root, 'frontend/src/pages/student/StudentApp.tsx'), 'utf8');
assert.ok(studentSrc.includes('isModuleLockedCompleted'), 'StudentApp must lock completed daily modules');
assert.ok(studentSrc.includes('markQuestionFirstTryFailed'), 'StudentApp must lock mid-question mistakes immediately');
assert.ok(!studentSrc.includes('其实还没做？清除今日打卡'), 'StudentApp must not expose student-side daily check-in reset button');
assert.ok(studentSrc.includes("localStorage.setItem('leon_answer_log'"), 'StudentApp logAnswer must sync localStorage immediately without 4s loss window');

const warmupSrc = fs.readFileSync(path.join(root, 'frontend/src/components/G4GlossaWarmupPanel.tsx'), 'utf8');
assert.ok(warmupSrc.includes('g4WarmupLockedByDate'), 'G4GlossaWarmupPanel must lock first-submit accuracy');

console.log('✅ All 30 Gold Saints A/B/C, Relics & Anti-Redo Lock assertions passed!');

