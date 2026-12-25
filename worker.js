// Runs the slow work away from the page: reading photos, and working out the moves.
importScripts('model.js');
let loaded = {}, ready = false;
const need = (...files) => files.forEach(f => { if (!loaded[f]) { importScripts(f); loaded[f] = true; } });
const jobs = {
  find(img) { need('vision.js'); return CubeVision.findCube(img); },
  read({ imgs, points }) { need('vision.js'); return CubeVision.read(...imgs.map((im, i) => CubeVision.readSide(im, points[i]))); },
  warm() { need('cubejs.js', 'cubejs-solve.js'); if (!ready) { Cube.initSolver(); ready = true; } return true; },
  solve(letters) {
    jobs.warm();
    const quarters = s => s.split(' ').reduce((n, m) => n + (m[1] === '2' ? 2 : 1), 0);
    const one = Cube.fromString(letters).solve().trim();
    // solving the mirror problem and reading it backwards often gives fewer quarter turns
    const two = Cube.inverse(new Cube().move(one).solve().trim());
    return quarters(two) < quarters(one) ? two : one;
  },
};
onmessage = ({ data: { id, job, input } }) => {
  try { postMessage({ id, result: jobs[job](input) }); } catch (e) { postMessage({ id, error: String(e) }); }
};
