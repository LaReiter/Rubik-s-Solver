{
const { FACES, COLOURS, NORMAL, TURNS, check } = CubeModel, { CELLS, sideMap, facesOf, poseOf } = CubeVision, D = Scene3D, V = D.V;
const $ = id => document.getElementById(id), NAMES = ['white', 'yellow', 'red', 'orange', 'green', 'blue'];
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, KEY = 'any-cube';
const say = t => { if ($('hint').textContent !== t) $('hint').textContent = t; };
const centreOf = face => FACES.indexOf(face) * 9 + 4;

// ---- slow work runs in two helpers, one for photos and one for the moves ----
function helper() {
  let worker = null, id = 0; const waiting = new Map();
  try {
    worker = new Worker('worker.js');
    worker.onmessage = ({ data }) => { const w = waiting.get(data.id); waiting.delete(data.id); data.error ? w[1](new Error(data.error)) : w[0](data.result); };
    worker.onerror = e => { for (const w of waiting.values()) w[1](new Error(e.message || 'helper stopped')); waiting.clear(); worker = null; };
  } catch { worker = null; }
  return (job, input) => new Promise((yes, no) => {
    if (!worker) return no(new Error('no helper'));
    waiting.set(++id, [yes, no]); worker.postMessage({ id, job, input });
  });
}
const eyes = helper(), brain = helper();
const script = src => new Promise((yes, no) => { const s = document.createElement('script'); s.src = src; s.onload = yes; s.onerror = no; document.head.append(s); });
// the same jobs on the page itself, for a browser that allows no helpers
const findCube = img => eyes('find', img).catch(() => CubeVision.findCube(img));
const readCube = (imgs, points) => eyes('read', { imgs, points }).catch(() => CubeVision.read(...imgs.map((im, i) => CubeVision.readSide(im, points[i]))));
let slowReady = null;
const solveCube = letters => brain('solve', letters).catch(async () => {
  slowReady = slowReady || script('cubejs.js').then(() => script('cubejs-solve.js')).then(() => Cube.initSolver());
  await slowReady; return Cube.fromString(letters).solve();
});
brain('warm').catch(() => {});

// ---- state ----
let phase = 'photos', side = 0, adjusting = 0, colours = null, doubt = [], chosen = -1, verdict = null, letters = '', moves = [], step = 0, suspicious = false, busy = 0, run = 0; // run changes on restart, so reading that is still under way is dropped
const photos = [null, null]; // { full: canvas, points: 7 corners in it, placed, faces, turned }
let base = new THREE.Quaternion(), tween = null, yaw = 0, pitch = 0, drag = null, free = false, at = 0, anim = null, spin = null, raf = 0;

// The how-to shows a solved cube: photo two then clearly has the other three colours.
const example = [0, 2, 4, 1, 3, 5].flatMap(k => Array(9).fill(k));

// ---- photos ----
const newCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.round(w), height: Math.round(h) });
function shrink(source, w, h, most) {
  const k = Math.min(1, most / Math.max(w, h)), c = newCanvas(w * k, h * k), x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high'; x.drawImage(source, 0, 0, c.width, c.height); return c;
}
const pixels = c => { const { data, width, height } = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height); return { data, width, height }; };
const scaled = (points, k) => points.map(p => p.map(v => v * k));
function guide(w, h) {
  const r = Math.min(w, h) * .3, e = [90, 210, 330].map(a => [Math.cos(a * Math.PI / 180) * r, Math.sin(a * Math.PI / 180) * r]), c = [w / 2, h / 2], add = (...v) => [0, 1].map(d => c[d] + v.reduce((s, q) => s + q[d], 0));
  return [c, add(e[0]), add(e[1]), add(e[2]), add(e[1], e[2]), add(e[0], e[2]), add(e[0], e[1])];
}
async function loadPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const full = shrink(img, img.naturalWidth, img.naturalHeight, 1600), small = shrink(full, full.width, full.height, 640), k = full.width / small.width;
    const hit = await findCube(pixels(small));
    return { full, points: hit ? scaled(hit.points, k) : guide(full.width, full.height), placed: !!hit };
  } finally { URL.revokeObjectURL(url); }
}
async function takeFiles(files, slot) {
  files = [...files].filter(f => f.type.startsWith('image/') || /\.(jpe?g|png|webp|hei[cf])$/i.test(f.name)).slice(0, 2);
  if (!files.length) return;
  const where = files.length === 2 ? [0, 1] : [slot];
  const mine = run; busy++; suspicious = false; show('photos'); say('Looking for the cube…');
  let failed = false;
  for (const [n, file] of files.entries()) {
    let photo = null;
    try { photo = await loadPhoto(file); } catch { failed = true; }
    if (mine !== run) return;
    if (photo) { photos[where[n]] = photo; colours = null; }
    drawSlots();
  }
  busy--;
  if (failed) { show('photos'); return say('That picture can’t be opened here. Try a JPEG or PNG'); }
  const lost = photos.findIndex(p => p && !p.placed);
  if (lost >= 0) return adjust(lost);
  if (photos[0] && photos[1]) readBoth(); else show('photos');
}
async function readBoth() {
  const mine = run; busy++; show('photos'); say('Reading the colors…');
  const small = photos.map(p => shrink(p.full, p.full.width, p.full.height, 640));
  const result = await readCube(small.map(pixels), photos.map((p, i) => scaled(p.points, small[i].width / p.full.width)));
  if (mine !== run) return;
  busy--;
  // Hold the cube the way it stands most upright in either photo: one corner edge pointing down.
  let best = -2, hold;
  photos.forEach((p, s) => [0, 1, 2].forEach(k => { const [dx, dy] = [0, 1].map(d => p.points[1 + k][d] - p.points[0][d]), v = dy / Math.hypot(dx, dy); if (v > best) { best = v; hold = [0, 1, 2].map(n => facesOf(s, result.turn)[(k + n) % 3]); } }));
  const turn = TURNS.find(t => ['U', 'R', 'F'].every((f, n) => t[centreOf(hold[n])] === centreOf(f)));
  colours = []; doubt = [];
  turn.forEach((to, i) => { colours[to] = result.colours[i]; doubt[to] = result.doubt[i]; });
  photos.forEach((p, s) => { p.faces = facesOf(s, result.turn).map(f => FACES[turn[centreOf(f)] / 9 | 0]); });
  suspicious = result.total > 190;
  D.setColours(colours); findPrint(); judge();
  // start on the side with the most question marks
  const unsure = photos.map(p => p.faces.reduce((n, f) => n + doubt.slice(centreOf(f) - 4, centreOf(f) + 5).filter(Boolean).length, 0));
  side = unsure[1] > unsure[0] ? 1 : 0;
  if (suspicious) { show('photos'); return; }
  show('check');
}
// The maker's print on the white centre, cut straight out of the photo, shows which way it faces.
function findPrint() {
  D.setPrint(-1, null);
  photos.forEach(p => p.faces.forEach((f, k) => {
    const index = centreOf(f);
    if (colours[index] !== 0) return;
    const N = 160, c = newCanvas(N, N), x = c.getContext('2d'), out = x.createImageData(N, N), src = pixels(p.full), map = sideMap(p.points, k), s = D.stickers[index];
    const near = V(0, 0, 0), axis = p.faces.map(q => V(...NORMAL[q]).negate()); axis.forEach(a => near.addScaledVector(a, -1.5));
    const centre = V(...NORMAL[f]).multiplyScalar(1.5).sub(near), lum = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const q = V((i / N - .5) * 2 * D.HALF, (.5 - j / N) * 2 * D.HALF, 0).applyQuaternion(s.holder.quaternion).add(centre);
      const [px, py] = map(q.dot(axis[(k + 1) % 3]) / 3, q.dot(axis[(k + 2) % 3]) / 3).map(Math.round), o = (Math.min(src.height - 1, Math.max(0, py)) * src.width + Math.min(src.width - 1, Math.max(0, px))) * 4;
      for (let d = 0; d < 3; d++) out.data[(j * N + i) * 4 + d] = src.data[o + d];
      out.data[(j * N + i) * 4 + 3] = 255; lum.push(src.data[o] + src.data[o + 1] + src.data[o + 2]);
    }
    // paper white = a bright pixel; clean everything near it to plain white
    const order = [...lum.keys()].sort((a, b) => lum[a] - lum[b]), ref = order[Math.floor(order.length * .8)] * 4, white = [0, 1, 2].map(d => Math.max(40, out.data[ref + d]));
    let ink = 0; const inside = n => { const i = n % N / N, j = (n / N | 0) / N; return i > .14 && i < .86 && j > .14 && j < .86; };
    for (let n = 0; n < N * N; n++) {
      const rgb = [0, 1, 2].map(d => Math.min(1.05, out.data[n * 4 + d] / white[d])), low = Math.min(...rgb);
      const plain = low > .8 || !inside(n);
      if (!plain) ink++;
      for (let d = 0; d < 3; d++) out.data[n * 4 + d] = plain ? 255 : 255 * Math.min(1, rgb[d]);
    }
    ink /= N * N * .52;
    if (ink < .03 || ink > .6) return;
    x.putImageData(out, 0, 0); p.print = { index, url: c.toDataURL() }; D.setPrint(index, c);
  }));
}

