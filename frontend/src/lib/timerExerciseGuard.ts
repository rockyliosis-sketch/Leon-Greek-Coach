import type { DailyMissionRecord, TimerSessionSegment } from '../dbService';

export type GuardTimerKey =
  | `block:${string}`
  | `vocab:${'morning' | 'afternoon' | 'night'}`
  | 'old_notes';

export interface GuardTimerCandidate {
  key: GuardTimerKey;
  kind: 'block' | 'vocab' | 'old_notes';
  id?: string;
  slot?: 'morning' | 'afternoon' | 'night';
  label: string;
  elapsedSec: number;
  /** 'paused' = started earlier and currently paused; 'unstarted' = 0s and unfinished */
  reason: 'paused' | 'unstarted';
  lastEndMs: number;
  sessionsCount: number;
}

export interface TimerGuardDecision {
  shouldPrompt: boolean;
  primary: GuardTimerCandidate | null;
  alternatives: GuardTimerCandidate[];
  /** Stable signature for dismissing within the same pause session & zone */
  signature: string;
}

export interface TimerGuardCheckEventDetail {
  zoneGroup: string;
  zoneTarget?: GuardTimerKey | null;
  allowUnstarted?: boolean;
}

export const TIMER_GUARD_CHECK_EVENT = 'leon:timer-guard-check';

export const WEEKDAY_BLOCK_LABELS: Record<string, string> = {
  block_school: '区块一 · 学校复习与作业',
  block_web: '区块二 · 网站刷题与私教课',
  block_preview: '区块三 · 下节课深度预习',
  block_english: '区块四 · 英语加练',
};

export const HOLIDAY_BLOCK_LABELS: Record<string, string> = {
  block_school: '区块一 · 假日新词强化营',
  block_web: '区块二 · 网站刷题与私教课',
  block_preview: '区块三 · 阅读历史与轻预习',
  block_english: '区块四 · 英语加练',
};

export const VOCAB_SLOT_LABELS: Record<'morning' | 'afternoon' | 'night', string> = {
  morning: '背单词 · 第 1 次（早/午）',
  afternoon: '背单词 · 第 2 次（下午）',
  night: '背单词 · 第 3 次（睡前）',
};

export function dispatchTimerGuardCheck(detail: TimerGuardCheckEventDetail): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent<TimerGuardCheckEventDetail>(TIMER_GUARD_CHECK_EVENT, { detail }));
  } catch {
    // Ignore in non-browser environments
  }
}

export function getBlockLabelMap(isHolidayMode: boolean): Record<string, string> {
  return isHolidayMode ? HOLIDAY_BLOCK_LABELS : WEEKDAY_BLOCK_LABELS;
}

function getLastSessionEndMs(sessions?: TimerSessionSegment[]): number {
  if (!Array.isArray(sessions) || sessions.length === 0) return 0;
  let maxEnd = 0;
  for (const s of sessions) {
    if (s && Number.isFinite(s.endMs) && s.endMs > maxEnd) {
      maxEnd = s.endMs;
    }
  }
  return maxEnd;
}

export function hasAnyRunningTimer(mission: DailyMissionRecord): boolean {
  for (const st of Object.values(mission.blocks || {})) {
    if (st?.runningSinceMs) return true;
  }
  const vt = mission.vocabTimers;
  if (vt) {
    for (const slot of ['morning', 'afternoon', 'night'] as const) {
      if (vt[slot]?.runningSinceMs) return true;
    }
  }
  if (mission.oldNotesTimer?.runningSinceMs) return true;
  return false;
}

