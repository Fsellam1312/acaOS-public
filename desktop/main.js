// acaOS Desktop - main process.
// Cockpit over the local AI OS: goals, tasks, vault, logs.
// The skills stay the only writers, with one exception, the feedback that
// feeds a learning pass: the answers to a goal loop case (written by
// scripts/loops.py, never by this file).

const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const fs = require('fs');
const { execFile } = require('child_process');
const yaml = require('js-yaml');
const { AcpClient } = require('./lib/acp');

const ROOT = process.env.ACAOS_ROOT
  // Packaged app: the cockpit is pointed at the acaOS project it serves,
  // with the same variable the Python foundation reads (lib/acaos/paths.py).
  ? path.resolve(process.env.ACAOS_ROOT)
  // Sources: the project sits right above this file.
  : path.join(__dirname, '..');
const P = (...parts) => path.join(ROOT, ...parts);

// The Python interpreter the installer recorded (.acaos/python-path). A GUI
// app on macOS does not see the terminal's PATH, and many Macs have no
// `python` command at all: without this, every read of the cockpit fails.
// Falls back to `python` when the installer has not run.
function pythonCommand() {
  try {
    const recorded = fs.readFileSync(P('.acaos', 'python-path'), 'utf8').trim();
    if (recorded && fs.existsSync(recorded)) return recorded;
  } catch { /* not installed through install.sh / install.ps1 */ }
  return 'python';
}
const PYTHON = pythonCommand();

// ---------------------------------------------------------------- helpers

function readText(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch { return null; }
}

function readJson(file) {
  const raw = readText(file);
  if (raw === null) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

function listDirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch { return []; }
}

function countMarkdown(dir) {
  let n = 0;
  const walk = (d) => {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      if (e.isDirectory()) walk(path.join(d, e.name));
      else if (e.name.endsWith('.md')) n += 1;
    }
  };
  walk(dir);
  return n;
}

// ---------------------------------------------------------------- readers

function readPreferences() {
  const raw = readText(P('config', 'preferences.yaml'));
  if (!raw) return null;
  try { return yaml.load(raw); } catch { return null; }
}

function readObjectives() {
  const raw = readText(P('config', 'objectives.yaml'));
  if (!raw) return null;
  try { return yaml.load(raw); } catch { return null; }
}

// The life spaces: config/spaces.yaml is authoritative (names, slugs,
// natures). No example
// space is written here (foundations D22, 2026-09-27): the template's
// examples live in config/spaces.yaml itself, shown in demo mode until the
// user's onboarding; without a readable file, the list is empty and the
// cockpit says how to create a space.

function readSpaces() {
  const raw = readText(P('config', 'spaces.yaml'));
  let data = null;
  if (raw) { try { data = yaml.load(raw); } catch { data = null; } }
  const spaces = (data && Array.isArray(data.spaces) ? data.spaces : [])
    .filter((s) => s && typeof s.slug === 'string' && s.slug)
    .map((s) => ({
      name: String(s.name || s.slug),
      slug: s.slug,
      nature: s.nature ? String(s.nature) : '',
    }));
  return spaces;
}

// JSON reports written by the Claude routines (scripts/routines_claude.py),
// most recent first. An unreadable file is reported, not ignored: a routine
// that wrote its report badly must be seen.
function readReports(dir, max = 60) {
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().reverse(); } catch { return []; }
  return files.slice(0, max).map((f) => {
    const data = readJson(path.join(dir, f));
    return data && typeof data === 'object'
      ? { ...data, file: path.join(dir, f) }
      : { slot: f.replace(/\.json$/, ''), unreadable: true, file: path.join(dir, f) };
  });
}

function readTasks() {
  const script = P('.claude', 'skills', 'task-manager', 'scripts', 'task_db.py');
  return new Promise((resolve) => {
    execFile(PYTHON, [script, 'list'], { cwd: ROOT }, (err, stdout) => {
      if (err) return resolve({ tasks: [], count: 0, error: String(err.message || err) });
      try { resolve(JSON.parse(stdout)); } catch { resolve({ tasks: [], count: 0, error: 'unreadable output' }); }
    });
  });
}

