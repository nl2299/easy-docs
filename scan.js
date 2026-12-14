"use strict";
// Dokumenten-Scanner ohne Bibliotheken: Kanten erkennen, Perspektive entzerren, Schatten/Hintergrund aufhellen.
const Scan = (() => {
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const mk = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

  function otsu(gray) {
    const n = gray.length, hist = new Float64Array(256);
    for (let i = 0; i < n; i++) hist[gray[i]]++;
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];
    let wB = 0, sumB = 0, best = 0, thr = 128;
    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (!wB) continue;
      const wF = n - wB;
      if (!wF) break;
      sumB += t * hist[t];
      const mB = sumB / wB, mF = (sum - sumB) / wF;
      const v = wB * wF * (mB - mF) * (mB - mF);
      if (v > best) { best = v; thr = t; }
    }
    return thr;
  }

  const area = q => {
    let a = 0;
    for (let i = 0; i < 4; i++) { const p = q[i], r = q[(i + 1) % 4]; a += p[0] * r[1] - r[0] * p[1]; }
    return Math.abs(a) / 2;
  };
  const convex = q => {
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
      const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (Math.abs(cr) < 1e-6) return false;
      if (!sign) sign = Math.sign(cr);
      else if (Math.sign(cr) !== sign) return false;
    }
    return true;
  };

  // Liefert [oben-links, oben-rechts, unten-rechts, unten-links] in Pixeln von src oder null.
  function detectCorners(src) {
    const W = src.width, H = src.height;
    const k = 220 / Math.max(W, H);
    const sw = Math.max(8, Math.round(W * k)), sh = Math.max(8, Math.round(H * k));
    const c = mk(sw, sh);
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(src, 0, 0, sw, sh);
    const d = g.getImageData(0, 0, sw, sh).data;
    const gray = new Uint8Array(sw * sh);
    for (let i = 0; i < gray.length; i++) gray[i] = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8;
    const bl = new Uint8Array(gray.length);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < sw && yy < sh) { s += gray[yy * sw + xx]; n++; }
      }
      bl[y * sw + x] = s / n;
    }
    const thr = otsu(bl);
    const mask = new Uint8Array(sw * sh);
    for (let i = 0; i < mask.length; i++) mask[i] = bl[i] > thr ? 1 : 0;

    const label = new Int32Array(sw * sh), stack = new Int32Array(sw * sh);
    let nl = 0, bestArea = 0, bestLabel = 0;
    for (let s = 0; s < mask.length; s++) {
      if (!mask[s] || label[s]) continue;
      nl++;
      let sp = 0, a = 0;
      stack[sp++] = s; label[s] = nl;
      while (sp) {
        const p = stack[--sp];
        a++;
        const x = p % sw, y = (p / sw) | 0;
        if (x > 0 && mask[p - 1] && !label[p - 1]) { label[p - 1] = nl; stack[sp++] = p - 1; }
        if (x < sw - 1 && mask[p + 1] && !label[p + 1]) { label[p + 1] = nl; stack[sp++] = p + 1; }
        if (y > 0 && mask[p - sw] && !label[p - sw]) { label[p - sw] = nl; stack[sp++] = p - sw; }
        if (y < sh - 1 && mask[p + sw] && !label[p + sw]) { label[p + sw] = nl; stack[sp++] = p + sw; }
      }
      if (a > bestArea) { bestArea = a; bestLabel = nl; }
    }
    const frac = bestArea / (sw * sh);
    if (frac < 0.2 || frac > 0.96) return null;

    let tl = [0, 0], tr = [0, 0], br = [0, 0], bln = [0, 0];
    let minS = 1e9, maxS = -1e9, minD = 1e9, maxD = -1e9;
    for (let p = 0; p < label.length; p++) {
      if (label[p] !== bestLabel) continue;
      const x = p % sw, y = (p / sw) | 0, s = x + y, dd = x - y;
      if (s < minS) { minS = s; tl = [x, y]; }
      if (s > maxS) { maxS = s; br = [x + 1, y + 1]; }
      if (dd > maxD) { maxD = dd; tr = [x + 1, y]; }
      if (dd < minD) { minD = dd; bln = [x, y + 1]; }
    }
    const q = [tl, tr, br, bln];
    if (!convex(q)) return null;
    const qa = area(q);
    if (qa / (sw * sh) < 0.25 || qa / bestArea > 1.4) return null;

    // leicht nach innen ziehen, damit kein dunkler Rand bleibt
    const cx = (tl[0] + tr[0] + br[0] + bln[0]) / 4, cy = (tl[1] + tr[1] + br[1] + bln[1]) / 4;
    return q.map(([x, y]) => [(x + (cx - x) * 0.008) * W / sw, (y + (cy - y) * 0.008) * H / sh]);
  }

  // Homographie: Ziel-Rechteck -> Quelle
  function solveH(dst, src) {
    const A = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = dst[i], [u, v] = src[i];
      A.push([x, y, 1, 0, 0, 0, -x * u, -y * u, u]);
      A.push([0, 0, 0, x, y, 1, -x * v, -y * v, v]);
    }
    const n = 8;
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]];
      const div = A[c][c];
      if (Math.abs(div) < 1e-12) return null;
      for (let j = c; j <= n; j++) A[c][j] /= div;
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const f = A[r][c];
        if (f) for (let j = c; j <= n; j++) A[r][j] -= f * A[c][j];
      }
    }
    return A.map(r => r[n]);
  }

  // Schneidet das Viereck aus und macht daraus ein gerades Rechteck (längste Seite <= maxEdge)
  function warp(src, corners, maxEdge) {
    const [tl, tr, br, bl] = corners;
    let w = Math.max(dist(tl, tr), dist(bl, br)), h = Math.max(dist(tl, bl), dist(tr, br));
    const sc = Math.min(1, maxEdge / Math.max(w, h));
    w = Math.max(8, Math.round(w * sc)); h = Math.max(8, Math.round(h * sc));
    const Hm = solveH([[0, 0], [w, 0], [w, h], [0, h]], corners);
    const out = mk(w, h);
    if (!Hm) { out.getContext("2d").drawImage(src, 0, 0, w, h); return out; }
    const SW = src.width, SH = src.height;
    const s = src.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, SW, SH).data;
    const octx = out.getContext("2d");
    const od = octx.createImageData(w, h), o = od.data;
    const [h0, h1, h2, h3, h4, h5, h6, h7] = Hm;
    let q = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++, q += 4) {
        const den = h6 * x + h7 * y + 1;
        let u = (h0 * x + h1 * y + h2) / den, v = (h3 * x + h4 * y + h5) / den;
        if (u < 0) u = 0; else if (u > SW - 1.001) u = SW - 1.001;
        if (v < 0) v = 0; else if (v > SH - 1.001) v = SH - 1.001;
        const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0;
        const i00 = (y0 * SW + x0) * 4, i10 = i00 + 4, i01 = i00 + SW * 4, i11 = i01 + 4;
        const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
        o[q] = s[i00] * w00 + s[i10] * w10 + s[i01] * w01 + s[i11] * w11;
        o[q + 1] = s[i00 + 1] * w00 + s[i10 + 1] * w10 + s[i01 + 1] * w01 + s[i11 + 1] * w11;
        o[q + 2] = s[i00 + 2] * w00 + s[i10 + 2] * w10 + s[i01 + 2] * w01 + s[i11 + 2] * w11;
        o[q + 3] = 255;
      }
    }
    octx.putImageData(od, 0, 0);
    return out;
  }

  function maxFilter(a, w, h, r) {
    const t = new Float32Array(a.length), o = new Float32Array(a.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let m = 0;
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) m = Math.max(m, a[y * w + k]);
      t[y * w + x] = m;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let m = 0;
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) m = Math.max(m, t[k * w + x]);
      o[y * w + x] = m;
    }
    return o;
  }
  function boxBlur(a, w, h, r) {
    const t = new Float32Array(a.length), o = new Float32Array(a.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) { s += a[y * w + k]; n++; }
      t[y * w + x] = s / n;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) { s += t[k * w + x]; n++; }
      o[y * w + x] = s / n;
    }
    return o;
  }

  // mode: "orig" (nichts), "scan" (Papier weiß, Farben bleiben), "bw" (Schwarz-Weiß)
  function filter(canvas, mode) {
    if (mode === "orig") return;
    const w = canvas.width, h = canvas.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const img = ctx.getImageData(0, 0, w, h), d = img.data;
    const f = 8, sw = Math.ceil(w / f), sh = Math.ceil(h / f);
    let a = new Float32Array(sw * sh);
    const cnt = new Float32Array(sw * sh);
    for (let y = 0; y < h; y++) {
      const row = ((y / f) | 0) * sw;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4, j = row + ((x / f) | 0);
        a[j] += (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) / 256;
        cnt[j]++;
      }
    }
    for (let j = 0; j < a.length; j++) a[j] /= cnt[j];
    a = maxFilter(a, sw, sh, 3);   // Schrift "wegrechnen", Papierhelligkeit behalten
    a = boxBlur(a, sw, sh, 3);
    a = boxBlur(a, sw, sh, 3);

    const x0 = new Int32Array(w), x1 = new Int32Array(w), tx = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      const fx = (x + 0.5) / f - 0.5, i0 = Math.floor(fx);
      tx[x] = fx - i0;
      x0[x] = Math.min(sw - 1, Math.max(0, i0));
      x1[x] = Math.min(sw - 1, Math.max(0, i0 + 1));
    }
    const bw = mode === "bw";
    for (let y = 0; y < h; y++) {
      const fy = (y + 0.5) / f - 0.5, j0 = Math.floor(fy), ty = fy - j0;
      const r0 = Math.min(sh - 1, Math.max(0, j0)) * sw, r1 = Math.min(sh - 1, Math.max(0, j0 + 1)) * sw;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const top = a[r0 + x0[x]] * (1 - tx[x]) + a[r0 + x1[x]] * tx[x];
        const bot = a[r1 + x0[x]] * (1 - tx[x]) + a[r1 + x1[x]] * tx[x];
        const bg = top * (1 - ty) + bot * ty;
        const s = 255 / (bg < 60 ? 60 : bg);
        if (bw) {
          let t = (((d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) / 256) * s - 70) / 120;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const v = 255 * t * t * (3 - 2 * t);
          d[i] = d[i + 1] = d[i + 2] = v;
        } else {
          for (let c = 0; c < 3; c++) {
            const v = (d[i + c] * s - 30) * (255 / 205);
            d[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
          }
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  return { detectCorners, warp, filter };
})();