export function collectPausedCandidates(
  mission: DailyMissionRecord,
  isHolidayMode = false
): GuardTimerCandidate[] {
  const blockLabels = getBlockLabelMap(isHolidayMode);
  const paused: GuardTimerCandidate[] = [];

  for (const [id, st] of Object.entries(mission.blocks || {})) {
    if (!st || st.runningSinceMs || st.status === 'done') continue;
    const elapsedSec = Math.max(0, Math.floor(st.elapsedSec || 0));
    if (st.status === 'in_progress' && elapsedSec > 0) {
      paused.push({
        key: `block:${id}`,
        kind: 'block',
        id,
        label: blockLabels[id] || '学习区块',
        elapsedSec,
        reason: 'paused',
        lastEndMs: getLastSessionEndMs(st.sessions),
        sessionsCount: Array.isArray(st.sessions) ? st.sessions.length : 0,
      });
    }
  }

  const vt = mission.vocabTimers;
  if (vt) {
    (['morning', 'afternoon', 'night'] as const).forEach((slot) => {
      const s = vt[slot];
      if (!s || s.runningSinceMs || s.completed || mission.vocabChecks?.[slot]) return;
      const elapsedSec = Math.max(0, Math.floor(s.elapsedSec || 0));
      if (elapsedSec > 0) {
        paused.push({
          key: `vocab:${slot}`,
          kind: 'vocab',
          slot,
          label: VOCAB_SLOT_LABELS[slot],
          elapsedSec,
          reason: 'paused',
          lastEndMs: getLastSessionEndMs(s.sessions),
          sessionsCount: Array.isArray(s.sessions) ? s.sessions.length : 0,
        });
      }
    });
  }

  const ot = mission.oldNotesTimer;
  if (ot && !ot.runningSinceMs) {
    const elapsedSec = Math.max(0, Math.floor(ot.elapsedSec || 0));
    if (elapsedSec > 0) {
      paused.push({
        key: 'old_notes',
        kind: 'old_notes',
        label: '区块三 · 旧笔记规律复习',
        elapsedSec,
        reason: 'paused',
        lastEndMs: getLastSessionEndMs(ot.sessions),
        sessionsCount: Array.isArray(ot.sessions) ? ot.sessions.length : 0,
      });
    }
  }

  return paused;
}

function buildUnstartedCandidateForTarget(
  mission: DailyMissionRecord,
  zoneTarget: GuardTimerKey,
  isHolidayMode = false
): GuardTimerCandidate | null {
  const blockLabels = getBlockLabelMap(isHolidayMode);

  if (zoneTarget.startsWith('block:')) {
    const blockId = zoneTarget.slice('block:'.length);
    if (!blockId) return null;
    const st = mission.blocks?.[blockId];
    if (st?.status === 'done' || st?.runningSinceMs) return null;
    const elapsedSec = Math.max(0, Math.floor(st?.elapsedSec || 0));
    return {
      key: `block:${blockId}`,
      kind: 'block',
      id: blockId,
      label: blockLabels[blockId] || '学习区块',
      elapsedSec,
      reason: elapsedSec > 0 ? 'paused' : 'unstarted',
      lastEndMs: getLastSessionEndMs(st?.sessions),
      sessionsCount: Array.isArray(st?.sessions) ? st.sessions.length : 0,
    };
  }

  if (zoneTarget.startsWith('vocab:')) {
    const slot = zoneTarget.slice('vocab:'.length) as 'morning' | 'afternoon' | 'night';
    if (slot !== 'morning' && slot !== 'afternoon' && slot !== 'night') return null;
    const s = mission.vocabTimers?.[slot];
    if (s?.completed || mission.vocabChecks?.[slot] || s?.runningSinceMs) return null;
    const elapsedSec = Math.max(0, Math.floor(s?.elapsedSec || 0));
    return {
      key: `vocab:${slot}`,
      kind: 'vocab',
      slot,
      label: VOCAB_SLOT_LABELS[slot],
      elapsedSec,
      reason: elapsedSec > 0 ? 'paused' : 'unstarted',
      lastEndMs: getLastSessionEndMs(s?.sessions),
      sessionsCount: Array.isArray(s?.sessions) ? s.sessions.length : 0,
    };
  }

  if (zoneTarget === 'old_notes') {
    const ot = mission.oldNotesTimer;
    if (ot?.runningSinceMs) return null;
    const elapsedSec = Math.max(0, Math.floor(ot?.elapsedSec || 0));
    return {
      key: 'old_notes',
      kind: 'old_notes',
      label: '区块三 · 旧笔记规律复习',
      elapsedSec,
      reason: elapsedSec > 0 ? 'paused' : 'unstarted',
      lastEndMs: getLastSessionEndMs(ot?.sessions),
      sessionsCount: Array.isArray(ot?.sessions) ? ot.sessions.length : 0,
    };
  }

  return null;
}