// ---- the two photo tiles ----
$('slots').innerHTML = [0, 1].map(i => `<button class="slot" id="slot${i}"><img alt=""><canvas width="224" height="224"></canvas><b>${i + 1}</b><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>`).join('');
function bounds(points, margin) {
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0, m = Math.max(w, h) * margin;
  return [x0 - m, y0 - m, w + 2 * m, h + 2 * m];
}
const EDGES = [[0, 1], [0, 2], [0, 3], [2, 4], [4, 3], [3, 5], [5, 1], [1, 6], [6, 2]];
function drawSlots() {
  photos.forEach((p, i) => {
    const b = $('slot' + i), c = b.querySelector('canvas'), x = c.getContext('2d');
    x.clearRect(0, 0, 224, 224); b.classList.toggle('full', !!p); b.classList.toggle('due', !!p && !p.placed);
    b.querySelector('svg').innerHTML = p ? p.placed ? '<path d="m5 13 4 4L19 7"/>' : '<path d="M12 5v8m0 5v.5"/>' : '<path d="M12 5v14M5 12h14"/>';
    b.setAttribute('aria-label', p ? `Photo ${i + 1}: adjust` : `Add photo ${i + 1}, ${i ? 'the opposite corner' : 'any corner'}`);
    if (!p) return;
    const [x0, y0, w, h] = bounds(p.points, .08), s = Math.max(w, h), k = 224 / s, ox = x0 - (s - w) / 2, oy = y0 - (s - h) / 2;
    x.imageSmoothingQuality = 'high'; x.drawImage(p.full, -ox * k, -oy * k, p.full.width * k, p.full.height * k);
    x.strokeStyle = '#ff4fb0'; x.lineWidth = 5; x.lineCap = 'round'; x.beginPath();
    for (const [a, e] of EDGES) { x.moveTo((p.points[a][0] - ox) * k, (p.points[a][1] - oy) * k); x.lineTo((p.points[e][0] - ox) * k, (p.points[e][1] - oy) * k); }
    x.stroke();
  });
}
let slotFor = 0;
const ask = i => { slotFor = i; $('file').value = ''; $('file').click(); };
[0, 1].forEach(i => $('slot' + i).addEventListener('click', () => { if (!busy) photos[i] ? adjust(i) : ask(i); }));
$('swap').addEventListener('click', () => ask(adjusting));
$('file').addEventListener('change', e => { takeFiles(e.target.files, slotFor); e.target.value = ''; }); // emptied, so the same photo can be chosen again
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); if (!busy) takeFiles(e.dataTransfer.files, photos[0] ? 1 : 0); });

