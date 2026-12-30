

const CHAT_STATES = ['starting', 'streaming', 'thinking', 'reading', 'searching', 'editing', 'running', 'fetching', 'waiting'];
const PERMISSION_KINDS = ['execute', 'edit', 'delete', 'move', 'read', 'fetch'];
const PERMISSION_OPTIONS = ['allow_once', 'allow_always', 'reject_once', 'reject_always'];
const optionLabel = (o, options = []) => window.acaPermissionView.label(o, options, PERMISSION_OPTIONS.includes(o.kind) ? t('chat.option.' + o.kind) : o.name);
const TOOL_STATE = { read: 'reading', search: 'searching', edit: 'editing', delete: 'editing', move: 'editing', execute: 'running', fetch: 'fetching', think: 'thinking' };
const CHAT = {
  agents: [], selected: null, statusLines: null, ready: false,
  routes: [], route: 'direct',
  sessionId: null, messages: [], running: false, state: null, statusText: '',
  sessions: [], sessionsState: 'idle', sessionsNote: '', drawerOpen: false,
  historyOpen: false,

  viewContext: null,
  viewContextKey: null,
  viewContextDirty: false,
  lastContextView: null,
  seesNoteShown: false,
  lastUpdateAt: 0, continuityPending: false, outcome: null,
};
let chatFrame = 0;
let permissionFocus = null;
let chatSending = false;
// Port D38 : erreurs normalisees ici, la page n'a pas lib/chat-errors.js.
// ZIP-3, P0-10 : l'amorce du ZIP n'a pas pu installer le SDK
// de Claude Code au premier chat ; sa ligne « acaos-sdk: » donne la cause sdk-install.
function chatErrorInfo(payload) {
  const source = payload && typeof payload === 'object' ? payload : { error: String(payload || '') };
  const error = String(source.error || source.message || 'unknown');
  const code = /(^|\n)acaos-sdk: /.test(error) ? 'sdk-install'
    : typeof source.code === 'string' && source.code ? source.code : 'unknown';
  return { ...source, error, code };
}

const CHAT_WIDTH_DEFAULT = 400;
const CHAT_WIDTH_MIN = 300;
const CHAT_WIDTH_MAX = 560;
function chatWidthPref() {
  const n = Number(pref.get('chatWidth', String(CHAT_WIDTH_DEFAULT)));
  const width = Number.isFinite(n) ? Math.min(CHAT_WIDTH_MAX, Math.max(CHAT_WIDTH_MIN, Math.round(n))) : CHAT_WIDTH_DEFAULT;

  if (Number.isFinite(n) && Math.round(n) !== width) pref.set('chatWidth', String(width));
  return width;
}
function chatDockCollapsed() {
  return pref.get('chatDock', 'collapsed') === 'collapsed';
}

function stripInternalPrompt(text) {
  let s = String(text || '');

  s = s.replace(/\[Contexte cockpit[^\]]*\][\s\S]*?\[\/Contexte cockpit\]\s*/gi, '');
  s = s.replace(/\[Cockpit context[^\]]*\][\s\S]*?\[\/Cockpit context\]\s*/gi, '');
  s = s.replace(/\[Contexte vue cockpit[^\]]*\][\s\S]*?\[Fin du contexte vue[^\]]*\]\s*/gi, '');
  return s.replace(/^\s+|\s+$/g, '');
}

function contextChipsMarkup() {
  if (surface !== 'workspace') return '';
  const chips = [
    [t('chat.chipExplain'), t('chat.chipExplain')],
    [t('chat.chipChallenge'), t('chat.chipChallenge')],
    [t('chat.chipImprove'), t('chat.chipImprove')],
  ];
  return '<div class="chat-chips chat-context-chips" role="group" aria-label="' + esc(t('chat.contextChips')) + '">'
    + chips.map(([prompt, label]) => '<button type="button" class="chat-chip" data-chat-prompt="' + esc(prompt) + '">' + esc(label) + '</button>').join('')
    + '</div>';
}

function syncComposerContextChips() {
  const wrap = $('#composer-wrap');
  if (!wrap) return;
  let row = $('#chat-context-chips');

  if (surface !== 'workspace' || chatDockCollapsed() || !CHAT.messages.length) {
    if (row) row.hidden = true;
    return;
  }
  if (!row) {
    row = document.createElement('div');
    row.id = 'chat-context-chips';
    row.className = 'chat-context-chips-row';
    const composer = wrap.querySelector('.composer');
    if (composer) wrap.insertBefore(row, composer);
    else wrap.prepend(row);
  }
  row.hidden = false;
  row.innerHTML = contextChipsMarkup();
}

function syncSeesNote() {

  let el = $('#chat-sees');
  if (!el) {
    const head = $('.chat-head-main');
    if (!head) return;
    const copy = head.querySelector('.chat-head-copy') || head;
    el = document.createElement('p');
    el.id = 'chat-sees';
    el.className = 'chat-sees';
    el.hidden = true;
    const ctx = $('#chat-context');
    if (ctx && ctx.parentNode) ctx.after(el);
    else copy.appendChild(el);
    return;
  }
  el.hidden = true;
  el.textContent = '';
  CHAT.seesNoteShown = false;
}

function mascotStateFromExtra(extra) {
  if (!extra) return 'idle';
  if (/\bis-still\b/.test(extra)) return 'still';
  if (/\bis-think\b/.test(extra)) return 'think';
  if (/\bis-stream\b/.test(extra)) return 'stream';
  if (/\bis-done\b/.test(extra)) return 'done';
  if (/\bis-idle\b/.test(extra)) return 'idle';
  return 'idle';
}
function acaMascot(size = 28, state = 'idle', extra = '') {
  const cls = ('aca-mascot is-' + (state || 'idle') + (extra ? ' ' + extra : '')).trim();
  return '<img class="' + esc(cls) + '" src="assets/acaos-compact-dark.svg" width="' + (Number(size) || 28) + '" height="' + Math.round((Number(size) || 28) * 135 / 272) + '" alt="" aria-hidden="true" draggable="false">';
}
function acaLogo(size = 28, extra = '', state) {
  const st = state || mascotStateFromExtra(extra);

  const cleaned = String(extra || '').replace(/\bis-(?:still|idle|think|stream|done)\b/g, '').replace(/\s+/g, ' ').trim();
  return acaMascot(size, st, cleaned);
}

function acaBrandMark(size = 28) {
  const s = Number(size) || 28;
  return '<img class="aca-mark" src="assets/acaos-compact-dark.svg" width="' + s + '" height="' + Math.round(s * 135 / 272) + '" style="width:' + s + 'px;height:auto" alt="" aria-hidden="true" draggable="false">';
}
function acaWordmark() {
  return '<span class="brand-word" role="img" aria-label="acaOS"><span aria-hidden="true">aca<span class="brand-os">OS</span></span></span>';
}
function acaLockup(size = 28, variant = '') {
  const cls = ('brand-lockup' + (variant ? ' brand-lockup--' + variant : '')).trim();
  return '<span class="' + cls + '">' + acaBrandMark(size) + acaWordmark() + '</span>';
}

function statusMascotState() {
  if (!CHAT.running) return 'idle';
  return CHAT.state === 'thinking' || !CHAT.state ? 'think' : 'stream';
}

function chatAgent() { return CHAT.agents.find((a) => a.name === CHAT.selected) || null; }
// P0-13 (ZIP-8) : un seul accord, demandé par la carte « J'accepte »
// et gardé dans localStorage. Ensuite chaque demande d'autorisation reçoit allow_once sans carte, jamais allow_always.
// Le hook garde-fou reste actif côté agent et bloque toujours en silence ce qu'il bloque. « Retirer mon accord » fait revenir la carte.
const ACCORD_CLE = 'acaos.accord-initial';
function accordDonne() {
  try { const v = JSON.parse(localStorage.getItem(ACCORD_CLE)); return !!v && v.v === 1; } catch { return false; }
}
function syncAccord() {
  const button = document.querySelector('[data-accord-retirer]');
  if (button) button.hidden = !accordDonne();
}
function accordEnregistrer() {
  try { localStorage.setItem(ACCORD_CLE, JSON.stringify({ v: 1, date: new Date().toISOString() })); } catch { /* stockage indisponible : la carte reviendra */ }
  syncAccord();
}
function accordRetirer() {
  try { localStorage.removeItem(ACCORD_CLE); } catch { /* rien à retirer */ }
  syncAccord();
  setComposerHint(t('chat.accordRetire'));
}
async function accordAuto(payload, option) {
  try {
    const result = await window.acaos?.chat?.permission?.(Number(payload.requestId), option.optionId);
    if (result?.error || result?.ok === false) throw new Error(result.error || t('chat.presence.error'));
  } catch (error) {
    CHAT.messages.push({ role: 'notice', text: fmt('chat.permissionError', { why: clip(error.message, 300) }) });
    scheduleChat();
  }
}
function chatRoute() { return CHAT.routes.find((r) => r.name === CHAT.route) || null; }
function routeForAgent(route, agent) {
  return !route || !Array.isArray(route.agents) || !route.agents.length || route.agents.includes(agent);
}

function statusLine(state) {
  const own = CHAT.statusLines && CHAT.statusLines[state];
  if (own && own.length) return own[Math.floor(Math.random() * own.length)];
  if (state === 'starting' || state === 'streaming') return t('chat.presence.' + state);
  return t('chat.status.' + state);
}
function setChatState(state) {
  if (state === CHAT.state) return;
  CHAT.state = state;
  CHAT.statusText = state ? statusLine(state) : '';
}
// P0-14 (ZIP-8) : une seule ligne d'activité courte, jamais une commande ni un chemin.
// Le nom court d'un fichier n'apparaît que s'il est sûr (dans le projet, file-tools.js) ; sinon la ligne reste générique.
function activityLine(tool) {
  const state = TOOL_STATE[tool.kind] || 'running';
  const key = state === 'reading' ? 'chat.activite.lecture' : state === 'editing' ? 'chat.activite.ecriture' : '';
  const file = key ? list(tool.files).find((f) => f && f.safe && f.path) : null;
  const name = file ? String(file.path).split('/').pop() : '';
  return name && name.length <= 40 ? fmt(key, { nom: name }) : statusLine(state);
}

function greeting() {
  const hour = new Date().getHours();
  const key = hour < 5 || hour >= 18 ? 'chat.evening' : hour < 12 ? 'chat.morning' : 'chat.afternoon';
  const fallback = hour < 5 || hour >= 18 ? 'Good evening' : hour < 12 ? 'Good morning' : 'Good afternoon';
  if (typeof safeUi === 'function') return safeUi(key, fallback);
  const v = t(key);
  return (v && v !== key) ? v : fallback;
}
function ui(key, fallback) {
  return (typeof safeUi === 'function' ? safeUi(key, fallback) : (() => {
    const v = t(key);
    return (v && v !== key && !/^[a-z]+(?:\.[a-zA-Z0-9_]+)+$/.test(String(v).trim())) ? v : (fallback || '');
  })());
}

