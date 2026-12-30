(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.acaFileTools = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  function filePath(value, root) {
    if (typeof value !== 'string' || !value || value.length > 2048 || /[\x00-\x1f]/.test(value)) return null;
    const raw = value.replace(/\\/g, '/');
    if (/^[a-z]+:/i.test(raw) && !/^[a-z]:\//i.test(raw)) return { path:value, safe:false };
    const base = typeof root === 'string' ? root.replace(/\\/g, '/').replace(/\/+$/, '') : '';
    const windows = /^[a-z]:\//i.test(base);
    const absolute = raw.startsWith('/') || /^[a-z]:\//i.test(raw);
    const clean = text => {
      const parts=[];
      for (const part of text.split('/')) {
        if (!part || part==='.') continue;
        if (part==='..') { if (!parts.length || /^[a-z]:$/i.test(parts.at(-1))) return null; parts.pop(); }
        else parts.push(part);
      }
      return (text.startsWith('/') ? '/' : '') + parts.join('/');
    };
    let relative;
    if (absolute) {
      const full=clean(raw), normalized=clean(base);
      const comparison=text=>windows?text.toLowerCase():text;
      if (!full || !normalized || !comparison(full).startsWith(comparison(normalized)+'/')) return {path:value,safe:false};
      relative=full.slice(normalized.length+1);
    } else relative=clean(raw);
    if (!relative || relative.split('/').some(part=>part.startsWith('.') || part.toLowerCase()==='node_modules' || part.includes(':'))) return {path:value,safe:false};
    return {path:relative,safe:true};
  }
  function merge(previous, update, agent, root) {
    const tool={...(previous || {}), role:'tool', agent, id:String(update.toolCallId || '')};
    if (typeof update.kind==='string') tool.kind=update.kind;
    if (typeof update.title==='string') tool.title=update.title.slice(0,2000);
    if (['pending','in_progress','completed','failed'].includes(update.status)) {
      if (tool.status!=='failed' && (tool.status!=='completed' || update.status==='failed')) tool.status=update.status;
    }
    tool.status ||= 'pending';
    if ((Array.isArray(update.locations) && update.locations.length>128) || (Array.isArray(update.content) && update.content.length>128)) tool.filesTruncated=true;
    const files=new Map((tool.files || []).map(file=>[file.key,file]));
    const add=(value,effect) => {
      const normalized=filePath(value,root);if(!normalized)return;
      const key=/^[a-z]:[\\/]/i.test(String(root || ''))?normalized.path.toLowerCase():normalized.path;
      const old=files.get(key);
      if (!old && files.size>=128) {tool.filesTruncated=true;return;}
      files.set(key,{...normalized,key,effect:effect || old?.effect || 'updated'});
    };
    for (const location of Array.isArray(update.locations)?update.locations.slice(0,128):[]) add(location?.path,tool.kind==='delete'?'deleted':null);
    if (tool.kind==='edit' || tool.kind==='read') add(update.rawInput?.file_path ?? update.rawInput?.path,null);
    for (const part of Array.isArray(update.content)?update.content.slice(0,128):[]) {
      if (part?.type!=='diff') continue;
      const effect=({add:'created',update:'modified',delete:'deleted'}[part._meta?.kind] || 'updated');
      add(part.path,effect);
    }
    tool.files=[...files.values()];
    return tool;
  }
  function artifacts(tool) {
    return tool.status==='completed' && ['edit','delete','move'].includes(tool.kind)?(tool.files || []):[];
  }
  function readCount(messages) {
    const seen=new Set();
    for (const tool of messages) if(tool.role==='tool' && tool.kind==='read' && tool.status==='completed') {
      for(const file of tool.files || []) if(file.safe)seen.add(file.key);
    }
    return seen.size;
  }
  return {filePath,merge,artifacts,readCount};
});