// ---- the photo on the big stage, with corners to drag ----
let frame = null; // how the photo is laid out: scale and offset
function drawPhoto() {
  const p = photos[adjusting], W = $('photo').clientWidth, H = $('photo').clientHeight;
  if (!p || !W || !H || phase !== 'adjust') return;
  const c = $('pic'), dpr = Math.min(devicePixelRatio, 2), x = c.getContext('2d'), [x0, y0, w, h] = p.placed ? bounds(p.points, .2) : [0, 0, p.full.width, p.full.height];
  const k = Math.min(W / w, H / h);
  frame = { k, x: W / 2 - (x0 + w / 2) * k, y: H / 2 - (y0 + h / 2) * k };
  c.width = W * dpr; c.height = H * dpr; x.scale(dpr, dpr); x.imageSmoothingQuality = 'high';
  x.drawImage(p.full, frame.x, frame.y, p.full.width * k, p.full.height * k);
  drawHandles();
}
function drawHandles() {
  const svg = $('handles');
  if (phase !== 'adjust' || !frame) return;
  const p = photos[adjusting], to = ([x, y]) => [(x * frame.k + frame.x).toFixed(1), (y * frame.k + frame.y).toFixed(1)], line = (a, b) => `M${to(a)}L${to(b)}`;
  let thin = '';
  for (let k = 0; k < 3; k++) { const m = sideMap(p.points, k); for (const t of [1 / 3, 2 / 3]) thin += line(m(t, 0), m(t, 1)) + line(m(0, t), m(1, t)); }
  svg.innerHTML = `<path style="stroke-width:1.5" d="${thin}"/><path d="${EDGES.map(([a, b]) => line(p.points[a], p.points[b])).join('')}"/>` + p.points.map(q => { const [x, y] = to(q); return `<circle cx="${x}" cy="${y}" r="11"/>`; }).join('');
}
function adjust(i) { adjusting = i; show('adjust'); }
let hold = null;
// back to the view this page started with
$('reset').addEventListener('click', () => { free = false; refresh(); });
$('handles').addEventListener('pointerdown', e => {
  const b = $('handles').getBoundingClientRect(), x = (e.clientX - b.left - frame.x) / frame.k, y = (e.clientY - b.top - frame.y) / frame.k, p = photos[adjusting].points;
  const d = p.map(q => Math.hypot(q[0] - x, q[1] - y) * frame.k), n = d.indexOf(Math.min(...d));
  if (hold || d[n] > 70) return;
  hold = { id: e.pointerId, n, dx: p[n][0] - x, dy: p[n][1] - y, b }; $('handles').setPointerCapture(e.pointerId);
});
$('handles').addEventListener('pointermove', e => {
  if (!hold || hold.id !== e.pointerId) return;
  const p = photos[adjusting], lim = (v, m) => Math.min(m, Math.max(0, v));
  p.points[hold.n] = [lim((e.clientX - hold.b.left - frame.x) / frame.k + hold.dx, p.full.width), lim((e.clientY - hold.b.top - frame.y) / frame.k + hold.dy, p.full.height)];
  p.moved = true; drawHandles();
});
for (const type of ['pointerup', 'pointercancel']) $('handles').addEventListener(type, () => { hold = null; });

