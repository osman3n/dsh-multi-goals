/**
 * Render-layer smoke tests: the plain-text board and round prompt, plus the
 * exact `output.render(_args, value)` path the host calls after a tool runs.
 * Regression: renderBoard once passed the view's goals array where the domain
 * sorter expects a set ({ goals }), so multi_goal_status failed with
 * "Cannot read properties of undefined (reading 'slice')".
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MultiGoalService } from '../lib/goals.js';
import { GoalStore } from '../lib/store.js';
import { createTools } from '../lib/tools.js';
import { renderBoard, renderRoundPrompt } from '../lib/render.js';

function harness() {
  const dir = mkdtempSync(path.join(tmpdir(), 'multi-goals-render-'));
  const ctx = { on() { return () => {}; }, get() { return { get: () => 'C:/work/demo' }; } };
  const service = new MultiGoalService(ctx, { defaultMaxRounds: 8 });
  service.store = new GoalStore({ dir });
  service.install();
  const agent = {
    status: 'running',
    session: { id: 's-render-1', header: { cwd: 'C:/work/demo' } }
  };
  return { service, agent, sessionId: service.noteAgent(agent) };
}

test('renderBoard: an empty board states the empty state without throwing', () => {
  const { service, agent, sessionId } = harness();
  const view = service.view(sessionId);
  assert.equal(view.hasSet, false);
  const text = renderBoard(view);
  assert.match(text, /Main goal: not set/);
  assert.match(text, /Order mode: manual/);
  assert.match(text, /Side goals: none yet/);
  assert.match(text, /Run: inactive/);

  // The tool layer must survive the exact render call the host makes.
  const statusTool = createTools(service).find((tool) => tool.name === 'multi_goal_status');
  const blocks = statusTool.output.render({}, view);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].type, 'text');
  assert.match(blocks[0].text, /Side goals: none yet/);
});

test('renderBoard: side goals come out in list order without priority tags, and the tool renders the stored board', async () => {
  const { service, agent, sessionId } = harness();
  service.setMain(sessionId, { text: 'Ship the QA harness' });
  service.addGoal(sessionId, { title: 'Low cleanup' });
  service.addGoal(sessionId, { title: 'High fix' });
  service.addGoal(sessionId, { title: 'Middle polish' });

  const statusTool = createTools(service).find((tool) => tool.name === 'multi_goal_status');
  const value = await statusTool.execute({}, { agent });
  const blocks = statusTool.output.render({}, value);
  const text = blocks[0].text;
  assert.ok(text.indexOf('Low cleanup') < text.indexOf('High fix'));
  assert.ok(text.indexOf('High fix') < text.indexOf('Middle polish'));
  assert.ok(text.includes('← next'), 'the topmost open goal is marked as next');
  assert.match(text, /Main goal \(active\): Ship the QA harness/);
  assert.match(text, /Side goals \(0\/3 done, top to bottom is the work order\):/);
  assert.doesNotMatch(text, /\[HIGH\]|\[MEDIUM\]|\[LOW\]|priority/i);
});

test('renderRoundPrompt names the round, the assigned side goal and the never-claim-early rule', () => {
  const { service, sessionId } = harness();
  service.setMain(sessionId, { text: 'Ship the QA harness' });
  const view = service.addGoal(sessionId, { title: 'Add a smoke test for the board empty state' });
  const goal = view.goals[0];
  const set = service.store.get(`session:${sessionId}:session`);
  const prompt = renderRoundPrompt({
    set, goal, round: 1, maxRounds: 8, priorityMode: set.priorityMode, workspace: 'C:/work/demo'
  });
  assert.match(prompt, /^<multi_goal_round>/);
  assert.match(prompt, /Overall main goal \(the project direction\): Ship the QA harness/);
  assert.match(prompt, /Round 1 of 8 for this run/);
  assert.match(prompt, new RegExp(`Goal id: ${goal.id}`));
  assert.match(prompt, /Never mark a goal done without evidence/);
  assert.match(prompt, /Order mode is "manual"/);
  assert.match(prompt, /multi_goal_reorder/);
  assert.match(prompt, /<\/multi_goal_round>$/);
});
