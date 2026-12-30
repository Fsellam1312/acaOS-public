'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { TextDecoder } = require('node:util');
const LIMIT = 2 * 1024 * 1024;
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const extensions = new Set(['.md', '.txt', '.csv', '.json', '.yaml', '.yml', '.js', '.css', '.html', '.py']);

function createDocumentStore(root) {
  root = fs.realpathSync(root);
  function resolve(relative) {
    if (typeof relative !== 'string' || !relative || relative.length > 2048) throw Error('Invalid file path');
    const file = path.resolve(root, relative);
    if (!file.startsWith(root + path.sep)) throw Error('File outside workspace');
    const parts = path.relative(root, file).split(path.sep);
    if (parts.some(p => p.startsWith('.') || p === 'node_modules')) throw Error('Protected file');
    if (!extensions.has(path.extname(file).toLowerCase())) throw Error('Text file type not supported');
    let cursor = root;
    for (const part of parts) {
      cursor = path.join(cursor, part);
      if (fs.lstatSync(cursor).isSymbolicLink()) throw Error('Linked files are not supported');
    }
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > LIMIT) throw Error('File unsupported or larger than 2 MB');
    return file;
  }
  const writable = relative => /^(acaBrain|context|config|memory)[/\\]/.test(relative);
  function read(relative) {
    const file = resolve(relative);
    const bytes = fs.readFileSync(file);
    const bom = bytes.subarray(0, 3).equals(Buffer.from([239,187,191]));
    const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(bom ? 3 : 0));
    if (content.includes('\0')) throw Error('Binary file');
    return { path: relative, content, revision: hash(bytes), bom, newline: content.includes('\r\n') ? 'crlf' : 'lf', writable: writable(relative) };
  }
  function save(doc) {
    if (!doc || typeof doc.content !== 'string' || typeof doc.revision !== 'string') throw Error('Invalid document');
    const file = resolve(doc.path);
    if (!writable(doc.path)) throw Error('Core files are read-only in the worktable');
    const current = read(doc.path);
    if (current.revision !== doc.revision) return { error: 'File changed outside the editor. Reopen it before saving.', conflict: true };
    const normalized = doc.content.replace(/\r\n|\r/g, '\n');
    const text = (current.bom ? '\uFEFF' : '') + (current.newline === 'crlf' ? normalized.replace(/\n/g, '\r\n') : normalized);
    const bytes = Buffer.from(text, 'utf8');
    if (bytes.length > LIMIT) throw Error('Document larger than 2 MB');
    const temporary = file + '.worktable-' + crypto.randomBytes(8).toString('hex') + '.tmp';
    try {
      fs.writeFileSync(temporary, bytes, { flag: 'wx', mode: fs.statSync(file).mode });

      if (hash(fs.readFileSync(file)) !== doc.revision) return { error: 'File changed outside the editor.', conflict: true };
      fs.renameSync(temporary, file);
    } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
    return { ok: true, revision: hash(bytes) };
  }
  const explorer = require('./explorer.cjs').createExplorer(root);
  const list = options => explorer.list(options);
  return { read, save, list };
}

function browserUrl(value) {
  if (typeof value !== 'string' || value.length > 4096) return null;
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : null; } catch { return null; }
}

