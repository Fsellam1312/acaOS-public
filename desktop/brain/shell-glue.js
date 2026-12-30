// [BRAIN] montage dans le shell acaOS : vue « Brain » du groupe Mémoire du rail.
// La vue « brain » (views.js) pose un emplacement vide #brain-slot ; on y déplace la section Brain, chargée au premier
// passage seulement. Hors de la vue, la scène est masquée (aucun rendu) mais garde son état.
import { mountBrain } from './brain-mount.js';
if (window.brainHost) {
  if (!document.getElementById('brain-css-v412')) { const l = document.createElement('link'); l.id = 'brain-css-v412'; l.rel = 'stylesheet'; l.href = new URL('./brain.css', import.meta.url).href; document.head.appendChild(l); }
  const host = document.createElement('section');
  host.id = 'brain-section'; host.setAttribute('aria-label', 'Brain'); host.style.cssText = 'width:100%;height:100%;position:relative';
  const empty = document.createElement('div'); empty.className = 'brain-empty'; empty.hidden = true;
  empty.innerHTML = '<p><strong>Ton Brain est vide pour l’instant.</strong></p><p>Il se remplit avec les notes Markdown de ton espace (dossier acaBrain). Elles apparaîtront ici, reliées entre elles.</p>';
  host.appendChild(empty);
  let inst = null, busy = null, visible = false;
  const report = (r) => { try { window.brainHost.report && window.brainHost.report(r); } catch (e) {} };
  async function open() {
    if (inst) { inst.show(); return inst; }
    if (busy) return busy;
    busy = (async () => {
      const index = await window.brainHost.getIndex();
      if (!index.docs.length) { empty.hidden = false; return null; }
      empty.hidden = true;
      inst = await mountBrain(host, window.brainHost, {});
      if (!visible) inst.hide();
      return inst;
    })().catch((e) => { empty.hidden = false; empty.querySelector('p').textContent = 'Brain n’a pas pu s’ouvrir : ' + e.message; report({ step: 'erreur', e: e.message }); return null; })
      .finally(() => { busy = null; });
    return busy;
  }
  function fit(slot) {
    const main = document.getElementById('main'); if (!main || !slot) return;
    const top = slot.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop;
    slot.style.height = Math.max(420, main.clientHeight - top - 16) + 'px';
  }
  function sync() {
    const slot = document.getElementById('brain-slot');
    const on = !!slot && document.body.dataset.surface !== 'chat';
    if (on) {
      if (host.parentNode !== slot) slot.appendChild(host);
      fit(slot); visible = true; open();
    } else if (visible) {
      visible = false; inst && inst.hide();
    }
  }
  const main = document.getElementById('main');
  if (main) {
    new MutationObserver(sync).observe(main, { childList: true });
    new ResizeObserver(() => { const s = document.getElementById('brain-slot'); if (s) fit(s); }).observe(main);
  }
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['data-surface', 'data-section'] });
  window.__brainShell = { open, sync, get instance() { return inst; }, hide() { inst && inst.hide(); }, show() { inst && inst.show(); },
    unmount() { inst && inst.unmount(); inst = null; } }; // diagnostic et recette uniquement
  sync();
}
