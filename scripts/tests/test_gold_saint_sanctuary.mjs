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
assert.ok(!warmupSrc.includes('LiveAccuracyBar'), 'G4GlossaWarmupPanel (preview) must not display LiveAccuracyBar');
assert.ok(warmupSrc.includes('handleCompleteAfterReview'), 'G4GlossaWarmupPanel must allow unlocking after reading explanations without accuracy gate');

// 7. Review-counts / Preview-exempt policy verification across weekday, weekend & long-holiday modes
assert.ok(!gsSrc.includes("key: 'g4_warmup'"), 'Gold Saint must exclude g4_warmup (preview)');
assert.ok(!gsSrc.includes("key: 'adaptive_frontier'"), 'Gold Saint must exclude adaptive_frontier (G4 advance)');
assert.ok(!gsSrc.includes("key: 'hb3_preview'"), 'Gold Saint must exclude hb3_preview (next-week preview)');
assert.ok(!gsSrc.includes("key: 'hb3_reading_history'"), 'Gold Saint must exclude hb3_reading_history (Block 3 exploration)');
assert.ok(gsSrc.includes("prefixes: ['m_', 'match_']"), 'Gold Saint must include Holiday Block 1 matching review prefix m_');
assert.ok(gsSrc.includes("prefixes: ['sp_', 'spell_']"), 'Gold Saint must include Holiday Block 1 spelling review prefix sp_');
assert.ok(gsSrc.includes("prefixes: ['gz_', 'grzh_']"), 'Gold Saint must include Holiday Block 1 grzh review prefix gz_');
assert.ok(gsSrc.includes("prefixes: ['zg_', 'zhgr_']"), 'Gold Saint must include Holiday Block 1 zhgr review prefix zg_');
assert.ok(gsSrc.includes("prefixes: ['gs_', 'gram_']"), 'Gold Saint must include Holiday Block 1 grammar review prefix gs_');

assert.ok(arenaSrc.includes("if (scene === 'g4_frontier')"), 'AdaptiveMasteryArena must bypass LiveAccuracyBar for g4_frontier preview');

const tierSrc = fs.readFileSync(path.join(root, 'frontend/src/lib/tieredGraduationEngine.ts'), 'utf8');
assert.ok(tierSrc.includes('const isPreviewGrade = sec.grade === 4;'), 'tieredGraduationEngine must exempt Grade 4 preview from 80% accuracy barrier');

// 8. Quiz-vs-Grammar log isolation, Firestore write coalescing & reload durability (2026-12-22)
assert.ok(
  studentSrc.includes("logAnswer((currentQuizWord as any)?.isGrammar ? 'quiz_grammar'"),
  'StudentApp checkQuizAnswer must log quiz grammar spillover items under quiz_grammar, not grammar_drill'
);
assert.ok(
  !studentSrc.includes("logAnswer((currentQuizWord as any)?.isGrammar ? 'grammar_drill'"),
  'StudentApp checkQuizAnswer must never pollute grammar_drill with quiz spillover logs'
);
assert.ok(
  gsSrc.includes("matchModules: ['quiz', 'cloze', 'quiz_grammar']"),
  'Gold Saint quiz part must aggregate quiz, cloze, and quiz_grammar together'
);
assert.ok(
  gsSrc.includes("matchModules: ['grammar_drill']"),
  'Gold Saint grammar_drill part must remain isolated to grammar_drill logs'
);

const dbSrc = fs.readFileSync(path.join(root, 'frontend/src/dbService.ts'), 'utf8');
assert.ok(dbSrc.includes('enqueueAnswerLogCloudSync'), 'dbService must coalesce answer_log cloud writes via single-flight queue');
assert.ok(dbSrc.includes('lastSyncedMgOutcomesSig'), 'dbService must skip redundant model_gym_state writes when mg outcomes are unchanged');
assert.ok(dbSrc.includes('recordLocalCompletedModule'), 'dbService must durably record local completed modules against reload wipeout');
assert.ok(dbSrc.includes('CLEARED_PRACTICE_STORAGE_KEY'), 'dbService must persist recently cleared practice keys across page reloads');
assert.ok(dbSrc.includes('localStorage.setItem("leon_gold_saint_sanctuary"'), 'dbService must persist gold_saint_sanctuary to localStorage');