// ---- checking and recolouring ----
$('palette').innerHTML = NAMES.map((n, i) => `<button class="${COLOURS[i]}" data-c="${i}" aria-label="${n}"></button>`).join('');
$('palette').addEventListener('click', e => { const b = e.target.closest('button'); if (b && chosen >= 0) recolour(+b.dataset.c, !e.detail); });
function recolour(c, byKeyboard) {
  const was = colours[chosen];
  if (chosen % 9 === 4 && c !== was) { // two centres can't match, so they trade places
    const twin = [0, 1, 2, 3, 4, 5].map(f => f * 9 + 4).find(i => colours[i] === c); if (twin >= 0) { colours[twin] = was; doubt[twin] = false; }
  }
  colours[chosen] = c; doubt[chosen] = false; const done = chosen; chosen = -1;
  D.setColours(colours); judge(); refresh();
  if (byKeyboard) $('stickers').querySelector(`[data-i="${done}"]`)?.focus({ preventScroll: true });
}
function choose(i) { chosen = i === chosen ? -1 : i; refresh(); }
function judge() {
  verdict = check(colours);
  if (verdict.ok && verdict.letters !== letters) { letters = verdict.letters; moves = []; step = at = 0; solution(letters).catch(() => {}); }
  if (!verdict.ok) { letters = ''; moves = []; step = at = 0; }
}
const solved = new Map();
function solution(l) {
  if (!solved.has(l)) solved.set(l, l === [...FACES].map(f => f.repeat(9)).join('') ? Promise.resolve('') : solveCube(l));
  solved.get(l).catch(() => solved.delete(l));
  return solved.get(l);
}
// stickers on the sides that face you right now, however the cube has been turned
const facing = f => V(...NORMAL[f]).applyQuaternion(tween ? tween.to : base).dot(D.VIEW) > .12;
const visible = () => new Set([...FACES].filter(facing).flatMap(f => [...Array(9).keys()].map(i => FACES.indexOf(f) * 9 + i)));
function checkHint() {
  const here = visible(), v = verdict;
  if (v.why === 'count') {
    const off = v.count.map((n, i) => n === 9 ? '' : `${n} ${NAMES[i]}`).filter(Boolean);
    return `Each color needs 9 stickers, but there are ${off.length > 1 ? off.slice(0, -1).join(', ') + ' and ' + off[off.length - 1] : off[0]}`;
  }
  if (v.why === 'pieces') return v.bad.some(i => here.has(i)) ? 'No real cube has the pieces marked !' : 'No real cube has the pieces marked !. Turn the cube to find them';
  if (v.why === 'twist') return 'Turning can’t solve this cube. Check the colors again, or a piece may be twisted';
  return 'Inspect and verify or change sticker colors.' + (doubt.some(Boolean) ? ' Question marks were hard to identify.' : '');
}