// Indicators and next actions. The app does not recompute them: it asks for
// the same computation as the command line and the tests. Two interfaces
// counting on their own end up displaying two numbers.
function runPython(script, args) {
  return new Promise((resolve) => {
    execFile(PYTHON, [P(...script), ...args], { cwd: ROOT, maxBuffer: 32 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err && !stdout) return resolve({ error: String(stderr || err.message || err) });
        try { resolve(JSON.parse(stdout)); } catch { resolve({ error: 'unreadable output' }); }
      });
  });
}

function readMonitoring() {
  return runPython(['.claude', 'skills', 'monitoring', 'scripts', 'monitoring.py'], ['snapshot']);
}

function readAutomations() {
  return runPython(['scripts', 'automations.py'], []);
}

// The goal loops (lib/acaos/loops.py): every objective with a family, what
// its loop prepares, its latest cases and their feedback forms. The view
// adapts to whatever each loop.yaml says; nothing here knows a family.
function readLoops() {
  return runPython(['scripts', 'loops.py'], ['cockpit']);
}

// Nothing is irreversible (lib/acaos/snapshots.py): the latest snapshots,
// taken before each session and routine, and what changed since.
function readSnapshots() {
  return runPython(['scripts', 'snapshots.py'], ['list', '--limit', '5']);
}

// The screen of each space (lib/acaos/screen.py): the panels its Overview
// shows first, the standard blocks it hides, and its widgets. All data,
// written by hello-baby and the loops routine: the app code never changes
// per user. A widget is handed to the renderer as a file URL, only when it
// sits under data/<space>/widgets/ of this project.
function readScreens() {
  return runPython(['scripts', 'screen.py'], ['cockpit']).then((result) => {
    if (!result || !result.screens) return { error: (result && (result.message || result.error)) || 'unreadable output' };
    // Real paths on both sides: no link leads out, and a Windows short path
    // (RUNNER~1) compares equal to its long form.
    const real = (p) => { try { return fs.realpathSync.native(p); } catch { return null; } };
    const fold = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
    for (const [space, screen] of Object.entries(result.screens)) {
      const folder = real(P('data', space, 'widgets'));
      screen.widgets = (Array.isArray(screen.widgets) ? screen.widgets : []).map((w) => {
        const index = real(String(w.index || ''));
        const inside = Boolean(folder && index) && fold(index).startsWith(fold(folder) + path.sep);
        return { name: w.name, data: w.data, error: inside ? w.error : 'outside the widgets folder',
                 url: inside ? pathToFileURL(index).href : null };
      });
    }
    return result.screens;
  });
}

// Answers to a loop case, written by scripts/loops.py itself (the same
// command as in chat): it resolves the case, refuses a field the case's form
// does not ask, and hands the case back to the next learning pass. Checked
// here first: a case id is a folder name, a key a snake_case word.
const CASE_ID = /^[A-Za-z0-9][A-Za-z0-9-]{0,119}$/;
const ANSWER_KEY = /^[a-z][a-z0-9_]{0,39}$/;
const MAX_ANSWER = 20000;

function writeLoopFeedback(caseId, answers) {
  if (typeof caseId !== 'string' || !CASE_ID.test(caseId)) {
    return Promise.resolve({ error: 'invalid case' });
  }
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
    return Promise.resolve({ error: 'invalid values' });
  }
  const entries = Object.entries(answers);
  if (!entries.length || entries.length > 30) return Promise.resolve({ error: 'invalid values' });
  const args = ['feedback', caseId];
  for (const [key, value] of entries) {
    if (!ANSWER_KEY.test(key) || typeof value !== 'string' || value.length > MAX_ANSWER) {
      return Promise.resolve({ error: 'field ' + String(key).slice(0, 40) + ' invalid or too long' });
    }
    // One argument per answer, no shell: `--set=key=value` keeps a value
    // starting with a dash from being read as an option.
    args.push('--set=' + key + '=' + value.replace(/\r\n/g, '\n'));
  }
  return runPython(['scripts', 'loops.py'], args).then((result) => (
    result && result.status === 'success'
      ? { ok: true, answers: result.answers }
      : { error: (result && (result.message || result.error)) || 'write impossible' }));
}

