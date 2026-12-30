// Conversion de l'index de l'adaptateur (contrat schema 1) vers le format du noyau { mocs, docs, links }.
// MOC = note dont le titre commence par « MOC » ou qui porte le tag « moc ». Chaque note est rattachée au MOC qui la cite,
// sinon au MOC le plus proche dans le graphe (propagation en largeur) ; une note sans aucun lien devient orpheline.
export function toBrainData(index) {
  const docs = index.docs.slice().sort((a, b) => a.id.localeCompare(b.id));
  const base = d => (d.id || '').split('/').pop();
  const isMoc = d => /(^|\/)moc(\/|$)/i.test(d.folder || '') || /^moc\b/i.test(d.title) || /^_?moc[-_ ]/i.test(base(d)) || (d.tags || []).some(t => String(t).toLowerCase() === 'moc');
  const mocDocs = docs.filter(isMoc), mocOf = new Map(mocDocs.map((d, k) => [d.id, k]));
  const ok = (index.links || []).filter(l => l.state === 'ok' && l.target && l.target !== l.source);
  const adj = new Map(docs.map(d => [d.id, []])); ok.forEach(l => { adj.get(l.source)?.push(l.target); adj.get(l.target)?.push(l.source); });
  const owner = new Map(mocOf); let front = mocDocs.map(d => d.id);
  while (front.length) { const nx = []; for (const id of front) for (const n of adj.get(id) || []) if (!owner.has(n)) { owner.set(n, owner.get(id)); nx.push(n); } front = nx; }
  const mocs = mocDocs.length ? mocDocs.map(d => d.title.replace(/^moc\s*[:\-–—]?\s*/i, '') || d.title) : ['Notes'];
  const out = docs.map(d => ({ id: d.id, title: d.title, moc: owner.get(d.id) ?? 0, isMoc: mocOf.has(d.id), tags: d.tags || [], excerpt: d.excerpt || '', folder: d.folder, mtime: d.mtime }));
  const seen = new Set(), links = [];
  for (const l of ok) { const k = l.source < l.target ? l.source + '\0' + l.target : l.target + '\0' + l.source; if (seen.has(k)) continue; seen.add(k); links.push([l.source, l.target, mocOf.has(l.source) || mocOf.has(l.target) ? 'moc' : 'lien']); }
  const issues = (index.links || []).filter(l => l.state !== 'ok').map(l => ({ source: l.source, text: l.text, state: l.state }));
  return { mocs, docs: out, links, issues };
}