// ---- moving between steps ----
function show(p) {
  phase = p; document.body.dataset.phase = p;
  if (p !== 'check') chosen = -1;
  $('fly').hidden = true; free = false;
  if (p === 'photos') { finish(); D.showArrow(null); D.pose([]); D.setMarks([], -1); D.setColours(example, true); } else if (colours) D.setColours(colours);
  refresh(); layout(); save();
}
function refresh() {
  const both = photos[0]?.placed && photos[1]?.placed;
  $('slots').hidden = phase !== 'photos'; $('palette').hidden = $('reset').hidden = phase !== 'check'; $('swap').hidden = phase !== 'adjust'; $('dots').hidden = phase !== 'solve';
  $('phone').hidden = $('flash').hidden = phase !== 'photos'; $('again').hidden = !busy && !photos[0] && !photos[1]; $('stickers').hidden = phase !== 'check';
  let back = true, on = true;
  if (phase === 'photos') {
    back = false; on = !!both && !busy; drawSlots();
    if (!busy) say(suspicious ? 'These don’t look like opposite corners. Try one photo again' : both ? 'Both photos are ready' : photos[0] || photos[1] ? 'Now turn the cube over and take the opposite corner' : 'Take two photos, from opposite corners');
  } else if (phase === 'adjust') {
    say(photos[adjusting].placed ? 'Drag the dots if they are not on the corners of the cube' : 'Can’t spot the cube. Drag the dots onto its corners');
  } else if (phase === 'check') {
    on = verdict.ok; if (!free) aimAt(photoTurn(side)); say(checkHint());
    const marks = colours.map((_, i) => verdict.bad.includes(i) ? 'bad' : doubt[i] ? 'doubt' : '');
    D.setMarks(marks, chosen);
    $('palette').toggleAttribute('data-off', chosen < 0);
    [...$('palette').children].forEach((b, i) => { b.setAttribute('aria-pressed', chosen >= 0 && colours[chosen] === i); b.textContent = verdict.count[i] === 9 ? '' : verdict.count[i]; b.setAttribute('aria-disabled', chosen < 0); });
    listStickers();
  } else {
    D.setMarks([], -1); aimAt(new THREE.Quaternion());
    $('dots').innerHTML = moves.map((_, i) => `<i class="${i < step ? 'on' : ''}"></i>`).join('');
    on = step < moves.length;
  }
  $('prev').setAttribute('aria-disabled', !back); $('next').setAttribute('aria-disabled', !on);
  $('prev').setAttribute('aria-label', phase === 'solve' && step ? 'Previous move' : 'Back'); $('next').setAttribute('aria-label', phase === 'solve' ? 'Next move' : 'Next');
  wake();
}
function listStickers() {
  const box = $('stickers'), list = [...FACES].flatMap(f => [...Array(9).keys()].map(i => FACES.indexOf(f) * 9 + i));
  if (!box.children.length) { box.innerHTML = list.map(i => `<button data-i="${i}"></button>`).join(''); }
  for (const b of box.children) { const i = +b.dataset.i, f = i / 9 | 0; b.textContent = `${NAMES[colours[f * 9 + 4]]} side, row ${(i % 9 / 3 | 0) + 1}, column ${i % 3 + 1}: ${NAMES[colours[i]]}${doubt[i] ? ', unsure' : ''}`; }
}
$('stickers').addEventListener('focusin', e => { const i = +e.target.dataset.i; if (e.target.dataset.i && chosen !== i) { if (!visible().has(i)) { free = true; aimAt(photoTurn(photos.findIndex(p => p.faces.includes(FACES[i / 9 | 0])))); } choose(i); } });
$('stickers').addEventListener('click', () => $('palette').children[Math.max(0, colours[chosen] ?? 0)].focus());

