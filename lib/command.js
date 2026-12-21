/**
 * Extended human-facing `/goal` command.
 *
 * The built-in command owns one durable goal per session. This extension adds
 * side-goal subcommands (`/goal side …`) on top of the Multi-goals board and
 * keeps every built-in form working: show, create, edit, pause, resume, clear.
 *
 * The command is mounted through a command-injected child plugin under each
 * agent (agent.ctx), so its registration lands in that agent's exact scope
 * layer and shadows the built-in `/goal` for that agent only. The built-in
 * registration and the goal round driver stay untouched.
 */

import { randomUUID } from 'node:crypto';

const GOAL_DEFINITION_ID = '@osman3n/dsh-multi-goals#goal';

export const USAGE = 'Usage: /goal [<objective>|clear|edit <objective>|pause|resume] or /goal side [list|add <title>|done <n>|reopen <n>|remove <n>|top <n>]';
const SIDE_USAGE = 'Usage: /goal side [list|add <title>|done <n>|reopen <n>|remove <n>|top <n>]';

const SIDE_MARKS = { pending: '☐', in_progress: '◐', done: '☑', blocked: '⚠' };

/**
 * Parse the extended `/goal` grammar. Anything that is not a control word, an
 * edit, or a side-goal subcommand is an objective for the built-in goal.
 *
 * @param {string} rawInput text the user typed after `/goal `
 */
export function parseGoalCommand(rawInput) {
  const input = String(rawInput ?? '').trim();
  if (input.length === 0) return { kind: 'show' };
  const control = input.toLowerCase();
  if (control === 'clear') return { kind: 'clear' };
  if (control === 'pause') return { kind: 'pause' };
  if (control === 'resume') return { kind: 'resume' };
  if (control === 'edit') return { kind: 'invalid-edit' };
  if (/^edit(?=\s)/iu.test(input)) return { kind: 'edit', objective: input.slice(4).trim() };

  if (/^side(?=\s|$)/iu.test(input)) {
    const rest = input.slice(4).trim();
    if (rest === '' || /^list$/iu.test(rest)) return { kind: 'side-list' };
    // Only words that name a side-goal subcommand are reserved after "side".
    // "side quest to mars" is still an ordinary objective for the main goal.
    if (/^(add|done|reopen|remove|rm|top)(?=\s|$)/iu.test(rest)) {
      const add = /^add\s+([\s\S]+)$/iu.exec(rest);
      if (add) {
        const title = add[1].trim();
        if (title !== '') return { kind: 'side-add', title };
      }
      const numbered = /^(done|reopen|remove|rm|top)\s+(\d+)$/iu.exec(rest);
      if (numbered) {
        const verb = numbered[1].toLowerCase();
        const index = Number(numbered[2]);
        if (Number.isInteger(index) && index >= 1) {
          const kind = { done: 'side-done', reopen: 'side-reopen', remove: 'side-remove', rm: 'side-remove', top: 'side-top' }[verb];
          return { kind, index };
        }
      }
      return { kind: 'side-invalid' };
    }
  }
  return { kind: 'create', objective: input };
}

function phaseLabel(phase) {
  switch (phase) {
    case 'active': return 'active';
    case 'paused': return 'paused';
    case 'blocked': return 'blocked';
    case 'complete': return 'complete';
    default: return String(phase);
  }
}

function commandHint(goal) {
  if (goal.phase === 'active') {
    return goal.activation === 'armed'
      ? '/goal edit <objective>, /goal pause, /goal clear'
      : '/goal edit <objective>, /goal resume, /goal clear';
  }
  if (goal.phase === 'paused' || goal.phase === 'blocked') {
    return '/goal edit <objective>, /goal resume, /goal clear';
  }
  return '/goal <objective>, /goal clear';
}

