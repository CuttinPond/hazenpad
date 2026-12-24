/* sw.js: Hazenpad zonder internet. build.mjs vult versie en adressen in.
   In de cache komen alleen de pagina zelf, de iconen, de bibliotheken en de lettertypen.
   Gegevens van de loper komen hier nooit: die staan in localStorage en gaan niet over het net. */
const VERSIE = 'd98903460f';
const SCHIL = ['./', 'manifest.webmanifest', 'iconen/icoon-180.png', 'iconen/icoon-192.png', 'iconen/icoon-512.png', 'iconen/icoon-512-maskable.png'].map(p => new URL(p, self.registration.scope).href);
const NODIG = ["https://cdn.jsdelivr.net/npm/htm@3.1.1/preact/standalone.umd.js"];        // zonder deze bibliotheek start de app niet
const PAKKETTEN = ["https://cdn.jsdelivr.net/npm/htm@3.1.1/","https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/","https://cdn.jsdelivr.net/npm/tesseract.js-core@7.0.0/","https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/"]; // vaste versies, veranderen nooit
const LETTERS = "https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@400;600;700&family=Gabarito:wght@600;700;800;900&display=swap";
const WACHT = 2500;              // ms op het net wachten voordat de bewaarde pagina verschijnt

// Op naam.github.io kunnen meer projecten staan: alleen caches van deze map zijn van ons.
const VAN = 'hazenpad ' + new URL(self.registration.scope).pathname + ' ', APP = VAN + VERSIE, BIEB = VAN + 'bibliotheek';
const HUIS = SCHIL[0];

// ---------- installeren en opruimen ----------
self.addEventListener('install', e => e.waitUntil((async () => {
  const app = await caches.open(APP);
  try {
    await app.addAll(SCHIL.map(u => new Request(u, { cache: 'reload' }))); // langs de browsercache, anders komt er een oude pagina in
    if (!versieVan(await (await app.match(HUIS)).text())) throw new Error('dit is Hazenpad niet');
  } catch (fout) { await caches.delete(APP); throw fout } // de vorige versie blijft dan gewoon werken
  await Promise.all(NODIG.map(eerstBewaard));
  await letters().catch(() => {});
  await self.skipWaiting(); // mag meteen: de pagina is één bestand en haalt later niets meer van zijn eigen versie op
})()));

self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const naam of await caches.keys()) if (naam.startsWith(VAN) && naam !== APP && naam !== BIEB) await caches.delete(naam);
  const bieb = await caches.open(BIEB);
  for (const r of await bieb.keys()) if (!vanBieb(r.url)) await bieb.delete(r);
  await self.clients.claim();
  await meld();
})()));

/** De versie die in een pagina staat, of niets als het Hazenpad niet is (een storingspagina, een inlogscherm van een netwerk). */
const versieVan = tekst => /name="hazenpad-versie" content="([^"]+)"/.exec(tekst || '')?.[1];
/** Vertelt open pagina's welke versie klaarstaat; de pagina vergelijkt zelf (thuis.js). */
async function meld(wie) {
  const versie = versieVan(await (await (await caches.open(APP)).match(HUIS))?.text());
  if (versie) for (const c of wie ? [wie] : await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) if (c.url.startsWith(self.registration.scope)) c.postMessage({ hazenpad: 'versie', versie });
}
self.addEventListener('message', e => { if (e.data?.hazenpad === 'versie?' && e.source) e.waitUntil(meld(e.source)) });

// ---------- ophalen ----------
self.addEventListener('fetch', e => {
  const r = e.request, u = r.url.split(/[?#]/)[0];
  if (r.method !== 'GET') return;
  if (r.mode === 'navigate') { if (u === HUIS || u === HUIS + 'index.html') e.respondWith(pagina(e)); return }
  if (SCHIL.includes(u)) return e.respondWith(caches.open(APP).then(c => c.match(u)).then(b => b || fetch(r)));
  if (r.url === LETTERS) return e.respondWith(verfris(e, r.url));
  if (vanBieb(r.url)) e.respondWith(eerstBewaard(r.url).catch(() => fetch(r)));
});

/** De pagina: eerst het net. Duurt dat te lang, dan de bewaarde, en komt de nieuwe alsnog binnen dan melden we dat.
    We wachten op de héle pagina: buiten met één streepje bereik begint een antwoord vaak wel, maar komt het einde niet. */
async function pagina(e) {
  const app = await caches.open(APP), bewaard = await app.match(HUIS);
  let uitCache = false;
  const net = fetch(e.request.url, { cache: 'no-cache', redirect: 'manual' }).then(async r => {
    if (r.type === 'opaqueredirect') return r; // de site is verhuisd: meegaan
    if (!r.ok && !bewaard) return r;
    const tekst = r.ok ? await r.text() : '', maak = () => new Response(tekst, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    if (!versieVan(tekst)) { if (bewaard) throw new Error('net ' + r.status); return maak() }
    e.waitUntil(app.put(HUIS, maak()).then(() => uitCache && meld()).catch(() => {}));
    return maak();
  });
  if (!bewaard) return net;
  e.waitUntil(net.catch(() => {}));
  const traag = new Promise(ja => setTimeout(ja, WACHT)).then(() => { uitCache = true; return bewaard });
  return Promise.race([net, traag]).catch(() => bewaard);
}

const vanBieb = u => u.startsWith('https://fonts.gstatic.com/') || u === LETTERS || PAKKETTEN.some(p => u.startsWith(p));
async function haal(u) {
  const r = await fetch(u, { mode: 'cors', credentials: 'omit' });
  if (r.status === 200) await (await caches.open(BIEB)).put(u, r.clone()).catch(() => {}); // vol? dan zonder bewaren verder
  return r;
}
async function eerstBewaard(u) {
  const b = await (await caches.open(BIEB)).match(u, { ignoreVary: true });
  if (b) return b;
  const r = await haal(u);
  if (!r.ok) throw new Error(u + ' ' + r.status);
  return r;
}
async function verfris(e, u) {
  const b = await (await caches.open(BIEB)).match(u, { ignoreVary: true }), net = haal(u);
  if (!b) return net;
  e.waitUntil(net.catch(() => {}));
  return b;
}
/** Bij het eerste bezoek vast de lettertypen voor gewone Latijnse tekst bewaren. */
async function letters() {
  const css = await (await haal(LETTERS)).text();
  const nodig = (css.match(/@font-face\s*{[^}]*}/g) || []).filter(b => b.includes('U+0000-00FF')).map(b => /url\((https:[^)]+)\)/.exec(b)?.[1]);
  await Promise.all([...new Set(nodig.filter(Boolean))].map(eerstBewaard));
}
