const { contextBridge, ipcRenderer } = require('electron');

// [BRAIN] pont Brain, lecture seule : index et lecture des notes du coffre acaBrain.
{ const call = async (ch, ...a) => { const r = await ipcRenderer.invoke(ch, ...a); if (!r.ok) throw new Error(r.e); return r.v; };
  contextBridge.exposeInMainWorld('brainHost', { meta: () => ipcRenderer.invoke('brain:meta'), getIndex: () => call('brain:index'), read: id => call('brain:read', id), onChange: f => { const h = () => f(); ipcRenderer.on('brain:changed', h); return () => ipcRenderer.removeListener('brain:changed', h); } }); }

contextBridge.exposeInMainWorld('acaos', {
  // 2026-11-29 : Fichiers, Document et Navigateur (lib/worktable.js, lib/explorer.cjs).
  documents: {
    open: (relative) => ipcRenderer.invoke('document-open', relative),
    list: (relative) => ipcRenderer.invoke('document-list', relative),
    save: (document) => ipcRenderer.invoke('document-save', document),
    dirty: (value) => ipcRenderer.invoke('document-dirty', value),
    discard: () => ipcRenderer.invoke('document-discard'),
  },
  browser: {
    command: (value) => ipcRenderer.invoke('worktable-browser', value),
    onState: (callback) => {
      const listener = (_e, state) => callback(state);
      ipcRenderer.on('worktable-browser-state', listener);
      return () => ipcRenderer.removeListener('worktable-browser-state', listener);
    },
  },
  explorerTree: options => ipcRenderer.invoke('explorer-tree', options),
  explorerReveal: (rel) => ipcRenderer.invoke('explorer-reveal', rel),
  explorerCopyPath: (rel) => ipcRenderer.invoke('explorer-copy-path', rel),
  snapshot: () => ipcRenderer.invoke('snapshot'),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  openPath: (p) => ipcRenderer.invoke('open-path', p),
  writeLoopFeedback: (caseId, answers) => ipcRenderer.invoke('write-loop-feedback', caseId, answers),
  undo: (id) => ipcRenderer.invoke('undo-snapshot', id),
  // The tour's feedback: no argument asks whether it is due; a text or null
  // (skipped) records the answer through scripts/asks.py.
  tourFeedback: (answer) => ipcRenderer.invoke('tour-feedback', answer),
  // The chat with the user's agent (main.js, desktop/lib/acp.js).
  chat: {
    agents: () => ipcRenderer.invoke('chat-agents'),
    sessions: (agent) => ipcRenderer.invoke('chat-sessions', agent),
    open: (agent, sessionId) => ipcRenderer.invoke('chat-open', agent, sessionId || null),
    send: (sessionId, text) => ipcRenderer.invoke('chat-send', sessionId, text),
    cancel: (sessionId) => ipcRenderer.invoke('chat-cancel', sessionId),
    permission: (requestId, optionId) => ipcRenderer.invoke('chat-permission', requestId, optionId),
    onEvent: (callback) => {
      const listener = (_e, payload) => callback(payload);
      ipcRenderer.on('chat-event', listener);
      return () => ipcRenderer.removeListener('chat-event', listener);
    },
  },
});