export function buildTimerGuardSignature(
  candidate: GuardTimerCandidate,
  zoneGroup: string,
  pauseGeneration: number
): string {
  return `${zoneGroup}|${candidate.key}|${candidate.reason}|gen:${pauseGeneration}|sec:${candidate.elapsedSec}|end:${candidate.lastEndMs}|cnt:${candidate.sessionsCount}`;
}

export interface ResolveTimerGuardParams {
  mission: DailyMissionRecord;
  isHolidayMode?: boolean;
  zoneGroup: string;
  zoneTarget?: GuardTimerKey | null;
  lastInteractedKey?: string | null;
  pauseGeneration: number;
  dismissedSignatures: ReadonlySet<string>;
  allowUnstarted?: boolean;
}

/**
 * Pure decision engine: determines whether an exercise interaction while no timer
 * is running should display the secondary confirmation modal, and which timer to
 * offer as primary (+ optional paused alternatives).
 */
export function resolveTimerGuardDecision(params: ResolveTimerGuardParams): TimerGuardDecision {
  const {
    mission,
    isHolidayMode = false,
    zoneGroup,
    zoneTarget = null,
    lastInteractedKey = null,
    pauseGeneration,
    dismissedSignatures,
    allowUnstarted = true,
  } = params;

  const empty: TimerGuardDecision = {
    shouldPrompt: false,
    primary: null,
    alternatives: [],
    signature: '',
  };

  if (hasAnyRunningTimer(mission)) {
    return empty;
  }

  const pausedList = collectPausedCandidates(mission, isHolidayMode);
  // Sort paused timers: lastInteractedKey first, then most recently paused (lastEndMs desc), then largest elapsedSec
  const sortedPaused = [...pausedList].sort((a, b) => {
    const aInteracted = lastInteractedKey && a.key === lastInteractedKey ? 1 : 0;
    const bInteracted = lastInteractedKey && b.key === lastInteractedKey ? 1 : 0;
    if (aInteracted !== bInteracted) return bInteracted - aInteracted;
    if (a.lastEndMs !== b.lastEndMs) return b.lastEndMs - a.lastEndMs;
    return b.elapsedSec - a.elapsedSec;
  });

  let primary: GuardTimerCandidate | null = null;
  const alternatives: GuardTimerCandidate[] = [];

  // 1. Highest priority: paused timer that matches the current exercise zone
  if (zoneTarget) {
    const matchedPaused = sortedPaused.find((p) => p.key === zoneTarget);
    if (matchedPaused) {
      primary = matchedPaused;
    }
  }

  // 2. If inside a dedicated block wizard or vocab session whose own timer is unstarted & unfinished,
  //    prefer starting this zone's timer while offering any other paused timers as quick alternatives.
  const isDedicatedZone =
    zoneGroup.startsWith('wizard:') ||
    zoneGroup.startsWith('vocab_modal:') ||
    zoneGroup.startsWith('vocab_inline:');

  if (!primary && isDedicatedZone && zoneTarget && allowUnstarted) {
    const zoneCandidate = buildUnstartedCandidateForTarget(mission, zoneTarget, isHolidayMode);
    if (zoneCandidate) {
      primary = zoneCandidate;
    }
  }

  // 3. Otherwise, any currently paused timer (e.g. Leon paused a block and went to /practice or /history)
  if (!primary && sortedPaused.length > 0) {
    primary = sortedPaused[0];
  }

  // 4. Fallback: unstarted unfinished timer matching the current zone (e.g. /practice -> block_web)
  if (!primary && zoneTarget && allowUnstarted) {
    primary = buildUnstartedCandidateForTarget(mission, zoneTarget, isHolidayMode);
  }

  if (!primary) {
    return empty;
  }

  // Collect other paused timers as optional switchable alternatives
  for (const p of sortedPaused) {
    if (p.key !== primary.key) {
      alternatives.push(p);
    }
  }

  const signature = buildTimerGuardSignature(primary, zoneGroup, pauseGeneration);
  if (dismissedSignatures.has(signature)) {
    return {
      shouldPrompt: false,
      primary,
      alternatives,
      signature,
    };
  }

  return {
    shouldPrompt: true,
    primary,
    alternatives,
    signature,
  };
}

