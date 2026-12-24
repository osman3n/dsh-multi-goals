/**
 * Multi-goals — host half.
 *
 *   - `MultiGoalService`: goal sets per session/workspace scope, proposals that
 *     wait for user confirmation, and an unattended round driver in the same
 *     session (one round = one agent turn started with agent.followup()).
 *   - four model tools: multi_goal_status, multi_goal_propose, multi_goal_set,
 *     multi_goal_reorder (the last one only when the user has turned Auto on).
 *   - a `multiGoals` remote service for the Web board (`client.js`).
 *
 * No imports from harness-internal packages: linked bundles resolve from their
 * own checkout where packages inside app.asar are not resolvable.
 */

import { MultiGoalService } from './lib/goals.js';
import { createTools } from './lib/tools.js';
import { installMultiGoalsRemote } from './lib/remote.js';
import { installGoalCommand } from './lib/command.js';

export const name = 'multi-goals';
export const inject = ['agents', 'tools'];

/** Model-facing guidance: built-in goal = main goal, this board = side goals. */
const GUIDANCE = [
  'Multi-goals board: DSH\'s built-in goal (get_goal / create_goal / update_goal) is the MAIN goal.',
  'Ordered side goals live on the Multi-goals board under the composer and are also editable with /goal side ... .',
  'Use multi_goal_status to read the board. Work on the open side goals in list order, top first.',
  'Use multi_goal_set to mark a side goal in_progress, done or blocked; done and blocked require a note with the evidence or concrete reason.',
  'Use multi_goal_reorder only while the board shows Auto on; on Auto off the user owns the order. Use multi_goal_propose when the user asks to change the plan; it waits for the user to confirm.',
  'The main goal is handled with the built-in goal tools (get_goal / update_goal), not multi_goal_set: mark it complete with update_goal only when its objective is actually achieved and the side goals are done. Marking the last open side goal done also completes DSH\'s active main goal automatically, and its goal rounds then stop — so only mark a side goal done when its work is verified. The board checkbox is the user\'s shortcut for the same change.',
].join('\n');

function installGuidance(ctx, log) {
  try {
    const prompt = ctx.systemPrompt ?? (typeof ctx.get === 'function' ? ctx.get('systemPrompt') : null);
    if (!prompt || typeof prompt.section !== 'function') return;
    let order = 101;
    try {
      const base = prompt.getSectionOrder?.('TOOL_GOAL');
      if (Number.isFinite(base)) order = base + 1;
    } catch { /* default order is fine */ }
    prompt.section({
      name: 'multi-goals',
      order,
      text: GUIDANCE,
      retirement: 'The multi-goal board is no longer available. Its guidance no longer applies.',
    });
  } catch (error) {
    log(`multi-goals: could not add the system-prompt guidance: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function apply(ctx, config = {}) {
  const log = (message) => {
    try {
      if (ctx.logger && typeof ctx.logger.warn === 'function') ctx.logger.warn(message);
      else console.warn(message);
    } catch { /* logging must never fail a request */ }
  };
  const service = new MultiGoalService(ctx, config ?? {});
  service.install();

  for (const tool of createTools(service)) {
    try {
      ctx.tools.register(tool);
    } catch (error) {
      log(`multi-goals: could not register tool ${tool.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  installMultiGoalsRemote(ctx, service, { log });

  // Extended `/goal` command: mounts an agent-scoped shadow per live agent.
  try {
    installGoalCommand(ctx, service, { log });
  } catch (error) {
    log(`multi-goals: could not install the extended /goal command: ${error instanceof Error ? error.message : String(error)}`);
  }
  installGuidance(ctx, log);

  return { service };
}

export default { name, inject, apply };

export { MultiGoalService, createTools };