async function startSolve() {
  const l = letters; show('solve'); D.pose([]); D.showArrow(null);
  if (!moves.length && !verdict.solved) {
    say('Working out the moves…');
    try { moves = D.parse(await solution(l)); } catch { if (phase === 'solve') say('The moves could not be worked out. Go back and try again'); return; }
    if (phase !== 'solve' || l !== letters) return;
  }
  settle(); refresh(); save();
}
function onward() {
  if ($('next').getAttribute('aria-disabled') === 'true') return;
  if (phase === 'photos') { if (colours && !photos.some(p => p.moved)) { suspicious = false; show('check'); } else readBoth(); }
  else if (phase === 'adjust') {
    const p = photos[adjusting], changed = p.moved || !p.placed; p.placed = true;
    if (changed) colours = null; p.moved = false;
    const lost = photos.findIndex(q => q && !q.placed);
    if (lost >= 0) adjust(lost); else if (photos[0] && photos[1]) colours ? show('photos') : readBoth(); else show('photos');
  } else if (phase === 'check') startSolve();
  else move(1);
}
function backward() {
  if ($('prev').getAttribute('aria-disabled') === 'true') return;
  if (phase === 'adjust') { if (!photos[adjusting].placed) photos[adjusting] = null; else if (photos[adjusting].moved) { photos[adjusting].moved = false; colours = null; } show('photos'); }
  else if (phase === 'check') show('photos');
  else if (step > 0) move(-1);
  else { finish(); D.showArrow(null); show('check'); }
}
function restart() {
  run++; busy = 0; hold = null;
  photos[0] = photos[1] = colours = null; doubt = []; letters = ''; moves = []; step = at = side = 0; chosen = -1; suspicious = false; finish();
  D.setPrint(-1, null); D.showArrow(null); D.pose([]); demoStart = 0; show('photos');
}
$('next').addEventListener('click', onward); $('prev').addEventListener('click', backward); $('again').addEventListener('click', restart);
addEventListener('keydown', e => { if (e.key === 'ArrowRight') onward(); else if (e.key === 'ArrowLeft') backward(); else if (e.key === 'Escape' && chosen >= 0) { chosen = -1; refresh(); } else return; e.preventDefault(); });

// ---- the moves ----
const finish = () => { anim = null; spin = null; };
function move(d) {
  const to = Math.min(moves.length, Math.max(0, step + d)); if (to === step) return;
  step = to; spin = null; refresh();
}
function settle() {
  D.pose(moves.slice(0, at)); D.showArrow(moves[at]);
  const m = moves[at], done = !m && D.isSolved();
  say(done ? 'Solved!' : at === 0 ? 'Hold your cube like this, then follow the arrow' : m ? `${at} of ${moves.length}` : '');
  save(); return done;
}

