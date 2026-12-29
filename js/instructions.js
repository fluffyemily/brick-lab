// "Make it real": the Ready screen, the step-by-step instructions and the Finished screen.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { BlockKit, coverTest } from './render-blocks.js';
import { PH } from './geometry.js';
import { footprint } from './blocks.js';
import { partName, partNumber, COLOR_NAMES } from './parts.js';
import { colorHex } from './palette.js';
import { platesOf, isExtended } from './bases.js';
import { makeBase } from './render-bases.js';

const ENGINE_VERSION = 'v5';
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function designSignature(blocks, base = null, version = ENGINE_VERSION) {
  const str = version + JSON.stringify(blocks.map(({ id, ...rest }) => rest)) + (base ? JSON.stringify(base) : '');
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return `${version}:${(h >>> 0).toString(36)}:${blocks.length}`;
}

function planInBackground(blocks, base) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./brickify-worker.js', import.meta.url), { type: 'module' });
    w.onmessage = e => { w.terminate(); e.data.ok ? resolve(e.data.plan) : reject(new Error(e.data.error)); };
    w.onerror = e => { w.terminate(); reject(e); };
    w.postMessage({ blocks, base });
  });
}

// Little pictures of single parts, made once and remembered.
class PartPictures {
  constructor(kit) {
    this.kit = kit;
    this.cache = new Map();
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setSize(128, 128, false);
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.6), new THREE.AmbientLight(0xffffff, 0.4));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(5, 10, 7);
    this.scene.add(sun);
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
    this.group = new THREE.Group();
    this.scene.add(this.group);
  }
  get(part) {
    const k = `${part.type}:${part.color}:${part.shape}:${part.h}`;
    if (this.cache.has(k)) return this.cache.get(k);
    const b = { ...part, x: 0, y: 0, z: 0, rot: 0 };
    const meshes = b.shape === 'base' ? [makeBase(b)] : this.kit.build([b]).meshes;
    this.group.clear();
    meshes.forEach(m => this.group.add(m));
    const box = new THREE.Box3().setFromObject(this.group);
    const c = box.getCenter(new THREE.Vector3());
    const r = box.getSize(new THREE.Vector3()).length() / 2;
    const dist = r / Math.sin(THREE.MathUtils.degToRad(15)) * 1.02;
    this.camera.position.copy(c).add(new THREE.Vector3(1, 0.85, 1.25).normalize().multiplyScalar(dist));
    this.camera.lookAt(c);
    this.renderer.render(this.scene, this.camera);
    const url = this.renderer.domElement.toDataURL('image/png');
    meshes.forEach(m => (m.userData.free || (() => m.dispose()))());
    this.cache.set(k, url);
    return url;
  }
  dispose() { this.renderer.dispose(); }
}

// Count parts by type and colour.
function tally(parts) {
  const m = new Map();
  for (const p of parts) {
    const k = `${p.type}|${p.color}`;
    if (!m.has(k)) m.set(k, { part: p, n: 0 });
    m.get(k).n++;
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.part.type.localeCompare(b.part.type));
}

export class Instructions {
  constructor(root, design, { onSave, onHome, onEdit }) {
    this.root = root;
    this.design = design;
    this.onSave = onSave;
    this.onHome = onHome;
    this.onEdit = onEdit;
    this.kit = new BlockKit();
    this.pics = new PartPictures(this.kit);
    this.buildDom();
    this.initThree();
    this.loop();
    this.start();
  }

