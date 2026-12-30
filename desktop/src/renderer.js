// acaOS presentation layer. The existing IPC bridge stays read-only.
// Only visual preferences are persisted, in namespaced browser storage.
let S = null;
// Split across four classic scripts, loaded in order by index.html:
// helpers.js (primitives), i18n.js (strings), views.js (view model and
// markup), renderer.js (this file: state, i18n runtime, navigation,
// events, boot). Globals on purpose: the UI tests drive them directly.
// The interface language follows the OS preference carried by the snapshot
// (`language` in config/preferences.yaml, 'en' by default). Everything
// user-visible goes through I18N: `t` reads a flat key, `fmt` fills the
// `{placeholders}` of a template, `locale()` drives dates and numbers.
const lang = () => (S && S.language === 'fr' ? 'fr' : 'en');
const locale = () => (lang() === 'fr' ? 'fr-FR' : 'en-GB');
// `t` reads one key (falls back to the English table, then to the key
// itself), `fmt` fills its `{placeholders}`.
const t = (key) => {
  const table = I18N[lang()];
  const value = table[key] != null ? table[key] : I18N.en[key];
  return value != null ? value : key;
};
const fmt = (key, params = {}) => String(t(key)).replace(/\{(\w+)\}/g, (whole, name) => (params[name] === undefined ? whole : String(params[name])));
const num = (value) => new Intl.NumberFormat(locale()).format(Number(value) || 0);
// Lookups whose miss must fall back to the raw data value (an unknown kind
// is displayed as is, never as a translation key).
const viewName = (view) => t('view.' + view);
const kindName = (kind) => {
  const key = 'kind.' + kind;
  const value = I18N[lang()][key] != null ? I18N[lang()][key] : I18N.en[key];
  return value != null ? value : kind;
};
// Static index.html labels, applied again at each snapshot: text nodes for
// data-i18n (only the leading one when the element carries markup), innerHTML
// for data-i18n-html, attributes for the -aria/-placeholder/-title variants.
function setI18nText(element, text) {
  if (!element.childElementCount) { element.textContent = text; return; }
  const first = element.firstChild;
  if (first && first.nodeType === Node.TEXT_NODE) first.nodeValue = text;
}
function applyI18n() {
  document.documentElement.lang = lang();
  document.querySelectorAll('[data-i18n]').forEach((el) => setI18nText(el, t(el.dataset.i18n)));
  document.querySelectorAll('[data-i18n-html]').forEach((el) => { el.innerHTML = t(el.dataset.i18nHtml); });
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => el.setAttribute('placeholder', t(el.dataset.i18nPlaceholder)));
  document.querySelectorAll('[data-i18n-title]').forEach((el) => el.setAttribute('title', t(el.dataset.i18nTitle)));
}
// The remembered space, checked against the real spaces once the first
// snapshot arrives (adoptSnapshotSpaces): before it, no list is known.
let currentIdentity = pref.get('identity') || null;
let currentView = VIEW_KEYS.includes(pref.get('view')) ? pref.get('view') : 'cockpit';
// One single art direction (Infini): the interface only varies by the color
// of the current section.
const design = 'infini';
// Three surfaces: the chat (where the app opens, always: W7), the home menu
// and the workspace of the sections.
let surface = 'chat';
const viewStates = new Map();
const navigationHistory = [];
let loading = false;
let filters = { query: '' };
let toastTimer;
let commandItems = [];
let commandIndex = 0;
let searchReturnFocus = null;
// The displayed space name comes from config/spaces.yaml (snapshot.spaces);
// unknown slugs degrade to the slug itself, never to a translation key.
const name = () => spaceName(currentIdentity);

