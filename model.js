// The cube as 54 stickers, in the order U R F D L B, each face row by row seen from outside.
// Works in the page, in a worker and in Node.
(function (root) {
  const FACES = 'URFDLB', COLOURS = 'WYROGB';
  const NORMAL = { U: [0, 1, 0], R: [1, 0, 0], F: [0, 0, 1], D: [0, -1, 0], L: [-1, 0, 0], B: [0, 0, -1] };
  const PLACE = {
    U: (r, c) => [c - 1, 1, r - 1], R: (r, c) => [1, 1 - r, 1 - c], F: (r, c) => [c - 1, 1 - r, 1],
    D: (r, c) => [c - 1, -1, 1 - r], L: (r, c) => [-1, 1 - r, c - 1], B: (r, c) => [1 - c, 1 - r, -1],
  };
  const STICKERS = [...FACES].flatMap(f => [...Array(9).keys()].map(i => ({ face: f, pos: PLACE[f](i / 3 | 0, i % 3), normal: NORMAL[f] })));
  const keyOf = (pos, normal) => pos.join() + '|' + normal.join();
  const INDEX = Object.fromEntries(STICKERS.map((s, i) => [keyOf(s.pos, s.normal), i]));

  const at = s => FACES.indexOf(s[0]) * 9 + +s[1] - 1;
  const CORNERS = ['U9R1F3', 'U7F1L3', 'U1L1B3', 'U3B1R3', 'D3F9R7', 'D1L9F7', 'D7B9L7', 'D9R9B7'].map(s => s.match(/../g).map(at));
  const EDGES = ['U6R2', 'U8F2', 'U4L2', 'U2B2', 'D6R8', 'D2F8', 'D4L8', 'D8B8', 'F6R4', 'F4L6', 'B6L4', 'B4R6'].map(s => s.match(/../g).map(at));
  const faceOf = i => i / 9 | 0;

  const bits = n => { let c = 0; while (n) { n &= n - 1; c++; } return c; };

  // Cheapest way to fill the slots with every piece once.
  // price[slot][piece*turns+turn]; returns, for each permutation parity, the cost and the choices.
  function fill(price, n, turns) {
    const size = 1 << n, width = turns * 2, best = new Float64Array(size * width).fill(Infinity), from = new Int16Array(size * width);
    best[0] = 0;
    for (let mask = 0; mask < size - 1; mask++) {
      const slot = bits(mask), row = price[slot];
      for (let state = 0; state < width; state++) {
        const cost = best[mask * width + state];
        if (cost === Infinity) continue;
        const twist = state >> 1, parity = state & 1;
        for (let p = 0; p < n; p++) {
          if (mask >> p & 1) continue;
          const next = (mask | 1 << p) * width, odd = parity ^ bits(mask >> p + 1) & 1;
          for (let t = 0; t < turns; t++) {
            const to = next + ((twist + t) % turns) * 2 + odd, sum = cost + row[p * turns + t];
            if (sum < best[to]) { best[to] = sum; from[to] = (p * turns + t) * width + state; }
          }
        }
      }
    }
    return [0, 1].map(parity => {
      const choice = [];
      let mask = size - 1, state = parity;
      if (best[mask * width + state] === Infinity) return { cost: Infinity, choice };
      for (let slot = n - 1; slot >= 0; slot--) {
        const f = from[mask * width + state], c = f / width | 0;
        choice[slot] = [c / turns | 0, c % turns];
        state = f % width; mask &= ~(1 << choice[slot][0]);
      }
      return { cost: best[(size - 1) * width + parity], choice };
    });
  }

  // cost[sticker][colour]; centre[face] = colour index. Finds the most likely cube that can
  // really be solved, so a hidden or badly lit sticker is worked out from all the others.
  function decode(cost, centre) {
    const price = (slots, turns) => slots.map(slot => slots.flatMap(piece => [...Array(turns).keys()].map(t =>
      piece.reduce((sum, facelet, n) => sum + cost[slot[(n + t) % turns]][centre[faceOf(facelet)]], 0))));
    const c = fill(price(CORNERS, 3), 8, 3), e = fill(price(EDGES, 2), 12, 2);
    const parity = c[0].cost + e[0].cost <= c[1].cost + e[1].cost ? 0 : 1, colours = [];
    for (let f = 0; f < 6; f++) colours[f * 9 + 4] = centre[f];
    for (const [slots, turns, choice] of [[CORNERS, 3, c[parity].choice], [EDGES, 2, e[parity].choice]])
      slots.forEach((slot, s) => slots[choice[s][0]].forEach((facelet, n) => { colours[slot[(n + choice[s][1]) % turns]] = centre[faceOf(facelet)]; }));
    return { colours, cost: c[parity].cost + e[parity].cost };
  }

  // Can this cube be solved? If not, say why and which stickers are to blame.
  function check(colours) {
    const count = Array(6).fill(0);
    colours.forEach(c => count[c]++);
    if (count.some(n => n !== 9)) return { ok: false, why: 'count', count, bad: [] };
    const face = {};
    for (let f = 0; f < 6; f++) face[colours[f * 9 + 4]] = f;
    const bad = [], sums = [], parity = [];
    for (const [slots, turns] of [[CORNERS, 3], [EDGES, 2]]) {
      const seen = {}, order = [];
      let sum = 0;
      slots.forEach((slot, s) => {
        const shown = slot.map(i => face[colours[i]]);
        let hit = null;
        slots.forEach((piece, p) => { for (let t = 0; t < turns; t++) if (piece.every((f, n) => faceOf(f) === shown[(n + t) % turns])) hit = [p, t]; });
        if (!hit) return bad.push(...slot);
        if (hit[0] in seen) bad.push(...slot, ...slots[seen[hit[0]]]);
        seen[hit[0]] = s; order[s] = hit[0]; sum += hit[1];
      });
      let inversions = 0;
      for (let i = 0; i < order.length; i++) for (let j = 0; j < i; j++) inversions += order[j] > order[i];
      sums.push(sum % turns); parity.push(inversions % 2);
    }
    if (bad.length) return { ok: false, why: 'pieces', count, bad: [...new Set(bad)] };
    if (sums[0] || sums[1] || parity[0] !== parity[1]) return { ok: false, why: 'twist', count, bad: [] };
    const letters = colours.map(c => FACES[face[c]]).join('');
    return { ok: true, count, bad: [], letters, solved: [...letters].every((l, i) => l === FACES[faceOf(i)]) };
  }

  // the 24 ways to turn the whole cube, each as "sticker i goes to place p[i]"
  const TURNS = [], seenTurns = new Set();
  (function add(m) {
    if (seenTurns.has(m.join())) return;
    seenTurns.add(m.join());
    const go = v => [0, 1, 2].map(r => m[r * 3] * v[0] + m[r * 3 + 1] * v[1] + m[r * 3 + 2] * v[2]);
    const after = a => add(Array.from({ length: 9 }, (_, i) => [0, 1, 2].reduce((s, k) => s + a[(i / 3 | 0) * 3 + k] * m[k * 3 + i % 3], 0)));
    TURNS.push(STICKERS.map(s => INDEX[keyOf(go(s.pos), go(s.normal))]));
    after([1, 0, 0, 0, 0, -1, 0, 1, 0]); after([0, 0, 1, 0, 1, 0, -1, 0, 0]);
  })([1, 0, 0, 0, 1, 0, 0, 0, 1]);

  root.CubeModel = { TURNS, FACES, COLOURS, STICKERS, INDEX, keyOf, NORMAL, decode, check };
})(typeof self !== 'undefined' ? self : globalThis);
