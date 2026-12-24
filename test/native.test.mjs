import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MultiGoalService } from '../lib/goals.js';
import { GoalStore } from '../lib/store.js';
import { createTools } from '../lib/tools.js';
import {
  parseGoalCommand,
  executeGoalCommand,
  createGoalCommandDefinition,
  installGoalCommand
} from '../lib/command.js';

/** In-memory stand-in for DSH's GoalService with the same mutation rules. */
function fakeNativeGoals() {
  const current = new Map();
  const calls = [];
  let seq = 0;
  const live = (agent) => {
    if (!agent || agent.__dead) throw Object.assign(new Error('agent is not live'), { code: 'GOAL_AGENT_NOT_LIVE' });
  };
  const ensure = (agent, ref) => {
    const goal = current.get(agent);
    if (!goal) throw Object.assign(new Error('goal not found'), { code: 'GOAL_NOT_FOUND' });
    if (ref && (ref.id !== goal.id || ref.revision !== goal.revision)) {
      throw Object.assign(new Error('goal revision changed'), { code: 'GOAL_REVISION_CONFLICT' });
    }
    return goal;
  };
  const view = (goal) => ({ ...goal });
  const goals = {
    calls,
    current,
    get(agent) {
      live(agent);
      const goal = current.get(agent);
      return goal ? view(goal) : undefined;
    },
    create(agent, request) {
      live(agent);
      calls.push({ op: 'create', request });
      const existing = current.get(agent);
      if (existing && existing.phase !== 'complete') {
        throw Object.assign(new Error(`goal "${existing.id}" already exists with phase "${existing.phase}"`), { code: 'GOAL_ALREADY_EXISTS' });
      }
      const goal = {
        id: `goal-${++seq}`,
        revision: 1,
        objective: request.objective,
        phase: 'active',
        activation: 'armed',
        maxGoalRounds: request.maxGoalRounds ?? 256,
        roundsStarted: 0
      };
      current.set(agent, goal);
      return view(goal);
    },
    edit(agent, ref, request) {
      live(agent);
      calls.push({ op: 'edit', request });
      const goal = ensure(agent, ref);
      if (request.objective === undefined) {
        throw Object.assign(new Error('goal edit requires objective and/or maxGoalRounds'), { code: 'GOAL_INVALID_EDIT' });
      }
      goal.revision += 1;
      goal.objective = request.objective;
      return view(goal);
    },
    pause(agent, ref) {
      live(agent);
      calls.push({ op: 'pause' });
      const goal = ensure(agent, ref);
      goal.phase = 'paused';
      goal.activation = 'disarmed';
      goal.revision += 1;
      return view(goal);
    },
    resume(agent, ref) {
      live(agent);
      calls.push({ op: 'resume' });
      const goal = ensure(agent, ref);
      if (goal.phase === 'complete') {
        throw Object.assign(new Error('cannot resume a complete goal'), { code: 'GOAL_INVALID_TRANSITION' });
      }
      if (goal.phase === 'active' && goal.activation === 'armed') {
        throw Object.assign(new Error('goal is already active and armed'), { code: 'GOAL_INVALID_TRANSITION' });
      }
      goal.phase = 'active';
      goal.activation = 'armed';
      goal.revision += 1;
      return view(goal);
    },
    complete(agent, ref) {
      live(agent);
      calls.push({ op: 'complete' });
      const goal = ensure(agent, ref);
      goal.phase = 'complete';
      goal.activation = 'disarmed';
      goal.revision += 1;
      return view(goal);
    },
    clear(agent, ref) {
      live(agent);
      calls.push({ op: 'clear' });
      const goal = ensure(agent, ref);
      current.delete(agent);
      return { id: goal.id, revision: goal.revision + 1 };
    }
  };
  return goals;
}