// Collects every note under a directory with the metadata the map needs.
function collectNotes(dir, cat) {
  const out = [];
  const walk = (d) => {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const full = path.join(d, e.name);
      if (e.isDirectory()) { walk(full); continue; }
      if (!e.name.endsWith('.md')) continue;
      let st;
      try { st = fs.statSync(full); } catch { continue; }
      out.push({
        name: e.name.replace(/\.md$/, ''),
        cat,
        path: full,
        size: st.size,
        modified: st.mtime.toISOString().slice(0, 10),
        mtime: st.mtimeMs,
      });
    }
  };
  walk(dir);
  return out;
}

function readVault(spaces) {
  const base = P('acaBrain');
  const identities = {};
  let total = 0;
  for (const space of spaces) {
    const id = space.slug;
    const dir = path.join(base, id);
    const zones = listDirs(dir).map((cat) => {
      const catDir = path.join(dir, cat);
      const notes = collectNotes(catDir, cat);
      return {
        name: cat,
        notes: notes.length,
        bytes: notes.reduce((n, x) => n + x.size, 0),
        path: catDir,
        subFolders: listDirs(catDir).map((sd) => ({
          name: sd,
          notes: countMarkdown(path.join(catDir, sd)),
        })).sort((a, b) => b.notes - a.notes),
      };
    }).sort((a, b) => b.notes - a.notes);

    const all = collectNotes(dir, id);
    total += all.length;
    identities[id] = {
      zones,
      notes: all.length,
      // Freshest first: these are the "drops" shown on the map.
      recent: all.slice().sort((a, b) => b.mtime - a.mtime).slice(0, 12)
        .map((n) => ({ name: n.name, cat: n.cat, modified: n.modified, path: n.path })),
      // Ordered for the pixel grid: grouped by zone, so colors form blocks.
      grid: all.sort((a, b) => a.cat.localeCompare(b.cat) || a.name.localeCompare(b.name))
        .map((n) => ({ name: n.name, cat: n.cat, size: n.size })),
    };
  }
  return { root: base, total, identities };
}

function readLogs() {
  const dir = P('memory', 'logs');
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort().reverse(); } catch {}
  const latest = files.slice(0, 5).map((f) => ({
    name: f.replace('.md', ''),
    content: readText(path.join(dir, f)) || '',
  }));
  return {
    days: files.length,
    dates: files.map((f) => f.replace('.md', '')),
    latest,
  };
}

function readSkills() {
  const base = P('.claude', 'skills');
  return listDirs(base).map((name) => {
    const raw = readText(path.join(base, name, 'SKILL.md')) || '';
    const desc = (raw.match(/^description:\s*(.+)$/m) || [])[1] || '';
    const invocable = /^user-invocable:\s*true/m.test(raw);
    return { name, description: desc.trim(), invocable };
  }).filter((s) => s.invocable);
}

// ---------------------------------------------------------------- ipc security
//
// IPC boundary: the renderer has no Node, but a poorly guarded
// `ipcMain.handle` channel stays a remote shell.openPath/openExternal for
// whoever sends it a message (devtools, a compromised dependency). Every
// handler therefore checks the sender, then the shape and the destination of
// its argument, in the main process - never only on the renderer side.

let mainWindow = null;

// `event.senderFrame` is set by Electron itself for every call that actually
// arrived through IPC: a renderer can neither omit it nor forge it. Its
// absence can therefore only mean a direct call from the main process (our
// own out-of-IPC tests); an IPC call with a frame that does not match the
// application window is refused.
function isTrustedSender(event) {
  if (!event || !event.senderFrame) return true;
  return !!mainWindow && event.senderFrame === mainWindow.webContents.mainFrame;
}

