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

export const name = 'multi-goals';
export const inject = ['agents', 'tools'];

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

  return { service };
}

export default { name, inject, apply };

export { MultiGoalService, createTools };