  // ---------------------------------------------------------------- DOM
  buildDom() {
    this.root.innerHTML = `
      <div class="make">
        <header class="topbar">
          <button class="tb-btn" data-act="home"><span class="ic">🏠</span><span>Home</span></button>
          <div class="title static"><span class="name">${esc(this.design.name)}</span></div>
          <div class="progress" hidden><div class="bar"><i></i></div><span class="count"></span></div>
          <button class="tb-btn" data-act="edit"><span class="ic">✏️</span><span>Change it</span></button>
        </header>
        <div class="viewport">
          <canvas></canvas>
          <div class="partsbox" hidden></div>
          <div class="panel" hidden></div>
        </div>
        <footer class="make-foot" hidden>
          <button class="nav back" data-act="back">◀ <span>Back</span></button>
          <button class="nav next" data-act="next"><span>Next</span> ▶</button>
        </footer>
      </div>`;
    this.$ = s => this.root.querySelector(s);
    this.canvas = this.$('canvas');
    this.viewport = this.$('.viewport');
    this.onClick = e => {
      const b = e.target.closest('[data-act]');
      if (!b || !this.root.contains(b)) return;
      const act = b.dataset.act;
      if (act === 'home') this.onHome();
      if (act === 'edit') this.onEdit();
      if (act === 'start') this.goto(0);
      if (act === 'next') this.goto(this.step + 1);
      if (act === 'back') this.goto(this.step - 1);
      if (act === 'parts-list') this.showPartsList();
      if (act === 'look') { this.hidePanel(); }
      if (act === 'again') this.goto(-1);
    };
    this.root.addEventListener('click', this.onClick);
  }

