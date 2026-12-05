// Latent: updates from GitHub Releases. Windows uses electron-updater (NSIS); macOS swaps the app bundle from the release zip.
import {app, net} from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import {spawn, execFile} from 'node:child_process';
import updaterPkg from 'electron-updater';

export const REPO = 'JerzySukiennik/latent';
const {autoUpdater} = updaterPkg;

function newer(a, b) {
  const pa = a.replace(/^v/, '').split('.').map(Number), pb = b.replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) {if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);}
  return false;
}

export class Updater {
  constructor(notify) {
    this.notify = notify;
    this.state = {status: 'idle'};
    this.mac = process.platform === 'darwin';
    if (!this.mac && app.isPackaged) {
      autoUpdater.autoDownload = true;
      autoUpdater.autoInstallOnAppQuit = true;
      autoUpdater.on('update-available', i => this.set({status: 'downloading', version: i.version}));
      autoUpdater.on('update-not-available', () => this.set({status: 'current'}));
      autoUpdater.on('download-progress', p => this.set({status: 'downloading', progress: p.percent / 100, version: this.state.version}));
      autoUpdater.on('update-downloaded', i => this.set({status: 'ready', version: i.version}));
      autoUpdater.on('error', e => this.set({status: 'error', error: String(e?.message || e)}));
    }
  }

  set(s) {this.state = s; this.notify?.(s);}

  async check(manual = false) {
    if (!app.isPackaged) {this.set({status: 'dev'}); return this.state;}
    if (!this.mac) {
      try {await autoUpdater.checkForUpdates();} catch (e) {this.set({status: 'error', error: String(e?.message || e)});}
      return this.state;
    }
    try {
      this.set({status: 'checking'});
      const res = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {headers: {'Accept': 'application/vnd.github+json', 'User-Agent': 'Latent-Updater'}});
      if (!res.ok) throw new Error('GitHub ' + res.status);
      const rel = await res.json();
      const v = String(rel.tag_name || '').replace(/^v/, '');
      if (!v || !newer(v, app.getVersion())) {this.set({status: 'current'}); return this.state;}
      const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
      const asset = (rel.assets || []).find(a => /mac.*\.zip$/i.test(a.name) && a.name.includes(arch)) || (rel.assets || []).find(a => /mac.*\.zip$/i.test(a.name));
      if (!asset) {this.set({status: 'current'}); return this.state;}
      this.set({status: 'downloading', version: v, progress: 0});
      const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'latent-update-'));
      const zip = path.join(dir, 'update.zip');
      const r = await net.fetch(asset.browser_download_url);
      if (!r.ok) throw new Error('Download ' + r.status);
      const total = Number(r.headers.get('content-length')) || asset.size || 0;
      const out = fs.createWriteStream(zip);
      let got = 0;
      const reader = r.body.getReader();
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        got += value.length;
        if (!out.write(Buffer.from(value))) await new Promise(res => out.once('drain', res));
        if (total) this.set({status: 'downloading', version: v, progress: got / total});
      }
      await new Promise(res => out.end(res));
      await new Promise((res, rej) => execFile('/usr/bin/ditto', ['-x', '-k', zip, dir], e => e ? rej(e) : res()));
      const bundle = (await fsp.readdir(dir)).find(n => n.endsWith('.app'));
      if (!bundle) throw new Error('No app in update');
      this.pending = {dir, bundle: path.join(dir, bundle), version: v};
      this.set({status: 'ready', version: v});
    } catch (e) {
      this.set({status: manual ? 'error' : 'idle', error: String(e?.message || e)});
    }
    return this.state;
  }

  install() {
    if (!this.mac) {autoUpdater.quitAndInstall(false, true); return;}
    if (!this.pending) return;
    const exe = app.getPath('exe');
    const m = exe.match(/^(.*?\.app)\//);
    if (!m) return;
    const target = m[1];
    const script = `while kill -0 ${process.pid} 2>/dev/null; do sleep 0.3; done
rm -rf "${target}.old" && mv "${target}" "${target}.old" && /usr/bin/ditto "${this.pending.bundle}" "${target}" && rm -rf "${target}.old"
/usr/bin/xattr -dr com.apple.quarantine "${target}" 2>/dev/null
open "${target}"
rm -rf "${this.pending.dir}"`;
    spawn('/bin/sh', ['-c', script], {detached: true, stdio: 'ignore'}).unref();
    app.quit();
  }
}