// Adopt the spaces of the new snapshot: swap the example stand-in for the
// configured list and keep a current identity that still exists. The
// workspace switcher is rebuilt only when the set
// of slugs actually changed, so the static markup (and its i18n labels)
// survives every unchanged refresh.
function adoptSnapshotSpaces() {
  adoptSpaces(S?.spaces);
  if (!spaceSlugs().includes(currentIdentity)) currentIdentity = spaceSlugs()[0];
  const bar = $('.workspaces');
  const wanted = spaceSlugs().join(',');
  const current = [...bar.querySelectorAll('.ws')].map((b) => b.dataset.id).join(',');
  if (current === wanted) return;
  bar.innerHTML = SPACES.map((s, i) =>
    '<button class="ws" data-id="' + esc(s.slug) + '" aria-pressed="false" title="' + esc(s.name) + ' · Ctrl+' + (i + 1) + '">'
    + '<span class="workspace-dot"></span><span>' + esc(s.name) + '</span>'
    + (s.nature ? ' <span class="workspace-detail">/ ' + esc(s.nature.split(':')[0].trim().toLowerCase()) + '</span>' : '')
    + '</button>').join('');
}


function filteredRender() {
  const container = $('#filtered-content');
  if (!container) return;
  const result = currentView === 'vault' ? noteRows() : toolRows();
  container.innerHTML = result.html;
  $('#filter-count').textContent = fmt('shell.results', { n: num(result.count), s: result.count > 1 ? 's' : '' });
}
function applyDesign() {
  document.body.dataset.design = design;
  window.acaMotion?.setDesign(true);
  syncShell();
}
function syncShell() {
  const home = surface === 'home', chatting = surface === 'chat';
  document.body.dataset.surface = surface;
  $('#console-home').hidden = !home;
  $('#shell').hidden = surface !== 'workspace';
  $('#chat').hidden = !chatting;
  document.querySelector('.tile-chat')?.classList.toggle('is-active', chatting);
  $('#home-identity').textContent = name() + ' / ' + currentIdentity;
  $('#resume-context').textContent = viewName(currentView);
  // An entry that just disappeared cannot stay the current selection.
  if ($('.console-choice.is-selected')?.hidden) selectHomeChoice($('.console-choice[data-resume]'));
  updateHomeCounts();
  renderHomePreview();
  positionConsoleBeam();
  // The current section tints the whole application, not only the menu: the
  // header, the rail, the numbers and the scenery move together.
  document.body.dataset.section = home ? ($('.console-choice.is-selected')?.dataset.section || 'resume') : chatting ? 'chat' : currentView;
  const label = home ? t('shell.homeMenu') : chatting ? t('view.chat') : viewName(currentView);
  $('#context-label').textContent = name() + ' / ' + label;
  document.title = 'acaOS · ' + label + ' · ' + name();
  $('#navigation-back').title = navigationHistory.length ? t('shell.backPrevious') : t('shell.backHome');
  window.acaMotion?.setSurface(home ? 'home' : 'workspace');
  if (surface === 'workspace') window.acaMotion?.setSection(currentView);
  positionRailBeam();
}
function render({ resetScroll = false } = {}) {
  document.body.dataset.currentIdentity = currentIdentity;
  document.querySelectorAll('.tile:not([data-chat-show])').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.currentView === currentView);
    if (button.dataset.currentView === currentView) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
    button.title = viewName(button.dataset.currentView) + ' · Alt+' + VIEW_SHORTCUTS[button.dataset.currentView];
  });
  document.querySelectorAll('.ws').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.id === currentIdentity);
    button.setAttribute('aria-pressed', String(button.dataset.id === currentIdentity));
  });
  syncShell();
  pref.set('identity', currentIdentity); pref.set('view', currentView);
  if (!S) return;
  const scroll = $('#main').scrollTop;
  $('#main').innerHTML = '<div class="page">' + demoBanner() + (SPACES.length ? VUES[currentView]() : noSpacePage()) + '</div>';
  $('#main').setAttribute('aria-busy', 'false');
  $('#railfoot').textContent = fmt('shell.notes', { n: num(vault().notes) });
  filteredRender();
  mountWidgets();
  $('#main').scrollTop = resetScroll ? 0 : scroll;
  animateNumbers($('#main'));
}
// Each widget frame gets its data once loaded. The frame is sandboxed
// without same origin: it can read what it is sent, nothing else, and what
// it posts back is ignored.
function mountWidgets() {
  document.querySelectorAll('iframe[data-widget-name]').forEach((frame) => {
    const widget = screen().widgets.find((w) => w.name === frame.dataset.widgetName);
    frame.addEventListener('load', () => {
      frame.contentWindow?.postMessage({ type: 'acaos-widget-data', space: currentIdentity, name: widget?.name, language: lang(), data: widget?.data ?? null }, '*');
    });
  });
}
function captureView() {
  return { view: currentView, identity: currentIdentity, surface, filters: { ...filters }, scroll: $('#main').scrollTop };
}
function rememberView() {
  const state = captureView();
  if (surface === 'workspace') viewStates.set(currentIdentity + '/' + currentView, state);
  return state;
}
function pushHistory(state) {
  navigationHistory.push(state);
  if (navigationHistory.length > 40) navigationHistory.shift();
}
function transitionToCurrent(direction = 1) {
  const target = surface === 'home' ? $('#console-home') : surface === 'chat' ? $('#chat') : $('#main .page') || $('#main');
  return window.acaMotion?.play(target, direction);
}
function navigate(view, identity = currentIdentity, options = {}) {
  if (!VIEW_KEYS.includes(view) || !spaceSlugs().includes(identity)) return;
  const previous = rememberView();
  const same = previous.view === view && previous.identity === identity && surface === 'workspace';
  if (options.record !== false && !same) pushHistory(previous);
  const saved = options.restore || (!same ? viewStates.get(identity + '/' + view) : null);
  currentIdentity = identity; currentView = view; surface = 'workspace';
  filters = saved ? { ...saved.filters } : { query: '' };
  render({ resetScroll: true });
  $('#main').scrollTop = saved?.scroll || 0;
  $('#main').focus({ preventScroll: true });
  return transitionToCurrent(options.direction || 1);
}
function showHome({ record = true } = {}) {
  if (surface === 'home') return;
  const previous = rememberView();
  if (record) pushHistory(previous);
  closeDrawer();
  surface = 'home'; syncShell();
  selectHomeChoice($('.console-choice[data-resume]'));
  $('.console-choice[data-resume]').focus({ preventScroll: true });
  return transitionToCurrent(-1);
}
function goBack() {
  const previous = navigationHistory.pop();
  if (!previous) return showHome({ record: false });
  rememberView();
  if (previous.surface === 'home' || previous.surface === 'chat') {
    currentIdentity = previous.identity; currentView = previous.view; surface = 'workspace';
    render();
    return previous.surface === 'chat' ? showChat({ record: false }) : showHome({ record: false });
  }
  return navigate(previous.view, previous.identity, { record: false, restore: previous, direction: -1 });
}
function selectHomeChoice(button) {
  if (!button || button.hidden) return;
  document.querySelectorAll('.console-choice').forEach(item => item.classList.toggle('is-selected', item === button));
  renderHomePreview();
  positionConsoleBeam();
  const section = button.dataset.section || 'resume';
  document.body.dataset.section = section;
  window.acaMotion?.setSection(section);
}
// The answers to a goal loop case. Written by scripts/loops.py (through the
// main process), read by the next routine run: this is how the loop learns.
async function saveLoopFeedback(caseId) {
  const state = [...document.querySelectorAll('[data-loop-state]')].find((el) => el.dataset.loopState === caseId);
  const answers = {};
  document.querySelectorAll('textarea[data-loop-case]').forEach((field) => {
    if (field.dataset.loopCase === caseId) answers[field.dataset.key] = field.value;
  });
  let result;
  try { result = await window.acaos.writeLoopFeedback(caseId, answers); } catch { result = null; }
  if (result && result.ok) {
    if (state) state.textContent = t('feedback.saved');
    toast(t('loop.savedToast'));
    loadSnapshot();
  } else {
    const message = result && result.error ? ' : ' + result.error : '';
    if (state) state.textContent = t('feedback.failed') + message;
    toast(t('feedback.notSaved') + message);
  }
}