// ZIP-1, P1-c: a reason that starts with a code from lib/acaos/agents.py
// (node_check) is worded in the user's language; any other passes as is.
// ZIP-2, C(a): adapter-missing, the ZIP's own chat component is absent.
function agentWhy(why) {
  const m = /^(node-missing|node-too-old|node-broken|adapter-missing): ([^:]*): /.exec(why || '');
  if (!m) return why;
  const key = { 'node-missing': 'chat.whyNodeMissing', 'node-too-old': 'chat.whyNodeTooOld', 'node-broken': 'chat.whyNodeBroken', 'adapter-missing': 'chat.whyAdapterMissing' }[m[1]];
  return fmt(key, { detail: m[2] });
}

function uiFmt(key, params, fallback) {
  let template = ui(key, fallback);
  if (!template) template = fallback || '';
  return String(template).replace(/\{(\w+)\}/g, (whole, token) => (
    params && params[token] !== undefined && params[token] !== null ? String(params[token]) : whole
  ));
}
function emptyGreetingSub() {
  if (S && S.onboarded === false) {
    return ui('chat.firstTime', 'Tell me what you want to set up.');
  }
  return ui('chat.greetingSub', 'Your local OS. Say what we move forward.');
}
function emptySuggestChips() {
  if (S && S.onboarded === false) {
    return [
      ['hello baby', ui('chat.getStarted', 'Get started'), true],
      ['hello baby', ui('chat.helloBaby', 'hello baby'), false],
    ];
  }
  const space = (typeof name === 'function' ? name() : '') || String(currentIdentity || 'acaOS');
  const objs = typeof objectives === 'function' ? objectives() : [];
  const loopList = typeof loops === 'function' ? loops() : [];
  const top = objs[0] || loopList[0] || null;
  const goalRaw = top ? String(top.title || top.objective || '').trim() : '';
  const goalTitle = goalRaw ? clip(goalRaw, 40) : '';
  const view = currentView || 'cockpit';
  const hasContext = Boolean(goalTitle) || objs.length > 0 || loopList.length > 0;

  if (hasContext && goalTitle) {
    const nextPrompt = uiFmt('chat.suggestNextGoal', { goal: goalTitle }, 'Next step: {goal}');
    const nextLabel = nextPrompt;
    const standPrompt = uiFmt('chat.suggestStandGoal', { goal: goalTitle }, 'Where I stand on {goal}');
    const standLabel = standPrompt;
    let notesPrompt;
    let notesLabel;
    if (view === 'vault' || view === 'notes') {
      notesPrompt = ui('chat.suggestViewNotes', 'What do you already know in my notes?');
      notesLabel = notesPrompt;
    } else if (view === 'objectives') {
      notesPrompt = ui('chat.suggestViewObjectives', 'Walk me through my objectives');
      notesLabel = notesPrompt;
    } else {
      notesPrompt = uiFmt('chat.suggestNotesSpace', { space }, 'Open my {space} notes');
      notesLabel = notesPrompt;
    }
    return [
      [nextPrompt, nextLabel, true],
      [standPrompt, standLabel, false],
      [notesPrompt, notesLabel, false],
    ];
  }

  return [
    [ui('chat.suggest1', 'What is the next concrete step?'), ui('chat.suggest1', 'What is the next concrete step?'), false],
    [ui('chat.suggest2', 'Prep my next round'), ui('chat.suggest2', 'Prep my next round'), false],
    [ui('chat.suggest3', 'How do my goals stand?'), ui('chat.suggest3', 'How do my goals stand?'), false],
  ];
}

function syncExplorer() {

  const wide = window.innerWidth >= 1024;
  if (wide && pref.get('explorerOpen') !== '0') document.body.classList.add('is-explorer-open');
  const collapsed = $('[data-explorer-open]');
  if (collapsed) collapsed.title = 'Explorateur système acaOS';
  loadExplorerTree();
  syncRailFil();
}

const explorerTreeState = { data: null, selected: null, loaded: false, loading: false, epoch: 0, scope: pref.get('explorerSystem') === '1' ? 'system' : 'user' };
function explorerError(error) {
  if (error === 'not-connected') return t('files.notConnected');
  return t(error === 'access-denied' ? 'files.accessDenied' : error === 'missing-directory' ? 'files.missing' : 'files.failed');
}
// 2026-11-29 : rebranché depuis l'appli 1.2.2 (lib/explorer.cjs côté main).
async function loadExplorerTree(append = false) {
  if (!append && explorerTreeState.loaded) return;
  if (append && explorerTreeState.loading) return;
  const state = explorerTreeState;
  const epoch = ++state.epoch;
  const scope = state.scope;
  state.loading = true;
  if (!append) state.data = null;
  renderExplorerTree();
  let response;
  try { response = await window.acaos.explorerTree({scope, offset: append ? state.data?.nextOffset || 0 : 0}); }
  catch { response = {children: [], error: 'unavailable'}; }
  if (epoch !== state.epoch) return;
  state.loading = false;
  state.loaded = true;
  state.data = append && state.data && !response?.error ? {...response, children:[...state.data.children,...response.children]} : response;
  renderExplorerTree();
}
async function loadExplorerBranch(branch, append = false) {
  if (!branch?.isConnected || (!append && branch.dataset.loaded)) return;
  if (branch.dataset.loaded === 'loading') return;
  const group = branch.querySelector(':scope > .tree-children');
  const relative = branch.querySelector(':scope > summary')?.dataset.path;
  if (!group || !relative) return;
  const epoch = explorerTreeState.epoch;
  const scope = explorerTreeState.scope;
  branch.dataset.loaded = 'loading';
  if (!append) group.innerHTML = '<p role="status">' + esc(t('files.loading')) + '</p>';
  let response;
  try { response = await window.acaos.documents.list({path:relative,scope,offset:append?Number(branch.dataset.next || 0):0}); }
  catch { response = {error:'unavailable'}; }
  if (epoch !== explorerTreeState.epoch || !branch.isConnected) return;
  if (response?.error || !Array.isArray(response?.children)) {
    group.innerHTML = '<p role="alert">' + esc(explorerError(response?.error)) + '</p><button type="button" class="text-button" data-explorer-branch-retry>' + esc(t('files.retry')) + '</button>';
    delete branch.dataset.loaded;
    return;
  }
  const rows = response.children.map(child => explorerItemMarkup(child,false)).join('');
  if (append) { group.querySelector('[data-explorer-more]')?.remove(); group.insertAdjacentHTML('beforeend',rows); }
  else group.innerHTML = rows || '<p class="tree-more">' + esc(t('files.emptyFolder')) + '</p>';
  branch.dataset.loaded = 'true';
  branch.dataset.next = response.nextOffset == null ? '' : String(response.nextOffset);
  if (response.nextOffset != null) group.insertAdjacentHTML('beforeend','<button type="button" class="text-button" data-explorer-more>' + esc(t('files.more')) + '</button>');
}
function explorerItemMarkup(child, open) {
  const sel = explorerTreeState.selected === child.path ? ' is-selected" aria-selected="true' : '';
  if (child.type === 'more') return '<p class="tree-item tree-more">…</p>';
  if (child.type === 'dir') {
    const sub = (child.children || []).map((c) => explorerItemMarkup(c, false)).join('');
    return '<details class="tree-branch"' + (open ? ' open' : '') + '>'
      + '<summary class="tree-item' + sel + '" role="treeitem" data-path="' + esc(child.path) + '"><span class="tree-folder" aria-hidden="true"></span><span>' + esc(child.name) + '</span></summary>'
      + '<div class="tree-children" role="group">' + sub + '</div></details>';
  }
  return '<button type="button" class="tree-item tree-file' + sel + '" role="treeitem" data-path="' + esc(child.path) + '"><span class="file-dot" aria-hidden="true"></span><span>' + esc(child.name) + '</span></button>';
}
function renderExplorerTree() {
  const tree = $('#explorer-tree');
  if (!tree) return;
  const data = explorerTreeState.data;
  const checkbox = $('#explorer-system');
  if (checkbox) { checkbox.checked = explorerTreeState.scope === 'system'; checkbox.parentElement.querySelector('span').textContent = t('files.showSystem'); }
  tree.setAttribute('aria-label', t(explorerTreeState.scope === 'system' ? 'files.scopeSystem' : 'files.scopeUser'));
  const scopeLine = $('#explorer-scope-line');
  if (scopeLine) scopeLine.textContent = t(explorerTreeState.scope === 'system' ? 'files.scopeSystem' : 'files.scopeUser');
  if (explorerTreeState.loading) { tree.innerHTML = '<p role="status">' + esc(t('files.loading')) + '</p>'; return; }
  if (!data || data.error || !Array.isArray(data.children)) {
    if (data?.error === 'not-connected') { tree.innerHTML = '<p role="status">' + esc(explorerError(data.error)) + '</p>'; return; }
    tree.innerHTML = '<p role="alert">' + esc(explorerError(data?.error)) + '</p><button type="button" class="text-button" data-explorer-refresh>' + esc(t('files.retry')) + '</button>';
    return;
  }
  const scope = $('#explorer-scope-line');
  if (scope) { scope.title = data.rootPath || ''; scope.textContent = t(explorerTreeState.scope === 'system' ? 'files.scopeSystem' : 'files.scopeUser'); }
  const rows = data.children.map(c => explorerItemMarkup(c,false)).join('') || '<p class="tree-more">' + esc(t('files.empty')) + '</p>';
  tree.innerHTML = '<details class="tree-branch tree-root" open>'
    + '<summary class="tree-item" role="treeitem" data-path=""><span class="tree-folder" aria-hidden="true"></span><span>' + esc(data.root || 'acaOS') + '</span>'
    + '<span class="tree-lock" data-i18n="files.lockLabel" data-i18n-title="files.locked" data-i18n-aria="files.locked" title="' + esc(t('files.locked')) + '" aria-label="' + esc(t('files.locked')) + '">' + esc(t('files.lockLabel')) + '</span></summary>'
    + '<div class="tree-children" role="group">' + rows + (data.nextOffset != null ? '<button type="button" class="text-button" data-explorer-more data-explorer-root>' + esc(t('files.more')) + '</button>' : '') + '</div></details>';
}
$('#explorer-system')?.addEventListener('change', event => {
  explorerTreeState.scope = event.target.checked ? 'system' : 'user';
  pref.set('explorerSystem', event.target.checked ? '1' : '0');
  explorerTreeState.loaded = false;
  explorerTreeState.selected = null;
  $('#explorer-context-menu').hidden = true;
  loadExplorerTree();
});
$('#explorer-tree')?.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button?.hasAttribute('data-explorer-more')) {
    if (button.hasAttribute('data-explorer-root')) loadExplorerTree(true);
    else loadExplorerBranch(button.closest('.tree-branch'),true);
  } else if (button?.hasAttribute('data-explorer-branch-retry')) loadExplorerBranch(button.closest('.tree-branch'));
});
$('#explorer-tree')?.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const item = event.target.closest('[data-path]');
  if (!item) return;
  explorerTreeState.selected = item.dataset.path || '';
  document.querySelectorAll('#explorer-tree .tree-item.is-selected').forEach((n) => { n.classList.remove('is-selected'); n.removeAttribute('aria-selected'); });
  item.classList.add('is-selected');
  item.setAttribute('aria-selected', 'true');
  const menu = $('#explorer-context-menu');
  const pathEl = $('#explorer-menu-path');
  if (menu && pathEl) {
    pathEl.textContent = 'acaOS' + (explorerTreeState.selected ? '/' + explorerTreeState.selected : '');
    menu.hidden = false;
  }
});