// 2026-11-29 : Fichiers, Document et Navigateur, repris de l'appli 1.2.2.
// Écriture limitée aux dossiers de l'utilisateur (acaBrain, context, config,
// memory), navigateur HTTPS seul, isolé dans sa propre partition.
const worktable = require('./lib/worktable').install({
  ipcMain, trusted: isTrustedSender, getWindow: () => mainWindow, root: ROOT,
  electron: require('electron'),
  language: () => ((readPreferences() || {}).language || 'en'),
});
const explorer = require('./lib/explorer.cjs').createExplorer(ROOT);
ipcMain.handle('explorer-tree', (event, options) => {
  if (!isTrustedSender(event)) return { children: [], error: 'unauthorized-sender' };
  return explorer.tree(options);
});
ipcMain.handle('explorer-reveal', (event, rel) => {
  if (!isTrustedSender(event)) return 'unauthorized sender';
  try { shell.showItemInFolder(explorer.target(rel || '').full); return true; }
  catch { return 'path refused: unavailable or outside permitted scope'; }
});
ipcMain.handle('explorer-copy-path', (event, rel) => {
  if (!isTrustedSender(event)) return 'unauthorized sender';
  try { require('electron').clipboard.writeText(explorer.target(rel || '').full); return true; }
  catch { return 'path refused: unavailable or outside permitted scope'; }
});

const ALLOWED_EXTERNAL_PROTOCOLS = new Set(['https:', 'http:']);

function allowedExternalUrl(value) {
  if (typeof value !== 'string' || !value) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (!ALLOWED_EXTERNAL_PROTOCOLS.has(url.protocol)) return null;
  return url.href;
}

// The opened paths all come from data built by this process (vault, to-send,
// logs), under ROOT. A path outside ROOT is never a catalogued resource: it
// is refused rather than followed.
function allowedLocalPath(value) {
  if (typeof value !== 'string' || !value) return null;
  const resolved = path.resolve(ROOT, value);
  if (resolved !== ROOT && !resolved.startsWith(ROOT + path.sep)) return null;
  return resolved;
}

// memory/notes.md: what the user keeps at hand. The cockpit reads it and
// never writes it (docs/SOURCES-OF-TRUTH.md, section 5): the notes are
// written in the editor. We hand back the structure already split so the
// display does not have to parse markdown on its side.
function noteTitleAndDetail(text) {
  const withoutBold = (x) => x.replace(/\*\*/g, '').trim();
  const bold = text.match(/^\*\*(.+?)\*\*\s*(.*)$/);
  if (bold) return { title: withoutBold(bold[1]).replace(/[.:]$/, ''), detail: withoutBold(bold[2]) };
  const dot = text.indexOf('. ');
  if (dot > 0) return { title: withoutBold(text.slice(0, dot)), detail: withoutBold(text.slice(dot + 2)) };
  return { title: withoutBold(text), detail: '' };
}

// The bullets of the file are wrapped around 75 characters, so they must be
// re-joined. Definitely not by length: re-joining a line onto the
// previous one as soon as it exceeds 60 characters swallows the dash
// of the next bullet and melts a whole group into one note. The bullet
// decides first, the re-joining second.
function notesFromBlock(block) {
  const notes = [];
  for (const line of block.split('\n')) {
    const bullet = line.match(/^\s*-\s+(.+)$/);
    if (bullet) notes.push(bullet[1].trim());
    else if (notes.length && line.trim() && !line.startsWith('#')) {
      notes[notes.length - 1] += ' ' + line.trim();
    }
  }
  return notes.map(noteTitleAndDetail);
}