/**
 * Checks whether a DOM click target inside a `[data-timer-guard-zone]` represents
 * an interactive exercise control (button, option, input, clickable card, etc.)
 * rather than passive text/whitespace or an explicitly ignored navigation control.
 */
export function isInteractiveExerciseClick(target: EventTarget | null, zoneEl: HTMLElement): boolean {
  if (!(target instanceof HTMLElement)) return false;

  // Never intercept controls explicitly marked as exempt (close, back, timer header, nav links)
  if (target.closest('[data-timer-guard-ignore="true"]')) {
    return false;
  }

  // Do not intercept plain navigation <a> links unless explicitly marked as exercise trigger
  const anchor = target.closest('a');
  if (anchor && zoneEl.contains(anchor) && !anchor.hasAttribute('data-timer-guard-trigger')) {
    return false;
  }

  // Standard interactive form / ARIA controls inside the exercise zone
  const interactive = target.closest(
    'button, input, textarea, select, label, [role="button"], [role="option"], [role="radio"], [role="checkbox"], [data-timer-guard-trigger="true"]'
  );
  if (interactive && zoneEl.contains(interactive)) {
    if (interactive instanceof HTMLButtonElement && interactive.disabled) return false;
    if (interactive instanceof HTMLInputElement && interactive.disabled) return false;
    if (interactive instanceof HTMLTextAreaElement && interactive.disabled) return false;
    if (interactive instanceof HTMLSelectElement && interactive.disabled) return false;
    if (interactive.getAttribute('aria-disabled') === 'true') return false;
    return true;
  }

  // Fallback for clickable <div> cards (e.g. flashcards, matching tiles) that use cursor: pointer
  let cur: HTMLElement | null = target;
  while (cur && cur !== zoneEl) {
    if (cur.hasAttribute('data-timer-guard-ignore')) return false;
    const tag = cur.tagName;
    if (tag === 'SUMMARY') return true;
    try {
      const style = window.getComputedStyle(cur);
      if (style.cursor === 'pointer') {
        return true;
      }
    } catch {
      // Ignore computedStyle failures
    }
    cur = cur.parentElement;
  }

  return false;
}

/**
 * Determines whether a keyboard event represents typing/answering inside an exercise
 * (letters, digits, Enter, Space, Backspace) as opposed to modifier/navigation keys.
 */
export function isExerciseActionKeydown(e: KeyboardEvent): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  const key = e.key;
  if (!key) return false;
  if (
    key === 'Escape' ||
    key === 'Tab' ||
    key === 'Shift' ||
    key === 'CapsLock' ||
    key === 'Dead' ||
    key.startsWith('Arrow') ||
    key.startsWith('F') && key.length > 1 ||
    key === 'PageUp' ||
    key === 'PageDown' ||
    key === 'Home' ||
    key === 'End' ||
    key === 'AudioVolumeUp' ||
    key === 'AudioVolumeDown' ||
    key === 'AudioVolumeMute'
  ) {
    return false;
  }
  return key.length === 1 || key === 'Enter' || key === 'Backspace';
}
