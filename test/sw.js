// Files are stored encrypted (d/*.bin). With the key from the password page this worker decrypts them on the device.
const BOX = 'enc-test', ROOT = new URL('./', location).href, enc = new TextEncoder();
let key, table, loading, filling;
const db = () => new Promise((ok, no) => { const r = indexedDB.open('gate', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const saved = async () => { const d = await db(), v = await new Promise(ok => { const r = d.transaction('k').objectStore('k').get('key'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(); }); d.close(); return v; };
const plain = (buffer, name) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: buffer.slice(0, 12), additionalData: enc.encode(name) }, key, buffer.slice(12));
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(Error('slow')), ms))]);

// the list of files: fresh when there is a connection, the last known one otherwise
async function load() {
  key = await saved(); if (!key) return table = null;
  const box = await caches.open(BOX), old = await box.match('t.bin');
  let r; try { r = await within(fetch('t.bin', { cache: 'no-store' }), old ? 4000 : 30000); if (!r.ok) throw 0; } catch { r = null; }
  try {
    const list = JSON.parse(new TextDecoder().decode(await plain(await (r ? r.clone() : old).arrayBuffer(), 't')));
    if (r) { await box.put('t.bin', r); const now = new Set(Object.values(list).map(f => f[0])); for (const q of await box.keys()) { const id = q.url.match(/\/d\/(\w+)\.bin$/)?.[1]; if (id && !now.has(id)) await box.delete(q); } }
    return table = list;
  } catch { key = null; return table = null; } // another password by now
}
const ready = fresh => { if (table && !fresh) return table; return loading ||= load().finally(() => { loading = null; }); };
async function stored(id) {
  const box = await caches.open(BOX), url = `d/${id}.bin`; let r = await box.match(url);
  if (!r) { r = await fetch(url); if (!r.ok) return null; await box.put(url, r.clone()); }
  return r;
}
async function open(path) {
  const f = table[path]; if (!f) return new Response('', { status: 404 });
  const r = await stored(f[0]); if (!r) return new Response('', { status: 502 });
  return new Response(await plain(await r.arrayBuffer(), f[0]), { headers: { 'Content-Type': f[1], 'Cache-Control': 'no-store' } });
}
// everything else is fetched quietly, so the app also opens without a connection
const fill = () => filling ||= (async () => { await new Promise(ok => setTimeout(ok, 5000)); const ids = Object.values(table || {}).map(f => f[0]); await Promise.all([0, 1, 2].map(async () => { while (ids.length) await stored(ids.shift()).catch(() => {}); })); })().catch(() => {}).finally(() => { filling = null; });

self.addEventListener('install', e => e.waitUntil(caches.open(BOX).then(c => c.add(new Request('./', { cache: 'reload' }))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('message', e => { if (e.data === 'forget') { key = table = null; } });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url); if (e.request.method !== 'GET' || !url.href.startsWith(ROOT) || url.href.startsWith(ROOT + 'test/')) return; // test/ is a version of its own
  const path = decodeURIComponent((url.origin + url.pathname).slice(ROOT.length)) || 'index.html';
  if (e.request.mode === 'navigate') {
    e.respondWith((async () => {
      if (await ready(true).catch(() => null)) { const r = await open('index.html').catch(() => null); if (r?.ok) { e.waitUntil(fill()); return r; } }
      return fetch(e.request).catch(() => caches.open(BOX).then(c => c.match('./')));
    })());
    return;
  }
  if (/^(sw\.js|t\.bin|c\.bin|manifest\.webmanifest|icons\/.*|d\/.*)$/.test(path)) return;
  e.respondWith((async () => await ready() ? open(path) : fetch(e.request))());
});
