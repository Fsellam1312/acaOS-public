// acaOS renderer - the chat and the left menu (foundations D15, W7).
// Loaded after renderer.js: it reads the same globals (S, t, fmt, esc, $,
// navigate, showHome, toast). The user talks to their own coding agent,
// reached by the main process over ACP (main.js, desktop/lib/acp.js); this
// file only draws what the agent streams and sends back text and choices.
//
// What the user never sees: a raw terminal. A tool call is one status line
// in their own words (context/status-lines.yaml, written by hello-baby); the
// agent's raw title sits behind "details" for whoever asks.

const CHAT_STATES = ['thinking', 'reading', 'searching', 'editing', 'running', 'fetching', 'waiting'];
const PERMISSION_KINDS = ['execute', 'edit', 'delete', 'move', 'read', 'fetch'];
const PERMISSION_OPTIONS = ['allow_once', 'allow_always', 'reject_once', 'reject_always'];
const optionLabel = (o) => (PERMISSION_OPTIONS.includes(o.kind) ? t('chat.option.' + o.kind) : o.name);
const TOOL_STATE = { read: 'reading', search: 'searching', edit: 'editing', delete: 'editing', move: 'editing', execute: 'running', fetch: 'fetching', think: 'thinking' };
const CHAT = {
  agents: [], selected: null, statusLines: null, ready: false,
  sessionId: null, messages: [], running: false, state: null, statusText: '',
  sessions: [], sessionsState: 'idle', sessionsNote: '', drawerOpen: false,
};
let chatFrame = 0;

// The aca "A": a nod to the circled A, tamer, all aubergine.
function acaLogo(size = 28, extra = '') {
  return '<svg class="aca-logo ' + extra + '" width="' + size + '" height="' + size + '" viewBox="0 0 32 32" aria-hidden="true" focusable="false">'
    + '<circle cx="16" cy="16" r="13.2" fill="var(--logo-ring-fill)" stroke="var(--logo-ring)" stroke-width="2.2"/>'
    + '<path d="M16 3.6 L7.2 27.2 M16 3.6 L24.8 27.2" fill="none" stroke="var(--logo-a)" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round"/>'
    + '<path d="M8.4 19.6 H23.6" stroke="var(--logo-a)" stroke-width="2.6" stroke-linecap="round"/></svg>';
}

function chatAgent() { return CHAT.agents.find((a) => a.name === CHAT.selected) || null; }

// The line shown while the agent works: the user's own words for this state,
// one picked at random when the state changes, never on every frame.
function statusLine(state) {
  const own = CHAT.statusLines && CHAT.statusLines[state];
  if (own && own.length) return own[Math.floor(Math.random() * own.length)];
  return t('chat.status.' + state);
}
function setChatState(state) {
  if (state === CHAT.state) return;
  CHAT.state = state;
  CHAT.statusText = state ? statusLine(state) : '';
}

// ------------------------------------------------------------------ render

