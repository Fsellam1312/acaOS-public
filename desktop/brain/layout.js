// Brain — générateur de layout déterministe (v4.11 validé : sphère unique, 10 sommets à angles égaux, affectation optimisée).
// Entrée : { mocs:[nom], docs:[{id, moc, isMoc}], links:[[idA, idB, type]] }  ->  sortie : { pos:Float(3N), orbits, belt, metrics }
// Généralisé à N MOC : N = 10 -> antiprisme carré + 2 pôles (h = 1/√6, isotrope) ; sinon sphère de Fibonacci.
// Affectation MOC -> sommet : recherche exhaustive (N ≤ 10) minimisant rapport d'axes PCA + centre de masse ; résultat mis en cache par l'appelant.
const GA = Math.PI * (3 - Math.sqrt(5)), SP = 3.3;
const eig3 = C => { const [a, b, c, d, e, f] = C; const p1 = d * d + e * e + f * f, q = (a + b + c) / 3; if (p1 < 1e-18) return [a, b, c].sort((x, y) => y - x); const p2 = (a - q) ** 2 + (b - q) ** 2 + (c - q) ** 2 + 2 * p1, p = Math.sqrt(p2 / 6); const B = [(a - q) / p, (b - q) / p, (c - q) / p, d / p, e / p, f / p]; const r = (B[0] * (B[1] * B[2] - B[5] * B[5]) - B[3] * (B[3] * B[2] - B[5] * B[4]) + B[4] * (B[3] * B[5] - B[1] * B[4])) / 2; const ph = r <= -1 ? Math.PI / 3 : r >= 1 ? 0 : Math.acos(r) / 3; const e1 = q + 2 * p * Math.cos(ph), e3 = q + 2 * p * Math.cos(ph + 2 * Math.PI / 3); return [e1, 3 * q - e1 - e3, e3]; };
export function sphereVertices(K) {
  if (K === 10) { const h = Math.sqrt(1 / 6), r = Math.sqrt(1 - h * h), V = [[0, 1, 0], [0, -1, 0]]; for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2, b = a + Math.PI / 4; V.push([r * Math.cos(a), h, r * Math.sin(a)], [r * Math.cos(b), -h, r * Math.sin(b)]); }
    const tx = .62, tz = .35; return V.map(([x, y, z]) => { [y, z] = [y * Math.cos(tx) - z * Math.sin(tx), y * Math.sin(tx) + z * Math.cos(tx)]; [x, y] = [x * Math.cos(tz) - y * Math.sin(tz), x * Math.sin(tz) + y * Math.cos(tz)]; return [x, y, z]; }); }
  if (K === 1) return [[0, 1, 0]];
  return [...Array(K)].map((_, k) => { const y = 1 - (k + .5) / K * 2, rr = Math.sqrt(1 - y * y), a = k * GA; return [Math.cos(a) * rr, y, Math.sin(a) * rr]; });
}
export function computeLayout(D, { assignment } = {}) {
  const docs = D.docs, N = docs.length, id = new Map(docs.map((d, i) => [d.id, i])), E = D.links.map(([a, b]) => [id.get(a), id.get(b)]).filter(([a, b]) => a != null && b != null);
  const deg = new Float32Array(N); E.forEach(([a, b]) => { deg[a]++; deg[b]++; });
  const K = D.mocs.length, X = new Float32Array(N * 3);
  const members = D.mocs.map((_, k) => docs.map((d, i) => (d.moc === k && !d.isMoc && deg[i] > 0) ? i : -1).filter(i => i >= 0).sort((a, b) => deg[b] - deg[a] || a - b));
  const Rc0 = members.map(L => SP * Math.cbrt(L.length + 1)), Rmax = Math.max(SP, ...Rc0), Rc = Rc0.map(() => Rmax);
  const VV = sphereVertices(K), W = members.map(L => L.length + 1);
  let best = assignment && assignment.length === K ? assignment : null;
  if (!best) {
    let RS = Rmax * 2; const ok0 = R => { if (R - Rmax < Rmax * 2.2) return false; for (let a = 0; a < K; a++) for (let b = a + 1; b < K; b++) if (R * Math.hypot(VV[a][0] - VV[b][0], VV[a][1] - VV[b][1], VV[a][2] - VV[b][2]) < 4.8 * Rmax) return false; return true; }; while (!ok0(RS)) RS *= 1.01;
    const spread = members.map((L, k) => (L.length + 1) * Rc[k] * Rc[k] * .2);
    const score = pm => { const T = [0, 0, 0, 0, 0, 0], c = [0, 0, 0]; let sw = 0, iso = 0; for (let k = 0; k < K; k++) { const u = VV[pm[k]], w = W[k]; sw += w; iso += spread[k]; for (let q = 0; q < 3; q++) c[q] += w * u[q]; T[0] += w * u[0] * u[0]; T[1] += w * u[1] * u[1]; T[2] += w * u[2] * u[2]; T[3] += w * u[0] * u[1]; T[4] += w * u[0] * u[2]; T[5] += w * u[1] * u[2]; }
      const R2 = RS * RS, cx = c[0] / sw, cy = c[1] / sw, cz = c[2] / sw, is = iso / sw; const ev = eig3([T[0] / sw * R2 - cx * cx * R2 + is, T[1] / sw * R2 - cy * cy * R2 + is, T[2] / sw * R2 - cz * cz * R2 + is, T[3] / sw * R2 - cx * cy * R2, T[4] / sw * R2 - cx * cz * R2, T[5] / sw * R2 - cy * cz * R2]); return Math.sqrt(ev[0] / Math.max(1e-9, ev[2])) + 2 * Math.hypot(cx, cy, cz); };
    const perm = [...Array(K).keys()]; let bs = 1e18; best = perm.slice();
    if (K > 1 && K <= 10) { const heap = n => { if (n === 1) { const s = score(perm); if (s < bs) { bs = s; best = perm.slice(); } return; } for (let i = 0; i < n - 1; i++) { heap(n - 1); const j = n % 2 ? 0 : i; [perm[j], perm[n - 1]] = [perm[n - 1], perm[j]]; } heap(n - 1); }; heap(K); }
  }
  const DIR = D.mocs.map((_, k) => VV[best[k]]);
  const okR = R => { if (R - Rmax < Rmax * 2.2) return false; for (let a = 0; a < K; a++) for (let b = a + 1; b < K; b++) if (R * Math.hypot(DIR[a][0] - DIR[b][0], DIR[a][1] - DIR[b][1], DIR[a][2] - DIR[b][2]) < 2.4 * (Rc[a] + Rc[b])) return false; return true; };
  let R1 = Rmax * 2; while (!okR(R1)) R1 *= 1.01;
  const orbits = [], A = DIR.map((u, k) => { const q = DIR[(k + 3) % K] || [1, 0, 0]; let n = [u[1] * q[2] - u[2] * q[1], u[2] * q[0] - u[0] * q[2], u[0] * q[1] - u[1] * q[0]]; let L = Math.hypot(...n); if (L < 1e-6) { n = [u[1], -u[0], 0]; L = Math.hypot(...n) || 1; n = L > 1e-6 ? n : [1, 0, 0]; L = Math.hypot(...n); } orbits.push({ r: R1, n: n.map(x => x / L), w: 0, amp: 0 }); return u.map(x => x * R1); });
  docs.forEach((d, i) => { if (d.isMoc) for (let c = 0; c < 3; c++) X[i * 3 + c] = A[d.moc][c]; });
  members.forEach((L, k) => { const n = L.length, a = A[k]; if (!n) return; const S = Math.max(1, Math.round(Math.cbrt(n) * .9)), rs = [...Array(S)].map((_, s) => Rc[k] * (s + 1) / S), wt = rs.map(r => r * r), tw = wt.reduce((x, y) => x + y, 0);
    const cnt = wt.map(w => Math.floor(w / tw * n)); let rest = n - cnt.reduce((x, y) => x + y, 0); for (let s = S - 1; rest > 0; s = (s - 1 + S) % S, rest--) cnt[s]++;
    let q = 0; cnt.forEach((c, s) => { const off = s * .618; for (let m = 0; m < c; m++, q++) { const i = L[q], y = 1 - (m + .5) / c * 2, rr = Math.sqrt(Math.max(0, 1 - y * y)), th = (m + off) * GA, r = rs[s]; X[i * 3] = a[0] + Math.cos(th) * rr * r; X[i * 3 + 1] = a[1] + y * r; X[i * 3 + 2] = a[2] + Math.sin(th) * rr * r; } }); });
  const orph = docs.map((d, i) => deg[i] === 0 && !d.isMoc ? i : -1).filter(i => i >= 0), RO = R1 * .5, TI = 14 * Math.PI / 180;
  orph.forEach((i, q) => { const u = q / orph.length * Math.PI * 2, x = Math.cos(u) * RO, z = Math.sin(u) * RO; X[i * 3] = x; X[i * 3 + 1] = z * Math.sin(TI); X[i * 3 + 2] = z * Math.cos(TI); });
  return { pos: Array.from(X, v => Math.round(v * 1e4) / 1e4), orbits, belt: { r: RO, w: .02, n: [0, Math.cos(TI), -Math.sin(TI)] }, assignment: best, radius: R1 };
}
