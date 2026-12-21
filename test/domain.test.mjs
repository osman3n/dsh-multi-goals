import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addGoal, applyProposal, buildProposal, createSet, editGoalTitle, findGoal, goalCounts,
  isComplete, moveGoal, moveGoalTo, nextSideGoal, removeGoal, setGoalStatus, setMainText,
  setPriorityMode, sortedGoals
} from '../lib/domain.js';

const NOW = '2026-01-01T00:00:00.000Z';

test('new set has no main goal, no side goals and is not complete', () => {
  const set = createSet({ scope: 'session', now: NOW });
  assert.equal(set.mainGoal, null);
  assert.deepEqual(set.goals, []);
  assert.equal(isComplete(set), false);
  assert.equal(nextSideGoal(set), null);
  assert.deepEqual(goalCounts(set), { total: 0, pending: 0, in_progress: 0, done: 0, blocked: 0 });
});

test('side goals are ordered by list position (order): new goals go to the end', () => {
  const set = createSet({ scope: 'session', now: NOW });
  addGoal(set, { title: 'first added' }, NOW);
  addGoal(set, { title: 'second added' }, NOW);
  addGoal(set, { title: 'third added' }, NOW);
  addGoal(set, { title: 'fourth added' }, NOW);
  assert.deepEqual(sortedGoals(set).map((g) => g.title), ['first added', 'second added', 'third added', 'fourth added']);
  assert.equal(nextSideGoal(set).title, 'first added');
  assert.equal('priority' in set.goals[0], false, 'side goals carry no priority field');
});

test('title must not be empty and duplicate titles are rejected', () => {
  const set = createSet({ scope: 'session', now: NOW });
  assert.throws(() => addGoal(set, { title: '   ' }, NOW), /title/i);
  addGoal(set, { title: 'Do thing' }, NOW);
  assert.throws(() => addGoal(set, { title: 'do  THING' }, NOW), /already exists/i);
});

test('the UI may change status without a note; done records completedAt', () => {
  const set = createSet({ scope: 'session', now: NOW });
  addGoal(set, { title: 'A' }, NOW);
  const id = set.goals[0].id;
  // Evidence/reason wording is enforced for the model by the multi_goal_set tool;
  // the user can tick a goal in the board without writing a note.
  setGoalStatus(set, id, 'done', { now: NOW });
  assert.equal(set.goals[0].status, 'done');
  assert.equal(set.goals[0].completedAt, NOW);
  setGoalStatus(set, id, 'done', { note: 'tests pass', now: NOW });
  assert.equal(findGoal(set, id).goal.note, 'tests pass');
  assert.throws(() => setGoalStatus(set, id, 'bogus', { now: NOW }), /Unknown status/i);
});

test('main goal is done only after the user marks it; it is never a side goal', () => {
  const set = createSet({ scope: 'session', now: NOW });
  addGoal(set, { title: 'A' }, NOW);
  setMainText(set, 'Ship the release', NOW);
  assert.equal(set.mainGoal.text, 'Ship the release');
  assert.equal(set.mainGoal.status, 'active');
  setGoalStatus(set, set.goals[0].id, 'done', { note: 'merged', now: NOW });
  assert.equal(isComplete(set), false);
  setGoalStatus(set, 'main', 'done', { now: NOW });
  assert.equal(set.mainGoal.status, 'done');
  assert.equal(isComplete(set), true);
  assert.equal(findGoal(set, 'main').kind, 'main');
});

test('blocked side goal is skipped but listed; unblocking makes it eligible again', () => {
  const set = createSet({ scope: 'session', now: NOW });
  addGoal(set, { title: 'A' }, NOW);
  addGoal(set, { title: 'B' }, NOW);
  const a = set.goals[0].id;
  const b = set.goals[1].id;
  setGoalStatus(set, a, 'blocked', { note: 'needs credentials', now: NOW });
  assert.equal(nextSideGoal(set).id, b);
  assert.equal(goalCounts(set).blocked, 1);
  setGoalStatus(set, a, 'pending', { now: NOW });
  assert.equal(nextSideGoal(set).id, a);
});

test('moveGoal moves a side goal up, down or to the top; the topmost open goal is next', () => {
  const set = createSet({ scope: 'session', now: NOW });
  addGoal(set, { title: 'A' }, NOW);
  addGoal(set, { title: 'B' }, NOW);
  addGoal(set, { title: 'C' }, NOW);
  const [a, b, c] = set.goals.map((g) => g.id);
  assert.deepEqual(sortedGoals(set).map((g) => g.title), ['A', 'B', 'C']);

  moveGoal(set, c, 'top', NOW);
  assert.deepEqual(sortedGoals(set).map((g) => g.title), ['C', 'A', 'B']);
  assert.deepEqual(sortedGoals(set).map((g) => g.order), [0, 1, 2]);
  assert.equal(nextSideGoal(set).title, 'C');

  moveGoal(set, c, 'down', NOW);
  assert.deepEqual(sortedGoals(set).map((g) => g.title), ['A', 'C', 'B']);

  moveGoal(set, c, 'up', NOW);
  assert.deepEqual(sortedGoals(set).map((g) => g.title), ['C', 'A', 'B']);

  // A boundary move is a harmless no-op.
  moveGoal(set, c, 'up', NOW);
  assert.deepEqual(sortedGoals(set).map((g) => g.title), ['C', 'A', 'B']);

  moveGoal(set, b, 'down', NOW);
  assert.deepEqual(sortedGoals(set).map((g) => g.title), ['C', 'A', 'B']);

  // A blocked goal at the top is skipped in favour of the first open goal.
  setGoalStatus(set, c, 'blocked', { note: 'waiting', now: NOW });
  assert.equal(nextSideGoal(set).id, a);

  assert.throws(() => moveGoal(set, 'main', 'up', NOW), /main/i);
  assert.throws(() => moveGoal(set, c, 'sideways', NOW), /direction/i);
});

