/**
 * Document store kept in memory. `disk`, when given, loads it at start and receives every write.
 * Used as is by the tests and the browser demo.
 */
// shortcut: every document stays in memory, page runs from disk if you raise the kept-runs limit far past 1,000.
export function createDb(disk) {
  const cols = new Map();
  const events = new Map();
  const listeners = new Set();
  const col = name => { if (!cols.has(name)) cols.set(name, new Map()); return cols.get(name); };
  const tell = change => listeners.forEach(fn => fn(change));
  for (const [c, doc] of disk?.load() ?? []) col(c).set(doc.id, doc);

  return {
    get: (c, id) => col(c).get(id),
    all: c => [...col(c).values()],
    put(c, doc) { col(c).set(doc.id, doc); disk?.put(c, doc); tell({ type: 'put', col: c, doc }); return doc; },
    del(c, id) {
      if (!col(c).delete(id)) return;
      disk?.del(c, id);
      if (c === 'runs') { events.delete(id); disk?.dropEvents(id); }
      tell({ type: 'del', col: c, id });
    },
    addEvent(runId, e) {
      if (disk) return disk.addEvent(runId, e);
      if (!events.has(runId)) events.set(runId, []);
      events.get(runId).push(e);
    },
    events: runId => (disk ? disk.events(runId) : events.get(runId) ?? []),
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
