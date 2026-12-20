#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  collectPausedCandidates,
  hasAnyRunningTimer,
  isExerciseActionKeydown,
  resolveTimerGuardDecision,
} from '../../frontend/src/lib/timerExerciseGuard.ts';

function makeMission(overrides = {}) {
  return {
    date: '2026-12-20',
    blocks: {},
    vocabTimers: {
      morning: { elapsedSec: 0, runningSinceMs: null, completed: false },
      afternoon: { elapsedSec: 0, runningSinceMs: null, completed: false },
      night: { elapsedSec: 0, runningSinceMs: null, completed: false },
    },
    vocabChecks: { morning: false, afternoon: false, night: false },
    ...overrides,
  };
}

// 1. Running timer -> NEVER prompts
{
  const m = makeMission({
    blocks: {
      block_school: { status: 'in_progress', currentStep: 0, elapsedSec: 300, runningSinceMs: Date.now() },
    },
  });
  assert.equal(hasAnyRunningTimer(m), true);
  const d = resolveTimerGuardDecision({
    mission: m,
    zoneGroup: 'wizard:block_school',
    zoneTarget: 'block:block_school',
    pauseGeneration: 0,
    dismissedSignatures: new Set(),
  });
  assert.equal(d.shouldPrompt, false);
  assert.equal(d.primary, null);
}

// 2. Paused block timer in matching wizard -> prompts with reason='paused' and holiday label
{
  const m = makeMission({
    blocks: {
      block_school: {
        status: 'in_progress',
        currentStep: 1,
        elapsedSec: 754,
        runningSinceMs: null,
        sessions: [{ startMs: 1_700_000_000_000, endMs: 1_700_000_754_000 }],
      },
    },
  });
  const d = resolveTimerGuardDecision({
    mission: m,
    isHolidayMode: true,
    zoneGroup: 'wizard:block_school',
    zoneTarget: 'block:block_school',
    pauseGeneration: 1,
    dismissedSignatures: new Set(),
  });
  assert.equal(d.shouldPrompt, true);
  assert.equal(d.primary?.key, 'block:block_school');
  assert.equal(d.primary?.reason, 'paused');
  assert.equal(d.primary?.elapsedSec, 754);
  assert.equal(d.primary?.label, '区块一 · 假日新词强化营');
  assert.equal(d.alternatives.length, 0);
}

// 3. Dismissing ("暂不计时") suppresses repeat prompts in the same pause session & zone
{
  const m = makeMission({
    blocks: {
      block_web: {
        status: 'in_progress',
        currentStep: 0,
        elapsedSec: 420,
        runningSinceMs: null,
        sessions: [{ startMs: 1_700_000_000_000, endMs: 1_700_000_420_000 }],
      },
    },
  });
  const dismissed = new Set();
  const first = resolveTimerGuardDecision({
    mission: m,
    zoneGroup: 'practice',
    zoneTarget: 'block:block_web',
    pauseGeneration: 1,
    dismissedSignatures: dismissed,
  });
  assert.equal(first.shouldPrompt, true);
  assert.equal(first.primary?.key, 'block:block_web');

  // User clicks "暂不计时，继续做题"
  dismissed.add(first.signature);

  const second = resolveTimerGuardDecision({
    mission: m,
    zoneGroup: 'practice',
    zoneTarget: 'block:block_web',
    pauseGeneration: 1,
    dismissedSignatures: dismissed,
  });
  assert.equal(second.shouldPrompt, false);

  // User later resumes & pauses again -> pauseGeneration increments -> re-arms!
  const afterNewPause = resolveTimerGuardDecision({
    mission: m,
    zoneGroup: 'practice',
    zoneTarget: 'block:block_web',
    pauseGeneration: 2,
    dismissedSignatures: dismissed,
  });
  assert.equal(afterNewPause.shouldPrompt, true);
  assert.equal(afterNewPause.primary?.key, 'block:block_web');
}