// Undo back to a snapshot (scripts/snapshots.py, through the main process).
// The undo is itself undoable: its own snapshot is taken first.
async function undoTo(id) {
  if (!window.confirm(t('undo.confirm'))) return;
  let result;
  try { result = await window.acaos.undo(id); } catch { result = null; }
  if (result && result.ok) {
    toast(fmt('undo.done', { n: num(list(result.restored).length + list(result.moved_aside).length) }));
    loadSnapshot();
  } else {
    toast(t('undo.failed') + (result && result.error ? ' : ' + result.error : ''));
  }
}

function toast(message) {
  clearTimeout(toastTimer);
  $('#toast').textContent = message; $('#toast').hidden = false;
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 4200);
}
async function loadSnapshot() {
  if (loading) return;
  loading = true; $('#refresh').disabled = true;
  $('#main').setAttribute('aria-busy', 'true');
  $('#status-text').textContent = t('status.refreshing');
  try {
    const snapshot = await window.acaos.snapshot();
    if (!snapshot || typeof snapshot !== 'object') throw new Error('Snapshot unavailable');
    S = snapshot;
    adoptSnapshotSpaces();
    applyI18n();
    $('#home-read-error').hidden = true;
    const time = new Date(S.generated);
    $('#status-text').textContent = t('status.localData') + (Number.isNaN(time.getTime()) ? t('status.refreshed') : fmt('status.refreshedAt', { time: time.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) }));
    render();
    if (CHAT.drawerOpen) renderDrawer();
    if (surface === 'chat' && !CHAT.messages.length) renderChat();
    if ($('#command-dialog').open) renderCommands();
  } catch {
    $('#home-read-error').hidden = Boolean(S);
    $('#status-text').textContent = S ? t('status.refreshFailed') : t('status.cannotLoad');
    if (!S) $('#main').innerHTML = '<div class="loading-state"><h1>' + esc(t('error.title')) + '</h1><p>' + esc(t('error.detail')) + '</p>' + action(t('error.retry'), 'data-retry') + '</div>';
    else toast(t('error.refreshToast'));
  } finally {
    loading = false; $('#refresh').disabled = false;
    $('#main').setAttribute('aria-busy', 'false');
  }
}
async function openTarget(kind, target) {
  try {
    if (kind === 'url' && !/^https?:\/\//i.test(target)) { toast(t('open.refusedLink')); return; }
    if (!target) { toast(t('open.noLocation')); return; }
    const result = kind === 'url' ? await window.acaos.openExternal(target) : await window.acaos.openPath(target);
    if (typeof result === 'string' && result) throw new Error(result);
  } catch { toast(t('open.failed')); }
}
async function copyCommand(value) {
  try { await navigator.clipboard.writeText(value); toast(fmt('copy.commandOk', { cmd: value })); }
  catch { toast(fmt('copy.commandKo', { cmd: value })); }
}
function searchIndex() {
  return [
    ...VIEW_KEYS.map((view) => ({ title: viewName(view), type: t('type.view'), kind: 'view', view })),
    ...objectives().map((o) => ({ title: o.title, type: t('type.goal'), kind: 'goal', view: 'objectives' })),
    ...vault().zones.map((z) => ({ title: z.name, type: t('type.folder'), kind: 'folder', path: z.path })),
    ...vault().recent.map((n) => ({ title: n.name, type: t('type.note'), kind: 'note', path: n.path })),
    ...list(S?.skills).map((s) => ({ title: s.name, hint: s.description, type: t('type.tool'), kind: 'tool', copy: '/' + s.name })),
  ];
}
// Each result family carries its mark: a view is told apart from a note or
// a tool without reading the label, while walking the list with the
// keyboard.
const COMMAND_MARK = { view: '▦', goal: '⚑', folder: '▧', note: '▤', tool: '/' };
function renderCommands() {
  const query = normalize($('#command-input').value);
  commandItems = searchIndex().filter((item) => normalize(item.title + ' ' + (item.hint || '')).includes(query)).slice(0, 30);
  commandIndex = 0;
  $('#command-results').innerHTML = commandItems.length ? commandItems.map((item, i) => {
    const kind = item.kind || 'view';
    return '<button class="command-result' + (i === 0 ? ' selected' : '') + '" data-command="' + i + '" data-kind="' + kind + '">'
      + '<span class="command-mark" aria-hidden="true">' + COMMAND_MARK[kind] + '</span>'
      + '<span>' + esc(item.title) + '</span><small>' + esc(item.type) + '</small></button>';
  }).join('') : empty(t('search.noResult'), t('search.shorter'));
}
function openSearch() {
  if ($('dialog[open]')) return;
  searchReturnFocus = document.activeElement;
  $('#command-input').value = ''; renderCommands();
  $('#command-dialog').showModal(); $('#command-input').focus();
}
function runCommand(index) {
  const item = commandItems[index];
  if (!item) return;
  // A view change owns the next focus. The queued close event must not steal it.
  if (item.view && !item.path && !item.url && !item.copy) searchReturnFocus = null;
  $('#command-dialog').close();
  if (item.path) openTarget('path', item.path);
  else if (item.url) openTarget('url', item.url);
  else if (item.copy) copyCommand(item.copy);
  else if (item.view) navigate(item.view);
}

function selectCommandResult(index, scroll = false) {
  if (!commandItems.length) return null;
  commandIndex = (index + commandItems.length) % commandItems.length;
  document.querySelectorAll('.command-result').forEach((button, i) => {
    button.classList.toggle('selected', i === commandIndex);
  });
  const selected = $('.command-result.selected');
  if (scroll && selected) {
    // Scroll this list only; scrollIntoView can move its ancestors as well.
    const results = $('#command-results');
    const bounds = results.getBoundingClientRect();
    const item = selected.getBoundingClientRect();
    if (item.top < bounds.top) results.scrollTop += item.top - bounds.top;
    else if (item.bottom > bounds.bottom) results.scrollTop += item.bottom - bounds.bottom;
  }
  return selected;
}

$('.skip-link').addEventListener('click', (event) => {
  event.preventDefault();
  $(surface === 'home' ? '#console-home' : surface === 'chat' ? '#chat-input' : '#main').focus({ preventScroll: true });
});
document.querySelectorAll('.console-choice').forEach(button => {
  button.addEventListener('pointerenter', () => selectHomeChoice(button));
  button.addEventListener('focus', () => selectHomeChoice(button));
});
$('#command-results').addEventListener('focusin', (event) => {
  const result = event.target.closest('.command-result');
  if (result) selectCommandResult(Number(result.dataset.command));
});
document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest('button');
  if (!button) return;
  if (button.hasAttribute('data-home')) showHome();
  else if (button.hasAttribute('data-resume')) navigate(currentView);
  else if (button.id === 'navigation-back') goBack();
  else if (button.matches('.ws')) {
    if (surface === 'home') {
      rememberView(); currentIdentity = button.dataset.id;
      render(); transitionToCurrent();
    } else navigate(currentView, button.dataset.id);
  }
  else if (button.dataset.currentView) navigate(button.dataset.currentView);
  else if (button.dataset.view) navigate(button.dataset.view);
  else if (button.hasAttribute('data-command')) runCommand(Number(button.dataset.command));
  else if (button.dataset.loopSave) saveLoopFeedback(button.dataset.loopSave);
  else if (button.dataset.undo) undoTo(button.dataset.undo);
  else if (button.dataset.path) openTarget('path', button.dataset.path);
  else if (button.dataset.url) openTarget('url', button.dataset.url);
  else if (button.dataset.copy) copyCommand(button.dataset.copy);
  else if (button.hasAttribute('data-close-dialog')) button.closest('dialog').close();
  else if (button.hasAttribute('data-retry') || button.id === 'refresh') loadSnapshot();
  else if (button.id === 'search-launch') openSearch();
  else if (button.id === 'shortcuts-launch' && !$('dialog[open]')) $('#shortcuts-dialog').showModal();
});
document.addEventListener('input', (event) => {
  if (event.target.id === 'filter-input') { filters.query = event.target.value; filteredRender(); }
  if (event.target.id === 'command-input') renderCommands();
});
document.addEventListener('keydown', (event) => {
  const editing = event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]');
  const modal = $('dialog[open]');
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault(); if (!modal) openSearch(); return;
  }
  if (modal) {
    if (modal.id === 'command-dialog' && !event.altKey && !event.ctrlKey && !event.metaKey) {
      if (['ArrowDown', 'ArrowUp'].includes(event.key) && commandItems.length) {
        event.preventDefault();
        const focused = event.target instanceof Element ? event.target.closest('.command-result') : null;
        const start = focused ? Number(focused.dataset.command) : commandIndex;
        const selected = selectCommandResult(start + (event.key === 'ArrowDown' ? 1 : -1), true);
        if (event.target instanceof Element && event.target.matches('.command-result')) selected?.focus({ preventScroll: true });
      } else if (event.key === 'Enter' && event.target.id === 'command-input') { event.preventDefault(); runCommand(commandIndex); }
    }
    return;
  }
  if (event.key === 'F5') { event.preventDefault(); loadSnapshot(); return; }
  if (editing) return;
  if (event.key === 'Escape') { event.preventDefault(); showHome(); return; }
  if (event.altKey && event.key === 'ArrowLeft') { event.preventDefault(); goBack(); return; }
  if (surface === 'home' && !event.altKey && !event.ctrlKey && !event.metaKey) {
    if (['ArrowDown', 'ArrowUp'].includes(event.key) && !(event.target instanceof Element && event.target.closest('#bar'))) {
      const buttons = [...document.querySelectorAll('.console-choice')].filter(button => !button.hidden);
      const index = buttons.findIndex(button => button.classList.contains('is-selected'));
      event.preventDefault();
      const selected = buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length];
      selected.focus({ preventScroll: true });
      selected.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (event.key === 'Enter' && event.target.id === 'console-home') {
      event.preventDefault(); $('.console-choice.is-selected')?.click(); return;
    }
  }
  if ((event.ctrlKey || event.metaKey) && /^[1-9]$/.test(event.key)) {
    const space = spaceSlugs()[Number(event.key) - 1];
    if (!space) return;
    event.preventDefault(); navigate(currentView, space); return;
  }
  if (event.altKey && /^[1-8]$/.test(event.key)) {
    const view = VIEW_KEYS.find((key) => VIEW_SHORTCUTS[key] === Number(event.key));
    event.preventDefault(); if (view) navigate(view);
  }
  if (event.key === '?' && !event.ctrlKey && !event.altKey) { event.preventDefault(); $('#shortcuts-dialog').showModal(); }
});
document.querySelectorAll('dialog').forEach((dialog) => {
  dialog.addEventListener('click', (event) => {
    const rect = dialog.getBoundingClientRect();
    if (event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) dialog.close();
  });
});
$('#command-dialog').addEventListener('close', () => {
  if ($('#command-dialog').open) return;
  const target = searchReturnFocus;
  searchReturnFocus = null;
  const active = document.activeElement;
  // A delayed close event must not undo navigation or a newer focus choice.
  if (target?.isConnected && (active === document.body || active === target || $('#command-dialog').contains(active))) {
    target.focus({ preventScroll: true });
  }
});
// The rail becomes a horizontal bar under 760 px, and the menu column changes
// width: both highlights re-measure themselves on the real layout.
window.addEventListener('resize', () => { positionRailBeam(); positionConsoleBeam(); });
function updateClock() { $('#clock').textContent = new Date().toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }); }
applyDesign(); applyI18n(); updateClock(); setInterval(updateClock, 30000);
render(); loadSnapshot();
