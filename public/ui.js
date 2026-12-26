// Small shared components.
import { html, useEffect, useRef, useState } from './vendor/standalone.module.js';
import { DEMO, store } from './api.js';

const ICONS = {
  home: 'M3 10l7-6 7 6M5 9v8h10V9', workflows: 'M3 5h4l5 10h5M3 15h4l2-4M12 5h5', runs: 'M6 4l10 6-10 6z', agents: 'M10 10a3 3 0 100-6 3 3 0 000 6zM4 17c0-3 2.7-5 6-5s6 2 6 5',
  approvals: 'M7 2.5h6a1.5 1.5 0 011.5 1.5v12a1.5 1.5 0 01-1.5 1.5H7A1.5 1.5 0 015.5 16V4A1.5 1.5 0 017 2.5zM10 6h.01M10 10h.01M10 14h.01', triggers: 'M10 17a7 7 0 100-14 7 7 0 000 14zM10 6v4l3 2',
  memory: 'M4 4h5a2 2 0 011 .5A2 2 0 0111 4h5v11h-5a1.500 1.500 0 00-1 .5 1.500 1.500 0 00-1-.5H4zM10 5v10', tests: 'M3 5l1.500 1.500L7 4M3 13l1.500 1.500L7 12M10 5.500h7M10 13.500h7', setup: 'M3 6h8M15 6h2M3 14h2M9 14h8M13 8a2 2 0 100-4 2 2 0 000 4zM7 16a2 2 0 100-4 2 2 0 000 4z',
  play: 'M6 3.500l11 6.500-11 6.500z', pause: 'M6.500 4v12M13.500 4v12', train: 'M5 3h10v9H5zM5 8h10M7 15l-2 2.500M13 15l2 2.500M7.500 12.500v.01M12.500 12.500v.01M5 12v1.500a1.500 1.500 0 001.500 1.500h7a1.500 1.500 0 001.500-1.500V12', centre: 'M10 2v4M10 14v4M2 10h4M14 10h4M10 13a3 3 0 100-6 3 3 0 000 6z', wide: 'M12 4h4v4M8 16H4v-4M16 4l-5 5M4 16l5-5', radio: 'M10 11.500a1.500 1.500 0 100-3 1.500 1.500 0 000 3zM6.500 13.500a5 5 0 010-7M13.500 6.500a5 5 0 010 7M4 16A8.500 8.500 0 014 4M16 4a8.500 8.500 0 010 12',
  plus: 'M10 4v12M4 10h12', minus: 'M4 10h12', close: 'M5 5l10 10M15 5L5 15', search: 'M9 15A6 6 0 109 3a6 6 0 000 12zM13.500 13.500L17 17', undo: 'M7 4L3.500 7.500 7 11M4 7.500h8a4.500 4.500 0 010 9H8', redo: 'M13 4l3.500 3.500L13 11M16 7.500H8a4.500 4.500 0 000 9h4',
  copy: 'M7 7h9v9H7zM4 13V4h9', trash: 'M4 6h12M8 6V4h4v2M6 6l.7 10h6.600L14 6', download: 'M10 3v9M6 9l4 4 4-4M4 16h12', upload: 'M10 13V4M6 7.500l4-4 4 4M4 16h12', stop: 'M6 6h8v8H6z', send: 'M10 16V4M5 9l5-5 5 5', right: 'M8 5l5 5-5 5', down: 'M5 8l5 5 5-5', left: 'M12 5l-5 5 5 5',
  check: 'M4 10.500l4 4 8-9', cross: 'M6 6l8 8M14 6l-8 8', bang: 'M10 4v7M10 15h.01', fit: 'M4 8V4h4M16 8V4h-4M4 12v4h4M16 12v4h-4', arrange: 'M3 5h4v4H3zM13 3h4v4h-4zM13 13h4v4h-4zM7 7h3v8h3M10 7V5h3', retry: 'M16 10a6 6 0 11-1.800-4.300L16 7.500M16 3.500v4h-4', history: 'M4 10a6 6 0 101.800-4.300L4 7.500M4 3.500v4h4M10 7v3.500l2.500 1.500', spark: 'M10 3v4M10 13v4M3 10h4M13 10h4M5.500 5.500l2 2M12.500 12.500l2 2M14.500 5.500l-2 2M7.500 12.500l-2 2', menu: 'M3 6h14M3 10h14M3 14h14', file: 'M5 3h7l3 3v11H5zM12 3v3h3', nested: 'M3 4h14v12H3zM6 10h3l2-2h3M9 10l2 2h3', clock: 'M10 17a7 7 0 100-14 7 7 0 000 14zM10 6v4l3 2', more: 'M5 10h.01M10 10h.01M15 10h.01', edit: 'M4 16l1-4 8-8 3 3-8 8zM11.500 5.500l3 3',
};
export const Icon = ({ name, size = 20 }) => html`<svg class="icon" width=${size} height=${size} viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${ICONS[name]} /></svg>`;