function readNotes() {
  const text = readText(P('memory', 'notes.md'));
  if (text === null) return null;
  const groups = [];
  let current = null;
  for (const line of text.split(/\r?\n/)) {
    const title = line.match(/^###\s+(.+)$/);
    if (title) { current = { title: title[1].trim(), lines: [] }; groups.push(current); }
    else if (current) current.lines.push(line);
  }
  const rendered = groups
    .map((g) => ({ title: g.title, notes: notesFromBlock(g.lines.join('\n')) }))
    .filter((g) => g.notes.length);
  return { groups: rendered, total: rendered.reduce((n, g) => n + g.notes.length, 0) };
}

// ---------------------------------------------------------------- ipc

ipcMain.handle('snapshot', async (event) => {
  if (!isTrustedSender(event)) return { error: 'unauthorized sender' };
  const [monitoring, automations, tasks, loops, screens, undo] = await Promise.all([
    readMonitoring(), readAutomations(), readTasks(), readLoops(), readScreens(), readSnapshots(),
  ]);
  const spaces = readSpaces();
  const prefs = readPreferences();
  return {
    generated: new Date().toISOString(),
    root: ROOT,
    language: (prefs && prefs.language) || 'en',
    // The life spaces, from config/spaces.yaml. The renderer builds its
    // switcher and shortcuts from this list; it
    // falls back to the example spaces when absent (test fixtures).
    spaces,
    // `objectives` stays the raw file (titles, descriptions); `measures`
    // carries the computed values, with their target status.
    objectives: readObjectives(),
    measures: monitoring && monitoring.objectives ? monitoring.objectives : null,
    actions: monitoring && monitoring.actions ? monitoring.actions : null,
    monitoringError: monitoring && monitoring.error ? monitoring.error : null,
    audits: readReports(P('data', 'audits')),
    tasks,
    // Demo mode until onboarding (lib/acaos/model.py onboarded()); unknown
    // when the read failed, and then no demo banner is shown.
    onboarded: loops && typeof loops.onboarded === 'boolean' ? loops.onboarded : null,
    // The goal loops and their cases; `loopsError` when the read failed.
    loops: loops && Array.isArray(loops.loops) ? loops.loops : null,
    loopsError: loops && loops.error ? loops.error : null,
    // Each space's screen and widgets; `screensError` when the read failed.
    screens: screens && !screens.error ? screens : null,
    screensError: screens && screens.error ? screens.error : null,
    // The undo points; empty when no snapshot was taken yet.
    snapshots: undo && Array.isArray(undo.snapshots) ? undo.snapshots : [],
    automations: automations && automations.automations
      ? automations.automations : null,
    vault: readVault(spaces),
    logs: readLogs(),
    skills: readSkills(),
    memory: readText(P('memory', 'MEMORY.md')),
    notes: readNotes(),
  };
});

// The answers to a goal loop case: the renderer passes the case id and the
// answers, never a path; scripts/loops.py resolves and validates.
ipcMain.handle('write-loop-feedback', (event, caseId, answers) => {
  if (!isTrustedSender(event)) return { error: 'unauthorized sender' };
  return writeLoopFeedback(caseId, answers);
});

// Undo back to a snapshot. The renderer passes an id, never a path; the id
// shape is checked here, scripts/snapshots.py checks it exists. An undo takes
// its own snapshot first, so it can be undone too.
const SNAPSHOT_ID = /^\d{8}-\d{6}-\d{3}$/;
ipcMain.handle('undo-snapshot', async (event, id) => {
  if (!isTrustedSender(event)) return { error: 'unauthorized sender' };
  if (typeof id !== 'string' || !SNAPSHOT_ID.test(id)) return { error: 'not a snapshot id' };
  const result = await runPython(['scripts', 'snapshots.py'], ['undo', id]);
  if (result && (result.status === 'success' || result.status === 'not_run')) return { ok: true, ...result };
  return { error: (result && (result.message || result.error)) || 'undo failed' };
});

ipcMain.handle('open-external', (event, url) => {
  if (!isTrustedSender(event)) return 'unauthorized sender';
  const target = allowedExternalUrl(url);
  if (!target) return 'link refused: protocol not allowed or invalid url';
  return shell.openExternal(target);
});

ipcMain.handle('open-path', (event, p) => {
  if (!isTrustedSender(event)) return 'unauthorized sender';
  const target = allowedLocalPath(p);
  if (!target) return 'path refused: outside the project';
  return shell.openPath(target);
});

// ---------------------------------------------------------------- chat
// The chat of the cockpit (foundations D15, W7): the user's coding agent,
// reached over ACP (desktop/lib/acp.js). Which command starts which agent is
// read from lib/acaos/agents.py (`scripts/agents.py chat`), never written
// here; the renderer only ever passes an agent name, a session id, a text or
// a permission choice. One agent process at a time, started on demand.

const AGENT_NAME = /^[a-z][a-z0-9-]{0,40}$/;
const SESSION_ID = /^[A-Za-z0-9._:-]{1,200}$/;
const MAX_PROMPT = 100000;
const STATUS_STATES = ['thinking', 'reading', 'searching', 'editing', 'running', 'fetching', 'waiting'];

const chat = { name: null, client: null, ready: null, registry: null, fresh: new Set(),
  permissions: new Map(), nextPermission: 1, nextIncident: 1 };

function chatEmit(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('chat-event', payload);
}

// The status lines in the user's own words and slang (context/status-lines.yaml,
// written by hello-baby): a few lines per state, picked at random by the
// renderer. Absent before onboarding: the renderer's neutral lines apply.
function readStatusLines() {
  const raw = readText(P('context', 'status-lines.yaml'));
  if (!raw) return null;
  let data;
  try { data = yaml.load(raw); } catch { return null; }
  if (!data || typeof data !== 'object') return null;
  const lines = {};
  for (const state of STATUS_STATES) {
    const list = Array.isArray(data[state]) ? data[state] : (typeof data[state] === 'string' ? [data[state]] : []);
    const kept = list.filter((l) => typeof l === 'string' && l.trim()).map((l) => l.trim().slice(0, 120)).slice(0, 12);
    if (kept.length) lines[state] = kept;
  }
  return Object.keys(lines).length ? lines : null;
}

// What the agent is told about the cockpit (config/prompts/cockpit-chat.md),
// appended to its system prompt where the agent supports it.
function cockpitContext() {
  const text = readText(P('config', 'prompts', 'cockpit-chat.md'));
  return text && text.trim() ? { systemPrompt: { append: text.replace(/\r\n/g, '\n').trim() } } : null;
}

async function chatRegistry() {
  const result = await runPython(['scripts', 'agents.py'], ['chat']);
  if (result && Array.isArray(result.agents)) chat.registry = result;
  return result;
}

// (b) of 20:27 (JOURNAL.md:5280): each request cancelled here is said to the
// page, whose card would otherwise stay open.
function settlePermissions() {
  for (const [requestId, pending] of chat.permissions) {
    pending.resolve({ outcome: 'cancelled' });
    chatEmit({ type: 'permission-cancelled', requestId });
  }
  chat.permissions.clear();
}

function askPermission(params) {
  const requestId = chat.nextPermission++;
  const toolCall = params.toolCall || {};
  // P1-69: an allow_always choice would let the agent stop asking, outside
  // the cockpit. One yes per action: it never reaches the page.
  const options = (Array.isArray(params.options) ? params.options : [])
    .filter((o) => o && String(o.kind || '') !== 'allow_always').slice(0, 8).map((o) => ({
      optionId: String(o.optionId), name: String(o.name || o.optionId), kind: String(o.kind || '') }));
  chatEmit({
    type: 'permission', requestId, sessionId: String(params.sessionId || ''),
    toolCall: { title: String(toolCall.title || ''), kind: String(toolCall.kind || 'other') },
    options,
  });
  // P2-186: the ids the page was sent are the only answers accepted.
  return new Promise((resolve) => chat.permissions.set(requestId,
    { resolve, optionIds: options.map((o) => o.optionId) }));
}

async function chatClient(name) {
  if (chat.client && chat.name === name && !chat.client.closed) return chat.ready;
  if (chat.client) { settlePermissions(); chat.client.stop(); }
  const registry = chat.registry || await chatRegistry();
  const entry = registry && Array.isArray(registry.agents) ? registry.agents.find((a) => a.name === name) : null;
  if (!entry) throw new Error('unknown agent');
  if (!entry.command || !entry.launcher) throw new Error(entry.why || 'this agent has no chat in the cockpit');
  const client = new AcpClient({
    command: [entry.launcher, ...entry.command.slice(1)], cwd: ROOT,
    // The agent must know it talks inside the cockpit, not in a terminal (a
    // user test, 2026-09-28: the welcome told them to go and open the
    // cockpit they were in). What it is told lives in one file.
    env: Object.assign({}, process.env, { ACAOS_SURFACE: 'cockpit' }),
    sessionMeta: cockpitContext(),
    onUpdate: (params) => chatEmit({ type: 'update', sessionId: String(params.sessionId || ''), update: params.update }),
    onPermission: askPermission,
    onExit: (info) => { settlePermissions(); chatEmit({ type: 'exit', agent: name, error: info.error }); },
  });
  chat.client = client;
  chat.name = name;
  client.start();
  chat.ready = client.initialize(typeof app.getVersion === 'function' ? app.getVersion() : '0').then(() => client);
  // (b) of 20:27: an agent that fails to start is said on chat-event too. The
  // incidentId is also in the handler's answer (chatError): the page shows
  // the failure once.
  chat.ready.catch((err) => {
    const incidentId = 'agent-' + chat.nextIncident++;
    if (err && typeof err === 'object') err.incidentId = incidentId;
    chatEmit({ type: 'failure', sessionId: null, agent: name, code: 'initialize',
      message: String((err && err.message) || err).slice(0, 600), incidentId });
  });
  return chat.ready;
}

function chatError(err) {
  const answer = { error: String((err && err.message) || err).slice(0, 600) };
  if (err && typeof err.incidentId === 'string') answer.incidentId = err.incidentId;
  return answer;
}

// The tour's feedback moment (foundations D23): scripts/asks.py decides
// whether to ask and records the answer; the cockpit never writes data/.
ipcMain.handle('tour-feedback', async (event, answer) => {
  if (!isTrustedSender(event)) return { error: 'unauthorized sender' };
  if (answer === undefined) {
    const due = await runPython(['scripts', 'asks.py'], ['feedback-due', 'tour']);
    return { ask: !!(due && due.ask) };
  }
  const args = ['feedback', 'tour'];
  if (answer === null) args.push('--skipped');
  else if (typeof answer === 'string' && answer.trim() && answer.length <= 4000) args.push('--answer=' + answer.replace(/\r\n/g, '\n'));
  else return { error: 'invalid answer' };
  const result = await runPython(['scripts', 'asks.py'], args);
  return result && result.status === 'success' ? { ok: true } : { error: (result && (result.message || result.error)) || 'not recorded' };
});

ipcMain.handle('chat-agents', async (event) => {
  if (!isTrustedSender(event)) return { error: 'unauthorized sender' };
  const registry = await chatRegistry();
  if (!registry || !Array.isArray(registry.agents)) return { error: (registry && registry.error) || 'agents unreadable' };
  return {
    selected: registry.selected,
    agents: registry.agents.map((a) => ({ name: a.name, label: a.label, available: !!(a.command && a.launcher), why: a.why || null })),
    statusLines: readStatusLines(),
  };
});

ipcMain.handle('chat-sessions', async (event, name) => {
  if (!isTrustedSender(event)) return { error: 'unauthorized sender' };
  if (typeof name !== 'string' || !AGENT_NAME.test(name)) return { error: 'invalid agent' };
  try {
    const client = await chatClient(name);
    const sessions = await client.listSessions();
    return { sessions: sessions || [], canList: client.canList(), canLoad: client.canLoad() };
  } catch (err) { return chatError(err); }
});

ipcMain.handle('chat-open', async (event, name, sessionId) => {
  if (!isTrustedSender(event)) return { error: 'unauthorized sender' };
  if (typeof name !== 'string' || !AGENT_NAME.test(name)) return { error: 'invalid agent' };
  if (sessionId !== null && (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId))) return { error: 'invalid session' };
  try {
    const client = await chatClient(name);
    if (sessionId) { await client.loadSession(sessionId); return { sessionId, loaded: true }; }
    const created = await client.newSession();
    const id = String(created && created.sessionId);
    chat.fresh.add(id);
    return { sessionId: id, loaded: false };
  } catch (err) { return chatError(err); }
});

