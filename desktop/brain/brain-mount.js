// Brain v4.12 — point d'entrée unique pour le shell acaOS.
// mountBrain(host, adapter, options) -> { unmount, hide, show, setTheme, replayIntro, select, info, refresh }
import { createBrainCore } from './brain-core.js';
import { computeLayout } from './layout.js';
import { toBrainData } from './adapt-index.js';
import { TEMPLATE } from './template.js';

const CSS_ID = 'brain-css-v412';
function ensureCss() { if (document.getElementById(CSS_ID)) return; const l = document.createElement('link'); l.id = CSS_ID; l.rel = 'stylesheet'; l.href = new URL('./brain.css', import.meta.url).href; document.head.appendChild(l); }

export async function mountBrain(host, adapter, options = {}) {
  if (!host || !adapter || typeof adapter.getIndex !== 'function') throw new Error('mountBrain : hôte et adaptateur { getIndex, read } requis');
  ensureCss();
  const root = document.createElement('div'); root.className = 'brain-root'; root.dataset.theme = options.theme || 'graphite'; root.innerHTML = TEMPLATE; host.appendChild(root);
  let core = null, alive = true, unsub = null, layoutCache = null, hidden = false;
  async function build(keepSel) {
    const index = await adapter.getIndex(); if (!alive) return;
    const D = toBrainData(index), L = computeLayout(D, layoutCache && layoutCache.K === D.mocs.length ? { assignment: layoutCache.assignment } : {});
    layoutCache = { K: D.mocs.length, assignment: L.assignment }; Object.assign(D, { pos: Array.from(L.pos), orbits: L.orbits, belt: L.belt });
    const sel = keepSel && core ? core.currentId() : null;
    if (core) { core.destroy(); root.innerHTML = TEMPLATE; }
    core = createBrainCore(root, D, { reducedMotion: options.reducedMotion, reglages: options.reglages, pinnedMoc: options.pinnedMoc,
      readNote: async d => (await adapter.read(typeof d === 'string' ? d : d.id)).content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '') });
    if (sel) core.select(sel);
    if (hidden) core.setVisible(false); // [acaOS] une reconstruction pendant que Brain est masqué reste masquée
    return D;
  }
  let Dcur = await build(false);
  if (typeof adapter.onChange === 'function') unsub = adapter.onChange(() => { if (alive) build(true).then(D => { if (D) Dcur = D; }); });
  return {
    data: () => Dcur,
    hide() { hidden = true; core?.setVisible(false); root.hidden = true; },
    show() { hidden = false; root.hidden = false; core?.setVisible(true); },
    setTheme(t) { root.dataset.theme = t; },
    replayIntro() { core?.replayIntro(); },
    select(id) { core?.select(id); },
    info() { return core?.info(); },
    debug() { return core?.debug.__brain; },
    refresh() { return build(true).then(D => { if (D) Dcur = D; return D; }); },
    unmount() { if (!alive) return; alive = false; try { unsub && unsub(); } catch (e) {} core?.destroy(); core = null; root.remove(); },
  };
}