/** Black or white, whichever reads better on the colour. */
export function inkOn(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? '#0d0d0d' : '#fff';
}
const GONE = { name: 'Deleted agent', letter: '?', color: '#5b6470' };
export const agentOf = (id, cast) => store.agents.get(id) ?? cast?.[id] ?? GONE;

/** An agent shown as a line bullet: a coloured disc with its letter. */
export const Bullet = ({ agent, size = 28, title }) => html`<span class="bullet" style=${`--c:${agent.color};--on:${inkOn(agent.color)};--s:${size}px`} title=${title}>${agent.letter}</span>`;

export const STATUS = {
  queued: ['Queued', 'clock'], running: ['Running', 'right'], waiting: ['Waiting for you', 'bang'], done: ['Done', 'check'], failed: ['Failed', 'cross'], cancelled: ['Stopped', 'stop'],
  rejected: ['Rejected', 'cross'], skipped: ['Skipped', 'minus'], passed: ['Passed', 'check'], missed: ['Missed', 'cross'], approved: ['Approved', 'check'], revise: ['Sent back', 'retry'], expired: ['Expired', 'minus'], pending: ['Waiting for you', 'bang'],
};
export const Status = ({ value, small }) => { const [label, icon] = STATUS[value] ?? [value, 'minus']; return html`<span class=${`status is-${value} ${small ? 'small' : ''}`}><i><${Icon} name=${icon} size=${12} /></i>${small ? html`<span class="sr">${label}</span>` : label}</span>`; };

export const CMD = /Mac|iP/.test(navigator.platform) ? '⌘' : 'Ctrl';

export const Simulated = () => html`<span class="tag" title="Canned text. No model was called and nothing was charged.">Simulated</span>`;

/** A button that shows it is busy and reports errors. */
export function Action({ run, class: cls = '', children, disabled, ...rest }) {
  const [busy, setBusy] = useState(false);
  const click = async e => {
    e.stopPropagation();
    setBusy(true);
    try { await run(); } catch (err) { toast(err.message, 'bad'); }
    setBusy(false);
  };
  return html`<button type="button" class=${`${cls} ${busy ? 'busy' : ''}`} disabled=${disabled || busy} aria-busy=${busy} onClick=${click} ...${rest}>${children}</button>`;
}

/** A signal lever. Pulling it all the way does the thing; a click or Enter pulls it for you. */
export function Lever({ run, label, hint, disabled }) {
  const [pull, setPull] = useState(0);
  const [state, setState] = useState('rest');
  const from = useRef(null);
  const finish = async () => {
    if (state !== 'rest') return;
    setPull(1); setState('busy');
    try { await run(); setState('done'); } catch (e) { toast(e.message, 'bad'); setPull(0); setState('rest'); }
  };
  const down = e => { if (disabled || state !== 'rest') return; e.currentTarget.setPointerCapture(e.pointerId); from.current = { y: e.clientY, at: 0, moved: false }; };
  const move = e => { const f = from.current; if (!f) return; f.at = Math.max(0, Math.min(1, (e.clientY - f.y) / 74)); if (f.at > 0.05) f.moved = true; setPull(f.at); };
  const up = () => { const f = from.current; from.current = null; if (!f?.moved) return; f.at > 0.6 ? finish() : setPull(0); setTimeout(() => { skip.current = false; }); skip.current = true; };
  const skip = useRef(false); // a drag also ends in a click, which must not count twice
  return html`<button type="button" class=${`lever ${from.current ? 'held' : ''} ${state}`} disabled=${disabled} aria-busy=${state === 'busy'} style=${`--pull:${pull}`} onClick=${() => skip.current || finish()} onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${up}>
    <span class="frame" aria-hidden="true"><span class="slot"></span><span class="arm"><i></i></span></span><span><b>${label}</b><small>${hint}</small></span></button>`;
}

