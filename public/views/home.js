import { html, useEffect, useMemo, useRef, useState } from '../vendor/standalone.module.js';
import { active, byName, go, grouped, list, mainRuns, pending, remember, useNow, useStore } from '../api.js';
import { Action, Bullet, CMD, Icon, agentOf } from '../ui.js';
import { clock, plural } from '../format.js';
import { stepAgents } from '../shared/graph.js';
import { useStage } from '../stage.js';
import { useSend } from './groups.js';
import { Planner } from './workflows.js';

export function Home() {
  const s = useStore();
  const flows = list('workflows', byName), busy = mainRuns().find(r => active(r) && r.workflowId);
  const [id, setId] = useState(() => busy?.workflowId ?? remember('lastFlow') ?? 'brief');
  const flow = s.workflows.get(id) ?? flows[0];
  useStage({ focus: { line: flow?.id }, onLine: setId, onPick: n => {
    if (!n) return;
    const run = mainRuns().find(r => r.workflowId === flow.id && active(r));
    go(run ? `run-${run.id}` : `workflow-${flow.id}`);
  } });
  return html`<${Since} /><main class="dock" data-cover="bottom"><${Dispatch} flow=${flow} flows=${flows} choose=${setId} /><${Board} /></main>`;
}

function Dispatch({ flow, flows, choose }) {
  const [text, setText] = useState('');
  const [planning, plan] = useState(false);
  const row = useRef();
  // On a phone the workflows are one row that scrolls sideways.
  useEffect(() => { const on = row.current?.querySelector('.on'); if (on) row.current.scrollLeft = on.offsetLeft - row.current.offsetLeft - 16; }, [flow?.id]);
  const way = useSend(flow, text);
  const start = async () => { remember('lastFlow', flow.id); go(await way.send()); };
  return html`<section class="dispatch"><header><h1><label for="todo">What needs doing?</label></h1>${way.modes}</header>
    <textarea id="todo" rows="2" value=${text} hidden=${way.file} placeholder=${way.hint ?? (flow?.sample || 'Describe the work')} onInput=${e => setText(e.target.value)} onKeyDown=${e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') e.currentTarget.closest('section').querySelector('.go').click(); }}></textarea>
    <div class="routes-row" ref=${row} role="radiogroup" aria-label="Workflow">${flows.map(w => html`<label key=${w.id} class=${w.id === flow.id ? 'on' : ''} title=${w.about}><input type="radio" name="flow" checked=${w.id === flow.id} onChange=${() => choose(w.id)} /><span>${w.name}</span>
      <span class="crew" aria-hidden="true">${[...new Set(w.nodes.flatMap(stepAgents))].slice(0, 5).map(a => html`<${Bullet} key=${a} agent=${agentOf(a)} size=${18} />`)}</span></label>`)}</div>${way.extras}
    <footer>${flow && html`<${Action} class="go big" run=${start} disabled=${way.off} title=${`${CMD} Enter`}><${Icon} name="train" />${way.label}<//>`}
      <button type="button" class="quiet" onClick=${() => plan(true)}><${Icon} name="spark" />Design a new workflow${text.trim() ? ' for this' : ''}</button></footer>
    ${planning && html`<${Planner} goal=${text.trim()} onClose=${() => plan(false)} />`}</section>`;
}

/** One line of split flaps. Each letter turns over when it changes. */
const Flaps = ({ text, cols, class: cls = '' }) => html`<span class=${`flaps ${cls}`} aria-hidden="true">${[...String(text).toUpperCase().padEnd(cols).slice(0, cols)].map((c, i) => html`<i key=${`${i}${c}`} style=${`--i:${i}`}>${c === ' ' ? '\u00a0' : c}</i>`)}</span>`;

const SAY = { running: 'Running', queued: 'Queued', waiting: 'Your turn', done: 'Arrived', failed: 'Failed', cancelled: 'Stopped', rejected: 'Rejected' };
function Board() {
  const s = useStore();
  const narrow = useNarrow();
  useNow(true, 20_000);
  const runs = grouped().filter(r => !['test', 'chat'].includes(r.trigger));
  const soon = list('triggers', byName).filter(t => t.on && t.nextAt && t.nextAt < Date.now() + 864e5).sort((a, b) => a.nextAt - b.nextAt).slice(0, 2);
  const live = runs.filter(active);
  const rows = [
    ...live.map(show),
    ...soon.map(t => ({ at: t.nextAt, name: t.name, say: 'Due', kind: 'due', to: 'triggers' })),
    ...runs.filter(r => !active(r)).map(show),
  ].slice(0, 7);
  while (rows.length < 7) rows.push(null);
  const [wide, end] = narrow ? [20, 9] : [30, 9];
  return html`<section class="departures" aria-label="Runs"><header><h2>Runs</h2><${Dial} /><a href="#runs">All runs</a></header>
    <ol>${rows.map((r, i) => html`<li key=${i} class=${r?.kind ?? 'none'}>${r ? html`<a href=${`#${r.to}`} aria-label=${`${clock(r.at)}, ${r.name}, ${r.say}`}><${Flaps} text=${clock(r.at)} cols=${5} /><${Flaps} text=${r.name} cols=${wide} /><${Flaps} text=${r.say} cols=${end} class="end" /></a>` : html`<div><${Flaps} text="" cols=${5} /><${Flaps} text=${!s.runs.size && i === 0 ? 'No runs yet' : ''} cols=${wide} /><${Flaps} text="" cols=${end} class="end" /></div>`}</li>`)}</ol></section>`;
}
const show = r => ({ at: r.startedAt, name: r.trigger === 'race' ? `Race: ${r.name}` : r.trigger === 'batch' ? `${r.count}: ${r.name}` : r.name, say: SAY[r.status], kind: r.status, to: r.to ?? `run-${r.id}` });
function useNarrow() {
  const q = useMemo(() => matchMedia('(max-width: 1240px)'), []);
  const [on, set] = useState(q.matches);
  useEffect(() => { const fn = () => set(q.matches); q.addEventListener('change', fn); return () => q.removeEventListener('change', fn); }, []);
  return on;
}

/** A station clock with the time of the viewer. */
function Dial() {
  const now = new Date(useNow(true, 1000)), h = now.getHours() % 12, m = now.getMinutes();
  return html`<svg class="dial" viewBox="-50 -50 100 100" role="img" aria-label=${clock(now)}><circle r="48" fill="#fff" />${Array.from({ length: 12 }, (_, i) => html`<path key=${i} d=${i % 3 ? 'M0-43V-35' : 'M0-43V-31'} transform=${`rotate(${i * 30})`} stroke="#14171d" stroke-width=${i % 3 ? 4 : 6} />`)}
    <path d="M0 9V-26" stroke="#14171d" stroke-width="8" transform=${`rotate(${h * 30 + m / 2})`} /><path d="M0 9V-38" stroke="#14171d" stroke-width="6" transform=${`rotate(${m * 6})`} /><g class="second" transform=${`rotate(${now.getSeconds() * 6})`}><path d="M0 13V-28" stroke="#d8281c" stroke-width="3" /><circle cy="-28" r="6" fill="#d8281c" /></g></svg>`;
}

/** What finished while nobody was looking. */
function Since() {
  const [from, setFrom] = useState(() => Number(remember('seen')) || null);
  useEffect(() => {
    const mark = () => { if (!document.hidden) remember('seen', Date.now()); };
    const t = setInterval(mark, 60_000);
    document.addEventListener('visibilitychange', mark);
    mark();
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', mark); mark(); };
  }, []);
  const ended = from ? mainRuns().filter(r => r.endedAt > from && r.trigger !== 'chat') : [];
  const failed = ended.filter(r => r.status === 'failed').length, asks = pending().length;
  if (!from || Date.now() - from < 10 * 60_000 || !(ended.length + asks)) return null;
  return html`<aside class="since"><b>Since ${clock(from)}</b><p>${[ended.length && `${plural(ended.length, 'run')} finished${failed ? `, ${failed} of them failed` : ''}`, asks && `${plural(asks, 'question')} ${asks === 1 ? 'waits' : 'wait'} for you`].filter(Boolean).join('. ')}.</p>
    ${asks > 0 && html`<a class="button go" href="#approvals">Decide</a>`}<button type="button" class="quiet square" aria-label="Close" onClick=${() => setFrom(null)}><${Icon} name="close" size=${18} /></button></aside>`;
}
