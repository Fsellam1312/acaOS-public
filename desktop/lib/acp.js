'use strict';
// A small ACP client: the cockpit's chat talks to the user's coding agent
// through the Agent Client Protocol, JSON-RPC 2.0 with one JSON message per
// line on the agent's stdin and stdout. Method and field names read in the
// schema of @agentclientprotocol/sdk 1.5.0 (checked 2026-09-28):
//
//   initialize               {protocolVersion, clientCapabilities, clientInfo}
//   session/new              {cwd, mcpServers}            -> {sessionId}
//   session/load             {sessionId, cwd, mcpServers} (replays the history
//                            as session/update notifications)
//   session/list             {cwd, cursor}                -> {sessions, nextCursor}
//   session/prompt           {sessionId, prompt: [ContentBlock]} -> {stopReason}
//   session/cancel           notification {sessionId}
//   session/update           notification from the agent {sessionId, update}
//   session/request_permission  request from the agent {sessionId, toolCall,
//                            options}; answered {outcome: {outcome: "selected",
//                            optionId}} or {outcome: {outcome: "cancelled"}}
//
// The cockpit declares no file system and no terminal: the agent uses its
// own tools, and asks the user through permission requests. Which command
// starts which agent is never written here: lib/acaos/agents.py owns it.
//
// sessionMeta, when given, rides as `_meta` on session/new and session/load
// (the same on both: claude-agent-acp 0.81.2 rebuilds a session whose
// `_meta.systemPrompt` changed). `_meta.systemPrompt.append` is read by
// claude-agent-acp (dist/acp-agent.js, checked 2026-09-28); an agent that
// does not know a `_meta` key ignores it, as the protocol requires.

const { spawn } = require('child_process');

const PROTOCOL_VERSION = 1;
const INIT_TIMEOUT_MS = 180000;   // npx may download the adapter the first time
const STDERR_KEEP = 4000;

class AcpError extends Error {}

class AcpClient {
  // command: [program, ...args]; handlers: onUpdate(params),
  // onPermission(params) -> Promise<outcome>, onExit({code, stderr}).
  constructor({ command, cwd, env, sessionMeta, onUpdate, onPermission, onExit, spawnImpl }) {
    if (!Array.isArray(command) || !command.length) throw new AcpError('no agent command');
    this.command = command;
    this.cwd = cwd;
    this.env = env || process.env;
    this.sessionMeta = sessionMeta || null;
    this.onUpdate = onUpdate || (() => {});
    this.onPermission = onPermission || (async () => ({ outcome: 'cancelled' }));
    this.onExit = onExit || (() => {});
    this.spawnImpl = spawnImpl || spawn;
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = '';
    this.stderr = '';
    this.capabilities = null;
    this.agentInfo = null;
    this.authMethods = [];
    this.closed = false;
  }