let fieldId = 0;
export function Field({ label, hint, error, children, class: cls = '' }) {
  const [id] = useState(() => `f${++fieldId}`);
  const box = useRef();
  useEffect(() => { const el = box.current.querySelector('input,textarea,select'); if (el) { el.id ||= id; box.current.querySelector('label').htmlFor = el.id; if (hint) el.setAttribute('aria-describedby', `${id}h`); } });
  return html`<div class=${`field ${cls}`} ref=${box}><label>${label}</label>${children}${hint && html`<small id=${`${id}h`}>${hint}</small>`}${error && html`<small class="bad">${error}</small>`}</div>`;
}
export const Text = ({ value, set, ...rest }) => html`<input value=${value ?? ''} onInput=${e => set(e.target.value)} ...${rest} />`;
export const Area = ({ value, set, rows = 4, ...rest }) => html`<textarea rows=${rows} value=${value ?? ''} onInput=${e => set(e.target.value)} ...${rest}></textarea>`;
export const Select = ({ value, set, options, empty, ...rest }) => html`<select value=${value ?? ''} onChange=${e => set(e.target.value)} ...${rest}>${empty && html`<option value="">${empty}</option>`}${options.map(([v, l]) => html`<option key=${v} value=${v} selected=${v === value}>${l}</option>`)}</select>`;
export const Switch = ({ on, set, label }) => html`<button type="button" role="switch" class="switch" aria-checked=${on} aria-label=${label} onClick=${e => { e.stopPropagation(); set(!on); }}><i></i></button>`;
export const Tabs = ({ value, set, options, label }) => html`<div class="tabs" role="group" aria-label=${label}>${options.map(([v, l, n]) => html`<button type="button" key=${v} aria-pressed=${v === value} onClick=${() => set(v)}>${l}${n != null && html`<b>${n}</b>`}</button>`)}</div>`;

export const Empty = ({ title, children }) => html`<div class="empty"><h3>${title}</h3><p>${children}</p></div>`;

export function Dialog({ title, onClose, children, wide }) {
  const ref = useRef();
  useEffect(() => { const d = ref.current; d.showModal(); return () => d.close(); }, []);
  return html`<dialog ref=${ref} class=${wide ? 'wide' : ''} aria-label=${title} onCancel=${e => { e.preventDefault(); onClose(); }} onMouseDown=${e => e.target === ref.current && onClose()}>
    <header><h2>${title}</h2><button type="button" class="quiet square" aria-label="Close" onClick=${onClose}><${Icon} name="close" /></button></header>${children}</dialog>`;
}

// Toasts and questions live outside the pages, so any code can raise one.
export const overlay = { toasts: [], ask: null, update: () => {} };
export function toast(message, kind = 'good') {
  const t = { id: Math.random(), message, kind };
  overlay.toasts = [...overlay.toasts.slice(-2), t];
  overlay.update();
  setTimeout(() => { overlay.toasts = overlay.toasts.filter(x => x !== t); overlay.update(); }, kind === 'bad' ? 8000 : 3500);
}
export const confirmDelete = (title, detail, label = 'Delete') => new Promise(ok => {
  overlay.ask = { title, detail, label, answer: v => { overlay.ask = null; overlay.update(); ok(v); } };
  overlay.update();
});
export function Overlays() {
  const [, tick] = useState(0);
  overlay.update = () => tick(n => n + 1);
  const q = overlay.ask;
  return html`<div class="toasts" role="status">${overlay.toasts.map(t => html`<div key=${t.id} class=${`toast ${t.kind}`}><${Icon} name=${t.kind === 'bad' ? 'bang' : 'check'} size=${18} />${t.message}</div>`)}</div>
    ${q && html`<${Dialog} title=${q.title} onClose=${() => q.answer(false)}><p>${q.detail}</p><footer><button type="button" onClick=${() => q.answer(false)}>Keep</button><button type="button" class="danger" onClick=${() => q.answer(true)}>${q.label}</button></footer><//>`}`;
}

