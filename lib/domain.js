/**
 * Multi-goals domain: plain data and pure rules for one goal set.
 *
 * A set is deliberately small:
 *   { id, scope, revision, mainGoal, goals[], priorityMode, createdAt, updatedAt }
 *
 * The main goal is the overall direction of the project. Side goals are the
 * concrete items, worked through one at a time in list order (top first).
 * `priorityMode` is the internal name kept from the first version: it now
 * means the Auto switch — "manual" means the user owns the list order; "agent"
 * lets the agent reorder side goals with its tool.
 */

import { randomUUID } from 'node:crypto';

export const SIDE_STATUSES = Object.freeze(['pending', 'in_progress', 'done', 'blocked']);
export const MAIN_STATUSES = Object.freeze(['active', 'done']);
export const PRIORITY_MODES = Object.freeze(['manual', 'agent']);
export const SCOPES = Object.freeze(['session', 'workspace', 'project']);

export const MAX_GOALS = 50;
export const MAX_TITLE_CHARS = 300;
export const MAX_MAIN_CHARS = 1000;
export const MAX_NOTE_CHARS = 2000;

const STOP_WORDS = new Set(['the', 'a', 'an', 'and', 'or', 'to', 'of', 'in', 'on', 'for', 'with']);

export function errorText(error) {
  return error instanceof Error ? error.message : String(error);
}

export function newId(prefix) {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

export function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\s+/g, ' ').trim();
  return max !== undefined && text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text;
}

export function titleKey(text) {
  return cleanText(text).toLowerCase();
}

export function isSideStatus(value) {
  return SIDE_STATUSES.includes(value);
}

export function isMainStatus(value) {
  return MAIN_STATUSES.includes(value);
}

