// The 3D cube: stickers, turning layers, the pink arrow, and marks on stickers.
const Scene3D = (() => {
  const { STICKERS, COLOURS } = CubeModel;
  const PAINT = { W: 0xffffff, Y: 0xffd800, R: 0xc4122f, O: 0xff7a00, G: 0x009b48, B: 0x0b4fc4 };
  // layer: axis, side, and the sign of a clockwise turn about that axis
  const LAYER = { R: ['x', 1, -1], L: ['x', -1, 1], U: ['y', 1, -1], D: ['y', -1, 1], F: ['z', 1, -1], B: ['z', -1, 1] };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const canvas = document.getElementById('cube');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(26, 1, 6, 80), VIEW = V(1, .92, 1.06).normalize();
  scene.add(new THREE.AmbientLight(0xffffff, .8));
  const lamp = new THREE.DirectionalLight(0xffffff, .32); lamp.position.set(3, 8, 5); scene.add(lamp);
  const root = new THREE.Group(); scene.add(root);

  function rounded(h, r) {
    const s = new THREE.Shape();
    s.moveTo(-h + r, -h); s.lineTo(h - r, -h); s.quadraticCurveTo(h, -h, h, -h + r); s.lineTo(h, h - r); s.quadraticCurveTo(h, h, h - r, h);
    s.lineTo(-h + r, h); s.quadraticCurveTo(-h, h, -h, h - r); s.lineTo(-h, -h + r); s.quadraticCurveTo(-h, -h, -h + r, -h);
    return s;
  }
  const HALF = .388;
  const bodyGeo = new THREE.ExtrudeGeometry(rounded(.43, .05), { depth: .86, bevelSize: .06, bevelThickness: .06, bevelSegments: 4, curveSegments: 5 });
  bodyGeo.translate(0, 0, -.43);
  const bodyMat = new THREE.MeshLambertMaterial({ color: 0x15171c }), stickerGeo = new THREE.ShapeGeometry(rounded(HALF, .1), 6);
  const paint = [...COLOURS].map(c => new THREE.MeshLambertMaterial({ color: PAINT[c] }));

  const cubies = [];
  for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) {
    const g = new THREE.Group(); g.position.set(x, y, z); g.add(new THREE.Mesh(bodyGeo, bodyMat)); root.add(g); cubies.push(g);
  }
  const plate = (geo, mat, lift) => { const m = new THREE.Mesh(geo, mat); m.position.z = lift; return m; };
  const badge = (text, disc, ink) => {
    const c = document.createElement('canvas'); c.width = c.height = 96;
    const x = c.getContext('2d'); x.fillStyle = '#15171c'; x.beginPath(); x.arc(48, 48, 46, 0, 7); x.fill();
    x.fillStyle = disc; x.beginPath(); x.arc(48, 48, 40, 0, 7); x.fill();
    x.fillStyle = ink; x.font = '900 60px Rubik, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 48, 52);
    return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true });
  };
  const badgeGeo = new THREE.PlaneGeometry(.4, .4), badges = { doubt: badge('?', '#fff', '#15171c'), bad: badge('!', '#D1263B', '#fff') };
  const ringShape = rounded(HALF + .06, .13); ringShape.holes.push(rounded(HALF - .05, .08));
  const ring = plate(new THREE.ShapeGeometry(ringShape, 6), new THREE.MeshBasicMaterial({ color: 0xff4fb0 }), .02);

  const stickers = STICKERS.map(({ pos, normal }, index) => {
    const cubie = cubies.find(q => q.position.equals(V(...pos))), n = V(...normal), holder = new THREE.Group();
    holder.quaternion.setFromUnitVectors(V(0, 0, 1), n); holder.position.copy(n).multiplyScalar(.499);
    const face = plate(stickerGeo, paint[0], 0), mark = plate(badgeGeo, badges.doubt, .012);
    face.userData.index = index; mark.visible = false; holder.add(face, mark); cubie.add(holder);
    return { holder, face, mark, n, cubie };
  });
  for (const g of cubies) g.userData.home = { p: g.position.clone(), q: g.quaternion.clone() };

  let colours = Array(54).fill(0), print = null; // print = { index, material }: the maker's print on the white centre
  function setColours(list, plain) {
    colours = list.slice();
    stickers.forEach((s, i) => { s.face.material = !plain && print && print.index === i && colours[i] === 0 ? print.material : paint[colours[i]]; });
  }
  function setPrint(index, picture) {
    print = null;
    if (picture) {
      const map = new THREE.CanvasTexture(picture);
      map.repeat.set(.5 / HALF, .5 / HALF); map.offset.set(.5, .5); map.anisotropy = 4;
      print = { index, material: new THREE.MeshLambertMaterial({ map }) };
    }
    setColours(colours);
  }
  function setMarks(kinds, chosen) {
    stickers.forEach((s, i) => { s.mark.visible = !!kinds[i]; if (kinds[i]) s.mark.material = badges[kinds[i]]; });
    if (ring.parent) ring.parent.remove(ring);
    if (chosen >= 0) stickers[chosen].holder.add(ring);
  }

  const AXIS = { x: V(1, 0, 0), y: V(0, 1, 0), z: V(0, 0, 1) };
  function turn(g, axis, angle) {
    g.position.applyAxisAngle(AXIS[axis], angle);
    g.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(AXIS[axis], angle));
  }
  const inLayer = m => cubies.filter(g => Math.round(g.position[m.axis]) === m.side);
  // Exact state after the given moves, always rebuilt from the start so nothing drifts.
  function pose(moves) {
    for (const g of cubies) { g.position.copy(g.userData.home.p); g.quaternion.copy(g.userData.home.q); }
    for (const m of moves) for (const g of inLayer(m)) { turn(g, m.axis, m.dir * Math.PI / 2); g.position.round(); }
  }
  // Read from the drawn cube itself: is every side one colour?
  function isSolved() {
    const seen = {};
    stickers.forEach((s, i) => {
      const k = s.n.clone().applyQuaternion(s.cubie.quaternion).round().toArray().map(v => v + 0).join();
      (seen[k] = seen[k] || new Set()).add(colours[i]);
    });
    return Object.values(seen).every(s => s.size === 1);
  }
  // Half turns become two quarter turns, so every click is the same size of move.
  const parse = text => text.split(' ').filter(Boolean).flatMap(m => {
    const [axis, side, cw] = LAYER[m[0]], one = { axis, side, dir: m[1] === "'" ? -cw : cw };
    return m[1] === '2' ? [one, one] : [one];
  });

  // The arrow lies along the turning layer, over the two sides of it that face the viewer.
  const arrowMats = [new THREE.MeshBasicMaterial({ color: 0x15171c, side: 2 }), new THREE.MeshBasicMaterial({ color: 0xff4fb0, side: 2 })];
  let arrow = null;
  function makeArrow({ axis, side, dir }) {
    // a turns towards b for a positive rotation about axis
    const [a, b] = { x: ['y', 'z'], y: ['z', 'x'], z: ['x', 'y'] }[axis], [from, to] = dir > 0 ? [a, b] : [b, a], group = new THREE.Group();
    [[.2, .42, 0, 1.5], [.12, .29, .085, 1.515]].forEach(([w, hw, inset, lift], k) => {
      const L = lift + .03, pt = (u, v, o) => { const p = V(0, 0, 0); p[from] = u; p[to] = v; p[axis] = side + o; return p.toArray(); };
      const start = -1.15 + inset, neck = -.42 + (k ? -.035 : 0), tip = -1.25 + (k ? .15 : 0), q = [];
      const quad = (p1, p2, ww) => { const A = pt(...p1, -ww), B = pt(...p1, ww), C = pt(...p2, ww), D = pt(...p2, -ww); q.push(...A, ...B, ...C, ...A, ...C, ...D); };
      quad([L, start], [L, L], w); // along the first side
      quad([L, L], [neck, L], w); // over the edge and along the second
      q.push(...pt(neck, L, -hw), ...pt(neck, L, hw), ...pt(tip, L, 0));
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(q, 3));
      group.add(new THREE.Mesh(geo, arrowMats[k]));
    });
    return group;
  }
  function showArrow(m) {
    if (arrow) { root.remove(arrow); arrow.children.forEach(c => c.geometry.dispose()); arrow = null; }
    if (m) { arrow = makeArrow(m); root.add(arrow); }
  }

  // room = how much of the shorter side the cube may use
  function size(w, h, room = 1) {
    if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h;
    const half = Math.tan(camera.fov * Math.PI / 360) * Math.min(1, camera.aspect);
    camera.position.copy(VIEW).multiplyScalar(2.95 / half / room); camera.lookAt(0, 0, 0); camera.updateProjectionMatrix();
  }
  const ray = new THREE.Raycaster();
  function pick(x, y) {
    const b = canvas.getBoundingClientRect();
    // a tap on the black gap counts for a sticker close by
    for (const [dx, dy] of [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8], [12, 12], [-12, 12], [12, -12], [-12, -12]]) {
      ray.setFromCamera({ x: (x + dx - b.left) / b.width * 2 - 1, y: 1 - (y + dy - b.top) / b.height * 2 }, camera);
      const hit = ray.intersectObjects(stickers.map(s => s.face))[0];
      if (hit) return hit.object.userData.index;
    }
    return -1;
  }
  const render = () => renderer.render(scene, camera);
  const picture = q => { root.quaternion.copy(q); render(); return canvas.toDataURL(); };
  return { V, VIEW, HALF, AXIS, canvas, camera, root, cubies, stickers, setColours, setPrint, setMarks, turn, inLayer, pose, isSolved, parse, showArrow, size, pick, render, picture };
})();