function harness({ native } = {}) {
  const handlers = new Map();
  const dir = mkdtempSync(path.join(tmpdir(), 'multi-goals-native-'));
  const goals = native ?? fakeNativeGoals();
  const sessions = new Map();
  const makeAgent = (id) => {
    const agent = {
      status: 'idle',
      session: { id, header: { cwd: 'C:/work/demo' } },
      followups: [],
      followup(message) {
        this.followups.push(message);
        this.status = 'running';
      }
    };
    sessions.set(id, agent);
    return agent;
  };
  const agent = makeAgent('s-native-1');
  const ctx = {
    on(event, fn) {
      const list = handlers.get(event) ?? [];
      list.push(fn);
      handlers.set(event, list);
      return () => {};
    },
    get(name) {
      if (name === 'workingDirectory') return { get: () => 'C:/work/demo' };
      if (name === 'goals') return goals;
      return undefined;
    },
    agents: {
      get: (id) => sessions.get(id),
      list: () => [...sessions.values()]
    }
  };
  const service = new MultiGoalService(ctx, { defaultMaxRounds: 5, blockAfterStalledRounds: 2 });
  service.store = new GoalStore({ dir });
  service.install();
  service.noteAgent(agent);
  const emit = (event, payload) => {
    for (const fn of handlers.get(event) ?? []) fn(payload);
  };
  const goIdle = () => {
    agent.status = 'idle';
    emit('agent/status', { agent, status: 'idle' });
  };
  return { service, agent, goals, ctx, makeAgent, emit, goIdle, id: agent.session.id };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

test('the built-in goal is the main goal and side goals live under it', () => {
  const h = harness();
  let view = h.service.view(h.id);
  assert.equal(view.builtinAvailable, true);
  assert.equal(view.builtin, null);
  assert.equal(view.hasSet, false);
  assert.equal(view.mainGoal, null);

  h.goals.create(h.agent, { objective: 'Ship the native goal', maxGoalRounds: 50 });
  view = h.service.view(h.id);
  assert.equal(view.hasSet, true);
  assert.equal(view.mainGoal.text, 'Ship the native goal');
  assert.equal(view.mainGoal.status, 'active');
  assert.equal(view.mainGoal.id, 'main');
  assert.equal(view.builtin.phase, 'active');
  assert.equal(view.builtin.activation, 'armed');
  assert.equal(view.builtin.maxGoalRounds, 50);

  view = h.service.addGoal(h.id, { title: 'Side A' });
  view = h.service.addGoal(h.id, { title: 'Side B' });
  assert.equal(view.counts.total, 2);
  assert.equal(view.goals.some((g) => g.title === 'Ship the native goal'), false);
  assert.equal(view.complete, false);

  // The main goal is complete only when DSH's goal and every side goal are done.
  h.goals.complete(h.agent, { id: 'goal-1', revision: 1 });
  view = h.service.view(h.id);
  assert.equal(view.mainGoal.status, 'done');
  assert.equal(view.complete, false);
  for (const goal of view.goals) {
    view = h.service.setStatus(h.id, { goalId: goal.id, status: 'done', note: 'verified' });
  }
  assert.equal(view.complete, true);
});

test('board controls drive the built-in goal (create, edit, pause, complete, reopen)', () => {
  const h = harness();
  let view = h.service.setMain(h.id, { text: 'Ship QA' });
  assert.equal(h.goals.get(h.agent).objective, 'Ship QA');
  assert.equal(view.mainGoal.text, 'Ship QA');
  assert.equal(h.goals.calls.filter((c) => c.op === 'create').length, 1);

  view = h.service.editGoal(h.id, { goalId: 'main', title: 'Ship QA v2' });
  assert.equal(view.mainGoal.text, 'Ship QA v2');
  assert.equal(h.goals.get(h.agent).id, 'goal-1');
  assert.equal(h.goals.get(h.agent).revision, 2);

  // Pausing in DSH is visible on the board; active re-arms the same goal.
  h.goals.pause(h.agent, { id: 'goal-1', revision: 2 });
  assert.equal(h.service.view(h.id).mainGoal.status, 'paused');
  view = h.service.setStatus(h.id, { goalId: 'main', status: 'active' });
  assert.equal(view.mainGoal.status, 'active');
  assert.equal(h.goals.get(h.agent).activation, 'armed');
  assert.equal(h.goals.get(h.agent).id, 'goal-1');

  view = h.service.setStatus(h.id, { goalId: 'main', status: 'done' });
  assert.equal(h.goals.get(h.agent).phase, 'complete');
  assert.equal(view.mainGoal.status, 'done');

  // Reopening a completed goal starts a fresh built-in goal with the same objective.
  view = h.service.setStatus(h.id, { goalId: 'main', status: 'active' });
  assert.equal(view.mainGoal.status, 'active');
  assert.equal(h.goals.get(h.agent).id, 'goal-2');
  assert.equal(h.goals.get(h.agent).objective, 'Ship QA v2');

  // Setting a new objective while complete replaces it outright.
  h.goals.complete(h.agent, { id: 'goal-2', revision: 1 });
  view = h.service.setMain(h.id, { text: 'Next objective' });
  assert.equal(view.mainGoal.text, 'Next objective');
  assert.equal(h.goals.get(h.agent).id, 'goal-3');
  assert.equal(h.goals.get(h.agent).phase, 'active');

  // Editing the main goal on an empty board creates the built-in goal.
  const other = h.makeAgent('s-native-2');
  h.service.noteAgent(other);
  view = h.service.editGoal('s-native-2', { goalId: 'main', title: 'Fresh goal' });
  assert.equal(view.mainGoal.text, 'Fresh goal');
  assert.equal(h.goals.get(other).objective, 'Fresh goal');
});

test('the main-goal row controls pause, resume and clear the built-in goal', () => {
  const h = harness();
  let view = h.service.setMain(h.id, { text: 'Ship QA' });
  view = h.service.addGoal(h.id, { title: 'Side A' });
  const firstId = h.goals.get(h.agent).id;

  // Pause stops the same goal; it is not marked done and side goals stay.
  view = h.service.pauseNativeMain(h.id);
  assert.equal(view.mainGoal.status, 'paused');
  assert.equal(view.builtin.phase, 'paused');
  assert.equal(view.builtin.activation, 'disarmed');
  assert.equal(h.goals.get(h.agent).id, firstId);
  assert.equal(view.counts.total, 1);
  assert.equal(h.goals.calls.filter((c) => c.op === 'pause').length, 1);

  // Pausing an already paused goal is a no-op.
  h.service.pauseNativeMain(h.id);
  assert.equal(h.goals.calls.filter((c) => c.op === 'pause').length, 1);

  // Resume re-arms the same goal; resuming an armed goal is a no-op.
  view = h.service.resumeNativeMain(h.id);
  assert.equal(view.mainGoal.status, 'active');
  assert.equal(view.builtin.activation, 'armed');
  assert.equal(h.goals.get(h.agent).id, firstId);
  h.service.resumeNativeMain(h.id);
  assert.equal(h.goals.calls.filter((c) => c.op === 'resume').length, 1);

  // Clear removes only the built-in goal.
  view = h.service.clearNativeMain(h.id);
  assert.equal(view.mainGoal, null);
  assert.equal(view.builtin, null);
  assert.equal(view.counts.total, 1);
  assert.equal(view.goals[0].title, 'Side A');
  assert.equal(h.goals.get(h.agent), undefined);

  // Nothing to pause/resume/clear: readable errors, no stray calls.
  assert.throws(() => h.service.pauseNativeMain(h.id), /There is no main goal yet/);
  assert.throws(() => h.service.resumeNativeMain(h.id), /There is no main goal yet/);
  assert.throws(() => h.service.clearNativeMain(h.id), /There is no main goal yet/);

  // A done goal cannot be paused, and resume starts a fresh one.
  h.service.setMain(h.id, { text: 'Ship QA again' });
  h.service.setStatus(h.id, { goalId: 'main', status: 'done' });
  assert.throws(() => h.service.pauseNativeMain(h.id), /already done/);
  view = h.service.resumeNativeMain(h.id);
  assert.equal(view.mainGoal.status, 'active');
  assert.notEqual(h.goals.get(h.agent).id, firstId);
  assert.equal(view.counts.total, 1, 'side goals survive the main-goal reopen');
});

test('a host whose goal service cannot pause still keeps the rest of the bridge', () => {
  const goals = fakeNativeGoals();
  delete goals.pause;
  const h = harness({ native: goals });
  h.service.setMain(h.id, { text: 'Ship QA' });
  assert.throws(() => h.service.pauseNativeMain(h.id), /does not support pausing/);
  const view = h.service.resumeNativeMain(h.id);
  assert.equal(view.mainGoal.status, 'active');
});

test('agent tools work with the native main goal', async () => {
  const h = harness();
  h.goals.create(h.agent, { objective: 'Ship the native goal' });
  let view = h.service.addGoal(h.id, { title: 'Side A' });
  const sideId = view.goals[0].id;
  const tools = Object.fromEntries(createTools(h.service).map((tool) => [tool.name, tool]));
  const exec = { agent: h.agent };

  const status = await tools.multi_goal_status.execute({}, exec);
  const statusText = tools.multi_goal_status.output.render({}, status)[0].text;
  assert.match(statusText, /Main goal \(active\): Ship the native goal/);
  assert.match(statusText, /Built-in goal: active, armed, rounds 0\/256/);
  assert.match(statusText, /Side goals \(/);
  assert.ok(statusText.includes(sideId));

  await assert.rejects(() => tools.multi_goal_set.execute({ goalId: sideId, status: 'done' }, exec), /evidence/i);
  const updated = await tools.multi_goal_set.execute({ goalId: sideId, status: 'done', note: 'tests pass' }, exec);
  assert.equal(updated.goals[0].status, 'done');

  // The main goal accepts only "active" from the model, and has no note.
  await assert.rejects(() => tools.multi_goal_set.execute({ goalId: 'main', status: 'done' }, exec), /Only the user/);
  await assert.rejects(() => tools.multi_goal_set.execute({ goalId: 'main', note: 'progress' }, exec), /no editable note/i);
  await assert.rejects(() => tools.multi_goal_set.execute({ goalId: 'main', status: 'active', note: 'progress' }, exec), /no editable note/i);
  const activated = await tools.multi_goal_set.execute({ goalId: 'main', status: 'active' }, exec);
  assert.equal(activated.mainGoal.status, 'active');
  assert.equal(h.goals.get(h.agent).phase, 'active');

  // Propose → confirm: a replace plan without a mainGoal keeps the native objective.
  const before = h.goals.get(h.agent).revision;
  const proposed = await tools.multi_goal_propose.execute({
    summary: 'Swap the side goals',
    mode: 'replace',
    goals: [{ title: 'Fresh side goal' }]
  }, exec);
  assert.equal(proposed.proposal.mainGoal, 'Ship the native goal');
  const confirmed = h.service.confirmProposal(h.id);
  assert.equal(confirmed.mainGoal.text, 'Ship the native goal');
  assert.equal(h.goals.get(h.agent).revision, before, 'unchanged objective is not re-edited');
  assert.deepEqual(confirmed.goals.map((g) => g.title), ['Fresh side goal']);

  // A proposed main goal text edits the built-in goal when confirmed.
  await tools.multi_goal_propose.execute({
    summary: 'New direction',
    mode: 'replace',
    mainGoal: 'Ship the new direction',
    goals: [{ title: 'Fresh side goal' }]
  }, exec);
  const redirected = h.service.confirmProposal(h.id);
  assert.equal(redirected.mainGoal.text, 'Ship the new direction');
  assert.equal(h.goals.get(h.agent).objective, 'Ship the new direction');

  // A blank proposed main goal clears the built-in goal.
  await tools.multi_goal_propose.execute({ summary: 'Drop the main goal', mode: 'replace', mainGoal: '', goals: [] }, exec);
  const cleared = h.service.confirmProposal(h.id);
  assert.equal(cleared.mainGoal, null);
  assert.equal(h.goals.get(h.agent), undefined);
});

test('the last done side goal completes the active main goal, so the goal rounds stop', async () => {
  const h = harness();
  h.goals.create(h.agent, { objective: 'Ship the native goal', maxGoalRounds: 50 });
  let view = h.service.addGoal(h.id, { title: 'Side A' });
  view = h.service.addGoal(h.id, { title: 'Side B' });
  const [a, b] = view.goals;
  const completes = () => h.goals.calls.filter((c) => c.op === 'complete').length;

  view = h.service.setStatus(h.id, { goalId: a.id, status: 'done', note: 'verified by hand' });
  assert.equal(h.goals.get(h.agent).phase, 'active', 'one goal still open: the main goal stays active');
  assert.equal(view.complete, false);

  view = h.service.setStatus(h.id, { goalId: b.id, status: 'in_progress', note: 'halfway' });
  assert.equal(h.goals.get(h.agent).phase, 'active');

  view = h.service.setStatus(h.id, { goalId: b.id, status: 'done', note: 'all checks pass' });
  assert.equal(h.goals.get(h.agent).phase, 'complete', 'the active main goal completes with the last side goal');
  assert.equal(h.goals.get(h.agent).activation, 'disarmed');
  assert.equal(view.mainGoal.status, 'done');
  assert.equal(view.complete, true);
  assert.equal(completes(), 1);
  assert.equal(h.goals.calls.filter((c) => c.op === 'pause').length, 0, 'the main goal is completed, not paused');

  // The tool result tells the agent the loop is over.
  const tools = Object.fromEntries(createTools(h.service).map((tool) => [tool.name, tool]));
  const again = await tools.multi_goal_set.execute({ goalId: b.id, status: 'done', note: 'still done' }, { agent: h.agent });
  const rendered = tools.multi_goal_set.output.render({}, again)[0].text;
  assert.match(rendered, /All goals done: the main goal and every side goal are complete/);
  assert.match(rendered, /Main goal \(done\): Ship the native goal/);
  assert.equal(completes(), 1, 'an already complete main goal is not completed twice');
});

test('the automatic completion leaves paused, blocked or unfinished main goals alone', () => {
  const h = harness();
  h.goals.create(h.agent, { objective: 'Ship the native goal' });
  let view = h.service.addGoal(h.id, { title: 'Side A' });
  view = h.service.addGoal(h.id, { title: 'Side B' });
  const [a, b] = view.goals;

  // A blocked side goal is not done: the main goal stays active.
  h.service.setStatus(h.id, { goalId: a.id, status: 'done', note: 'verified' });
  view = h.service.setStatus(h.id, { goalId: b.id, status: 'blocked', note: 'needs a key' });
  assert.equal(h.goals.get(h.agent).phase, 'active');
  assert.equal(view.complete, false);
  assert.equal(h.goals.calls.filter((c) => c.op === 'complete').length, 0);

  // Paused main goal: finishing the side goals does not complete it for the user.
  h.goals.pause(h.agent, { id: 'goal-1', revision: 1 });
  view = h.service.setStatus(h.id, { goalId: b.id, status: 'done', note: 'key arrived' });
  assert.equal(h.goals.get(h.agent).phase, 'paused');
  assert.equal(view.complete, false);
  assert.equal(h.goals.calls.filter((c) => c.op === 'complete').length, 0);

  // Blocked main goal is the user's call too.
  const second = harness();
  second.goals.create(second.agent, { objective: 'Ship the native goal' });
  let other = second.service.addGoal(second.id, { title: 'Side A' });
  second.goals.current.get(second.agent).phase = 'blocked';
  second.goals.current.get(second.agent).activation = 'disarmed';
  other = second.service.setStatus(second.id, { goalId: other.goals[0].id, status: 'done', note: 'verified' });
  assert.equal(second.goals.get(second.agent).phase, 'blocked');
  assert.equal(other.complete, false);
  assert.equal(second.goals.calls.filter((c) => c.op === 'complete').length, 0);
});

test('the plugin round driver yields to the built-in goal driver', async () => {
  const h = harness();
  h.goals.create(h.agent, { objective: 'Ship the native goal' });
  h.service.addGoal(h.id, { title: 'Side A' });
  assert.throws(() => h.service.startRun(h.id), /built-in goal is driving/);

  // Pause the built-in goal: the plugin run may start.
  h.goals.pause(h.agent, { id: 'goal-1', revision: 1 });
  const view = h.service.view(h.id);
  assert.equal(view.mainGoal.status, 'paused');
  h.service.startRun(h.id);
  assert.ok(h.service.view(h.id).run.active);

  // Resume the built-in goal: the next idle tick stops the plugin run instead of
  // starting a second competing round.
  h.goals.resume(h.agent, { id: 'goal-1', revision: 2 });
  h.goIdle();
  await tick();
  const after = h.service.view(h.id);
  assert.equal(after.run.active, false);
  assert.match(after.run.lastMessage, /built-in goal is driving/);
  assert.equal(h.agent.followups.length, 0);
});

test('/goal keeps the built-in grammar and adds side-goal subcommands', () => {
  assert.deepEqual(parseGoalCommand(''), { kind: 'show' });
  assert.deepEqual(parseGoalCommand('  CLEAR '), { kind: 'clear' });
  assert.deepEqual(parseGoalCommand('pause'), { kind: 'pause' });
  assert.deepEqual(parseGoalCommand('resume'), { kind: 'resume' });
  assert.deepEqual(parseGoalCommand('edit'), { kind: 'invalid-edit' });
  assert.deepEqual(parseGoalCommand('edit  Ship it '), { kind: 'edit', objective: 'Ship it' });
  assert.deepEqual(parseGoalCommand('Ship the QA harness'), { kind: 'create', objective: 'Ship the QA harness' });
  assert.deepEqual(parseGoalCommand('side quest to mars'), { kind: 'create', objective: 'side quest to mars' });

  assert.deepEqual(parseGoalCommand('side'), { kind: 'side-list' });
  assert.deepEqual(parseGoalCommand('side list'), { kind: 'side-list' });
  assert.deepEqual(parseGoalCommand('side add Run the tests'), { kind: 'side-add', title: 'Run the tests' });
  assert.deepEqual(parseGoalCommand('side done 2'), { kind: 'side-done', index: 2 });
  assert.deepEqual(parseGoalCommand('side reopen 1'), { kind: 'side-reopen', index: 1 });
  assert.deepEqual(parseGoalCommand('side remove 3'), { kind: 'side-remove', index: 3 });
  assert.deepEqual(parseGoalCommand('side rm 3'), { kind: 'side-remove', index: 3 });
  assert.deepEqual(parseGoalCommand('side top 2'), { kind: 'side-top', index: 2 });
  assert.deepEqual(parseGoalCommand('side done'), { kind: 'side-invalid' });
  assert.deepEqual(parseGoalCommand('side add'), { kind: 'side-invalid' });
  assert.deepEqual(parseGoalCommand('side done 0'), { kind: 'side-invalid' });
});

test('/goal executes against the real GoalService contract and the board', () => {
  const h = harness();
  const invoke = (rawInput, attachments = []) => executeGoalCommand(h.service, h.goals, { agent: h.agent, rawInput, attachments });

  let reply = invoke('');
  assert.equal(reply.kind, 'success');
  assert.match(reply.text, /No goal is currently set/);
  assert.match(reply.text, /Side goals \(0\/0 done/);

  reply = invoke('Ship the QA harness');
  assert.equal(reply.kind, 'success');
  assert.match(reply.text, /Goal created/);
  assert.equal(h.goals.get(h.agent).objective, 'Ship the QA harness');

  reply = invoke('Ship a different thing');
  assert.equal(reply.kind, 'error');
  assert.match(reply.text, /already active/);

  reply = invoke('edit Ship the QA harness v2');
  assert.equal(reply.kind, 'success');
  assert.equal(h.goals.get(h.agent).objective, 'Ship the QA harness v2');
  assert.equal(h.goals.get(h.agent).revision, 2);

  reply = invoke('pause');
  assert.equal(reply.kind, 'success');
  assert.equal(h.goals.get(h.agent).phase, 'paused');
  assert.match(reply.text, /Status: paused/);
  assert.match(reply.text, /Activation: disarmed/);

  reply = invoke('resume');
  assert.equal(reply.kind, 'success');
  assert.equal(h.goals.get(h.agent).activation, 'armed');

  reply = invoke('side add Stabilize login');
  assert.equal(reply.kind, 'success');
  reply = invoke('side add Cut test runtime');
  assert.equal(reply.kind, 'success');
  let view = h.service.view(h.id);
  assert.equal(view.counts.total, 2);
  const firstId = view.goals[0].id;
  const secondId = view.goals[1].id;

  reply = invoke('side done 1');
  assert.equal(reply.kind, 'success');
  assert.equal(h.service.view(h.id).goals.find((g) => g.id === firstId).status, 'done');

  reply = invoke('side reopen 1');
  assert.equal(reply.kind, 'success');
  assert.equal(h.service.view(h.id).goals.find((g) => g.id === firstId).status, 'pending');

  reply = invoke('side top 2');
  assert.equal(reply.kind, 'success');
  assert.deepEqual(h.service.view(h.id).goals.map((g) => g.id), [secondId, firstId]);

  reply = invoke('side remove 1');
  assert.equal(reply.kind, 'success');
  assert.deepEqual(h.service.view(h.id).goals.map((g) => g.id), [firstId]);

  reply = invoke('side done 9');
  assert.equal(reply.kind, 'error');
  assert.match(reply.text, /no side goal number 9/);

  reply = invoke('side nonsense here');
  assert.equal(reply.kind, 'error');
  assert.match(reply.text, /already active/, 'an objective starting with "side" is still an objective, not a side subcommand');
  assert.equal(h.goals.get(h.agent).objective, 'Ship the QA harness v2');

  // Pause is invalid for nothing; a wrong state returns a readable goal error.
  h.goals.complete(h.agent, { id: h.goals.get(h.agent).id, revision: h.goals.get(h.agent).revision });
  reply = invoke('resume');
  assert.equal(reply.kind, 'error');
  assert.match(reply.text, /Run \/goal/);

  // Clear removes the native goal and the side goals together.
  reply = invoke('clear');
  assert.equal(reply.kind, 'success');
  assert.equal(h.goals.get(h.agent), undefined);
  assert.equal(h.service.view(h.id).hasSet, false);
  assert.equal(h.service.view(h.id).goals.length, 0);
});

test('/goal command mounts per agent, shadows by definition id, and unmounts cleanly', () => {
  const h = harness();
  const forks = [];
  const mounted = new Map();
  h.agent.ctx = {
    plugin(config) {
      const fork = { config, disposed: false, dispose() { this.disposed = true; } };
      forks.push(fork);
      if (!mounted.has(h.agent)) mounted.set(h.agent, []);
      mounted.get(h.agent).push(fork);
      return fork;
    }
  };
  const registered = [];
  const child = {
    commands: { register(definition) { registered.push(definition); return () => { definition.__removed = true; }; } },
    goals: h.goals,
    effect() {}
  };
  // Calls to scope.plugin happen synchronously while installing.
  const originalPlugin = h.agent.ctx.plugin;
  h.agent.ctx.plugin = (config) => {
    const fork = originalPlugin(config);
    config.apply(child);
    return fork;
  };

  const consoleMessages = [];
  const installed = installGoalCommand(h.ctx, h.service);
  assert.equal(forks.length, 1);
  assert.equal(registered.length, 1);
  const definition = registered[0];
  assert.equal(definition.name, 'goal');
  assert.equal(definition.definitionId, '@osman3n/dsh-multi-goals#goal');
  assert.equal(typeof definition.handler, 'function');
  assert.equal(definition.input.attachments, true);

  const reply = definition.handler({ agent: h.agent, rawInput: 'Ship it', attachments: [] });
  assert.equal(reply.kind, 'success');
  assert.equal(h.goals.get(h.agent).objective, 'Ship it');

  // Mounting the same agent again is a no-op for this installer.
  installed.mount(h.agent);
  assert.equal(forks.length, 1);

  // Agents created later get mounted; disposed agents are cleaned up.
  const late = h.makeAgent('s-native-late');
  const lateForks = [];
  late.ctx = {
    plugin(config) {
      const fork = { config, dispose() { this.disposed = true; } };
      lateForks.push(fork);
      return fork;
    }
  };
  h.emit('agent/created', { agent: late });
  assert.equal(lateForks.length, 1);
  h.emit('agent/disposed', { agent: late });
  assert.equal(lateForks[0].disposed, true);

  assert.equal(installed.mounts.size, 1, 'only the original agent remains mounted');
  installed.cleanup(h.agent);
  assert.equal(forks[0].disposed, true);
  assert.equal(installed.mounts.size, 0);
  assert.equal(typeof createGoalCommandDefinition(h.service, h.goals).handler, 'function');
});

test('a host without the goal service keeps the legacy board behaviour', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'multi-goals-legacy-'));
  const handlers = new Map();
  const agent = { status: 'idle', session: { id: 's-legacy-1', header: { cwd: 'C:/work/demo' } }, followup() {} };
  const ctx = {
    on(event, fn) { handlers.set(event, fn); return () => {}; },
    get(name) { return name === 'workingDirectory' ? { get: () => 'C:/work/demo' } : undefined; }
  };
  const service = new MultiGoalService(ctx, { defaultMaxRounds: 5, blockAfterStalledRounds: 2 });
  service.store = new GoalStore({ dir });
  service.install();
  service.noteAgent(agent);
  const view = service.setMain(agent.session.id, { text: 'Legacy main' });
  assert.equal(view.builtinAvailable, false);
  assert.equal(view.builtin, null);
  assert.equal(view.mainGoal.text, 'Legacy main');
  assert.equal(service.view(agent.session.id).hasSet, true);
});
