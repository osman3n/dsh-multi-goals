/** Plain-text renderings of the board for tool results and goal-round prompts. */

import { nextSideGoal, openGoals, sortedGoals } from './domain.js';

export function mark(goal) {
  return goal.status === 'done' ? '☑' : goal.status === 'blocked' ? '⚠' : goal.status === 'in_progress' ? '◐' : '☐';
}

export function shortGoal(goal) {
  const note = goal.note ? ` — note: ${goal.note}` : '';
  return `${goal.title} (id: ${goal.id}, ${goal.status})${note}`;
}

export function renderBoard(view) {
  const lines = [];
  lines.push(`Multi-goals board — scope: ${view.scope}; revision ${view.revision}`);
  lines.push(view.mainGoal
    ? `Main goal (${view.mainGoal.status}): ${view.mainGoal.text}`
    : 'Main goal: not set');
  if (view.builtin) {
    lines.push(`Built-in goal: ${view.builtin.phase}, ${view.builtin.activation}, rounds ${view.builtin.roundsStarted}/${view.builtin.maxGoalRounds}`);
  }
  lines.push(`Order mode: ${view.priorityMode}${view.priorityMode === 'manual'
    ? ' — Auto is off: the user sets the order; the topmost open goal goes first'
    : ' — Auto is on: the agent may reorder the side goals with multi_goal_reorder'}`);
  if (!view.hasSet || view.goals.length === 0) {
    lines.push('Side goals: none yet');
  } else {
    const counts = view.counts;
    lines.push(`Side goals (${counts.done}/${counts.total} done, top to bottom is the work order):`);
    const next = nextSideGoal({ goals: view.goals });
    let index = 0;
    for (const goal of sortedGoals({ goals: view.goals })) {
      index += 1;
      const nextMark = next && next.id === goal.id ? '  ← next' : '';
      lines.push(`${index}. ${mark(goal)} ${shortGoal(goal)}${nextMark}`);
    }
  }
  if (view.proposal) {
    lines.push(`Proposal awaiting user confirmation (not applied): "${view.proposal.summary}" — mode ${view.proposal.mode}, ${view.proposal.goals.length} goal(s). Ask the user to review it in the Multi-goals board and press Confirm; you cannot confirm it.`);
  }
  if (view.complete) {
    lines.push('All goals done: the main goal and every side goal are complete — no more goal rounds run. Give the user a short closing summary and stop.');
  }
  lines.push(`Run: ${fmtRun(view.run)}`);
  if (view.error) lines.push(`Storage warning: ${view.error}`);
  return lines.join('\n');
}

export function fmtRun(run) {
  if (!run) return 'inactive';
  if (run.active) {
    const busy = run.inFlight ? `round ${run.round + 1} in flight` : `round ${run.round + 1} not scheduled`;
    const state = run.paused ? 'paused' : 'active';
    return `${state} (${run.round}/${run.maxRounds} rounds used, ${busy}; last round's side goal: ${run.currentGoalTitle ?? 'none'})${run.lastMessage ? ' — ' + run.lastMessage : ''}`;
  }
  if (run.lastMessage) return `inactive — ${run.lastMessage}`;
  if (run.inFlight) return 'inactive (stopping after the current turn)';
  return 'inactive';
}

export function renderRoundPrompt({ set, goal, round, maxRounds, priorityMode, workspace }) {
  const others = openGoals(set).filter((entry) => entry.id !== goal.id);
  const main = set.mainGoal
    ? `Overall main goal (the project direction): ${set.mainGoal.text}`
    : 'Overall main goal: not set yet.';
  const openLines = others.length > 0
    ? others.map((entry) => `- ${entry.title} (id: ${entry.id})`).join('\n')
    : '- (no other open side goals)';
  const counts = {
    done: set.goals.filter((entry) => entry.status === 'done').length,
    blocked: set.goals.filter((entry) => entry.status === 'blocked').length,
    total: set.goals.length
  };
  const body = [
    '<multi_goal_round>',
    main,
    `Round ${round} of ${maxRounds} for this run (this is an automatic continuation, not a new user message).`,
    `Side goal for this round: ${goal.title}`,
    `Goal id: ${goal.id} — status: ${goal.status}`,
    goal.note ? `Note the user or a previous round left on this goal: ${goal.note}` : 'No note on this goal yet.',
    `Board: ${counts.done}/${counts.total} side goals done, ${counts.blocked} blocked.${workspace ? ` Workspace: ${workspace}.` : ''}`,
    'Other open side goals (the list order decides what is next: topmost open first):',
    openLines,
    '',
    'Work on the side goal above now. Continue in this same session, whose workspace, tool results, and durable session state are the authoritative record: inspect them instead of assuming earlier narration is still current. Make concrete progress and verify what you can.',
    'Before ending this turn, update the board with the multi_goal tools:',
    '- Finished and verified: multi_goal_set status done and put the evidence in its note.',
    '- Cannot proceed (missing permission, blocked dependency, unclear requirement): multi_goal_set status blocked and put the concrete reason in its note.',
    '- Not finished yet: multi_goal_set status in_progress with a note that appends what you did and exactly what remains — the next round will pick it up.',
    `- If what you learned changes the main goal or the list itself: multi_goal_propose a change with a clear summary (the user must confirm it in the board before it applies). Order mode is "${priorityMode}": when it is "agent" (Auto is on) you may reorder side goals with multi_goal_reorder; when it is "manual" the user owns the order.`,
    'Never mark a goal done without evidence. Do not claim completion in prose while leaving the goal open. Do not start a second goal until this one is done or blocked, unless the user redirects you.',
    '</multi_goal_round>'
  ].join('\n');
  return body;
}