function renderGoal(title, goal) {
  const reason = goal.phase === 'blocked' ? goal.blockedReason : undefined;
  const blocker = reason === undefined ? [] : [`Blocker: ${reason.code}: ${reason.message}`];
  return {
    kind: 'success',
    text: [
      title,
      `Status: ${phaseLabel(goal.phase)}`,
      ...blocker,
      `Objective: ${goal.objective}`,
      `Rounds: ${goal.roundsStarted}/${goal.maxGoalRounds}`,
      `Activation: ${goal.activation}`,
      '',
      `Commands: ${commandHint(goal)}`,
    ].join('\n'),
  };
}

function goalRef(goal) {
  return { id: goal.id, revision: goal.revision };
}

function missingGoal(action) {
  return {
    kind: 'error',
    text: `No goal is currently set; /goal ${action} requires one. ${USAGE}`,
  };
}

function submitObjectiveAttachments(invocation) {
  const attachments = Array.isArray(invocation.attachments) ? invocation.attachments : [];
  if (attachments.length === 0) return;
  invocation.agent.followup({
    id: randomUUID(),
    role: 'user',
    content: [...attachments, { type: 'text', text: 'Reference attachments for the goal objective.' }],
    source: { kind: 'user' },
  });
}

function sideListText(view) {
  const goals = Array.isArray(view?.goals) ? view.goals : [];
  const counts = view?.counts ?? { done: 0, total: goals.length };
  const lines = [`Side goals (${counts.done}/${counts.total} done, top first):`];
  if (goals.length === 0) {
    lines.push('  (none yet — /goal side add <title> adds one)');
    return lines.join('\n');
  }
  let next = null;
  for (const goal of goals) {
    if (goal.status === 'pending' || goal.status === 'in_progress') { next = goal; break; }
  }
  goals.forEach((goal, index) => {
    const mark = SIDE_MARKS[goal.status] ?? '☐';
    let line = `  ${index + 1}. ${mark} ${goal.title}`;
    if (next && goal.id === next.id) line += '  ← next';
    if (goal.status !== 'pending') line += ` (${goal.status})`;
    lines.push(line);
    if (goal.note) lines.push(`     note: ${String(goal.note).replace(/\s+/g, ' ').slice(0, 400)}`);
  });
  lines.push(`Active scope: ${view?.scope ?? 'session'}. Side-goal commands: /goal side done <n>, reopen <n>, remove <n>, top <n>.`);
  return lines.join('\n');
}

function showText(service, goals, agent, sessionId) {
  let current;
  try { current = goals.get(agent); } catch { current = undefined; }
  let view = null;
  try { view = sessionId ? service.view(sessionId) : null; } catch { view = null; }
  const head = current === undefined ? `No goal is currently set.\n${USAGE}` : renderGoal('Goal', current).text;
  return `${head}\n\n${sideListText(view)}`;
}

/**
 * Execute one parsed human command. Native operations delegate to the injected
 * GoalService; side-goal operations delegate to MultiGoalService.
 *
 * @param {object} service MultiGoalService
 * @param {object} goals built-in GoalService
 * @param {{ agent: object, rawInput: string, attachments?: unknown[] }} invocation command invocation
 */