  // ---------------------------------------------------------------- 3D
  initThree() {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.3, 3000);
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.5), new THREE.AmbientLight(0xffffff, 0.35));
    this.sun = new THREE.DirectionalLight(0xffffff, 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun, this.sun.target);
    this.placedGroup = new THREE.Group();
    this.newGroup = new THREE.Group();
    this.glowGroup = new THREE.Group();
    this.scene.add(this.placedGroup, this.newGroup, this.glowGroup);
    this.glowMat = new THREE.MeshBasicMaterial({ color: 0xffd400, transparent: true, opacity: 0.3, depthWrite: false });
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(this.viewport);
    this.resize();
  }

  resize() {
    const r = this.viewport.getBoundingClientRect();
    if (!r.width || !r.height) return;
    this.renderer.setSize(r.width, r.height, false);
    this.camera.aspect = r.width / r.height;
    // When a side panel covers the right of the screen, slide the model into the space that's left.
    const panel = this.$('.panel');
    const pr = panel && !panel.hidden ? panel.getBoundingClientRect() : null;
    if (pr && pr.left - r.left > r.width * 0.35) this.camera.setViewOffset(r.width, r.height, (r.right - pr.left) / 2, 0, r.width, r.height);
    else if (pr && pr.top - r.top > r.height * 0.25) this.camera.setViewOffset(r.width, r.height, 0, (r.bottom - pr.top) / 2, r.width, r.height);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    if (this.camAnim) {
      const a = this.camAnim;
      const t = Math.min(1, (now - a.t0) / a.dur);
      const k = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      let dt = a.to.theta - a.from.theta;
      dt = Math.atan2(Math.sin(dt), Math.cos(dt));
      const sph = new THREE.Spherical(
        a.from.radius + (a.to.radius - a.from.radius) * k,
        a.from.phi + (a.to.phi - a.from.phi) * k,
        a.from.theta + dt * k);
      this.controls.target.lerpVectors(a.fromTarget, a.toTarget, k);
      this.camera.position.copy(this.controls.target).add(new THREE.Vector3().setFromSpherical(sph));
      if (t >= 1) this.camAnim = null;
    }
    if (this.spin && !this.camAnim) {
      const off = this.camera.position.clone().sub(this.controls.target);
      off.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.004);
      this.camera.position.copy(this.controls.target).add(off);
    }
    // New parts drop in and glow.
    if (this.dropT0) {
      const t = Math.min(1, (now - this.dropT0) / 550);
      const bounce = t < 0.75 ? 1 - Math.pow(t / 0.75, 2) : Math.sin(((t - 0.75) / 0.25) * Math.PI) * 0.08;
      this.newGroup.position.y = bounce * 2.2;
      this.glowGroup.position.y = this.newGroup.position.y;
      if (t >= 1) this.dropT0 = null;
    }
    this.glowMat.opacity = 0.22 + 0.14 * Math.sin(now / 260);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  // ---------------------------------------------------------------- plan
  async start() {
    const blocks = this.design.blocks || [];
    const plates = platesOf(this.design);
    const base = isExtended(plates) ? { plates, unit: this.design.w } : null;
    const sig = designSignature(blocks, base);
    // Plans from before extra baseplates are still good, so nobody loses their place half way through a build.
    const good = [sig, ...(base ? [] : [designSignature(blocks, null, 'v4')])];
    if (!this.design.plan || !good.includes(this.design.plan.sig)) {
      this.showPanel(`<div class="working"><div class="spinner"></div><h2>Working out the bricks…</h2></div>`);
      try {
        const t0 = performance.now();
        const plan = await planInBackground(blocks, base);
        // let the "working" screen show for a moment so it doesn't flash
        const wait = 700 - (performance.now() - t0);
        if (wait > 0) await new Promise(r => setTimeout(r, wait));
        this.design.plan = { sig, ...plan };
        this.design.step = -1;
        await this.onSave(this.design);
      } catch (err) {
        console.error(err);
        this.showPanel(`<div class="working"><h2>Oops! Something went wrong. 🙈</h2><button class="big-btn" data-act="edit">Go back</button></div>`);
        return;
      }
    }
    this.plan = this.design.plan;
    this.setupModel();
    this.goto(Number.isInteger(this.design.step) ? this.design.step : -1, true);
  }

  setupModel() {
    const parts = this.plan.parts;
    const box = new THREE.Box3();
    for (const p of parts) {
      const f = footprint(p);
      box.expandByPoint(new THREE.Vector3(p.x, p.y * PH, p.z));
      box.expandByPoint(new THREE.Vector3(p.x + f.W, (p.y + p.h) * PH, p.z + f.D));
    }
    this.box = box;
    const size = box.getSize(new THREE.Vector3());
    this.center = box.getCenter(new THREE.Vector3());
    this.radius = Math.max(size.x, size.z, size.y * 1.2) * 1.25 + 7;

    if (parts.some(p => p.shape === 'base')) this.radius *= 1.3; // flat and wide, so stand further back
    this.baseObjs = new Map(parts.filter(p => p.shape === 'base').map(p => [p.id, makeBase(p)]));
    if (this.plan.useBase && !this.baseObjs.size) {
      const { w: W, d: D } = this.design;
      const base = new THREE.Mesh(new THREE.BoxGeometry(W, 0.2, D), new THREE.MeshStandardMaterial({ color: '#4B9F4A', roughness: 0.5 }));
      base.position.set(W / 2, -0.1, D / 2);
      base.receiveShadow = true;
      const studs = new THREE.InstancedMesh(this.kit.geo.stud, new THREE.MeshStandardMaterial({ color: '#4B9F4A', roughness: 0.5 }), W * D);
      const m = new THREE.Matrix4();
      let n = 0;
      for (let i = 0; i < W; i++) for (let j = 0; j < D; j++) studs.setMatrixAt(n++, m.makeTranslation(i + 0.5, 0.09, j + 0.5));
      this.scene.add(base, studs);
    } else {
      // Something under a vehicle to catch its shadow.
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({ opacity: 0.18 }));
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = box.min.y - 0.01;
      ground.receiveShadow = true;
      this.scene.add(ground);
    }
    const r = Math.max(size.x, size.z) * 0.9 + 4;
    this.sun.position.set(this.center.x + r * 0.8, this.center.y + 40, this.center.z + r * 0.6);
    this.sun.target.position.copy(this.center);
    Object.assign(this.sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 160 + r * 2 });
    this.sun.shadow.camera.updateProjectionMatrix();

    this.controls.minDistance = 3;
    this.controls.maxDistance = this.radius * 3;
    this.camTheta = Math.PI / 4;
    this.flyTo(this.center, this.camTheta, 1.0, this.radius * 1.15, true);
  }

  flyTo(target, theta, phi, radius, instant = false) {
    const off = this.camera.position.clone().sub(this.controls.target);
    const from = new THREE.Spherical().setFromVector3(off.lengthSq() ? off : new THREE.Vector3(1, 1, 1));
    const to = { radius, phi, theta };
    if (instant) {
      this.controls.target.copy(target);
      this.camera.position.copy(target).add(new THREE.Vector3().setFromSpherical(new THREE.Spherical(radius, phi, theta)));
      return;
    }
    this.camAnim = { t0: performance.now(), dur: 650, from: { radius: from.radius, phi: from.phi, theta: from.theta }, to, fromTarget: this.controls.target.clone(), toTarget: target.clone() };
  }

  // ---------------------------------------------------------------- screens
  showPanel(html, cls = '') {
    const p = this.$('.panel');
    p.className = `panel ${cls}`;
    p.innerHTML = html;
    p.hidden = false;
    this.resize();
  }

  hidePanel() {
    this.$(".panel").hidden = true;
    this.resize();
  }

  showModel(placed, fresh) {
    for (const g of [this.placedGroup, this.newGroup, this.glowGroup]) {
      for (const o of [...g.children]) { g.remove(o); o.dispose?.(); }
    }
    const covered = coverTest([...placed, ...fresh]);
    for (const [list, group] of [[placed, this.placedGroup], [fresh, this.newGroup]]) {
      this.kit.build(list.filter(p => p.shape !== 'base'), covered).meshes.forEach(m => group.add(m));
      list.filter(p => p.shape === 'base').forEach(p => group.add(this.baseObjs.get(p.id)));
    }
    for (const p of fresh) {
      const f = footprint(p);
      const g = new THREE.Mesh(this.kit.geo.box, this.glowMat);
      g.scale.set(f.W + 0.16, p.h * PH + 0.16, f.D + 0.16);
      g.position.set(p.x + f.W / 2, p.y * PH + (p.h * PH) / 2, p.z + f.D / 2);
      g.renderOrder = 3;
      this.glowGroup.add(g);
    }
  }

  goto(n, initial = false) {
    const steps = this.plan.steps;
    const parts = this.plan.parts;
    n = Math.max(-1, Math.min(steps.length, n));
    this.step = n;
    if (this.design.step !== n) { this.design.step = n; this.onSave(this.design); }
    const foot = this.$('.make-foot'), progress = this.$('.progress'), box = this.$('.partsbox');

    if (n === -1) {
      // Ready screen: the whole model slowly spinning, and everything you need.
      this.spin = true;
      this.showModel(parts.filter(Boolean), []);
      foot.hidden = true; progress.hidden = true; box.hidden = true;
      const list = tally(parts);
      const weak = this.plan.loose.length;
      this.showPanel(`
        <h2>Let's build it! 🧱</h2>
        <p class="big-count">You need <b>${parts.length}</b> pieces</p>
        <div class="all-parts">${list.map(({ part, n }) => `
          <div class="pc"><img src="${this.pics.get(part)}" alt=""><span>×${n}</span></div>`).join('')}</div>
        ${weak ? `<p class="weak">⚠️ ${weak === 1 ? 'One piece only touches' : `${weak} pieces only touch`} at the sides, so ${weak === 1 ? 'it' : 'they'} might fall off.</p>` : ''}
        <button class="big-btn go" data-act="start">Start building ▶</button>
        <button class="link" data-act="parts-list">📋 Parts list for grown-ups</button>`, 'ready');
      if (!initial) this.flyTo(this.center, Math.PI / 4, 1.0, this.radius * 1.15);
      return;
    }

    if (n === steps.length) {
      // Finished!
      this.spin = true;
      this.showModel(parts, []);
      foot.hidden = false; box.hidden = true;
      this.updateProgress();
      this.showPanel(`
        <div class="confetti">${Array.from({ length: 28 }, (_, i) => `<i style="--i:${i}"></i>`).join('')}</div>
        <h2 class="yay">You built it! 🎉</h2>
        <p>${esc(this.design.name)} is ready to play with.</p>
        <button class="big-btn go" data-act="look">Look at it 👀</button>
        <button class="big-btn" data-act="home">My Creations 🏠</button>
        <button class="link" data-act="again">Back to the start</button>`, 'done');
      this.flyTo(this.center, this.camTheta + Math.PI / 2, 1.0, this.radius * 1.1);
      this.$('.next').disabled = true;
      return;
    }

    // A building step.
    this.spin = false;
    this.hidePanel();
    foot.hidden = false; box.hidden = false;
    this.$('.next').disabled = false;
    this.$('.back').disabled = false;
    const done = steps.slice(0, n).flat().map(i => parts[i]);
    const fresh = steps[n].map(i => parts[i]);
    this.showModel(done, fresh);
    this.dropT0 = performance.now();
    this.updateProgress();
    box.innerHTML = tally(fresh).map(({ part, n: c }) => `
      <div class="pc"><img src="${this.pics.get(part)}" alt=""><span>×${c}</span></div>`).join('');

    // Turn the camera to the side where the new parts are.
    const fc = new THREE.Vector3();
    fresh.forEach(p => { const f = footprint(p); fc.add(new THREE.Vector3(p.x + f.W / 2, 0, p.z + f.D / 2)); });
    fc.divideScalar(fresh.length);
    const dx = fc.x - this.center.x, dz = fc.z - this.center.z;
    if (Math.hypot(dx, dz) > 1) {
      const raw = Math.atan2(dx, dz);
      this.camTheta = Math.round((raw - Math.PI / 4) / (Math.PI / 2)) * (Math.PI / 2) + Math.PI / 4;
    }
    // Look a bit more from above when the new parts are low down inside the model.
    const target = this.center.clone();
    target.y = Math.min(this.center.y, (fresh[0].y + fresh[0].h) * PH);
    // On a big layout, go in close to the new bricks instead of showing everything from far away.
    let radius = this.radius * 1.05;
    const CLOSE = 58;
    if (radius > CLOSE && fresh[0].shape !== 'base') {
      radius = CLOSE;
      target.x = fc.x; target.z = fc.z;
    }
    this.flyTo(target, this.camTheta, 0.95, radius);
  }

  updateProgress() {
    const total = this.plan.steps.length;
    const shown = Math.min(this.step + 1, total);
    const progress = this.$('.progress');
    progress.hidden = false;
    progress.querySelector('i').style.width = `${(shown / total) * 100}%`;
    progress.querySelector('.count').textContent = this.step >= total ? '🎉' : `${shown} / ${total}`;
  }

  showPartsList() {
    const list = tally(this.plan.parts);
    const lines = list.map(({ part, n }) => `${n} × ${partName(part.type)}, ${COLOR_NAMES[part.color] || part.color}${partNumber(part.type) ? ` (${partNumber(part.type)})` : ''}`);
    const ov = document.createElement('div');
    ov.className = 'modal';
    ov.innerHTML = `
      <div class="sheet wide">
        <h2>Parts list</h2>
        <p class="sub">${esc(this.design.name)} · ${this.plan.parts.length} pieces · part numbers as used on BrickLink</p>
        <div class="plist">
          <table>
            <thead><tr><th></th><th>Part</th><th>Colour</th><th>No.</th><th>Qty</th></tr></thead>
            <tbody>${list.map(({ part, n }) => `
              <tr><td><img src="${this.pics.get(part)}" alt=""></td><td>${esc(partName(part.type))}</td>
              <td><i class="dot" style="background:${colorHex(part.color)}"></i>${esc(COLOR_NAMES[part.color] || part.color)}</td>
              <td>${esc(partNumber(part.type) || '—')}</td><td><b>${n}</b></td></tr>`).join('')}</tbody>
          </table>
        </div>
        ${this.plan.parts.some(p => p.shape === 'wheel') ? `<p class="sub">Wheels are drawn where they go; any small car wheels with holders will do for now.</p>` : ''}
        <div class="row"><button class="big-btn" data-x="copy">Copy list</button> <button class="link" data-x="close">Close</button></div>
      </div>`;
    document.body.appendChild(ov);
    ov.addEventListener('click', async e => {
      const x = e.target.closest('[data-x]')?.dataset.x;
      if (e.target === ov || x === 'close') ov.remove();
      if (x === 'copy') {
        try {
          await navigator.clipboard.writeText(`${this.design.name}\n` + lines.join('\n'));
          e.target.textContent = 'Copied ✓';
        } catch { e.target.textContent = 'Could not copy'; }
      }
    });
  }

  async dispose() {
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    this.root.removeEventListener('click', this.onClick);
    this.controls.dispose();
    this.renderer.dispose();
    this.pics.dispose();
    this.root.innerHTML = '';
  }
}