ipcMain.handle('chat-send', async (event, sessionId, text) => {
  if (!isTrustedSender(event)) return { error: 'unauthorized sender' };
  if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) return { error: 'invalid session' };
  if (typeof text !== 'string' || !text.trim() || text.length > MAX_PROMPT) return { error: 'invalid message' };
  if (!chat.client || chat.client.closed) return { error: 'no agent running' };
  // Nothing is irreversible (D11): a new chat starts after its snapshot, or not at all.
  if (chat.fresh.has(sessionId)) {
    const snap = await runPython(['scripts', 'snapshots.py'], ['take', '--label', 'cockpit chat', '--source', 'cockpit']);
    if (!snap || snap.status !== 'success') return { error: 'no snapshot, nothing sent: ' + ((snap && (snap.message || snap.error)) || 'unknown') };
    chat.fresh.delete(sessionId);
  }
  try {
    const result = await chat.client.prompt(sessionId, text.replace(/\r\n/g, '\n'));
    return { stopReason: result && result.stopReason };
  } catch (err) { return chatError(err); }
});

ipcMain.handle('chat-cancel', (event, sessionId) => {
  if (!isTrustedSender(event)) return { error: 'unauthorized sender' };
  if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) return { error: 'invalid session' };
  settlePermissions();
  if (chat.client) chat.client.cancel(sessionId);
  return { ok: true };
});

