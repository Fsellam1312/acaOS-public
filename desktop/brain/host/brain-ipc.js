// [BRAIN] côté main Electron : expose le coffre acaBrain au renderer, en LECTURE SEULE (index, lecture d'une note).
// install({ ipcMain, win, vault, trusted }) ; trusted(event) = même contrôle d'expéditeur que les autres canaux acaOS. vault = dossier racine des notes (acaOS : <ACAOS_ROOT>\acaBrain).
// La surveillance des fichiers ne démarre qu'à la première ouverture de Brain.
const fs = require('fs');
exports.install = ({ ipcMain, win, vault, trusted = () => true, version = '4.12' }) => {
  const { createAdapter } = require('./adapter-node.js');
  const ad = createAdapter(vault);
  const wrap = f => async (e, ...a) => { if (!trusted(e)) return { ok: false, e: 'EXPEDITEUR_REFUSE' }; try { return { ok: true, v: await f(...a) }; } catch (e) { return { ok: false, e: e.message }; } };
  let tm = null, w = null;
  const watch = () => {
    if (w || !fs.existsSync(vault)) return;
    try {
      w = fs.watch(vault, { recursive: true }, (_t, f) => {
        if (f && !String(f).endsWith('.md')) return;
        clearTimeout(tm); tm = setTimeout(() => { if (!win.isDestroyed()) win.webContents.send('brain:changed'); }, 250);
      });
      w.on('error', () => { try { w.close(); } catch (e) {} w = null; });
    } catch (e) { w = null; }
  };
  for (const ch of ['brain:index', 'brain:read', 'brain:meta']) ipcMain.removeHandler(ch);
  ipcMain.handle('brain:index', wrap(() => { watch(); return ad.getIndex(); }));
  ipcMain.handle('brain:read', wrap(id => ad.read(id)));
  ipcMain.handle('brain:meta', () => ({ version, label: 'Brain' }));
  win.on('closed', () => { clearTimeout(tm); try { w && w.close(); } catch (e) {} w = null; });
};
