/**
 * Model-facing multi-goal tools.
 *
 * The model reads the board, proposes a change (the user confirms it in the
 * board), updates a goal's status/note, and — only when the user switched
 * Auto on (`priorityMode: 'agent'`) — reorders side goals. It cannot create,
 * delete or reorder goals while Auto is off, confirm proposals, change the
 * mode, or start a run.
 */

import { findGoal, isSideStatus, requireSet, cleanText } from './domain.js';
import { renderBoard } from './render.js';

const SIDE_STATUS = ['pending', 'in_progress', 'done', 'blocked'];

function requireSession(service, exec) {
  const agent = exec?.agent;
  if (!agent) throw new Error('multi_goal tools can only run inside an agent turn with a live session.');
  const sessionId = service.noteAgent(agent);
  if (!sessionId) throw new Error('Could not determine the current session for this tool call.');
  return sessionId;
}

function boardOutput() {
  return {
    schema: { type: 'object', additionalProperties: true },
    render(_args, value) {
      return [{ type: 'text', text: renderBoard(value) }];
    }
  };
}

export function createTools(service) {
  return [
    {
      name: 'multi_goal_status',
      description:
        'Read the Multi-goals board for this session: the overall main goal, the ordered side goals with their ids, statuses and notes, any proposal awaiting user confirmation, and whether an automatic goal run is active. The topmost open side goal is worked next; when Auto is on (order mode "agent") you may reorder them with multi_goal_reorder. Call it before updating a goal so you use the right goal id and see current state.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {}
      },
      output: boardOutput(),
      async execute(_args, exec) {
        const sessionId = requireSession(service, exec);
        return service.view(sessionId);
      }
    },
    {
      name: 'multi_goal_propose',
      description:
        'Propose a change to the Multi-goals board for the USER to confirm. Nothing is applied by this call: the proposal appears in the Multi-goals board (above the composer) until the user presses Confirm or Dismiss. Use it when the user states goals (for example "my main goal is X, also fix Y and Z" or "add W to my goals"), asks you to restructure goals, or when something learned during a goal round changes the plan. Give a one-line summary that says what will change. "replace" makes the side goals exactly the proposed list (top-to-bottom order is the work order) and resets their statuses; "append" adds the proposed side goals at the end, skipping titles that already exist. Omit mainGoal to keep the current main goal (in replace mode); pass an empty string to clear it. Do not propose on ordinary turns where the goals really did not change.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          summary: {
            type: 'string',
            maxLength: 600,
            description: 'One line addressed to the user that states what this proposal changes.'
          },
          mode: {
            type: 'string',
            enum: ['replace', 'append'],
            description: 'replace: the board becomes this list. append: add these goals at the end of the existing board.'
          },
          mainGoal: {
            type: 'string',
            maxLength: 1000,
            description: 'The overall project direction (main goal). Omit to keep the current one; empty string clears it.'
          },
          goals: {
            type: 'array',
            maxItems: 50,
            description: 'Side goals, in the order they should be worked: first is next.',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                title: { type: 'string', maxLength: 300, description: 'A concrete, verifiable side goal.' }
              },
              required: ['title']
            }
          }
        },
        required: ['summary', 'mode']
      },
      output: {
        schema: { type: 'object', additionalProperties: true },
        render(_args, value) {
          return [{
            type: 'text',
            text: 'Proposal saved for user confirmation (NOT applied yet).\n'
              + renderBoard(value)
              + '\nTell the user briefly what you proposed and that they review and Confirm it in the Multi-goals board above the composer. Do not claim the goals are set.'
          }];
        }
      },
      async execute(args, exec) {
        const sessionId = requireSession(service, exec);
        if (typeof args?.summary !== 'string' || args.summary.trim() === '') throw new Error('summary is required.');
        if (args?.mode !== 'replace' && args?.mode !== 'append') throw new Error('mode must be "replace" or "append".');
        if (args?.goals !== undefined && !Array.isArray(args.goals)) throw new Error('goals must be an array.');
        const view = service.propose(sessionId, {
          summary: args.summary,
          mode: args.mode,
          mainGoal: args.mainGoal,
          goals: args.goals ?? []
        });
        return view;
      }
    },
    {
      name: 'multi_goal_set',
      description:
        'Update one goal on the Multi-goals board: its status, its note, or both. goalId is a side-goal id from multi_goal_status, or "main" for the main goal. Side statuses: pending, in_progress, done, blocked. Main status: active (only the user marks the main goal done, in the board). Mark a side goal done only with evidence — the note is where you put the evidence; for blocked put the concrete reason there. Marking the last open side goal done also completes DSH\'s active main goal, and its goal rounds then stop; when the main objective is finished directly, mark it complete with update_goal. A note replaces that goal\'s previous note, so keep what is still relevant. Marking the round goal in_progress with a note about progress and what remains makes the next round resume from it; marking it pending also leaves it open for the next round. Use this during goal rounds and whenever the user reports progress.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          goalId: { type: 'string', description: 'A side goal id from multi_goal_status, or "main".' },
          status: {
            type: 'string',
            enum: ['pending', 'in_progress', 'done', 'blocked', 'active'],
            description: 'New status. Side goals accept pending, in_progress, done, blocked; main accepts active.'
          },
          note: {
            type: 'string',
            maxLength: 2000,
            description: 'Replacement note: evidence for done, reason for blocked, or progress and what remains.'
          }
        },
        required: ['goalId']
      },
      output: {
        schema: { type: 'object', additionalProperties: true },
        render(_args, value) {
          return [{ type: 'text', text: 'Board updated.\n' + renderBoard(value) }];
        }
      },
      async execute(args, exec) {
        const sessionId = requireSession(service, exec);
        if (typeof args?.goalId !== 'string' || args.goalId === '') throw new Error('goalId is required.');
        if (args.status === undefined && args.note === undefined) throw new Error('Provide a status, a note, or both.');
        const view = service.view(sessionId);
        const found = findGoal({ goals: view.goals, mainGoal: view.mainGoal }, args.goalId);
        if (!found) throw new Error(`No goal with id "${args.goalId}" exists. Call multi_goal_status to see current ids.`);
        if (args.goalId === 'main') {
          if (args.status === 'done') throw new Error('Only the user marks the main goal done, in the Multi-goals board. For the main goal you may update its note or set status active.');
          if (args.status !== undefined && args.status !== 'active') throw new Error('The main goal status can only be active (set from this tool) or done (user only).');
          if (args.status === undefined && view.builtin) throw new Error('The built-in main goal has no editable note. Edit its objective in the board or with /goal edit <objective>.');
          if (args.status === 'active' && args.note !== undefined && view.builtin) throw new Error('The built-in main goal has no editable note; it can only be activated or completed.');
        } else if (args.status !== undefined && !isSideStatus(args.status)) {
          throw new Error(`Unknown side goal status "${String(args.status)}". Use pending, in_progress, done or blocked.`);
        }
        if (args.note !== undefined && typeof args.note !== 'string') throw new Error('note must be a string.');
        const effectiveNote = args.note !== undefined ? cleanText(args.note, 2000) : found.goal.note;
        if (found.kind === 'side' && args.status === 'done' && effectiveNote === '') {
          throw new Error('Marking a side goal done requires a note with the evidence that it is achieved. Add the evidence in note.');
        }
        if (found.kind === 'side' && args.status === 'blocked' && effectiveNote === '') {
          throw new Error('Marking a side goal blocked requires a note with the concrete reason. Add the reason in note.');
        }
        return service.setStatus(sessionId, { goalId: args.goalId, status: args.status, note: args.note });
      }
    },
    {
      name: 'multi_goal_reorder',
      description:
        'Move a side goal in the ordered list. The list order is the only scheduling rule: the topmost open goal goes first. This is allowed only when Auto is on (order mode "agent") — the user chooses Auto in the Multi-goals board. When Auto is off the user owns the order: do not try to work around it; say which goal you recommend moving first and let the user use the up/down arrows, or ask them to switch Auto on. direction "up"/"down" moves one step, "top" moves it to the front. Reordering never changes a goal\'s status or the current round.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          goalId: { type: 'string', description: 'A side goal id from multi_goal_status.' },
          direction: { type: 'string', enum: ['up', 'down', 'top'], description: 'Move the goal one step up, one step down, or to the front of the list.' }
        },
        required: ['goalId', 'direction']
      },
      output: boardOutput(),
      async execute(args, exec) {
        const sessionId = requireSession(service, exec);
        if (typeof args?.goalId !== 'string' || args.goalId === '') throw new Error('goalId is required.');
        if (!['up', 'down', 'top'].includes(args?.direction)) throw new Error('direction must be up, down or top.');
        const set = requireSet(service.effectiveSet(sessionId));
        if (args.goalId === 'main') throw new Error('The main goal has no place in the side-goal order; only side goals can be reordered.');
        if (set.priorityMode !== 'agent') {
          throw new Error('Auto is off: the user owns the side-goal order with the arrows in the board. Tell the user which goal you recommend moving first, or ask them to switch Auto on.');
        }
        return service.moveGoal(sessionId, { goalId: args.goalId, direction: args.direction });
      }
    }
  ];
}

export const TOOL_NAMES = ['multi_goal_status', 'multi_goal_propose', 'multi_goal_set', 'multi_goal_reorder'];

// Exported for tests that want the enum lists without duplicating them.
export { SIDE_STATUS };