// 4. Cross-device pause (elapsedSec / sessions changed even if local pauseGeneration didn't) re-arms!
{
  const m1 = makeMission({
    blocks: {
      block_web: { status: 'in_progress', currentStep: 0, elapsedSec: 300, runningSinceMs: null },
    },
  });
  const dismissed = new Set();
  const d1 = resolveTimerGuardDecision({
    mission: m1,
    zoneGroup: 'practice',
    zoneTarget: 'block:block_web',
    pauseGeneration: 0,
    dismissedSignatures: dismissed,
  });
  assert.equal(d1.shouldPrompt, true);
  dismissed.add(d1.signature);

  const m2 = makeMission({
    blocks: {
      block_web: { status: 'in_progress', currentStep: 0, elapsedSec: 360, runningSinceMs: null },
    },
  });
  const d2 = resolveTimerGuardDecision({
    mission: m2,
    zoneGroup: 'practice',
    zoneTarget: 'block:block_web',
    pauseGeneration: 0,
    dismissedSignatures: dismissed,
  });
  assert.equal(d2.shouldPrompt, true);
}

// 5. Unstarted unfinished block inside wizard prompts with reason='unstarted'
{
  const m = makeMission({});
  const d = resolveTimerGuardDecision({
    mission: m,
    isHolidayMode: false,
    zoneGroup: 'wizard:block_school',
    zoneTarget: 'block:block_school',
    pauseGeneration: 0,
    dismissedSignatures: new Set(),
  });
  assert.equal(d.shouldPrompt, true);
  assert.equal(d.primary?.key, 'block:block_school');
  assert.equal(d.primary?.reason, 'unstarted');
  assert.equal(d.primary?.elapsedSec, 0);
  assert.equal(d.primary?.label, '区块一 · 学校复习与作业');
}

// 6. Completed block with no other paused timers -> NEVER prompts
{
  const m = makeMission({
    blocks: {
      block_web: { status: 'done', currentStep: 2, elapsedSec: 1800, runningSinceMs: null },
    },
  });
  const d = resolveTimerGuardDecision({
    mission: m,
    zoneGroup: 'practice',
    zoneTarget: 'block:block_web',
    pauseGeneration: 0,
    dismissedSignatures: new Set(),
  });
  assert.equal(d.shouldPrompt, false);
  assert.equal(d.primary, null);
}

// 7. Cross-zone paused timer: paused block_school, then Leon enters /practice (block_web unstarted) -> suggests paused block_school
{
  const m = makeMission({
    blocks: {
      block_school: {
        status: 'in_progress',
        currentStep: 0,
        elapsedSec: 500,
        runningSinceMs: null,
        sessions: [{ startMs: 1_700_000_000_000, endMs: 1_700_000_500_000 }],
      },
    },
  });
  const d = resolveTimerGuardDecision({
    mission: m,
    zoneGroup: 'practice',
    zoneTarget: 'block:block_web',
    pauseGeneration: 1,
    dismissedSignatures: new Set(),
  });
  assert.equal(d.shouldPrompt, true);
  assert.equal(d.primary?.key, 'block:block_school');
  assert.equal(d.primary?.reason, 'paused');
}

// 8. Dedicated wizard with another paused timer -> prefers current wizard's timer & lists paused timer as alternative
{
  const m = makeMission({
    blocks: {
      block_web: {
        status: 'in_progress',
        currentStep: 0,
        elapsedSec: 600,
        runningSinceMs: null,
        sessions: [{ startMs: 1_700_000_000_000, endMs: 1_700_000_600_000 }],
      },
    },
  });
  const d = resolveTimerGuardDecision({
    mission: m,
    zoneGroup: 'wizard:block_school',
    zoneTarget: 'block:block_school',
    pauseGeneration: 1,
    dismissedSignatures: new Set(),
  });
  assert.equal(d.shouldPrompt, true);
  assert.equal(d.primary?.key, 'block:block_school');
  assert.equal(d.primary?.reason, 'unstarted');
  assert.equal(d.alternatives.length, 1);
  assert.equal(d.alternatives[0].key, 'block:block_web');
}

