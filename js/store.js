// Saves designs on the tablet itself (IndexedDB). No accounts, no internet.
const DB_NAME = 'brick-lab';
const STORE = 'designs';

let dbPromise = null;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx(mode, fn) {
  return db().then(d => new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req && req.result);
    t.onerror = () => reject(t.error);
  }));
}

export async function listDesigns() {
  const all = (await tx('readonly', s => s.getAll())) || [];
  return all.sort((a, b) => b.updated - a.updated);
}
export const getDesign = id => tx('readonly', s => s.get(id));
export const putDesign = design => tx('readwrite', s => s.put(design));

export function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}
