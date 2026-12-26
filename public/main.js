import { html, render, useEffect, useErrorBoundary, useLayoutEffect, useMemo, useRef, useState } from './vendor/standalone.module.js';
import { DEMO, api, connect, go, grouped, list, byName, mainRuns, pending, useRoute, useStore } from './api.js';
import { Bullet, CMD, Icon, Overlays, Status, toast } from './ui.js';
import { when } from './format.js';
import { Stage } from './stage.js';
import { useNews } from './sound.js';
import { Home } from './views/home.js';
import { Workflows } from './views/workflows.js';
import { Editor } from './views/editor.js';
import { Run, Runs } from './views/runs.js';
import { Group } from './views/groups.js';
import { Agent, Agents } from './views/agents.js';
import { Approvals } from './views/approvals.js';
import { Triggers } from './views/triggers.js';
import { Memory } from './views/memory.js';
import { Test, Tests } from './views/tests.js';
import { Setup } from './views/setup.js';

const PAGES = [
  ['home', 'Home', Home], ['workflows', 'Workflows', Workflows], ['runs', 'Runs', Runs], ['approvals', 'Approvals', Approvals], ['agents', 'Agents', Agents],
  ['triggers', 'Triggers', Triggers], ['memory', 'Memory', Memory], ['tests', 'Tests', Tests], ['setup', 'Setup', Setup],
];
const DETAIL = { workflow: ['workflows', Editor], run: ['runs', Run], race: ['runs', Group], batch: ['runs', Group], agent: ['agents', Agent], test: ['tests', Test] };

const STOP = { approvals: () => pending().length, runs: () => mainRuns().filter(r => r.status === 'running').length };

/** The pages as stops on a strip map, like the one above the doors of a train. */
function Strip({ current, onFind }) {
  const s = useStore();
  const box = useRef();
  const [x, setX] = useState(null);
  const place = () => {
    const el = box.current.querySelector('[aria-current]')?.parentElement;
    if (!el) return setX(null);
    setX(el.offsetLeft + el.offsetWidth / 2);
    const ol = box.current;
    if (ol.scrollWidth > ol.clientWidth) ol.scrollTo({ left: el.offsetLeft - ol.clientWidth / 2 + el.offsetWidth / 2, behavior: 'smooth' });
  };
  useLayoutEffect(place, [current]);
  useEffect(() => { const ro = new ResizeObserver(place); ro.observe(box.current); document.fonts?.ready.then(place); return () => ro.disconnect(); }, [current]);
  const p = s.provider, state = !s.online ? 'off' : p.simulated ? 'sim' : p.status === 'error' ? 'off' : 'on';
  return html`<header class="strip" data-cover="top"><a class="brand" href="#home" aria-label="Signalbox, home"><svg viewBox="0 0 24 34" width="20" height="28" aria-hidden="true"><path d="M12 2v31M7 33h10" stroke="currentColor" stroke-width="3" stroke-linecap="round" /><path d="M12 5.500h11v7H12z" fill="#d8281c" transform="rotate(-24 12 9)" /><circle cx="12" cy="9" r="4.500" fill="currentColor" /><circle cx="12" cy="9" r="2" fill="#16d06a" /></svg><b>Signalbox</b></a>
    <nav aria-label="Main"><ol ref=${box}>${PAGES.map(([id, label]) => { const n = STOP[id]?.() ?? 0; return html`<li key=${id}><a href=${`#${id}`} aria-current=${current === id ? 'page' : null}><i class=${`${n ? 'has' : ''} ${id}`}>${n > 0 && html`<span>${n}</span>`}</i><span>${label}</span></a></li>`; })}
      <span class="here" aria-hidden="true" hidden=${x == null} style=${`--x:${x ?? 0}px`}><i></i><i></i><i></i></span></ol></nav>
    <button type="button" class="find quiet" onClick=${onFind} aria-label=${`Find or run, ${CMD} K`} title="Find or run"><${Icon} name="search" /><kbd>${CMD} K</kbd></button>
    <a class=${`power ${state}`} href="#setup"><i></i><span>${{ off: s.online ? 'Claude is unreachable' : 'Reconnecting…', sim: DEMO ? 'Demo, simulated' : 'Simulated', on: 'Live on Claude' }[state]}</span></a></header>`;
}