// 9. Vocab modal & completed vocab check
{
  const mPaused = makeMission({
    vocabTimers: {
      morning: { elapsedSec: 185, runningSinceMs: null, completed: false },
      afternoon: { elapsedSec: 0, runningSinceMs: null, completed: false },
      night: { elapsedSec: 0, runningSinceMs: null, completed: false },
    },
  });
  const d1 = resolveTimerGuardDecision({
    mission: mPaused,
    zoneGroup: 'vocab_modal:morning',
    zoneTarget: 'vocab:morning',
    pauseGeneration: 1,
    dismissedSignatures: new Set(),
  });
  assert.equal(d1.shouldPrompt, true);
  assert.equal(d1.primary?.key, 'vocab:morning');
  assert.equal(d1.primary?.reason, 'paused');

  const mDone = makeMission({
    vocabTimers: {
      morning: { elapsedSec: 600, runningSinceMs: null, completed: true },
      afternoon: { elapsedSec: 0, runningSinceMs: null, completed: false },
      night: { elapsedSec: 0, runningSinceMs: null, completed: false },
    },
    vocabChecks: { morning: true, afternoon: false, night: false },
  });
  assert.equal(collectPausedCandidates(mDone).length, 0);
  const d2 = resolveTimerGuardDecision({
    mission: mDone,
    zoneGroup: 'vocab_modal:morning',
    zoneTarget: 'vocab:morning',
    pauseGeneration: 0,
    dismissedSignatures: new Set(),
  });
  assert.equal(d2.shouldPrompt, false);
}

// 10. Multiple paused timers sorting: lastInteractedKey wins, otherwise most recent session endMs wins
{
  const m = makeMission({
    blocks: {
      block_school: {
        status: 'in_progress',
        currentStep: 0,
        elapsedSec: 900,
        runningSinceMs: null,
        sessions: [{ startMs: 1000, endMs: 2000 }],
      },
      block_preview: {
        status: 'in_progress',
        currentStep: 0,
        elapsedSec: 300,
        runningSinceMs: null,
        sessions: [{ startMs: 5000, endMs: 9000 }],
      },
    },
  });
  const dRecent = resolveTimerGuardDecision({
    mission: m,
    zoneGroup: 'history_quiz',
    zoneTarget: null,
    pauseGeneration: 1,
    dismissedSignatures: new Set(),
  });
  assert.equal(dRecent.primary?.key, 'block:block_preview');
  assert.equal(dRecent.alternatives[0]?.key, 'block:block_school');

  const dInteracted = resolveTimerGuardDecision({
    mission: m,
    zoneGroup: 'history_quiz',
    zoneTarget: null,
    lastInteractedKey: 'block:block_school',
    pauseGeneration: 1,
    dismissedSignatures: new Set(),
  });
  assert.equal(dInteracted.primary?.key, 'block:block_school');
  assert.equal(dInteracted.alternatives[0]?.key, 'block:block_preview');
}

// 11. Keyboard action detection
assert.equal(isExerciseActionKeydown({ key: 'α', metaKey: false, ctrlKey: false, altKey: false }), true);
assert.equal(isExerciseActionKeydown({ key: 'a', metaKey: false, ctrlKey: false, altKey: false }), true);
assert.equal(isExerciseActionKeydown({ key: 'Enter', metaKey: false, ctrlKey: false, altKey: false }), true);
assert.equal(isExerciseActionKeydown({ key: 'Backspace', metaKey: false, ctrlKey: false, altKey: false }), true);
assert.equal(isExerciseActionKeydown({ key: 'Escape', metaKey: false, ctrlKey: false, altKey: false }), false);
assert.equal(isExerciseActionKeydown({ key: 'Tab', metaKey: false, ctrlKey: false, altKey: false }), false);
assert.equal(isExerciseActionKeydown({ key: 'ArrowDown', metaKey: false, ctrlKey: false, altKey: false }), false);
assert.equal(isExerciseActionKeydown({ key: 'c', metaKey: true, ctrlKey: false, altKey: false }), false);
assert.equal(isExerciseActionKeydown({ key: 'r', metaKey: false, ctrlKey: true, altKey: false }), false);

console.log('✅ All 11 timerExerciseGuard unit tests passed!');