export function isPriorityMode(value) {
  return PRIORITY_MODES.includes(value);
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isoOr(value, fallback) {
  return typeof value === 'string' && value !== '' ? value : fallback;
}

export function createGoal(input, order, now) {
  if (!isObject(input)) throw new Error('Each goal must be an object.');
  const title = cleanText(input.title, MAX_TITLE_CHARS);
  if (title === '') throw new Error('A goal needs a non-empty title.');
  return {
    id: newId('goal'),
    title,
    status: 'pending',
    note: cleanText(input.note, MAX_NOTE_CHARS),
    order,
    createdAt: now,
    updatedAt: now,
    completedAt: null
  };
}

export function createSet({ scope = 'session', now = new Date().toISOString() } = {}) {
  return {
    version: 1,
    id: newId('set'),
    scope: SCOPES.includes(scope) ? scope : 'session',
    revision: 0,
    priorityMode: 'manual',
    mainGoal: null,
    goals: [],
    createdAt: now,
    updatedAt: now
  };
}

export function createMainGoal(text, now, status = 'active') {
  const value = cleanText(text, MAX_MAIN_CHARS);
  if (value === '') throw new Error('The main goal needs a non-empty description.');
  return {
    text: value,
    status: isMainStatus(status) ? status : 'active',
    note: '',
    updatedAt: now
  };
}

/** Tolerant reader for files written by older or hand-edited builds. */
export function normalizeSet(raw) {
  if (!isObject(raw) || !Array.isArray(raw.goals)) return null;
  const now = new Date().toISOString();
  const used = new Set();
  const goals = [];
  for (const entry of raw.goals) {
    if (!isObject(entry)) continue;
    const title = cleanText(entry.title, MAX_TITLE_CHARS);
    if (title === '') continue;
    let goalId = typeof entry.id === 'string' && entry.id !== '' ? entry.id : newId('goal');
    if (used.has(goalId)) goalId = newId('goal');
    used.add(goalId);
    const status = isSideStatus(entry.status) ? entry.status : 'pending';
    goals.push({
      id: goalId,
      title,
      status,
      note: cleanText(entry.note, MAX_NOTE_CHARS),
      order: Number.isFinite(entry.order) ? entry.order : goals.length,
      createdAt: isoOr(entry.createdAt, now),
      updatedAt: isoOr(entry.updatedAt, now),
      completedAt: status === 'done' ? isoOr(entry.completedAt, now) : null
    });
    if (goals.length >= MAX_GOALS) break;
  }
  const main = isObject(raw.mainGoal) && cleanText(raw.mainGoal.text, MAX_MAIN_CHARS) !== ''
    ? {
        text: cleanText(raw.mainGoal.text, MAX_MAIN_CHARS),
        status: isMainStatus(raw.mainGoal.status) ? raw.mainGoal.status : 'active',
        note: cleanText(raw.mainGoal.note, MAX_NOTE_CHARS),
        updatedAt: isoOr(raw.mainGoal.updatedAt, now)
      }
    : null;
  return {
    version: 1,
    id: typeof raw.id === 'string' && raw.id !== '' ? raw.id : newId('set'),
    scope: SCOPES.includes(raw.scope) ? raw.scope : 'session',
    revision: Number.isFinite(raw.revision) && raw.revision >= 0 ? raw.revision : 0,
    priorityMode: isPriorityMode(raw.priorityMode) ? raw.priorityMode : 'manual',
    mainGoal: main,
    goals,
    createdAt: isoOr(raw.createdAt, now),
    updatedAt: isoOr(raw.updatedAt, now)
  };
}

export function touch(set, now) {
  set.revision = (Number.isFinite(set.revision) ? set.revision : 0) + 1;
  set.updatedAt = now;
  return set;
}

export function requireSet(set) {
  if (set === null || set === undefined) {
    throw new Error('No goals exist in this scope yet. Propose goals from chat or add one in the Multi-goals board.');
  }
  return set;
}

export function sortedGoals(set) {
  return set.goals.slice().sort((a, b) => a.order - b.order);
}

/** Open side goals in the order the driver works on them: the list order, top first. */
export function openGoals(set) {
  return sortedGoals(set).filter((goal) => goal.status === 'pending' || goal.status === 'in_progress');
}

export function nextSideGoal(set) {
  return openGoals(set)[0] ?? null;
}

export function allSideGoalsDone(set) {
  if (set === null || set === undefined) return true;
  return set.goals.every((goal) => goal.status === 'done');
}

export function isComplete(set) {
  if (set === null || set === undefined) return false;
  // An empty board is not "complete": there is nothing to be done yet.
  if (set.goals.length === 0 && set.mainGoal === null) return false;
  return allSideGoalsDone(set) && (set.mainGoal === null || set.mainGoal.status === 'done');
}

export function goalCounts(set) {
  const counts = { total: 0, pending: 0, in_progress: 0, done: 0, blocked: 0 };
  if (!set) return counts;
  counts.total = set.goals.length;
  for (const goal of set.goals) {
    if (Object.prototype.hasOwnProperty.call(counts, goal.status)) counts[goal.status] += 1;
  }
  return counts;
}

export function findGoal(set, goalId) {
  if (!set) return null;
  if (goalId === 'main') return set.mainGoal ? { kind: 'main', goal: set.mainGoal } : null;
  const goal = set.goals.find((entry) => entry.id === goalId);
  return goal ? { kind: 'side', goal } : null;
}

export function requireGoal(set, goalId) {
  requireSet(set);
  if (typeof goalId !== 'string' || goalId === '') throw new Error('goalId is required.');
  const found = findGoal(set, goalId);
  if (!found) throw new Error(`No goal with id "${goalId}" exists. Call multi_goal_status to see current ids.`);
  return found;
}

export function addGoal(set, input, now) {
  requireSet(set);
  const title = cleanText(input?.title, MAX_TITLE_CHARS);
  if (title === '') throw new Error('A goal needs a non-empty title.');
  if (set.goals.length >= MAX_GOALS) throw new Error(`A set holds at most ${MAX_GOALS} side goals.`);
  const duplicate = set.goals.find((goal) => titleKey(goal.title) === titleKey(title));
  if (duplicate) throw new Error(`The goal "${duplicate.title}" already exists.`);
  const nextOrder = set.goals.reduce((max, goal) => Math.max(max, goal.order), -1) + 1;
  const goal = createGoal({ title }, nextOrder, now);
  set.goals.push(goal);
  touch(set, now);
  return goal;
}

export function editGoalTitle(set, goalId, title, now) {
  const found = requireGoal(set, goalId);
  if (found.kind === 'main') throw new Error('Edit the main goal with set_main, not edit_goal.');
  const value = cleanText(title, MAX_TITLE_CHARS);
  if (value === '') throw new Error('A goal needs a non-empty title.');
  const duplicate = set.goals.find((goal) => goal.id !== goalId && titleKey(goal.title) === titleKey(value));
  if (duplicate) throw new Error(`The goal "${duplicate.title}" already exists.`);
  found.goal.title = value;
  found.goal.updatedAt = now;
  touch(set, now);
  return found.goal;
}

export function removeGoal(set, goalId, now) {
  const found = requireGoal(set, goalId);
  if (found.kind === 'main') throw new Error('The main goal cannot be deleted; edit or clear it in the board.');
  set.goals = set.goals.filter((goal) => goal.id !== goalId);
  touch(set, now);
  return set;
}

export function setGoalStatus(set, goalId, status, { note, now, allowInProgress = true } = {}) {
  const found = requireGoal(set, goalId);
  if (found.kind === 'main') {
    if (status === 'pending') status = 'active';
    if (!isMainStatus(status)) throw new Error('The main goal can only be active or done.');
    found.goal.status = status;
    if (note !== undefined) found.goal.note = cleanText(note, MAX_NOTE_CHARS);
    found.goal.updatedAt = now;
    touch(set, now);
    return found.goal;
  }
  if (!isSideStatus(status)) throw new Error(`Unknown status "${String(status)}".`);
  if (status === 'in_progress' && !allowInProgress) {
    throw new Error('Do not set in_progress yourself: the driver marks the goal it assigns to a round. Use done, blocked or pending.');
  }
  found.goal.status = status;
  if (note !== undefined) found.goal.note = cleanText(note, MAX_NOTE_CHARS);
  found.goal.updatedAt = now;
  found.goal.completedAt = status === 'done' ? now : null;
  touch(set, now);
  return found.goal;
}

/**
 * Move one side goal in the ordered list. The list order is the only
 * scheduling rule: the topmost open goal goes first (unless Auto lets the
 * agent reorder the list). `up`/`down` swap with the neighbour; `top` moves
 * the goal to the front. Orders are renumbered 0..n-1 afterwards.
 */
export function moveGoal(set, goalId, direction, now) {
  const found = requireGoal(set, goalId);
  if (found.kind === 'main') throw new Error('The main goal has no place in the side-goal order.');
  if (direction !== 'up' && direction !== 'down' && direction !== 'top') {
    throw new Error('direction must be "up", "down" or "top".');
  }
  const ordered = sortedGoals(set);
  const index = ordered.findIndex((goal) => goal.id === goalId);
  const target = direction === 'top' ? 0 : direction === 'up' ? index - 1 : index + 1;
  if (target < 0 || target >= ordered.length || target === index) return found.goal;
  ordered.splice(target, 0, ordered.splice(index, 1)[0]);
  ordered.forEach((goal, position) => { goal.order = position; });
  found.goal.updatedAt = now;
  touch(set, now);
  return found.goal;
}

/**
 * Move one side goal to an explicit final index (0..n-1). This is the drag &
 * drop entry point: the caller computes the slot, `moveGoal` stays the
 * keyboard/arrow entry point. Out-of-range indices are clamped; dropping the
 * goal onto its current index is a harmless no-op.
 */
export function moveGoalTo(set, goalId, toIndex, now) {
  const found = requireGoal(set, goalId);
  if (found.kind === 'main') throw new Error('The main goal has no place in the side-goal order.');
  if (!Number.isInteger(toIndex)) throw new Error('toIndex must be an integer.');
  const ordered = sortedGoals(set);
  const index = ordered.findIndex((goal) => goal.id === goalId);
  const target = Math.max(0, Math.min(ordered.length - 1, toIndex));
  if (target === index) return found.goal;
  ordered.splice(target, 0, ordered.splice(index, 1)[0]);
  ordered.forEach((goal, position) => { goal.order = position; });
  found.goal.updatedAt = now;
  touch(set, now);
  return found.goal;
}

export function setMainText(set, text, now) {
  const value = cleanText(text, MAX_MAIN_CHARS);
  if (value === '') {
    set.mainGoal = null;
  } else if (set.mainGoal === null || set.mainGoal.text !== value) {
    set.mainGoal = createMainGoal(value, now, 'active');
  } else {
    set.mainGoal.updatedAt = now;
  }
  touch(set, now);
  return set.mainGoal;
}

export function setPriorityMode(set, mode, now) {
  if (!isPriorityMode(mode)) throw new Error(`Unknown priority mode "${String(mode)}". Use manual or agent.`);
  set.priorityMode = mode;
  touch(set, now);
  return mode;
}

export function nextOrder(set) {
  return set.goals.reduce((max, goal) => Math.max(max, goal.order), -1) + 1;
}

/**
 * Apply a confirmed proposal.
 *   replace → a fresh set built from the proposal (statuses start over)
 *   append  → merge the proposed goals into the existing set, skipping titles
 *             that already exist
 */
export function applyProposal(set, proposal, { scope = 'session', now = new Date().toISOString() } = {}) {
  const proposedGoals = Array.isArray(proposal?.goals) ? proposal.goals : [];
  if (proposal?.mode === 'replace') {
    const base = createSet({ scope, now });
    base.priorityMode = set?.priorityMode ?? 'manual';
    if (proposal.mainGoal !== undefined) {
      base.mainGoal = proposal.mainGoal === null || cleanText(proposal.mainGoal, MAX_MAIN_CHARS) === ''
        ? null
        : createMainGoal(proposal.mainGoal, now);
    } else if (set?.mainGoal) {
      base.mainGoal = { ...set.mainGoal, updatedAt: now };
    }
    base.goals = proposedGoals
      .slice(0, MAX_GOALS)
      .map((entry, index) => createGoal(entry, index, now));
    touch(base, now);
    return base;
  }

  const base = set ?? createSet({ scope, now });
  let changed = set === null;
  if (proposal?.mainGoal !== undefined) {
    const value = proposal.mainGoal === null ? '' : cleanText(proposal.mainGoal, MAX_MAIN_CHARS);
    if (value === '') {
      if (base.mainGoal !== null) {
        base.mainGoal = null;
        changed = true;
      }
    } else if (base.mainGoal === null || base.mainGoal.text !== value) {
      base.mainGoal = createMainGoal(value, now);
      changed = true;
    }
  }
  if (proposedGoals.length > 0) {
    let order = nextOrder(base);
    for (const entry of proposedGoals) {
      if (base.goals.length >= MAX_GOALS) break;
      const title = cleanText(entry?.title, MAX_TITLE_CHARS);
      if (title === '') continue;
      if (base.goals.some((goal) => titleKey(goal.title) === titleKey(title))) continue;
      base.goals.push(createGoal({ title }, order, now));
      order += 1;
      changed = true;
    }
  }
  if (changed) touch(base, now);
  return base;
}

/** Validate an incoming proposal payload before it is stored for confirmation. */
export function buildProposal(input, now) {
  const summary = cleanText(input?.summary, 600);
  if (summary === '') throw new Error('A proposal needs a short summary for the user.');
  const mode = input?.mode;
  if (mode !== 'replace' && mode !== 'append') throw new Error('mode must be "replace" or "append".');
  const rawGoals = input?.goals === undefined ? [] : input.goals;
  if (!Array.isArray(rawGoals)) throw new Error('goals must be an array.');
  if (rawGoals.length > MAX_GOALS) throw new Error(`A proposal can hold at most ${MAX_GOALS} side goals.`);
  if (mode === 'append' && rawGoals.length === 0) throw new Error('An append proposal needs at least one goal.');
  const goals = [];
  const seen = new Set();
  for (const entry of rawGoals) {
    if (!isObject(entry)) throw new Error('Each goal must be an object with a title.');
    const title = cleanText(entry.title, MAX_TITLE_CHARS);
    if (title === '') throw new Error('Every proposed goal needs a non-empty title.');
    if (seen.has(titleKey(title))) continue;
    seen.add(titleKey(title));
    goals.push({ title });
  }
  const proposal = { id: newId('proposal'), summary, mode, goals, createdAt: now };
  if (input?.mainGoal !== undefined) {
    if (input.mainGoal !== null && typeof input.mainGoal !== 'string') {
      throw new Error('mainGoal must be a string (empty clears it) when provided.');
    }
    const value = input.mainGoal === null ? null : cleanText(input.mainGoal, MAX_MAIN_CHARS);
    proposal.mainGoal = value === '' ? null : value;
  }
  return proposal;
}

/**
 * A compact, comparable snapshot used to answer "did the agent touch this goal
 * during the round?" without trusting what it claims in prose.
 */
export function snapshotSet(set) {
  if (!set) return null;
  return {
    revision: set.revision,
    main: set.mainGoal ? { text: set.mainGoal.text, status: set.mainGoal.status } : null,
    goals: sortedGoals(set).map((goal) => ({ id: goal.id, status: goal.status, note: goal.note, order: goal.order }))
  };
}

export { STOP_WORDS as _STOP_WORDS };