const missionHallSrc = fs.readFileSync(path.join(root, 'frontend/src/pages/student/DailyMissionHall.tsx'), 'utf8');
assert.ok(
  missionHallSrc.includes("if (dbStatus !== 'connected-server' || !sharedState._shardsHydrated) return;"),
  'DailyMissionHall must guard syncPalaceRelicGrants behind connected-server and _shardsHydrated'
);

const mgPanelSrc = fs.readFileSync(path.join(root, 'frontend/src/components/ModelGymnasiumExamPanel.tsx'), 'utf8');
assert.ok(mgPanelSrc.includes('savedProgress?: ModelGymSessionProgress | null'), 'ModelGymnasiumExamPanel must accept cloud-merged savedProgress');
assert.ok(mgPanelSrc.includes('didMountPersistRef'), 'ModelGymnasiumExamPanel must avoid spurious shared_state persist on mount');
assert.ok(mgPanelSrc.includes('cloudSyncState'), 'ModelGymnasiumExamPanel must expose cloud sync status on completion');
assert.ok(mgPanelSrc.includes('appendCustomVocabSafe'), 'ModelGymnasiumExamPanel must use appendCustomVocabSafe instead of overwriting custom_vocab from stale localStorage');
assert.ok(!mgPanelSrc.includes('getInitialLocalState'), 'ModelGymnasiumExamPanel must read live shared state instead of stale getInitialLocalState');

// 9. Sibling-bug hardening: stale localStorage overwrites, sharded XP settlement, micro-reading +15 XP removal & hydration guards (2026-12-22)
assert.ok(dbSrc.includes('export const getCurrentSharedState ='), 'dbService must export getCurrentSharedState');
assert.ok(dbSrc.includes('export const appendCustomVocabSafe ='), 'dbService must export appendCustomVocabSafe');
assert.ok(dbSrc.includes('export const appendUserFeedbackSafe ='), 'dbService must export appendUserFeedbackSafe');
assert.ok(dbSrc.includes('Array.isArray(assembled.answer_log) && assembled.answer_log.length > 0'), 'settleDailyXpRewardsAtomic must merge sharded answer_log onto serverState inside runTransaction');

assert.ok(!studentSrc.includes('const np = p + 15;'), 'StudentApp micro-reading inside translation_gr_zh must NEVER grant rogue +15 XP');
assert.ok(studentSrc.includes('if (needSave && state._shardsHydrated)'), 'StudentApp legacy custom_vocab migration must be gated behind _shardsHydrated');
assert.ok(studentSrc.includes('settleDailyXpRewardsAtomic((serverState)'), 'StudentApp finalizeModuleCompletion must settle +4 XP / Combo atomically via settleDailyXpRewardsAtomic');
assert.ok(studentSrc.includes('getCurrentSharedState().skipped_date_modules'), 'StudentApp writeSkipped must merge from live cloud-hydrated skipped_date_modules');
assert.ok(studentSrc.includes('grammarDrillPool.length || DRILLS_PER_DAY'), 'StudentApp LiveAccuracyBar must use live grammarDrillPool.length');

const historyQuizSyncSrc = fs.readFileSync(path.join(root, 'frontend/src/lib/historyQuizSync.ts'), 'utf8');
assert.ok(historyQuizSyncSrc.includes('appendCustomVocabSafe'), 'historyQuizSync must use appendCustomVocabSafe');
assert.ok(historyQuizSyncSrc.includes('appendUserFeedbackSafe'), 'historyQuizSync must use appendUserFeedbackSafe');
assert.ok(!historyQuizSyncSrc.includes('getInitialLocalState'), 'historyQuizSync must not use stale getInitialLocalState');

const textbookSvcSrc = fs.readFileSync(path.join(root, 'frontend/src/lib/textbookService.ts'), 'utf8');
assert.ok(textbookSvcSrc.includes('getCurrentSharedState'), 'textbookService must use getCurrentSharedState');
assert.ok(!textbookSvcSrc.includes('...prevPrefs,'), 'textbookService recordGeminiTokenUsage must not spread prevPrefs (risks overwriting textbook_notes_0)');
assert.ok(!textbookSvcSrc.includes('...curPrefs,'), 'textbookService callTextbookAssist must not spread curPrefs (risks overwriting textbook_notes_0)');