ipcMain.handle('chat-permission', (event, requestId, optionId) => {
  if (!isTrustedSender(event)) return { error: 'unauthorized sender' };
  const pending = chat.permissions.get(requestId);
  if (!pending) return { error: 'no such request' };
  if (typeof optionId === 'string' && !pending.optionIds.includes(optionId)) return { error: 'invalid option' };
  chat.permissions.delete(requestId);
  pending.resolve(typeof optionId === 'string' ? { outcome: 'selected', optionId } : { outcome: 'cancelled' });
  return { ok: true };
});

// ---------------------------------------------------------------- window

// The start page (D38, P1-72): one configuration key, acaos.pageDeDemarrage
// of package.json. Only the two pages of the install load; anything else
// falls back to the V1 page.
const START_PAGES = ['src/index.html', 'src/fennec/index.html'];
function startPage() {
  const wanted = (require('./package.json').acaos || {}).pageDeDemarrage;
  return START_PAGES.includes(wanted) ? wanted : START_PAGES[0];
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    backgroundColor: '#170d14',
    title: 'acaOS',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  worktable.attachWindow(win);
  require('./brain/host/brain-ipc.js').install({ ipcMain, win, vault: P('acaBrain'), trusted: isTrustedSender }); // [BRAIN] lecture seule
  win.loadFile(path.join(__dirname, ...startPage().split('/')));

  // Local cockpit, one single page: no navigation nor secondary window is a
  // need of the application. An external link goes through
  // shell.openExternal (see open-external above), never through a new
  // Electron window or a navigation of that window.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) event.preventDefault();
  });

  mainWindow = win;
  win.on('closed', () => { mainWindow = null; });
}

