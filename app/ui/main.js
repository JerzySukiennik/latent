// Latent: renderer entry. Loads settings and the catalog, wires theme and language, opens photos in Develop and starts the preview builder.
import {html, render, effect, untracked} from './h.js';
import {App} from './app.js';
import {api, info, prefs, module, active, visible, thumbSize, loadCatalog, ensureActive, refreshRows, isMac, toast} from './store.js';
import {lang, t} from './i18n.js';
import {openImage, flushPreview} from './devstate.js';
import {view} from './devview.js';
import {enqueueMissing} from './previews.js';
import {loadPresets} from './presetstore.js';

async function boot() {
  const [inf, p] = await Promise.all([api.invoke('app:info'), api.invoke('prefs:get')]);
  info.value = inf;
  prefs.value = p;
  document.body.classList.add(isMac ? 'mac' : 'win');
  effect(() => {
    const pr = prefs.value;
    document.body.dataset.theme = pr.theme || 'C';
    lang.value = pr.lang || 'en';
    document.documentElement.lang = lang.value;
  });
  if (p.ui?.thumbSize) thumbSize.value = p.ui.thumbSize;
  await loadCatalog();
  loadPresets();
  ensureActive();
  render(html`<${App}/>`, document.getElementById('root'));
  effect(() => {
    const m = module.value, id = active.value;
    untracked(() => {
      if (m !== 'develop' || id == null) {if (m !== 'develop') flushPreview(); return;}
      openImage(id).then(() => {
        const vis = visible.value;
        const i = vis.findIndex(r => r.id === id);
        view.prefetch(vis[i + 1]);
      });
    });
  });
  enqueueMissing();
  if (inf.smoke) import('./smoke.js').then(m => m.smoke(inf.smoke));
  setTimeout(() => api.invoke('catalog:checkMissing').then(ids => {if (ids.length) refreshRows(ids);}).catch(() => {}), 4000);
  window.addEventListener('beforeunload', () => {flushPreview();});
}

boot().catch(e => {
  console.error(e);
  document.getElementById('root').textContent = 'Latent could not start: ' + (e.message || e);
});
