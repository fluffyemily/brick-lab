import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { COLORS, colorHex } from './palette.js';
import { SHAPES, sizeLabel, shapeIcon, sizeIcon } from './shapes.js';
import { makeGeometries, makeArch, PH } from './geometry.js';

const MAX_PLATES = 60;     // 20 bricks tall
const GAP = 0.07;          // small seam so blocks look like separate bricks
const VGAP = 0.06;
const BASE_GREEN = '#4B9F4A';
const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const key = (x, y, z) => `${x},${y},${z}`;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Footprint on the baseplate after rotation.
export function footprint(b) {
  return b.rot % 2 ? { W: b.d, D: b.w } : { W: b.w, D: b.d };
}
export function* cellsOf(b) {
  const { W, D } = footprint(b);
  for (let i = 0; i < W; i++) for (let j = 0; j < D; j++) for (let k = 0; k < b.h; k++)
    yield [b.x + i, b.y + k, b.z + j];
}

export class Studio {
  constructor(root, design, { onSave, onHome }) {
    this.root = root;
    this.design = design;
    this.onSave = onSave;
    this.onHome = onHome;
    this.blocks = (design.blocks || []).map(b => ({ ...b }));
    this.nextId = this.blocks.reduce((m, b) => Math.max(m, b.id), 0) + 1;
    this.undoStack = [];
    this.redoStack = [];
    this.mode = 'build';
    this.shape = 'brick';
    this.sizeByShape = {};
    this.rot = 0;
    this.color = 'red';
    this.pointers = new Map();
    this.floatingCount = 0;

    this.buildDom();
    this.initThree();
    this.rebuild(false);
    this.updateUi();
    this.loop();
  }

  // ---------------------------------------------------------------- DOM
  buildDom() {
    this.root.innerHTML = `
      <div class="studio mode-build">
        <header class="topbar">
          <button class="tb-btn" data-act="home" aria-label="Home"><span class="ic">🏠</span><span>Home</span></button>
          <button class="title" data-act="rename"><span class="name"></span><span class="pen">✏️</span></button>
          <div class="modes">
            <button data-mode="build"><span class="ic">🧱</span><span>Build</span></button>
            <button data-mode="remove"><span class="ic">✋</span><span>Remove</span></button>
            <button data-mode="paint"><span class="ic">🖌️</span><span>Paint</span></button>
          </div>
          <div class="history">
            <button class="tb-btn" data-act="undo"><span class="ic">↩️</span><span>Undo</span></button>
            <button class="tb-btn" data-act="redo"><span class="ic">↪️</span><span>Redo</span></button>
          </div>
        </header>
        <div class="viewport">
          <canvas></canvas>
          <aside class="shapes">
            ${Object.entries(SHAPES).map(([k, s]) => `
              <button class="tool" data-shape="${k}"><span class="ico"></span><span class="lbl">${s.label}</span></button>`).join('')}
          </aside>
          <aside class="cam">
            <button data-cam="up" class="c-up" aria-label="Look from above">▲</button>
            <button data-cam="left" class="c-left" aria-label="Turn left">◀</button>
            <button data-cam="reset" class="c-mid" aria-label="Reset view">🎯</button>
            <button data-cam="right" class="c-right" aria-label="Turn right">▶</button>
            <button data-cam="down" class="c-down" aria-label="Look from the side">▼</button>
            <button data-cam="in" class="c-in" aria-label="Zoom in">＋</button>
            <button data-cam="out" class="c-out" aria-label="Zoom out">－</button>
          </aside>
          <div class="toast" role="status"></div>
        </div>
        <footer class="bottombar">
          <div class="sizes">
            <div class="size-list"></div>
            <button class="rotate" data-act="rotate"><span class="ico">🔄</span><span class="lbl">Turn</span></button>
          </div>
          <div class="colors">
            ${COLORS.map(c => `<button class="swatch" data-color="${c.id}" style="--c:${c.hex}" aria-label="${c.id}"></button>`).join('')}
          </div>
        </footer>
      </div>`;
    this.$ = sel => this.root.querySelector(sel);
    this.$$ = sel => [...this.root.querySelectorAll(sel)];
    this.studioEl = this.$('.studio');
    this.canvas = this.$('canvas');
    this.viewport = this.$('.viewport');

    this.onClick = e => {
      const b = e.target.closest('[data-act],[data-mode],[data-shape],[data-size],[data-color],[data-cam]');
      if (!b || !this.root.contains(b)) return;
      const ds = b.dataset;
      if (ds.mode) this.mode = ds.mode;
      else if (ds.shape) { this.shape = ds.shape; this.mode = 'build'; }
      else if (ds.size) { this.sizeByShape[this.shape] = +ds.size; this.mode = 'build'; }
      else if (ds.color) { this.color = ds.color; if (this.mode === 'remove') this.mode = 'build'; }
      else if (ds.cam) this.camMove(ds.cam);
      else if (ds.act === 'home') return this.onHome();
      else if (ds.act === 'undo') this.undo();
      else if (ds.act === 'redo') this.redo();
      else if (ds.act === 'rotate') { this.rot = (this.rot + 1) % 4; this.mode = 'build'; }
      else if (ds.act === 'rename') return this.rename();
      this.updateUi();
    };
    this.root.addEventListener('click', this.onClick);
  }

