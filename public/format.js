export const money = n => (n == null ? '–' : n === 0 ? '$0' : n < 0.01 ? '<$0.01' : `$${n < 100 ? n.toFixed(2) : Math.round(n).toLocaleString('en-US')}`);
export const count = n => (n < 1000 ? String(n) : n < 1e6 ? `${(n / 1000).toFixed(n < 1e4 ? 1 : 0)}K` : `${(n / 1e6).toFixed(1)}M`);
export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
export function span(ms) {
  if (ms == null) return '–';
  const s = Math.max(0, ms) / 1000;
  if (s < 10) return `${s.toFixed(1)}s`;
  if (s < 60) return `${Math.round(s)}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(Math.floor(s % 60)).padStart(2, '0')}s`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
}
const sameDay = (a, b) => a.toDateString() === b.toDateString();
export function when(t, now = Date.now()) {
  if (!t) return 'Never';
  const s = (now - t) / 1000;
  if (Math.abs(s) < 45) return 'just now';
  if (s > 0 && s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  const d = new Date(t), n = new Date(now), time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (sameDay(d, n)) return `today ${time}`;
  if (sameDay(d, new Date(now - 864e5))) return `yesterday ${time}`;
  if (sameDay(d, new Date(now + 864e5))) return `tomorrow ${time}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(d.getFullYear() !== n.getFullYear() && { year: 'numeric' }) })} ${time}`;
}
export const TRIGGERS = { manual: 'By hand', schedule: 'Schedule', webhook: 'Webhook', retry: 'Retry', workflow: 'Workflow step', test: 'Test', race: 'Race', batch: 'List', after: 'Another workflow', chat: 'Chat', judge: 'Judge', planner: 'Planner' };

export const clock = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
/** Minutes and seconds of a run, as on a player. */
export const mmss = ms => { const s = Math.max(0, Math.round(ms / 1000)); return s < 3600 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

/** The rows of a CSV file. With several columns, each row is JSON under the names of the first line, so that prompts can use {{input.name}}. */
export function csvRows(text) {
  const t = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'), top = t.split('\n')[0], many = c => top.split(c).length;
  const sep = [',', ';', '\t'].sort((a, b) => many(b) - many(a))[0], rows = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) { if (c !== '"') cell += c; else if (t[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === sep || c === '\n') { rows.at(-1).push(cell.trim()); cell = ''; if (c === '\n') rows.push([]); }
    else cell += c;
  }
  rows.at(-1).push(cell.trim());
  const [head = [], ...rest] = rows.filter(r => r.some(Boolean));
  return head.length < 2 ? [head, ...rest].map(r => r.join(', ')) : rest.map(r => JSON.stringify(Object.fromEntries(head.map((h, i) => [h || `column ${i + 1}`, r[i] ?? '']))));
}
/** The columns of a row that came from a CSV file, or null for plain text. */
export const fields = input => { try { const o = JSON.parse(input); return o && typeof o === 'object' && !Array.isArray(o) ? o : null; } catch { return null; } };
export const rowName = input => { const f = fields(input); return f ? Object.values(f).join(', ') : String(input).split('\n')[0]; };
/** Text for a spreadsheet. A leading quote keeps cells that look like formulas from being run by it. */
export const csvOf = rows => rows.map(r => r.map(v => { const s = String(v ?? ''); return `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`; }).join(',')).join('\r\n');