export async function copy(text, what = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(what); } catch { toast('The browser did not allow copying.', 'bad'); }
}
/** Offers a file. The demo page may not start downloads, so there the content is copied. */
export function download(name, content) {
  if (DEMO) return copy(content, `${name} copied. Downloads are off in this demo.`);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** Markdown to elements. Model text never becomes HTML, and links are limited to http, https and mailto. */
export function Markdown({ text }) {
  const blocks = [];
  const lines = String(text ?? '').replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length;) {
    const l = lines[i];
    let m;
    if (!l.trim()) { i++; continue; }
    if ((m = /^\s*(```|~~~)\s*(\S*)/.exec(l))) {
      const code = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(m[1]); i++) code.push(lines[i]);
      i++;
      blocks.push(html`<pre><code>${code.join('\n')}</code></pre>`);
    } else if ((m = /^(#{1,6})\s+(.*)/.exec(l))) {
      const level = Math.min(m[1].length + 2, 6);
      blocks.push(html`<${`h${level}`}>${inline(m[2])}<//>`);
      i++;
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { blocks.push(html`<hr />`); i++; }
    else if (l.includes('|') && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1] ?? '')) {
      const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const right = cells(lines[i + 1]).map(c => c.endsWith(':') && !c.startsWith(':'));
      const head = cells(l);
      const rows = [];
      for (i += 2; i < lines.length && lines[i].includes('|'); i++) rows.push(cells(lines[i]));
      blocks.push(html`<div class="scroll"><table><thead><tr>${head.map((c, k) => html`<th class=${right[k] ? 'num' : ''}>${inline(c)}</th>`)}</tr></thead><tbody>${rows.map(r => html`<tr>${r.map((c, k) => html`<td class=${right[k] ? 'num' : ''}>${inline(c)}</td>`)}</tr>`)}</tbody></table></div>`);
    } else if (/^\s*>/.test(l)) {
      const q = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) q.push(lines[i].replace(/^\s*>\s?/, ''));
      blocks.push(html`<blockquote><${Markdown} text=${q.join('\n')} /></blockquote>`);
    } else if (/^\s*([-*+]|\d+[.)])\s/.test(l)) {
      const ordered = /^\s*\d/.test(l);
      const base = l.search(/\S/);
      const items = [];
      for (; i < lines.length; i++) {
        const it = /^(\s*)([-*+]|\d+[.)])\s+(.*)/.exec(lines[i]);
        if (it && it[1].length <= base + 1) { if (/\d/.test(it[2]) !== ordered) break; items.push([it[3]]); }
        else if (lines[i].trim() && /^\s{2,}/.test(lines[i])) items.at(-1).push(lines[i].slice(Math.min(lines[i].search(/\S/), base + 3)));
        else if (!lines[i].trim() && /^(\s{2,}\S|\s*([-*+]|\d+[.)])\s)/.test(lines[i + 1] ?? '')) items.at(-1)?.push('');
        else break;
      }
      const body = items.map(p => html`<li>${p.length > 1 ? [inline(p[0]), html`<${Markdown} text=${p.slice(1).join('\n')} />`] : inline(p[0])}</li>`);
      blocks.push(ordered ? html`<ol start=${parseInt(l, 10)}>${body}</ol>` : html`<ul>${body}</ul>`);
    } else {
      const p = [l];
      for (i++; i < lines.length && lines[i].trim() && !/^\s*(#{1,6}\s|```|~~~|>|[-*+]\s|\d+[.)]\s)/.test(lines[i]); i++) p.push(lines[i]);
      blocks.push(html`<p>${p.map((x, k) => [k > 0 && html`<br />`, inline(x)])}</p>`);
    }
  }
  return html`<div class="md">${blocks}</div>`;
}
function inline(s) {
  const out = [];
  const re = /(`+)(.+?)\1|\*\*(.+?)\*\*|__(.+?)__|\*([^*\s][^*]*?)\*|(?<!\w)_([^_\s][^_]*?)_(?!\w)|\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>)\]]+[^\s<>)\].,;:!?'"])/g;
  let at = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > at) out.push(s.slice(at, m.index));
    if (m[2]) out.push(html`<code>${m[2]}</code>`);
    else if (m[3] ?? m[4]) out.push(html`<strong>${inline(m[3] ?? m[4])}</strong>`);
    else if (m[5] ?? m[6]) out.push(html`<em>${inline(m[5] ?? m[6])}</em>`);
    else {
      const url = m[8] ?? m[9];
      out.push(/^(https?:|mailto:)/i.test(url) ? html`<a href=${url} target="_blank" rel="noreferrer noopener">${m[7] ? inline(m[7]) : url}</a>` : m[7]);
    }
    at = re.lastIndex;
  }
  if (at < s.length) out.push(s.slice(at));
  return out;
}