// One cockpit per acaOS folder (a user test, 2026-09-28): a second launch
// opened a second window with a fresh chat, in the language of the moment,
// in the middle of the welcome. The lock is keyed on the profile, so the
// profile (the renderer's localStorage: tour seen, open tab...) is made per
// folder first: two copies of acaOS side by side stay two independent
// cockpits, and one copy's state never leaks into the other.
let primary = true;
if (typeof app.requestSingleInstanceLock === 'function') {
  const folder = process.platform === 'win32' || process.platform === 'darwin' ? ROOT.toLowerCase() : ROOT;
  const key = require('crypto').createHash('sha256').update(folder).digest('hex').slice(0, 16);
  app.setPath('userData', path.join(app.getPath('userData'), 'cockpit-' + key));
  primary = app.requestSingleInstanceLock();
  if (!primary) app.quit();
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
}

// 2026-11-29: the fennec's thinking animation is part of the app. With
// Windows "animation effects" off, Chromium reported reduced motion and
// the mascot SVGs froze. The user asked for it to move: this applies to
// acaOS only, Windows keeps its own setting.
app.commandLine.appendSwitch('force-prefers-no-reduced-motion');

app.whenReady().then(() => {
  if (!primary) return;
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (chat.client) chat.client.stop();
  if (process.platform !== 'darwin') app.quit();
});