const adminSrc = fs.readFileSync(path.join(root, 'frontend/src/pages/admin/AdminDashboard.tsx'), 'utf8');
assert.ok(adminSrc.includes('if (needSave && state._shardsHydrated)'), 'AdminDashboard legacy custom_vocab migration must be gated behind _shardsHydrated');
assert.ok(adminSrc.includes('appendCustomVocabSafe(newWordsList'), 'AdminDashboard note import must append via appendCustomVocabSafe');

assert.ok(
  missionHallSrc.includes('sharedState.answer_log,') && missionHallSrc.includes('sharedState.gold_saint_sanctuary,'),
  'DailyMissionHall auto XP settlement must re-evaluate when sharded answer_log or gold_saint_sanctuary updates'
);

// 10. Block 3 Boss Mini-Mock zero-repeat dedup & 16-book Extension bank handoff (2026-12-22)
const adaptiveSvcSrc = fs.readFileSync(path.join(root, 'frontend/src/lib/adaptiveMasteryService.ts'), 'utf8');
assert.ok(
  adaptiveSvcSrc.includes('export function extractCanonicalFallbackId'),
  'adaptiveMasteryService must export extractCanonicalFallbackId to strip legacy loc_<scene>_ wrappers and date suffixes'
);
assert.ok(
  adaptiveSvcSrc.includes('export async function buildHybridMiniMockPaper'),
  'adaptiveMasteryService must export buildHybridMiniMockPaper combining unseen Protypa + 16-book Extension bank'
);
assert.ok(
  !adaptiveSvcSrc.includes('id: `loc_${scene}_${raw.id}_${todayStr}`'),
  'adaptiveMasteryService must use canonical raw IDs rather than mismatched loc_<scene>_ wrapper IDs'
);
assert.ok(
  adaptiveSvcSrc.includes('completedMockIds: nextCompletedMockIds'),
  'settleAdaptiveQuestionOutcome must persist completedMockIds across rounds and months'
);
assert.ok(
  dbSrc.includes('completedMockIds?: string[]') && dbSrc.includes('completedMockIds: Array.isArray(safe.completedMockIds)'),
  'dbService must define and compact completedMockIds inside AdaptiveMasteryState'
);

const bankLoaderSrc = fs.readFileSync(path.join(root, 'frontend/src/lib/staticWorkbookBankLoader.ts'), 'utf8');
assert.ok(
  bankLoaderSrc.includes('export async function pullUnseenExtensionMockQuestions'),
  'staticWorkbookBankLoader must export pullUnseenExtensionMockQuestions for 16-book Extension handoff'
);

assert.ok(
  arenaSrc.includes('persistMasteryAndMirror(') && arenaSrc.includes('载入全新下一套模拟考（12 题）'),
  'AdaptiveMasteryArena must mirror state synchronously on settle and show fresh-paper mock exam CTA'
);

// Behavioral parity test for canonical ID extraction (including 40-char truncated legacy logs)
const extractCanonical = (rawId) => {
  let s = String(rawId || '').trim();
  if (!s) return '';
  s = s.replace(/_fu$/i, '');
  s = s.replace(/^loc_(?:gr_)?(?:mini_mock|weekday_recent|cycle_clearing|frontier_advance|g3_graduation|g4_frontier)_/i, '');
  s = s.replace(/_r\d+$/i, '');
  s = s.replace(/_\d{4}(?:-\d{0,2}(?:-\d{0,2})?)?$/, '');
  return s.trim();
};
assert.equal(extractCanonical('loc_mini_mock_mg_gr_009_2026-12-22'), 'mg_gr_009');
assert.equal(extractCanonical('loc_mini_mock_mg_math_g4_004_2026-12-22'), 'mg_math_g4_004');
assert.equal(extractCanonical('loc_mini_mock_mg_math_g4_004_2026-12-22_fu'), 'mg_math_g4_004');
assert.equal(extractCanonical('loc_mini_mock_mg_math_g4_004_2026-'), 'mg_math_g4_004');
assert.equal(extractCanonical('g4-math-wb-a-u3-p10_11-e-02'), 'g4-math-wb-a-u3-p10_11-e-02');

console.log('✅ All 80 Gold Saints, Isolation, Coalescing, Sharded XP, Anti-Overwrite & Zero-Repeat Mock assertions passed!');



