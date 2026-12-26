// The 3D railway behind every page. A page says what it is about with useStage; the camera, trains and signs follow.
import { html, useEffect, useLayoutEffect, useReducer, useRef, useState } from './vendor/standalone.module.js';
import { active, byName, go, list, mainRuns, store, useStore, watchers } from './api.js';
import { Bullet, Icon, agentOf } from './ui.js';
import { RunMap } from './map.js';
import { span } from './format.js';
import { stepAgents } from './shared/graph.js';
import { lastMoment, stepsAt, tapeLine } from './story.js';

export const stage = { want: {}, world: null, flat: false, pins: new Map(), draw: () => {} };

/**
 * What the world shows for the current page:
 * focus { line, nodes, agent, race }, run (a run id), race (a group id: one line for each of its runs), draft (an unsaved workflow), solo (no other lines), picked (a step id),
 * quiet (no signs but that of the picked step), paint (an agent as it would look),
 * and functions: at() the moment shown, said(nodeId) what a step is saying, onPick(nodeId or null).
 */
export function useStage(want) {
  const key = JSON.stringify(want);
  useLayoutEffect(() => { stage.want = want; stage.draw(); }, [key]);
  // The functions are new with every render, which is no reason to draw everything again.
  useLayoutEffect(() => { Object.assign(stage.want, want); });
}

/** Something the camera turns to when the pointer rests on it, but not when it only passes by. */
export function useLook(first) {
  const [value, set] = useState(first), wait = useRef();
  useEffect(() => () => clearTimeout(wait.current), []);
  return [value, v => { clearTimeout(wait.current); wait.current = setTimeout(() => set(v), 220); }];
}

/** The latest words of every working step, for the tape above its station. */
const tapes = new Map();
watchers.add(m => {
  const key = `${m.runId}|${m.nodeId ?? m.event?.nodeId}`;
  if (m.type === 'delta') tapes.set(key, m.kind === 'reset' ? '' : `${tapes.get(key) ?? ''}${m.text}`.slice(-400));
  else if (m.event.type === 'tool') tapes.set(key, `${toolWords(m.event)}\n\n`);
});
export const toolWords = e => { const t = store.tools.find(x => x.id === e.name)?.label ?? e.name, v = e.input?.query ?? e.input?.url ?? e.input?.name ?? e.input?.member ?? ''; return `${t}${v ? `: ${v}` : ''}`; };

function Tape({ runId, nodeId, said }) {
  const [, tick] = useReducer(n => n + 1, 0);
  useEffect(() => { const t = setInterval(tick, 120); return () => clearInterval(t); }, []);
  const words = tapeLine(said ? said(nodeId) : tapes.get(`${runId}|${nodeId}`));
  return words && html`<em class="tape">${words}</em>`;
}

/** An element that stays above a place in the world. */
function Pin({ at, children }) {
  const ref = useRef(), key = JSON.stringify(at);
  useLayoutEffect(() => { const el = ref.current; stage.pins.set(el, at); stage.world?.wake(); return () => stage.pins.delete(el); }, [key]);
  return html`<div class="pin" ref=${ref} style="visibility:hidden">${children}</div>`;
}

const MARKS = { done: 'check', failed: 'cross', cancelled: 'stop', waiting: 'bang' };
function Sign({ n, line: id, run, cast, step, picked, said, now, stop }) {
  const who = stepAgents(n)[0], state = step?.status ?? (run ? 'ahead' : 'idle');
  return html`<${Pin} at=${{ line: id, node: n.id }}><button type="button" class=${`sign ${state} ${picked ? 'picked' : ''}`} aria-pressed=${picked} onClick=${() => stage.want.onPick?.(n.id)}>
    <span class="plate">${who ? html`<${Bullet} agent=${agentOf(who, cast)} size=${22} />` : null}<b>${n.name || 'Unnamed'}</b>
      ${MARKS[state] && !['start'].includes(n.type) && html`<i class="tick"><${Icon} name=${step.route === 'rejected' ? 'cross' : step.held ? 'pause' : MARKS[state]} size=${12} /></i>`}${stop && state === 'ahead' && html`<i class="tick halt"><${Icon} name="pause" size=${12} /><span class="sr">The train stops here</span></i>`}${state === 'running' && html`<small>${span(now - step.startedAt)}</small>`}</span>
    ${state === 'waiting' ? html`<em class="tape">${step.held ? 'Held by you' : 'Needs your decision'}</em>` : state === 'running' && html`<${Tape} runId=${run.id} nodeId=${n.id} said=${said} />`}</button><//>`;
}

/** The name of a train in a race, carried above the engine that leads. */
function RaceSign({ line, place }) {
  const [, tick] = useReducer(n => n + 1, 0), { run } = line;
  useEffect(() => { const t = setInterval(tick, 200); return () => clearInterval(t); }, []);
  const t = stage.want.at?.() ?? Date.now(), there = run.endedAt && t >= run.endedAt;
  return html`<${Pin} at=${{ line: line.id, node: line.graph.nodes[0].id, lead: true }}><button type="button" class=${`sign racer ${there ? run.status : 'running'}`} onClick=${() => stage.want.onLine?.(line.id)}><span class="plate">${there && run.status === 'done' && html`<b class="place">${place}</b>`}<b>${line.name}</b><small>${span(Math.max(0, Math.min(t, run.endedAt ?? t) - run.startedAt))}</small></span></button><//>`;
}

