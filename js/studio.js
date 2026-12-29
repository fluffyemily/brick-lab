import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { COLORS, colorHex } from './palette.js';
import { SHAPES, sizeLabel, shapeIcon, sizeIcon, windscreenIcon } from './shapes.js';
import { PH } from './geometry.js';
import { BlockKit } from './render-blocks.js';
import { key, footprint, cellsOf } from './blocks.js';
import { BASE_KINDS, ROAD_UNIT, MAX_BASES, platesOf, isExtended, isRoad, boundsOf, emptySpots, bestTurn, studAt, baseParts, growPlates, baseIcon } from './bases.js';
import { makeBase, makePad } from './render-bases.js';

const MAX_PLATES = 60;     // 20 bricks tall
const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));


export class Studio {
  constructor(root, design, { onSave, onHome, onMake }) {
    this.root = root;
    this.design = design;
    this.onSave = onSave;
    this.onHome = onHome;
    this.onMake = onMake;
    this.blocks = (design.blocks || []).map(b => ({ ...b }));
    this.plates = platesOf(design);
    this.unit = design.w; // how many studs wide each baseplate is
    this.baseTool = 'green';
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
    if (!this.blocks.length && this.plates.some(p => isRoad(p.kind))) { this.baseTool = 'straight'; this.setMode('bases'); this.updateUi(); }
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
            <button data-mode="bases"><span class="ic">🛣️</span><span>Bases</span></button>
          </div>
          <button class="tb-btn go" data-act="make"><span class="ic">▶</span><span>Build it!</span></button>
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
          <aside class="shapes bases">
            ${Object.entries(BASE_KINDS).map(([k, b]) => `
              <button class="tool" data-base="${k}"><span class="ico">${baseIcon(k)}</span><span class="lbl">${b.label}</span></button>`).join('')}
            <button class="tool" data-base="remove"><span class="ico emoji">✋</span><span class="lbl">Remove</span></button>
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
          <div class="base-help"><span></span><button class="big-btn go" data-act="bases-done">Done 👍</button></div>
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
      const b = e.target.closest('[data-act],[data-mode],[data-shape],[data-size],[data-color],[data-cam],[data-base]');
      if (!b || !this.root.contains(b)) return;
      const ds = b.dataset;
      if (ds.mode) this.setMode(ds.mode);
      else if (ds.base) this.pickBase(ds.base);
      else if (ds.act === 'bases-done') this.setMode('build');
      else if (ds.shape) { this.shape = ds.shape; this.setMode('build'); if (SHAPES[ds.shape].hint) this.toast(SHAPES[ds.shape].hint); }
      else if (ds.size) { this.sizeByShape[this.shape] = +ds.size; this.mode = 'build'; }
      else if (ds.color) { this.color = ds.color; if (this.mode === 'remove') this.mode = 'build'; }
      else if (ds.cam) this.camMove(ds.cam);
      else if (ds.act === 'home') return this.onHome();
      else if (ds.act === 'undo') this.undo();
      else if (ds.act === 'redo') this.redo();
      else if (ds.act === 'rotate') { this.rot = (this.rot + 1) % 4; this.mode = 'build'; }
      else if (ds.act === 'rename') return this.rename();
      else if (ds.act === 'make') return this.askMake();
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
    this.$$('[data-base]').forEach(b => b.classList.toggle('on', b.dataset.base === this.baseTool));
    this.$('.base-help span').textContent = this.baseTool === 'remove' ? 'Tap a baseplate to take it away.'
      : isRoad(this.baseTool) ? 'Tap a ＋ to add a road. Tap a road to turn it.' : 'Tap a ＋ to add a baseplate.';
    const shp = SHAPES[this.shape];
    const sizes = shp.sizes;
    const cur = this.sizeIndex();
    const icon = (z, i) => this.shape === 'windscreen' ? windscreenIcon(i, this.color) : sizeIcon(z, c);
    this.$('.size-list').innerHTML = sizes.length < 2 ? '' : sizes.map((z, i) =>
      `<button class="size${i === cur ? ' on' : ''}" data-size="${i}"><span class="ico">${icon(z, i)}</span><span class="lbl">${shp.labels ? shp.labels[i] : sizeLabel(z)}</span></button>`).join('');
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

  askMake() {
    if (!this.blocks.length && !isExtended(this.plates)) return this.toast('Add some bricks first! 🧱');
    if (this.floatingCount) return this.toast('Fix the floating bits first! 🪂');
    const ov = document.createElement('div');
    ov.className = 'modal';
    ov.innerHTML = `
      <div class="sheet">
        <h2>How shall we build it?</h2>
        <div class="plates">
          <button class="plate-pick" data-how="auto"><span class="how-ic">🎲</span><b>You choose for me</b><small>Just show me how!</small></button>
          <button class="plate-pick" data-how="tricks" disabled><span class="how-ic">🧠</span><b>I'll pick the tricks</b><small>Coming soon!</small></button>
        </div>
        <button class="link" data-how="cancel">Not yet</button>
      </div>`;
    document.body.appendChild(ov);
    ov.addEventListener('click', async e => {
      const how = e.target.closest('[data-how]')?.dataset.how;
      if (e.target !== ov && !how) return;
      ov.remove();
      if (how === 'auto') this.onMake();
    });
  }

  // ---------------------------------------------------------------- 3D
  initThree() {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.3, 3000);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.minDistance = 4;
    this.controls.maxPolarAngle = Math.PI * 0.49;

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.5));
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.35));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    this.sun = sun;
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0005;
    this.scene.add(sun, sun.target);

    this.kit = new BlockKit();
    this.geo = this.kit.geo;

    this.baseGroup = new THREE.Group();
    this.padGroup = new THREE.Group();
    this.scene.add(this.baseGroup, this.padGroup);

    this.blockGroup = new THREE.Group();
    this.scene.add(this.blockGroup);
    this.raycaster = new THREE.Raycaster();
    this.rebuildBases();
    this.controls.target.copy(this.homeTarget);
    this.camera.position.copy(this.homeTarget).add(new THREE.Vector3().setFromSpherical(this.homeSph));
    this.controls.update();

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

  // ---------------------------------------------------------------- baseplates
  rebuildBases() {
    this.baseSig = JSON.stringify([this.unit, this.plates]);
    for (const o of [...this.baseGroup.children]) { this.baseGroup.remove(o); o.userData.free(); }
    const groups = baseParts(this.plates, this.unit).map(makeBase);
    groups.forEach(g => this.baseGroup.add(g));
    this.baseTops = groups.map(g => g.userData.top);
    this.spots = new Set(this.plates.map(p => `${p.i},${p.j}`));

    const b = this.bounds = boundsOf(this.plates, this.unit);
    const W = b.x1 - b.x0, D = b.z1 - b.z0, big = Math.max(W, D);
    this.homeTarget = new THREE.Vector3((b.x0 + b.x1) / 2, 1.5, (b.z0 + b.z1) / 2);
    this.homeSph = new THREE.Spherical(big * 1.45, Math.PI / 3.4, Math.PI / 4);
    this.controls.maxDistance = big * 3 + 60;
    const r = big * 0.85, k = Math.max(1, r / 30);
    this.sun.target.position.set(this.homeTarget.x, 0, this.homeTarget.z);
    this.sun.position.set(this.homeTarget.x + 12.8 * k, 40 * k, this.homeTarget.z + 4.8 * k);
    Object.assign(this.sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 120 * k });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.rebuildPads();
  }

  rebuildPads() {
    for (const o of [...this.padGroup.children]) { this.padGroup.remove(o); o.geometry.dispose(); }
    if (this.mode === 'bases' && this.baseTool !== 'remove')
      emptySpots(this.plates).forEach(s => this.padGroup.add(makePad(s, this.unit)));
    this.dirty = true;
  }

  setMode(mode) {
    const was = this.mode;
    this.mode = mode;
    if (mode === was) return;
    this.rebuildPads();
    if (mode === 'bases') this.showBases();
    else if (was === 'bases') this.camMove('reset');
  }

  // Look down on all the baseplates, with room for the + squares round the edge.
  showBases() {
    const b = this.bounds;
    const big = Math.max(b.x1 - b.x0, b.z1 - b.z0) + this.unit * 1.4;
    this.flyTo({ r: big * 1.7 * Math.max(1, 0.95 / this.camera.aspect), phi: 0.6, theta: this.homeSph.theta, target: this.homeTarget.clone() });
  }

  pickBase(tool) {
    this.baseTool = tool;
    this.rebuildPads();
    if (isRoad(tool) && tool !== 'remove' && this.unit < ROAD_UNIT) this.askGrow();
  }

  // Real road plates only come in the big size, so a smaller baseplate has to be swapped first.
  askGrow() {
    const ov = document.createElement('div');
    ov.className = 'modal';
    ov.innerHTML = `
      <div class="sheet small">
        <h2>Roads are big!</h2>
        <p class="ask">Swap your baseplate for a big one?</p>
        <div class="row"><button class="big-btn" data-x="yes">Yes, make it big 👍</button></div>
        <button class="link" data-x="no">Not now</button>
      </div>`;
    document.body.appendChild(ov);
    ov.addEventListener('click', e => {
      const x = e.target.closest('[data-x]')?.dataset.x;
      if (e.target !== ov && !x) return;
      ov.remove();
      if (x === 'yes') {
        this.change(() => {
          const g = growPlates(this.plates, this.unit);
          this.plates = g.plates;
          this.unit = ROAD_UNIT;
          this.blocks.forEach(b => { b.x += g.dx; b.z += g.dz; });
        });
        this.showBases();
      } else { this.baseTool = 'green'; this.updateUi(); }
    });
  }

  onBaseTap() {
    const hit = this.raycaster.intersectObjects([...this.padGroup.children, ...this.baseTops], false)[0];
    if (!hit) return;
    const tool = this.baseTool;
    if (isRoad(tool) && tool !== 'remove' && this.unit < ROAD_UNIT) return this.askGrow();
    const spot = hit.object.userData.spot;
    if (spot) {
      this.change(() => this.plates.push({ ...spot, kind: tool, rot: bestTurn(this.plates, tool, spot.i, spot.j) }));
      if (this.plates.length >= MAX_BASES) this.toast("That's all the baseplates! 🏙️");
      return this.showBases();
    }
    const U = this.unit;
    const i = Math.floor(hit.point.x / U), j = Math.floor(hit.point.z / U);
    const plate = this.plates.find(p => p.i === i && p.j === j);
    if (!plate) return;
    if (tool === 'remove') {
      if (this.plates.length === 1) return this.toast('You need one baseplate! 🙂');
      const busy = this.blocks.some(b => {
        const f = footprint(b);
        return b.x < (i + 1) * U && b.x + f.W > i * U && b.z < (j + 1) * U && b.z + f.D > j * U;
      });
      if (busy) return this.toast('Take the bricks off it first! 🧱');
      this.change(() => { this.plates = this.plates.filter(p => p !== plate); });
      return this.showBases();
    }
    if (plate.kind !== tool) {
      return this.change(() => {
        plate.kind = tool;
        plate.rot = bestTurn(this.plates.filter(p => p !== plate), tool, i, j);
      });
    }
    if (tool === 'straight') this.change(() => { plate.rot = (plate.rot + 1) % 2; });
    else if (tool === 'curve' || tool === 'tee') this.change(() => { plate.rot = (plate.rot + 1) % 4; });
    else this.toast('Tap a ＋ to add one.');
  }

  // Slide a block the shortest way so it's fully on the baseplates. Null if it can't fit.
  fitOnBases(x0, z0, W, D) {
    const U = this.unit;
    const ok = (x, z) => {
      for (let i = 0; i < W; i++) for (let j = 0; j < D; j++)
        if (!this.spots.has(`${Math.floor((x + i) / U)},${Math.floor((z + j) / U)}`)) return false;
      return true;
    };
    if (ok(x0, z0)) return [x0, z0];
    const clampTo = r => [Math.max(r.x0, Math.min(r.x1 - W, x0)), Math.max(r.z0, Math.min(r.z1 - D, z0))];
    const options = [this.bounds, ...this.plates.map(p => boundsOf([p], U))].map(clampTo).filter(([x, z]) => ok(x, z));
    const far = ([x, z]) => Math.abs(x - x0) + Math.abs(z - z0);
    return options.sort((a, b) => far(a) - far(b))[0] || null;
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
    if (kind === 'in') {
      to.r *= 0.75;
      // On a big layout, zoom towards the last brick rather than the middle.
      if (this.lastSpot && this.plates.length > 1) to.target.lerp(this.lastSpot, 0.6);
    }
    if (kind === 'out') to.r /= 0.75;
    if (kind === 'reset') {
      to.r = this.homeSph.radius; to.phi = this.homeSph.phi; to.target = this.homeTarget.clone();
      to.theta = this.homeSph.theta;
    }
    to.phi = THREE.MathUtils.clamp(to.phi, 0.08, this.controls.maxPolarAngle);
    to.r = THREE.MathUtils.clamp(to.r, this.controls.minDistance, this.controls.maxDistance);
    this.flyTo(to);
  }

  flyTo(to) {
    const target = this.controls.target.clone();
    const sph = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(target));
    let turn = to.theta - sph.theta;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    this.anim = {
      t0: performance.now(), dur: 380,
      from: { r: sph.radius, phi: sph.phi, theta: sph.theta, target },
      to: { ...to, theta: sph.theta + turn },
    };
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
    if (this.mode === 'bases') return this.onBaseTap();
    const hit = this.raycaster.intersectObjects([...this.pickables, ...this.baseTops], false)[0];
    if (!hit) return;

    if (this.baseTops.includes(hit.object)) {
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

    // Keep it on the baseplates.
    const spot = this.fitOnBases(x0, z0, W, D);
    if (!spot) return this.toast("That won't fit there! Try another spot.");
    [x0, z0] = spot;

    if (y < 0) return this.toast("Can't go under the baseplate! ⬇️");
    if (y + h > MAX_PLATES) return this.toast("That's as tall as it goes! 🏔️");

    const nb = { id: this.nextId, shape: this.shape, x: x0, y, z: z0, w, d, h, rot, color: this.color };
    for (const [x, yy, z] of cellsOf(nb)) {
      if (this.occ.has(key(x, yy, z))) return this.toast('No room there! Try another spot.');
    }
    this.nextId++;
    this.lastSpot = new THREE.Vector3(x0 + W / 2, y * PH, z0 + D / 2);
    this.change(() => { this.blocks.push(nb); });
    if (y === 0 && this.shape !== 'wheel' && !this.toldSmooth) {
      const gripped = cellsOf({ ...nb, h: 1 });
      if (![...gripped].some(([x, , z]) => studAt(this.plates, this.unit, x, z))) {
        this.toldSmooth = true;
        this.toast('Roads are smooth, so bricks just sit there. 🏎️');
      }
    }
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
  snapshot() { return JSON.stringify({ blocks: this.blocks, plates: this.plates, unit: this.unit }); }
  restore(s) { ({ blocks: this.blocks, plates: this.plates, unit: this.unit } = JSON.parse(s)); }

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
    this.restore(this.undoStack.pop());
    this.rebuild(true, true);
  }
  redo() {
    if (!this.redoStack.length) return;
    this.undoStack.push(this.snapshot());
    this.restore(this.redoStack.pop());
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

    if (this.baseSig !== JSON.stringify([this.unit, this.plates])) this.rebuildBases();

    // Replace the old meshes.
    for (const o of [...this.blockGroup.children]) { this.blockGroup.remove(o); o.dispose?.(); }
    const { meshes, pickables } = this.kit.build(this.blocks, (x, y, z) => this.occ.has(key(x, y, z)));
    meshes.forEach(m => this.blockGroup.add(m));
    this.pickables = pickables;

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

  // ---------------------------------------------------------------- saving
  scheduleSave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 700);
  }

  thumbnail() {
    this.padGroup.visible = false;
    this.renderer.render(this.scene, this.camera);
    this.padGroup.visible = true;
    this.dirty = true;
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
    this.design.plates = this.plates.map(p => ({ ...p }));
    this.design.w = this.design.d = this.unit;
    this.design.updated = Date.now();
    this.design.thumb = this.blocks.length || isExtended(this.plates) ? this.thumbnail() : null;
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
