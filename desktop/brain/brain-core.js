// Brain — noyau de rendu (généré depuis le prototype v4.11 validé + bride zoom/pan v4.12 ; ne pas éditer à la main sans relancer make-core.py)
import * as THREE from './vendor/three.module.js';
export function createBrainCore(root, D, opt = {}) {
  let alive = true; const offs = [], DBG = {};
  const $id = id => root.querySelector('#' + id);
  const _win = (t, f0, o) => { const f = /^key/.test(t) ? (e => { if (root.offsetParent !== null && !hiddenByHost) f0(e); }) : t === 'pointerdown' ? (e => { if (root.contains(e.target)) f0(e); }) : f0; addEventListener(t, f, o); offs.push(() => removeEventListener(t, f, o)); }; let hiddenByHost = false;
  const _doc = (t, f, o) => { document.addEventListener(t, f, o); offs.push(() => document.removeEventListener(t, f, o)); };
  const _ro = f => { const ro = new ResizeObserver(f); offs.push(() => ro.disconnect()); return ro; };
  const PIN = Math.max(0, opt.pinnedMoc | 0);
// Réglages « Affichage » repris du graphe acaOS32 (desktop/src/js/graph.js l.463-474, défauts graph-moteur.js REGLAGES_DEFAUT l.29-45)
const REG_DEF = { halo: true, particules: true, flottement: true, rotation: 0.05, texte: 0.5, taille: 1, epaisseur: 1 };
const S = Object.assign({}, REG_DEF, JSON.parse(localStorage.getItem('brain.reglages.v410') || '{}'), opt.reglages || {});
const stage = $id('stage'), labels = $id('labels');
const RM = opt.reducedMotion != null ? !!opt.reducedMotion : matchMedia('(prefers-reduced-motion: reduce)').matches, CAP = false;
// Palette MOC dérivée des tokens Élan (désaturée, corail exclu)
const PAL = ['#D2C0ED', '#BCD3C5', '#D9C08A', '#9FB4C8', '#C9A9B8', '#A8AEB6', '#C8B6A0', '#B4C8A8', '#A9C7C2', '#D8CBB0'];
while (PAL.length < D.mocs.length) PAL.push(PAL[PAL.length % 10]); const MC = PAL.map(c => new THREE.Color(c)), CREAM = new THREE.Color('#F5F2EE');
let s = 5; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
const N = D.docs.length, idx = new Map(D.docs.map((d, i) => [d.id, i])), E = D.links.map(([a, b, t]) => [idx.get(a), idx.get(b), t]);
// v4.12 : résolution des [[liens]] de la fiche par id, titre ou nom de fichier (sans casse, ancre ignorée) ; homonymes = non résolu.
const idxT = new Map(); D.docs.forEach((d, i) => { for (const k of new Set([String(d.title).toLowerCase(), d.id.replace(/^.*\//, '').replace(/\.md$/i, '').toLowerCase()])) idxT.set(k, idxT.has(k) && idxT.get(k) !== i ? -1 : i); });
const wres = t => { t = t.split('#')[0].trim(); if (idx.has(t)) return idx.get(t); const j = idxT.get(t.toLowerCase()); return j == null || j < 0 ? undefined : j; };
const deg = new Array(N).fill(0); E.forEach(([a, b]) => { deg[a]++; deg[b]++; });
// Ancres MOC séparées (sphère de Fibonacci, rayon 260) : clusters lisibles
const K = D.mocs.length, anchor = D.mocs.map((_, k) => { const y = 1 - (k + .5) / K * 2, r = Math.sqrt(1 - y * y), a = k * 2.399; return new THREE.Vector3(Math.cos(a) * r * 150, y * 95, Math.sin(a) * r * 150); }); // masse unique (v3.1)
const P = D.pos ? D.docs.map((d, i) => new THREE.Vector3(D.pos[i * 3], D.pos[i * 3 + 1], D.pos[i * 3 + 2])) : D.docs.map(() => new THREE.Vector3()); // layout précalculé hors ligne (gen-v34.js)
D.docs.forEach((d, i) => { if (d.isMoc) anchor[d.moc].copy(P[i]); });
// v3.9 : révolution des lobes MOC autour du noyau (plans orbitaux du générateur), ceinture d'orphelines
const ORB = (D.orbits || []).map(o => ({ n: new THREE.Vector3(...o.n).normalize(), w: o.w, amp: o.amp, q: new THREE.Quaternion() })), BELT = D.belt || null, beltQ = new THREE.Quaternion(), YAX = new THREE.Vector3(0, 1, 0);
const isOrph = new Uint8Array(D.docs.length); { const dg = new Uint16Array(D.docs.length); D.links.forEach(([a, b]) => { dg[idx0(a)]++; dg[idx0(b)]++; }); dg.forEach((x, i) => { if (!x && !D.docs[i].isMoc) isOrph[i] = 1; }); }
function idx0(id) { return (idx0.m || (idx0.m = new Map(D.docs.map((d, i) => [d.id, i])))).get(id); }
let QN = P;
const CEN = anchor.reduce((s, a) => s.add(a), new THREE.Vector3()).multiplyScalar(1 / anchor.length);
const nbOf = i => { const s = new Set(); E.forEach(([a, b]) => { if (a === i) s.add(b); if (b === i) s.add(a); }); return s; };
// ---- rendu (DPR ≤ 1,25)
const R = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power', preserveDrawingBuffer: CAP });
R.setPixelRatio(Math.min(devicePixelRatio, 1.25)); R.setClearColor('#101010'); stage.prepend(R.domElement);
const scene = new THREE.Scene(); const FOG = 0.0010; scene.fog = new THREE.FogExp2('#101010', FOG);
const cam = new THREE.PerspectiveCamera(50, 1, 1, 3000), pivot = new THREE.Vector3(), goal = { t: new THREE.Vector3(), d: 720 }; let camD = 720, userView = false, yaw = .4, pitch = .3;
const tc = document.createElement('canvas'); tc.width = tc.height = 64; const g = tc.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.16, 'rgba(255,255,255,.9)'); gr.addColorStop(.3, 'rgba(255,255,255,.28)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
const glow = new THREE.CanvasTexture(tc);
const mkPts = n => { const geo = new THREE.BufferGeometry(); for (const [k, c] of [['position', 3], ['color', 3], ['size', 1], ['hm', 1]]) geo.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * c), c)); return geo; };
const ptsMat = new THREE.ShaderMaterial({ uniforms: { map: { value: glow }, fd: { value: FOG }, halo: { value: 1 }, t: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.NormalBlending, vertexColors: true,
  vertexShader: `attribute float size; attribute float hm; varying float vH; varying float vS; varying vec3 vC; varying float vF; varying vec3 vL; uniform float fd; void main(){ vC=color; vec4 mv=modelViewMatrix*vec4(position,1.); vec4 c0=viewMatrix*vec4(0.,0.,0.,1.); vec3 L=c0.xyz-mv.xyz; vL=length(L)>.001?normalize(L):vec3(0.,0.,1.); gl_PointSize=size<=0.?0.:clamp(size*(900./-mv.z),2.6,size>14.?min(40.,10.+size*.55):10.); vS=gl_PointSize; vH=hm; float d=-mv.z; vF=1.-exp(-fd*fd*d*d); gl_Position=projectionMatrix*mv; }`,
  fragmentShader: `uniform sampler2D map; uniform float halo; uniform float t; varying vec3 vL; varying float vH; varying float vS; varying vec3 vC; varying float vF; void main(){ float r=length(gl_PointCoord-.5)*vS; float R0=max(vS*.36,.95); float core=1.-smoothstep(R0-.8,R0+.8,r); float g=(r-R0)/max(vS*.1,1.3); float lod=vH>.5?smoothstep(5.,14.,vS)*.22:smoothstep(10.,18.,vS)*.21; float hl=exp(-g*g)*lod*halo*step(R0,r); float a=max(core,hl); if(a<.01) discard; float mx=max(vC.r,max(vC.g,vC.b)); vec3 c=mix(vC/max(mx,.001)*.92,vec3(.063),vF*.7); if(vH>.5&&r<R0){ vec2 q=(gl_PointCoord-.5)*vS/R0; float z=sqrt(max(0.,1.-dot(q,q))); float l0=dot(vec3(q.x,-q.y,z),vL); float l=smoothstep(-.35,.75,l0); c*=.3+.85*l; c+=pow(max(l0,0.),16.)*.22; float lon=atan(q.x,z)+t*.35; c*=1.+.07*sin(lon*3.+q.y*2.); float rim=pow(1.-z,3.)*smoothstep(.1,-.5,dot(normalize(vec2(q.x,-q.y)+1e-4),normalize(vL.xy+1e-4))); c+=rim*.38*(vC/max(mx,.001)); } gl_FragColor=vec4(c,a*clamp(mx*1.25,.12,1.)); }` });
// Noyau de l'OS (purement esthétique, non cliquable) + orbites tracées très finement
let core = null, BELTL = null; const ORBL = []; if (D.orbits) {
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)); cg.setAttribute('size', new THREE.BufferAttribute(new Float32Array([30, 70, 90]), 1)); cg.setAttribute('kind', new THREE.BufferAttribute(new Float32Array([0, 1, 2]), 1));
  core = new THREE.Points(cg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.NormalBlending, uniforms: { t: { value: 0 } },
    vertexShader: `attribute float size; attribute float kind; varying float vK; varying float vS; void main(){ vK=kind; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=clamp(size*(900./-mv.z),10.,kind>.5?380.:170.); vS=gl_PointSize; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `uniform float t; varying float vK; varying float vS; void main(){ vec2 p=gl_PointCoord-.5; float d=length(p)*2.; vec3 cream=vec3(.96,.95,.93), lav=vec3(.82,.75,.93); if(vK>1.5){ float w=2.2/vS; float ring=smoothstep(.86-w,.86,d)*(1.-smoothstep(.86,.86+w,d)); float an=atan(p.y,p.x)+t*.35; float m=.35+.65*pow(.5+.5*sin(an*3.),2.); float a=ring*m*.55; if(a<.01) discard; gl_FragColor=vec4(mix(lav,cream,.4),a); } else if(vK<.5){ float a=1.-smoothstep(.72,.72+2.4/vS,d); if(a<.01) discard; float inner=1.-smoothstep(.0,.42,d); vec3 c=mix(lav*.95,cream,inner); float shell=smoothstep(.42,.72,d); gl_FragColor=vec4(c,a*(1.-.45*shell)); } else { float a=exp(-d*d*5.)*.16; if(a<.004) discard; gl_FragColor=vec4(lav,a); } }` }));
  core.frustumCulled = false; core.renderOrder = 3; scene.add(core);
  { const n = new THREE.Vector3(...((D.belt && D.belt.n) || [0, 1, 0])).normalize(), u = new THREE.Vector3(1, 0, 0).cross(n).normalize(), w = n.clone().cross(u), radii = [...new Set(D.orbits.map(o => +o.r.toFixed(2)))].sort((a, b) => a - b);
    const mk = (r, op, col) => { const pts = []; for (let s = 0; s <= 256; s++) { const t = s / 256 * Math.PI * 2; pts.push(u.clone().multiplyScalar(Math.cos(t) * r).add(w.clone().multiplyScalar(Math.sin(t) * r))); } const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: op, depthWrite: false, fog: true })); l.frustumCulled = false; scene.add(l); return l; };
    radii.forEach(r => ORBL.push(mk(r, .09, '#B9A7E0'))); if (D.belt) { BELTL = mk(D.belt.r, .14, '#D8D2C8'); } }
}
const nodes = mkPts(N); D.docs.forEach((d, i) => { if (d.isMoc) nodes.attributes.hm.array[i] = 1; }); const nodePts = new THREE.Points(nodes, ptsMat); nodePts.frustumCulled = false; nodePts.renderOrder = 2; scene.add(nodePts);
// liens : 3 lots (hiérarchie) — MOC→note, note↔note, inter-MOC/croisés ; teinte de la source → cible
const groups = { moc: [], note: [], inter: [] }; E.forEach((e, j) => groups[e[2] === 'moc' ? 'moc' : e[2] === 'note' ? 'note' : 'inter'].push(j));
const OP = { moc: .07, note: .12, inter: .16 }, lines = {};
const SEGK = { moc: 1, note: 1, inter: 40 }; for (const k in groups) { const SEG = SEGK[k]; const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(groups[k].length * 6 * SEG), 3)); geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(groups[k].length * 8 * SEG), 4)); // RGBA : vraie transparence
  const ls = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.NormalBlending, depthWrite: false, fog: true, opacity: 1 })); ls.frustumCulled = false; scene.add(ls); lines[k] = geo; }
const dust = new THREE.BufferGeometry(), dp = new Float32Array(700 * 3); for (let i = 0; i < dp.length; i++) dp[i] = (rnd() - .5) * 1600; dust.setAttribute('position', new THREE.BufferAttribute(dp, 3));
if (!D.pos) scene.add(new THREE.Points(dust, new THREE.PointsMaterial({ color: '#5A6270', size: 1.2, sizeAttenuation: false, transparent: true, opacity: .45, fog: true })));
const PM = 60, parts = mkPts(PM), partPts = new THREE.Points(parts, ptsMat); partPts.frustumCulled = false; scene.add(partPts);
// Influx : impulsions qui circulent, font briller le nœud d'arrivée et repartent vers ses voisins (cascade)
const NI = Math.min(170, Math.max(55, Math.round(E.length * .063))) /* v4.10 : ~45 % du volume v4.8 */, TR = 3, PU = NI * TR, pulses = mkPts(PU), pulsePts = new THREE.Points(pulses, ptsMat); pulsePts.frustumCulled = false; scene.add(pulsePts); let pE = [];
const adjE = Array.from({ length: N }, () => []); E.forEach(([a, b], j) => { adjE[a].push(j); adjE[b].push(j); });
const flash = new Float32Array(N), eGlow = new Float32Array(E.length);
const imp = Array.from({ length: NI }, () => { const j = Math.floor(rnd() * E.length); return { j, dir: rnd() < .5, t: rnd(), sp: .35 + rnd() * .65, gen: 0 }; });
function relaunch(o, from) { const L = adjE[from]; if (L.length && o.gen < 6 && rnd() < .72) { o.j = L[Math.floor(rnd() * L.length)]; o.dir = E[o.j][0] === from; o.gen++; } else { o.j = Math.floor(rnd() * E.length); o.dir = rnd() < .5; o.gen = 0; } o.t = 0; o.sp = .35 + rnd() * .65; }
// v4.1 : irrigation hiérarchique noyau → MOC (rayons fins) → lunes, au rythme de la respiration du noyau
const MI = [], MEM = []; D.docs.forEach((d, i) => { if (d.isMoc) MI[d.moc] = i; }); D.docs.forEach((d, i) => { if (!d.isMoc && !isOrph[i]) (MEM[d.moc] = MEM[d.moc] || []).push(i); });
const MIs = MI.filter(x => x != null), rayGeo = new THREE.BufferGeometry(); rayGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MIs.length * 6), 3));
const rays = new THREE.LineSegments(rayGeo, new THREE.LineBasicMaterial({ color: '#C9BCE8', transparent: true, opacity: .07, depthWrite: false, fog: true })); rays.frustumCulled = false; scene.add(rays);
const ZERO3 = new THREE.Vector3(), HP = 96, hpts = mkPts(HP * 2), hPts = new THREE.Points(hpts, ptsMat); hPts.frustumCulled = false; scene.add(hPts); const hp = Array.from({ length: HP }, () => ({ on: 0, a: -1, b: 0, t: 0, sp: 1 })); let beatN = -1;
function hpush(a, b, sp) { const o = hp.find(x => !x.on); if (o) { o.on = 1; o.a = a; o.b = b; o.t = 0; o.sp = sp; } }
// v4.3 : ouverture en 2 phases — planètes depuis le noyau (0–1,8 s), lunes depuis leur planète (1,4–4 s), orphelines en fondu le long de l'anneau
const ease = a => a < .5 ? 4 * a * a * a : 1 - Math.pow(-2 * a + 2, 3) / 2, RKF = new Float32Array(N), ORF = new Float32Array(N);
MEM.forEach(L => L && L.forEach((i, q) => RKF[i] = q / Math.max(1, L.length - 1))); { let q = 0; const no = isOrph.reduce((s, x) => s + x, 0); for (let i = 0; i < N; i++) if (isOrph[i]) ORF[i] = q++ / Math.max(1, no); }
const MSTART = k => 1.4 + k * .12, HATCH = k => 2.6 + k * .16;
const OPEN = i => { const d = D.docs[i], s = d.isMoc ? MSTART(d.moc) : isOrph[i] ? 4.6 + ORF[i] * .7 : HATCH(d.moc) + .2 + RKF[i] * .6, du = d.isMoc ? .9 : isOrph[i] ? .35 : .8; return Math.max(0, Math.min(1, (IT - s) / du)); };
const backE = t => { const c1 = 1.1, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
function mocPos(m) { const p = rawPos(m), a = OPEN(m); if (a >= 1) return p; const k = D.docs[m].moc, n = ORB[k] ? ORB[k].n : YAX; return p.applyAxisAngle(n, -(1 - ease(a)) * 1.2).multiplyScalar(backE(a)); }
function rawPos(i) { const d = D.docs[i], p = P[i].clone(); if (!RM && !d.isMoc && !isOrph[i] && MI[d.moc] != null && ORB[d.moc]) { const pl = P[MI[d.moc]]; p.sub(pl).applyAxisAngle(ORB[d.moc].n, now * MW[i]).add(pl); } if (ORB.length && !RM) p.applyQuaternion(isOrph[i] && BELT ? beltQ : ORB[d.moc].q); if (!RM && S.flottement) { const br = 1 + .015 * Math.sin(now * .55); p.multiplyScalar(br); p.x += 1.1 * Math.sin(now * .7 + i * 1.7); p.y += 1.1 * Math.sin(now * .6 + i * 2.3); p.z += 1.1 * Math.cos(now * .65 + i * 1.1); } return p; }
// v4.4 : intro « éveil → lancement → éclosion → connexion » (~5,5 s ; ~1,5 s si déjà vue dans la session ; clic/touche = passer)
let IT = 99; const SEEN = (() => { try { return localStorage.getItem('brainIntroVu49') === '1'; } catch (e) { return false; } })(); let SPD = 1; // v4.9 : intro ≤ 3 s la 1re fois, plus ensuite (persisté)
const MAPK = [[0, 0], [.25, .5], [.75, 1.4], [1.45, 2.6], [1.75, 3.4], [2.3, 4.3], [2.5, 4.6], [3, 5.5]], remap = s => { if (s >= 3) return 5.5 + (s - 3); for (let k = 1; k < MAPK.length; k++) if (s <= MAPK[k][0]) { const [a0, b0] = MAPK[k - 1], [a1, b1] = MAPK[k]; return b0 + (s - a0) / (a1 - a0) * (b1 - b0); } return 5.5; };
let fpsSec = 0, fpsN = 0; try { localStorage.setItem('brainIntroVu49', '1'); } catch (e) {} let wall = 0, fpsMin = 1e9, fpsSum = 0, fpsCnt = 0;
const PULSED = new Uint8Array(N), LD = new Float32Array(E.length);
const skipIntro = e => { if (RM || IT >= 5.6) return; now = Math.max(now, 3.2); e.stopPropagation(); e.preventDefault(); };
_win('pointerdown', skipIntro, true); _win('keydown', skipIntro, true);
const wave = (() => { const pts = []; for (let s = 0; s <= 128; s++) { const t = s / 128 * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(t), Math.sin(t), 0)); } const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#D9CFF0', transparent: true, opacity: 0, depthWrite: false })); l.frustumCulled = false; scene.add(l); return l; })();
const LON = j => RM ? 1 : Math.max(0, Math.min(1, (IT - 4.3 - LD[j] * .9) / .3));
function intro() { const k = (IT - 1.05) / 1.6; wave.visible = k > 0 && k < 1; if (wave.visible) { wave.quaternion.copy(cam.quaternion); wave.scale.setScalar(.05 * FIT_R + ease(k) * FIT_R * 1.7); wave.material.opacity = .32 * (1 - k) * Math.min(1, k * 6); }
  const op = Math.max(0, Math.min(1, (IT - 1.5) / 1.5)); ORBL.forEach(l => l.geometry.setDrawRange(0, Math.ceil(257 * op))); if (BELTL) BELTL.geometry.setDrawRange(0, Math.ceil(257 * Math.max(0, Math.min(1, (IT - 4.5) / .9)))); }
const FDL = (a, b) => Math.min(VG(a), VG(b)) * (FA <= 0 || (D.docs[a].moc === FOCK && D.docs[b].moc === FOCK && !isOrph[a] && !isOrph[b]) ? 1 : 1 - .88 * FA);
// v4.6 : labels progressifs — noms des notes en fondu selon la distance caméra à leur système, priorité aux plus liées
const LF = new Float32Array(N); function lblFade(i) { const d = D.docs[i]; if (d.isMoc || isOrph[i] || MI[d.moc] == null || S.texte <= 0) return 0; const dist = cam.position.distanceTo(QN[MI[d.moc]] || P[MI[d.moc]]), thr = (MRAD[d.moc] || 40) * (2.2 + 3.2 * Math.min(1, deg[i] / 30)) * (.6 + S.texte * .5); return Math.max(0, Math.min(1, (thr - dist) / (thr * .3))); }
// v4.8 : lunes en lente orbite (vitesse par couche), notes récentes (mtime fictif ≤ 7 j), naissance de note (démo)
const MW = new Float32Array(N), RECENT = new Uint8Array(N), BIRTH = new Float32Array(N).fill(-99);
D.docs.forEach((d, i) => { const ag = d.mtimeDays != null ? d.mtimeDays : ((i * 2654435761) >>> 0) % 97 / 3; if (!d.isMoc && ag <= 7 && ((i * 40503) >>> 0) % 5 === 0) RECENT[i] = 1; });
function naissance(k) { const L = (MEM[k] || []).filter(i => VIS[k]); if (!L.length) return -1; const i = L[Math.floor(rnd() * L.length)]; BIRTH[i] = now; RECENT[i] = 1; flash[MI[k]] = 1; hpush(MI[k], i, 1.4); start(); return i; }
const stars = (() => { const n = 1400, a = new Float32Array(n * 3), R0 = Math.min(2600, Math.max(900, P.reduce((m, p) => Math.max(m, p.length()), 1) * 5)); for (let s = 0; s < n; s++) { const y = 1 - (s + .5) / n * 2, rr = Math.sqrt(1 - y * y), th = s * 2.399963 + rnd() * .3, rad = R0 * (.85 + rnd() * .3); a.set([Math.cos(th) * rr * rad, y * rad, Math.sin(th) * rr * rad], s * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a, 3)); const pt = new THREE.Points(g, new THREE.PointsMaterial({ color: '#8C8A96', size: 1.1, sizeAttenuation: false, transparent: true, opacity: .32, depthWrite: false, fog: false })); pt.frustumCulled = false; pt.renderOrder = -1; scene.add(pt); return pt; })();
// ---- état
let FOC = -1, FOCK = -1, FA = 0, HOPS = 1; // v4.6 : mise au point planète
let hover = -1, hist = [], hpos = -1, sel = -1, near = new Set(), now = 0, raf = 0, hidden = false, frames = 0, fpsT = 0;
if (SEEN && !RM) now = 3.2; // intro déjà vue : affichage direct
const baseSize = i => D.docs[i].isMoc ? 22 + Math.sqrt(deg[i]) * 2.2 : 3.6 + Math.sqrt(deg[i]) * .9; // v4.0 : planète ∝ nb de notes, lunes petites // ∝ degré, MOC nettement plus gros
const lblEls = D.docs.map((d, i) => { const e = document.createElement('div'); e.className = 'lbl' + (d.isMoc ? ' moc' : ''); e.textContent = d.title; if (d.isMoc) e.style.color = PAL[d.moc]; e.style.opacity = 0; labels.appendChild(e); return e; });
// v4.8 : légende interactive — clic nom = mise au point, case = afficher/masquer (rentre/sort du noyau), état mémorisé
const KM = D.mocs.length, VIS = (() => { try { const s = JSON.parse(localStorage.getItem('brainVis') || 'null'); if (Array.isArray(s) && s.length === KM + 1) return s.map(Boolean); } catch (e) {} return Array(KM + 1).fill(true); })(), VA = Float32Array.from(VIS, x => x ? 1 : 0);
const grp = i => isOrph[i] ? KM : D.docs[i].moc, VG = i => VA[grp(i)];
const legEl = $id('mocleg');
const LGOPEN = (() => { try { return localStorage.getItem('brainLegOpen') !== '0'; } catch (e) { return true; } })();
legEl.innerHTML = `<div class="lg-head"><button type="button" class="lg-tog" aria-expanded="${LGOPEN}" aria-controls="lgBody">Légende</button><button type="button" class="lg-help" aria-label="Aide navigation" aria-describedby="lgTip">?</button><div role="tooltip" id="lgTip" class="lg-tip">Clic : ouvrir une note ou mettre au point une planète · Échap ou clic dans le vide : vue globale · Clic gauche glissé : déplacer · Clic droit glissé : orbite · Molette : zoom · Onglet Liste : navigation au clavier</div></div><div id="lgBody" class="lg-body"${LGOPEN ? '' : ' hidden'}>` + D.mocs.map((m, k) => `<div class="lg-row"><input type="checkbox" id="lgc${k}" data-k="${k}" aria-label="Afficher ${m}"><button type="button" class="lg-name" data-k="${k}" title="Mettre au point sur ${m}"><i style="--c:${PAL[k]}"></i>${m}</button></div>`).join('')
  + `<div class="lg-row"><input type="checkbox" id="lgc${KM}" data-k="${KM}" aria-label="Afficher les orphelines"><button type="button" class="lg-name" data-k="${KM}" title="Cadrer l'anneau des orphelines"><i class="orph"></i>Orphelines</button></div>`
  + `<div class="lg-all"><button type="button" data-all="1">Tout</button><button type="button" data-all="0">Aucun</button></div></div>`;
legEl.querySelector('.lg-tog').addEventListener('click', e => { const b = e.currentTarget, o = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', o); $id('lgBody').hidden = !o; try { localStorage.setItem('brainLegOpen', o ? '1' : '0'); } catch (x) {} });
const syncLeg = () => { legEl.querySelectorAll('input[data-k]').forEach(c => { c.checked = VIS[+c.dataset.k]; }); try { localStorage.setItem('brainVis', JSON.stringify(VIS)); } catch (e) {} };
const setVis = (k, on) => { VIS[k] = on; if (!on) { if (FOC === k) { FOC = -1; } if (sel >= 0 && grp(sel) === k) { sel = -1; near = new Set(); pE = []; } } syncLeg(); start(); };
legEl.addEventListener('change', e => { const k = e.target.dataset.k; if (k != null) setVis(+k, e.target.checked); });
legEl.addEventListener('click', e => { const a = e.target.closest('[data-all]'); if (a) { for (let k = 0; k <= KM; k++) VIS[k] = a.dataset.all === '1'; if (a.dataset.all !== '1') { FOC = -1; sel = -1; near = new Set(); pE = []; } syncLeg(); start(); return; }
  const b = e.target.closest('.lg-name'); if (!b) return; const k = +b.dataset.k; if (!VIS[k]) setVis(k, true);
  if (k < KM) { if (MI[k] != null) { select(MI[k]); start(); } } else { sel = -1; FOC = -1; near = new Set(); pE = []; userView = true; goal.t.set(0, 0, 0); goal.d = Math.max(120, ((D.belt && D.belt.r) || FIT_R * .5) * 2.9); start(); } });
syncLeg();
function select(i, fromHist) { if (!fromHist) { hist = hist.slice(0, hpos + 1); if (hist[hpos] !== i) { hist.push(i); hpos = hist.length - 1; } } sel = i; near = nearOf(i); goal.t.copy(P[i]); goal.d = D.docs[i].isMoc ? 420 : 300; if (D.docs[i].isMoc) { FOC = FOCK = D.docs[i].moc; goal.d = Math.max(90, (MRAD[FOC] || 40) * 1.4 * 2.9); } else if (isOrph[i] || D.docs[i].moc !== FOC) FOC = -1; userView = true; pE = E.filter(([a, b]) => a === i || b === i); note(i); }
const esc = t => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function inline(t) { // t déjà échappé
  return t.replace(/`([^`]+)`/g, (m, c) => `<code>${c}</code>`).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (m, tg, al) => { const j = wres(tg), lab = al || tg; return j === undefined ? `<span class="wl miss" title="Note non créée : ${tg}">${lab}</span>` : `<a class="wl" tabindex="0" data-j="${j}" style="color:${PAL[D.docs[j].moc]}">${lab}</a>`; }); }
function md(src) { const out = [], L = src.split('\n'); let i = 0;
  while (i < L.length) { const l = L[i];
    if (l.startsWith('```')) { const buf = []; i++; while (i < L.length && !L[i].startsWith('```')) buf.push(esc(L[i++])); i++; out.push(`<pre><code>${buf.join('\n')}</code></pre>`); continue; }
    if (/^#{1,3} /.test(l)) { const n = l.match(/^#+/)[0].length; out.push(`<h${n}>${inline(esc(l.slice(n + 1)))}</h${n}>`); i++; continue; }
    if (l.startsWith('- ')) { const it = []; while (i < L.length && L[i].startsWith('- ')) it.push(`<li>${inline(esc(L[i++].slice(2)))}</li>`); out.push(`<ul>${it.join('')}</ul>`); continue; }
    if (l.startsWith('> ')) { out.push(`<blockquote>${inline(esc(l.slice(2)))}</blockquote>`); i++; continue; }
    if (!l.trim()) { i++; continue; } const p = []; while (i < L.length && L[i].trim() && !/^(#|- |> |```)/.test(L[i])) p.push(L[i++]); out.push(`<p>${inline(esc(p.join(' ')))}</p>`); }
  return out.join(''); }
const backs = j => D.docs.map((d, i) => i).filter(i => i !== j && (D.docs[i].md || '').includes(`[[${D.docs[j].id}`));
function loadMd(i) { const d = D.docs[i]; if (d._loading || !opt.readNote) return; d._loading = true; opt.readNote(d).then(t => { d.md = t; d._loading = false; if (curNote === i && alive) note(i); }).catch(e => { d.md = '# ' + d.title + '\n\n> Lecture impossible : ' + (e && e.message || e); d._loading = false; if (curNote === i && alive) note(i); }); }
let curNote = -1;
function note(i) { curNote = i; const d = D.docs[i], el = $id('note'), b = backs(i);
  const item = j => `<div class="bl" data-j="${j}" style="box-shadow:inset 2px 0 ${PAL[D.docs[j].moc]}"><b>${D.docs[j].title}</b><span>${D.mocs[D.docs[j].moc]}</span></div>`;
  el.innerHTML = `<div class="dock-resize" id="dock-resize" role="separator" aria-orientation="vertical" tabindex="0" aria-label="Redimensionner le panneau"></div><button type="button" class="dock-expand" id="dock-expand" aria-label="Ouvrir la note"><span aria-hidden="true">⟨</span><span>Note</span></button><div class="nav"><button type="button" class="dock-collapse" id="dock-collapse" aria-pressed="false" aria-label="Replier la note">⟩</button><span class="nb ${hpos > 0 ? '' : 'off'}" id="bk">←</span><span class="nb ${hpos < hist.length - 1 ? '' : 'off'}" id="fw">→</span><span class="path" style="margin-left:6px"><span style="color:${PAL[d.moc]}">●</span> ${D.mocs[d.moc]}${d.isMoc ? ' · MOC' : ''}</span><span class="k">Alt ← →</span></div>
  <div class="scroll"><article class="md">${md(d.md != null ? d.md : (loadMd(i), '# ' + d.title + '\n\n*Chargement…*'))}</article><div class="bls"><div class="sec"><span>Mentionnée dans</span><span>${b.length}</span></div>${b.map(item).join('') || '<span class="path">Aucune note ne cite celle-ci.</span>'}</div></div>`;
  syncDock(); el.querySelector('#bk').onclick = () => nav(-1); el.querySelector('#fw').onclick = () => nav(1); }
function nav(k) { const n = hpos + k; if (n < 0 || n >= hist.length) return; hpos = n; select(hist[n], true); start(); }
const noteEl = $id('note');
// Dock : même contrat que #chat.chat-dock (acaOS 1.2.2 chat.js/chat.css) — défaut 400 px (--aca-chat-dock), 300–560 px, replié 52 px, flèches ±16 px, préférence mémorisée
const DOCK_MIN = 300, DOCK_MAX = 560, DOCK_DEF = 400, pref = { get: (k, d) => localStorage.getItem('brain.' + k) ?? d, set: (k, x) => localStorage.setItem('brain.' + k, x) };
const dockW = () => { const n = Number(pref.get('dockWidth', DOCK_DEF)); return Number.isFinite(n) ? Math.min(DOCK_MAX, Math.max(DOCK_MIN, Math.round(n))) : DOCK_DEF; };
function syncDock() { const c = pref.get('dockCollapsed', '0') === '1'; root.style.setProperty('--brain-dock-width', dockW() + 'px'); root.dataset.brainDock = c ? 'collapsed' : 'open'; noteEl.classList.toggle('is-collapsed', c);
  const b = noteEl.querySelector('#dock-collapse'); if (b) { b.setAttribute('aria-pressed', String(c)); b.textContent = c ? '⟨' : '⟩'; } }
function setDock(c) { pref.set('dockCollapsed', c ? '1' : '0'); syncDock(); }
DBG.__dock = setDock;
noteEl.addEventListener('click', e => { if (e.target.closest('#dock-collapse')) { setDock(true); e.stopPropagation(); } else if (e.target.closest('#dock-expand')) { setDock(false); e.stopPropagation(); } }, true);
stage.addEventListener('mousedown', e => { if (!e.target.closest('input,textarea,select,button,[contenteditable],.note')) e.preventDefault(); }); // v4.2 : aucun surlignage de texte en glissant sur la carte
let dDrag = null; noteEl.addEventListener('pointerdown', e => { if (e.target.id !== 'dock-resize') return; e.preventDefault(); dDrag = { x: e.clientX, w: dockW() }; root.classList.add('is-resizing-dock'); });
_win('pointermove', e => { if (!dDrag) return; const n = Math.min(DOCK_MAX, Math.max(DOCK_MIN, dDrag.w + (dDrag.x - e.clientX))); root.style.setProperty('--brain-dock-width', n + 'px'); dDrag.n = n; });
_win('pointerup', () => { if (!dDrag) return; if (dDrag.n) pref.set('dockWidth', String(Math.round(dDrag.n))); dDrag = null; root.classList.remove('is-resizing-dock'); });
noteEl.addEventListener('keydown', e => { if (e.target.id !== 'dock-resize' || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return; e.preventDefault(); pref.set('dockWidth', String(Math.min(DOCK_MAX, Math.max(DOCK_MIN, dockW() + (e.key === 'ArrowLeft' ? 16 : -16))))); syncDock(); });
noteEl.addEventListener('click', e => { const t = e.target.closest('[data-j]'); if (t) { hover = -1; select(+t.dataset.j); start(); } });
noteEl.addEventListener('mouseover', e => { const t = e.target.closest('.wl[data-j],.bl[data-j]'); hover = t ? +t.dataset.j : -1; start(); });
noteEl.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.j) { select(+e.target.dataset.j); start(); } });
_win('keydown', e => { if (e.altKey && e.key === 'ArrowLeft') { nav(-1); e.preventDefault(); } if (e.altKey && e.key === 'ArrowRight') { nav(1); e.preventDefault(); } });
let LBLF = 0; const LWk = [], LWw = [], LWh = []; const v = new THREE.Vector3(), boxes = [], CT = new THREE.Vector3(), BZ = new THREE.Vector3();
// point de contrôle : milieu tiré vers le centre de la masse (arcs arrondis, liens courts presque droits)
const DV = new THREE.Vector3(), TG = new THREE.Vector3();
// Courbure vers l'extérieur : intra-MOC à peine arqué, inter-MOC en arc qui suit la surface de la sphère
// v3.13 : liens inter-MOC = arcs géodésiques lisses sur une sphère concentrique au noyau (slerp des directions, rayon interpolé) ; intra-grappe = droits
let GEO = false; const GA0 = new THREE.Vector3(), GB0 = new THREE.Vector3(); let GRA = 0, GRB = 0, GOM = 0, GSO = 1;
function ctl(A, B, k) { GEO = k === 'inter' || k === 'cross'; if (GEO) { GRA = A.distanceTo(CEN); GRB = B.distanceTo(CEN); GA0.copy(A).sub(CEN).normalize(); GB0.copy(B).sub(CEN).normalize(); GOM = Math.acos(Math.max(-.999, Math.min(1, GA0.dot(GB0)))); GSO = Math.sin(GOM) || 1e-6; } }
function bz(A, B, t) { if (!GEO || GOM < 1e-3) { BZ.copy(A).lerp(B, t); return BZ; } const fa = Math.sin((1 - t) * GOM) / GSO, fb = Math.sin(t * GOM) / GSO, r = GRA + (GRB - GRA) * t;
  BZ.set(GA0.x * fa + GB0.x * fb, GA0.y * fa + GB0.y * fb, GA0.z * fa + GB0.z * fb).normalize().multiplyScalar(r).add(CEN); return BZ; }
const v2 = new THREE.Vector3(), camUp = new THREE.Vector3(), MRAD = []; { const mi = []; D.docs.forEach((d, i) => { if (d.isMoc) mi[d.moc] = i; }); D.docs.forEach((d, i) => { if (d.isMoc || isOrph[i] || mi[d.moc] == null) return; MRAD[d.moc] = Math.max(MRAD[d.moc] || 0, P[i].distanceTo(P[mi[d.moc]])); }); }
D.docs.forEach((d, i) => { if (d.isMoc || isOrph[i] || MI[d.moc] == null) return; const r = P[i].distanceTo(P[MI[d.moc]]) / Math.max(1, MRAD[d.moc] || 1); MW[i] = (.07 - .035 * Math.min(1, r)) * (d.moc % 2 ? -1 : 1); });
let prevShown = new Set(), FIT_D = 800;
function frame(dt) {
  now += dt; IT = RM ? 99 : remap(now * SPD); wall += dt; if (wall < 31) { fpsN++; if (Math.floor(wall) > fpsSec) { if (fpsSec >= 1) { fpsMin = Math.min(fpsMin, fpsN); fpsSum += fpsN; fpsCnt++; } console.log('fps30 t=' + fpsSec + 's ' + fpsN + ' i/s calls=' + R.info.render.calls + ' pts=' + R.info.render.points + ' lignes=' + R.info.render.lines + (fpsCnt ? ' min=' + fpsMin + ' moy=' + (fpsSum / fpsCnt).toFixed(1) : '')); fpsSec = Math.floor(wall); fpsN = 0; } } const appear = RM ? 1 : Math.min(1, IT / 5.5); for (let k = 0; k <= KM; k++) VA[k] += ((VIS[k] ? 1 : 0) - VA[k]) * (RM ? 1 : 1 - Math.pow(.02, dt)); ptsMat.uniforms.t.value = RM ? 0 : now; intro(); pulsePts.visible = IT >= 5; partPts.visible = IT >= 5.5; hPts.visible = IT >= 5.5; FA += ((FOC >= 0 ? 1 : 0) - FA) * (RM ? 1 : 1 - Math.pow(.03, dt)); if (FA < .002 && FOC < 0) FA = 0;
  if (!RM) yaw += dt * S.rotation * (sel < 0 ? 1 : .4); ptsMat.uniforms.halo.value = S.halo ? Math.max(0, Math.min(1, (.75 - camD / FIT_D) / .25)) : 0; // v4.9 : pas de glow en vue globale
  const k = RM ? 1 : 1 - Math.pow(.025, dt); pivot.lerp(goal.t, k); camD += (goal.d - camD) * k; { /* v4.12 bride pan : centre de vue dans la sphère englobante, rayon permis ∝ zoom avant ; retour élastique */ const DM = FIT_D * 1.05; if (goal.d > DM && FOC < 0) goal.d += (DM - goal.d) * Math.min(1, dt * 6); const rA = FIT_R * Math.max(0, 1 - camD / DM), off = goal.t.distanceTo(FIT_C); if (!drag && FOC < 0 && sel < 0 && off > rA + .5) { const kk = Math.min(1, dt * 5), nr = off + (rA - off) * kk; goal.t.sub(FIT_C).multiplyScalar(nr / off).add(FIT_C); } if (drag && off > rA + .1 * FIT_R) { const cap = rA + .1 * FIT_R; goal.t.sub(FIT_C).multiplyScalar(cap / off).add(FIT_C); const po = pivot.distanceTo(FIT_C); if (po > cap) pivot.sub(FIT_C).multiplyScalar(cap / po).add(FIT_C); } /* pendant le glisser : débord élastique max 10 % du rayon */ }
  cam.position.set(pivot.x + camD * Math.cos(pitch) * Math.sin(yaw), pivot.y + camD * Math.sin(pitch), pivot.z + camD * Math.cos(pitch) * Math.cos(yaw)); cam.lookAt(pivot);
  ORB.forEach((o, k) => o.q.setFromAxisAngle(o.n, (o.amp || 0) * Math.sin(o.w * now * S.rotation / .05 + k))); if (BELT) beltQ.setFromAxisAngle(BELT.n ? new THREE.Vector3(...BELT.n) : YAX, BELT.w * now * S.rotation / .05);
  const pulse = .5 + .5 * Math.sin(now * 2.2), np = nodes.attributes.position.array, nc = nodes.attributes.color.array, ns = nodes.attributes.size.array, Q = [];
  for (let i = 0; i < N; i++) { const d = D.docs[i], a = RM ? 1 : OPEN(i), e = RM ? 1 : isOrph[i] ? 1 : ease(a);
    let p = rawPos(i); if (!RM && a < 1) { if (d.isMoc) p = mocPos(i); else if (!isOrph[i]) { const m = MI[d.moc]; if (m != null) { const pl = mocPos(m), n = ORB[d.moc] ? ORB[d.moc].n : YAX; p.sub(pl).applyAxisAngle(n, (1 - e) * 3.2).multiplyScalar(e).add(pl); } } } if (d.isMoc && !PULSED[i] && IT >= HATCH(d.moc)) { PULSED[i] = 1; flash[i] = 1; } if (FA > 0 && FOCK >= 0 && !d.isMoc && !isOrph[i] && d.moc === FOCK && MI[FOCK] != null) { const pl = rawPos(MI[FOCK]); p.sub(pl).multiplyScalar(1 + .4 * FA).add(pl); } { const bt = now - BIRTH[i]; if (bt >= 0 && bt < 1.4 && MI[d.moc] != null) { const pl = rawPos(MI[d.moc]), eb = ease(bt / 1.4); p.sub(pl).multiplyScalar(eb).add(pl); } } { const va = VG(i); if (va < .999) p.multiplyScalar(RM ? va : ease(va)); } Q.push(p); np.set([p.x, p.y, p.z], i * 3);
    const isS = i === sel, isN = near.has(i), dim = sel >= 0 && !isS && !isN, C = isS ? CREAM : MC[d.moc];
    const vg = VG(i); const inF = FA <= 0 || (d.moc === FOCK && !isOrph[i]), fdim = inF ? 1 : 1 - .82 * FA; const tw = RM ? 1 : 1 + (RECENT[i] ? .26 * Math.sin(now * 4.2 + i * 7.31) : 0) + .7 * flash[i], m = vg * fdim * (d.isMoc ? 1 - .18 * Math.min(1, P[i].length() / FIT_R) : 1) * (isOrph[i] ? 1.35 : 1) * tw * (i === hover ? 1.4 : isS ? 1.1 : isN ? 1 : dim ? .2 : d.isMoc ? 1 : .95) * a; nc.set([C.r * m, C.g * m, C.b * m], i * 3);
    ns[i] = (1 + .45 * flash[i]) * S.taille * (d.isMoc ? Math.min(1, 520 / Math.max(camD, 1)) ** .35 : Math.min(1, .42 * FIT_D / Math.max(camD, 1))) * (i === hover ? 1.9 : 1) * baseSize(i) * (isS ? 1.5 + .08 * pulse : isN ? 1.1 : 1) * (d.isMoc && !dim ? 1 + .03 * pulse : 1) * .62 * (inF ? 1 : 1 - .4 * FA) * (vg < .02 ? 0 : Math.sqrt(vg)); }
  for (const a in nodes.attributes) nodes.attributes[a].needsUpdate = true; QN = Q; if (sel >= 0 && userView) goal.t.copy(Q[sel]);
  if (BELTL) BELTL.quaternion.copy(beltQ); if (core) { const cs = 1 + .06 * Math.sin(now * 1.3); const ci = RM ? 1 : IT < .5 ? 0 : ease(Math.min(1, (IT - .5) / .5)) * (1 + .35 * Math.exp(-(((IT - 1) / .08) ** 2)) + .35 * Math.exp(-(((IT - 1.4) / .08) ** 2))); core.visible = ci > .01; core.geometry.attributes.size.array[0] = FIT_R * .14 * cs * ci; core.geometry.attributes.size.array[1] = FIT_R * .34 * cs * ci; core.geometry.attributes.size.array[2] = FIT_R * .2 * Math.min(1, ci); core.material.uniforms.t.value = RM ? 0 : now; core.geometry.attributes.size.needsUpdate = true; }
  for (const kk in groups) { const lp = lines[kk].attributes.position.array, lc = lines[kk].attributes.color.array;
    groups[kk].forEach((j, n) => { const [a, b] = E[j], on = sel >= 0 && (a === sel || b === sel), m = Math.min(1, (on ? (kk === 'inter' ? .5 : .9) : sel < 0 && E[j][2] === 'cross' ? .025 : sel >= 0 ? (near.has(a) && near.has(b) ? .14 : .035) : OP[kk]) * S.epaisseur) * appear * LON(j) + eGlow[j] * (sel >= 0 ? .12 : .3), A = MC[D.docs[a].moc], B = MC[D.docs[b].moc];
      const SEG = SEGK[kk]; ctl(Q[a], Q[b], E[j][2]); let o = n * 6 * SEG, px = Q[a].x, py = Q[a].y, pz = Q[a].z;
      for (let s = 1; s <= SEG; s++) { const t = s / SEG; bz(Q[a], Q[b], t); const t0 = (s - 1) / SEG, c0 = 1 - t0, c1 = 1 - t;
        lp[o] = px; lp[o + 1] = py; lp[o + 2] = pz; lp[o + 3] = BZ.x; lp[o + 4] = BZ.y; lp[o + 5] = BZ.z;
        const q = o / 6 * 8; lc[q] = A.r * c0 + B.r * t0; lc[q + 1] = A.g * c0 + B.g * t0; lc[q + 2] = A.b * c0 + B.b * t0; lc[q + 3] = m * FDL(a, b); lc[q + 4] = A.r * c1 + B.r * t; lc[q + 5] = A.g * c1 + B.g * t; lc[q + 6] = A.b * c1 + B.b * t; lc[q + 7] = m * FDL(a, b);
        px = BZ.x; py = BZ.y; pz = BZ.z; o += 6; } });
    lines[kk].attributes.position.needsUpdate = lines[kk].attributes.color.needsUpdate = true; }
  const pp = parts.attributes.position.array, ps = parts.attributes.size.array, pc = parts.attributes.color.array;
  for (let p = 0; p < PM; p++) { const ei = p >> 1; if (RM || !S.particules || ei >= pE.length) { ps[p] = 0; continue; } // 2 impulsions max par lien sélectionné, espacées d'une demi-période
    const [a, b] = pE[ei], f = (now * .18 + (p & 1) * .5 + ei * .137) % 1, o = a === sel, A = Q[o ? a : b], B = Q[o ? b : a], C = MC[D.docs[o ? b : a].moc];
    ctl(A, B, 'note'); bz(A, B, f); pp.set([BZ.x, BZ.y, BZ.z], p * 3); ps[p] = 3.6 * BZ.distanceTo(cam.position) / 900 * Math.sin(f * Math.PI) ** .5; pc.set([C.r, C.g, C.b], p * 3); }
  for (const a in parts.attributes) parts.attributes[a].needsUpdate = true;
  // pulsations le long des liens (hors sélection) : signal qui circule dans toute la masse
  const up = pulses.attributes.position.array, us = pulses.attributes.size.array, uc = pulses.attributes.color.array;
  const live = !RM && S.particules, sdim = sel >= 0 ? .55 : 1;
  for (let k = 0; k < NI; k++) { const o = imp[k]; if (live) { if (IT < 5) { o.t = rnd() * .12; o.gen = 0; for (let r = 0; r < TR; r++) us[k * TR + r] = 0; continue; } o.t += dt * 1.9 * o.sp * (E[o.j][2] === 'cross' || E[o.j][2] === 'inter' ? .45 : .9); if (o.t >= 1) { const to = o.dir ? E[o.j][1] : E[o.j][0]; flash[to] = Math.min(1, flash[to] + .8); relaunch(o, to); } eGlow[o.j] = Math.min(1, eGlow[o.j] + dt * 6); }
    const [a0, b0, kd] = E[o.j], a = o.dir ? a0 : b0, b = o.dir ? b0 : a0, C = MC[D.docs[a].moc]; ctl(Q[a0], Q[b0], kd);
    for (let r = 0; r < TR; r++) { const p = k * TR + r, tt = Math.max(0, o.t - r * .035), u = o.dir ? tt : 1 - tt; bz(Q[a0], Q[b0], u); up.set([BZ.x, BZ.y, BZ.z], p * 3);
      us[p] = live ? (r === 0 ? 3.1 : r === 1 ? 2.2 : 1.6) * BZ.distanceTo(cam.position) / 900 * Math.min(1, o.t * 8, (1 - o.t) * 8) * (IT >= 5 ? 1 : 0) * (Math.min(VG(a0), VG(b0)) > .5 ? 1 : 0) : 0; const lb = (r === 0 ? .9 : r === 1 ? .48 : .25) * sdim; uc.set([Math.min(1, C.r * lb + .08), Math.min(1, C.g * lb + .08), Math.min(1, C.b * lb + .08)], p * 3); } }
  { const ra = rayGeo.attributes.position.array; MIs.forEach((m, k) => ra.set([0, 0, 0, Q[m].x, Q[m].y, Q[m].z], k * 6)); rayGeo.attributes.position.needsUpdate = true; rays.material.opacity = .07 * appear * (1 + .4 * Math.max(0, Math.sin(now * 1.3)));
    const live2 = !RM && S.particules, bn = Math.floor((now * 1.3 - Math.PI / 2) / (Math.PI * 2)); if (live2 && bn !== beatN && appear >= 1) { beatN = bn; MIs.forEach(m => { if (VIS[D.docs[m].moc]) hpush(-1, m, .9 + rnd() * .2); }); } // battement au pic de respiration
    const hpp = hpts.attributes.position.array, hs = hpts.attributes.size.array, hc = hpts.attributes.color.array;
    hp.forEach((o, k) => { if (o.on && live2) { o.t += dt * o.sp; if (o.t >= 1) { o.on = 0; flash[o.b] = Math.min(1, flash[o.b] + .9); if (o.a === -1) { const L = MEM[D.docs[o.b].moc] || []; for (let q = 0; q < Math.min(4, L.length); q++) hpush(o.b, L[Math.floor(rnd() * L.length)], 1.6 + rnd() * .6); } } }
      for (let r = 0; r < 2; r++) { const p = k * 2 + r; if (!o.on || !live2) { hs[p] = 0; continue; } const A = o.a < 0 ? ZERO3 : Q[o.a], tt = Math.max(0, o.t - r * .05); BZ.copy(A).lerp(Q[o.b], tt); hpp.set([BZ.x, BZ.y, BZ.z], p * 3);
        hs[p] = (r ? 2.4 : 3.8) * BZ.distanceTo(cam.position) / 900 * Math.min(1, o.t * 10, (1 - o.t) * 10); const C = o.a < 0 ? CREAM : MC[D.docs[o.b].moc], lb = r ? .6 : 1.2; hc.set([Math.min(1, C.r * lb + .1), Math.min(1, C.g * lb + .1), Math.min(1, C.b * lb + .1)], p * 3); } });
    for (const a in hpts.attributes) hpts.attributes[a].needsUpdate = true; }
  for (let i = 0; i < N; i++) flash[i] *= Math.pow(.04, dt); for (let j = 0; j < E.length; j++) eGlow[j] *= Math.pow(.15, dt);
  for (const a in pulses.attributes) pulses.attributes[a].needsUpdate = true;
  // brouillard relatif à la distance caméra : zoom/dézoom ne fait plus disparaître le graphe
  const fd = FOG * 620 / Math.max(camD, 150); scene.fog.density = fd; ptsMat.uniforms.fd.value = fd;
  R.render(scene, cam);
  // labels : priorité (sélection > MOC > voisins > hubs) + élimination des chevauchements
  if ((LBLF = (LBLF + 1) % 2) && sel === hover) return; const W = stage.clientWidth, H = stage.clientHeight; boxes.length = 0;
  // v4.9 : noms = MOC + sélection/survol + voisins directs (25 max, priorité au degré) ; tailles mesurées ; zones UI exclues ; 0 chevauchement
  let order = [...Array(N).keys()].map(i => [i, i === sel || i === hover ? 4 : D.docs[i].isMoc && S.texte > 0 ? 3 : near.has(i) && S.texte > 0 ? 2 : 0]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1] || deg[b[0]] - deg[a[0]]);
  { let c = 0; order = order.filter(x => x[1] !== 2 || ++c <= 25); }
  const shown = new Set();
  const SAFE = [], sr = stage.getBoundingClientRect(); for (const el of root.querySelectorAll('.chips,.mocleg,.fps,.btn-reg,.hint,.lg-tip')) { const r = el.getBoundingClientRect(); if (r.width && getComputedStyle(el).display !== 'none') SAFE.push([r.left - sr.left - 6, r.top - sr.top - 6, r.right - sr.left + 6, r.bottom - sr.top + 6]); }
  const ov = (b, c) => b[0] < c[2] && b[2] > c[0] && b[1] < c[3] && b[3] > c[1];
  for (const [i, pr] of order) { v.copy(Q[i]).project(cam); if (v.z > 1 || appear < .85 || VG(i) < .5) continue; const x = (v.x * .5 + .5) * W, y = (-v.y * .5 + .5) * H, e = lblEls[i];
    let lx = x, ly = y; const isM = D.docs[i].isMoc; if (isM) { v2.copy(Q[i]).addScaledVector(camUp.setFromMatrixColumn(cam.matrixWorld, 1), MRAD[D.docs[i].moc] || 0).project(cam); ly = Math.min(y - 14, (-v2.y * .5 + .5) * H - 6); }
    if (x < 0 || x > W - 20 || y < 0 || y > H) continue;
    { const cn = 'lbl' + (isM ? ' moc' : '') + (i === sel ? ' sel' : near.has(i) ? ' nbr' : '') + (isM && FA > .3 && D.docs[i].moc !== FOCK ? ' dim' : ''); if (e.className !== cn) e.className = cn; }
    if (LWk[i] !== e.className) { LWk[i] = e.className; LWw[i] = e.offsetWidth; LWh[i] = e.offsetHeight; } const w = LWw[i] || 60, h = LWh[i] || 18, box = yy => isM ? [lx - w / 2, yy - h, lx + w / 2, yy] : [x + 10, y - h / 2, x + 10 + w, y + h / 2];
    let b = box(ly); const bad = bb => bb[0] < 0 || bb[2] > W || bb[1] < 0 || bb[3] > H || SAFE.some(r => ov(bb, r)) || boxes.some(c => ov(bb, c));
    if (bad(b)) { if (!isM) continue; ly = y + (y - ly) + h; b = box(ly); if (bad(b)) continue; }
    boxes.push(b); shown.add(i); const L = Math.round(lx) + 'px', T = Math.round(ly) + 'px'; if (e.style.left !== L) e.style.left = L; if (e.style.top !== T) e.style.top = T; if (e.style.opacity !== '1') e.style.opacity = 1; }
  prevShown.forEach(i => { if (!shown.has(i) && lblEls[i].style.opacity !== '0') lblEls[i].style.opacity = 0; }); prevShown = shown;
}
// Cadrage plein écran : la sphère englobante du vault remplit la carte (marge 6 %), sans animation de zoom
const FIT_C = new THREE.Vector3(); let FIT_R = 1; { if (!D.orbits) { P.forEach(p => FIT_C.add(p)); FIT_C.multiplyScalar(1 / N); } P.forEach(p => FIT_R = Math.max(FIT_R, p.distanceTo(FIT_C))); FIT_R *= 1.03; }
E.forEach((e, j) => { LD[j] = Math.min(1, P[e[0]].clone().add(P[e[1]]).multiplyScalar(.5).length() / FIT_R); });
function fitDist() {  // distance exacte pour que la projection du vault remplisse la carte (marge 8 %), à l'orientation courante
  const tv = Math.tan(cam.fov * Math.PI / 360), th = tv * cam.aspect * (1 - LEGW / Math.max(1, stage.clientWidth)), bk = new THREE.Vector3(Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)), rt = new THREE.Vector3(0, 1, 0).cross(bk).normalize(), up = bk.clone().cross(rt), r = new THREE.Vector3();
  let d = 1; for (const p of P) { r.copy(p).sub(FIT_C); d = Math.max(d, r.dot(bk) + Math.max(Math.abs(r.dot(rt)) / th, Math.abs(r.dot(up)) / tv) * 1.12); } return d; }
function fit(force) { if (userView && !force) return; if (stage.clientWidth < 80 || stage.clientHeight < 80) return; /* pas de cadrage sur une zone non encore dimensionnée */ userView = false; goal.t.copy(FIT_C); pivot.copy(FIT_C); goal.d = camD = FIT_D = fitDist(); }
let LEGW = 0; // v4.10 : cadrage hors zone légende (décalage de projection), redimensionnement regroupé
function legW() { const l = $id('mocleg'); if (!l) return 0; const r = l.getBoundingClientRect(), s = stage.getBoundingClientRect(); return r.width ? Math.max(0, r.right - s.left + 12) : 0; }
function resize() { const W = stage.clientWidth, H = stage.clientHeight; R.setSize(W, H); cam.aspect = W / H; LEGW = Math.min(W * .3, legW()); cam.setViewOffset(W, H, -LEGW / 2, 0, W, H); cam.updateProjectionMatrix(); fit(); }
let rzT = 0, rzTO = 0; function resizeSoon() { const t = performance.now(); clearTimeout(rzTO); if (t - rzT > 150) { rzT = t; resize(); start(); } else rzTO = setTimeout(() => { rzT = performance.now(); resize(); start(); }, 160); }
resize(); _win('resize', resizeSoon); _ro(resizeSoon).observe(stage); _ro(resizeSoon).observe($id('mocleg'));
let last = 0; function loop(ts) { raf = 0; if (hidden) return; const dt = last ? Math.min(.05, (ts - last) / 1000) : .016; last = ts; frame(dt); frames++;
  if (ts - fpsT > 1000) { DBG.__fps = frames * 1000 / (ts - fpsT); $id('fps').textContent = Math.round(DBG.__fps) + ' i/s · DPR ' + R.getPixelRatio(); frames = 0; fpsT = ts; }
  if (RM && Math.abs(camD - goal.d) < .5) return; raf = alive ? requestAnimationFrame(loop) : 0; }
const start = () => { if (!raf && !hidden && !CAP) { last = 0; raf = alive ? requestAnimationFrame(loop) : 0; } };
_doc('visibilitychange', () => { hidden = document.hidden; if (hidden && raf) { cancelAnimationFrame(raf); raf = 0; } else start(); });
DBG.setVisible = x => { hidden = !x; if (hidden && raf) { cancelAnimationFrame(raf); raf = 0; } else start(); };
// Clic droit glissé = rotation (inchangé) ; clic gauche glissé = main (pan) ; clic gauche simple = sélection
let drag = null, moved = 0; R.domElement.oncontextmenu = e => e.preventDefault();
R.domElement.onpointerdown = e => { drag = [e.clientX, e.clientY, e.button]; moved = 0; R.domElement.setPointerCapture(e.pointerId); }; onpointerup = () => { drag = null; };
const panV = new THREE.Vector3(), upV = new THREE.Vector3();
R.domElement.onpointermove = e => { if (!drag) return; const dx = e.clientX - drag[0], dy = e.clientY - drag[1]; moved += Math.abs(dx) + Math.abs(dy);
  if (drag[2] === 2) { yaw -= dx * .005; pitch = Math.max(-1.2, Math.min(1.2, pitch + dy * .005)); }
  else if (drag[2] === 0 && moved > 4) { userView = true; const k = camD * Math.tan(cam.fov * Math.PI / 360) * 2 / stage.clientHeight; panV.setFromMatrixColumn(cam.matrix, 0).multiplyScalar(-dx * k); upV.setFromMatrixColumn(cam.matrix, 1).multiplyScalar(dy * k); goal.t.add(panV).add(upV); pivot.add(panV).add(upV); }
  drag[0] = e.clientX; drag[1] = e.clientY; start(); };
R.domElement.onwheel = e => { userView = true; goal.d = Math.max(60, Math.min(FIT_D * 1.05, goal.d + e.deltaY * .6)); start(); };
R.domElement.onclick = e => { if (moved > 4) return; const r = R.domElement.getBoundingClientRect(); let best = -1, bd = 500; QN.forEach((p, i) => { if (VG(i) < .5) return; v.copy(p).project(cam); const dx = (v.x * .5 + .5) * r.width - (e.clientX - r.left), dy = (-v.y * .5 + .5) * r.height - (e.clientY - r.top); if (dx * dx + dy * dy < bd) { bd = dx * dx + dy * dy; best = i; } }); if (best >= 0) { select(best); start(); } else if (FOC >= 0 || sel >= 0) globalView(); };
function globalView() { sel = -1; FOC = -1; near = new Set(); pE = []; userView = false; goal.t.copy(FIT_C); goal.d = FIT_D = fitDist(); start(); }
_win('keydown', e => { if (e.key === 'Escape') globalView(); });
$id('st').textContent = `${N} notes · ${E.length} liens · ${K} MOC · rendu WebGL`; $id('mode').textContent = RM ? 'Mode réduit' : 'Animation · pause si masqué';
{ const m0 = D.docs.findIndex(d => d.isMoc); if (m0 >= 0) note(m0); } sel = -1; near = new Set(); pE = []; hist = []; hpos = -1; void '<h1>Ta mémoire longue</h1><div class="body"><p>8 cartes de contenu (MOC) organisent tes notes. ';
// Panneau Réglages (touche G, comme acaOS32 graph.js l.334)
const pan = document.createElement('div'); pan.className = 'reglages'; pan.hidden = true; stage.appendChild(pan);
const btnReg = document.createElement('button'); btnReg.type = 'button'; btnReg.className = 'btn-reg'; btnReg.textContent = 'Réglages'; btnReg.title = 'Affichage (G)'; stage.appendChild(btnReg);
// v4.7 : « Rejouer l'intro » — intro longue complète depuis le noir, réinitialise sélection, mise au point et cadrage
const btnRep = document.createElement('button'); btnRep.type = 'button'; btnRep.className = 'btn-reg btn-rep'; btnRep.innerHTML = '<svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 8a5.5 5.5 0 1 0 1.7-4"/><path d="M2.5 2.5v3h3"/></svg><span>Rejouer l\'intro</span>';
btnRep.title = RM ? 'Indisponible : animations réduites' : 'Rejouer l\'animation d\'ouverture (3 s ; clic ou touche pour passer)'; btnRep.setAttribute('aria-label', 'Rejouer l\'intro'); if (RM) btnRep.disabled = true; stage.appendChild(btnRep);
const placeRep = () => { btnRep.style.right = (16 + btnReg.offsetWidth + 8) + 'px'; }; placeRep(); _ro(placeRep).observe(btnReg);
btnRep.addEventListener('click', () => { if (RM) return; sel = -1; FOC = -1; FOCK = -1; FA = 0; hover = -1; near = new Set(); pE = []; PULSED.fill(0); flash.fill(0); eGlow.fill(0); beatN = -1; hp.forEach(o => o.on = 0); SPD = 1; now = 0; fpsSec = 0; fpsN = 0; fit(true); btnRep.blur(); start(); });
const ITEMS = [['halo', 'Halo', 'case'], ['particules', 'Impulsions', 'case', 'Des impulsions lumineuses circulent sur les liens'], ['flottement', 'Flottement', 'case', 'Les notes flottent doucement'],
  ['rotation', 'Rotation lente', 0, .3, .01, x => x <= 0 ? 'immobile' : x.toFixed(2) + ' rad/s'], ['texte', 'Texte', 0, 1, .05, x => x <= 0 ? 'jamais' : Math.round(x * 100) + ' %'],
  ['taille', 'Taille des nœuds', .5, 2.5, .05, x => x.toFixed(2)], ['epaisseur', 'Épaisseur des liens', .4, 3, .05, x => x.toFixed(2)]];
function paintReg() { pan.innerHTML = '<div class="reg-h">Affichage</div>' + ITEMS.map(([k, l, a, b, st, f]) => a === 'case'
    ? `<label class="reg-row" title="${b || ''}"><input type="checkbox" data-k="${k}" ${S[k] ? 'checked' : ''}><span>${l}</span></label>`
    : `<label class="reg-row reg-range"><span>${l}</span><output>${f(S[k])}</output><input type="range" data-k="${k}" min="${a}" max="${b}" step="${st}" value="${S[k]}"></label>`).join('') + '<button type="button" class="reg-reset">Réinitialiser</button>'; }
pan.addEventListener('input', e => { const k = e.target.dataset.k; if (!k) return; S[k] = e.target.type === 'checkbox' ? e.target.checked : +e.target.value; localStorage.setItem('brain.reglages.v410', JSON.stringify(S));
  const it = ITEMS.find(x => x[0] === k); if (it[2] !== 'case') e.target.previousElementSibling.textContent = it[5](S[k]); start(); });
pan.addEventListener('click', e => { if (e.target.classList.contains('reg-reset')) { Object.assign(S, REG_DEF); localStorage.removeItem('brain.reglages.v410'); paintReg(); start(); } });
const toggleReg = () => { pan.hidden = !pan.hidden; btnReg.setAttribute('aria-pressed', String(!pan.hidden)); if (!pan.hidden) paintReg(); };
btnReg.onclick = toggleReg; _win('keydown', e => { if (e.key.toLowerCase() === 'g' && !e.ctrlKey && !e.altKey && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) toggleReg(); });
DBG.__reglages = { S, toggle: toggleReg };
DBG.__cam = (y, p) => { yaw = y; pitch = p; fit(true); };
// v4.9 : accessibilité — canvas nommé, onglet Liste (arbre clavier), puces fonctionnelles
R.domElement.setAttribute('role', 'img'); R.domElement.setAttribute('aria-label', `Carte 3D du vault : ${N} notes, ${KM} zones (MOC), ${E.length} liens. Utilisez l'onglet Liste pour naviguer au clavier.`);
function nearOf(i) { const s = nbOf(i); if (HOPS === 2) [...s].forEach(j => nbOf(j).forEach(x => { if (x !== i) s.add(x); })); return s; }
const chipHop = $id('chipHop'), chipProj = $id('chipProj'); let VIS_SAVE = null;
chipHop.addEventListener('click', () => { HOPS = HOPS === 1 ? 2 : 1; chipHop.textContent = 'Voisinage · ' + HOPS + (HOPS > 1 ? ' sauts' : ' saut'); chipHop.setAttribute('aria-pressed', HOPS === 2); if (sel >= 0) near = nearOf(sel); start(); });
chipProj.addEventListener('click', () => { const on = chipProj.getAttribute('aria-pressed') !== 'true'; if (on) { VIS_SAVE = VIS.slice(); for (let k = 0; k <= KM; k++) VIS[k] = k === PIN; if (sel >= 0 && grp(sel) !== PIN) { sel = -1; near = new Set(); pE = []; } if (FOC >= 0 && FOC !== PIN) FOC = -1; } else { const r = VIS_SAVE || Array(KM + 1).fill(true); for (let k = 0; k <= KM; k++) VIS[k] = r[k]; } chipProj.setAttribute('aria-pressed', on); syncLeg(); start(); });
const listEl = $id('listv'), tabMap = $id('tabMap'), tabList = $id('tabList');
{ const byT = (a, b) => D.docs[a].title.localeCompare(D.docs[b].title, 'fr'); const ORPH = [...Array(N).keys()].filter(i => isOrph[i]).sort(byT);
  const grpHtml = (k, name, col, L) => `<div role="treeitem" class="li-moc" aria-expanded="false" aria-level="1" tabindex="-1" data-k="${k}"><span class="li-dot" style="background:${col}"></span>${esc(name)} <span class="li-n">${L.length} notes</span></div><div role="group" data-g="${k}" hidden>${L.map(i => `<div role="treeitem" class="li-note" aria-level="2" tabindex="-1" data-i="${i}">${esc(D.docs[i].title)}</div>`).join('')}</div>`;
  listEl.innerHTML = D.mocs.map((m, k) => grpHtml(k, m, PAL[k], (MEM[k] || []).slice().sort(byT))).join('') + grpHtml(KM, 'Orphelines', '#D8D2C8', ORPH); listEl.querySelector('[role=treeitem]').tabIndex = 0; }
const visItems = () => [...listEl.querySelectorAll('[role=treeitem]')].filter(el => !el.parentElement.hidden);
const focusItem = el => { listEl.querySelectorAll('[role=treeitem][tabindex="0"]').forEach(x => x.tabIndex = -1); el.tabIndex = 0; el.focus(); };
const expand = (el, on) => { el.setAttribute('aria-expanded', on); listEl.querySelector(`[data-g="${el.dataset.k}"]`).hidden = !on; };
const openItem = el => { if (el.dataset.i != null) { const i = +el.dataset.i; if (!VIS[grp(i)]) setVis(grp(i), true); select(i); start(); listEl.querySelectorAll('.cur').forEach(x => x.classList.remove('cur')); el.classList.add('cur'); el.setAttribute('aria-selected', 'true'); } else expand(el, el.getAttribute('aria-expanded') !== 'true'); };
listEl.addEventListener('keydown', e => { const it = visItems(), el = e.target.closest('[role=treeitem]'); if (!el) return; const p = it.indexOf(el); let t = null;
  if (e.key === 'ArrowDown') t = it[p + 1]; else if (e.key === 'ArrowUp') t = it[p - 1]; else if (e.key === 'Home') t = it[0]; else if (e.key === 'End') t = it[it.length - 1];
  else if (e.key === 'ArrowRight') { if (el.dataset.k != null) { if (el.getAttribute('aria-expanded') !== 'true') expand(el, true); else t = it[p + 1]; } }
  else if (e.key === 'ArrowLeft') { if (el.dataset.k != null) expand(el, false); else t = listEl.querySelector(`[data-k="${el.parentElement.dataset.g}"]`); }
  else if (e.key === 'Enter' || e.key === ' ') openItem(el); else return; e.preventDefault(); e.stopPropagation(); if (t) focusItem(t); });
listEl.addEventListener('click', e => { const el = e.target.closest('[role=treeitem]'); if (el) { focusItem(el); openItem(el); } });
const showTab = list => { listEl.hidden = !list; tabList.classList.toggle('on', list); tabMap.classList.toggle('on', !list); tabList.setAttribute('aria-selected', list); tabMap.setAttribute('aria-selected', !list); tabList.tabIndex = list ? 0 : -1; tabMap.tabIndex = list ? -1 : 0; if (list) (listEl.querySelector('[role=treeitem][tabindex="0"]') || listEl.querySelector('[role=treeitem]')).focus(); };
tabMap.addEventListener('click', () => showTab(false)); tabList.addEventListener('click', () => showTab(true));
[tabMap, tabList].forEach(b => b.addEventListener('keydown', e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const o = b === tabMap ? tabList : tabMap; o.focus(); o.click(); e.preventDefault(); } }));
DBG.__brain = { info: () => ({ ...R.info.render, aspect: cam.aspect, canvas: R.domElement.clientWidth + "x" + R.domElement.clientHeight, ratioCanvas: R.domElement.clientWidth / R.domElement.clientHeight, memoire: { ...R.info.memory }, fps: { min: fpsMin, moy: fpsCnt ? fpsSum / fpsCnt : 0 } }), naissance: k => naissance(k == null ? Math.floor(rnd() * KM) : k), frame, select: id => select(idx.get(id)), hover: id => { hover = idx.get(id); }, cam: () => ({ d: camD, goalD: goal.d, fitD: FIT_D, dMax: FIT_D * 1.05, off: pivot.distanceTo(FIT_C), fitR: FIT_R, offMax: FIT_R * Math.max(0, 1 - camD / (FIT_D * 1.05)) }) };
start();
$id('railN') && ($id('railN').textContent = N);

  { const c = $id('chipProj'); if (c && D.mocs[PIN]) { c.textContent = D.mocs[PIN].replace(/\s+acaOS$/, ''); c.title = 'N\'afficher que la zone ' + D.mocs[PIN]; } }
  return {
    debug: DBG,
    setVisible: v => { hiddenByHost = !v; DBG.setVisible(v); },
    replayIntro: () => root.querySelector('.btn-rep')?.click(),
    select: id => { const i = idx.get(id); if (i != null) { select(i); start(); } },
    info: () => DBG.__brain.info(),
    currentId: () => (sel >= 0 && D.docs[sel] ? D.docs[sel].id : null),
    destroy() { alive = false; if (raf) cancelAnimationFrame(raf); raf = 0; offs.forEach(f => { try { f(); } catch (e) {} });
      scene.traverse(o => { o.geometry?.dispose?.(); const m = o.material; (Array.isArray(m) ? m : m ? [m] : []).forEach(x => { x.map?.dispose?.(); x.dispose?.(); }); });
      R.dispose(); R.forceContextLoss?.(); R.domElement.remove(); },
  };
}
