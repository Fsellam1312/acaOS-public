

let S = null;

const lang = () => (S && S.language === 'fr' ? 'fr' : 'en');
const locale = () => (lang() === 'fr' ? 'fr-FR' : 'en-GB');

const t = (key) => {
  const table = I18N[lang()];
  const value = table[key] != null ? table[key] : I18N.en[key];
  return value != null ? value : key;
};
const fmt = (key, params = {}) => String(t(key)).replace(/\{(\w+)\}/g, (whole, name) => (params[name] === undefined ? whole : String(params[name])));
const num = (value) => new Intl.NumberFormat(locale()).format(Number(value) || 0);

const viewName = (view) => t('view.' + view);
const kindName = (kind) => {
  const key = 'kind.' + kind;
  const value = I18N[lang()][key] != null ? I18N[lang()][key] : I18N.en[key];
  return value != null ? value : t('kind.other');
};

function setI18nText(element, text) {
  if (!element.childElementCount) { element.textContent = text; return; }
  const first = element.firstChild;
  if (first && first.nodeType === Node.TEXT_NODE) first.nodeValue = text;
}
function isRawI18nKey(value) {
  return typeof value === 'string' && /^[a-z]+(?:\.[a-zA-Z0-9_]+)+$/.test(value.trim());
}
function safeUi(key, fallback = '') {
  const value = t(key);
  if (value == null || value === key || isRawI18nKey(String(value))) return fallback;
  return value;
}
window.safeUi = safeUi;
window.t = t;
window.fmt = fmt;

function applyI18n() {
  document.documentElement.lang = lang();
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n;
    const value = t(key);

    if (isRawI18nKey(value) || value === key) {
      const fallback = (el.textContent || '').trim();
      if (!fallback || isRawI18nKey(fallback)) setI18nText(el, '');
      return;
    }
    setI18nText(el, value);
  });
  document.querySelectorAll('[data-i18n-html]').forEach((el) => {
    const key = el.dataset.i18nHtml;
    const value = t(key);
    if (!(isRawI18nKey(value) || value === key)) el.innerHTML = value;
  });
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    const key = el.dataset.i18nAria;
    const value = t(key);
    if (!(isRawI18nKey(value) || value === key)) el.setAttribute('aria-label', value);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.dataset.i18nPlaceholder;
    const value = t(key);
    if (!(isRawI18nKey(value) || value === key)) el.setAttribute('placeholder', value);
  });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const key = el.dataset.i18nTitle;
    const value = t(key);
    if (!(isRawI18nKey(value) || value === key)) el.setAttribute('title', value);
  });
  scrubStatusbarKeys();
}
function scrubStatusbarKeys() {
  const bar = document.getElementById('statusbar');
  if (!bar) return;
  bar.querySelectorAll('#status-text, #context-label, [data-i18n]').forEach((el) => {
    const raw = (el.textContent || '').trim();
    if (isRawI18nKey(raw)) {
      el.textContent = '';
      el.hidden = true;
    } else if (raw) {
      el.hidden = false;
    }
  });

  const statusText = document.getElementById('status-text');
  if (statusText && statusText.hidden) {
    const cluster = statusText.parentElement;
    if (cluster && cluster !== bar && !(cluster.textContent || '').replace(/\s+/g, '')) cluster.hidden = true;
  }
}

// E3 : une identité enregistrée « undefined » ou « null » (valeur absente écrite telle quelle auparavant) est ignorée.
const storedIdentity = pref.get('identity');
let currentIdentity = storedIdentity && storedIdentity !== 'undefined' && storedIdentity !== 'null' ? storedIdentity : null;
let currentView = VIEW_KEYS.includes(pref.get('view')) ? pref.get('view') : 'cockpit';

const design = 'graphite';

let surface = 'chat';
const viewStates = new Map();
const navigationHistory = [];
let loading = false;
let filters = { query: '', status: 'all' };

let displayLimit = 40;

let toastTimer;
let commandItems = [];
let commandIndex = 0;
let searchReturnFocus = null;

const name = () => spaceName(currentIdentity);

