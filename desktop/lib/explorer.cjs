'use strict';
const fs=require('node:fs');
const path=require('node:path');
// Mirrors lib/acaos/layers.py ownership; hidden credentials remain excluded in both views.
const userFolders=new Set(['config','context','data','acaBrain','memory']);
function userPath(relative) {
  return relative==='CLAUDE.local.md' || (userFolders.has(relative.split('/')[0]) &&
    !relative.startsWith('config/prompts/') && relative!=='config/prompts' &&
    relative!=='context/os-voice.md' && relative!=='acaBrain/00-DOCTRINE.md');
}
function createExplorer(root,{io=fs,cap=40}={}) {
  root=io.realpathSync(root);
  function target(relative='') {
    if(typeof relative!=='string' || relative.length>2048 || /[\x00-\x1f]/.test(relative))throw Error('invalid-directory');
    const full=path.resolve(root,relative),rel=path.relative(root,full);
    if(rel==='..' || rel.startsWith('..'+path.sep) || path.isAbsolute(rel))throw Error('outside-project');
    let cursor=root;
    for(const part of rel.split(path.sep).filter(Boolean)) {
      if(part.startsWith('.') || part.toLowerCase()==='node_modules' || part==='__pycache__' || part.includes(':'))throw Error('protected-directory');
      cursor=path.join(cursor,part);if(io.lstatSync(cursor).isSymbolicLink())throw Error('linked-directory');
    }
    const stat=io.statSync(full);
    if(!stat.isDirectory() && (!stat.isFile() || stat.nlink!==1))throw Error('unsupported-path');
    return {full,relative:rel.split(path.sep).join('/')};
  }
  function directory(relative='') {
    const result=target(relative);
    if(!io.statSync(result.full).isDirectory())throw Error('not-directory');
    return result;
  }
  function list(options={}) {
    if(typeof options==='string')options={path:options};
    if(!options || typeof options!=='object' || Array.isArray(options))return {children:[],error:'invalid-request'};
    const {scope='user',path:relative='',offset=0}=options;
    if(!['user','system'].includes(scope) || !Number.isSafeInteger(offset) || offset<0)return {children:[],error:'invalid-request'};
    try {
      const dir=directory(relative);
      if(scope==='user' && dir.relative && !userPath(dir.relative))throw Error('outside-user-scope');
      const entries=io.readdirSync(dir.full,{withFileTypes:true}).filter(entry=>{
        if(entry.name.startsWith('.') || ['node_modules','__pycache__'].includes(entry.name.toLowerCase()) || entry.isSymbolicLink())return false;
        const rel=[dir.relative,entry.name].filter(Boolean).join('/');
        if(scope==='user' && !userPath(rel))return false;
        if(!entry.isDirectory() && !entry.isFile())return false;
        if(entry.isFile()) {try {if(io.statSync(path.join(dir.full,entry.name)).nlink!==1)return false;}catch{return false;}}
        return true;
      }).sort((a,b)=>Number(b.isDirectory())-Number(a.isDirectory()) || a.name.localeCompare(b.name,'fr',{numeric:true,sensitivity:'base'}) || a.name.localeCompare(b.name));
      const children=entries.slice(offset,offset+cap).map(entry=>({name:entry.name,type:entry.isDirectory()?'dir':'file',path:[dir.relative,entry.name].filter(Boolean).join('/'),...(entry.isDirectory()?{children:[]}:{} )}));
      const nextOffset=offset+children.length<entries.length?offset+children.length:null;
      return {scope,path:dir.relative,children,truncated:nextOffset!==null,nextOffset,total:entries.length};
    } catch(error) {return {scope,path:relative,children:[],error:['EACCES','EPERM'].includes(error.code)?'access-denied':error.code==='ENOENT'?'missing-directory':error.message};}
  }
  function tree(options={}) {return {root:path.basename(root)||'acaOS',rootPath:root,...list(options)};}
  return {list,tree,directory,target};
}
module.exports={createExplorer,userPath};
