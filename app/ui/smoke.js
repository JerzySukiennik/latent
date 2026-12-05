// Latent: self-test for release builds. Imports a folder, develops a RAW, exports it with a frame and reports to the main process.
import {api, images, module, selectOnly, isRawRow, sep} from './store.js';
import {runImportPlan} from './dialogs.js';
import {view} from './devview.js';
import {exportPhotos} from './exporter.js';

const wait = ms => new Promise(r => setTimeout(r, ms));

function gpuName() {
  try {
    const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  } catch (e) {return 'no webgl2: ' + e.message;}
}

export async function smoke(dir) {
  const r = {ok: false, platform: api.platform, gpu: gpuName(), steps: []};
  const t0 = performance.now();
  const step = (name, extra = {}) => {r.steps.push({name, ms: Math.round(performance.now() - t0), ...extra}); console.log('[smoke]', name);};
  try {
    await wait(1500);
    const list = await api.invoke('import:scan', [dir + sep + 'src'], {});
    step('scan', {n: list.length});
    await runImportPlan({mode: 'add', files: list.filter(f => !f.duplicate).map(f => f.path)}, {previews: 'embedded'});
    step('import', {n: images.value.length});
    const raw = images.value.find(x => isRawRow(x)) || images.value[0];
    selectOnly(raw.id);
    module.value = 'develop';
    for (let i = 0; i < 240 && !view.r?.src; i++) await wait(500);
    if (!view.r?.src) throw new Error('develop did not load ' + raw.name);
    step('develop', {photo: raw.name, w: view.r.src.width, h: view.r.src.height});
    await wait(2500);
    const res = await exportPhotos([raw.id], {location: {where: 'folder', folder: dir + sep + 'out', sub: false}, frame: {style: 'frame'}, size: {resize: true, mode: 'long', long: 1600}, after: 'nothing'});
    step('export', res);
    r.ok = !!res?.written?.length && !res.errors?.length;
  } catch (e) {
    r.error = String(e?.stack || e);
  }
  await wait(1000);
  console.log('[smoke] done', JSON.stringify(r).slice(0, 300));
  await api.invoke('smoke:done', r);
}
