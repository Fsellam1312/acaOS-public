// Adaptateur hôte (process main Electron). Seul à toucher le disque ; valide chemins et versions.
// acaOS v0.2 : lecture seule (pas de create/save) ; un coffre absent donne un index vide.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { parseNote } = require('./parse.js');
const MAX = 2 * 1024 * 1024;
function createAdapter(rootDir) {
  let root = null;
  const ready = () => { if (!root && fs.existsSync(rootDir)) root = fs.realpathSync(rootDir); return root; };
  const hash = b => crypto.createHash('sha1').update(b).digest('hex').slice(0, 16);
  function resolveId(id) {
    if (!ready()) throw new Error('COFFRE_ABSENT');
    if (typeof id !== 'string' || !id.endsWith('.md') || id.includes('\0') || path.isAbsolute(id)) throw new Error('ID_INVALIDE');
    const p = path.resolve(root, id);
    if (!p.startsWith(root + path.sep)) throw new Error('HORS_PERIMETRE');
    if (fs.existsSync(p) && !fs.realpathSync(p).startsWith(root + path.sep)) throw new Error('LIEN_SYMBOLIQUE_REFUSE');
    return p;
  }
  function walk(dir, out) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const p = path.join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) walk(p, out); else if (e.name.endsWith('.md')) out.push(p);
    }
    return out;
  }
  function getIndex() {
    const docs = [], raw = [];
    if (!ready()) return { schema: 1, docs, links: [] };
    for (const p of walk(root, [])) {
      const st = fs.statSync(p); if (st.size > MAX) continue;
      const md = fs.readFileSync(p, 'utf8'), id = path.relative(root, p).split(path.sep).join('/'), r = parseNote(md);
      docs.push({ id, title: r.title || path.basename(p, '.md'), folder: path.dirname(id), tags: r.tags, version: hash(md), mtime: st.mtimeMs, excerpt: md.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---/, '').replace(/[#>*`\[\]]/g, '').trim().slice(0, 240) });
      raw.push({ id, links: r.links });
    }
    const byName = new Map();
    for (const d of docs) for (const k of [d.title.toLowerCase(), path.basename(d.id, '.md').toLowerCase()]) { if (!byName.has(k)) byName.set(k, new Set()); byName.get(k).add(d.id); }
    const links = [];
    for (const { id, links: ls } of raw) for (const l of ls) {
      let target = null, state = 'missing';
      if (l.type === 'markdown') { const t = path.posix.normalize(path.posix.join(path.posix.dirname(id), l.target)); if (docs.some(d => d.id === t)) { target = t; state = 'ok'; } }
      else { const c = byName.get(l.target.toLowerCase()); if (c && c.size === 1) { target = [...c][0]; state = 'ok'; } else if (c) state = 'ambiguous'; }
      links.push({ source: id, target, text: l.target, type: l.type, state, offset: l.offset });
    }
    return { schema: 1, docs, links };
  }
  return {
    getIndex,
    read(id) { const p = resolveId(id); const md = fs.readFileSync(p, 'utf8'); return { id, content: md, version: hash(md) }; },
  };
}
module.exports = { createAdapter };