function install({ ipcMain, trusted, getWindow, root, electron, language = () => 'en' }) {
  const store = createDocumentStore(root);
  let dirty = false, browser = null, status = { url: '', state: 'empty' };
  const fr = () => language() === 'fr';
  const guarded = (name, action) => ipcMain.handle(name, async (event, value) => {
    if (!trusted(event)) return { error: 'Unauthorized sender' };
    try { return await action(value); } catch (error) { return { error: error.message }; }
  });
  guarded('document-open', value => store.read(value));
  guarded('document-list', value => store.list(value));
  guarded('document-save', value => store.save(value));
  guarded('document-dirty', value => { dirty = value === true; return { ok: true }; });
  guarded('document-discard', async () => {
    if (!dirty) return { ok: true };
    const result = await electron.dialog.showMessageBox(getWindow(), { type: 'warning', buttons: fr() ? ['Continuer à modifier', 'Abandonner les modifications'] : ['Keep editing', 'Discard changes'], defaultId: 0, cancelId: 0, message: fr() ? 'Ce document contient des modifications non enregistrées.' : 'This document has unsaved changes.', detail: fr() ? 'Enregistre le document dans l’éditeur pour conserver tes modifications.' : 'Discarding loses your edits. Save in the editor to keep them.' });
    return { ok: result.response === 1 };
  });
  function publish(update) {
    status = { ...status, ...update };
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send('worktable-browser-state', status);
  }
  function ensureBrowser() {
    if (browser) return browser;
    browser = new electron.WebContentsView({ webPreferences: { partition: 'worktable-browser', nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true } });
    const contents = browser.webContents;
    contents.session.setPermissionRequestHandler((_wc, _permission, done) => done(false));
    contents.session.setPermissionCheckHandler(() => false);
    contents.session.on('will-download', event => event.preventDefault());
    contents.setWindowOpenHandler(() => { publish({ state: 'blocked', error: 'New windows are blocked. Use Open externally.' }); return { action: 'deny' }; });
    for (const event of ['will-navigate', 'will-redirect']) contents.on(event, (e, url) => { if (!browserUrl(url)) { e.preventDefault(); publish({ state: 'blocked', error: 'Only HTTPS pages are supported.' }); } });
    contents.on('did-start-loading', () => publish({ state: 'loading', error: '' }));
    contents.on('did-stop-loading', () => publish({ state: status.state === 'error' ? 'error' : 'ready', url: contents.getURL() }));
    contents.on('did-navigate', (_e, url) => publish({ url }));
    contents.on('did-navigate-in-page', (_e, url, main) => { if (main) publish({ url }); });
    contents.on('did-fail-load', (_e, code, description, _url, main) => { if (main && code !== -3) publish({ state: 'error', error: description }); });
    contents.on('render-process-gone', () => publish({ state: 'error', error: 'Page process stopped. Reload or open externally.' }));
    getWindow().contentView.addChildView(browser);
    browser.setVisible(false);
    return browser;
  }
  guarded('worktable-browser', async value => {
    if (!value || typeof value !== 'object') throw Error('Invalid browser command');
    if (value.action === 'bounds') {
      if (!browser) return { ok: true };
      const win = getWindow(), zoom = win.webContents.getZoomFactor();
      const [width, height] = win.getContentSize();
      const rect = value.rect;
      if (!rect || !['x','y','width','height'].every(k => Number.isFinite(rect[k]))) throw Error('Invalid bounds');
      const x = Math.max(0, Math.min(width, Math.round(rect.x * zoom))), y = Math.max(0, Math.min(height, Math.round(rect.y * zoom)));
      browser.setBounds({ x, y, width: Math.max(0, Math.min(width - x, Math.round(rect.width * zoom))), height: Math.max(0, Math.min(height - y, Math.round(rect.height * zoom))) });
      browser.setVisible(value.visible === true && rect.width > 0 && rect.height > 0);
      return { ok: true };
    }
    if (value.action === 'open') {
      const url = browserUrl(value.url);
      if (!url) throw Error('Enter an HTTPS URL without credentials');
      const view = ensureBrowser();
      publish({ url, state: 'loading', error: '' });
      view.webContents.loadURL(url).catch(error => publish({ state: 'error', error: error.message }));
    } else {
      if (!browser) return { ...status };
      const contents = browser.webContents;
      if (value.action === 'back') { if (contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack(); }
      else if (value.action === 'forward') { if (contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward(); }
      else if (value.action === 'reload') contents.reload();
      else if (value.action === 'stop') contents.stop();
      else if (value.action !== 'state') throw Error('Unknown browser command');
    }
    return { ...status };
  });
  return {
    attachWindow(win) {
      let checking = false, discardClose = false;
      win.on('close', async event => {
        if (!dirty || discardClose) return;
        event.preventDefault();
        if (checking) return;
        checking = true;
        try {
          const result = await electron.dialog.showMessageBox(win, { type: 'warning', buttons: fr() ? ['Continuer à modifier', 'Abandonner et fermer'] : ['Keep editing', 'Discard and close'], defaultId: 0, cancelId: 0, message: fr() ? 'Document non enregistré' : 'Unsaved document', detail: fr() ? 'Enregistre le document dans l’éditeur pour conserver tes modifications.' : 'Save in the editor to keep your changes.' });
          if (result.response === 1) { discardClose = true; dirty = false; win.destroy(); }
        } finally { checking = false; }
      });
      win.on('closed', () => { if (browser && !browser.webContents.isDestroyed()) browser.webContents.close(); browser = null; dirty = false; });
    },
  };
}
module.exports = { createDocumentStore, browserUrl, install };