export function executeGoalCommand(service, goals, invocation) {
  const agent = invocation.agent;
  const command = parseGoalCommand(invocation.rawInput);
  const sessionId = service.noteAgent(agent) || '';
  const attachments = Array.isArray(invocation.attachments) ? invocation.attachments : [];
  if (attachments.length > 0 && command.kind !== 'create' && command.kind !== 'edit') {
    return {
      kind: 'error',
      text: 'Attachments only accompany a goal objective: /goal <objective> or /goal edit <objective>.',
    };
  }
  const show = () => showText(service, goals, agent, sessionId);
  try {
    const current = goals.get(agent);
    switch (command.kind) {
      case 'show':
      case 'side-list':
        return { kind: 'success', text: show() };
      case 'invalid-edit':
        return { kind: 'error', text: `Goal editing requires a replacement objective.\n${USAGE}` };
      case 'create': {
        if (current !== undefined && current.phase !== 'complete') {
          return {
            kind: 'error',
            text: `A goal is already ${phaseLabel(current.phase)}. Use /goal edit <objective> to change it or /goal clear before replacing it.`,
          };
        }
        const created = goals.create(agent, { objective: command.objective });
        submitObjectiveAttachments(invocation);
        return { kind: 'success', text: `${renderGoal('Goal created', created).text}\n\n${sideListText(service.view(sessionId))}` };
      }
      case 'edit': {
        if (current === undefined) return missingGoal('edit');
        if (current.phase === 'complete') {
          const replaced = goals.create(agent, { objective: command.objective });
          submitObjectiveAttachments(invocation);
          return { kind: 'success', text: `${renderGoal('Goal created', replaced).text}\n\n${sideListText(service.view(sessionId))}` };
        }
        const edited = goals.edit(agent, goalRef(current), { objective: command.objective });
        submitObjectiveAttachments(invocation);
        return { kind: 'success', text: `${renderGoal('Goal updated', edited).text}\n\n${sideListText(service.view(sessionId))}` };
      }
      case 'pause':
        if (current === undefined) return missingGoal('pause');
        return { kind: 'success', text: renderGoal('Goal paused', goals.pause(agent, goalRef(current))).text };
      case 'resume':
        if (current === undefined) return missingGoal('resume');
        return { kind: 'success', text: renderGoal('Goal resumed', goals.resume(agent, goalRef(current))).text };
      case 'clear': {
        let sideCount = 0;
        try { sideCount = Number(service.view(sessionId)?.counts?.total ?? 0); } catch { sideCount = 0; }
        if (current === undefined) {
          if (sideCount === 0) return { kind: 'success', text: 'No goal to clear.' };
          service.clear(sessionId);
          return { kind: 'success', text: `No built-in goal to clear. Cleared ${sideCount} side goal${sideCount === 1 ? '' : 's'}.` };
        }
        goals.clear(agent, goalRef(current));
        service.clear(sessionId);
        return {
          kind: 'success',
          text: sideCount > 0 ? `Goal cleared. Cleared ${sideCount} side goal${sideCount === 1 ? '' : 's'} too.` : 'Goal cleared.',
        };
      }
      case 'side-invalid':
        return { kind: 'error', text: `That is not a side-goal subcommand.\n${SIDE_USAGE}` };
      case 'side-add': {
        if (!sessionId) return { kind: 'error', text: 'Side goals need a live session.' };
        service.addGoal(sessionId, { title: command.title });
        return { kind: 'success', text: `Side goal added.\n\n${show()}` };
      }
      case 'side-done':
      case 'side-reopen':
      case 'side-remove':
      case 'side-top': {
        if (!sessionId) return { kind: 'error', text: 'Side goals need a live session.' };
        const view = service.view(sessionId);
        const list = Array.isArray(view?.goals) ? view.goals : [];
        const goal = list[command.index - 1];
        if (!goal) {
          return { kind: 'error', text: `There is no side goal number ${command.index}. Run /goal side to list them.` };
        }
        let done;
        if (command.kind === 'side-done') {
          service.setStatus(sessionId, { goalId: goal.id, status: 'done' });
          done = `Marked side goal ${command.index} done: ${goal.title}`;
        } else if (command.kind === 'side-reopen') {
          service.setStatus(sessionId, { goalId: goal.id, status: 'pending' });
          done = `Reopened side goal ${command.index}: ${goal.title}`;
        } else if (command.kind === 'side-remove') {
          service.removeGoal(sessionId, { goalId: goal.id });
          done = `Removed side goal ${command.index}: ${goal.title}`;
        } else {
          service.moveGoal(sessionId, { goalId: goal.id, direction: 'top' });
          done = `Moved side goal ${command.index} to the top: ${goal.title}`;
        }
        return { kind: 'success', text: `${done}\n\n${show()}` };
      }
      default:
        return { kind: 'error', text: `Unknown goal command.\n${USAGE}` };
    }
  } catch (error) {
    const code = error && typeof error === 'object' ? error.code : undefined;
    if (typeof code === 'string' && code.startsWith('GOAL_') && code !== 'GOAL_STATE_CORRUPT') {
      return {
        kind: 'error',
        text: `${error.message || 'That goal command is not valid for the current state.'}\nRun /goal to view the goal and available commands.`,
      };
    }
    return { kind: 'error', text: error instanceof Error ? error.message : String(error) };
  }
}

