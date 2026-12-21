/**
 * Goal persistence: one small JSON file under $DSH_HOME/multi-goals.
 *
 * Keying:
 *   session:<sessionId>:<scope>   the active set for this session and scope
 *   workspace:<scopeKey>:<scope>  canonical per workspace scope (project / workspace)
 *
 * Session sets are written straight to the file on every change, so a browser
 * refresh keeps them. A finished run moves the session set onto the canonical
 * workspace key instead of deleting it: the next session that picks that scope
 * inherits the goals and their status.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeSet } from './domain.js';

const FILE_NAME = 'goals.json';

export function stateRoot(env = process.env) {
  const home = typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== ''
    ? env.DSH_HOME.trim()
    : path.join(os.homedir(), '.dsh');
  return path.join(home, 'multi-goals');
}

export class GoalStore {
  constructor({ dir = stateRoot() } = {}) {
    this.dir = dir;
    this.file = path.join(dir, FILE_NAME);
    this.sets = new Map();
    this.prefs = {};
    this.loaded = false;
    this.lastError = null;
  }

  get available() {
    return this.lastError === null;
  }

  load() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const text = fs.readFileSync(this.file, 'utf8');
      const parsed = JSON.parse(text);
      const rawSets = parsed && typeof parsed === 'object' && parsed.sets && typeof parsed.sets === 'object'
        ? parsed.sets
        : {};
      for (const [key, raw] of Object.entries(rawSets)) {
        const set = normalizeSet(raw);
        if (set) this.sets.set(key, set);
      }
      const rawPrefs = parsed && typeof parsed === 'object' && parsed.prefs && typeof parsed.prefs === 'object'
        ? parsed.prefs
        : {};
      this.prefs = { ...rawPrefs };
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        this.lastError = error instanceof Error ? error.message : String(error);
        console.warn('[multi-goals] could not read saved goals:', this.lastError);
      }
    }
  }

  get(key) {
    this.load();
    return this.sets.get(key) ?? null;
  }

  set(key, set) {
    this.load();
    if (set === null || set === undefined) this.sets.delete(key);
    else this.sets.set(key, set);
    this.persist();
  }

  delete(key) {
    this.load();
    if (this.sets.delete(key)) this.persist();
  }

  deletePrefix(prefix) {
    this.load();
    let removed = false;
    for (const key of Array.from(this.sets.keys())) {
      if (key.startsWith(prefix)) {
        this.sets.delete(key);
        removed = true;
      }
    }
    if (removed) this.persist();
  }

  keys() {
    this.load();
    return Array.from(this.sets.keys());
  }

  pref(sessionId) {
    this.load();
    const value = this.prefs[sessionId];
    return value && typeof value === 'object' ? value : {};
  }

  setPref(sessionId, patch) {
    this.load();
    this.prefs[sessionId] = { ...this.pref(sessionId), ...patch };
    this.persist();
  }

  /** Make a closed session's scope choice forget itself; its goals stay. */
  forgetSession(sessionId) {
    this.load();
    if (this.prefs[sessionId] !== undefined) {
      delete this.prefs[sessionId];
      this.persist();
    }
  }

  persist() {
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      const payload = {
        version: 1,
        savedAt: new Date().toISOString(),
        sets: Object.fromEntries(this.sets),
        prefs: this.prefs
      };
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tmp, this.file);
      this.lastError = null;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      console.warn('[multi-goals] could not save goals:', this.lastError);
    }
  }
}

export function sessionKey(sessionId, scope) {
  return `session:${sessionId}:${scope}`;
}

export function canonicalKey(scopeKey, scope) {
  return `workspace:${scopeKey}:${scope}`;
}