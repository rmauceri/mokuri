const BASE = new URL('./',self.location.href);
const PREFIX = `p2b:${BASE.pathname}:`;
const CACHE = `${PREFIX}24`;
const SHELL = ['./','./index.html','./studio.css','./app.js','./output.js','./project.js',
  './separation.js','./regions.js','./contours.js','./interpret.js','./directional.js','./study-grid.js','./study-inks.js','./framing.js','./carving.js','./review.js','./worker.js','./manifest.json','./icon.svg','./icon-192.png','./icon-512.png',
  '../assets/palette-catalog.js','../block-plan-controls.js','../block-plan-controls.css','../block-plan-engine.js?p2b=3'].map(path=>new URL(path,BASE).href);
self.addEventListener('install',event=>{
  // Keep open workbenches on their current shell until their tabs close.
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(SHELL.map(url=>new Request(url,{cache:'reload'})))));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(PREFIX)&&k!==CACHE)
    .map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
  if (event.request.method!=='GET') return;
  const url=new URL(event.request.url);
  if (!SHELL.includes(url.href)) url.search='';
  if (!SHELL.includes(url.href)) return;
  event.respondWith(caches.open(CACHE).then(async cache=>(await cache.match(url.href)) || fetch(event.request)));
});