test('moveGoalTo places a side goal at an explicit final index (drag & drop target)', () => {
  const set = createSet({ scope: 'session', now: NOW });
  addGoal(set, { title: 'A' }, NOW);
  addGoal(set, { title: 'B' }, NOW);
  addGoal(set, { title: 'C' }, NOW);
  addGoal(set, { title: 'D' }, NOW);
  const [a, b, c] = set.goals.map((g) => g.id);

  // Drag A onto the slot after C: final index 2, orders renumbered, dates touched.
  moveGoalTo(set, a, 2, NOW);
  assert.deepEqual(sortedGoals(set).map((g) => g.title), ['B', 'C', 'A', 'D']);
  assert.deepEqual(sortedGoals(set).map((g) => g.order), [0, 1, 2, 3]);
  assert.equal(findGoal(set, a).goal.updatedAt, NOW);
  assert.equal(set.revision, 5);

  // Dragging to the top puts the goal first.
  moveGoalTo(set, a, 0, NOW);
  assert.deepEqual(sortedGoals(set).map((g) => g.title), ['A', 'B', 'C', 'D']);

  // Out-of-range targets clamp to the first / last slot.
  moveGoalTo(set, c, 99, NOW);
  assert.deepEqual(sortedGoals(set).map((g) => g.title), ['A', 'B', 'D', 'C']);
  moveGoalTo(set, b, -4, NOW);
  assert.deepEqual(sortedGoals(set).map((g) => g.title), ['B', 'A', 'D', 'C']);

  // Dropping on the current slot is a harmless no-op; bad input still fails loudly.
  const before = sortedGoals(set).map((g) => g.title);
  moveGoalTo(set, b, 0, NOW);
  assert.deepEqual(sortedGoals(set).map((g) => g.title), before);
  assert.throws(() => moveGoalTo(set, 'main', 0, NOW), /main/i);
  assert.throws(() => moveGoalTo(set, b, 1.5, NOW), /integer/i);
});

test('removing a goal keeps the others and main text can be edited or cleared', () => {
  const set = createSet({ scope: 'session', now: NOW });
  addGoal(set, { title: 'A' }, NOW);
  addGoal(set, { title: 'B' }, NOW);
  removeGoal(set, set.goals[0].id, NOW);
  assert.equal(set.goals.length, 1);
  editGoalTitle(set, set.goals[0].id, 'B2', NOW);
  assert.equal(set.goals[0].title, 'B2');
  setPriorityMode(set, 'agent', NOW);
  assert.equal(set.priorityMode, 'agent', '"agent" is the Auto order mode');
  setMainText(set, '', NOW);
  assert.equal(set.mainGoal, null);
});

test('buildProposal validates input and applyProposal replaces or appends in order', () => {
  const proposal = buildProposal({
    summary: 'Add two goals',
    mode: 'replace',
    mainGoal: 'Ship v1',
    goals: [{ title: 'Perf' }, { title: 'UI' }]
  }, NOW);
  assert.equal(proposal.goals.length, 2);
  assert.deepEqual(proposal.goals, [{ title: 'Perf' }, { title: 'UI' }]);
  assert.equal(proposal.mainGoal, 'Ship v1');
  assert.equal('priorityMode' in proposal, false);

  const seed = createSet({ scope: 'session', now: NOW });
  setPriorityMode(seed, 'agent', NOW);
  const set = applyProposal(seed, proposal, { scope: 'session', now: NOW });
  assert.equal(set.mainGoal.text, 'Ship v1');
  assert.equal(set.priorityMode, 'agent', 'a confirmed proposal keeps the Auto switch as the user left it');
  assert.deepEqual(set.goals.map((g) => g.title), ['Perf', 'UI']);
  assert.deepEqual(set.goals.map((g) => g.order), [0, 1]);

  const append = buildProposal({ summary: 'More', mode: 'append', goals: [{ title: 'perf' }, { title: 'Docs' }] }, NOW);
  const next = applyProposal(set, append, { scope: 'session', now: NOW });
  assert.deepEqual(next.goals.map((g) => g.title), ['Perf', 'UI', 'Docs']);

  assert.throws(() => buildProposal({ summary: '', mode: 'append', goals: [] }, NOW), /summary/i);
  assert.throws(() => buildProposal({ summary: 'x', mode: 'bogus', goals: [] }, NOW), /mode/i);
  // Duplicate titles inside one proposal are collapsed (the first one wins).
  const dup = buildProposal({ summary: 'x', mode: 'append', goals: [{ title: 'Perf' }, { title: 'perf' }] }, NOW);
  assert.deepEqual(dup.goals.map((g) => g.title), ['Perf']);
  assert.throws(() => buildProposal({ summary: 'x', mode: 'append', goals: [{ title: '   ' }] }, NOW), /title/i);
  assert.throws(() => buildProposal({ summary: 'x', mode: 'append', goals: [] }, NOW), /at least one/i);
});