// ---- drawing loop ----
const ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
const tiltAxis = V(0, 1, 0).cross(D.VIEW).normalize(), up = D.VIEW.clone().cross(tiltAxis).normalize(), over = new THREE.Quaternion().setFromAxisAngle(tiltAxis, Math.PI);
function aimAt(q) { if (tween ? tween.to.angleTo(q) < 1e-3 : base.angleTo(q) < 1e-3) return; if (calm) { base.copy(q); tween = null; } else tween = { from: base.clone(), to: q.clone(), t0: 0 }; wake(); }
// The drawn cube takes the pose it has in the photo, eased a little towards straight-on so every sticker is easy to tap.
function photoTurn(s) {
  const p = photos[s];
  if (!p.turned || p.turned.key !== p.points.join() + p.faces) {
    const { R } = poseOf(p.points, p.full.width, p.full.height), m = Array(9).fill(0), near = V(0, 0, 0);
    p.faces.forEach((f, k) => { const n = NORMAL[f]; near.add(V(...n)); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) m[r * 3 + c] += (r ? -1 : 1) * R[r * 3 + k] * -n[c]; });
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1));
    const ideal = new THREE.Quaternion().setFromUnitVectors(near.normalize().applyQuaternion(q), V(0, 0, 1));
    p.turned = { key: p.points.join() + p.faces, q: new THREE.Quaternion().slerp(ideal, .6).multiply(q) };
  }
  return D.camera.quaternion.clone().multiply(p.turned.q);
}
let demoStart = 0, demoBeat = -1;
// photo, turn over, photo, turn back
function demo(now) {
  if (photos[0]?.placed && photos[1]?.placed) { base.identity(); tween = null; demoStart = 0; return; }
  if (!demoStart) { demoStart = now; demoBeat = -1; }
  const t = (now - demoStart) % 6800, k = t < 1900 ? 0 : t < 3100 ? ease((t - 1900) / 1200) : t < 5400 ? 1 : t < 6600 ? 1 + ease((t - 5400) / 1200) : 2, beat = t < 900 ? 0 : t < 4000 ? 1 : 2;
  base.setFromAxisAngle(tiltAxis, Math.PI * (calm ? Math.round(k) : k)); tween = null;
  if (beat !== demoBeat) { if (beat && demoBeat >= 0) snap(beat - 1); demoBeat = beat; }
}
function snap(i) {
  $('phone').classList.add('snap'); setTimeout(() => $('phone').classList.remove('snap'), 260);
  if (calm || !$('flash').animate) return;
  $('flash').animate([{ opacity: .95 }, { opacity: 0 }], { duration: 420, easing: 'ease-out' });
  if (photos[i]) return;
  const a = $('phone').getBoundingClientRect(), b = $('slot' + i).getBoundingClientRect(), f = $('fly'), s = Math.min(a.width, a.height) * .95;
  f.src = ghosts[i]; f.hidden = false; f.style.width = f.style.height = s + 'px';
  const from = `translate(${a.left + (a.width - s) / 2}px,${a.top + (a.height - s) / 2}px)`, to = `translate(${b.left + (b.width - s) / 2}px,${b.top + (b.height - s) / 2}px) scale(${b.width / s})`;
  f.animate([{ transform: from, opacity: .9 }, { transform: to, opacity: .9, offset: .85 }, { transform: to, opacity: 0 }], { duration: 750, easing: 'ease-in-out' }).onfinish = () => { f.hidden = true; };
}
function wake() { if (!raf) raf = requestAnimationFrame(tick); }
function tick(now) {
  raf = 0; let more = false;
  if (phase === 'adjust') return;
  if (phase === 'photos') { demo(now); more = !!demoStart; }
  if (tween) { tween.t0 = tween.t0 || now; const t = Math.min(1, (now - tween.t0) / 800); base.copy(tween.from).slerp(tween.to, ease(t)); if (t === 1) tween = null; else more = true; }
  if (phase === 'solve') {
    if (!anim && at !== step) {
      const fwd = step > at, m = moves[fwd ? at : at - 1]; D.pose(moves.slice(0, at)); D.showArrow(null);
      anim = { m, fwd, t0: now, ms: Math.abs(step - at) > 1 ? 220 : 750, parts: D.inLayer(m).map(g => ({ g, p: g.position.clone(), q: g.quaternion.clone() })) };
    }
    if (anim) {
      more = true;
      const t = Math.min(1, (now - anim.t0) / anim.ms), angle = ease(t) * Math.PI / 2 * anim.m.dir * (anim.fwd ? 1 : -1);
      for (const { g, p, q } of anim.parts) { g.position.copy(p); g.quaternion.copy(q); D.turn(g, anim.m.axis, angle); }
      if (t === 1) { at += anim.fwd ? 1 : -1; const fwd = anim.fwd; anim = null; if (settle() && fwd && !calm) spin = now; }
    }
    if (at !== step) more = true;
  }
  let extra = 0;
  if (spin !== null) { const t = Math.min(1, (now - spin) / 1600); extra = ease(t) * Math.PI * 2; if (t === 1) { spin = null; extra = 0; } else more = true; }
  if (!drag && (yaw || pitch)) { // let go: swing back to the holding position
    yaw *= calm ? 0 : .86; pitch *= calm ? 0 : .86; if (Math.abs(yaw) + Math.abs(pitch) < .002) yaw = pitch = 0; more = true;
  }
  D.root.quaternion.setFromAxisAngle(tiltAxis, pitch).multiply(new THREE.Quaternion().setFromAxisAngle(D.AXIS.y, yaw + extra)).multiply(base);
  D.render(); if (more) wake();
}
const c = D.canvas;
c.addEventListener('pointerdown', e => { if (drag || phase === 'photos') return; drag = { id: e.pointerId, x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, yaw, pitch, far: false }; c.setPointerCapture(e.pointerId); c.style.cursor = 'grabbing'; });
c.addEventListener('pointermove', e => {
  if (!drag || drag.id !== e.pointerId) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.hypot(dx, dy) > 7) drag.far = true; if (!drag.far) return;
  if (phase === 'check') { // looking around: turn freely, and stay there when let go
    free = true; tween = null;
    base.premultiply(new THREE.Quaternion().setFromAxisAngle(up, (e.clientX - drag.lx) * .01)).premultiply(new THREE.Quaternion().setFromAxisAngle(tiltAxis, (e.clientY - drag.ly) * .01)).normalize();
    drag.lx = e.clientX; drag.ly = e.clientY; return wake();
  }
  yaw = drag.yaw + dx * .01; pitch = Math.max(-2, Math.min(2, drag.pitch + dy * .01)); wake();
});
for (const type of ['pointerup', 'pointercancel']) c.addEventListener(type, e => {
  if (!drag || drag.id !== e.pointerId) return;
  const tap = !drag.far && type === 'pointerup'; drag = null; c.style.cursor = ''; yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  if (tap && phase === 'check') { const i = D.pick(e.clientX, e.clientY); if (i >= 0) choose(i); else if (chosen >= 0) choose(chosen); } else if (phase === 'check') refresh();
  wake();
});
function layout() {
  const w = $('view').clientWidth, h = $('view').clientHeight, phone = $('phone').clientWidth;
  if (w && h) D.size(w, h, phase === 'photos' && phone ? phone / Math.min(w, h) * .92 : phase === 'check' ? 1.08 : 1);
  if (phase === 'check' && colours && !free) aimAt(photoTurn(side));
  drawPhoto(); wake();
}
const watch = new ResizeObserver(layout); watch.observe($('view')); watch.observe($('photo'));