/** The run a line shows when no page asks for another: one in progress, or one that has only just ended. */
function current(runs) {
  const r = runs.find(active) ?? runs[0];
  return r && (active(r) || Date.now() < lastMoment(r) + 6000) ? r : null;
}

function specs(want) {
  const runs = mainRuns(), shown = want.run && store.runs.get(want.run);
  const race = store.groups.get(want.race);
  if (race) return race.entries.map(e => [e, store.runs.get(e.runId)]).filter(x => x[1]).map(([e, run]) => ({ id: run.id, name: e.label.replace(/^All on |, as it is now$/, ''), graph: run.graph, cast: run.cast, run, houses: [], race: true }));
  const flows = list('workflows', byName);
  const out = flows.map(w => {
    const own = runs.filter(r => r.workflowId === w.id), run = shown?.workflowId === w.id ? shown : current(own);
    // A run keeps the drawing it was started with, which can be older than the workflow is now.
    const graph = want.draft?.id === w.id ? want.draft : run ? run.graph : w;
    return { id: w.id, name: w.name, graph, cast: run?.cast, run, houses: own.filter(r => ['done', 'failed'].includes(r.status)).reverse().map(r => ({ id: r.id, done: r.status === 'done' })) };
  });
  if (want.draft && !out.some(l => l.id === want.draft.id)) out.push({ id: want.draft.id, name: want.draft.name, graph: want.draft, run: null, houses: [] });
  if (shown && shown.graph.nodes.length && !out.some(l => l.id === shown.workflowId)) out.push({ id: shown.id, name: shown.name, graph: shown.graph, cast: shown.cast, run: shown, houses: [] });
  if (want.solo) return out.filter(l => l.id === want.focus.line);
  // shortcut: the land holds the 9 lines around the one in view, raise it if someone needs to see more at once
  const at = Math.max(0, out.findIndex(l => l.id === want.focus?.line)), from = Math.max(0, Math.min(at - 4, out.length - 9));
  return out.filter(l => l.graph.nodes.length).slice(from, from + 9);
}
/** The line that a run is drawn on. */
export const lineOf = run => (store.workflows.has(run.workflowId) ? run.workflowId : run.id);

/** How much of the window the page covers, so that the camera frames what is left. */
function measure() {
  const c = { l: 0, t: 0, r: 0, b: 0 }, small = innerWidth <= 900;
  for (const el of document.querySelectorAll('[data-cover]')) {
    const r = el.getBoundingClientRect(), side = small && el.dataset.cover === 'right' ? 'bottom' : el.dataset.cover;
    if (!r.width) continue;
    if (side === 'top') c.t = Math.max(c.t, r.bottom);
    if (side === 'right') c.r = Math.max(c.r, innerWidth - r.left);
    // On a small screen the page scrolls over the picture; the picture stays framed for the top of the page.
    if (side === 'bottom') c.b = Math.max(c.b, innerHeight - (small ? r.top + scrollY : r.top));
  }
  if (!stage.flat) c.t += 34; // signs stand above the stations they name
  c.b = Math.min(c.b, innerHeight * 0.8);
  return Object.fromEntries(Object.entries(c).map(([k, v]) => [k, Math.max(0, Math.round(v))]));
}

const SEASONS = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];
export const isNight = () => (document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);

