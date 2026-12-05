// Latent: copies third-party browser modules from node_modules into app/vendor (no bundler).
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const nm = p => path.join(root, 'node_modules', p);
const out = p => path.join(root, 'app', 'vendor', p);

fs.rmSync(out(''), {recursive: true, force: true});
fs.mkdirSync(out('libraw'), {recursive: true});
fs.mkdirSync(out('libheif'), {recursive: true});

const copy = (from, to) => fs.copyFileSync(nm(from), out(to));

copy('preact/dist/preact.mjs', 'preact.mjs');
copy('preact/hooks/dist/hooks.mjs', 'preact-hooks.mjs');
copy('htm/dist/htm.mjs', 'htm.mjs');
copy('@preact/signals-core/dist/signals-core.mjs', 'signals-core.mjs');
copy('@preact/signals/dist/signals.mjs', 'signals.mjs');

for (const f of ['index.js', 'worker.js', 'libraw.js', 'libraw.wasm']) copy(`libraw-wasm/dist/${f}`, `libraw/${f}`);
copy('libraw-wasm/readme.md', 'libraw/README.md');
copy('libheif-js/libheif-wasm/libheif-bundle.mjs', 'libheif/libheif-bundle.mjs');
copy('libheif-js/libheif-wasm/LICENSE', 'libheif/LICENSE');

const pako = fs.readFileSync(nm('pako/dist/pako.js'), 'utf8');
const utif = fs.readFileSync(nm('utif2/UTIF.js'), 'utf8');
fs.writeFileSync(out('utif.mjs'),
  `const self = {};\n${pako.replace(/^/, '(function(){var module=undefined,exports=undefined,define=undefined;\n')}\n}).call(self);\nconst pako = self.pako;\n` +
  `const UTIF = (function(){var module=undefined,require=undefined;var self={pako};\n${utif}\nreturn self.UTIF;})();\nexport default UTIF;\n`);

for (const f of ['preact.mjs', 'preact-hooks.mjs', 'signals.mjs']) {
  const p = out(f);
  let s = fs.readFileSync(p, 'utf8');
  s = s.replace(/from\s*["']preact["']/g, 'from"./preact.mjs"')
       .replace(/from\s*["']preact\/hooks["']/g, 'from"./preact-hooks.mjs"')
       .replace(/from\s*["']@preact\/signals-core["']/g, 'from"./signals-core.mjs"');
  fs.writeFileSync(p, s);
}
console.log('vendor ok:', fs.readdirSync(out('')).join(' '));
