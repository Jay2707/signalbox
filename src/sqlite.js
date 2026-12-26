import { DatabaseSync } from 'node:sqlite';

export function openDisk(file) {
  const sql = new DatabaseSync(file);
  sql.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS docs (col TEXT, id TEXT, body TEXT NOT NULL, PRIMARY KEY (col, id));
    CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY, run TEXT NOT NULL, body TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS events_run ON events (run);
  `);
  const q = {
    load: sql.prepare('SELECT col, body FROM docs ORDER BY rowid'),
    put: sql.prepare('INSERT INTO docs VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET body = excluded.body'),
    del: sql.prepare('DELETE FROM docs WHERE col = ? AND id = ?'),
    add: sql.prepare('INSERT INTO events (run, body) VALUES (?, ?)'),
    events: sql.prepare('SELECT body FROM events WHERE run = ? ORDER BY seq'),
    drop: sql.prepare('DELETE FROM events WHERE run = ?'),
  };
  return {
    load: () => q.load.all().map(r => [r.col, JSON.parse(r.body)]),
    put: (c, doc) => q.put.run(c, doc.id, JSON.stringify(doc)),
    del: (c, id) => q.del.run(c, id),
    addEvent: (run, e) => q.add.run(run, JSON.stringify(e)),
    events: run => q.events.all(run).map(r => JSON.parse(r.body)),
    dropEvents: run => q.drop.run(run),
    close: () => sql.close(),
  };
}
