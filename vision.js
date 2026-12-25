// Finds a cube seen corner-on in a photo and reads its three visible sides. Nothing leaves the page.
//
// Geometry: the nearest corner of the cube is the origin and three edges run away from the camera,
// numbered clockwise as seen in the photo. Side k is the one spanned by the edges k+1 and k+2.
// A sticker is (k, i, j): i steps along edge k+1 and j steps along edge k+2, both from the corner.
(function (root) {
  const { decode, COLOURS } = root.CubeModel;
  const CELLS = [];
  for (let k = 0; k < 3; k++) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const p = [0, 0, 0]; p[(k + 1) % 3] = i + .5; p[(k + 2) % 3] = j + .5;
    CELLS.push({ k, i, j, p });
  }
  // The 7 corners a person can drag: nearest, the three edge ends, then the far corner of each side.
  const VERTICES = [[0, 0, 0], [3, 0, 0], [0, 3, 0], [0, 0, 3], [0, 3, 3], [3, 0, 3], [3, 3, 0]];

  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const polyArea = p => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - a[1] * b[0]; }, 0)) / 2;

  // ---- 1. Four-sided patches of even colour ----
  function findQuads({ data, width: w, height: h }) {
    const n = w * h, rgb = [0, 1, 2].map(c => {
      const a = new Float32Array(n);
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        let s = 0; const i = y * w + x;
        for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) s += data[(i + dy * w + dx) * 4 + c];
        a[i] = s / 9;
      }
      return a;
    });
    const grad = new Float32Array(n).fill(999);
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
      const i = y * w + x; let g = 0;
      for (const a of rgb) g = Math.max(g, Math.abs(a[i + 1] - a[i - 1]), Math.abs(a[i + w] - a[i - w]), Math.abs(a[i + w + 1] - a[i - w - 1]) * .8, Math.abs(a[i + w - 1] - a[i - w + 1]) * .8);
      grad[i] = g;
    }
    const quads = [], stack = new Int32Array(n);
    for (const limit of [6, 11, 18, 28]) {
      const seen = new Uint8Array(n);
      for (let s = 0; s < n; s++) {
        if (seen[s] || grad[s] >= limit) continue;
        let top = 0, area = 0, sx = 0, sy = 0;
        const rowMin = new Map(), rowMax = new Map();
        stack[top++] = s; seen[s] = 1;
        while (top) {
          const i = stack[--top], x = i % w, y = i / w | 0;
          area++; sx += x; sy += y;
          if (!(rowMin.get(y) <= x)) rowMin.set(y, x);
          if (!(rowMax.get(y) >= x)) rowMax.set(y, x);
          for (const j of [i - 1, i + 1, i - w, i + w]) if (!seen[j] && grad[j] < limit) { seen[j] = 1; stack[top++] = j; }
        }
        if (area < n * .00025 || area < 30 || area > n * .05) continue;
        const q = asQuad(rowMin, rowMax, area);
        if (q) quads.push(q);
      }
    }
    return quads;
  }
  function asQuad(rowMin, rowMax, area) {
    const pts = [];
    for (const [y, x] of rowMin) pts.push([x - .5, y - .5], [x - .5, y + .5], [rowMax.get(y) + .5, y - .5], [rowMax.get(y) + .5, y + .5]);
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = list => { const o = []; for (const p of list) { while (o.length > 1 && cross(o[o.length - 2], o[o.length - 1], p) <= 0) o.pop(); o.push(p); } o.pop(); return o; };
    const hull = [...half(pts), ...half(pts.reverse())], full = polyArea(hull);
    if (hull.length < 4 || area / full < .84) return null;
    const q = hull.slice();
    while (q.length > 4) {
      let least = Infinity, drop = 0;
      q.forEach((p, i) => { const a = Math.abs(cross(q[(i + q.length - 1) % q.length], p, q[(i + 1) % q.length])); if (a < least) { least = a; drop = i; } });
      q.splice(drop, 1);
    }
    if (polyArea(q) / full < .74) return null;
    let a = [0, 1].map(d => (q[1][d] - q[0][d] + q[2][d] - q[3][d]) / 2), b = [0, 1].map(d => (q[3][d] - q[0][d] + q[2][d] - q[1][d]) / 2);
    const la = Math.hypot(...a), lb = Math.hypot(...b), sin = Math.abs(a[0] * b[1] - a[1] * b[0]) / la / lb;
    if (Math.min(la, lb) < 4 || sin < .3 || Math.max(la, lb) / Math.min(la, lb) > 4.5) return null;
    // grow from the even-coloured middle to the full cell, black border included
    const grow = l => (l + 3) * 1.14 / l;
    a = a.map(v => v * grow(la)); b = b.map(v => v * grow(lb));
    return { c: [0, 1].map(d => (q[0][d] + q[1][d] + q[2][d] + q[3][d]) / 4), a, b, cell: Math.abs(a[0] * b[1] - a[1] * b[0]) };
  }

  // ---- 2. A camera that explains the patches ----
  // pose = [rotation matrix columns R (row-major 9), t (3), f, cx, cy]
  function project(pose, p) {
    const { R, t, f, cx, cy } = pose;
    const X = R[0] * p[0] + R[1] * p[1] + R[2] * p[2] + t[0], Y = R[3] * p[0] + R[4] * p[1] + R[5] * p[2] + t[1], Z = R[6] * p[0] + R[7] * p[1] + R[8] * p[2] + t[2];
    return [cx + f * X / Z, cy + f * Y / Z];
  }
  function nudge(pose, d) {
    const [a, b, c] = d, R = pose.R, angle = Math.hypot(a, b, c), out = { ...pose };
    if (angle > 1e-12) {
      const [x, y, z] = [a / angle, b / angle, c / angle], s = Math.sin(angle), k = Math.cos(angle), v = 1 - k;
      const M = [k + x * x * v, x * y * v - z * s, x * z * v + y * s, y * x * v + z * s, k + y * y * v, y * z * v - x * s, z * x * v - y * s, z * y * v + x * s, k + z * z * v];
      out.R = Array.from({ length: 9 }, (_, i) => M[(i / 3 | 0) * 3] * R[i % 3] + M[(i / 3 | 0) * 3 + 1] * R[3 + i % 3] + M[(i / 3 | 0) * 3 + 2] * R[6 + i % 3]);
    }
    const z = pose.t[2] * Math.exp(d[5]);
    // keep the cube the same size in the picture while f and distance change together
    out.f = pose.f * Math.exp(d[6]); const depth = z * Math.exp(d[6]);
    out.t = [(pose.t[0] / pose.t[2] + d[3] / pose.f) * depth * pose.f / out.f, (pose.t[1] / pose.t[2] + d[4] / pose.f) * depth * pose.f / out.f, depth];
    return out;
  }
  function solveLinear(A, b) {
    const n = b.length;
    for (let i = 0; i < n; i++) {
      let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
      if (Math.abs(A[i][i]) < 1e-12) return null;
      for (let r = i + 1; r < n; r++) { const m = A[r][i] / A[i][i]; for (let c = i; c < n; c++) A[r][c] -= m * A[i][c]; b[r] -= m * b[i]; }
    }
    for (let i = n - 1; i >= 0; i--) { for (let c = i + 1; c < n; c++) b[i] -= A[i][c] * b[c]; b[i] /= A[i][i]; }
    return b;
  }
  // Least squares (Levenberg-Marquardt). pairs = [[cube point, picture point], ...]
  function fitPose(pose, pairs, focal, rounds = 12) {
    const errs = q => {
      const e = [];
      for (const [p, m] of pairs) { const u = project(q, p); e.push(u[0] - m[0], u[1] - m[1]); }
      e.push(Math.log(q.f / focal) * 3);
      return e;
    };
    const sum = e => e.reduce((s, v) => s + v * v, 0);
    let e = errs(pose), cost = sum(e), damp = 1e-2;
    for (let round = 0; round < rounds; round++) {
      const J = [];
      for (let k = 0; k < 7; k++) {
        const step = k === 3 || k === 4 ? .5 : 1e-3, d = Array(7).fill(0); d[k] = step;
        J.push(errs(nudge(pose, d)).map((v, i) => (v - e[i]) / step));
      }
      const A = J.map(a => J.map(b => a.reduce((s, v, i) => s + v * b[i], 0))), g = J.map(a => -a.reduce((s, v, i) => s + v * e[i], 0));
      let moved = false;
      for (let tries = 0; tries < 5; tries++) {
        const d = solveLinear(A.map((r, i) => r.map((v, j) => i === j ? v * (1 + damp) + 1e-9 : v)), g.slice());
        const next = d && d.every(Number.isFinite) && Math.hypot(d[0], d[1], d[2]) < 1 ? nudge(pose, d) : null, ne = next && errs(next), nc = ne ? sum(ne) : Infinity;
        if (nc < cost) { const gain = cost - nc; pose = next; e = ne; cost = nc; damp = Math.max(damp / 5, 1e-7); moved = gain > 1e-4 * cost; break; }
        damp *= 6;
      }
      if (!moved) break;
    }
    return { pose, rms: Math.sqrt(cost / pairs.length) };
  }
  // Start from flat (parallel) projection: near corner P and the three edge steps, clockwise.
  function flatPose(P, e, w, h, focal) {
    // e0² + e1² + e2² = s²(…) : scale from rows of the projection
    const s2 = (e.reduce((s, v) => s + v[0] ** 2 + v[1] ** 2, 0)) / 2, s = Math.sqrt(s2);
    let cols = e.map(v => [v[0] / s, v[1] / s, Math.sqrt(Math.max(.02, 1 - (v[0] ** 2 + v[1] ** 2) / s2))]);
    // tidy into a true rotation
    for (let it = 0; it < 12; it++) {
      const [a, b, c] = cols, x = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const n = [x(b, c), x(c, a), x(a, b)];
      cols = cols.map((u, k) => { const m = u.map((v, d) => v + n[k][d]), l = Math.hypot(...m); return m.map(v => v / l); });
    }
    const Z = focal / s, cx = w / 2, cy = h / 2;
    return { R: [0, 1, 2].flatMap(r => cols.map(c => c[r])), t: [(P[0] - cx) / s, (P[1] - cy) / s, Z], f: focal, cx, cy };
  }

  const csqrt = ([x, y]) => { const r = Math.hypot(x, y), a = Math.sqrt((r + x) / 2), b = Math.sqrt((r - x) / 2); return [a, y < 0 ? -b : b]; };

  function match(spots, quads, slack) {
    const pairs = [];
    let score = 0;
    spots.forEach((s, n) => {
      let best = null, near = slack;
      for (const q of quads) {
        const dx = q.c[0] - s.c[0], dy = q.c[1] - s.c[1];
        // distance in cells, measured along the cell's own edges
        const det = s.a[0] * s.b[1] - s.a[1] * s.b[0], i = (dx * s.b[1] - dy * s.b[0]) / det, j = (s.a[0] * dy - s.a[1] * dx) / det, d = Math.max(Math.abs(i), Math.abs(j));
        const ratio = q.cell / Math.abs(det);
        if (d < near && ratio > .4 && ratio < 1.9) { near = d; best = q; }
      }
      if (best) { pairs.push([CELLS[n].p, best.c, n]); score += 1 - near / slack / 2; }
    });
    return { pairs, score };
  }
  const spotsOf = pose => CELLS.map(({ k, p }) => {
    const a = [0, 0, 0], b = [0, 0, 0]; a[(k + 1) % 3] = .5; b[(k + 2) % 3] = .5;
    const at = (v, s) => project(pose, p.map((x, d) => x + s * v[d])), A = [at(a, -1), at(a, 1)], B = [at(b, -1), at(b, 1)];
    return { c: project(pose, p), a: [A[1][0] - A[0][0], A[1][1] - A[0][1]], b: [B[1][0] - B[0][0], B[1][1] - B[0][1]] };
  });

  // Returns { points: 7 corners in picture pixels, sure } or null.
  function findCube(img) {
    const quads = findQuads(img), { width: w, height: h } = img, focal = Math.max(w, h) * .95, tries = [];
    for (const q of quads) {
      const { a, b, c } = q, sq = ([x, y]) => [x * x - y * y, 2 * x * y], A = sq(a), B = sq(b), third = csqrt([-(A[0] + B[0]), -(A[1] + B[1])]);
      if (Math.hypot(...third) < 3) continue;
      for (const sa of [1, -1]) for (const sb of [1, -1]) for (const sc of [1, -1]) {
        let e = [a.map(v => v * sa), b.map(v => v * sb), third.map(v => v * sc)], swap = false;
        const turn = (u, v) => u[0] * v[1] - u[1] * v[0];
        // the three edges must fan out all the way round, clockwise in the picture
        if (turn(e[0], e[1]) < 0) { e = [e[1], e[0], e[2]]; swap = true; }
        if (!(turn(e[0], e[1]) > 0 && turn(e[1], e[2]) > 0 && turn(e[2], e[0]) > 0)) continue;
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
          const P = [0, 1].map(d => c[d] - (i + .5) * e[0][d] - (j + .5) * e[1][d]);
          const spots = CELLS.map(({ k, p }) => ({ c: [0, 1].map(d => P[d] + p[0] * e[0][d] + p[1] * e[1][d] + p[2] * e[2][d]), a: e[(k + 1) % 3], b: e[(k + 2) % 3] }));
          tries.push({ P, e, score: match(spots, quads, .55).score });
        }
      }
    }
    tries.sort((x, y) => y.score - x.score);
    let best = null;
    for (const { P, e } of tries.slice(0, 60)) {
      let pose = flatPose(P, e, w, h, focal), found = null;
      // begin with the cells next to the corner, where flat and true perspective agree
      for (const slack of [.55, .5, .45, .35, .3]) {
        const m = match(spotsOf(pose), quads, slack);
        if (m.pairs.length < 5) { found = null; break; }
        const fit = fitPose(pose, m.pairs, focal, 8);
        pose = fit.pose; found = { ...m, rms: fit.rms };
      }
      if (!found) continue;
      const m = match(spotsOf(pose), quads, .25), each = [0, 0, 0];
      m.pairs.forEach(p => each[CELLS[p[2]].k]++);
      const value = m.score + Math.min(...each) * .5;
      if (!best || value > best.value) best = { value, pose, count: m.pairs.length, each };
    }
    if (!best) return null;
    const by = best.each.slice().sort((p, q) => p - q);
    // either all three sides are recognised, or two of them so well that the third follows
    if (!(best.count >= 9 && by[0] >= 2) && !(best.count >= 13 && by[1] >= 5)) return null;
    const points = VERTICES.map(v => project(best.pose, v));
    if (points.some(p => !p.every(Number.isFinite) || p[0] < -w * .1 || p[1] < -h * .1 || p[0] > w * 1.1 || p[1] > h * 1.1)) return null;
    return { points, count: best.count, each: best.each };
  }

  // How the cube was turned towards the camera, from the 7 corners (also after dragging).
  function poseOf(points, w, h) {
    const focal = Math.max(w, h) * .95, e = [1, 2, 3].map(k => [0, 1].map(d => (points[k][d] - points[0][d]) / 3));
    return fitPose(flatPose(points[0], e, w, h, focal), VERTICES.map((v, i) => [v, points[i]]), focal, 25).pose;
  }

  // ---- 3. Colours ----
  // maps the unit square to a four-sided shape p00, p10, p11, p01
  function squareTo(p0, p1, p2, p3) {
    const dx1 = p1[0] - p2[0], dx2 = p3[0] - p2[0], dx3 = p0[0] - p1[0] + p2[0] - p3[0], dy1 = p1[1] - p2[1], dy2 = p3[1] - p2[1], dy3 = p0[1] - p1[1] + p2[1] - p3[1];
    const det = dx1 * dy2 - dx2 * dy1, g = (dx3 * dy2 - dx2 * dy3) / det, h = (dx1 * dy3 - dx3 * dy1) / det;
    const m = [p1[0] - p0[0] + g * p1[0], p3[0] - p0[0] + h * p3[0], p0[0], p1[1] - p0[1] + g * p1[1], p3[1] - p0[1] + h * p3[1], p0[1]];
    return (u, v) => { const z = g * u + h * v + 1; return [(m[0] * u + m[1] * v + m[2]) / z, (m[3] * u + m[4] * v + m[5]) / z]; };
  }
  const sideMap = (points, k) => squareTo(points[0], points[1 + (k + 1) % 3], points[4 + k], points[1 + (k + 2) % 3]);

  function readSide(img, points) {
    const { data, width: w, height: h } = img, maps = [0, 1, 2].map(k => sideMap(points, k)), median = a => a.sort((x, y) => x - y)[a.length >> 1];
    return CELLS.map(({ k, i, j }) => {
      const px = [[], [], []];
      for (let a = 0; a < 11; a++) for (let b = 0; b < 11; b++) {
        const [x, y] = maps[k]((i + .27 + a * .046) / 3, (j + .27 + b * .046) / 3).map(Math.round);
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const o = (y * w + x) * 4; for (let c = 0; c < 3; c++) px[c].push(data[o + c]);
      }
      if (px[0].length < 20) return { rgb: [128, 128, 128], spread: 99 };
      const mid = px.map(a => median(a.slice()));
      return { rgb: mid, spread: Math.max(...px.map((a, c) => median(a.map(v => Math.abs(v - mid[c]))))) };
    });
  }

  const linear = v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; };
  // Where each colour lies from white, as [log red/green, log blue/green, log brightness].
  // Glare and haze pull a colour straight towards white, so distance along that line counts little.
  const TYPE = { W: [0, 0, 0], Y: [.2, -1.9, -.3], R: [2.1, 0, -1.7], O: [1.35, -1.45, -.95], G: [-1.8, -1, -1.4], B: [-.9, 1.35, -2.2] };
  const strength = (u, v, t) => t[0] ? Math.min(1.6, Math.max(.3, ((u * t[0] + v * t[1]) / .06 + .85 / .12) / ((t[0] ** 2 + t[1] ** 2) / .06 + 1 / .12))) : 0;
  const CAP = 9, cap = c => CAP * c / (c + CAP) * 1.6;
  const PERMS = (function all(a) { return a.length < 2 ? [a] : a.flatMap((x, i) => all([...a.slice(0, i), ...a.slice(i + 1)]).map(r => [x, ...r])); })([0, 1, 2, 3, 4, 5]);

  // shots = the two readSide() results. slots[turn][n] = model sticker for the n-th of the 54 samples,
  // for each of the 3 ways the second photo can be turned against the first.
  function readColours(shots, slots, usualScheme) {
    const all = shots.flat(), raw = all.map(s => s.rgb.map(linear)), weight = all.map(s => s.spread > 14 ? .35 : 1), side = n => n / 9 | 0;
    const bright = raw.map(l => Math.log(.3 * l[0] + .6 * l[1] + .1 * l[2] + .004)), prior = [...COLOURS].map(c => TYPE[c]);
    // light = [colour cast red, colour cast blue, brightness] of each of the six sides
    const feature = (n, o) => {
      const l = [raw[n][0] * Math.exp(-o[0]), raw[n][1], raw[n][2] * Math.exp(-o[1])], top = Math.max(...l, .002), [r, g, b] = l.map(v => v / top + .06);
      return [Math.log(r / g), Math.log(b / g), bright[n] - o[2]];
    };
    const costs = (light, kind) => raw.map((_, n) => {
      const v = feature(n, light[side(n)]);
      return kind.map(t => {
        const k = strength(v[0], v[1], t);
        return weight[n] * cap(((v[0] - k * t[0]) ** 2 + (v[1] - k * t[1]) ** 2) / .06 + (t[0] ? (k - .85) ** 2 / .12 : 0) + ((v[2] - t[2]) / .75) ** 2);
      });
    });
    // better light and better colour samples, given the current guess for every sticker
    const refine = (guess, light, kind, cost) => {
      const off = raw.map((_, n) => { const v = feature(n, light[side(n)]), t = kind[guess[n]], k = strength(v[0], v[1], t); return [v[0] - k * t[0], v[1] - k * t[1], v[2] - t[2]]; });
      const trust = raw.map((_, n) => weight[n] * (cost[n][guess[n]] < CAP * .75 ? 1 : .05));
      const mean = (keep, d) => { let s = 0, m = 0; off.forEach((o, n) => { if (keep(n)) { const w = trust[n] * (d < 2 && !guess[n] ? 4 : 1); s += w * o[d]; m += w; } }); return [s, m]; };
      const lit = light.map((o, f) => o.map((was, d) => {
        const near = mean(n => side(n) === f, d), wide = mean(n => (n / 27 | 0) === (f / 3 | 0), d), pull = d === 2 ? 1 : 4;
        return was + (near[0] + pull * wide[0] / (wide[1] + .5)) / (near[1] + pull);
      }));
      const tuned = kind.map((t, c) => t.map((v, d) => {
        if (!c) return v;
        let s = 0, m = 0; off.forEach((o, n) => { if (guess[n] === c) { s += trust[n] * o[d]; m += trust[n]; } });
        return prior[c][d] + (v - prior[c][d] + s / (m + .5)) * m / (m + 5);
      }));
      return [lit, tuned];
    };
    const argmin = a => a.indexOf(Math.min(...a));
    // several kinds of room light to start from, for each photo on its own
    const starts = [0, 1].map(shot => {
      const list = [];
      for (const r of [-.3, 0, .3, .65]) for (const b of [-1.1, -.7, -.3, .1, .4]) {
        let light = Array.from({ length: 6 }, (_, f) => [r, b, bright.slice(f * 9, f * 9 + 9).sort((p, q) => p - q)[7]]), cost, guess;
        for (let it = 0; it < 4; it++) { cost = costs(light, prior); guess = cost.map(argmin); if (it < 3) light = refine(guess, light, prior, cost)[0]; }
        const crowd = Array(6).fill(0);
        guess.slice(shot * 27, shot * 27 + 27).forEach(c => crowd[c]++);
        const [lr, lb] = light[shot * 3];
        const total = cost.slice(shot * 27, shot * 27 + 27).reduce((s, c) => s + Math.min(...c), 0) + crowd.reduce((s, c) => s + Math.max(0, c - 9) * 4, 0) + 3 * (lr * lr + lb * lb);
        list.push({ total, light: light.slice(shot * 3, shot * 3 + 3) });
      }
      list.sort((p, q) => p.total - q.total);
      return list.filter((s, i) => !list.slice(0, i).some(o => Math.abs(o.total - s.total) < .3)).slice(0, 3);
    });
    let best = null;
    for (const one of starts[0]) for (const two of starts[1]) {
      const light = [...one.light, ...two.light], cost = costs(light, prior), options = [];
      for (let turn = 0; turn < 3; turn++) for (const p of PERMS) {
        let c = 0; const centre = [];
        for (let f = 0; f < 6; f++) { c += cost[f * 9 + 4][p[f]] * 1.5; centre[slots[turn][f * 9 + 4] / 9 | 0] = p[f]; }
        options.push({ turn, centre, c: c + (usualScheme(centre) ? 0 : 14) });
      }
      options.sort((p, q) => p.c - q.c);
      for (const { turn, centre } of options.slice(0, 4)) {
        let l = light, kind = prior, k = cost, out;
        for (let it = 0; it < 4; it++) {
          const byModel = []; slots[turn].forEach((m, n) => { byModel[m] = k[n]; });
          out = decode(byModel, centre);
          if (it < 3) { [l, kind] = refine(slots[turn].map(m => out.colours[m]), l, kind, k); k = costs(l, kind); }
        }
        const total = out.cost + slots[turn].reduce((s, m, n) => s + (m % 9 === 4 ? k[n][out.colours[m]] * 1.5 : 0), 0) + (usualScheme(centre) ? 0 : 14);
        if (!best || total < best.total) best = { total, turn, colours: out.colours, cost: k };
      }
    }
    // stickers the photo itself did not settle: worth a second look
    const doubt = Array(54).fill(false);
    let odd = 0;
    slots[best.turn].forEach((m, n) => {
      const c = best.cost[n], got = c[best.colours[m]], rival = Math.min(...c.filter((_, i) => i !== best.colours[m]));
      doubt[m] = got > rival - .8 || got > CAP * .75;
      if (got > rival + 1) odd++;
    });
    return { colours: best.colours, doubt, turn: best.turn, odd, total: best.total };
  }

  // Photo one looks at the corner U R F, photo two at the opposite corner D B L (both clockwise).
  // Which side of photo two is which is unknown, so there are three ways to place it.
  const { NORMAL, INDEX, keyOf } = root.CubeModel, NEAR = [['U', 'R', 'F'], ['D', 'B', 'L']];
  const facesOf = (shot, turn) => NEAR[shot].map((_, k) => NEAR[shot][(k + (shot ? turn : 0)) % 3]);
  const SLOTS = [0, 1, 2].map(turn => [0, 1].flatMap(shot => {
    const normal = facesOf(shot, turn).map(f => NORMAL[f]), start = shot ? -1 : 1;
    return CELLS.map(({ k, i, j }) => INDEX[keyOf([0, 1, 2].map(d => start - i * normal[(k + 1) % 3][d] - j * normal[(k + 2) % 3][d]), normal[k])]);
  }));
  // The colour layout nearly every cube has: white opposite yellow, red opposite orange, green
  // opposite blue, and white, red, green clockwise around their shared corner.
  const [W, Y, R_, O, G, B_] = [0, 1, 2, 3, 4, 5], OPPOSITE = [Y, W, O, R_, B_, G];
  function usualScheme([u, r, f, d, l, b]) {
    if (OPPOSITE[u] !== d || OPPOSITE[r] !== l || OPPOSITE[f] !== b) return false;
    const pair = c => c >> 1, order = [u, r, f].map(pair), turns = (order[1] - order[0] + 3) % 3 === 1 ? 0 : 1, flips = [u, r, f].filter(c => c & 1).length;
    return (turns + flips) % 2 === 0;
  }
  const read = (one, two) => readColours([one, two], SLOTS, usualScheme);

  root.CubeVision = { read, facesOf, SLOTS, usualScheme, CELLS, VERTICES, findQuads, findCube, poseOf, readSide, readColours, sideMap, project };
})(typeof self !== 'undefined' ? self : globalThis);