function greeting() {
  const hour = new Date().getHours();
  return t(hour < 5 || hour >= 18 ? 'chat.evening' : hour < 12 ? 'chat.morning' : 'chat.afternoon');
}
function chatEmpty() {
  const agent = chatAgent();
  if (CHAT.ready && (!agent || !agent.available)) {
    return '<div class="chat-empty">' + acaLogo(44, 'is-still') + '<h1>' + esc(t('chat.unavailableTitle')) + '</h1>'
      + '<p>' + esc(agent ? (agent.why || t('chat.unavailable')) : t('chat.noAgent')) + '</p>'
      + '<button type="button" class="chat-chip" data-path="' + esc(S ? S.root + '/docs/COMPATIBILITY.md' : '') + '">' + esc(t('chat.compat')) + '</button></div>';
  }
  const chips = S && S.onboarded === false
    ? [['hello baby', t('chat.helloBaby')]]
    : [[t('chat.suggest1'), t('chat.suggest1')], [t('chat.suggest2'), t('chat.suggest2')], [t('chat.suggest3'), t('chat.suggest3')]];
  return '<div class="chat-empty">' + acaLogo(44) + '<h1>' + esc(greeting()) + '</h1>'
    + '<p>' + esc(S && S.onboarded === false ? t('chat.firstTime') : t('chat.greetingSub')) + '</p>'
    + '<div class="chat-chips">' + chips.map(([prompt, label]) => '<button type="button" class="chat-chip" data-chat-prompt="' + esc(prompt) + '">' + esc(label) + '</button>').join('') + '</div></div>';
}
// A message that ends on lettered options, one per line ("A) ...", "B) ..."),
// asks a question with likely answers (context/os-voice.md): the options
// become buttons, plus Other to type freely. Only on the last message of a
// finished turn; once answered, the options read as the text they were.
const CHOICE_LINE = /^\s*(?:[-*]\s+)?(?:\*\*)?([A-Z])[).](?:\*\*)?\s+(.+?)\s*$/;
function choicesOf(text) {
  const lines = String(text || '').replace(/\s+$/, '').split('\n');
  const choices = [];
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const match = CHOICE_LINE.exec(lines[i]);
    if (!match) break;
    choices.unshift({ letter: match[1], label: match[2].replace(/\*\*|__|`/g, ''), line: i });
  }
  if (choices.length < 2 || choices.some((c, n) => c.letter !== String.fromCharCode(65 + n))) return null;
  return { body: lines.slice(0, choices[0].line).join('\n'), choices };
}
// The agent asks for the cockpit tour with the line [acaos:tour] alone
// (config/prompts/cockpit-chat.md): never shown as text, it becomes a button
// on the last message of a finished turn, in place of lettered options.
const TOUR_MARK = /^[ \t]*\[acaos:tour\][ \t]*$/gm;
function chatMessage(m, last) {
  if (m.role === 'user') return '<div class="msg msg-user"><div class="bubble">' + esc(m.text).replace(/\n/g, '<br>') + '</div></div>';
  if (m.role === 'agent') {
    const text = String(m.text || '');
    const tour = text.search(TOUR_MARK) >= 0;
    // A marker still streaming in ("[acaos:to") is not shown either.
    const shown = text.replace(TOUR_MARK, '').replace(/\n?[ \t]*\[acaos:[a-z]*\]?[ \t]*$/, '').replace(/\s+$/, '');
    const asked = last && !tour ? choicesOf(shown) : null;
    return '<div class="msg msg-agent">' + acaLogo(22, 'is-still') + '<div class="msg-body">' + markdown(asked ? asked.body : shown)
      + (asked ? '<div class="chat-chips chat-choices" role="group" aria-label="' + esc(t('chat.choices')) + '">'
        + asked.choices.map((c) => '<button type="button" class="chat-chip" data-chat-prompt="' + esc(c.letter + ') ' + c.label) + '"><b>' + c.letter + '</b> ' + esc(c.label) + '</button>').join('')
        + '<button type="button" class="chat-chip is-other" data-chat-other>' + esc(t('chat.other')) + '</button></div>' : '')
      + (last && tour ? '<div class="chat-chips chat-choices"><button type="button" class="chat-chip is-primary" data-chat-tour>' + esc(t('tour.start')) + '</button></div>' : '')
      + '</div></div>';
  }
  if (m.role === 'tool') {
    // A step that went well is already said by the status line: only a
    // failure stays in the thread, its raw detail behind a click.
    if (m.status !== 'failed') return '';
    return '<details class="msg msg-tool is-failed"><summary><span class="tool-mark" aria-hidden="true">!</span>'
      + esc(m.line) + '</summary><p class="tool-detail"><small>' + esc(t('chat.details')) + '</small> ' + esc(m.title) + '</p></details>';
  }
  if (m.role === 'permission') {
    // What a non-technical user can decide on: what acaOS wants to do, in
    // words, the same buttons every time; the raw command waits behind a click.
    const title = t('chat.permission.' + (PERMISSION_KINDS.includes(m.kind) ? m.kind : 'other'));
    const options = PERMISSION_OPTIONS.map((kind) => m.options.find((o) => o.kind === kind)).filter(Boolean);
    return '<div class="msg msg-permission" role="group" aria-label="' + esc(title) + '"><p class="permission-title">' + esc(title) + '</p>'
      + (m.title ? '<details class="permission-what"><summary>' + esc(t('chat.permissionDetail')) + '</summary><code>' + esc(m.title) + '</code></details>' : '')
      + (m.answered != null
        ? '<p class="meta">' + esc(fmt('chat.permissionAnswered', { choice: m.answered })) + '</p>'
        : '<div class="permission-options">' + (options.length ? options : m.options).map((o) => '<button type="button" class="chat-chip' + (o.kind === 'allow_once' ? ' is-primary' : /^reject/.test(o.kind) ? ' is-quiet' : '') + '" data-permission="' + m.requestId + '" data-option="' + esc(o.optionId) + '">' + esc(optionLabel(o)) + '</button>').join('') + '</div>')
      + '</div>';
  }
  return '<p class="msg msg-notice">' + esc(m.text) + '</p>';
}
function renderChat() {
  chatFrame = 0;
  const log = $('#chat-log');
  if (!log) return;
  const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  log.innerHTML = '<div class="chat-column">' + (CHAT.messages.length ? CHAT.messages.map((m, i) => chatMessage(m, !CHAT.running && i === CHAT.messages.length - 1)).join('') : chatEmpty())
    + (CHAT.running ? '<p class="chat-status" role="status"><span class="status-pulse" aria-hidden="true"></span>' + esc(CHAT.statusText || statusLine('thinking')) + '</p>' : '') + '</div>';
  if (stick) log.scrollTop = log.scrollHeight;
  const agent = chatAgent();
  const usable = !!(agent && agent.available);
  $('#chat-input').disabled = !usable;
  $('#chat-send').hidden = CHAT.running;
  $('#chat-stop').hidden = !CHAT.running;
  $('#chat-send').disabled = !usable;
  const picker = $('#chat-agent');
  const options = CHAT.agents.map((a) => '<option value="' + esc(a.name) + '"' + (a.name === CHAT.selected ? ' selected' : '') + '>'
    + esc(a.label) + (a.available ? '' : ' · ' + t('chat.notAvailable')) + '</option>').join('');
  if (picker.dataset.options !== options) { picker.innerHTML = options; picker.dataset.options = options; }
  $('#chat-title').textContent = CHAT.sessionTitle || t('chat.newTitle');
}
// A timer, not requestAnimationFrame: frames stop while the window has no
// compositor (hidden, minimized), and the chunks must still land.
function scheduleChat() {
  if (!chatFrame) chatFrame = setTimeout(renderChat, 16);
}

// ------------------------------------------------------------------ agent events

function lastOf(role) {
  const m = CHAT.messages[CHAT.messages.length - 1];
  return m && m.role === role ? m : null;
}
function chunkText(update) {
  const content = update && update.content;
  return content && content.type === 'text' ? String(content.text || '') : '';
}
function onChatUpdate(update) {
  if (!update || typeof update !== 'object') return;
  const kind = update.sessionUpdate;
  if (kind === 'agent_message_chunk') {
    const text = chunkText(update);
    const last = lastOf('agent');
    if (last) last.text += text; else CHAT.messages.push({ role: 'agent', text });
    setChatState(null);
  } else if (kind === 'user_message_chunk') {
    const text = chunkText(update);
    const last = lastOf('user');
    if (last && CHAT.replaying) last.text += text; else CHAT.messages.push({ role: 'user', text });
    if (!CHAT.sessionTitle) CHAT.sessionTitle = clip(text, 60);
  } else if (kind === 'agent_thought_chunk') {
    setChatState('thinking');
  } else if (kind === 'tool_call') {
    const state = TOOL_STATE[update.kind] || 'running';
    CHAT.messages.push({ role: 'tool', id: String(update.toolCallId || ''), title: String(update.title || ''), status: update.status || 'pending', line: statusLine(state) });
    setChatState(state);
  } else if (kind === 'tool_call_update') {
    const tool = CHAT.messages.find((m) => m.role === 'tool' && m.id === String(update.toolCallId || ''));
    if (tool) {
      if (update.status) tool.status = update.status;
      if (update.title) tool.title = String(update.title);
    }
  } else if (kind === 'session_info_update' && update.title) {
    CHAT.sessionTitle = clip(update.title, 60);
  }
  scheduleChat();
}
function onChatEvent(payload) {
  if (!payload || typeof payload !== 'object') return;
  if (payload.type === 'update') {
    if (payload.sessionId === CHAT.sessionId) onChatUpdate(payload.update);
  } else if (payload.type === 'permission') {
    if (payload.sessionId && payload.sessionId !== CHAT.sessionId) return;
    CHAT.messages.push({ role: 'permission', requestId: Number(payload.requestId), title: payload.toolCall ? payload.toolCall.title : '', kind: payload.toolCall ? String(payload.toolCall.kind || '') : '', options: list(payload.options), answered: null });
    setChatState('waiting');
    scheduleChat();
  } else if (payload.type === 'exit') {
    if (CHAT.running || CHAT.sessionId) CHAT.messages.push({ role: 'notice', text: fmt('chat.agentExit', { why: clip(payload.error || '', 200) }) });
    CHAT.running = false; CHAT.sessionId = null; setChatState(null);
    CHAT.sessionsState = 'idle';
    scheduleChat();
  }
}

// ------------------------------------------------------------------ actions

async function chatSend(text) {
  const message = String(text || '').trim();
  const agent = chatAgent();
  if (!message || CHAT.running || !agent || !agent.available) return;
  CHAT.messages.push({ role: 'user', text: message });
  if (!CHAT.sessionTitle) CHAT.sessionTitle = clip(message, 60);
  CHAT.running = true; CHAT.state = null; setChatState('thinking');
  renderChat();
  let result;
  try {
    if (!CHAT.sessionId) {
      const opened = await window.acaos.chat.open(agent.name, null);
      if (!opened || opened.error) throw new Error(opened ? opened.error : 'no session');
      CHAT.sessionId = opened.sessionId;
    }
    result = await window.acaos.chat.send(CHAT.sessionId, message);
  } catch (err) {
    result = { error: err.message };
  }
  CHAT.running = false; setChatState(null);
  if (result && result.error) CHAT.messages.push({ role: 'notice', text: fmt('chat.error', { why: clip(result.error, 300) }) });
  else if (result && ['refusal', 'max_tokens', 'max_turn_requests', 'cancelled'].includes(result.stopReason)) {
    CHAT.messages.push({ role: 'notice', text: t('chat.stop.' + result.stopReason) });
  }
  CHAT.sessionsState = 'idle';
  renderChat();
  $('#chat-input')?.focus({ preventScroll: true });
  // The agent may have changed what the cockpit shows (the language, the
  // spaces, a goal): read the OS again, so it shows right after the reply.
  Promise.resolve(loadSnapshot()).then(() => { if (surface === 'chat') renderChat(); });
}
function chatStop() {
  if (!CHAT.sessionId) return;
  window.acaos.chat.cancel(CHAT.sessionId);
  CHAT.messages.filter((m) => m.role === 'permission' && m.answered == null).forEach((m) => { m.answered = t('chat.cancelledChoice'); });
}
async function chatPermission(requestId, optionId) {
  const card = CHAT.messages.find((m) => m.role === 'permission' && m.requestId === requestId);
  if (!card || card.answered != null) return;
  const option = card.options.find((o) => o.optionId === optionId);
  card.answered = option ? optionLabel(option) : t('chat.cancelledChoice');
  setChatState('thinking');
  renderChat();
  await window.acaos.chat.permission(requestId, option ? option.optionId : null);
}
function chatNew() {
  if (CHAT.running) chatStop();
  Object.assign(CHAT, { sessionId: null, messages: [], running: false, sessionTitle: null });
  setChatState(null);
  showChat();
  renderChat();
}
async function chatOpenSession(sessionId) {
  const agent = chatAgent();
  if (!agent || CHAT.running) return;
  const known = CHAT.sessions.find((s) => s.sessionId === sessionId);
  Object.assign(CHAT, { sessionId, messages: [], sessionTitle: known && known.title ? clip(known.title, 60) : null, replaying: true });
  showChat();
  renderChat();
  const opened = await window.acaos.chat.open(agent.name, sessionId);
  CHAT.replaying = false;
  if (!opened || opened.error) {
    CHAT.sessionId = null;
    CHAT.messages.push({ role: 'notice', text: fmt('chat.error', { why: clip(opened ? opened.error : '', 300) }) });
  }
  renderChat();
}
async function chatLoadSessions() {
  const agent = chatAgent();
  if (!agent || !agent.available) { CHAT.sessionsState = 'none'; CHAT.sessionsNote = agent ? (agent.why || t('chat.unavailable')) : ''; renderDrawer(); return; }
  if (CHAT.sessionsState === 'loading') return;
  CHAT.sessionsState = 'loading';
  renderDrawer();
  const result = await window.acaos.chat.sessions(agent.name);
  if (!result || result.error) { CHAT.sessionsState = 'error'; CHAT.sessionsNote = result ? result.error : ''; }
  else if (!result.canList) { CHAT.sessionsState = 'none'; CHAT.sessionsNote = t('chat.sessionsCant'); }
  else {
    CHAT.sessions = list(result.sessions).slice().sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    CHAT.canLoad = result.canLoad;
    CHAT.sessionsState = 'ready';
  }
  renderDrawer();
}
async function initChat() {
  let result;
  try { result = await window.acaos.chat.agents(); } catch { result = null; }
  if (result && Array.isArray(result.agents)) {
    CHAT.agents = result.agents;
    const remembered = pref.get('chat-agent');
    CHAT.selected = CHAT.agents.some((a) => a.name === remembered) ? remembered : result.selected;
    CHAT.statusLines = result.statusLines || null;
  }
  CHAT.ready = true;
  renderChat();
}

// ------------------------------------------------------------------ surface and menu

function showChat({ record = true } = {}) {
  closeDrawer();
  if (surface !== 'chat') {
    const previous = rememberView();
    if (record) pushHistory(previous);
    surface = 'chat';
    syncShell();
  }
  $('#chat-input')?.focus({ preventScroll: true });
}
function relativeDay(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const days = Math.floor((Date.now() - date.getTime()) / 86400000);
  if (days <= 0) return t('chat.today');
  if (days === 1) return t('chat.yesterday');
  return date.toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
}
function renderDrawer() {
  const drawer = $('#drawer');
  if (!drawer) return;
  const views = VIEW_KEYS;
  const loopsOf = (slug) => list(S?.loops).filter((l) => l.identity === slug);
  const agent = chatAgent();
  let sessions;
  if (CHAT.sessionsState === 'loading' || CHAT.sessionsState === 'idle') sessions = '<p class="drawer-note">' + esc(t('chat.sessionsLoading')) + '</p>';
  else if (CHAT.sessionsState === 'error' || CHAT.sessionsState === 'none') sessions = '<p class="drawer-note">' + esc(clip(CHAT.sessionsNote || t('chat.sessionsCant'), 160)) + '</p>';
  else if (!CHAT.sessions.length) sessions = '<p class="drawer-note">' + esc(t('chat.sessionsNone')) + '</p>';
  else {
    sessions = CHAT.sessions.slice(0, 40).map((s) => '<button type="button" class="drawer-item drawer-session' + (s.sessionId === CHAT.sessionId ? ' is-current' : '') + '" data-chat-session="' + esc(s.sessionId) + '"' + (CHAT.canLoad ? '' : ' disabled') + '>'
      + '<span>' + esc(clip(s.title || t('chat.untitled'), 42)) + '</span><small>' + esc(relativeDay(s.updatedAt)) + '</small></button>').join('');
  }
  drawer.innerHTML = '<div class="drawer-head">' + acaLogo(26) + '<strong>aca<span>OS</span></strong><button type="button" class="drawer-close" data-drawer-close aria-label="' + esc(t('drawer.close')) + '">×</button></div>'
    + '<button type="button" class="drawer-new" data-chat-new><span aria-hidden="true">＋</span> ' + esc(t('chat.new')) + '</button>'
    + '<nav class="drawer-scroll" aria-label="' + esc(t('drawer.label')) + '">'
    + '<div class="drawer-label">' + esc(t('drawer.sections')) + '</div>'
    + '<button type="button" class="drawer-item' + (surface === 'chat' ? ' is-current' : '') + '" data-chat-show>' + esc(t('view.chat')) + '</button>'
    + views.map((v) => '<button type="button" class="drawer-item' + (surface === 'workspace' && currentView === v ? ' is-current' : '') + '" data-drawer-view="' + v + '">' + esc(viewName(v)) + '</button>').join('')
    + '<button type="button" class="drawer-item" data-drawer-home>' + esc(t('drawer.home')) + '</button>'
    + (SPACES.length ? '<div class="drawer-label">' + esc(t('drawer.spaces')) + '</div>' + SPACES.map((s) => '<button type="button" class="drawer-item drawer-space" data-drawer-space="' + esc(s.slug) + '">' + esc(s.name) + '</button>'
      + loopsOf(s.slug).map((l) => '<button type="button" class="drawer-item drawer-loop" data-drawer-loop="' + esc(s.slug) + '">' + esc(clip(l.title, 38)) + '</button>').join('')).join('') : '')
    + '<div class="drawer-label">' + esc(fmt('drawer.sessions', { agent: agent ? agent.label : '' })) + '</div>' + sessions
    + '</nav><button type="button" class="drawer-item drawer-tour" data-tour-start>' + esc(t('tour.replay')) + '</button>';
}
function openDrawer() {
  CHAT.drawerOpen = true;
  renderDrawer();
  $('#drawer').hidden = false; $('#drawer-backdrop').hidden = false;
  $('#menu-toggle').setAttribute('aria-expanded', 'true');
  $('#drawer [data-chat-new]')?.focus({ preventScroll: true });
  if (CHAT.sessionsState === 'idle') chatLoadSessions();
}
function closeDrawer() {
  if (!CHAT.drawerOpen) return;
  CHAT.drawerOpen = false;
  $('#drawer').hidden = true; $('#drawer-backdrop').hidden = true;
  $('#menu-toggle').setAttribute('aria-expanded', 'false');
}

document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  if (event.target.id === 'drawer-backdrop') { closeDrawer(); return; }
  const button = event.target.closest('button');
  if (!button) return;
  if (button.id === 'menu-toggle') { if (CHAT.drawerOpen) closeDrawer(); else openDrawer(); }
  else if (button.hasAttribute('data-drawer-close')) closeDrawer();
  else if (button.hasAttribute('data-chat-new')) chatNew();
  else if (button.hasAttribute('data-chat-show')) showChat();
  else if (button.dataset.chatSession) chatOpenSession(button.dataset.chatSession);
  else if (button.dataset.drawerView) { closeDrawer(); navigate(button.dataset.drawerView); }
  else if (button.hasAttribute('data-drawer-home')) { closeDrawer(); showHome(); }
  else if (button.dataset.drawerSpace) { closeDrawer(); navigate('cockpit', button.dataset.drawerSpace); }
  else if (button.dataset.drawerLoop) { closeDrawer(); navigate('objectives', button.dataset.drawerLoop); }
  else if (button.dataset.chatPrompt) chatSend(button.dataset.chatPrompt);
  else if (button.hasAttribute('data-chat-other')) $('#chat-input').focus();
  else if (button.dataset.permission) chatPermission(Number(button.dataset.permission), button.dataset.option);
  else if (button.id === 'chat-send') { const input = $('#chat-input'); const text = input.value; input.value = ''; autosize(input); chatSend(text); }
  else if (button.id === 'chat-stop') chatStop();
});
function autosize(input) {
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight, 220) + 'px';
}
$('#chat-input').addEventListener('input', (event) => autosize(event.target));
$('#chat-input').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    $('#chat-send').click();
  }
});
$('#chat-agent').addEventListener('change', (event) => {
  CHAT.selected = event.target.value;
  pref.set('chat-agent', CHAT.selected);
  CHAT.sessions = []; CHAT.sessionsState = 'idle';
  chatNew();
});
// Esc closes the menu before anything else (renderer.js then goes home).
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && CHAT.drawerOpen) { event.preventDefault(); event.stopImmediatePropagation(); closeDrawer(); $('#menu-toggle').focus(); }
}, true);
window.acaos.chat?.onEvent(onChatEvent);
initChat();

// ------------------------------------------------------------------ the tour
// First launch only (replayable from the menu): a few cards, never modal, so
// nothing is ever blocked behind it. At the end, the tour's feedback moment,
// if scripts/asks.py says it is due.
const TOUR_STEPS = [
  { key: 'chat', target: '.composer' },
  { key: 'menu', target: '#menu-toggle' },
  { key: 'spaces', target: '.workspaces' },
  { key: 'undo', target: null },
];
let tourStep = -1;
function tourMark(selector) {
  document.querySelectorAll('.tour-target').forEach((el) => el.classList.remove('tour-target'));
  if (selector) $(selector)?.classList.add('tour-target');
}
function renderTour() {
  const box = $('#tour');
  if (tourStep < 0) { box.hidden = true; tourMark(null); return; }
  if (tourStep >= TOUR_STEPS.length) {
    tourMark(null);
    box.innerHTML = '<h2 id="tour-title">' + esc(t('tour.askTitle')) + '</h2><p>' + esc(t('tour.ask')) + '</p>'
      + '<label class="sr-only" for="tour-answer">' + esc(t('tour.askTitle')) + '</label><textarea id="tour-answer" rows="2"></textarea>'
      + '<div class="tour-actions"><button type="button" class="chat-chip" data-tour-skip-answer>' + esc(t('tour.skip')) + '</button>'
      + '<button type="button" class="chat-chip is-primary" data-tour-answer>' + esc(t('tour.send')) + '</button></div>';
    box.hidden = false;
    $('#tour-answer').focus({ preventScroll: true });
    return;
  }
  const step = TOUR_STEPS[tourStep];
  tourMark(step.target);
  box.innerHTML = '<p class="tour-count">' + esc(fmt('tour.count', { n: tourStep + 1, total: TOUR_STEPS.length })) + '</p>'
    + '<h2 id="tour-title">' + esc(t('tour.' + step.key + '.title')) + '</h2><p>' + esc(t('tour.' + step.key + '.body')) + '</p>'
    + '<div class="tour-actions"><button type="button" class="chat-chip" data-tour-end>' + esc(t('tour.skip')) + '</button>'
    + '<button type="button" class="chat-chip is-primary" data-tour-next>' + esc(tourStep === TOUR_STEPS.length - 1 ? t('tour.done') : t('tour.next')) + '</button></div>';
  box.hidden = false;
  box.querySelector('[data-tour-next]').focus({ preventScroll: true });
}
// A tour the agent asked for (the [acaos:tour] button) hands the chat back to
// it when it ends, so the welcome goes on without the user typing anything.
let tourFromChat = false;
function startTour(fromChat = false) { closeDrawer(); showChat(); tourFromChat = fromChat; tourStep = 0; renderTour(); }
function endTour(outcome) {
  tourStep = -1; pref.set('tour-done', '1'); renderTour(); $('#chat-input')?.focus({ preventScroll: true });
  if (tourFromChat) { tourFromChat = false; chatSend(t(outcome === 'done' ? 'tour.backDone' : 'tour.backSkipped')); }
}
async function nextTour() {
  tourStep += 1;
  if (tourStep < TOUR_STEPS.length) { renderTour(); return; }
  pref.set('tour-done', '1');
  let due = null;
  try { due = await window.acaos.tourFeedback(); } catch { due = null; }
  if (due && due.ask) renderTour(); else endTour('done');
}
async function answerTour(text) {
  let result = null;
  try { result = await window.acaos.tourFeedback(text); } catch { result = null; }
  if (text !== null) toast(result && result.ok ? t('tour.thanks') : t('feedback.notSaved'));
  endTour('done');
}
document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest('button');
  if (!button) return;
  if (button.hasAttribute('data-tour-start')) startTour();
  else if (button.hasAttribute('data-chat-tour')) startTour(true);
  else if (button.hasAttribute('data-tour-next')) nextTour();
  else if (button.hasAttribute('data-tour-end')) endTour('skipped');
  else if (button.hasAttribute('data-tour-answer')) { const text = $('#tour-answer').value.trim(); answerTour(text || null); }
  else if (button.hasAttribute('data-tour-skip-answer')) answerTour(null);
});
// Launched once, the first time the cockpit opens on this machine, on the
// chat where the app opens (a user already elsewhere is never pulled back).
// Not before the welcome (a user test, 2026-09-28): it would run in English
// before the language is even chosen; hello-baby offers it at its own step.
// The snapshot says whether the welcome is done: wait for it, a few seconds
// at most.
function firstTour(tries = 0) {
  if (pref.get('tour-done') || tourStep >= 0 || surface !== 'chat') return;
  if (!S) { if (tries < 20) setTimeout(() => firstTour(tries + 1), 300); return; }
  if (S.onboarded !== false) startTour();
}
if (!pref.get('tour-done')) setTimeout(firstTour, 600);
