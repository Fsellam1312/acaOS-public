// Parsing liens/tags — partagé hôte (Node) et renderer.
// acaOS : en-têtes Windows (CRLF) acceptés ; « title: » et « type: moc » de l'en-tête sont lus (MOC du coffre acaOS32).
(function (root) {
  function stripCode(md) { return md.replace(/```[\s\S]*?```/g, m => ' '.repeat(m.length)).replace(/`[^`\n]*`/g, m => ' '.repeat(m.length)); }
  const unquote = s => s.trim().replace(/^(["'])(.*)\1$/, '$2').trim();
  function parseNote(md) {
    md = md.replace(/^﻿/, '');
    const clean = stripCode(md), links = [], tags = new Set();
    const fm = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    let fmTitle = null, fmType = null;
    if (fm) {
      const t = fm[1].match(/^tags:\s*\[([^\]]*)\]/m); if (t) t[1].split(',').map(unquote).filter(Boolean).forEach(x => tags.add(x));
      const tl = fm[1].match(/^tags:\s*\r?\n((?:[ \t]*-[^\n]*\r?\n?)+)/m); if (tl) tl[1].split(/\r?\n/).map(l => unquote(l.replace(/^\s*-\s*/, ''))).filter(Boolean).forEach(x => tags.add(x));
      const ti = fm[1].match(/^title:\s*(.+)$/m); if (ti) fmTitle = unquote(ti[1]) || null;
      const ty = fm[1].match(/^type:\s*(.+)$/m); if (ty) fmType = unquote(ty[1]).toLowerCase();
    }
    if (fmType === 'moc') tags.add('moc');
    const body = fm ? clean.slice(fm[0].length) : clean;
    const off = fm ? fm[0].length : 0;
    let m; const wiki = /\[\[([^\]|#]+)(#[^\]|]*)?(\|[^\]]*)?\]\]/g;
    while ((m = wiki.exec(body))) links.push({ type: 'wiki', target: m[1].trim(), anchor: m[2] ? m[2].slice(1) : null, offset: m.index + off });
    const mdl = /\[[^\]]*\]\(([^)\s]+\.md)(#[^)]*)?\)/g;
    while ((m = mdl.exec(body))) if (!/^[a-z]+:/i.test(m[1])) { let t = m[1]; try { t = decodeURI(t); } catch (e) {} links.push({ type: 'markdown', target: t, offset: m.index + off }); }
    const tg = /(^|\s)#([\p{L}\d_\-/]+)/gu;
    while ((m = tg.exec(body.replace(/^#+\s.*$/gm, '')))) tags.add(m[2]);
    const h = body.match(/^#\s+(.+?)\s*$/m);
    return { title: fmTitle || (h ? h[1].trim() : null), type: fmType, links, tags: [...tags] };
  }
  const api = { parseNote };
  if (typeof module !== 'undefined') module.exports = api; else root.BrainParse = api;
})(this);