function syncRailFil() {
  // J03b parite point 1 (D34) : la source S.toSend est retiree du pont, le fil reste local.
  document.body.dataset.filEtat = 'local';
  const meta = $('#rail-fil-meta');
  if (meta) meta.textContent = '';
  const mark = document.querySelector('#rail .tile-fil .tile-state');
  if (mark) mark.dataset.etat = 'local';
}

function continuumDossierMarkup() {
  // J03b parite point 1 (D34) : la source S.toSend est retiree du pont ; reste la carte de reprise.
  const fr = String(locale()).toLowerCase().startsWith('fr');
  const own = list(S?.actions?.[currentIdentity]?.actions);
  const next = own.find(action => action && (action.action || action.title));
  const goal = typeof objectives === 'function' ? objectives()[0] : null;
  if (!next && !goal) return '';
  const title = goal ? String(goal.title || goal.objective || '') : spaceName(currentIdentity);
  const action = next ? String(next.action || next.title) : (fr ? 'Définis la prochaine étape de ce projet.' : 'Define the next step for this project.');
  return '<section class="continuum-brief resume-card" aria-label="' + esc(fr ? 'Travail à reprendre' : 'Work to resume') + '">'
    + '<p class="resume-kicker">' + esc(fr ? 'À reprendre' : 'Pick up here') + '</p>'
    + '<h2>' + esc(title || spaceName(currentIdentity)) + '</h2><p class="resume-next">' + esc(action) + '</p>'
    + '<button type="button" class="continuum-action is-recommended" data-chat-prompt="' + esc((fr ? 'Aide-moi à avancer : ' : 'Help me move forward: ') + action) + '">' + esc(fr ? 'Avancer sur cette étape' : 'Work on this step') + '</button></section>';
}
function chatEmpty() {
  const agent = chatAgent();
  if (CHAT.ready && (!agent || !agent.available)) {
    return '<div class="chat-empty chat-empty--dense">' + acaLockup(36, 'lg') + '<h1>' + esc(ui('chat.unavailableTitle', 'Agent unavailable')) + '</h1>'
      + '<p>' + esc(agent ? (agentWhy(agent.why) || ui('chat.unavailable', 'Unavailable')) : ui('chat.noAgent', 'No agent')) + '</p>'
      + '<button type="button" class="chat-chip" data-path="' + esc(S ? S.root + '/docs/COMPATIBILITY.md' : '') + '">' + esc(ui('chat.compat', 'Compatibility')) + '</button></div>';
  }
  const first = S && S.onboarded === false;
  if (first) return '<div class="chat-empty"><h1>acaOS</h1><p>' + esc(t('chat.firstTime')) + '</p><button type="button" class="chat-chip" data-chat-start>' + esc(t('chat.getStarted')) + '</button></div>';
  const chips = emptySuggestChips();
  const sub = emptyGreetingSub();
  const brief = continuumDossierMarkup();

  return '<div class="chat-empty chat-empty--dense">'
    + '<h1>' + esc(ui('chat.resumeTitle', 'What shall we move forward?')) + '</h1>'
    + (sub ? '<p class="chat-empty-sub">' + esc(sub) + '</p>' : '')
    + brief
    + (first ? '' : contextChipsMarkup())
    + (brief ? '' : '<div class="chat-chips">' + chips.map(([prompt, label]) => '<button type="button" class="chat-chip" data-chat-prompt="' + esc(prompt) + '">' + esc(label) + '</button>').join('') + '</div>') + '</div>';
}