  sizeIndex() {
    const s = SHAPES[this.shape];
    const i = this.sizeByShape[this.shape];
    return i !== undefined && i < s.sizes.length ? i : s.def;
  }
  currentSize() {
    const s = SHAPES[this.shape];
    const [w, d, h] = s.sizes[this.sizeIndex()];
    return { w, d, h: h ?? s.h };
  }
  canRotate() {
    const { w, d } = this.currentSize();
    return SHAPES[this.shape].rotates || w !== d;
  }

  updateUi() {
    const c = colorHex(this.color);
    this.studioEl.className = `studio mode-${this.mode}`;
    this.$('.name').textContent = this.design.name;
    this.$$('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === this.mode));
    this.$$('[data-shape]').forEach(b => {
      b.classList.toggle('on', b.dataset.shape === this.shape);
      b.querySelector('.ico').innerHTML = shapeIcon(b.dataset.shape, c);
    });
    const sizes = SHAPES[this.shape].sizes;
    const cur = this.sizeIndex();
    this.$('.size-list').innerHTML = sizes.length < 2 ? '' : sizes.map((z, i) =>
      `<button class="size${i === cur ? ' on' : ''}" data-size="${i}"><span class="ico">${sizeIcon(z, c)}</span><span class="lbl">${sizeLabel(z)}</span></button>`).join('');
    const rotBtn = this.$('[data-act="rotate"]');
    rotBtn.disabled = !this.canRotate();
    rotBtn.querySelector('.ico').style.transform = `rotate(${this.rot * 90}deg)`;
    this.$$('[data-color]').forEach(b => b.classList.toggle('on', b.dataset.color === this.color));
    this.$('[data-act="undo"]').disabled = !this.undoStack.length;
    this.$('[data-act="redo"]').disabled = !this.redoStack.length;
  }

  toast(msg) {
    const t = this.$('.toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  rename() {
    const ov = document.createElement('div');
    ov.className = 'modal';
    ov.innerHTML = `
      <form class="sheet small">
        <h2>Name your build</h2>
        <input name="n" maxlength="30" autocomplete="off" value="${esc(this.design.name)}">
        <div class="row"><button class="big-btn" type="submit">OK 👍</button></div>
      </form>`;
    document.body.appendChild(ov);
    const input = ov.querySelector('input');
    input.focus(); input.select();
    ov.querySelector('form').onsubmit = e => {
      e.preventDefault();
      const v = input.value.trim();
      if (v) { this.design.name = v; this.updateUi(); this.scheduleSave(); }
      ov.remove();
    };
    ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
  }

  // ---------------------------------------------------------------- 3D
  initThree() {
    const { w: W, d: D } = this.design;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
    this.homeTarget = new THREE.Vector3(W / 2, 1.5, D / 2);
    this.homeSph = new THREE.Spherical(Math.max(W, D) * 1.45, Math.PI / 3.4, Math.PI / 4);
    this.camera.position.copy(this.homeTarget).add(new THREE.Vector3().setFromSpherical(this.homeSph));

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.target.copy(this.homeTarget);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.minDistance = 4;
    this.controls.maxDistance = Math.max(W, D) * 3;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.update();

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.5));
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.35));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(W * 0.9, 40, D * 0.65);
    sun.target.position.set(W / 2, 0, D / 2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const r = Math.max(W, D) * 0.85;
    Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 120 });
    sun.shadow.bias = -0.0005;
    this.scene.add(sun, sun.target);

    this.geo = makeGeometries();
    this.mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0 });
    this.glassMat = new THREE.MeshStandardMaterial({ color: 0xbfe6f7, roughness: 0.05, transparent: true, opacity: 0.45, depthWrite: false });

    // Baseplate
    const base = new THREE.Mesh(new THREE.BoxGeometry(W, 0.2, D), new THREE.MeshStandardMaterial({ color: BASE_GREEN, roughness: 0.5 }));
    base.position.set(W / 2, -0.1, D / 2);
    base.receiveShadow = true;
    this.base = base;
    const baseStuds = new THREE.InstancedMesh(this.geo.stud, new THREE.MeshStandardMaterial({ color: BASE_GREEN, roughness: 0.5 }), W * D);
    const m = new THREE.Matrix4();
    let n = 0;
    for (let i = 0; i < W; i++) for (let j = 0; j < D; j++) baseStuds.setMatrixAt(n++, m.makeTranslation(i + 0.5, 0.09, j + 0.5));
    baseStuds.receiveShadow = true;
    this.scene.add(base, baseStuds);

    this.blockGroup = new THREE.Group();
    this.scene.add(this.blockGroup);
    this.raycaster = new THREE.Raycaster();

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(this.viewport);
    this.resize();

    // Tap = place/remove/paint. Drag = spin (handled by OrbitControls).
    this.onDown = e => {
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() });
      this.tapId = this.pointers.size === 1 && e.button === 0 ? e.pointerId : null;
    };
    this.onMove = e => {
      const p = this.pointers.get(e.pointerId);
      if (p && this.tapId === e.pointerId && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 12) this.tapId = null;
    };
    this.onUp = e => {
      const p = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      if (p && this.tapId === e.pointerId && performance.now() - p.t < 700) this.onTap(e.clientX, e.clientY);
      this.tapId = null;
    };
    this.onCancel = e => { this.pointers.delete(e.pointerId); this.tapId = null; };
    this.canvas.addEventListener('pointerdown', this.onDown);
    this.canvas.addEventListener('pointermove', this.onMove);
    this.canvas.addEventListener('pointerup', this.onUp);
    this.canvas.addEventListener('pointercancel', this.onCancel);
  }

  resize() {
    const r = this.viewport.getBoundingClientRect();
    if (!r.width || !r.height) return;
    this.renderer.setSize(r.width, r.height, false);
    this.camera.aspect = r.width / r.height;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    let changed = false;
    if (this.anim) { this.stepAnim(); changed = true; }
    if (this.controls.update()) changed = true;
    if (changed || this.dirty) {
      this.renderer.render(this.scene, this.camera);
      this.dirty = false;
    }
  };

  // ---------------------------------------------------------------- camera buttons
  camMove(kind) {
    const target = this.controls.target.clone();
    const sph = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(target));
    const to = { r: sph.radius, phi: sph.phi, theta: sph.theta, target: target.clone() };
    if (kind === 'left') to.theta += Math.PI / 4;
    if (kind === 'right') to.theta -= Math.PI / 4;
    if (kind === 'up') to.phi -= 0.3;
    if (kind === 'down') to.phi += 0.3;
    if (kind === 'in') to.r *= 0.75;
    if (kind === 'out') to.r /= 0.75;
    if (kind === 'reset') {
      to.r = this.homeSph.radius; to.phi = this.homeSph.phi; to.target = this.homeTarget.clone();
      // turn the short way round to the home angle
      let dt = this.homeSph.theta - sph.theta;
      dt = Math.atan2(Math.sin(dt), Math.cos(dt));
      to.theta = sph.theta + dt;
    }
    to.phi = THREE.MathUtils.clamp(to.phi, 0.08, this.controls.maxPolarAngle);
    to.r = THREE.MathUtils.clamp(to.r, this.controls.minDistance, this.controls.maxDistance);
    this.anim = { t0: performance.now(), dur: 380, from: { r: sph.radius, phi: sph.phi, theta: sph.theta, target }, to };
  }

  stepAnim() {
    const a = this.anim;
    let t = Math.min(1, (performance.now() - a.t0) / a.dur);
    const k = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const lerp = (x, y) => x + (y - x) * k;
    const target = a.from.target.clone().lerp(a.to.target, k);
    const sph = new THREE.Spherical(lerp(a.from.r, a.to.r), lerp(a.from.phi, a.to.phi), lerp(a.from.theta, a.to.theta));
    this.controls.target.copy(target);
    this.camera.position.copy(target).add(new THREE.Vector3().setFromSpherical(sph));
    this.camera.lookAt(target);
    if (t >= 1) this.anim = null;
  }

  // ---------------------------------------------------------------- tapping
  onTap(cx, cy) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.intersectObjects([...this.pickables, this.base], false)[0];
    if (!hit) return;

    if (hit.object === this.base) {
      if (this.mode !== 'build') return;
      if (hit.point.y < -0.01) return; // tapped the side of the baseplate
      return this.placeAt(Math.floor(hit.point.x), 0, Math.floor(hit.point.z), null);
    }

    const block = this.byId.get(hit.object.userData.ids[hit.instanceId]);
    if (!block) return;
    if (this.mode === 'remove') return this.change(() => { this.blocks = this.blocks.filter(b => b !== block); });
    if (this.mode === 'paint') {
      if (block.color === this.color) return;
      return this.change(() => { block.color = this.color; });
    }

    // Build: work out which face was tapped.
    const m = new THREE.Matrix4();
    hit.object.getMatrixAt(hit.instanceId, m);
    const n = hit.face.normal.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(m)).normalize();
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    const p = hit.point;
    const fp = footprint(block);
    const clampIn = (v, lo, len) => Math.min(lo + len - 1, Math.max(lo, v));
    if (ay >= ax && ay >= az) {
      const cx2 = clampIn(Math.floor(p.x), block.x, fp.W);
      const cz2 = clampIn(Math.floor(p.z), block.z, fp.D);
      return this.placeAt(cx2, n.y > 0 ? 'top' : 'bottom', cz2, block);
    }
    if (ax >= az) {
      const side = n.x > 0 ? 1 : -1;
      const cx2 = side > 0 ? block.x + fp.W : block.x - 1;
      return this.placeAt(cx2, 'side', clampIn(Math.floor(p.z), block.z, fp.D), block, { axis: 'x', side });
    }
    const side = n.z > 0 ? 1 : -1;
    const cz2 = side > 0 ? block.z + fp.D : block.z - 1;
    return this.placeAt(clampIn(Math.floor(p.x), block.x, fp.W), 'side', cz2, block, { axis: 'z', side });
  }

  placeAt(cx, where, cz, onBlock, sideInfo) {
    const { w, d, h } = this.currentSize();
    let rot = this.canRotate() ? this.rot : 0;
    let { W, D } = footprint({ w, d, rot });

    let y;
    if (!onBlock) y = 0;
    else if (where === 'top') y = onBlock.y + onBlock.h;
    else if (where === 'bottom') y = onBlock.y - h;
    else y = onBlock.y;

    let x0 = cx - Math.floor((W - 1) / 2);
    let z0 = cz - Math.floor((D - 1) / 2);
    if (sideInfo?.axis === 'x') x0 = sideInfo.side > 0 ? cx : cx - (W - 1);
    if (sideInfo?.axis === 'z') z0 = sideInfo.side > 0 ? cz : cz - (D - 1);
    // Same width as the brick it's going on/next to? Line them up neatly.
    if (onBlock) {
      const fp = footprint(onBlock);
      if (sideInfo?.axis !== 'x' && W === fp.W) x0 = onBlock.x;
      if (sideInfo?.axis !== 'z' && D === fp.D) z0 = onBlock.z;
    }

    // A floor going on top of walls lines itself up with the walls underneath.
    if (this.shape === 'floor' && onBlock && where === 'top') {
      const bb = this.levelBounds(onBlock);
      const bw = bb.x1 - bb.x0, bd = bb.z1 - bb.z0;
      if (W !== D && D === bw && W === bd && !(W === bw && D === bd)) {
        rot = (rot + 1) % 4;
        ({ W, D } = footprint({ w, d, rot }));
        x0 = cx - Math.floor((W - 1) / 2);
        z0 = cz - Math.floor((D - 1) / 2);
      }
      if (W <= bw) x0 = Math.max(bb.x0, Math.min(bb.x1 - W, x0));
      if (D <= bd) z0 = Math.max(bb.z0, Math.min(bb.z1 - D, z0));
    }

    // Keep it on the baseplate.
    x0 = Math.max(0, Math.min(this.design.w - W, x0));
    z0 = Math.max(0, Math.min(this.design.d - D, z0));

    if (y < 0) return this.toast("Can't go under the baseplate! ⬇️");
    if (y + h > MAX_PLATES) return this.toast("That's as tall as it goes! 🏔️");

    const nb = { id: this.nextId, shape: this.shape, x: x0, y, z: z0, w, d, h, rot, color: this.color };
    for (const [x, yy, z] of cellsOf(nb)) {
      if (this.occ.has(key(x, yy, z))) return this.toast('No room there! Try another spot.');
    }
    this.nextId++;
    this.change(() => { this.blocks.push(nb); });
  }

  // The outline of everything joined to `start` whose top is at the same height (e.g. the tops of a building's walls).
  levelBounds(start) {
    const top = start.y + start.h;
    const tops = this.blocks.filter(b => b.y + b.h === top);
    const rect = b => { const f = footprint(b); return { x0: b.x, z0: b.z, x1: b.x + f.W, z1: b.z + f.D }; };
    const seen = new Set([start]);
    const stack = [start];
    const bb = rect(start);
    while (stack.length) {
      const r = rect(stack.pop());
      for (const b of tops) {
        if (seen.has(b)) continue;
        const o = rect(b);
        if (o.x0 <= r.x1 && o.x1 >= r.x0 && o.z0 <= r.z1 && o.z1 >= r.z0) {
          seen.add(b); stack.push(b);
          bb.x0 = Math.min(bb.x0, o.x0); bb.z0 = Math.min(bb.z0, o.z0);
          bb.x1 = Math.max(bb.x1, o.x1); bb.z1 = Math.max(bb.z1, o.z1);
        }
      }
    }
    return bb;
  }

  // ---------------------------------------------------------------- changes & undo
  snapshot() { return JSON.stringify(this.blocks); }

  change(fn) {
    this.undoStack.push(this.snapshot());
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    fn();
    this.rebuild(true);
    this.updateUi();
  }
  undo() {
    if (!this.undoStack.length) return;
    this.redoStack.push(this.snapshot());
    this.blocks = JSON.parse(this.undoStack.pop());
    this.rebuild(true, true);
  }
  redo() {
    if (!this.redoStack.length) return;
    this.undoStack.push(this.snapshot());
    this.blocks = JSON.parse(this.redoStack.pop());
    this.rebuild(true, true);
  }

  computeFloating() {
    const visited = new Set();
    const stack = [];
    for (const b of this.blocks) if (b.y === 0) { visited.add(b.id); stack.push(b); }
    while (stack.length) {
      const b = stack.pop();
      for (const [x, y, z] of cellsOf(b)) {
        for (const [dx, dy, dz] of N6) {
          const o = this.occ.get(key(x + dx, y + dy, z + dz));
          if (o !== undefined && !visited.has(o)) { visited.add(o); stack.push(this.byId.get(o)); }
        }
      }
    }
    return this.blocks.filter(b => !visited.has(b.id));
  }

  rebuild(save, quiet = false) {
    this.byId = new Map(this.blocks.map(b => [b.id, b]));
    this.occ = new Map();
    for (const b of this.blocks) for (const c of cellsOf(b)) this.occ.set(key(...c), b.id);

    // Collect instances per kind of mesh.
    const kinds = {};
    const add = (kind, item) => (kinds[kind] ||= []).push(item);
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const mat = (pos, sx, sy, sz) => new THREE.Matrix4().compose(pos, q, new THREE.Vector3(sx, sy, sz));
    for (const b of this.blocks) {
      const { W, D } = footprint(b);
      const hU = b.h * PH;
      const pos = new THREE.Vector3(b.x + W / 2, b.y * PH + hU / 2, b.z + D / 2);
      q.setFromAxisAngle(up, (b.rot * Math.PI) / 2);
      const col = colorHex(b.color);
      switch (b.shape) {
        case 'brick': case 'plate': case 'tile': case 'floor':
          add('box', { m: mat(pos, b.w - GAP, hU - VGAP, b.d - GAP), c: col, id: b.id }); break;
        case 'slope':
          add('wedge', { m: mat(pos, b.w - GAP, hU - VGAP, b.d - GAP), c: col, id: b.id }); break;
        case 'arch':
          add(`arch:${b.w}:${b.h}`, { m: mat(pos, (b.w - GAP) / b.w, (hU - VGAP) / hU, 1 - GAP), c: col, id: b.id }); break;
        case 'round':
          add('cyl', { m: mat(pos, 0.92, hU - VGAP, 0.92), c: col, id: b.id }); break;
        case 'wheel':
          add('tyre', { m: mat(pos, 1, 1, 1), c: '#1B2A34', id: b.id });
          add('hub', { m: mat(pos, 1, 1, 1), c: col, id: b.id }); break;
        case 'window':
          add('frame', { m: mat(pos, 1, 1, 1), c: col, id: b.id });
          add('glass', { m: mat(pos, 1, 1, 1), c: null, id: b.id }); break;
        case 'door':
          add('doorFrame', { m: mat(pos, 1, 1, 1), c: col, id: b.id });
          add('doorPanel', { m: mat(pos, 1, 1, 1), c: col, id: b.id });
          add('doorKnob', { m: mat(pos, 1, 1, 1), c: '#F2CD37', id: b.id });
          add('doorGlass', { m: mat(pos, 1, 1, 1), c: null, id: b.id }); break;
      }
      if (SHAPES[b.shape].studs) {
        const top = (b.y + b.h) * PH + 0.09;
        for (let i = 0; i < W; i++) for (let j = 0; j < D; j++) {
          if (this.occ.has(key(b.x + i, b.y + b.h, b.z + j))) continue; // covered, no need to draw
          add('stud', { m: new THREE.Matrix4().makeTranslation(b.x + i + 0.5, top, b.z + j + 0.5), c: col });
        }
      }
    }

    // Replace the old meshes.
    for (const o of [...this.blockGroup.children]) { this.blockGroup.remove(o); o.dispose?.(); }
    this.pickables = [];
    const color = new THREE.Color();
    for (const [kind, items] of Object.entries(kinds)) {
      const isGlass = kind === 'glass' || kind === 'doorGlass';
      const mesh = new THREE.InstancedMesh(this.geom(kind), isGlass ? this.glassMat : this.mat, items.length);
      items.forEach((it, i) => {
        mesh.setMatrixAt(i, it.m);
        if (!isGlass) mesh.setColorAt(i, color.set(it.c));
      });
      mesh.castShadow = !isGlass;
      mesh.receiveShadow = true;
      mesh.userData.ids = items.map(it => it.id);
      this.blockGroup.add(mesh);
      if (kind !== 'stud') this.pickables.push(mesh);
    }

    // Floating bits get a see-through red glow.
    const floating = this.computeFloating();
    if (!this.floatMat) this.floatMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0.45, depthWrite: false });
    for (const b of floating) {
      const { W, D } = footprint(b);
      const glow = new THREE.Mesh(this.geo.box, this.floatMat);
      glow.scale.set(W + 0.08, b.h * PH + 0.08, D + 0.08);
      glow.position.set(b.x + W / 2, b.y * PH + (b.h * PH) / 2, b.z + D / 2);
      glow.renderOrder = 2;
      this.blockGroup.add(glow);
    }
    if (floating.length > this.floatingCount && !quiet) this.toast('Uh oh, that bit is floating! 🪂 Join it to the rest.');
    this.floatingCount = floating.length;

    this.dirty = true;
    if (save) this.scheduleSave();
    if (quiet) this.updateUi();
  }

  geom(kind) {
    if (!this.geo[kind] && kind.startsWith('arch:')) {
      const [, w, h] = kind.split(':');
      this.geo[kind] = makeArch(+w, +h * PH);
    }
    return this.geo[kind];
  }

  // ---------------------------------------------------------------- saving
  scheduleSave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 700);
  }

  thumbnail() {
    this.renderer.render(this.scene, this.camera);
    const src = this.renderer.domElement;
    const c = document.createElement('canvas');
    c.width = 400; c.height = 300;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 300);
    grad.addColorStop(0, '#bfe6ff'); grad.addColorStop(1, '#eef8ff');
    g.fillStyle = grad; g.fillRect(0, 0, 400, 300);
    const s = Math.max(400 / src.width, 300 / src.height);
    const dw = src.width * s, dh = src.height * s;
    g.drawImage(src, (400 - dw) / 2, (300 - dh) / 2, dw, dh);
    return c.toDataURL('image/jpeg', 0.8);
  }

  async save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.design.blocks = this.blocks.map(b => ({ ...b }));
    this.design.updated = Date.now();
    this.design.thumb = this.blocks.length ? this.thumbnail() : null;
    await this.onSave(this.design);
  }

  async dispose() {
    if (this.saveTimer) await this.save();
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    this.root.removeEventListener('click', this.onClick);
    this.controls.dispose();
    this.renderer.dispose();
    this.root.innerHTML = '';
  }
}
