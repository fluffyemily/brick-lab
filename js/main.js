import { listDesigns, getDesign, putDesign, newId } from './store.js';
import { Studio } from './studio.js';
import { Instructions } from './instructions.js';
import { baseIcon } from './bases.js';

const app = document.getElementById('app');
let studio = null; // whichever screen is open (studio or instructions)

export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const BASEPLATES = [
  { id: 'small', label: 'Small', w: 16, d: 16, hint: 'Cars & bikes' },
  { id: 'medium', label: 'Medium', w: 24, d: 24, hint: 'Trucks & boats' },
  { id: 'big', label: 'Big', w: 32, d: 32, hint: 'Buildings & planes' },
  { id: 'road', label: 'Road', w: 32, d: 32, hint: 'Race tracks & cities', kind: 'straight' },
];

async function route() {
  if (studio) { await studio.dispose(); studio = null; }
  const m = location.hash.match(/^#\/build\/(.+)$/);
  if (m) return openStudio(decodeURIComponent(m[1]));
  const mk = location.hash.match(/^#\/make\/(.+)$/);
  if (mk) return openMake(decodeURIComponent(mk[1]));
  return showHome();
}

async function showHome() {
  const designs = await listDesigns();
  app.innerHTML = `
    <div class="home">
      <header class="home-head">
        <div class="logo"><span class="logo-brick"></span>Brick Lab</div>
        <h1>My Creations</h1>
      </header>
      <main class="gallery">
        <button class="card new" data-act="new">
          <span class="plus">+</span>
          <span class="card-name">New Build</span>
        </button>
        ${designs.map(d => `
          <button class="card" data-open="${esc(d.id)}">
            ${d.thumb ? `<img src="${d.thumb}" alt="">` : `<span class="empty-thumb">🧱</span>`}
            <span class="card-name">${esc(d.name)}</span>
          </button>`).join('')}
      </main>
    </div>`;
  app.querySelector('[data-act="new"]').onclick = pickBaseplate;
  app.querySelectorAll('[data-open]').forEach(b => {
    b.onclick = () => { location.hash = '#/build/' + encodeURIComponent(b.dataset.open); };
  });
}

function pickBaseplate() {
  const ov = document.createElement('div');
  ov.className = 'modal';
  ov.innerHTML = `
    <div class="sheet">
      <h2>How big is your baseplate?</h2>
      <div class="plates">
        ${BASEPLATES.map(p => `
          <button class="plate-pick" data-plate="${p.id}">
            ${p.kind ? `<span class="plate-pic road">${baseIcon(p.kind)}</span>` : `<span class="plate-pic" style="--s:${p.w}"></span>`}
            <b>${p.label}</b>
            <small>${p.hint}</small>
          </button>`).join('')}
      </div>
      <button class="link" data-act="cancel">Not now</button>
    </div>`;
  document.body.appendChild(ov);
  ov.addEventListener('click', async e => {
    const btn = e.target.closest('[data-plate],[data-act]');
    if (!btn && e.target !== ov) return;
    if (!btn || btn.dataset.act === 'cancel') return ov.remove();
    const p = BASEPLATES.find(x => x.id === btn.dataset.plate);
    const count = (await listDesigns()).length;
    const design = {
      id: newId(), name: `Build ${count + 1}`, w: p.w, d: p.d, blocks: [],
      plates: [{ i: 0, j: 0, kind: p.kind || 'green', rot: 0 }],
      created: Date.now(), updated: Date.now(), thumb: null,
    };
    await putDesign(design);
    ov.remove();
    location.hash = '#/build/' + encodeURIComponent(design.id);
  });
}

async function openStudio(id) {
  const design = await getDesign(id);
  if (!design) { location.hash = '#/'; return; }
  app.innerHTML = '';
  studio = new Studio(app, design, {
    onSave: putDesign,
    onHome: () => { location.hash = '#/'; },
    onMake: () => { location.hash = '#/make/' + encodeURIComponent(id); },
  });
  window.__studio = studio; // handy for debugging
}

async function openMake(id) {
  const design = await getDesign(id);
  if (!design) { location.hash = '#/'; return; }
  app.innerHTML = '';
  studio = new Instructions(app, design, {
    onSave: putDesign,
    onHome: () => { location.hash = '#/'; },
    onEdit: () => { location.hash = '#/build/' + encodeURIComponent(id); },
  });
  window.__studio = studio;
}

window.addEventListener('hashchange', route);
document.addEventListener('contextmenu', e => e.preventDefault());
route();

// Offline support (skipped while testing on this computer so changes show up straight away).
const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
if ('serviceWorker' in navigator && !isLocal) navigator.serviceWorker.register('sw.js').catch(() => {});
