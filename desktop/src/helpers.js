// acaOS renderer - shared primitives, loaded first. DOM helpers,
// HTML escaping, persisted UI preferences and the shared key lists.
// No state and no i18n here: the layers above only read these.
const $ = (selector) => document.querySelector(selector);
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const list = (value) => Array.isArray(value) ? value : [];
const normalize = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// Persisted UI preferences: namespaced browser storage. The UI works
// without storage (private mode): every get carries its fallback.
const pref = {
  get(key, fallback) { try { return localStorage.getItem('acaos.ui.' + key) || fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem('acaos.ui.' + key, value); } catch { /* UI works without storage. */ } },
};
// Ordered view keys: they drive the tile order.
const VIEW_KEYS = ['cockpit', 'objectives', 'vault', 'journal', 'notes', 'tools', 'audits'];
// Alt+n opens the view at its rail number. 3 stays free since the
// application view left (D37): no other view's shortcut moves.
const VIEW_SHORTCUTS = { cockpit: 1, objectives: 2, vault: 4, journal: 5, notes: 6, tools: 7, audits: 8 };
const ZONE_COLORS = ['var(--accent)', 'var(--blue)', 'var(--gold)', 'var(--purple)', 'var(--red)'];

// The life spaces, from the snapshot (config/spaces.yaml via main.js). None
// is invented here (foundations D22): until the first snapshot the list is
// empty, and an install without spaces is told how to create them.
let SPACES = [];
const adoptSpaces = (spaces) => {
  SPACES = Array.isArray(spaces) ? spaces : [];
  return SPACES;
};
const spaceSlugs = () => SPACES.map((s) => s.slug);
const spaceName = (slug) => {
  const space = SPACES.find((s) => s.slug === slug);
  return space ? space.name : slug;
};
function dayKey(date) {
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
}
// --- shared text helper -------------------------------------------------
function clip(text, max = 66) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? clean.slice(0, max - 1) + '…' : clean;
}
