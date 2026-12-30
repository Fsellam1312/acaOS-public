

const $ = (selector) => document.querySelector(selector);
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const list = (value) => Array.isArray(value) ? value : [];
const normalize = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const pref = {
  get(key, fallback) { try { return localStorage.getItem('acaos.ui.' + key) || fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem('acaos.ui.' + key, value); } catch {                                 } },
};

const VIEW_KEYS = ['cockpit', 'objectives', 'vault', 'brain', 'journal', 'notes', 'tools', 'audits'];
// D38 : seules ces vues sont dans la navigation de la page fennec ; le code des autres reste.
const NAV_VIEWS = ['cockpit', 'brain', 'tools'];
// D38 : Alt+1 a Alt+9 suivent cet ordre (rail, puis rails de la table).
const NAV_SHORTCUTS = ['chat', 'cockpit', 'brain', 'tools', 'table:chat', 'table:apps', 'table:editor', 'table:explorer', 'table:browser'];
const ZONE_COLORS = ['var(--accent)', 'var(--blue)', 'var(--gold)', 'var(--purple)', 'var(--red)'];

let SPACES = [];
const adoptSpaces = (spaces) => {
  SPACES = Array.isArray(spaces) ? spaces : [];
  return SPACES;
};
const spaceSlugs = () => SPACES.map((s) => s.slug);
// E3 : nom affichable d'un espace. Tant qu'il n'est pas connu (espaces pas encore reçus, identité absente ou inconnue, nom vide) : « acaOS », jamais « undefined ».
const spaceName = (slug) => {
  const space = slug ? SPACES.find((s) => s && s.slug === slug) : null;
  const label = space && typeof space.name === 'string' ? space.name.trim() : '';
  return label || 'acaOS';
};
function dayKey(date) {
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
}

function clip(text, max = 66) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? clean.slice(0, max - 1) + '…' : clean;
}