let initialSpaceChecked = false;
function adoptSnapshotSpaces() {

  adoptSpaces(S?.onboarded === false ? [] : S?.spaces);
  if (!spaceSlugs().includes(currentIdentity)) currentIdentity = spaceSlugs()[0] || null;
  // 2026-11-29 : à l'ouverture, un espace dont tous les objectifs sont mis de côté
  // (availability: deferred) ne s'affiche pas en premier ; un clic dessus reste libre.
  if (!initialSpaceChecked && S?.objectives) {
    initialSpaceChecked = true;
    const goals = list(S.objectives.objectives);
    const asleep = slug => { const own = goals.filter(o => o && o.identity === slug); return own.length > 0 && own.every(o => o.availability === 'deferred'); };
    if (asleep(currentIdentity)) currentIdentity = spaceSlugs().find(slug => !asleep(slug)) || currentIdentity;
  }
  const bar = $('.workspaces');
  const wanted = spaceSlugs().join(',');
  const current = [...bar.querySelectorAll('.ws')].map((b) => b.dataset.id).join(',');
  if (current === wanted) return;
  bar.innerHTML = SPACES.map((s, i) =>
    '<button class="ws" data-id="' + esc(s.slug) + '" aria-pressed="false" title="' + esc(s.name + ' - Ctrl+' + (i + 1)) + '">'
    + '<span class="workspace-dot"></span><span>' + esc(s.name) + '</span>'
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

  if (surface === 'home') surface = 'chat';
  const home = false, chatting = surface === 'chat';
  document.body.dataset.surface = surface;

  const consoleStyles = document.querySelector('#infini-stylesheet');

  if (consoleStyles) consoleStyles.disabled = true;

  document.body.classList.toggle('is-empty-dominant', Boolean(S && S.onboarded === false && !chatting));
  $('#console-home').hidden = !home;

  $('#shell').hidden = home;
  const chat = $('#chat');
  if (chat) {
    chat.hidden = home;
    chat.dataset.currentView = chatting ? 'chat' : currentView;
    chat.dataset.section = chatting ? 'chat' : currentView;
  }
  document.body.classList.toggle('is-chat-focus', chatting);

  document.querySelectorAll('#rail .tile').forEach((button) => {
    const isChat = button.classList.contains('tile-chat') || button.hasAttribute('data-chat-show');
    const on = chatting ? isChat : (!isChat && !button.hasAttribute('data-rail-more') && (
      button.dataset.currentView === currentView
      || (button.dataset.railMerge || '').split(/\s+/).filter(Boolean).includes(currentView)
    ));
    button.classList.toggle('is-active', on);
    if (on) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  $('#home-identity').textContent = name() + ' / ' + (currentIdentity || t('space.noneTitle'));
  $('#resume-context').textContent = viewName(currentView);
  document.querySelectorAll('.console-choice[data-only]').forEach(button => {
    button.hidden = button.dataset.only !== currentIdentity;
  });

  if ($('.console-choice.is-selected')?.hidden) selectHomeChoice($('.console-choice[data-resume]'));
  updateHomeCounts();
  renderHomePreview();
  positionConsoleBeam();

  document.body.dataset.section = home ? ($('.console-choice.is-selected')?.dataset.section || 'resume') : chatting ? 'chat' : currentView;
  const label = chatting ? t('view.chat') : viewName(currentView);
  const ctx = $('#context-label');
  if (ctx) {
    const text = name() + ' / ' + label;
    ctx.textContent = isRawI18nKey(text) ? '' : text;
    ctx.hidden = !ctx.textContent;
  }
  document.title = 'acaOS · ' + label + ' · ' + name();
  scrubStatusbarKeys();
  hideOutsideNav();
  // C6 : « Retour » seulement s'il existe un écran précédent.
  $('#navigation-back').hidden = !navigationHistory.length;
  $('#navigation-back').title = t('shell.backPrevious');
  window.acaMotion?.setSurface(home ? 'home' : 'workspace');
  if (surface === 'workspace' || surface === 'chat') window.acaMotion?.setSection(chatting ? 'chat' : currentView);
  positionRailBeam();
  window.syncChatDock?.();
  syncRailMode();
  window.helpCard?.();
  window.acaTable?.syncSurface();
}

function syncRailMode() {
  const rail = $('#rail');
  if (!rail) return;
  const hidden = typeof pref !== 'undefined' && pref.get('railHidden') === '1';
  document.body.dataset.rail = hidden ? 'hidden' : 'full';
  const toggle = $('#rail-toggle');
  if (toggle) {
    toggle.setAttribute('aria-expanded', String(!hidden));
    toggle.textContent = hidden ? '»' : '«';
    toggle.title = hidden ? t('html.railShow') : t('html.railHide');
  }
}
window.syncRailMode = syncRailMode;
function shortcutViews() { return NAV_SHORTCUTS; }
const PALETTE_MASQUEE = true;
function runShortcut(key) {
  if (key === 'chat') return showChat();
  if (key.startsWith('table:')) { if (surface !== 'chat') showChat(); return window.acaTable?.activate(key.slice(6)); }
  return navigate(key);
}
// D38 : toute entree vers une vue hors de NAV_VIEWS (accueil, tiroir, liens du cockpit) est masquee.
function hideOutsideNav() {
  document.querySelectorAll('[data-view]').forEach((b) => { if (!NAV_VIEWS.includes(b.dataset.view)) b.hidden = true; });
}
function render({ resetScroll = false } = {}) {
  document.body.dataset.currentIdentity = currentIdentity || '';
  document.querySelectorAll('.tile:not([data-chat-show]):not([data-rail-more])').forEach((button) => {
    button.hidden = Boolean(button.dataset.only && button.dataset.only !== currentIdentity);
    const merge = (button.dataset.railMerge || '').split(/\s+/).filter(Boolean);

    const on = surface !== 'chat' && (button.dataset.currentView === currentView || merge.includes(currentView));
    button.classList.toggle('is-active', on);
    if (on) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  // C6 : Alt+N suit l'ordre affiché (tuiles visibles du rail, puis les autres vues) ; numéros continus.
  const keys = shortcutViews();
  document.querySelectorAll('#rail .tile[data-current-view]').forEach((button) => {
    const key = button.dataset.currentView;
    const n = keys.indexOf(key) + 1;
    const kbd = button.querySelector('kbd');
    if (kbd) kbd.textContent = n ? String(n) : '';
    button.title = viewName(key) + (n ? ' · Alt+' + n : '');
  });
  document.querySelectorAll('[data-i18n="html.sc3"] + kbd, #statusbar kbd').forEach((kbd) => {
    if (/^Alt 1[–-]\d$/.test(kbd.textContent.trim())) kbd.textContent = 'Alt 1-' + keys.length;
  });
  const more = document.querySelector('[data-rail-more]');
  if (more) more.title = t('rail.moreTitle');
  document.querySelectorAll('.ws').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.id === currentIdentity);
    button.setAttribute('aria-pressed', String(button.dataset.id === currentIdentity));
  });
  syncShell();
  pref.set('identity', currentIdentity || ''); pref.set('view', currentView);
  if (!S) return;
  const scroll = $('#main').scrollTop;
  $('#main').innerHTML = '<div class="page">' + (SPACES.length ? VUES[currentView]() : noSpacePage()) + '</div>';
  $('#main').setAttribute('aria-busy', 'false');
  // D2 : compte de notes lisible ; rien si la donnée n'existe pas, « aucune note » si l'espace est vide.
  const railFoot = $('#railfoot');
  const noteCount = S?.vault?.identities?.[currentIdentity] ? vault().notes : null;
  railFoot.textContent = noteCount === null ? '' : noteCount === 0 ? t('shell.notesNone') : noteCount === 1 ? t('shell.notesOne') : fmt('shell.notes', { n: num(noteCount) });
  railFoot.hidden = noteCount === null;
  filteredRender();
  mountWidgets();
  hideOutsideNav();
  $('#main').scrollTop = resetScroll ? 0 : scroll;
  animateNumbers($('#main'));
}

function mountWidgets() {
  document.querySelectorAll('iframe[data-widget-name]').forEach((frame) => {
    const widget = screen().widgets.find((w) => w.name === frame.dataset.widgetName);
    frame.addEventListener('load', () => {
      frame.contentWindow?.postMessage({ type: 'acaos-widget-data', space: currentIdentity, name: widget?.name, language: lang(), data: widget?.data ?? null }, '*');
    });
  });
}
function captureView() {
  return { view: currentView, identity: currentIdentity, surface, filters: { ...filters }, limit: displayLimit, scroll: $('#main').scrollTop };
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
  if (!NAV_VIEWS.includes(view)) return;

  const slugs = spaceSlugs();
  if (slugs.length && !slugs.includes(identity)) identity = slugs[0];
  if (!slugs.length && !identity) identity = currentIdentity || null;
  const previous = rememberView();
  const same = previous.view === view && previous.identity === identity && surface === 'workspace';
  if (options.record !== false && !same) pushHistory(previous);
  const saved = options.restore || (!same ? viewStates.get(identity + '/' + view) : null);
  currentIdentity = identity; currentView = view; surface = 'workspace';

  filters = saved ? { ...saved.filters } : { query: '', status: 'all' };
  displayLimit = saved?.limit || 40;
  render({ resetScroll: true });
  $('#main').scrollTop = saved?.scroll || 0;
  $('#main').focus({ preventScroll: true });
  return transitionToCurrent(options.direction || 1);
}
function showHome({ record = true } = {}) {

  return showChat({ record });
}
function goBack() {
  const previous = navigationHistory.pop();
  if (!previous) return showChat({ record: false });
  rememberView();
  if (previous.surface === 'home' || previous.surface === 'chat') {
    currentIdentity = previous.identity; currentView = previous.view; surface = 'workspace';
    render();

    return showChat({ record: false });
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
    toast(t('loop.savedToast'), 'success');
    loadSnapshot();
  } else {
    const message = result && result.error ? ' : ' + result.error : '';
    if (state) state.textContent = t('feedback.failed') + message;
    toast(t('feedback.notSaved') + message, 'danger');
  }
}

async function undoTo(id) {
  if (!window.confirm(t('undo.confirm'))) return;
  let result;
  try { result = await window.acaos.undo(id); } catch { result = null; }
  if (result && result.ok) {
    toast(fmt('undo.done', { n: num(list(result.restored).length + list(result.moved_aside).length) }), 'success');
    loadSnapshot();
  } else {
    toast(t('undo.failed') + (result && result.error ? ' : ' + result.error : ''), 'danger');
  }
}

function toast(message, kind) {
  clearTimeout(toastTimer);
  const el = $('#toast');
  el.textContent = message;
  el.hidden = false;
  el.classList.toggle('is-danger', kind === 'danger');
  el.classList.toggle('is-success', kind === 'success');
  if (kind !== 'danger') toastTimer = setTimeout(() => { el.hidden = true; el.classList.remove('is-danger', 'is-success'); }, 4200);
}
async function loadSnapshot() {
  if (loading) return;
  loading = true; $('#refresh').disabled = true;
  $('#main').setAttribute('aria-busy', 'true');
  $('#status-text').textContent = t('status.refreshing'); scrubStatusbarKeys();
  try {
    const snapshot = await window.acaos.snapshot();
    if (!snapshot || typeof snapshot !== 'object') throw new Error('Snapshot unavailable');
    S = snapshot;
    adoptSnapshotSpaces();
    applyI18n();
    $('#home-read-error').hidden = true;
    const time = new Date(S.generated);
    $('#status-text').textContent = t('status.localData') + (Number.isNaN(time.getTime()) ? t('status.refreshed') : fmt('status.refreshedAt', { time: time.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) })); scrubStatusbarKeys();
    render();

    if (typeof renderChat === 'function') {
      if (CHAT.drawerOpen) renderDrawer();
      if ((surface === 'chat' || surface === 'workspace') && !CHAT.messages.length) renderChat();
    }
    if ($('#command-dialog').open) renderCommands();

  } catch {
    $('#home-read-error').hidden = Boolean(S);
    $('#status-text').textContent = S ? t('status.refreshFailed') : t('status.cannotLoad'); scrubStatusbarKeys();
    if (!S) $('#main').innerHTML = '<div class="loading-state"><h1>' + esc(t('error.title')) + '</h1><p>' + esc(t('error.detail')) + '</p>' + action(t('error.retry'), 'data-retry') + '</div>';
    else toast(t('error.refreshToast'), 'danger');
  } finally {
    loading = false; $('#refresh').disabled = false;
    $('#main').setAttribute('aria-busy', 'false');
  }
}
async function openTarget(kind, target) {
  try {
    if (kind === 'url' && !/^https?:\/\//i.test(target)) { toast(t('open.refusedLink'), 'danger'); return; }
    if (!target) { toast(t('open.noLocation'), 'danger'); return; }
    const result = kind === 'url' ? await window.acaos.openExternal(target) : await window.acaos.openPath(target);
    if (typeof result === 'string' && result) throw new Error(result);
  } catch { toast(t('open.failed'), 'danger'); }
}
function searchIndex() {
  return [
    ...VIEW_KEYS.map((view) => ({ title: viewName(view), type: t('type.view'), kind: 'view', view })),
    ...objectives().map((o) => ({ title: o.title, type: t('type.goal'), kind: 'goal', view: 'objectives' })),
    ...vault().zones.map((z) => ({ title: z.name, type: t('type.folder'), kind: 'folder', path: z.path })),
    ...vault().recent.map((n) => ({ title: n.name, type: t('type.note'), kind: 'note', path: n.path })),
    ...list(S?.skills).map((s) => ({ title: s.name, hint: s.description, type: t('type.tool'), kind: 'tool', view: 'tools' })),
  ];
}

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
  // Inventaire c0:33 : palette masquee au J03 (D38) ; le code reste pour plus tard.
  if (PALETTE_MASQUEE) return;
  if ($('dialog[open]')) return;
  searchReturnFocus = document.activeElement;
  $('#command-input').value = ''; renderCommands();
  $('#command-dialog').showModal(); $('#command-input').focus();
}
function runCommand(index) {
  const item = commandItems[index];
  if (!item) return;

  if (item.view && !item.path && !item.url) searchReturnFocus = null;
  $('#command-dialog').close();
  if (item.path) openTarget('path', item.path);
  else if (item.url) openTarget('url', item.url);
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
  if (button.hasAttribute('data-home')) showChat();
  else if (button.hasAttribute('data-resume')) navigate(currentView);
  else if (button.id === 'navigation-back') goBack();
  else if (button.id === 'rail-toggle') {
    pref.set('railHidden', pref.get('railHidden') === '1' ? '0' : '1');
    syncRailMode();
  }
  else if (button.matches('.ws')) {
    if (surface === 'home') {
      rememberView(); currentIdentity = button.dataset.id;
      render(); transitionToCurrent();
    } else navigate(currentView, button.dataset.id);
  }
  else if (button.dataset.currentView || button.getAttribute('data-currentview') || button.getAttribute('data-current-view')) navigate(button.dataset.currentView || button.getAttribute('data-current-view') || button.getAttribute('data-currentview'));
  else if (button.dataset.view) navigate(button.dataset.view);
  else if (button.hasAttribute('data-command')) runCommand(Number(button.dataset.command));
  else if (button.dataset.loopSave) saveLoopFeedback(button.dataset.loopSave);
  else if (button.dataset.undo) undoTo(button.dataset.undo);
  else if (button.dataset.path && !button.closest('#explorer-tree')) openTarget('path', button.dataset.path);
  else if (button.dataset.url) openTarget('url', button.dataset.url);
  else if (button.hasAttribute('data-close-dialog')) button.closest('dialog').close();
  else if (button.hasAttribute('data-retry') || button.id === 'refresh') loadSnapshot();
  else if (button.dataset.showMore) { displayLimit += 40; filteredRender(); }
  else if (button.id === 'search-launch') openSearch();
  else if (button.id === 'shortcuts-launch' && !$('dialog[open]')) $('#shortcuts-dialog').showModal();
});
document.addEventListener('input', (event) => {
  if (event.target.id === 'filter-input') { filters.query = event.target.value; displayLimit = 40; filteredRender(); }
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
  if (event.key === 'Escape') { event.preventDefault(); if (navigationHistory.length) goBack(); else showChat(); return; }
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
  if (event.altKey && /^[1-9]$/.test(event.key)) {
    const key = shortcutViews()[Number(event.key) - 1];
    event.preventDefault(); if (key) runShortcut(key);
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

  if (target?.isConnected && (active === document.body || active === target || $('#command-dialog').contains(active))) {
    target.focus({ preventScroll: true });
  }
});

window.addEventListener('resize', () => { positionRailBeam(); positionConsoleBeam(); syncRailMode(); });

document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const rail = $('#rail');
  if (!rail || document.body.dataset.rail !== 'compact') return;
  if (event.target.closest('#rail')) {
    if (event.target.closest('.tile, .shell-button, .shortcut-button, [data-rail-more]')) {
      rail.classList.add('is-expanded');
      positionRailBeam();
    }
    return;
  }
  if (rail.classList.contains('is-expanded')) {
    rail.classList.remove('is-expanded');
    positionRailBeam();
  }
}, true);
function updateClock() { $('#clock').textContent = new Date().toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }); }
applyDesign(); applyI18n(); updateClock(); setInterval(updateClock, 30000);

let renderDeferred = false;
let renderStartTime = 0;
function startDeferredRender() {
  if (renderDeferred) return;
  renderDeferred = true;
  renderStartTime = performance.now();
  render();
  loadSnapshot();
}

window.startDeferredRender = startDeferredRender;

// Rendu de demarrage garde sans canal (inventaire C0) : le preload n'envoie pas acaos-start-render,
// la page demarre donc d'elle-meme, ses scripts etant charges en fin de body.
startDeferredRender();