function Palette({ onClose }) {
  useStore();
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const box = useRef();
  useEffect(() => { box.current.showModal(); }, []);
  const all = useMemo(() => [
    ...list('workflows', byName).flatMap(w => [
      { icon: 'runs', label: `Run ${w.name}`, note: 'with its sample input', do: async () => { const r = await api.post(`workflows/${w.id}/run`, { input: w.sample || w.name }); go(`run-${r.id}`); } },
      { icon: 'workflows', label: w.name, note: 'Workflow', do: () => go(`workflow-${w.id}`) }]),
    ...list('agents', byName).map(a => ({ agent: a, label: a.name, note: a.about, do: () => go(`agent-${a.id}`) })),
    ...PAGES.map(([id, label]) => ({ icon: id, label, note: 'Page', do: () => go(id) })),
    { icon: 'plus', label: 'New workflow', do: () => go('workflow-new') }, { icon: 'plus', label: 'New agent', do: () => go('agent-new') },
    ...grouped().slice(0, 40).map(r => ({ status: r.status, label: r.trigger === 'race' ? `Race: ${r.name}` : r.name, note: `${when(r.startedAt)} · ${String(r.input).slice(0, 60)}`, do: () => go(r.to ?? `run-${r.id}`) })),
  ], []);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = all.filter(x => words.every(w => `${x.label} ${x.note ?? ''}`.toLowerCase().includes(w))).slice(0, 9);
  const pick = x => { onClose(); Promise.resolve(x.do()).catch(e => toast(e.message, 'bad')); };
  const key = e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((at + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % (hits.length || 1)); }
    if (e.key === 'Enter' && hits[at]) { e.preventDefault(); pick(hits[at]); }
  };
  return html`<dialog ref=${box} class="palette" aria-label="Find or run" onCancel=${e => { e.preventDefault(); onClose(); }} onMouseDown=${e => e.target === box.current && onClose()}>
    <div class="ask"><${Icon} name="search" /><input id="find" autofocus placeholder="Find a page, agent or run, or start a workflow" value=${q} onInput=${e => { setQ(e.target.value); setAt(0); }} onKeyDown=${key} role="combobox" aria-expanded="true" aria-controls="hits" aria-activedescendant=${hits[at] ? `hit${at}` : null} /></div>
    <ul id="hits" role="listbox">${hits.map((x, i) => html`<li key=${i} id=${`hit${i}`} role="option" aria-selected=${i === at} onMouseMove=${() => setAt(i)} onClick=${() => pick(x)}>${x.agent ? html`<${Bullet} agent=${x.agent} size=${24} />` : x.status ? html`<${Status} value=${x.status} small />` : html`<${Icon} name=${x.icon} />`}<span>${x.label}</span><small>${x.note}</small></li>`)}
      ${!hits.length && html`<li class="none">Nothing matches “${q}”.</li>`}</ul></dialog>`;
}

function Page({ view, id }) {
  const [error, reset] = useErrorBoundary(e => console.error(e));
  if (error) return html`<main class="sheet" data-cover="right"><h1>This page stopped working</h1><p class="lede">${error.message}</p><button type="button" onClick=${reset}>Try again</button></main>`;
  const Comp = DETAIL[view]?.[1] ?? PAGES.find(p => p[0] === view)?.[2];
  return Comp ? html`<${Comp} key=${`${view}-${id}`} id=${id} />` : html`<main class="sheet" data-cover="right"><h1>There is nothing here</h1><p class="lede"><a href="#home">Go home</a></p></main>`;
}

function App() {
  const s = useStore();
  const [view, id] = useRoute();
  const [finding, setFinding] = useState(false);
  useNews();
  useEffect(() => {
    const key = e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setFinding(f => !f); } };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  const waiting = s.ready ? pending().length : 0;
  useEffect(() => { document.title = `${waiting ? `(${waiting}) ` : ''}Signalbox`; }, [waiting]);
  useEffect(() => scrollTo(0, 0), [view, id]);
  if (!s.ready) return html`<p class="boot">${s.error ?? 'Connecting…'}</p>`;
  return html`<${Stage} /><${Strip} current=${DETAIL[view]?.[0] ?? view} onFind=${() => setFinding(true)} /><${Page} key=${`${view}-${id}`} view=${view} id=${id} />${finding && html`<${Palette} onClose=${() => setFinding(false)} />`}<${Overlays} />`;
}

connect();
const root = document.getElementById('app');
root.textContent = '';
render(html`<${App} />`, root);
