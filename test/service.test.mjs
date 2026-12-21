import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MultiGoalService } from '../lib/goals.js';
import { GoalStore } from '../lib/store.js';
import { createTools, TOOL_NAMES } from '../lib/tools.js';

function harness(config = {}) {
  const handlers = new Map();
  const dir = mkdtempSync(path.join(tmpdir(), 'multi-goals-test-'));
  const agent = {
    status: 'idle',
    session: { id: 's-test-1', header: { cwd: 'C:/work/demo' } },
    inbox: [],
    followup(message) {
      this.inbox.push(message);
      this.status = 'running';
    }
  };
  const ctx = {
    on(event, fn) {
      const list = handlers.get(event) ?? [];
      list.push(fn);
      handlers.set(event, list);
      return () => {};
    },
    get(name) {
      if (name === 'workingDirectory') return { get: () => 'C:/work/demo' };
      return undefined;
    }
  };
  const service = new MultiGoalService(ctx, { defaultMaxRounds: 5, blockAfterStalledRounds: 2, ...config });
  service.store = new GoalStore({ dir });
  service.install();
  service.noteAgent(agent);
  const emit = (event, payload) => {
    for (const fn of handlers.get(event) ?? []) fn(payload);
  };
  const goIdle = () => {
    agent.status = 'idle';
    // The real host emits payload objects: { agent, status }.
    emit('agent/status', { agent, status: 'idle' });
  };
  return { service, agent, dir, emit, goIdle, id: agent.session.id };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

test('user can set a main goal and ordered side goals, and changes persist', () => {
  const h = harness();
  let view = h.service.setMain(h.id, { text: 'Ship the QA harness v1' });
  assert.equal(view.mainGoal.text, 'Ship the QA harness v1');
  assert.equal(view.hasSet, true);

  view = h.service.addGoal(h.id, { title: 'Stabilize login flow' });
  view = h.service.addGoal(h.id, { title: 'Cut pytest runtime' });
  assert.equal(view.counts.total, 2);
  assert.equal(view.counts.pending, 2);
  assert.equal(view.priorityMode, 'manual');

  view = h.service.setStatus(h.id, { goalId: view.goals[0].id, status: 'in_progress', note: 'looking at fixtures' });
  assert.equal(h.service.view(h.id).goals.find((g) => g.note === 'looking at fixtures').status, 'in_progress');

  // A fresh store on the same directory sees the same goals: state is on disk.
  const reloaded = new GoalStore({ dir: h.dir });
  const stored = reloaded.get(`session:${h.id}:session`);
  assert.equal(stored.mainGoal.text, 'Ship the QA harness v1');
  assert.equal(stored.goals.length, 2);
});

test('editing the main goal from an empty board creates the goal set', () => {
  const h = harness();
  const empty = h.service.view(h.id);
  assert.equal(empty.hasSet, false);
  assert.equal(empty.mainGoal, null);

  const view = h.service.editGoal(h.id, { goalId: 'main', title: 'Ship the QA harness v1' });
  assert.equal(view.hasSet, true);
  assert.equal(view.mainGoal.text, 'Ship the QA harness v1');
  assert.equal(view.mainGoal.status, 'active');
  assert.equal(view.counts.total, 0);
});

test('session scope is private; switching to workspace copies the board into a shared scope', () => {
  const h = harness();
  h.service.setMain(h.id, { text: 'Overall direction' });
  h.service.addGoal(h.id, { title: 'Session task' });
  assert.equal(h.service.scopeOf(h.id), 'session');

  let view = h.service.setScope(h.id, 'workspace');
  assert.equal(view.scope, 'workspace');
  assert.equal(view.goals[0].title, 'Session task');
  h.service.addGoal(h.id, { title: 'Workspace task' });
  const ws = h.service.view(h.id);
  assert.equal(ws.goals.length, 2);

  view = h.service.setScope(h.id, 'session');
  assert.equal(view.scope, 'session');
  assert.equal(view.goals.length, 1);
  assert.equal(view.goals[0].title, 'Session task');

  assert.throws(() => h.service.setScope(h.id, 'global'), /scope/i);
});

test('run works side goals top to bottom, waits for idle, then reports the blocked state', async () => {
  const h = harness();
  h.service.setMain(h.id, { text: 'Ship the QA harness v1' });
  const first = h.service.addGoal(h.id, { title: 'Stabilize login flow' }).goals[0].id;
  const second = h.service.addGoal(h.id, { title: 'Cut pytest runtime' }).goals[1].id;

  let view = h.service.startRun(h.id, { maxRounds: 3 });
  assert.equal(view.run.active, true);
  await tick();

  view = h.service.view(h.id);
  assert.equal(view.run.inFlight, true);
  assert.equal(h.agent.inbox.length, 1);
  const message = h.agent.inbox[0];
  assert.equal(message.source.kind, 'multi-goals');
  assert.equal(message.source.goalId, first);
  assert.equal(message.role, 'user');
  assert.match(message.content[0].text, /Stabilize login flow/);
  assert.match(message.content[0].text, /Round 1 of 3/);
  assert.equal(view.goals.find((g) => g.id === first).status, 'in_progress');

  // The model reports progress: done with evidence.
  h.service.setStatus(h.id, { goalId: first, status: 'done', note: 'Login is stable again (regression test added).' });
  h.goIdle();
  await tick();

  view = h.service.view(h.id);
  assert.equal(h.agent.inbox.length, 2);
  assert.match(h.agent.inbox[1].content[0].text, /Cut pytest runtime/);
  assert.equal(view.run.round, 1);
  assert.equal(view.run.inFlight, true);

  h.service.setStatus(h.id, { goalId: second, status: 'blocked', note: 'needs staging credentials' });
  h.goIdle();
  await tick();

  view = h.service.view(h.id);
  assert.equal(view.run.active, false);
  assert.equal(view.run.inFlight, false);
  assert.match(view.run.lastMessage, /blocked/i);
  assert.equal(view.complete, false);
  assert.equal(view.mainGoal.status, 'active');
});

test('a run stops when all side goals are done so the user can close the main goal', async () => {
  const h = harness();
  h.service.setMain(h.id, { text: 'Ship' });
  const goal = h.service.addGoal(h.id, { title: 'Only task' }).goals[0].id;
  h.service.startRun(h.id, { maxRounds: 2 });
  await tick();
  h.service.setStatus(h.id, { goalId: goal, status: 'done', note: 'verified' });
  h.goIdle();
  await tick();
  const view = h.service.view(h.id);
  assert.equal(view.run.active, false);
  assert.match(view.run.lastMessage, /All side goals are done/i);
  assert.equal(view.complete, false);
  const done = h.service.setStatus(h.id, { goalId: 'main', status: 'done' });
  assert.equal(done.complete, true);
  assert.equal(h.agent.inbox.length, 1);
});

test('a goal that stays unchanged across rounds auto-pauses the run', async () => {
  const h = harness();
  const goal = h.service.addGoal(h.id, { title: 'Stuck task' }).goals[0].id;
  assert.ok(goal);
  h.service.startRun(h.id, { maxRounds: 10 });
  await tick();
  assert.equal(h.agent.inbox.length, 1);
  h.goIdle();
  await tick();
  assert.equal(h.agent.inbox.length, 2);
  h.goIdle();
  await tick();
  const view = h.service.view(h.id);
  assert.equal(view.run.active, false);
  assert.match(view.run.lastMessage, /without progress/i);
  assert.equal(h.agent.inbox.length, 2);
});

test('the 1-round limit stops the run after one idle round', async () => {
  const h = harness();
  h.service.addGoal(h.id, { title: 'Task' });
  h.service.startRun(h.id, { maxRounds: 1 });
  await tick();
  h.goIdle();
  await tick();
  const view = h.service.view(h.id);
  assert.equal(view.run.active, false);
  assert.match(view.run.lastMessage, /round limit/i);
  assert.equal(h.agent.inbox.length, 1);
});

test('stopRun halts scheduling; no further goal round is produced', async () => {
  const h = harness();
  h.service.addGoal(h.id, { title: 'A' });
  h.service.addGoal(h.id, { title: 'B' });
  h.service.startRun(h.id, {});
  await tick();
  h.service.stopRun(h.id);
  h.goIdle();
  await tick();
  assert.equal(h.agent.inbox.length, 1);
  const view = h.service.view(h.id);
  assert.equal(view.run.active, false);
  assert.equal(view.run.inFlight, false);
});

test('proposals wait for user confirmation; the model may reorder only after the user turns Auto on', async () => {
  const h = harness();
  const tools = Object.fromEntries(createTools(h.service).map((tool) => [tool.name, tool]));
  assert.deepEqual(Object.keys(tools).sort(), [...TOOL_NAMES].sort());
  const exec = { agent: h.agent };

  const proposed = await tools.multi_goal_propose.execute({
    summary: 'Set up the QA goals',
    mode: 'replace',
    mainGoal: 'Ship QA harness v1',
    goals: [{ title: 'Polish UI' }, { title: 'Speed up tests' }]
  }, exec);
  assert.equal(proposed.proposal.mode, 'replace');
  assert.equal(proposed.goals.length, 0, 'proposing must not apply anything');
  assert.equal(h.service.view(h.id).proposal.goals.length, 2);

  const confirmed = h.service.confirmProposal(h.id);
  assert.equal(confirmed.proposal, null);
  assert.equal(confirmed.goals.length, 2);
  assert.equal(confirmed.mainGoal.text, 'Ship QA harness v1');

  const goalId = confirmed.goals.find((g) => g.title === 'Polish UI').id;
  await assert.rejects(() => tools.multi_goal_set.execute({ goalId, status: 'done' }, exec), /evidence/i);
  const updated = await tools.multi_goal_set.execute({ goalId, status: 'done', note: 'checked all screens' }, exec);
  assert.equal(updated.goals.find((g) => g.id === goalId).status, 'done');

  await assert.rejects(() => tools.multi_goal_set.execute({ goalId: 'main', status: 'done' }, exec), /Only the user/i);
  await assert.rejects(
    () => tools.multi_goal_reorder.execute({ goalId: 'main', direction: 'up' }, exec),
    /main/i
  );
  await assert.rejects(
    () => tools.multi_goal_reorder.execute({ goalId, direction: 'down' }, exec),
    /Auto is off/i
  );

  h.service.setMode(h.id, { mode: 'agent' });
  const speedId = confirmed.goals.find((g) => g.title === 'Speed up tests').id;
  const reordered = await tools.multi_goal_reorder.execute({ goalId, direction: 'down' }, exec);
  assert.deepEqual(reordered.goals.map((g) => g.id), [speedId, goalId]);
  assert.equal(reordered.goals.find((g) => g.id === goalId).status, 'done', 'reordering keeps status');

  const dismissed = h.service.propose(h.id, { summary: 'Other', mode: 'append', goals: [{ title: 'Later' }] });
  assert.ok(dismissed.proposal);
  assert.equal(h.service.dismissProposal(h.id).proposal, null);
});

test('agent round messages are not accepted as user actions on goals', () => {
  const h = harness();
  // Direct service methods are the user-facing paths; the model only gets the tools, which cannot confirm.
  const viaService = h.service.propose(h.id, { summary: 'x', mode: 'append', goals: [{ title: 'Task' }] });
  assert.ok(viaService.proposal);
  assert.equal(h.service.view(h.id).goals.length, 0);
  assert.equal(h.service.view(h.id).proposal.goals.length, 1);
});

test('clear removes the current set and any pending proposal', () => {
  const h = harness();
  h.service.addGoal(h.id, { title: 'Task' });
  h.service.propose(h.id, { summary: 'x', mode: 'append', goals: [{ title: 'Task 2' }] });
  const cleared = h.service.clear(h.id);
  assert.equal(cleared.hasSet, false);
  assert.equal(cleared.goals.length, 0);
  assert.equal(cleared.proposal, null, 'clearing the board also discards an unconfirmed proposal');
  assert.equal(h.service.view(h.id).proposal, null);
});

test('agent dispose during a run stops the run', async () => {
  const h = harness();
  h.service.addGoal(h.id, { title: 'Task' });
  h.service.startRun(h.id, {});
  await tick();
  h.emit('agent/disposed', { agent: { ...h.agent } });
  assert.equal(h.service.view(h.id).run.active, false);
});

test('pause keeps the run and its budget; resume continues it, and a drag target moves a goal directly', async () => {
  const h = harness();
  h.service.addGoal(h.id, { title: 'A' });
  h.service.addGoal(h.id, { title: 'B' });
  const view0 = h.service.addGoal(h.id, { title: 'C' });
  const [a] = view0.goals.map((g) => g.id);

  // Absolute index from a drag: A drops after C -> B, C, A. The user is not bound by the Auto lock.
  let view = h.service.moveGoal(h.id, { goalId: a, toIndex: 2 });
  assert.deepEqual(view.goals.map((g) => g.title), ['B', 'C', 'A']);
  assert.equal(view.priorityMode, 'manual');

  view = h.service.startRun(h.id, { maxRounds: 4 });
  assert.equal(view.run.active, true);
  assert.equal(view.run.paused, false);
  await tick();
  assert.equal(h.agent.inbox.length, 1);

  // Pause while round 1 is in flight: the round finishes, nothing new is scheduled.
  view = h.service.pauseRun(h.id);
  assert.equal(view.run.active, true);
  assert.equal(view.run.paused, true);
  assert.equal(view.run.inFlight, true);
  assert.match(view.run.lastMessage, /[Pp]aused/);
  h.goIdle();
  await tick();
  view = h.service.view(h.id);
  assert.equal(view.run.active, true, 'the run is kept while paused');
  assert.equal(view.run.paused, true);
  assert.equal(view.run.round, 1, 'the finished round still counts against the budget');
  assert.equal(h.agent.inbox.length, 1, 'no new round is queued while paused');
  assert.match(view.run.lastMessage, /[Pp]aused/);
  assert.throws(() => h.service.pauseRun(h.id), /already paused/i);

  // Board edits while paused do not schedule work either.
  h.service.addGoal(h.id, { title: 'D' });
  await tick();
  assert.equal(h.agent.inbox.length, 1);

  // Resume continues the same run and schedules the next round once the agent is idle.
  view = h.service.resumeRun(h.id);
  assert.equal(view.run.active, true);
  assert.equal(view.run.paused, false);
  assert.match(view.run.lastMessage, /resumed/);
  await tick();
  view = h.service.view(h.id);
  assert.equal(h.agent.inbox.length, 2, 'the resumed run schedules round 2');
  assert.equal(h.agent.inbox[1].source.kind, 'multi-goals');
  assert.equal(view.run.paused, false);
  assert.equal(view.run.inFlight, true);
  assert.throws(() => h.service.resumeRun(h.id), /not paused/i);

  h.service.stopRun(h.id);
  view = h.service.view(h.id);
  assert.equal(view.run.active, false);
  assert.equal(view.run.paused, false);
  assert.throws(() => h.service.pauseRun(h.id), /no active run/i);
  assert.throws(() => h.service.resumeRun(h.id), /no run/i);
});

test('pause pressed before the first round is scheduled keeps the inbox empty until resume', async () => {
  const h = harness();
  h.service.addGoal(h.id, { title: 'A' });
  h.service.startRun(h.id, {});
  // No await between start and pause: the queued pump has not run yet.
  const paused = h.service.pauseRun(h.id);
  assert.equal(paused.run.paused, true);
  await tick();
  assert.equal(h.service.view(h.id).run.inFlight, false);
  assert.equal(h.agent.inbox.length, 0);
  h.service.resumeRun(h.id);
  await tick();
  assert.equal(h.agent.inbox.length, 1);
  assert.equal(h.service.view(h.id).run.inFlight, true);
});