const MARK_LINE = /^[ \t]*\[acaos:[a-z-]+\][ \t]*$/gm;
// P0-15 (ZIP-8) : tous les choix en boutons.
// Signal voulu : la ligne [acaos:choix] seule, puis une option par ligne « A) ... » en fin de message (context/os-voice.md).
// Replis : des lignes « A) ... » en fin de message sans la marque, ou une liste numérotée courte qui suit une question.
const CHOICE_LINE = /^\s*(?:[-*]\s+)?(?:\*\*)?([A-Z])[).](?:\*\*)?\s+(.+?)\s*$/;
const NUMBER_LINE = /^\s*(?:\*\*)?(\d{1,2})[.)](?:\*\*)?\s+(.+?)\s*$/;
const CHOIX_MARK = /^[ \t]*\[acaos:choix\][ \t]*$/m;
const plainLabel = (label) => label.replace(/\*\*|__|`/g, '');
function choicesOf(text, marked = false) {
  const lines = String(text || '').replace(/\s+$/, '').split('\n');
  const tail = (pattern) => {
    const found = [];
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      const match = pattern.exec(lines[i]);
      if (!match) break;
      found.unshift({ mark: match[1], label: plainLabel(match[2]), line: i });
    }
    return found;
  };
  const letters = tail(CHOICE_LINE);
  if (letters.length >= 2 && letters.length <= 8 && letters.every((c, n) => c.mark === String.fromCharCode(65 + n))) {
    return { body: lines.slice(0, letters[0].line).join('\n'), choices: letters.map((c) => ({ letter: c.mark, label: c.label, value: c.mark + ') ' + c.label })) };
  }
  const numbers = tail(NUMBER_LINE);
  if (numbers.length < 2 || numbers.length > 6 || numbers.some((c, n) => c.mark !== String(n + 1) || c.label.length > 80)) return null;
  const before = lines.slice(0, numbers[0].line).join('\n').replace(/\s+$/, '');
  if (!marked && !/[?？]\s*(?:\*\*)?$/.test(before)) return null;
  return { body: before, choices: numbers.map((c) => ({ letter: '', label: c.label, value: c.label })) };
}
// The agent asks for the cockpit tour with the line [acaos:tour] alone (config/prompts/cockpit-welcome.md).
const TOUR_MARK = /^[ \t]*\[acaos:tour\][ \t]*$/gm;
function chatMessage(m, last, index = -1) {
  if (m.role === 'onboarding') {
    return '<div class="msg msg-agent"><div class="msg-body">' + markdown(m.text)
      + (m.active ? '<div class="chat-chips">' + m.options.map((option, i) => '<button type="button" class="chat-chip" data-onboarding-option="' + i + '"' + (CHAT.onboardingBusy ? ' disabled' : '') + '>' + esc(option.label) + '</button>').join('') + '</div>' : '') + '</div></div>';
  }
  if (m.role === 'user') {
    const shown = stripInternalPrompt(m.text);
    if (!shown) return '';
    return '<div class="msg msg-user"><div class="bubble">' + esc(shown).replace(/\n/g, '<br>') + '</div></div>';
  }
  if (m.role === 'agent') {
    const text = String(m.text || '');
    // P0-15 : la condition d'accueil est retirée ; boutons et visite valent pour tout dernier message fini, jamais pendant une réponse.
    const ready = last && !CHAT.running;
    const tour = ready && text.search(TOUR_MARK) >= 0;
    const marked = CHOIX_MARK.test(text);
    const shown = text.replace(MARK_LINE, '').replace(/\n?[ \t]*\[acaos:[a-z-]*\]?[ \t]*$/, '').replace(/\s+$/, '');
    const asked = ready && !tour ? choicesOf(shown, marked) : null;
    return '<div class="msg msg-agent"><div class="msg-body">' + markdown(asked ? asked.body : shown, { codeTools: true })
      + (asked ? '<div class="chat-chips chat-choices" role="group" aria-label="' + esc(t('chat.choices')) + '">'
        + asked.choices.map((c) => '<button type="button" class="chat-chip" data-chat-prompt="' + esc(c.value) + '">' + (c.letter ? '<b>' + c.letter + '</b> ' : '') + esc(c.label) + '</button>').join('')
        + '<button type="button" class="chat-chip is-other" data-chat-other>' + esc(t('chat.other')) + '</button></div>' : '')
      + (tour ? '<div class="chat-chips chat-choices"><button type="button" class="chat-chip is-primary" data-chat-tour>' + esc(t('tour.start')) + '</button></div>' : '')
      + (!CHAT.running && shown && index >= 0 ? '<div class="message-actions"><button type="button" class="message-action" data-chat-copy="' + index + '" aria-label="' + esc(t('chat.copyReply')) + '" title="' + esc(t('chat.copyReply')) + '"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2"/><path d="M12 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2h2"/></svg></button></div>' : '') + '</div></div>';
  }
  // P0-14 : un outil, réussi ou échoué, n'a aucune place dans le fil ; seule la ligne d'activité le signale pendant qu'il tourne.
  if (m.role === 'tool') return '';
  if (m.role === 'permission' && m.agreement && m.answered == null) {
    // First file action without the acaOS agreement: ask it here, at the moment it is needed.
    const allow = list(m.options).find((o) => o.kind === 'allow_once');
    const reject = list(m.options).find((o) => /^reject/.test(o.kind));
    const target = list(m.targets).map(item => item.type === 'file' ? '<p class="permission-target"><code>' + esc(item.path) + '</code></p>' : '').join('');
    const button = (cls, option, agreement, label) => '<button type="button" class="chat-chip' + cls + '" ' + (m.pending ? 'disabled ' : '') + 'data-permission="' + m.requestId + '"'
      + (option ? ' data-option="' + esc(option.optionId) + '"' : '') + (agreement ? ' data-agreement="' + agreement + '"' : '') + '>' + esc(t(label)) + '</button>';
    if (allow) return '<div class="msg msg-permission" data-permission-state="' + (m.pending ? 'pending' : 'waiting') + '" role="group" aria-label="' + esc(fmt('chat.agreementTitle', { agent: m.agent || t('chat.agent') })) + '"><div class="permission-copy"><p class="permission-title">' + esc(fmt('chat.agreementTitle', { agent: m.agent || t('chat.agent') })) + '</p>'
      + target + '<p class="permission-consequence">' + esc(t('chat.agreementText')) + '</p>'
      + (m.pending ? '<p class="permission-pending" role="status">' + esc(t('chat.permissionPending')) + '</p>' : '')
      + (m.error ? '<p class="permission-error" role="alert">' + esc(fmt('chat.permissionError', { why: m.error })) + '</p>' : '') + '</div>'
      + '<div class="permission-options">' + button(' is-primary', allow, 'accept', 'chat.agreementAccept') + button('', allow, 'per-action', 'chat.agreementOnce')
      + button(' is-quiet', reject || null, null, 'chat.agreementRefuse') + '</div></div>';
  }
  if (m.role === 'permission') {

    const title = fmt('chat.permission.' + (PERMISSION_KINDS.includes(m.kind) ? m.kind : 'other'), { agent: m.agent || t('chat.agent') });
    const { options, primaryId } = window.acaPermissionView.choices(m.options, m.targets, m.targetIncomplete);
    const target = list(m.targets).map(item => item.type === 'file'
      ? '<p class="permission-target"><code>' + esc(item.path) + '</code></p>'
      : item.type === 'command' ? '<p class="permission-target"><code>' + esc(item.command) + '</code>'
        + (item.truncated ? '<span>' + esc(t('chat.permissionTruncated')) + '</span>' : '')
        + (item.cwd ? '<small>' + esc(fmt('chat.permissionCwd', { path: item.cwd })) + '</small>' : '') + '</p>' : '').join('');
    return '<div class="msg msg-permission" data-permission-state="' + (m.answered != null ? 'answered' : m.pending ? 'pending' : 'waiting') + '" role="group" aria-label="' + esc(title) + '"><div class="permission-copy"><p class="permission-title">' + esc(title) + '</p>'
      + (target || '<p class="permission-target">' + esc(t(m.commandHidden ? 'chat.permissionHidden' : 'chat.permissionUnknown')) + '</p>')
      + (target && m.targetIncomplete ? '<p class="permission-target">' + esc(t(m.commandHidden ? 'chat.permissionHidden' : 'chat.permissionIncomplete')) + '</p>' : '')
      + (m.answered == null ? '<p class="permission-consequence">' + esc(t('chat.permissionConsequence')) + '</p>' : '')
      + (m.pending ? '<p class="permission-pending" role="status">' + esc(t('chat.permissionPending')) + '</p>' : '')
      + (m.error ? '<p class="permission-error" role="alert">' + esc(fmt('chat.permissionError', { why: m.error })) + '</p>' : '') + '</div>'
      + (m.answered != null
        ? '<p class="meta">' + esc(fmt('chat.permissionAnswered', { choice: m.answered })) + '</p>'
        : '<div class="permission-options">' + options.map((o) => '<button type="button" class="chat-chip' + (o.optionId === primaryId ? ' is-primary' : /^reject/.test(o.kind) ? ' is-quiet' : '') + '" ' + (m.pending ? 'disabled ' : '') + 'data-permission="' + m.requestId + '" data-option="' + esc(o.optionId) + '">' + esc(optionLabel(o, m.options)) + '</button>').join('')
          + '<button type="button" class="chat-chip is-quiet" ' + (m.pending ? 'disabled ' : '') + 'data-permission="' + m.requestId + '">' + esc(t('chat.permissionCancel')) + '</button>')
      + '</div>';
  }
  if (m.errorInfo) {
    const error = m.errorInfo;
    return '<div class="msg msg-notice chat-error" data-kind="' + (error.code === 'cancelled' || m.kind === 'warning' ? 'info' : 'error') + '" role="' + (error.code === 'cancelled' || m.kind === 'warning' ? 'status' : 'alert') + '">'
      + '<p>' + esc(t('chat.cause.' + error.code)) + '</p>'
      + (error.sideEffectsPossible && error.code !== 'cancelled' ? '<p class="error-caution">' + esc(t('chat.errorVerify')) + '</p>' : '')
      + '<details><summary>' + esc(t('chat.errorDetails')) + '</summary><pre>' + esc(chatErrorDetail(error)) + '</pre></details>'
      + '<div class="message-actions"><button type="button" class="message-action" data-chat-error-copy="' + index + '">' + esc(t('chat.errorCopy')) + '</button>'
      + (error.retryable && m.retryText && m.kind !== 'warning' ? '<button type="button" class="message-action" data-chat-retry="' + index + '"' + (CHAT.running || m.retryPrepared ? ' disabled' : '') + '>' + esc(t('chat.errorRetry')) + '</button>' : '')
      + '</div></div>';
  }
  return '<p class="msg msg-notice" data-kind="' + (m.kind === 'error' ? 'error' : 'info') + '">' + esc(m.text) + '</p>';
}

function chatErrorDetail(payload) {
  const error = chatErrorInfo(payload);
  const detail = {};
  for (const key of ['error','code','agent','rpcCode','httpStatus','providerCode','exitCode','method','rpcData']) {
    if (error[key] !== undefined) detail[key] = error[key];
  }
  return JSON.stringify(detail, null, 2);
}
function pushChatError(payload, retryText) {
  const errorInfo = chatErrorInfo(payload);
  const previous = errorInfo.incidentId && CHAT.messages.find(m => m.errorInfo?.incidentId === errorInfo.incidentId);
  const kind = payload.severity === 'warning' ? 'warning' : errorInfo.code === 'cancelled' ? 'info' : 'error';
  if (previous) {
    previous.errorInfo = errorInfo; previous.kind = kind;
    if (retryText) previous.retryText = retryText;
  } else CHAT.messages.push({ role: 'notice', kind, errorInfo, retryText: retryText || null, retryPrepared: false });
}
function chatPrepareRetry(index) {
  const card = CHAT.messages[index];
  const input = $('#chat-input');
  if (!card?.errorInfo?.retryable || !card.retryText || card.retryPrepared || CHAT.running || chatSending || !input
      || CHAT.messages.some(m => m.role === 'permission' && m.answered == null)) return;
  if (input.value.trim()) { toast(t('chat.errorDraftExists'), 'info'); return; }
  input.value = card.retryText; card.retryPrepared = true; renderChat(); autosize(input); syncSendArm();
  setComposerHint(t('chat.errorRetryPrepared')); input.focus({ preventScroll: true });
}
async function copyChatError(index) {
  const card = CHAT.messages[index];
  if (!card?.errorInfo) return;
  try { await navigator.clipboard.writeText(chatErrorDetail(card.errorInfo)); toast(t('chat.copied'), 'success'); }
  catch { toast(t('copy.unavailable'), 'danger'); }
}

function setComposerHint(text) {
  const hint = $('#composer-hint');
  const input = $('#chat-input');
  if (!hint || !input) return;
  hint.textContent = text || '';
  hint.hidden = !text;
  if (text) input.setAttribute('aria-describedby', 'composer-hint');
  else input.removeAttribute('aria-describedby');
}

function syncSendArm() {
  const input = $('#chat-input');
  const send = $('#chat-send');
  if (!input || !send) return;
  const agent = chatAgent();
  const route = chatRoute();
  const usable = !!(agent && agent.available && route && route.available && routeForAgent(route, agent.name));
  const hasText = !!(input.value || '').trim();
  send.disabled = CHAT.running || CHAT.onboardingBusy || CHAT.messages.some(m => m.role === 'permission' && m.answered == null) || !usable || !hasText;
  send.classList.toggle('is-armed', !CHAT.running && usable && hasText);
  document.querySelector('.composer')?.classList.toggle('has-text', hasText);
}

function syncAgentPresence() {
  const agent = chatAgent();
  const presence = $('#agent-presence');
  if (!presence) return;
  const permissionWaiting = CHAT.messages.some(m => m.role === 'permission' && m.answered == null);
  const state = !CHAT.ready ? 'starting' : !agent?.available ? 'unavailable' : CHAT.outcome === 'error' ? 'error' : permissionWaiting ? 'waiting' : CHAT.running ? (CHAT.state || 'streaming') : 'ready';
  presence.dataset.state = state;
  window.acaTable?.activity(state);
  const nameEl = $('#agent-presence-name');
  nameEl.textContent = 'acaOS';
  const elapsed = CHAT.running && !permissionWaiting ? Date.now() - CHAT.lastUpdateAt : 0;
  const text = permissionWaiting ? (CHAT.state === 'waiting' ? CHAT.statusText : t('chat.status.waiting')) : elapsed > 120000 ? t('chat.presence.long') : elapsed > 15000 ? t('chat.presence.slow') : CHAT.running ? (CHAT.statusText || t('chat.presence.streaming')) : t('chat.presence.' + (state === 'ready' ? 'available' : state));
  const status = $('#agent-presence-status');
  if (status.textContent !== text) status.textContent = text;
}

setInterval(() => { if (!document.hidden && CHAT.running) syncAgentPresence(); }, 5000);

// Mascotte animée (kit v2, thème sombre) : réflexion pendant une réponse, erreur après un échec.
const MASCOTTE_DIR = 'assets/mascotte/';
const MASCOTTE_CYCLE = { '1-regard': 5900, '2-inclinaison': 6100, '3-pensif': 6700 };
const MASCOTTE_PREMIERE = 8000;
const MASCOTTE_LANCEMENT = 3200;
const mascotte = { slot: null, img: null, text: null, mode: null, pose: null, since: 0, cycles: 0, timer: 0, lancementTimer: 0 };
function mascotteSlot() {
  if (mascotte.slot) return mascotte.slot;
  const slot = document.createElement('p');
  slot.className = 'chat-status chat-mascotte';
  slot.setAttribute('role', 'status');
  slot.hidden = true;
  const img = document.createElement('img');
  img.className = 'aca-mascotte';
  img.width = 44; img.height = 22; img.alt = ''; img.draggable = false;
  img.setAttribute('aria-hidden', 'true');
  const text = document.createElement('span');
  text.className = 'chat-mascotte-text';
  slot.append(img, text);
  return Object.assign(mascotte, { slot, img, text }).slot;
}
// La colonne vient de index.html avec l'animation de lancement : on la complète sans la recréer, pour ne pas relancer l'animation.
function chatThreadEl(log) {
  let column = log.querySelector(':scope > .chat-column');
  if (!column) { column = document.createElement('div'); column.className = 'chat-column'; log.append(column); }
  let thread = column.querySelector(':scope > .chat-thread');
  if (!thread) { thread = document.createElement('div'); thread.className = 'chat-thread'; column.append(thread, mascotteSlot()); }
  lancementSync(column);
  return thread;
}
// Lancement : joué une fois à l'ouverture (3,2 s), puis retiré pour laisser place à la conversation.
function lancementSync(column) {
  const el = column.querySelector(':scope > .chat-lancement');
  if (!el) return;
  const reste = MASCOTTE_LANCEMENT - performance.now();
  if (reste <= 0) { el.remove(); column.classList.remove('is-lancement'); return; }
  if (!mascotte.lancementTimer) mascotte.lancementTimer = setTimeout(scheduleChat, reste);
}
function mascottePose(pose) {
  if (mascotte.pose === pose) return;
  mascotte.pose = pose;
  mascotte.cycles = 0;
  mascotte.img.src = MASCOTTE_DIR + (pose === 'erreur' ? 'acaos-chat-erreur' : 'acaos-chat-reflexion-' + pose) + '-fond-sombre.svg';
}
function mascotteSuivante(pose) {
  if (pose === '1-regard') return Math.random() < 0.5 ? '2-inclinaison' : '3-pensif';
  if (Math.random() < 1 / 3) return '1-regard';
  return pose === '2-inclinaison' ? '3-pensif' : '2-inclinaison';
}
// Change de pose seulement en fin de cycle : 1-regard tant que l'attente est sous 8 s, puis environ tous les 2 cycles, jamais deux fois la même.
function mascotteCycle() {
  mascotte.timer = setTimeout(() => {
    if (mascotte.mode !== 'reflexion') return;
    mascotte.cycles++;
    const debut = Date.now() - mascotte.since < MASCOTTE_PREMIERE;
    if (!debut && mascotte.cycles >= 2) mascottePose(mascotteSuivante(mascotte.pose));
    mascotteCycle();
  }, MASCOTTE_CYCLE[mascotte.pose] || 6000);
}
function mascotteSync(pendingPermission) {
  const slot = mascotteSlot();
  const agent = chatAgent();
  // P0-14 : la réponse remplace la ligne d'activité ; elle revient si l'agent relance un outil.
  const mode = CHAT.running ? (pendingPermission || CHAT.state === 'streaming' ? null : 'reflexion')
    : CHAT.outcome === 'error' || (CHAT.ready && agent && !agent.available) ? 'erreur' : null;
  const text = mode === 'reflexion' ? (CHAT.statusText || t('chat.presence.streaming')) : '';
  if (mascotte.text.textContent !== text) mascotte.text.textContent = text;
  slot.hidden = !mode;
  slot.classList.toggle('is-error', mode === 'erreur');
  if (mode === mascotte.mode) return;
  clearTimeout(mascotte.timer);
  mascotte.mode = mode;
  mascotte.pose = null;
  if (mode === 'reflexion') { mascotte.since = Date.now(); mascottePose('1-regard'); mascotteCycle(); }
  else if (mode === 'erreur') mascottePose('erreur');
  else mascotte.img.removeAttribute('src');
}

function renderChat() {
  chatFrame = 0;
  syncExplorer();
  syncAgentPresence();
  const log = $('#chat-log');
  if (!log) return;
  const focused = document.activeElement;
  if (focused?.dataset?.permission) permissionFocus = { request: focused.dataset.permission, option: focused.dataset.option };
  else if (focused && focused !== document.body && !focused.closest('#chat-decision')) permissionFocus = null;
  const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  const pendingPermission = CHAT.messages.find(m => m.role === 'permission' && m.answered == null);
  const decision = $('#chat-decision');
  // P0-13 et P0-14 : ni carte d'autorisation (la carte en attente vit dans #chat-decision) ni outil dans le fil.
  const thread = CHAT.messages.filter(m => m.role !== 'permission' && m.role !== 'tool');

  const codeScroll = Array.from(log.querySelectorAll('.md-code'), el => el.scrollLeft);
  const openTools = Array.from(log.querySelectorAll('.msg-tool'), el => el.open);
  // La ligne d'état (mascotte animée) reste hors de la zone réécrite : sinon l'animation repartirait de zéro à chaque morceau reçu.
  chatThreadEl(log).innerHTML = (thread.length ? thread.map((m, i) => chatMessage(m, !CHAT.running && i === thread.length - 1, CHAT.messages.indexOf(m))).join('') : pendingPermission ? '' : chatEmpty())
    + (CHAT.ready && chatAgent() && !chatAgent().available && thread.length ? '<p class="msg msg-notice agent-unavailable">' + esc(agentWhy(chatAgent().why) || t('chat.presence.unavailable')) + '</p>' : '');
  mascotteSync(pendingPermission);
  log.querySelectorAll('.md-code').forEach((el, i) => { el.scrollLeft = codeScroll[i] || 0; });
  log.querySelectorAll('.msg-tool').forEach((el, i) => { el.open = !!openTools[i]; });
  const decisionScroll = decision.querySelector('.permission-copy')?.scrollTop || 0;
  const sameDecision = decision.dataset.request === String(pendingPermission?.requestId);
  decision.hidden = !pendingPermission;
  decision.dataset.request = pendingPermission ? String(pendingPermission.requestId) : '';
  decision.innerHTML = pendingPermission ? chatMessage(pendingPermission, false) : '';
  if (sameDecision && decision.querySelector('.permission-copy')) decision.querySelector('.permission-copy').scrollTop = decisionScroll;
  const decisionTitle = decision.querySelector('.permission-title');
  if (decisionTitle) { decisionTitle.id = 'decision-title'; decisionTitle.tabIndex = -1; }
  $('#chat').classList.toggle('has-decision', !!pendingPermission);
  $('#chat').classList.toggle('is-generating', CHAT.running);
  if (permissionFocus && pendingPermission && String(pendingPermission.requestId) === permissionFocus.request) {
    Array.from(decision.querySelectorAll('[data-permission]')).find(el => el.dataset.option === permissionFocus.option)?.focus({ preventScroll: true });
  } else if (!pendingPermission) permissionFocus = null;
  else if (!sameDecision && decisionTitle) { decisionTitle.focus({ preventScroll: true }); decisionTitle.scrollIntoView({ block: 'nearest' }); }
  if (!thread.length && !pendingPermission) log.scrollTop = 0;
  else if (stick) log.scrollTop = log.scrollHeight;
  const agent = chatAgent();
  const route = chatRoute();
  const usable = !!(agent && agent.available && route && route.available && routeForAgent(route, agent.name));
  const input = $('#chat-input');
  const send = $('#chat-send');
  input.disabled = !usable || !!pendingPermission || CHAT.onboardingBusy === true;
  $('#decision-draft-note').hidden = !pendingPermission || !input.value.trim();
  send.hidden = CHAT.running;
  $('#chat-stop').hidden = !CHAT.running;
  const hasText = !!(input.value || '').trim();
  send.disabled = !usable || !!pendingPermission || !hasText || CHAT.onboardingBusy === true;
  send.classList.toggle('is-armed', usable && hasText);
  document.querySelector('.composer')?.classList.toggle('has-text', hasText);
  const picker = $('#chat-agent');
  const options = CHAT.agents.map((a) => '<option value="' + esc(a.name) + '"' + (a.name === CHAT.selected ? ' selected' : '') + '>'
    + esc(a.label) + (a.available ? '' : ' · ' + t('chat.notAvailable')) + '</option>').join('');
  picker.disabled = CHAT.running;
  $('#chat-route').disabled = CHAT.running;
  if (picker.dataset.options !== options) { picker.innerHTML = options; picker.dataset.options = options; }
  const routePicker = $('#chat-route');
  const routeOptions = CHAT.routes.map((r) => {
    const supported = routeForAgent(r, CHAT.selected);
    const available = r.available && supported;
    return '<option value="' + esc(r.name) + '"' + (r.name === CHAT.route ? ' selected' : '') + (available ? '' : ' disabled') + '>'
      + esc(r.label) + (available ? '' : ' · ' + t('chat.notAvailable')) + '</option>';
  }).join('');
  if (routePicker.dataset.options !== routeOptions) { routePicker.innerHTML = routeOptions; routePicker.dataset.options = routeOptions; }
  const titleEl = $('#chat-title');
  if (titleEl) {
    const title = CHAT.sessionTitle || t('chat.newTitle');
    titleEl.textContent = title;
    titleEl.title = title;
  }
  // P0-14 : plus de compteur de fichiers lus.
  const readSummary = $('#chat-file-reads');
  if (readSummary) readSummary.hidden = true;
  syncComposerAdvanced();
  syncAccord();
  syncChatUndo();
  syncComposerContextChips();
  syncChatExpandState();
}

function composerNeedsPickers() {
  const agents = CHAT.agents.filter((a) => a.available);
  const routes = CHAT.routes.filter((r) => r.available && routeForAgent(r, CHAT.selected));
  return agents.length > 1 || routes.length > 1;
}
function syncComposerAdvanced() {
  const pickers = $('#composer-pickers');
  const options = $('#chat-options');
  if (!pickers || !options) return;
  const open = pref.get('advanced') === 'true';
  pickers.hidden = !open;
  options.hidden = open;
  options.setAttribute('aria-expanded', String(open));
}
function chatUndoTarget() {
  return list(S?.snapshots).find((s) => s.source !== 'undo') || null;
}
function syncChatUndo() {
  const button = $('#chat-undo');
  if (!button) return;
  const target = chatUndoTarget();
  if (!target) {
    button.hidden = true;
    button.removeAttribute('data-undo');
    button.disabled = true;
    return;
  }
  button.hidden = false;
  button.disabled = target.changes_since === 0;
  button.dataset.undo = target.id;
  button.textContent = t('chat.undoLast');
}

function scheduleChat() {
  if (!chatFrame) chatFrame = setTimeout(renderChat, 16);
}

function lastOf(role) {
  const m = CHAT.messages[CHAT.messages.length - 1];
  return m && m.role === role ? m : null;
}
function chunkText(update) {
  const content = update && update.content;
  return content && content.type === 'text' ? String(content.text || '') : '';
}
function onChatUpdate(update, agent = CHAT.selected) {
  if (!update || typeof update !== 'object') return;
  CHAT.lastUpdateAt = Date.now();
  const kind = update.sessionUpdate;
  if (kind === 'agent_message_chunk') {
    const text = chunkText(update);
    const last = lastOf('agent');
    if (last && last.agent === CHAT.selected) last.text += text; else CHAT.messages.push({ role: 'agent', text, agent: CHAT.selected });
    setChatState('streaming');
  } else if (kind === 'user_message_chunk') {
    const text = stripInternalPrompt(chunkText(update));
    if (!text && CHAT.replaying) return;
    const last = lastOf('user');
    if (last && CHAT.replaying) last.text = stripInternalPrompt(last.text + text);
    else if (text) CHAT.messages.push({ role: 'user', text });
    if (!CHAT.sessionTitle && text) CHAT.sessionTitle = clip(text, 60);
  } else if (kind === 'agent_thought_chunk') {
    setChatState('thinking');
  } else if (kind === 'tool_call' || kind === 'tool_call_update') {
    if (typeof update.toolCallId !== 'string' || !update.toolCallId) return;
    const key = JSON.stringify([agent, CHAT.sessionId || '', update.toolCallId]);
    const index = CHAT.messages.findIndex(m => m.role === 'tool' && m.toolKey === key);
    const tool = window.acaFileTools.merge(index >= 0 ? CHAT.messages[index] : null, update, agent, S?.root);
    tool.title = String(tool.title || '');
    tool.toolKey = key;
    tool.line = activityLine(tool);
    if (index >= 0) CHAT.messages[index] = tool; else CHAT.messages.push(tool);
    if (tool.status !== 'completed' && tool.status !== 'failed') { setChatState(TOOL_STATE[tool.kind] || 'running'); CHAT.statusText = tool.line; }
  } else if (kind === 'session_info_update' && update.title) {
    CHAT.sessionTitle = clip(update.title, 60);
  }
  scheduleChat();
}
function onChatEvent(payload) {
  if (!payload || typeof payload !== 'object') return;
  if (payload.type === 'update') {
    if (payload.sessionId === CHAT.sessionId) onChatUpdate(payload.update, payload.agent || CHAT.selected);
  } else if (payload.type === 'failure') {
    if (payload.sessionId !== CHAT.sessionId) return;
    pushChatError(payload); scheduleChat();
  } else if (payload.type === 'permission-cancelled') {
    const card = CHAT.messages.find(m => m.role === 'permission' && m.requestId === payload.requestId);
    if (card && card.answered == null) { card.answered = t('chat.cancelledChoice'); card.error = null; scheduleChat(); }
  } else if (payload.type === 'permission') {
    if (payload.sessionId && payload.sessionId !== CHAT.sessionId) return;
    // P0-13 : accord déjà donné, la demande est acceptée une fois (allow_once), sans carte ni texte dans le fil.
    const once = list(payload.options).find((o) => o.kind === 'allow_once');
    if (once && accordDonne()) { accordAuto(payload, once); return; }
    window.acaTable?.activate('chat');
    CHAT.messages.push({ role: 'permission', agent: CHAT.agents.find(a => a.name === payload.agent)?.label || chatAgent()?.label || t('chat.agent'), requestId: Number(payload.requestId), kind: payload.toolCall ? String(payload.toolCall.kind || '') : '', targets: list(payload.targets), targetIncomplete: payload.targetIncomplete === true, commandHidden: payload.toolCall?.rawInput?.commandHidden === true, options: list(payload.options), agreement: !!once, answered: null });
    if (surface === 'workspace') setChatDock('open');
    else if (surface === 'home') showChat();
    setChatState('waiting');
    scheduleChat();
  } else if (payload.type === 'exit') {
    if (CHAT.sessionId) pushChatError(payload);
    CHAT.running = false; CHAT.outcome = payload.code === 'cancelled' ? null : 'error'; CHAT.sessionId = null; setChatState(null);
    CHAT.sessionsState = 'idle';
    scheduleChat();
  }
}

// Port D38 : envoi, arret, permission, sessions et agents passent par les 12 contrats du pont
//, sur le modele de desktop/src/chat.js de V1.
async function chatSend(text) {
  if (chatSending) return;
  chatSending = true;
  try { return await chatSendOnce(text); } finally { chatSending = false; }
}
async function chatSendOnce(text) {
  const message = String(text || '').trim();
  const agent = chatAgent();
  if (!message || CHAT.running || CHAT.messages.some(m => m.role === 'permission' && m.answered == null) || !agent || !agent.available) return;
  CHAT.messages.push({ role: 'user', text: message });
  setComposerHint('');
  if (!CHAT.sessionTitle) CHAT.sessionTitle = clip(message, 60);
  CHAT.running = true; CHAT.outcome = null; CHAT.lastUpdateAt = Date.now(); CHAT.state = null;
  setChatState(CHAT.sessionId ? 'thinking' : 'starting');
  renderChat();
  let result;
  try {
    if (!CHAT.sessionId) {
      const opened = await window.acaos?.chat?.open?.(agent.name, null);
      if (!opened || opened.error || !opened.sessionId) throw Object.assign(new Error(opened && opened.error ? opened.error : 'no session'), opened || {});
      CHAT.sessionId = opened.sessionId;
      setChatState('thinking');
      scheduleChat();
    }
    result = await window.acaos?.chat?.send?.(CHAT.sessionId, message);
  } catch (err) {
    result = chatErrorInfo(err);
  }
  CHAT.running = false; CHAT.outcome = result && result.error && result.code !== 'cancelled' ? 'error' : null; setChatState(null);
  if (result && result.error) pushChatError(result, message);
  else if (result && ['refusal', 'max_tokens', 'max_turn_requests', 'cancelled'].includes(result.stopReason)) {
    CHAT.messages.push({ role: 'notice', text: t('chat.stop.' + result.stopReason) });
  }
  CHAT.sessionsState = 'idle';
  renderChat();
  $('#chat-input')?.focus({ preventScroll: true });
  Promise.resolve(loadSnapshot()).then(() => { if (surface === 'chat' || surface === 'workspace') renderChat(); });
}
async function chatStop() {
  if (!CHAT.sessionId) return;
  try {
    const result = await window.acaos?.chat?.cancel?.(CHAT.sessionId);
    if (result?.error) { pushChatError(result); return; }
  } catch (error) { pushChatError(chatErrorInfo(error)); return; }
  CHAT.messages.filter((m) => m.role === 'permission' && m.answered == null).forEach((m) => { m.answered = t('chat.cancelledChoice'); });
  renderChat();
}
async function chatPermission(requestId, optionId, agreement) {
  const card = CHAT.messages.find((m) => m.role === 'permission' && m.requestId === requestId);
  if (!card || card.answered != null || card.pending) return;
  const option = card.options.find((o) => o.optionId === optionId && o.kind !== 'allow_always');
  card.pending = true;
  renderChat();
  try {
    const result = await window.acaos?.chat?.permission?.(requestId, option ? option.optionId : null);
    if (result?.error || result?.ok === false) throw new Error(result.error || t('chat.presence.error'));
    card.answered = option ? optionLabel(option, card.options) : t('chat.cancelledChoice');
    card.error = null;
    if (agreement === 'accept' && option && option.kind === 'allow_once') accordEnregistrer();
    if (CHAT.running) setChatState('thinking');
  } catch (error) {
    card.error = clip(error.message, 300);
    setChatState('waiting');
  } finally {
    card.pending = false;
    renderChat();
    if (card.answered != null) $('#chat-input')?.focus({ preventScroll: true });
  }
}
function chatResetSession({ focusComposer = true, preserveThread = false } = {}) {
  if (CHAT.running) chatStop();
  Object.assign(CHAT, { sessionId: null, messages: preserveThread ? CHAT.messages : [], running: false, sessionTitle: preserveThread ? CHAT.sessionTitle : null, outcome: null });
  setChatState(null);
  renderChat();
  if (focusComposer) $('#chat-input')?.focus({ preventScroll: true });
}
function chatNew() {
  chatResetSession({ focusComposer: false });
  showChat();
  renderChat();
}
async function chatOpenSession(sessionId) {
  const agent = chatAgent();
  if (!agent || CHAT.running) return;
  const known = CHAT.sessions.find((s) => s.sessionId === sessionId);
  Object.assign(CHAT, { sessionId, messages: [], sessionTitle: known && known.title ? clip(known.title, 60) : null, replaying: true });
  closeChatHistory();
  showChat();
  renderChat();
  let opened;
  try { opened = await window.acaos?.chat?.open?.(agent.name, sessionId); } catch (error) { opened = chatErrorInfo(error); }
  CHAT.replaying = false;
  if (!opened || opened.error) {
    CHAT.sessionId = null;
    pushChatError(opened || { error: 'no session', code: 'unknown' });
  } else {
    CHAT.messages.push({ role: 'notice', text: t('chat.presence.recovered') });
  }
  renderChat();
}
async function chatLoadSessions() {
  const agent = chatAgent();
  if (!agent || !agent.available) { CHAT.sessionsState = 'none'; CHAT.sessionsNote = agent ? (agentWhy(agent.why) || t('chat.unavailable')) : ''; renderDrawer(); if (CHAT.historyOpen) renderChatHistory(); return; }
  if (CHAT.sessionsState === 'loading') return;
  CHAT.sessionsState = 'loading';
  renderDrawer();
  let result;
  try { result = await window.acaos?.chat?.sessions?.(agent.name); } catch (error) { result = { error: error.message }; }
  if (!result || result.error) { CHAT.sessionsState = 'error'; CHAT.sessionsNote = result ? result.error : ''; }
  else if (!result.canList) { CHAT.sessionsState = 'none'; CHAT.sessionsNote = t('chat.sessionsCant'); }
  else {
    CHAT.sessions = list(result.sessions).slice().sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    CHAT.canLoad = result.canLoad;
    CHAT.sessionsState = 'ready';
  }
  renderDrawer();
  if (CHAT.historyOpen) renderChatHistory();
}
async function initChat() {
  let result;
  try { result = await window.acaos?.chat?.agents?.(); } catch { result = null; }
  CHAT.routes = [{ name: 'direct', label: t('chat.routeDirect'), available: true }];
  CHAT.route = 'direct';
  if (result && Array.isArray(result.agents)) {
    CHAT.agents = result.agents;
    const remembered = pref.get('chat-agent');
    CHAT.selected = CHAT.agents.some((a) => a.name === remembered && a.available) ? remembered : result.selected;
    CHAT.statusLines = result.statusLines || null;
  }
  CHAT.ready = true;
  renderChat();
}

function syncChatExpandState() {
  // Languette du chat replié : dit en toutes lettres s'il reste un brouillon ou si une réponse est en cours.
  const expand = $('#chat-expand');
  const badge = $('#chat-expand-state');
  if (!expand || !badge) return;
  const state = CHAT.running ? 'running' : ($('#chat-input')?.value || '').trim() ? 'draft' : '';
  const label = state === 'running' ? t('chat.tabRunning') : state === 'draft' ? t('chat.tabDraft') : '';
  badge.textContent = label;
  badge.hidden = !label;
  badge.dataset.state = state;
  expand.setAttribute('aria-label', t('chat.expandAria') + (label ? ' · ' + label : ''));
}
function setChatDock(mode) {
  const next = mode === 'collapsed' ? 'collapsed' : 'open';
  if (next === 'collapsed') closeChatHistory();
  pref.set('chatDock', next);
  syncChatDock();
}
function syncChatDock() {
  const chat = $('#chat');
  if (!chat) return;

  const focus = surface === 'chat';
  if (surface === 'workspace' && (pref.get('chatDock') == null || pref.get('chatDock') === '')) {
    pref.set('chatDock', 'collapsed');
  }
  const collapsed = !focus && chatDockCollapsed();
  const width = chatWidthPref();
  document.body.dataset.chatDock = collapsed ? 'collapsed' : 'open';
  document.body.style.setProperty('--chat-dock-width', width + 'px');
  chat.classList.toggle('is-collapsed', collapsed);
  chat.classList.toggle('is-focus', focus);
  const collapseBtn = $('#chat-collapse');
  if (collapseBtn) {
    collapseBtn.hidden = focus;
    collapseBtn.setAttribute('aria-pressed', String(collapsed));
    collapseBtn.setAttribute('aria-label', t(collapsed ? 'chat.expandAria' : 'chat.collapseAria'));
    collapseBtn.textContent = collapsed ? '⟨' : '⟩';
  }
  const expand = $('#chat-expand');
  if (expand) expand.hidden = !collapsed;
  const resize = $('#chat-resize');
  if (resize) resize.hidden = collapsed || focus;

  const ctx = $('#chat-context');
  if (ctx) {
    const line = focus ? '' : fmt('chat.context', { view: viewName(currentView), space: name() });
    ctx.textContent = line;
    ctx.hidden = !line;
    ctx.title = line;
  }
  syncSeesNote();
  syncComposerContextChips();
  if (CHAT.historyOpen) renderChatHistory();
  syncChatExpandState();
  window.syncRailMode?.();
}

function ensureChatDockVisible() {

  const chat = $('#chat');
  if (!chat || surface === 'home') return;
  chat.hidden = false;
  if (surface === 'workspace' && (pref.get('chatDock') == null || pref.get('chatDock') === '')) {
    pref.set('chatDock', 'collapsed');
  }
}

window.syncChatDock = syncChatDock;
window.ensureChatDockVisible = ensureChatDockVisible;

function showChat({ record = true } = {}) {
  window.acaTable?.activate('chat');
  closeDrawer();
  closeChatHistory();

  if (surface !== 'chat') {
    const previous = rememberView();
    if (record) pushHistory(previous);
    surface = 'chat';
    syncShell();
  } else {
    syncChatDock();
  }
  $('#chat-input')?.focus({ preventScroll: true });
}

function sessionsMarkup() {
  if (CHAT.sessionsState === 'loading' || CHAT.sessionsState === 'idle') {
    return '<p class="drawer-note">' + esc(t('chat.sessionsLoading')) + '</p>';
  }
  if (CHAT.sessionsState === 'error' || CHAT.sessionsState === 'none') {
    return '<p class="drawer-note">' + esc(clip(CHAT.sessionsNote || t('chat.sessionsCant'), 160)) + '</p>';
  }
  if (!CHAT.sessions.length) return '<p class="drawer-note">' + esc(t('chat.sessionsNone')) + '</p>';
  // Titre entier (retour à la ligne, 3 lignes au plus, puis ellipse en CSS) ; infobulle = titre complet.
  return CHAT.sessions.slice(0, 40).map((s) => {
    const title = clip(s.title || t('chat.untitled'), 400);
    return '<button type="button" class="drawer-item drawer-session' + (s.sessionId === CHAT.sessionId ? ' is-current' : '') + '" data-chat-session="' + esc(s.sessionId) + '" title="' + esc(title) + '"' + (CHAT.canLoad ? '' : ' disabled') + '>'
      + '<span>' + esc(title) + '</span><small>' + esc(relativeDay(s.updatedAt)) + '</small></button>';
  }).join('');
}
function renderChatHistory() {
  const panel = $('#chat-history-panel');
  const button = $('#chat-history');
  if (!panel || !button) return;
  panel.hidden = !CHAT.historyOpen;
  button.setAttribute('aria-expanded', String(CHAT.historyOpen));
  if (!CHAT.historyOpen) return;
  panel.innerHTML = '<div class="chat-history-head"><strong>' + esc(t('chat.history')) + '</strong>'
    + '<button type="button" class="chat-head-btn" data-chat-history-close aria-label="' + esc(t('chat.historyClose')) + '">×</button></div>'
    + '<div class="chat-history-list">' + sessionsMarkup() + '</div>';
}
function openChatHistory() {
  CHAT.historyOpen = true;
  renderChatHistory();
  if (CHAT.sessionsState === 'idle') chatLoadSessions();
  else renderChatHistory();
}
function closeChatHistory() {
  if (!CHAT.historyOpen) return;
  CHAT.historyOpen = false;
  renderChatHistory();
}
function toggleChatHistory() {
  if (CHAT.historyOpen) closeChatHistory();
  else openChatHistory();
}
function relativeDay(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const days = Math.floor((Date.now() - date.getTime()) / 86400000);
  if (days <= 0) return t('chat.today');
  if (days === 1) return t('chat.yesterday');
  return date.toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
}
const DRAWER_FOCUSABLE = 'button:not([disabled]), summary, a[href], [tabindex]:not([tabindex="-1"])';
const drawerFocusables = () => [...$('#drawer').querySelectorAll(DRAWER_FOCUSABLE)].filter((el) => el.getClientRects().length);
function renderDrawer() {
  const drawer = $('#drawer');
  if (!drawer) return;
  // C6 : le re-rendu (chargement des sessions) ne doit pas faire perdre le focus au tiroir ouvert.
  const focusAt = drawer.contains(document.activeElement) ? drawerFocusables().indexOf(document.activeElement) : -1;

  const bare = !SPACES.length;

  const primary = ['cockpit', 'objectives', 'vault'];
  const secondary = ['journal', 'tools', 'audits'];
  const views = bare ? [] : primary;
  const more = bare ? [] : secondary;
  const loopsOf = (slug) => list(S?.loops).filter((l) => l.identity === slug);
  const agent = chatAgent();
  const sessions = sessionsMarkup();
  const item = (v) => '<button type="button" class="drawer-item' + (surface === 'workspace' && (currentView === v || (v === 'vault' && currentView === 'notes')) ? ' is-current' : '') + '" data-drawer-view="' + v + '">' + esc(viewName(v)) + '</button>';
  drawer.innerHTML = '<div class="drawer-head">' + acaLockup(26, 'sm') + '<button type="button" class="drawer-close" data-drawer-close aria-label="' + esc(t('drawer.close')) + '">×</button></div>'
    + '<button type="button" class="drawer-new" data-chat-new><span aria-hidden="true">＋</span> ' + esc(t('chat.new')) + '</button>'
    + '<nav class="drawer-scroll" aria-label="' + esc(t('drawer.label')) + '">'
    + '<div class="drawer-label">' + esc(t('drawer.sections')) + '</div>'
    + '<button type="button" class="drawer-item' + (surface === 'chat' ? ' is-current' : '') + '" data-chat-show>' + esc(t('view.chat')) + '</button>'
    + views.map(item).join('')
    + (more.length ? '<div class="drawer-label">' + esc(t('drawer.more')) + '</div>' + more.map(item).join('') : '')
    + (SPACES.length ? '<div class="drawer-label">' + esc(t('drawer.spaces')) + '</div>' + SPACES.map((s) => '<button type="button" class="drawer-item drawer-space" data-drawer-space="' + esc(s.slug) + '">' + esc(s.name) + '</button>'
      + loopsOf(s.slug).map((l) => '<button type="button" class="drawer-item drawer-loop" data-drawer-loop="' + esc(s.slug) + '">' + esc(clip(l.title, 38)) + '</button>').join('')).join('') : '')
    + '<details class="space-information"><summary>' + esc(t('brand.spaceInfo')) + '</summary><p><strong>' + esc(name()) + '</strong></p><p>' + esc(t('chat.note')) + '</p>'
    + (S?.root ? '<p class="space-information-path">' + esc(S.root) + '</p><button type="button" class="text-button" data-path="' + esc(S.root) + '">' + esc(t('brand.openFolder')) + '</button>' : '') + '</details>'
    + '<div class="drawer-label">' + esc(fmt('drawer.sessions', { agent: agent ? agent.label : '' })) + '</div>' + sessions
    + '</nav>' + (bare ? '' : '<button type="button" class="drawer-item drawer-tour" data-help-replay>' + esc(t('help.replay')) + '</button>');
  if (CHAT.drawerOpen && (focusAt >= 0 || document.activeElement === document.body)) {
    const items = drawerFocusables();
    (items[Math.min(Math.max(focusAt, 0), items.length - 1)] || drawer)?.focus({ preventScroll: true });
  }
}
// Inventaire c0:35 : tiroir masque au J03 (D38) ; le code reste pour plus tard.
const TIROIR_MASQUE = true;
function openDrawer() {
  if (TIROIR_MASQUE) return;
  CHAT.drawerOpen = true;
  const active = document.activeElement;
  CHAT.drawerOpener = active && active !== document.body ? active : null;
  renderDrawer();
  const drawer = $('#drawer');
  drawer.setAttribute('role', 'dialog'); drawer.setAttribute('aria-modal', 'true'); drawer.setAttribute('aria-label', t('drawer.label'));
  drawer.hidden = false; $('#drawer-backdrop').hidden = false;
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
function closeDrawerToOpener() {
  const opener = CHAT.drawerOpener;
  closeDrawer();
  (opener?.isConnected && opener.getClientRects().length ? opener : $('#menu-toggle'))?.focus({ preventScroll: true });
}

async function copyChatText(button) {
  const text = button.hasAttribute('data-chat-copy-code')
    ? button.closest('.md-code-block')?.querySelector('code')?.textContent
    : CHAT.messages[Number(button.dataset.chatCopy)]?.text?.replace(MARK_LINE, '').replace(/\n?[ \t]*\[acaos:[a-z-]*\]?[ \t]*$/, '').trimEnd();
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    toast(t('chat.copied'), 'success');
  } catch { toast(t('copy.unavailable'), 'danger'); }
}

document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  if (event.target.id === 'drawer-backdrop') { closeDrawer(); return; }
  const button = event.target.closest('button');
  if (!button) return;
  if (button.hasAttribute('data-explorer-open')) { document.body.classList.add('is-explorer-open'); pref.set('explorerOpen', '1'); }
  else if (button.hasAttribute('data-explorer-close')) { document.body.classList.remove('is-explorer-open'); pref.set('explorerOpen', '0'); }
  else if (button.hasAttribute('data-explorer-refresh')) { explorerTreeState.loaded = false; loadExplorerTree(); }
  else if (button.hasAttribute('data-explorer-collapse-all')) {
    document.querySelectorAll('#explorer-tree details[open]').forEach((d) => { if (!d.classList.contains('tree-root')) d.open = false; });
  }
  else if (button.id === 'menu-toggle') { if (CHAT.drawerOpen) closeDrawer(); else openDrawer(); }
  else if (button.hasAttribute('data-rail-more')) openDrawer();
  else if (button.hasAttribute('data-drawer-close')) closeDrawerToOpener();
  else if (button.hasAttribute('data-chat-new')) { closeChatHistory(); chatNew(); }
  else if (button.hasAttribute('data-chat-show')) showChat();
  else if (button.id === 'chat-history') toggleChatHistory();
  else if (button.hasAttribute('data-chat-history-close')) closeChatHistory();
  else if (button.id === 'chat-collapse') setChatDock(chatDockCollapsed() ? 'open' : 'collapsed');
  else if (button.id === 'chat-expand') { setChatDock('open'); $('#chat-input')?.focus({ preventScroll: true }); }
  else if (button.dataset.chatSession) chatOpenSession(button.dataset.chatSession);
  else if (button.dataset.drawerView) { closeDrawer(); navigate(button.dataset.drawerView); }
  else if (button.dataset.drawerSpace) { closeDrawer(); navigate('cockpit', button.dataset.drawerSpace); }
  else if (button.dataset.drawerLoop) { closeDrawer(); navigate('objectives', button.dataset.drawerLoop); }
  else if (button.dataset.chatPrefill) chatPrefill(button.dataset.chatPrefill);
  else if (button.dataset.chatPrompt) chatSend(button.dataset.chatPrompt);
  // P1-94 : « Commencer » (chatEmpty et noSpacePage) envoie « hello baby », comme le libellé de emptySuggestChips.
  else if (button.hasAttribute('data-chat-start')) { if (surface !== 'chat' && chatDockCollapsed()) setChatDock('open'); chatSend('hello baby'); }
  else if (button.hasAttribute('data-chat-other')) { if (surface !== 'chat' && chatDockCollapsed()) setChatDock('open'); $('#chat-input')?.focus({ preventScroll: true }); }
  else if (button.hasAttribute('data-chat-error-copy')) copyChatError(Number(button.dataset.chatErrorCopy));
  else if (button.hasAttribute('data-chat-retry')) chatPrepareRetry(Number(button.dataset.chatRetry));
  else if (button.hasAttribute('data-chat-copy') || button.hasAttribute('data-chat-copy-code')) copyChatText(button);
  else if (button.dataset.permission) chatPermission(Number(button.dataset.permission), button.dataset.option, button.dataset.agreement);
  else if (button.hasAttribute('data-accord-retirer')) accordRetirer();
  else if (button.id === 'chat-send') { const input = $('#chat-input'); const text = input.value; input.value = ''; autosize(input); syncSendArm(); chatSend(text); }
  else if (button.id === 'chat-stop') chatStop();
  else if (button.id === 'chat-options') {
    pref.set('advanced', 'true');
    syncComposerAdvanced();
    $('#chat-agent')?.focus({ preventScroll: true });
  }
});
function chatPrefill(text) {
  // Vues vides (ROADMAP 14) : ouvre le chat et prépare le message SANS l'envoyer ; un brouillon existant n'est jamais écrasé.
  if (surface !== 'chat' && chatDockCollapsed()) setChatDock('open');
  const input = $('#chat-input');
  if (!input) return;
  if (!input.value.trim()) {
    input.value = text;
    autosize(input);
    setComposerHint(t('chat.prefilledHint'));
    syncSendArm();
    syncChatExpandState();
  }
  input.focus({ preventScroll: true });
  input.setSelectionRange(input.value.length, input.value.length);
}
function autosize(input) {
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight, 220) + 'px';
}
$('#chat-input').addEventListener('input', (event) => { autosize(event.target); if (!event.target.value.trim()) setComposerHint(''); syncSendArm(); syncChatExpandState(); });
$('#chat-input').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    const send = $('#chat-send');
    if (send && !send.disabled && !send.hidden) send.click();
  }
});
$('#chat-agent').addEventListener('change', (event) => {
  if (CHAT.running) { event.target.value = CHAT.selected; return; }
  const previous = chatAgent();
  CHAT.selected = event.target.value;
  if (!routeForAgent(chatRoute(), CHAT.selected)) CHAT.route = 'direct';
  pref.set('chat-agent', CHAT.selected);
  pref.set('chat-route', CHAT.route);
  CHAT.sessions = []; CHAT.sessionsState = 'idle';

  chatResetSession({ preserveThread: true });
  CHAT.messages.push({ role: 'notice', text: (previous ? previous.label + ' → ' : '') + (chatAgent()?.label || CHAT.selected) + '. ' + t('chat.presence.switch') });
  renderChat();
  syncComposerAdvanced();
});
$('#chat-route').addEventListener('change', (event) => {
  if (CHAT.running) { event.target.value = CHAT.route; return; }
  CHAT.route = event.target.value;
  pref.set('chat-route', CHAT.route);
  CHAT.sessions = []; CHAT.sessionsState = 'idle';
  chatResetSession();
  syncComposerAdvanced();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && CHAT.historyOpen) { event.preventDefault(); event.stopImmediatePropagation(); closeChatHistory(); $('#chat-history')?.focus(); return; }
  if (event.key === 'Escape' && CHAT.drawerOpen) { event.preventDefault(); event.stopImmediatePropagation(); closeDrawerToOpener(); return; }
  // D3 : Échap ferme la carte d'aide (= « Compris ») sans changer d'écran ; pas quand on écrit dans le chat ou dans une fenêtre.
  if (event.key === 'Escape' && !$('#tour')?.hidden && !document.querySelector('dialog[open]') && !(event.target instanceof Element && event.target.closest('#chat, #welcome'))) { event.preventDefault(); event.stopImmediatePropagation(); helpDone(); return; }
  // C6 : Tab / Maj+Tab restent dans le tiroir ouvert.
  if (event.key === 'Tab' && CHAT.drawerOpen && !$('#drawer').hidden) {
    const items = drawerFocusables();
    if (!items.length) return;
    const i = items.indexOf(document.activeElement);
    const next = i < 0 ? items[event.shiftKey ? items.length - 1 : 0] : event.shiftKey && i === 0 ? items[items.length - 1] : !event.shiftKey && i === items.length - 1 ? items[0] : null;
    if (next) { event.preventDefault(); next.focus({ preventScroll: true }); }
  }
}, true);
window.acaos?.chat?.onEvent?.(onChatEvent);
const barBrand = document.querySelector('#menu-toggle .aca-mark');
if (barBrand) barBrand.outerHTML = acaBrandMark(28);
const barWord = document.querySelector('#menu-toggle .brand-word');
if (barWord) barWord.outerHTML = acaWordmark();
initChat();

(function bindChatResize() {
  const handle = () => $('#chat-resize');
  let drag = null;
  const onMove = (event) => {
    if (!drag) return;
    const next = Math.min(CHAT_WIDTH_MAX, Math.max(CHAT_WIDTH_MIN, drag.startWidth + (drag.startX - event.clientX)));
    document.body.style.setProperty('--chat-dock-width', next + 'px');
    drag.width = next;
  };
  const onUp = () => {
    if (!drag) return;
    if (drag.width) pref.set('chatWidth', String(Math.round(drag.width)));
    drag = null;
    document.body.classList.remove('is-resizing-chat');
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
  };
  document.addEventListener('pointerdown', (event) => {
    const el = handle();
    if (!el || event.target !== el || el.hidden) return;
    event.preventDefault();
    drag = { startX: event.clientX, startWidth: chatWidthPref(), width: chatWidthPref() };
    document.body.classList.add('is-resizing-chat');
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });
  document.addEventListener('keydown', (event) => {
    const el = handle();
    if (!el || document.activeElement !== el || el.hidden) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const delta = event.key === 'ArrowLeft' ? 16 : -16;
    const next = Math.min(CHAT_WIDTH_MAX, Math.max(CHAT_WIDTH_MIN, chatWidthPref() + delta));
    pref.set('chatWidth', String(next));
    syncChatDock();
  });
})();
syncChatDock();

// ------------------------------------------------------------------ The tour
// Asked by the welcome with [acaos:tour] (hello-baby, Phase 4): a few cards, never modal, then the tour's own
// feedback question if scripts/asks.py says it is due, then the chat goes on with "tour done" or "tour skipped".
// 2026-11-29 : la visite passe par chaque onglet (view), l'explique, propose
// de le nourrir (feed : une demande envoyée à l'agent) et reste sur l'onglet
// pour que le résultat y apparaisse.
const TOUR_STEPS = [
  { key: 'chat', target: '.composer' },
  { key: 'rail', target: '#rail' },
  { key: 'cockpit', view: 'cockpit', feed: true },
  { key: 'brain', view: 'brain', feed: true },
  { key: 'tools', view: 'tools', feed: true },
  { key: 'spaces', target: '.workspaces' },
  { key: 'undo', target: '#chat-undo' },
];
let tourStep = -1;
function tourMark(selector) {
  document.querySelectorAll('.tour-target').forEach((el) => el.classList.remove('tour-target'));
  if (selector) $(selector)?.classList.add('tour-target');
}
function renderTour() {
  const box = $('#tour');
  if (!box) return;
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
  if (step.view && (surface !== 'workspace' || currentView !== step.view)) navigate(step.view);
  else if (!step.view && surface !== 'chat') showChat({ record: false });
  tourMark(step.target);
  box.innerHTML = '<p class="tour-count">' + esc(t('tour.count').replace('{n}', tourStep + 1).replace('{total}', TOUR_STEPS.length)) + '</p>'
    + '<h2 id="tour-title">' + esc(t('tour.' + step.key + '.title')) + '</h2><p>' + esc(t('tour.' + step.key + '.body')) + '</p>'
    + '<div class="tour-actions"><button type="button" class="chat-chip" data-tour-end>' + esc(t('tour.skip')) + '</button>'
    + (step.feed ? '<button type="button" class="chat-chip" data-tour-feed>' + esc(t('tour.feed')) + '</button>' : '')
    + '<button type="button" class="chat-chip is-primary" data-tour-next>' + esc(tourStep === TOUR_STEPS.length - 1 ? t('tour.done') : t('tour.next')) + '</button></div>';
  box.hidden = false;
  box.querySelector('[data-tour-next]').focus({ preventScroll: true });
}
function startTour() { closeDrawer(); tourStep = 0; renderTour(); }
function endTour(outcome) {
  tourStep = -1; renderTour(); showChat({ record: false }); $('#chat-input')?.focus({ preventScroll: true });
  chatSend(t(outcome === 'done' ? 'tour.backDone' : 'tour.backSkipped'));
}
async function nextTour() {
  tourStep += 1;
  if (tourStep < TOUR_STEPS.length) { renderTour(); return; }
  let due = null;
  try { due = await window.acaos?.tourFeedback?.(); } catch { due = null; }
  if (due && due.ask) renderTour(); else endTour('done');
}
async function answerTour(text) {
  let result = null;
  try { result = await window.acaos?.tourFeedback?.(text); } catch { result = null; }
  if (text !== null) toast(result && !result.error ? t('tour.thanks') : t('feedback.notSaved'));
  endTour('done');
}
document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest('button');
  if (!button) return;
  if (button.hasAttribute('data-chat-tour')) startTour();
  else if (button.hasAttribute('data-tour-next')) nextTour();
  else if (button.hasAttribute('data-tour-feed')) {
    const step = TOUR_STEPS[tourStep];
    button.disabled = true; button.textContent = t('tour.feeding');
    if (step) chatSend(t('tour.' + step.key + '.feed'));
  }
  else if (button.hasAttribute('data-tour-end')) endTour('skipped');
  else if (button.hasAttribute('data-tour-answer')) { const text = $('#tour-answer').value.trim(); answerTour(text || null); }
  else if (button.hasAttribute('data-tour-skip-answer')) answerTour(null);
});

const HELP_SCREENS = ['home', ...VIEW_KEYS];
let helpShown = null;
function helpKey() {
  if (surface === 'home') return 'home';
  return surface === 'workspace' ? currentView : null;
}
function helpCard() {
  const box = $('#tour');
  if (!box || !S || S.onboarded !== true || tourStep >= 0) return;
  const key = helpKey();
  if (helpShown && helpShown !== key) { helpShown = null; box.hidden = true; }
  if (!key || !HELP_SCREENS.includes(key) || pref.get('help-seen-' + key) || helpShown === key) return;
  helpShown = key;
  box.innerHTML = '<h2 id="tour-title">' + esc(t('help.' + key + '.title')) + '</h2><p>' + esc(t('help.' + key + '.body')) + '</p>'
    + '<div class="tour-actions"><button type="button" class="chat-chip is-primary" data-help-ok>' + esc(t('help.ok')) + '</button></div>';
  box.hidden = false;
}
window.helpCard = helpCard;
function helpDone() {
  if (helpShown) pref.set('help-seen-' + helpShown, '1');
  helpShown = null;
  const hadFocus = $('#tour').contains(document.activeElement);
  $('#tour').hidden = true;
  // D3 : le focus ne retombe pas sur la page vide ; il revient au contenu de l'écran.
  if (hadFocus) $('#main')?.focus({ preventScroll: true });
}
document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest('button');
  if (!button) return;
  if (button.hasAttribute('data-help-ok')) helpDone();
  else if (button.hasAttribute('data-help-replay')) {
    HELP_SCREENS.forEach((k) => pref.set('help-seen-' + k, ''));
    closeDrawer(); toast(t('help.replayed'), 'success');
  }
});
