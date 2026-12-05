# Latent

A classic RAW photo developer and catalog for macOS and Windows, modelled on the Library / Develop workflow of a desktop photo editor. Nondestructive: originals are never touched, edits live in a SQLite catalog and in XMP sidecars.

Download: [latent.gzowo.fun](https://latent.gzowo.fun)

## Features

- **Import** from memory cards and folders: add in place or copy into dated folders, skip duplicates and RAW+JPEG twins, apply a preset and keywords while importing, embedded or standard previews.
- **Library**: grid, loupe, compare and survey views, filmstrip, flags, stars and colour labels, filter bar, folders, collections and smart collections, quick collection, keywords, metadata, virtual copies, folder sync.
- **Develop**: white balance (picker, presets, temperature and tint), exposure and tone, presence, parametric and point tone curves, colour mixer with targeted adjustment, colour grading, detail, lens corrections, transform, effects, calibration, crop and straighten, before / after, clipping warnings, history, snapshots, copy, paste and sync settings.
- **Presets**: built-in packs, your own presets in groups with hover preview and amount, import of `.xmp` and `.lrtemplate` presets.
- **Export**: JPEG, PNG, TIFF 16-bit or original; sRGB, Display P3, Adobe RGB, Rec.2020; resize, output sharpening, metadata, watermark, a "Shot on" frame or a before / after card, file names from Claude (optional, needs an Anthropic API key), export presets.
- **Engine**: LibRaw (WASM) for RAW files, libheif for HEIC, a linear Rec.2020 WebGL2 pipeline, settings stored under Camera Raw names so XMP sidecars stay readable by other tools.
- Four interface themes, English and Polish, auto updates from GitHub Releases.

## Run from source

```bash
npm install
npm start
```

`npm run vendor` refreshes the browser modules in `app/vendor` from `node_modules`.

## Build

```bash
npm run dist:mac
npm run dist:win
```

Tagging `vX.Y.Z` runs the release workflow, which builds both platforms and publishes them to GitHub Releases. The apps are not notarised: on macOS open System Settings, Privacy & Security and click Open Anyway the first time; on Windows choose More info, Run anyway.

## Optional AI file names

Export can name files with Claude. The main process reads the key from `ANTHROPIC_API_KEY`; the key never reaches the page.

## Third-party code

LibRaw (LGPL 2.1 / CDDL 1.0) via libraw-wasm, libheif (LGPL 3.0) via libheif-js, UTIF2 and pako (MIT), Preact, htm and Preact Signals (MIT), ExifReader (MPL 2.0), electron-updater (MIT), Anthropic SDK (MIT). Their licence files ship in `app/vendor` and `node_modules`.

## Licence

MIT