// ---- remember where you were, in this browser tab only ----
function pack() {
  return { phase: phase === 'adjust' ? 'photos' : phase, side, colours, doubt, step, moves, letters, photos: photos.map(p => {
    if (!p?.placed) return null;
    if (!p.saved || p.saved.key !== p.points.join()) {
      const [x, y, w, h] = bounds(p.points, .3), k = Math.min(1, 800 / Math.max(w, h)), q = newCanvas(w * k, h * k); q.getContext('2d').drawImage(p.full, -x * k, -y * k, p.full.width * k, p.full.height * k);
      p.saved = { key: p.points.join(), url: q.toDataURL('image/jpeg', .82), points: p.points.map(([a, b]) => [(a - x) * k, (b - y) * k]) };
    }
    return { url: p.saved.url, points: p.saved.points, faces: p.faces, print: p.print };
  }) };
}
function save() { try { sessionStorage.setItem(KEY, JSON.stringify(pack())); } catch {} }
async function unpack(s) {
  const open = async url => { const i = new Image(); i.src = url; await i.decode(); return i; };
  if (!s?.photos?.some(Boolean) || s.phase === 'solve' && s.step === s.moves.length) return;
  for (const [i, p] of s.photos.entries()) if (p) {
    const img = await open(p.url), full = newCanvas(img.naturalWidth, img.naturalHeight); full.getContext('2d').drawImage(img, 0, 0);
    photos[i] = { full, points: p.points, faces: p.faces, print: p.print, placed: true };
  }
  if (s.colours && photos[0] && photos[1]) {
    colours = s.colours; doubt = s.doubt; D.setColours(colours); judge();
    for (const p of photos) if (p.print) { const img = await open(p.print.url), q = newCanvas(img.naturalWidth, img.naturalHeight); q.getContext('2d').drawImage(img, 0, 0); D.setPrint(p.print.index, q); }
    side = s.side;
    if (s.phase === 'solve' && verdict.ok && s.letters === letters) { moves = s.moves; step = at = s.step; show('solve'); settle(); return; }
    show(s.phase === 'solve' ? 'check' : s.phase);
  } else show('photos');
}

// ---- begin ----
D.setColours(example); D.size(240, 240);
const ghosts = [D.picture(new THREE.Quaternion()), D.picture(over)];
[0, 1].forEach(i => { $('slot' + i).querySelector('img').src = ghosts[i]; });
window.claude?.hot?.snapshot?.(pack);
const boot = async d => {
  let s = d?.photos ? d : null; if (!s) try { s = JSON.parse(sessionStorage.getItem(KEY)); } catch {}
  refresh(); layout(); try { await unpack(s); } catch {}
};
const hot = window.claude?.hot; hot?.ready ? hot.ready(boot) : boot(hot?.data);
}
