// Latent: the catalog. One SQLite file with folders, photos, develop settings, history, snapshots, collections and keywords.
import {DatabaseSync} from 'node:sqlite';
import path from 'node:path';

const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS folders(id INTEGER PRIMARY KEY, path TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS imports(id INTEGER PRIMARY KEY, ts TEXT, count INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS images(
  id INTEGER PRIMARY KEY,
  folder_id INTEGER NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  path TEXT NOT NULL, name TEXT NOT NULL, ext TEXT NOT NULL, size INTEGER, mtime REAL,
  captured TEXT, imported TEXT, import_id INTEGER,
  width INTEGER, height INTEGER, make TEXT, model TEXT, lens TEXT, iso INTEGER, shutter REAL, aperture REAL, focal REAL,
  gps_lat REAL, gps_lon REAL,
  rating INTEGER DEFAULT 0, flag INTEGER DEFAULT 0, label TEXT DEFAULT '', title TEXT DEFAULT '', caption TEXT DEFAULT '',
  settings TEXT, edited INTEGER DEFAULT 0, edited_at TEXT, preview_ver INTEGER DEFAULT 0,
  master_id INTEGER REFERENCES images(id) ON DELETE CASCADE, copy_name TEXT, quick INTEGER DEFAULT 0, missing INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS images_folder ON images(folder_id);
CREATE INDEX IF NOT EXISTS images_path ON images(path);
CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY, image_id INTEGER NOT NULL REFERENCES images(id) ON DELETE CASCADE, name TEXT, settings TEXT, ts TEXT);
CREATE INDEX IF NOT EXISTS history_image ON history(image_id);
CREATE TABLE IF NOT EXISTS snapshots(id INTEGER PRIMARY KEY, image_id INTEGER NOT NULL REFERENCES images(id) ON DELETE CASCADE, name TEXT, settings TEXT, ts TEXT);
CREATE TABLE IF NOT EXISTS collections(id INTEGER PRIMARY KEY, name TEXT NOT NULL, parent_id INTEGER, kind TEXT DEFAULT 'collection', rules TEXT, pos INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS collection_images(collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE, image_id INTEGER NOT NULL REFERENCES images(id) ON DELETE CASCADE, PRIMARY KEY(collection_id, image_id));
CREATE TABLE IF NOT EXISTS keywords(id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL COLLATE NOCASE);
CREATE TABLE IF NOT EXISTS image_keywords(image_id INTEGER NOT NULL REFERENCES images(id) ON DELETE CASCADE, keyword_id INTEGER NOT NULL REFERENCES keywords(id) ON DELETE CASCADE, PRIMARY KEY(image_id, keyword_id));
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT);
`;

const LIST_COLS = 'id, folder_id, path, name, ext, size, captured, imported, import_id, width, height, make, model, lens, iso, shutter, aperture, focal, gps_lat, gps_lon, rating, flag, label, title, caption, edited, edited_at, preview_ver, master_id, copy_name, quick, missing, orientation';
const UPDATABLE = new Set(['rating', 'flag', 'label', 'title', 'caption', 'quick', 'width', 'height', 'lens', 'missing', 'preview_ver']);
const HISTORY_LIMIT = 300;

export class Catalog {
  constructor(file) {
    this.file = file;
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON;');
    this.migrate();
    this.stmts = new Map();
    this.onSettings = null;
  }

  q(sql) {
    let s = this.stmts.get(sql);
    if (!s) {s = this.db.prepare(sql); this.stmts.set(sql, s);}
    return s;
  }

  tx(fn) {
    this.db.exec('BEGIN');
    try {const r = fn(); this.db.exec('COMMIT'); return r;} catch (e) {this.db.exec('ROLLBACK'); throw e;}
  }

  migrate() {
    const v = this.db.prepare('PRAGMA user_version').get().user_version;
    if (v < 1) {this.db.exec(SCHEMA_V1); this.db.exec('PRAGMA user_version=1');}
    if (v < 2) {
      try {this.db.exec('ALTER TABLE images ADD COLUMN orientation INTEGER DEFAULT 1');} catch {}
      this.db.exec('PRAGMA user_version=2');
    }
  }

  close() {try {this.db.close();} catch {}}

  all() {return this.q(`SELECT ${LIST_COLS} FROM images`).all();}
  one(id) {return this.q(`SELECT ${LIST_COLS} FROM images WHERE id=?`).get(id);}
  byIds(ids) {return ids.map(id => this.one(id)).filter(Boolean);}
  folders() {return this.q('SELECT f.id, f.path, (SELECT COUNT(*) FROM images i WHERE i.folder_id=f.id) AS count FROM folders f ORDER BY f.path').all();}
  hasPath(p) {return !!this.q('SELECT 1 FROM images WHERE path=? LIMIT 1').get(p);}
  findDuplicate(name, size) {return this.q('SELECT id, path FROM images WHERE name=? AND size=? AND master_id IS NULL LIMIT 1').get(name, size);}
  lastImport() {return this.q('SELECT id, ts, count FROM imports ORDER BY id DESC LIMIT 1').get() || null;}

  folderId(dir) {
    const row = this.q('SELECT id FROM folders WHERE path=?').get(dir);
    if (row) return row.id;
    return Number(this.q('INSERT INTO folders(path) VALUES(?)').run(dir).lastInsertRowid);
  }

  beginImport() {return Number(this.q('INSERT INTO imports(ts, count) VALUES(?, 0)').run(new Date().toISOString()).lastInsertRowid);}
  finishImport(id, count) {
    if (!count) this.q('DELETE FROM imports WHERE id=?').run(id);
    else this.q('UPDATE imports SET count=? WHERE id=?').run(count, id);
  }

  addImage(r) {
    const fid = this.folderId(path.dirname(r.path));
    const info = this.q(`INSERT INTO images(folder_id, path, name, ext, size, mtime, captured, imported, import_id, width, height, make, model, lens, iso, shutter, aperture, focal, gps_lat, gps_lon, rating, flag, label, title, caption, settings, edited, edited_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      fid, r.path, r.name, r.ext, r.size ?? null, r.mtime ?? null, r.captured ?? null, new Date().toISOString(), r.import_id ?? null,
      r.width ?? null, r.height ?? null, r.make ?? null, r.model ?? null, r.lens ?? null, r.iso ?? null, r.shutter ?? null, r.aperture ?? null, r.focal ?? null,
      r.gps_lat ?? null, r.gps_lon ?? null, r.rating || 0, r.flag || 0, r.label || '', r.title || '', r.caption || '',
      r.settings ? JSON.stringify(r.settings) : null, r.settings ? 1 : 0, r.settings ? new Date().toISOString() : null);
    const id = Number(info.lastInsertRowid);
    if (r.orientation > 1) this.q('UPDATE images SET orientation=? WHERE id=?').run(r.orientation, id);
    this.pushHistory(id, r.historyName || 'Import', r.settings || {});
    if (r.keywords?.length) this.setKeywords([id], r.keywords, 'add');
    return id;
  }

  update(ids, fields) {
    const keys = Object.keys(fields).filter(k => UPDATABLE.has(k));
    if (!keys.length) return 0;
    const st = this.q(`UPDATE images SET ${keys.map(k => k + '=?').join(', ')} WHERE id=?`);
    this.tx(() => {for (const id of ids) st.run(...keys.map(k => fields[k]), id);});
    if (this.onMeta) for (const id of ids) this.onMeta(id);
    return ids.length;
  }

  getSettings(id) {
    const r = this.q('SELECT settings FROM images WHERE id=?').get(id);
    return r?.settings ? JSON.parse(r.settings) : null;
  }

  setSettings(id, settings, historyName = null) {
    const now = new Date().toISOString();
    const edited = settings && Object.keys(settings).length ? 1 : 0;
    this.q('UPDATE images SET settings=?, edited=?, edited_at=? WHERE id=?').run(settings ? JSON.stringify(settings) : null, edited, now, id);
    let h = null;
    if (historyName) h = this.pushHistory(id, historyName, settings || {});
    this.onSettings?.(id);
    return h;
  }

  setSettingsMany(items) {
    const out = [];
    this.tx(() => {for (const {id, settings, name} of items) out.push(this.setSettings(id, settings, name));});
    return out;
  }

  pushHistory(id, name, settings) {
    const ts = new Date().toISOString();
    const r = this.q('INSERT INTO history(image_id, name, settings, ts) VALUES(?,?,?,?)').run(id, name, JSON.stringify(settings), ts);
    const n = this.q('SELECT COUNT(*) AS n FROM history WHERE image_id=?').get(id).n;
    if (n > HISTORY_LIMIT) this.q('DELETE FROM history WHERE id IN (SELECT id FROM history WHERE image_id=? ORDER BY id LIMIT ?)').run(id, n - HISTORY_LIMIT);
    return {id: Number(r.lastInsertRowid), name, ts, settings};
  }
  history(id) {return this.q('SELECT id, name, settings, ts FROM history WHERE image_id=? ORDER BY id').all(id).map(r => ({...r, settings: JSON.parse(r.settings)}));}
  truncateHistory(id, afterHistoryId) {this.q('DELETE FROM history WHERE image_id=? AND id>?').run(id, afterHistoryId);}
  clearHistory(id) {this.q('DELETE FROM history WHERE image_id=?').run(id);}

  snapshots(id) {return this.q('SELECT id, name, settings, ts FROM snapshots WHERE image_id=? ORDER BY id').all(id).map(r => ({...r, settings: JSON.parse(r.settings)}));}
  addSnapshot(id, name, settings) {return Number(this.q('INSERT INTO snapshots(image_id, name, settings, ts) VALUES(?,?,?,?)').run(id, name, JSON.stringify(settings), new Date().toISOString()).lastInsertRowid);}
  renameSnapshot(sid, name) {this.q('UPDATE snapshots SET name=? WHERE id=?').run(name, sid);}
  deleteSnapshot(sid) {this.q('DELETE FROM snapshots WHERE id=?').run(sid);}

  virtualCopy(id) {
    const m = this.q('SELECT * FROM images WHERE id=?').get(id);
    if (!m) return null;
    const masterId = m.master_id || m.id;
    const n = this.q('SELECT COUNT(*) AS n FROM images WHERE master_id=?').get(masterId).n;
    const r = this.q(`INSERT INTO images(folder_id, path, name, ext, size, mtime, captured, imported, import_id, width, height, make, model, lens, iso, shutter, aperture, focal, gps_lat, gps_lon, rating, flag, label, title, caption, settings, edited, edited_at, master_id, copy_name)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,'',?,?,?,?,?,?,?)`).run(
      m.folder_id, m.path, m.name, m.ext, m.size, m.mtime, m.captured, m.imported, m.import_id, m.width, m.height, m.make, m.model, m.lens, m.iso, m.shutter, m.aperture, m.focal,
      m.gps_lat, m.gps_lon, m.title, m.caption, m.settings, m.edited, m.edited_at, masterId, `Copy ${n + 1}`);
    const nid = Number(r.lastInsertRowid);
    this.q('UPDATE images SET orientation=? WHERE id=?').run(m.orientation || 1, nid);
    for (const k of this.q('SELECT keyword_id FROM image_keywords WHERE image_id=?').all(id)) this.q('INSERT OR IGNORE INTO image_keywords VALUES(?,?)').run(nid, k.keyword_id);
    if (m.settings) this.pushHistory(nid, 'Virtual Copy', JSON.parse(m.settings));
    return nid;
  }

  remove(ids) {
    this.tx(() => {for (const id of ids) this.q('DELETE FROM images WHERE id=?').run(id);});
    this.q('DELETE FROM folders WHERE id NOT IN (SELECT DISTINCT folder_id FROM images)').run();
    return ids.length;
  }

  removeFolder(fid) {
    const ids = this.q('SELECT id FROM images WHERE folder_id=?').all(fid).map(r => r.id);
    this.remove(ids);
    this.q('DELETE FROM folders WHERE id=?').run(fid);
    return ids;
  }

  relocateFolder(fid, newDir) {
    const f = this.q('SELECT path FROM folders WHERE id=?').get(fid);
    if (!f) return 0;
    const rows = this.q('SELECT id, name FROM images WHERE folder_id=?').all(fid);
    this.tx(() => {
      this.q('UPDATE folders SET path=? WHERE id=?').run(newDir, fid);
      for (const r of rows) this.q('UPDATE images SET path=?, missing=0 WHERE id=?').run(path.join(newDir, r.name), r.id);
    });
    return rows.length;
  }

  collections() {return this.q('SELECT id, name, parent_id, kind, rules, pos FROM collections ORDER BY pos, name').all().map(c => ({...c, rules: c.rules ? JSON.parse(c.rules) : null}));}
  collectionMembers() {return this.q('SELECT collection_id, image_id FROM collection_images').all();}
  createCollection({name, parent_id = null, kind = 'collection', rules = null, ids = []}) {
    const cid = Number(this.q('INSERT INTO collections(name, parent_id, kind, rules) VALUES(?,?,?,?)').run(name, parent_id, kind, rules ? JSON.stringify(rules) : null).lastInsertRowid);
    if (ids.length) this.addToCollection(cid, ids);
    return cid;
  }
  updateCollection(cid, {name, rules, parent_id}) {
    if (name != null) this.q('UPDATE collections SET name=? WHERE id=?').run(name, cid);
    if (rules !== undefined) this.q('UPDATE collections SET rules=? WHERE id=?').run(rules ? JSON.stringify(rules) : null, cid);
    if (parent_id !== undefined) this.q('UPDATE collections SET parent_id=? WHERE id=?').run(parent_id, cid);
  }
  deleteCollection(cid) {
    for (const c of this.q('SELECT id FROM collections WHERE parent_id=?').all(cid)) this.deleteCollection(c.id);
    this.q('DELETE FROM collections WHERE id=?').run(cid);
  }
  addToCollection(cid, ids) {const st = this.q('INSERT OR IGNORE INTO collection_images VALUES(?,?)'); this.tx(() => {for (const id of ids) st.run(cid, id);});}
  removeFromCollection(cid, ids) {const st = this.q('DELETE FROM collection_images WHERE collection_id=? AND image_id=?'); this.tx(() => {for (const id of ids) st.run(cid, id);});}

  keywords() {return this.q('SELECT k.id, k.name, (SELECT COUNT(*) FROM image_keywords ik WHERE ik.keyword_id=k.id) AS count FROM keywords k ORDER BY k.name COLLATE NOCASE').all();}
  imageKeywords() {return this.q('SELECT image_id, keyword_id FROM image_keywords').all();}
  keywordsOf(id) {return this.q('SELECT k.name FROM keywords k JOIN image_keywords ik ON ik.keyword_id=k.id WHERE ik.image_id=? ORDER BY k.name COLLATE NOCASE').all(id).map(r => r.name);}
  keywordId(name) {
    const n = name.trim();
    const r = this.q('SELECT id FROM keywords WHERE name=?').get(n);
    if (r) return r.id;
    return Number(this.q('INSERT INTO keywords(name) VALUES(?)').run(n).lastInsertRowid);
  }
  setKeywords(ids, names, mode = 'add') {
    const kids = names.map(n => n.trim()).filter(Boolean).map(n => this.keywordId(n));
    this.tx(() => {
      for (const id of ids) {
        if (mode === 'replace') this.q('DELETE FROM image_keywords WHERE image_id=?').run(id);
        for (const k of kids) {
          if (mode === 'remove') this.q('DELETE FROM image_keywords WHERE image_id=? AND keyword_id=?').run(id, k);
          else this.q('INSERT OR IGNORE INTO image_keywords VALUES(?,?)').run(id, k);
        }
      }
    });
    this.q('DELETE FROM keywords WHERE id NOT IN (SELECT DISTINCT keyword_id FROM image_keywords)').run();
    if (this.onMeta) for (const id of ids) this.onMeta(id);
  }
  renameKeyword(kid, name) {this.q('UPDATE keywords SET name=? WHERE id=?').run(name.trim(), kid);}
  deleteKeyword(kid) {this.q('DELETE FROM keywords WHERE id=?').run(kid);}

  meta(k) {return this.q('SELECT v FROM meta WHERE k=?').get(k)?.v ?? null;}
  setMeta(k, v) {this.q('INSERT INTO meta(k, v) VALUES(?, ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, v);}

  sidecarInfo(id) {
    const r = this.q('SELECT id, path, ext, settings, rating, flag, label, title, caption, master_id FROM images WHERE id=?').get(id);
    if (!r) return null;
    return {...r, settings: r.settings ? JSON.parse(r.settings) : {}, keywords: this.keywordsOf(id)};
  }
}