  start() {
    const { program, args, shell } = launchSpec(this.command);
    this.child = this.spawnImpl(program, args, {
      cwd: this.cwd, env: this.env, stdio: ['pipe', 'pipe', 'pipe'], shell, windowsHide: true,
    });
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk) => this._read(chunk));
    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (chunk) => {
      this.stderr = (this.stderr + chunk).slice(-STDERR_KEEP);
    });
    this.child.on('error', (err) => this._close(null, err.message));
    this.child.on('exit', (code) => this._close(code, null));
  }

  _close(code, message) {
    if (this.closed) return;
    this.closed = true;
    const why = message || this.stderr.trim().split('\n').slice(-3).join('\n') || 'agent stopped (code ' + code + ')';
    for (const { reject, timer } of this.pending.values()) { clearTimeout(timer); reject(new AcpError(why)); }
    this.pending.clear();
    this.onExit({ code, error: why });
  }

  _read(chunk) {
    this.buffer += chunk;
    let index;
    while ((index = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, index).trim();
      this.buffer = this.buffer.slice(index + 1);
      if (!line) continue;
      let message;
      try { message = JSON.parse(line); } catch { continue; }  // a log line, not ACP
      this._dispatch(message);
    }
  }

  _write(message) {
    if (this.closed || !this.child) throw new AcpError('agent not running');
    this.child.stdin.write(JSON.stringify(Object.assign({ jsonrpc: '2.0' }, message)) + '\n');
  }

  _dispatch(message) {
    if (message.method && message.id !== undefined) return this._answer(message);
    if (message.method) {
      if (message.method === 'session/update' && message.params) this.onUpdate(message.params);
      return undefined;
    }
    const waiting = this.pending.get(message.id);
    if (!waiting) return undefined;
    this.pending.delete(message.id);
    clearTimeout(waiting.timer);
    if (message.error) waiting.reject(new AcpError(message.error.message || 'agent error'));
    else waiting.resolve(message.result);
    return undefined;
  }

  async _answer(message) {
    if (message.method !== 'session/request_permission') {
      // No file system, no terminal declared: anything else is unknown here.
      return this._write({ id: message.id, error: { code: -32601, message: 'method not found' } });
    }
    let outcome;
    try { outcome = await this.onPermission(message.params || {}); } catch { outcome = null; }
    const options = (message.params && Array.isArray(message.params.options)) ? message.params.options : [];
    const valid = outcome && outcome.outcome === 'selected'
      && options.some((o) => o.optionId === outcome.optionId);
    try {
      this._write({ id: message.id, result: { outcome: valid ? { outcome: 'selected', optionId: outcome.optionId } : { outcome: 'cancelled' } } });
    } catch { /* the agent is gone */ }
    return undefined;
  }

  request(method, params, timeoutMs) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const timer = timeoutMs ? setTimeout(() => {
        this.pending.delete(id);
        reject(new AcpError(method + ': no answer from the agent'));
      }, timeoutMs) : null;
      this.pending.set(id, { resolve, reject, timer });
      try { this._write({ id, method, params }); } catch (err) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(err);
      }
    });
  }

  async initialize(version) {
    const result = await this.request('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: 'acaos-cockpit', version: version || '0' },
    }, INIT_TIMEOUT_MS);
    this.capabilities = (result && result.agentCapabilities) || {};
    this.agentInfo = (result && result.agentInfo) || null;
    this.authMethods = (result && result.authMethods) || [];
    return result;
  }

  canList() {
    return !!(this.capabilities && this.capabilities.sessionCapabilities
      && this.capabilities.sessionCapabilities.list);
  }

  canLoad() {
    return !!(this.capabilities && this.capabilities.loadSession);
  }

  _sessionParams(params) {
    return this.sessionMeta ? Object.assign(params, { _meta: this.sessionMeta }) : params;
  }

  newSession() {
    return this.request('session/new', this._sessionParams({ cwd: this.cwd, mcpServers: [] }));
  }

  loadSession(sessionId) {
    if (!this.canLoad()) return Promise.reject(new AcpError('this agent cannot reopen a session'));
    return this.request('session/load', this._sessionParams({ sessionId, cwd: this.cwd, mcpServers: [] }));
  }

  // Only the sessions of this folder: the agent filters by cwd, and so do we.
  async listSessions(maxPages = 5) {
    if (!this.canList()) return null;
    const found = [];
    let cursor = null;
    for (let page = 0; page < maxPages; page += 1) {
      const result = await this.request('session/list', { cwd: this.cwd, cursor });
      for (const s of (result && result.sessions) || []) {
        if (s && s.cwd && samePath(s.cwd, this.cwd)) {
          found.push({ sessionId: String(s.sessionId), title: s.title || null, updatedAt: s.updatedAt || null });
        }
      }
      cursor = result && result.nextCursor;
      if (!cursor) break;
    }
    return found;
  }

  prompt(sessionId, text) {
    return this.request('session/prompt', { sessionId, prompt: [{ type: 'text', text }] });
  }

  cancel(sessionId) {
    try { this._write({ method: 'session/cancel', params: { sessionId } }); } catch { /* gone */ }
  }

  stop() {
    if (this.child && !this.closed) this.child.kill();
  }
}

function samePath(a, b) {
  const norm = (p) => String(p).replace(/[\\/]+$/, '').replace(/\\/g, '/');
  return process.platform === 'win32' || process.platform === 'darwin'
    ? norm(a).toLowerCase() === norm(b).toLowerCase()
    : norm(a) === norm(b);
}

// A .cmd on Windows (npx.cmd) only starts through the shell; the arguments
// come from the agents registry, never from the renderer. The shell cuts an
// unquoted program at its first space: "C:\\Program Files\\nodejs\\npx.cmd"
// ran as "C:\\Program" on a real Windows PC (2026-09-28), so it is quoted.
function launchSpec(command, platform = process.platform) {
  const [program, ...args] = command;
  const shell = platform === 'win32' && /\.(cmd|bat)$/i.test(program);
  return { program: shell && /\s/.test(program) ? '"' + program + '"' : program, args, shell };
}

module.exports = { AcpClient, AcpError, PROTOCOL_VERSION, samePath, launchSpec };