export function Stage() {
  const s = useStore();
  const [, draw] = useReducer(n => n + 1, 0);
  const [hover, setHover] = useState(null);
  const [cover, setCover] = useState({ l: 0, t: 0, r: 0, b: 0 });
  const canvas = useRef();
  stage.draw = draw;
  const { want } = stage, lines = specs(want), crew = list('agents', byName).map(a => (a.id === want.paint?.id ? { ...a, ...want.paint } : a));
  if (want.paint?.id === 'new') crew.push(want.paint);

  useEffect(() => {
    let off = false;
    const fail = e => { console.error(e); stage.world?.dispose(); stage.world = null; stage.flat = true; document.body.classList.add('flat'); draw(); };
    import('./world/world.js').then(({ createWorld }) => {
      if (off) return;
      stage.world = createWorld(canvas.current, {
        agentOf, pins: stage.pins, onError: fail,
        onHover: h => setHover(o => (o?.house === h?.house ? o : h?.house ? h : null)),
        onPick: h => {
          if (h?.agent) go(`agent-${h.agent}`);
          else if (h?.house) go(`run-${h.house}`);
          else if (h && h.line !== stage.want.focus?.line) { stage.want.onLine ? stage.want.onLine(h.line) : go(`workflow-${h.line}`); }
          else stage.want.onPick?.(h?.node ?? null);
        },
      });
      draw();
    }).catch(fail);
    const dark = matchMedia('(prefers-color-scheme: dark)');
    dark.addEventListener('change', draw); addEventListener('resize', draw);
    const themed = new MutationObserver(draw); themed.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    return () => { off = true; stage.world?.dispose(); dark.removeEventListener('change', draw); removeEventListener('resize', draw); themed.disconnect(); };
  }, []);
  // Parts of the page can grow without this component knowing.
  useEffect(() => {
    const ro = new ResizeObserver(() => { const c = measure(); setCover(o => (JSON.stringify(o) === JSON.stringify(c) ? o : c)); });
    const all = () => document.querySelectorAll('[data-cover]').forEach(el => ro.observe(el));
    const mo = new MutationObserver(all);
    mo.observe(document.getElementById('app'), { childList: true });
    all();
    return () => { ro.disconnect(); mo.disconnect(); };
  }, []);
  // A run that has ended stays on its line until its last train is in, and then the line is quiet again.
  const lingering = lines.some(l => l.run && l.run.id !== want.run && !active(l.run));
  useEffect(() => { if (!lingering) return; const t = setTimeout(draw, 2000); return () => clearTimeout(t); });
  useEffect(() => {
    stage.world?.set({
      lines: lines.map(l => ({ ...l, run: l.run && { steps: l.run.steps, halts: active(l.run) ? l.run.stops : [], at: want.race || l.run.id === want.run ? want.at : undefined } })), crew,
      focus: want.focus ?? {}, inset: cover, night: isNight(), season: s.settings.get('main')?.season || SEASONS[new Date().getMonth()],
    });
  });

  const l = lines.find(x => x.id === want.focus?.line), run = l?.run, t = want.at && run?.id === want.run ? want.at() : Date.now();
  const seen = run && (t < lastMoment(run) || want.at ? stepsAt(run, t) : run.steps);
  // Steps in front of which the train is held show it, though they have not begun.
  const steps = seen && active(run) && run.standing?.length ? { ...seen, ...Object.fromEntries(run.standing.map(n => [n, { status: 'waiting', held: true }])) } : seen, busy = run && Object.values(steps).some(x => x.status === 'running');
  useEffect(() => { if (!busy) return; const i = setInterval(draw, 250); return () => clearInterval(i); }, [busy]);
  const house = hover?.house && s.runs.get(hover.house);
  return html`<div class="world" role="region" aria-label="The railway"><canvas ref=${canvas} aria-hidden="true"></canvas>
    ${stage.flat && want.race && html`<div class="flatmap" style=${`inset:${cover.t}px ${cover.r}px ${cover.b}px 0`}>${lines.map(x => html`<h2 key=${x.id}>${x.name}</h2><${RunMap} key=${`${x.id}map`} graph=${x.graph} cast=${x.cast} steps=${x.run.steps} onSelect=${() => want.onLine?.(x.id)} live=${active(x.run)} />`)}</div>`}
    ${stage.flat && l && !want.draft && html`<div class="flatmap" style=${`inset:${cover.t}px ${cover.r}px ${cover.b}px 0`}><${RunMap} graph=${l.graph} cast=${l.cast} steps=${steps} selected=${want.picked} onSelect=${n => want.onPick?.(n)} live=${Boolean(run && active(run))} /></div>`}
    ${!stage.flat && html`<div class="signs">
      ${want.focus?.agent !== undefined ? !want.focus.agent && crew.map(a => html`<${Pin} key=${a.id} at=${{ agent: a.id }}><a class="sign idle" href=${`#agent-${a.id}`}><span class="plate"><${Bullet} agent=${a} size=${22} /><b>${a.name}</b></span></a><//>`)
        : want.race ? lines.map(x => html`<${RaceSign} key=${x.id} line=${x} place=${1 + lines.filter(y => y.run.status === 'done' && y.run.endedAt - y.run.startedAt < x.run.endedAt - x.run.startedAt).length} />`)
        : lines.map(x => (x === l ? x.graph.nodes.filter(n => !want.quiet || want.picked === n.id).map(n => html`<${Sign} key=${`${x.id}/${n.id}`} n=${n} line=${x.id} run=${run} cast=${x.cast} step=${steps?.[n.id]} picked=${want.picked === n.id} said=${run?.id === want.run ? want.said : null} now=${t} stop=${run && active(run) && run.stops?.includes(n.id)} />`)
          : want.onLine && html`<${Pin} key=${x.id} at=${{ line: x.id, node: x.graph.nodes[0].id }}><button type="button" class=${`sign line-sign ${x.run && active(x.run) ? 'running' : 'idle'}`} onClick=${() => want.onLine(x.id)}><span class="plate"><b>${x.name}</b></span></button><//>`))}
      ${house && html`<${Pin} key="house" at=${hover}><div class="tip"><b>${String(house.input).split('\n')[0].slice(0, 70)}</b><span>${house.status === 'done' ? 'Built by a finished run' : 'This run failed, so its house was never finished'}</span></div><//>`}</div>`}</div>`;
}