/** Build the command definition registered in an agent's scope layer. */
export function createGoalCommandDefinition(service, goals) {
  return {
    definitionId: GOAL_DEFINITION_ID,
    name: 'goal',
    description: 'Set or view the goal for a long-running task, with side goals',
    input: {
      hint: '[<objective>|side add <title>|side done <n>|side remove <n>|side top <n>|clear|edit <objective>|pause|resume]',
      attachments: true,
    },
    handler: (invocation) => executeGoalCommand(service, goals, invocation),
  };
}

/**
 * Mount the extended `/goal` command for every live agent, including agents
 * created later. Each mount is a Cordis fork under that agent's own context,
 * so the registration is removed when the agent is disposed or the plugin
 * unloads.
 *
 * @param {object} ctx plugin context (needs agents/on/effect)
 * @param {object} service MultiGoalService
 * @param {{ log?: (message: string) => void }} [options]
 */
export function installGoalCommand(ctx, service, { log = () => {} } = {}) {
  const mounts = new Map();
  const message = (error) => (error instanceof Error ? error.message : String(error));
  const agentOf = (payload) => (payload && typeof payload === 'object' && 'agent' in payload ? payload.agent : payload);

  const cleanup = (agent) => {
    const fork = mounts.get(agent);
    if (!fork) return;
    mounts.delete(agent);
    try {
      if (typeof fork.dispose === 'function') fork.dispose();
    } catch (error) {
      log(`multi-goals: could not remove the extended /goal command: ${message(error)}`);
    }
  };

  const mount = (agent) => {
    if (!agent || mounts.has(agent)) return;
    const scope = agent.ctx;
    if (!scope || typeof scope.plugin !== 'function') return;
    try {
      const fork = scope.plugin({
        name: 'multi-goals-goal-command',
        inject: ['commands', 'goals'],
        apply(child) {
          try {
            const commands = child.commands ?? child.get?.('commands');
            const goals = child.goals ?? child.get?.('goals');
            if (!commands || typeof commands.register !== 'function' || !goals) return;
            const dispose = commands.register(createGoalCommandDefinition(service, goals));
            if (typeof dispose === 'function' && typeof child.effect === 'function') {
              child.effect(() => dispose);
            }
          } catch (error) {
            log(`multi-goals: could not register the extended /goal command: ${message(error)}`);
          }
        },
      });
      mounts.set(agent, fork);
    } catch (error) {
      log(`multi-goals: could not mount the extended /goal command: ${message(error)}`);
    }
  };

  try {
    for (const agent of ctx.agents?.list?.() ?? []) mount(agent);
  } catch (error) {
    log(`multi-goals: could not list agents for the extended /goal command: ${message(error)}`);
  }
  try {
    ctx.on('agent/created', (payload) => mount(agentOf(payload)));
    ctx.on('agent/disposed', (payload) => cleanup(agentOf(payload)));
  } catch (error) {
    log(`multi-goals: could not listen for agents for the extended /goal command: ${message(error)}`);
  }
  try {
    if (typeof ctx.effect === 'function') {
      ctx.effect(() => () => {
        for (const fork of Array.from(mounts.values())) {
          try { if (typeof fork?.dispose === 'function') fork.dispose(); } catch { /* unload best effort */ }
        }
        mounts.clear();
      });
    }
  } catch (error) {
    log(`multi-goals: could not attach the extended /goal command cleanup: ${message(error)}`);
  }
  return { mount, cleanup, mounts };
}
