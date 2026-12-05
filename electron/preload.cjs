// Latent: preload bridge. Exposes a small invoke/on API to the page.
const {contextBridge, ipcRenderer, webUtils} = require('electron');

const INVOKE = /^(app|prefs|cat|previews|import|folder|catalog|dialog|shell|fs|presets|xmp|win|menu|update|ai|smoke):?/;
const EVENTS = new Set(['menu', 'import:progress', 'update:state', 'win:fullscreen']);

contextBridge.exposeInMainWorld('latent', {
  platform: process.platform,
  invoke: (ch, ...args) => {
    if (!INVOKE.test(ch)) return Promise.reject(new Error('Blocked channel ' + ch));
    return ipcRenderer.invoke(ch, ...args);
  },
  on: (ch, fn) => {
    if (!EVENTS.has(ch)) return () => {};
    const h = (e, ...a) => fn(...a);
    ipcRenderer.on(ch, h);
    return () => ipcRenderer.removeListener(ch, h);
  },
  pathForFile: f => {try {return webUtils.getPathForFile(f);} catch {return '';}},
});
