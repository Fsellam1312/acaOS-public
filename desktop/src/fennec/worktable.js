
(() => {
  'use strict';
  const ids = ['chat', 'apps', 'editor', 'explorer', 'browser'];
  const toolIds = ids.filter(id => id !== 'chat');
  const CHAT_MIN = 560, TOOL_MIN = 360;
  const elements = { explorer: document.querySelector('#aca-explorer'), chat: document.querySelector('#chat') };
  const shell = document.querySelector('#shell');
  const fr = () => String(locale()).startsWith('fr');
  const words = {
    explorer: ['Fichiers', 'Files'], editor: ['Document', 'Document'], browser: ['Navigateur', 'Browser'], apps: ['Apps', 'Apps'],
    appsEmpty: ['Aucune app n’est branchée dans cette version. Rien n’est affiché à leur place.', 'No app is connected in this version. Nothing is shown in their place.'], chat: ['Conversation', 'Conversation'],
    restore: ['Rétablir la disposition', 'Restore layout'], reset: ['Disposition initiale', 'Default layout'],
    left: ['Déplacer à gauche', 'Move left'], right: ['Déplacer à droite', 'Move right'],
    reduce: ['Fermer l’outil', 'Close tool'], chatOnly: ['Conversation seule', 'Conversation only'], expand: ['Ouvrir', 'Expand'], maximize: ['Agrandir temporairement', 'Temporarily maximize'],
    save: ['Enregistrer', 'Save'], open: ['Ouvrir un chemin relatif', 'Open a relative path'],
    reload: ['Relire le fichier', 'Reload file'], use: ['Joindre la sélection au message', 'Attach selection to message'],
    clean: ['Sans modification', 'Unchanged'], dirty: ['Modifications non enregistrées', 'Unsaved changes'], saving: ['Enregistrement…', 'Saving…'], saved: ['Enregistré', 'Saved'],
    empty: ['Aucun document ne peut être ouvert dans cette version. Rien n’est affiché à sa place.', 'No document can be opened in this version. Nothing is shown in its place.'],
    source: ['Ajouter le lien au message', 'Add link to message'], external: ['Ouvrir à l’extérieur', 'Open externally'], go: ['Consulter', 'Go'],
    back: ['Précédent', 'Back'], forward: ['Suivant', 'Forward'], refresh: ['Actualiser', 'Reload'], stop: ['Arrêter', 'Stop'],
    browserEmpty: ['La navigation n’est pas branchée dans cette version. Aucune page n’est chargée.', 'Browsing is not connected in this version. No page is loaded.'],
    browserNote: ['Pour te connecter ou télécharger un fichier, ouvre la page à l’extérieur.', 'To sign in or download a file, open the page externally.'],
    restored: ['Disposition rétablie', 'Layout restored'],
    selected: ['La sélection a été ajoutée au message, sans envoi.', 'Selection added to the message, without sending.'],
    linkAdded: ['Lien ajouté au message, sans envoi.', 'Link added to the message, without sending.'],
    saveFailure: ['Enregistrement impossible. Tes modifications restent dans l’éditeur. Vérifie le fichier, puis réessaie.', 'Could not save. Your edits remain in the editor. Check the file, then try again.'],
    openFailure: ['Aucun nouveau document n’a été ouvert. Vérifie le chemin et réessaie.', 'No new document was opened. Check the path and try again.'],
    browserFailure: ['La page n’a pas pu être consultée. Vérifie l’adresse ou ouvre-la à l’extérieur.', 'The page could not be opened. Check the address or open it externally.'],
    noSelection: ['Sélectionne le passage à joindre.', 'Select the passage to attach.'],
    unavailable: ['Fonction indisponible dans cette version.', 'Feature unavailable in this version.'],
    loading: ['Chargement…', 'Loading…'], ready: ['Page chargée', 'Page loaded'], error: ['Erreur', 'Error'], blocked: ['Action bloquée', 'Action blocked'],
    readOnly: ['Lecture seule : fichier du cœur', 'Read-only: core file'],
    options: ['Options de la surface', 'Surface options'], close: ['Fermer', 'Close'],
    path: ['Chemin du fichier', 'File path'], changeFile: ['Ouvrir un autre document', 'Open another document'],
    sourceNote: ['Seul le lien est ajouté. Le contenu de la page n’est pas transmis.', 'Only the link is added. Page contents are not transmitted.'],
    conflict: ['Enregistrement impossible : le fichier a changé. Tes modifications sont conservées. Relis le fichier pour consulter sa version actuelle ; une confirmation sera demandée avant de remplacer ton texte.', 'Could not save: the file has changed. Your edits are kept. Reload the file to read its current version; confirmation is required before replacing your text.'],
    documentTools: ['Actions du document', 'Document actions'], layout: ['Disposition', 'Layout'],
    arrange: ['Organiser les panneaux', 'Arrange panels'], finishArrange: ['Terminer l’organisation', 'Finish arranging'], workspace: ['Espace de travail', 'Workspace'],
  };
  const label = key => (words[key] || [key, key])[fr() ? 0 : 1];
  const defaults = () => ({ version: 3, order: [...ids], active: 'chat', companion: null, widths: { chat: 560, apps: 440, explorer: 270, editor: 520, browser: 440 }, reduced: { chat: false, apps: true, explorer: true, editor: true, browser: true } });
  function validate(value) {
    const fallback = defaults();
    if (!value || ![1, 2, 3].includes(value.version) || !Array.isArray(value.order) || value.order.length !== ids.length || new Set(value.order).size !== ids.length || value.order.some(id => !ids.includes(id))) return fallback;
    const active = ids.includes(value.active) ? value.active : 'chat';

    const companion = value.version === 3 ? (toolIds.includes(value.companion) ? value.companion : null)
      : toolIds.includes(active) ? active : value.order.find(id => toolIds.includes(id) && value.reduced?.[id] === false) || null;
    return { version: 3, order: value.version === 3 ? [...value.order] : ['chat', ...value.order.filter(id => id !== 'chat')],
      active: active === 'chat' || active === companion ? active : 'chat', companion,
      widths: Object.fromEntries(ids.map(id => [id, Number.isFinite(value.widths?.[id]) ? Math.max(240, Math.min(900, value.widths[id])) : fallback.widths[id]])),
      reduced: Object.fromEntries(ids.map(id => [id, id !== 'chat' && id !== companion])) };
  }
  const read = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
  const savedDocument = read('acaos.table.document');
  const savedLayout = read('acaos.table.layout');
  if ([1, 2].includes(savedLayout?.version)) {
    const backupKey = 'acaos.table.layout.v' + savedLayout.version;
    try { if (!localStorage.getItem(backupKey)) localStorage.setItem(backupKey, JSON.stringify(savedLayout)); } catch {}
  }
  let layout = validate(savedLayout), previous = null, maximized = null, arranging = false;

  layout.active = 'chat';
  let doc = null, docState = 'empty', operation = false, documentError = '';
  let conversationActivity = '';
  let browserState = { state: 'empty', url: '' }, boundsStamp = '', frame = 0, overlayPending = false;

  const iconPaths = {
    '←': '<path d="M16 10H4m5-5-5 5 5 5"/>',
    '→': '<path d="M4 10h12m-5-5 5 5-5 5"/>',
    '↗': '<path d="M5 15 15 5M6 5h9v9"/>',
    '↻': '<path d="M16 7a6 6 0 1 0 0 6M16 3v4h-4"/>',
    '↶': '<path d="M4 8a6 6 0 1 1 0 5M4 4v4h4"/>',
    '↺': '<path d="M4 8a6 6 0 1 1 0 5M4 4v4h4"/>',
    '■': '<rect x="5" y="5" width="10" height="10" rx="1"/>',
    '⋯': '<circle cx="4" cy="10" r="1"/><circle cx="10" cy="10" r="1"/><circle cx="16" cy="10" r="1"/>',
    '×': '<path d="m5 5 10 10M15 5 5 15"/>',
    '⠿': '<circle cx="7" cy="5" r=".7"/><circle cx="13" cy="5" r=".7"/><circle cx="7" cy="10" r=".7"/><circle cx="13" cy="10" r=".7"/><circle cx="7" cy="15" r=".7"/><circle cx="13" cy="15" r=".7"/>',
  };
  const icon = value => `<svg class="table-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true" focusable="false">${iconPaths[value]}</svg>`;
  const button = (key, action, text = label(key)) => `<button type="button" data-table-action="${action}" data-table-label="${key}" data-table-icon="${iconPaths[text] ? esc(text) : ''}" aria-label="${esc(label(key))}" title="${esc(label(key))}">${iconPaths[text] ? icon(text) : esc(text)}</button>`;
  const toolbar = document.createElement('div');
  toolbar.id = 'table-toolbar'; toolbar.setAttribute('role', 'toolbar');
  shell.append(toolbar);
  for (const id of ['apps', 'editor', 'browser']) {
    const element = document.createElement('section'); element.id = 'table-' + id;
    element.setAttribute('aria-label', label(id)); shell.append(element); elements[id] = element;
  }
  for (const id of ids) {
    const element = elements[id]; element.classList.add('table-surface'); element.dataset.tableId = id;
    const header = document.createElement('header'); header.className = 'table-edge';
    element.prepend(header);
    const resize = document.createElement('div'); resize.className = 'table-resize'; resize.tabIndex = 0;
    resize.setAttribute('role', 'separator'); resize.setAttribute('aria-orientation', 'vertical');
    resize.setAttribute('aria-label', fr() ? `Largeur : ${label(id)}` : `Width: ${label(id)}`);
    element.append(resize);
  }
  const editorBody = document.createElement('div'); editorBody.className = 'table-editor-body';
  elements.editor.insertBefore(editorBody, elements.editor.querySelector('.table-resize'));
  editorBody.innerHTML = `<div class="document-heading"><div class="document-meta"><h1 id="document-name"></h1><p id="document-status" role="status" aria-live="polite"></p></div>${button('save','save')}</div><details id="document-tools" open><summary data-table-copy="documentTools">${label('documentTools')}</summary><details id="document-location"><summary data-table-copy="path">${label('path')}</summary><p id="document-full-path"></p></details><details id="document-opening" open><summary data-table-copy="changeFile">${label('changeFile')}</summary><div class="table-tools"><form id="document-open-form"><label class="sr-only" for="document-path">${label('open')}</label><input id="document-path" placeholder="acaBrain/…/note.md" autocomplete="off">${button('open','open-file','↗')}</form></div></details><div class="table-tools document-actions">${button('reload','reload-file')}${button('use','selection')}</div></details><label class="sr-only" for="document-text">${label('editor')}</label><textarea id="document-text" spellcheck="false" disabled></textarea>`;
  const editor = document.querySelector('#document-text');
  const browserBody = document.createElement('div'); browserBody.className = 'table-browser-body';
  elements.browser.insertBefore(browserBody, elements.browser.querySelector('.table-resize'));
  browserBody.innerHTML = `<div class="browser-navigation"><div class="table-tools">${button('back','back','←')}${button('forward','forward','→')}${button('refresh','refresh','↻')}${button('stop','stop','■')}</div><form id="browser-form"><label class="sr-only" for="browser-address">URL HTTPS</label><input id="browser-address" type="url" placeholder="https://…" autocomplete="off">${button('go','go')}</form>${button('external','external','↗')}</div><p id="browser-status" role="status" aria-live="polite"></p><div id="browser-viewport"><p>${label('browserEmpty')}</p></div><div class="browser-source table-tools">${button('source','source')}<p class="table-note" data-table-copy="sourceNote">${label('sourceNote')}</p></div><p class="table-note browser-isolation">${label('browserNote')}</p>`;
  const viewport = document.querySelector('#browser-viewport');
  const appsBody = document.createElement('div'); appsBody.className = 'table-apps-body';
  elements.apps.insertBefore(appsBody, elements.apps.querySelector('.table-resize'));
  appsBody.innerHTML = `<p class="table-empty" id="apps-empty" role="status" data-table-copy="appsEmpty">${esc(label('appsEmpty'))}</p>`;
  const openSelected = document.createElement('button'); openSelected.type = 'button'; openSelected.dataset.tableAction = 'open-selected';
  openSelected.textContent = fr() ? 'Ouvrir dans l’éditeur' : 'Open in editor'; openSelected.setAttribute('role','menuitem');
  document.querySelector('#explorer-context-menu').append(openSelected);
  document.querySelector('#explorer-tree').addEventListener('click', event => {
    openSelected.disabled = !(event.target instanceof Element && event.target.closest('.tree-file'));
  });
  const live = document.createElement('p'); live.className = 'sr-only'; live.setAttribute('role','status'); live.setAttribute('aria-live','polite'); shell.append(live);
  function persist() {
    try { localStorage.setItem('acaos.table.layout', JSON.stringify(layout)); }
    catch { live.textContent = fr() ? 'La disposition ne peut pas être conservée.' : 'Layout could not be saved.'; }
  }
  function change(action) { previous = structuredClone(layout); maximized = null; action(); persist(); renderLayout(); }
  function activate(id) {
    if (!ids.includes(id)) return;
    if (maximized && maximized !== id) maximized = null;
    layout.active = id;
    if (id !== 'chat') layout.companion = id;
    for (const tool of toolIds) layout.reduced[tool] = tool !== layout.companion;
    layout.reduced.chat = false; persist(); renderLayout();
  }
  function move(id, direction) {
    const index = layout.order.indexOf(id), target = Math.max(0, Math.min(ids.length - 1, index + direction));
    if (index === target) return;
    change(() => { layout.order.splice(index,1); layout.order.splice(target,0,id); });
    live.textContent = `${label(id)} : ${target + 1}/${ids.length}`;
  }
  function arrange() {
    if (surface !== 'chat') { scheduleBounds(); return; }
    const railWidth = document.querySelector('#rail').getBoundingClientRect().width;
    toolbar.style.left = (railWidth + 16) + 'px';
    const available = Math.max(0, shell.clientWidth - railWidth);
    const split = Boolean(layout.companion && !maximized && available >= CHAT_MIN + TOOL_MIN);
    const visible = split ? ['chat', layout.companion] : [maximized || layout.active];
    const toolWidth = layout.companion ? Math.min(Math.max(TOOL_MIN, layout.widths[layout.companion]), available * .45, available - CHAT_MIN) : 0;
    for (const id of ids) {
      const element = elements[id], reduced = !visible.includes(id);
      element.dataset.reduced = String(reduced);
      element.querySelector('[data-table-action=reopen]').hidden = true;
      const collapse = element.querySelector('[data-table-action=reduce]');
      collapse.dataset.tableLabel = id === 'chat' ? 'chatOnly' : reduced ? 'expand' : 'reduce';
      collapse.textContent = label(collapse.dataset.tableLabel);
      collapse.setAttribute('aria-label', collapse.textContent); collapse.title = collapse.textContent;
      element.dataset.active = String(id === layout.active);
      element.style.order = String(layout.order.indexOf(id) + 1);
      element.style.flexBasis = reduced ? '0px' : split && id !== 'chat' ? toolWidth + 'px' : '0px';
      element.style.flexGrow = id === 'chat' || !split ? '1' : '0';
      element.dataset.mobileHidden = String(reduced);
      const separator = element.querySelector('.table-resize');
      separator.setAttribute('aria-valuenow', String(Math.round(layout.widths[id])));
      separator.setAttribute('aria-valuemin', '240'); separator.setAttribute('aria-valuemax','900');
      const launch = toolbar.querySelector(`[data-table-tab=${id}]`);
      launch?.setAttribute('aria-pressed', String(id === layout.active));
      launch?.setAttribute('aria-expanded', String(!reduced));
      if (launch) launch.dataset.open = String(!reduced);
    }
    shell.dataset.layoutMode = split ? 'split' : 'single';
    shell.dataset.panels = String(visible.length);
    shell.dataset.arranging = String(arranging);
    scheduleBounds();
  }
  function renderLayout() {
    const focused = document.activeElement;
    const focusSurface = focused?.closest('.table-edge')?.closest('[data-table-id]')?.dataset.tableId;
    const focusAction = focused?.dataset.tableAction, focusGrip = focused?.dataset.tableGrip, focusTab = focused?.dataset.tableTab;
    const focusToolbar = focused?.closest('#table-toolbar');

    const headings = { editor: document.querySelector('.document-heading'), chat: document.querySelector('.chat-head'), browser: document.querySelector('.browser-navigation') };
    toolbar.innerHTML = `<span class="table-workspace-label">${label('workspace')}</span><div class="table-tabs" role="group" aria-label="${fr() ? 'Outils de travail' : 'Work tools'}">${ids.map(id => `<button type="button" data-table-tab="${id}" aria-controls="${elements[id].id}" aria-pressed="${id === layout.active}">${label(id)}${id === 'editor' && docState === 'dirty' ? ' *' : ''}</button>`).join('')}</div>${button('layout','layout-options','⋯')}<dialog id="table-layout-options" class="table-options" aria-label="${esc(label('layout'))}"><h2>${label('layout')}</h2><div class="table-options-list">${button('restore','restore')}${button(arranging ? 'finishArrange' : 'arrange','arrange')}${button('reset','reset')}${button('close','close-layout')}</div></dialog>`;
    const layoutTrigger = toolbar.querySelector('[data-table-action=layout-options]');
    layoutTrigger.setAttribute('aria-haspopup', 'dialog'); layoutTrigger.setAttribute('aria-expanded', 'false');
    for (const id of ids) {
      const header = elements[id].querySelector('.table-edge');
      header.innerHTML = `<button type="button" class="table-grip" data-table-grip="${id}" aria-label="${esc(label(id))}. ${fr() ? 'Alt et flèches : déplacer' : 'Alt and arrows: move'}" title="${fr() ? 'Glisser ou Alt + flèches' : 'Drag or Alt + arrows'}">${icon('⠿')}<strong>${label(id)}</strong></button><div class="table-edge-actions">${button('expand','reopen','↗')}${id !== 'chat' ? button('reduce','close-tool','×') : ''}${button('options','surface-options','⋯')}</div><dialog class="table-options" aria-label="${esc(label('options'))}"><h2>${label(id)}</h2><div class="table-options-list">${button('left','left')}${button('right','right')}${button('reduce','reduce')}${button('maximize','maximize')}${button('close','close-options')}</div></dialog>`;
      if (headings[id]) {
        if (id === 'chat' && surface !== 'chat') elements.chat.insertBefore(headings.chat, elements.chat.querySelector('#chat-log'));
        else header.insertBefore(headings[id], header.querySelector('.table-edge-actions'));
      }
      const options = header.querySelector('[data-table-action=surface-options]');
      options.setAttribute('aria-haspopup', 'dialog');
      options.setAttribute('aria-expanded', 'false');
    }
    arrange();
    updateDocumentSignal();
    refreshLanguage();
    const scope = focusSurface ? elements[focusSurface].querySelector('.table-edge') : focusToolbar ? toolbar : null;
    const target = focusTab ? toolbar.querySelector(`[data-table-tab=${focusTab}]`) : focusGrip ? scope?.querySelector('[data-table-grip]') : focusAction ? scope?.querySelector(`[data-table-action=${focusAction}]`) : null;
    const visibleTarget = target && target.closest('[data-reduced="true"]')
      ? toolbar.querySelector(`[data-table-tab=${focusSurface}]`) : target;
    visibleTarget?.focus({ preventScroll: true });
  }
  function syncSurface() {
    document.body.classList.toggle('is-worktable', surface === 'chat');
    const chatHead = elements.chat.querySelector('.chat-head');
    const presence = document.querySelector('#agent-presence');
    if (surface === 'chat') {
      elements.chat.querySelector('.table-edge').insertBefore(chatHead, elements.chat.querySelector('.table-edge-actions'));

      chatHead.querySelector('.chat-head-main').append(presence);
    } else {
      elements.chat.insertBefore(chatHead, elements.chat.querySelector('#chat-log'));
      elements.chat.insertBefore(presence, elements.chat.querySelector('#chat-log'));
    }
    elements.apps.hidden = elements.editor.hidden = elements.browser.hidden = surface !== 'chat';
    toolbar.hidden = surface !== 'chat';
    if (surface !== 'chat') for (const id of ['explorer','chat']) {
      elements[id].style.removeProperty('order');
      elements[id].style.removeProperty('flex-basis');
      elements[id].style.removeProperty('flex-grow');
    }
    refreshLanguage();
    arrange();
  }
  function refreshLanguage() {
    toolbar.querySelector('.table-workspace-label').textContent = label('workspace');
    toolbar.querySelector('.table-tabs').setAttribute('aria-label', fr() ? 'Outils de travail' : 'Work tools');
    toolbar.querySelector('#table-layout-options h2').textContent = label('layout');
    for (const id of ids) {
      const tab = toolbar.querySelector(`[data-table-tab=${id}]`);
      tab.textContent = label(id) + (id === 'editor' && docState === 'dirty' ? ' *' : '');
      const grip = elements[id].querySelector('[data-table-grip]');
      grip.querySelector('strong').textContent = label(id);
      grip.setAttribute('aria-label', label(id) + '. ' + (fr() ? 'Alt et flèches : déplacer' : 'Alt and arrows: move'));
      grip.title = fr() ? 'Glisser ou Alt + flèches' : 'Drag or Alt + arrows';
      elements[id].querySelector('.table-options h2').textContent = label(id);
    }
    activity(conversationActivity);
    updateDocumentSignal();
    if (words.conflict.includes(documentError)) documentError = label('conflict');
    for (const key of ['saveFailure','openFailure']) {
      const prefix = words[key].find(value => documentError.startsWith(value));
      if (prefix) documentError = label(key) + documentError.slice(prefix.length);
    }
    openSelected.textContent = fr() ? 'Ouvrir dans l’éditeur' : 'Open in editor';
    document.querySelectorAll('[data-table-label]').forEach(button => {
      const text = label(button.dataset.tableLabel);
      button.innerHTML = button.dataset.tableIcon ? icon(button.dataset.tableIcon) : esc(text);
      button.setAttribute('aria-label', text); button.title = text;
    });
    document.querySelectorAll('[data-table-copy]').forEach(el => { el.textContent = label(el.dataset.tableCopy); });
    document.querySelector('.browser-isolation').textContent = label('browserNote');
    viewport.querySelector('p').textContent = label('browserEmpty');
    document.querySelector('#document-status').textContent = documentError || (doc ? label(docState) + (doc.writable ? '' : ' · ' + label('readOnly')) : label('empty'));
    document.querySelector('#browser-status').textContent = browserState.error ? label('browserFailure') + ' (' + browserState.error + ')' : label(browserState.state === 'empty' ? 'browserEmpty' : browserState.state);
    document.querySelector('label[for=document-path]').textContent = label('open');
    document.querySelector('label[for=document-text]').textContent = label('editor');
    for (const id of ids) elements[id].querySelector('.table-resize').setAttribute('aria-label', (fr() ? 'Largeur : ' : 'Width: ') + label(id));
  }
  function statusEditor() {
    const status = document.querySelector('#document-status');
    status.textContent = documentError || (doc ? label(docState) + (doc.writable ? '' : ' · ' + label('readOnly')) : label('empty'));
    status.dataset.error = String(Boolean(documentError));
    status.dataset.state = documentError ? 'error' : docState;
    document.querySelector('#document-name').textContent = doc?.path.split(/[\\/]/).pop() || label('editor');
    document.querySelector('#document-name').title = doc?.path || '';
    document.querySelector('#document-full-path').textContent = doc?.path || '';
    document.querySelector('#document-location').hidden = !doc;
    document.querySelector('#document-opening').open = !doc;
    document.querySelector('#document-tools').open = !doc;
    editorBody.dataset.loaded = String(Boolean(doc));
    editor.disabled = !doc || operation; editor.readOnly = !doc?.writable;
    document.querySelector('[data-table-action=save]').disabled = !doc?.writable || operation || docState !== 'dirty';
    document.querySelector('[data-table-action=reload-file]').disabled = !doc || operation;
    document.querySelector('[data-table-action=selection]').disabled = !doc || operation;
    document.querySelector('#document-path').disabled = operation;
    document.querySelector('[data-table-action=open-file]').disabled = operation;
    updateDocumentSignal();

    try { if (doc) localStorage.setItem('acaos.table.document', JSON.stringify({ path: doc.path })); } catch {                                            }
  }
  function updateDocumentSignal() {
    const tab = document.querySelector('[data-table-tab=editor]');
    if (tab) {
      tab.textContent = label('editor') + (docState === 'dirty' ? ' *' : '');
      tab.setAttribute('aria-label', label('editor') + ', ' + label(docState === 'empty' ? 'empty' : docState));
    }
  }
  function activity(state) {
    conversationActivity = state;
    const tab = document.querySelector('[data-table-tab=chat]');
    if (!tab) return;
    const text = state === 'waiting' ? (fr() ? 'Réponse attendue' : 'Reply needed') : ['thinking','streaming','running'].includes(state) ? (fr() ? 'Exécution' : 'Running') : state === 'error' ? label('error') : '';
    tab.textContent = label('chat') + (text ? ' · ' + text : '');
  }
  // 2026-11-29 : rebranché depuis l'appli 1.2.2 (lib/worktable.js côté main).
  async function canReplace() {
    if (docState !== 'dirty') return true;
    const response = await window.acaos?.documents?.discard();
    return response?.ok === true;
  }
  async function openDocument(relative, unused = false, reveal = true) {
    if (operation || !window.acaos?.documents) { if (!operation) toast(label('unavailable'), 'danger'); return; }
    operation = true;
    statusEditor();
    try {
      if (!await canReplace()) return;
      documentError = ''; document.querySelector('#document-status').textContent = label('loading');
      const response = await window.acaos.documents.open(relative);
      if (!response || response.error) throw Error(response?.error || label('error'));
      doc = response; editor.value = response.content.replace(/\r\n/g, '\n'); docState = 'clean';
      await window.acaos.documents.dirty(false);
      if (reveal) activate('editor');
    } catch (error) { documentError = label('openFailure') + ' (' + error.message + ')'; }
    finally { operation = false; statusEditor(); }
  }
  async function saveDocument() {
    if (!doc || operation || docState !== 'dirty') return;
    operation = true; docState = 'saving'; documentError = ''; statusEditor();
    try {
      const response = await window.acaos.documents.save({ path: doc.path, revision: doc.revision, content: editor.value });
      if (!response?.ok) throw Error(response?.conflict ? label('conflict') : response?.error || label('error'));
      doc.revision = response.revision; doc.content = editor.value; docState = 'saved';
      await window.acaos.documents.dirty(false);
    } catch (error) { docState = 'dirty'; documentError = words.conflict.includes(error.message) ? error.message : label('saveFailure') + ' (' + error.message + ')'; }
    finally { operation = false; statusEditor(); }
  }
  editor.addEventListener('input', () => {
    docState = editor.value === doc?.content.replace(/\r\n/g, '\n') ? 'clean' : 'dirty'; statusEditor();
    window.acaos?.documents?.dirty(docState === 'dirty').catch(() => { documentError = label('error'); statusEditor(); });
  });
  function appendContext(text, confirmation = label('selected')) {
    const input = document.querySelector('#chat-input');
    input.value += (input.value ? '\n\n' : '') + text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    activate('chat'); input.focus(); toast(confirmation);
  }
  function attachSelection() {
    const text = editor.value.slice(editor.selectionStart, editor.selectionEnd);
    if (!text) return toast(label('noSelection'));
    if (text.length > 24000) return toast(fr() ? 'Sélection trop longue : 24 000 caractères maximum.' : 'Selection too long: 24,000 characters maximum.', 'danger');
    appendContext(`${fr() ? 'Passage explicitement sélectionné' : 'Explicitly selected passage'} (${doc.path}, ${label(docState)}) :\n${text}`);
  }
  // Port D38 : le navigateur integre est une vue Electron sans contrat ; la surface le dit.
  async function commandBrowser(action) {
    if (!window.acaos?.browser) return toast(label('unavailable'), 'danger');
    try {
      const response = await window.acaos.browser.command({ action, url: document.querySelector('#browser-address').value });
      if (response?.error && !response.state) throw Error(response.error);
      if (response?.state) onBrowserState(response);
      boundsStamp = ''; scheduleBounds();
    } catch (error) { onBrowserState({ state: 'error', error: error.message }); }
  }
  function onBrowserState(state) {
    browserState = { ...browserState, ...state };
    const address = document.querySelector('#browser-address');
    if (state.url && document.activeElement !== address) address.value = state.url;
    document.querySelector('#browser-status').textContent = browserState.error ? label('browserFailure') + ' (' + browserState.error + ')' : label(browserState.state === 'empty' ? 'browserEmpty' : browserState.state);
    document.querySelector('#browser-status').dataset.state = browserState.state;
    viewport.dataset.loaded = String(Boolean(browserState.url));
    scheduleBounds();
  }
  function scheduleBounds() {
    if (!browserState.url) return;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const rect = viewport.getBoundingClientRect();
      const overlays = [...document.querySelectorAll('dialog[open], #drawer, #welcome, #tour, #chat-history-panel, #explorer-context-menu')].some(el => !el.hidden && el.getBoundingClientRect().width > 0);
      const value = { action: 'bounds', visible: surface === 'chat' && elements.browser.dataset.reduced !== 'true' && !overlays && !overlayPending && !document.hidden,
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } };
      const stamp = JSON.stringify(value);
      if (stamp !== boundsStamp) { boundsStamp = stamp; window.acaos?.browser?.command(value).catch(() => {}); }
    });
  }
  window.acaos?.browser?.onState(onBrowserState);
  new ResizeObserver(() => { arrange(); }).observe(shell);
  new ResizeObserver(scheduleBounds).observe(viewport);
  new MutationObserver(scheduleBounds).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden','open','class'] });
  document.addEventListener('visibilitychange', scheduleBounds);
  document.querySelector('#document-open-form').addEventListener('submit', event => { event.preventDefault(); openDocument(document.querySelector('#document-path').value.trim()); });
  document.querySelector('#browser-form').addEventListener('submit', event => { event.preventDefault(); commandBrowser('open'); });
  document.querySelector('#explorer-tree').addEventListener('dblclick', event => {
    const file = event.target.closest('.tree-file[data-path]');
    if (file) { showChat(); openDocument(file.dataset.path); }
  });
  document.querySelector('#explorer-tree').addEventListener('toggle', event => {
    if (event.target instanceof HTMLDetailsElement && event.target.open && !event.target.classList.contains('tree-root')) loadExplorerBranch(event.target);
  }, true);

  document.querySelector('#explorer-tree').addEventListener('keydown', event => {
    const file = event.target.closest('.tree-file[data-path]');
    if (file && event.key === 'Enter') { event.preventDefault(); showChat(); openDocument(file.dataset.path); }
  });
  document.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    const tab = event.target.closest('[data-table-tab]');
    if (tab) {
      const id = tab.dataset.tableTab; activate(id);
      const target = id === 'chat' ? document.querySelector('#chat-input') : id === 'editor' ? editor : id === 'browser' ? document.querySelector('#browser-address') : document.querySelector('.tree-file,.tree-summary');
      if (target && !target.disabled) target.focus();
      return;
    }
    const button = event.target.closest('[data-table-action]'); if (!button) return;
    const action = button.dataset.tableAction, id = button.closest('[data-table-id]')?.dataset.tableId;
    if (action === 'surface-options' || action === 'layout-options') {
      const menu = action === 'layout-options' ? toolbar.querySelector('#table-layout-options') : elements[id].querySelector('.table-options');
      overlayPending = true;

      boundsStamp = ''; menu.showModal(); button.setAttribute('aria-expanded', 'true'); menu.querySelector('button').focus();
      overlayPending = false; scheduleBounds();
      return;
    }
    if (button.closest('#table-layout-options')) {
      button.closest('dialog').close(); toolbar.querySelector('[data-table-action=layout-options]').focus(); scheduleBounds();
      if (action === 'close-layout') return;
    }
    if (action === 'close-options') { button.closest('dialog').close(); elements[id].querySelector('[data-table-action=surface-options]').focus(); scheduleBounds(); return; }
    if (action === 'reopen') { activate(id); elements[id].querySelector('[data-table-grip]').focus(); return; }
    if (action === 'reduce' && elements[id].dataset.reduced === 'true') { button.closest('dialog').close(); activate(id); elements[id].querySelector('[data-table-action=surface-options]').focus(); return; }
    if (id && button.closest('.table-options')) { button.closest('dialog').close(); elements[id].querySelector('[data-table-action=surface-options]').focus(); }
    if (action === 'left' || action === 'right') { move(id, action === 'left' ? -1 : 1); elements[id].querySelector('[data-table-action=surface-options]').focus(); }
    else if (action === 'arrange') { arranging = !arranging; renderLayout(); toolbar.querySelector('[data-table-action=layout-options]').focus(); }
    else if (action === 'reduce' || action === 'close-tool') { change(() => {
      layout.companion = null; layout.active = 'chat'; layout.reduced.chat = false;
      for (const tool of toolIds) layout.reduced[tool] = true;
    }); toolbar.querySelector('[data-table-tab=chat]')?.focus(); }
    else if (action === 'maximize') { maximized = maximized === id ? null : id; activate(id); }
    else if (action === 'restore') { if (maximized) maximized = null; else if (previous) { const current = layout; layout = previous; previous = current; } persist(); renderLayout(); toast(label('restored')); }
    else if (action === 'reset') change(() => { layout = defaults(); });
    else if (action === 'open-file') openDocument(document.querySelector('#document-path').value.trim());
    else if (action === 'open-selected') { showChat(); openDocument(explorerTreeState.selected); }
    else if (action === 'go') commandBrowser('open');
    else if (action === 'save') saveDocument();
    else if (action === 'reload-file' && doc) openDocument(doc.path);
    else if (action === 'selection') attachSelection();
    else if (['back','forward','stop'].includes(action)) commandBrowser(action);
    else if (action === 'refresh') commandBrowser('reload');
    else if (action === 'external') {
      const url = browserState.url || document.querySelector('#browser-address').value;
      window.acaos?.openExternal(url).then(result => { if (typeof result === 'string' && result) toast(result,'danger'); }).catch(error => toast(error.message,'danger'));
    } else if (action === 'source') {
      if (browserState.url) appendContext(`${fr() ? 'Lien joint · contenu non partagé' : 'Attached link · page content not shared'} : ${browserState.url}`, label('linkAdded'));
    }
  });
  document.addEventListener('close', event => {
    if (event.target.id === 'table-layout-options') {
      const trigger = toolbar.querySelector('[data-table-action=layout-options]'); trigger?.setAttribute('aria-expanded','false'); trigger?.focus(); boundsStamp = ''; scheduleBounds(); return;
    }
    if (event.target.matches?.('.table-options')) { const trigger = event.target.closest('[data-table-id]')?.querySelector('[data-table-action=surface-options]'); trigger?.setAttribute('aria-expanded','false'); trigger?.focus(); boundsStamp = ''; scheduleBounds(); }
  }, true);
  let gesture = null;
  document.addEventListener('pointerdown', event => {
    if (!(event.target instanceof Element)) return;
    if (event.button !== 0 || surface !== 'chat') return;
    const grip = event.target.closest('[data-table-grip]'), resize = event.target.closest('.table-resize');
    if (!grip && !resize) return;
    if (!arranging) return;
    const element = (grip || resize).closest('[data-table-id]');
    gesture = { id: element.dataset.tableId, node: grip || resize, kind: grip ? 'move' : 'resize', x: event.clientX, y: event.clientY, width: layout.widths[element.dataset.tableId], destination: null, started: false };
    gesture.node.setPointerCapture(event.pointerId);
  });
  document.addEventListener('pointermove', event => {
    if (!gesture || !(event.buttons & 1)) return;
    const delta = event.clientX - gesture.x;
    if (!gesture.started && Math.hypot(delta, event.clientY - gesture.y) < 6) return;
    gesture.started = true;
    if (gesture.kind === 'resize') { layout.widths[gesture.id] = Math.max(240, Math.min(900, gesture.width + delta)); arrange(); }
    else {
      for (const id of ids) {
        const rect = elements[id].getBoundingClientRect();
        const target = rect.width && event.clientX >= rect.left && event.clientX <= rect.right;
        elements[id].classList.toggle('table-destination', Boolean(target));
        if (target) gesture.destination = id;
      }
    }
  });
  function endGesture(cancelled) {
    if (!gesture) return;
    const value = gesture; gesture = null;
    ids.forEach(id => elements[id].classList.remove('table-destination'));
    if (cancelled) { layout.widths[value.id] = value.width; arrange(); return; }
    if (value.kind === 'move' && value.started && value.destination && value.destination !== value.id) {
      const index = layout.order.indexOf(value.destination);
      change(() => { layout.order.splice(layout.order.indexOf(value.id),1); layout.order.splice(index,0,value.id); });
      elements[value.id].querySelector('[data-table-grip]').focus();
    } else if (value.kind === 'resize' && value.started) { previous = structuredClone(layout); previous.widths[value.id] = value.width; persist(); }
    else if (value.kind === 'move') activate(value.id);
  }
  document.addEventListener('pointerup', () => endGesture(false));
  document.addEventListener('pointercancel', () => endGesture(true));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && gesture) { event.preventDefault(); event.stopImmediatePropagation(); endGesture(true); return; }
    if (!(event.target instanceof Element)) return;
    const grip = event.target.closest('[data-table-grip]'), resize = event.target.closest('.table-resize');
    if (grip && event.altKey && ['ArrowLeft','ArrowRight'].includes(event.key)) {
      event.preventDefault(); event.stopImmediatePropagation(); const id = grip.dataset.tableGrip;
      move(id, event.key === 'ArrowLeft' ? -1 : 1); elements[id].querySelector('[data-table-grip]').focus();
    } else if (resize && ['ArrowLeft','ArrowRight'].includes(event.key)) {
      event.preventDefault(); const id = resize.closest('[data-table-id]').dataset.tableId;
      change(() => { layout.widths[id] = Math.max(240, Math.min(900, layout.widths[id] + (event.key === 'ArrowLeft' ? -24 : 24))); });
      resize.focus();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && document.activeElement === editor) { event.preventDefault(); saveDocument(); }
  }, true);

  window.addEventListener('beforeunload', event => { if (docState === 'dirty' || operation) { event.preventDefault(); event.returnValue = false; } });
  window.acaTable = { activate, syncSurface, move, validate, openDocument, saveDocument, attachSelection, commandBrowser, activity, get layout() { return structuredClone(layout); }, get documentState() { return docState; } };
  persist(); renderLayout(); statusEditor(); onBrowserState(browserState); syncSurface();
  if (savedDocument?.path) openDocument(savedDocument.path, false, false);
})();
