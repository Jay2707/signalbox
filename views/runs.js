import { html, useEffect, useMemo, useRef, useState } from '../vendor/standalone.module.js';
import { active, api, changed, go, grouped, mainRuns, pending, store, useNow, useStore, watchers } from '../api.js';
import { Action, Area, Bullet, Empty, Icon, Markdown, Select, Simulated, Status, Tabs, agentOf, confirmDelete, copy, download, toast } from '../ui.js';
import { MiniMap } from '../map.js';
import { TRIGGERS, count, mmss, money, plural, span, when } from '../format.js';
import { downstream, stepAgents } from '../shared/graph.js';
import { HEARS } from '../shared/engine.js';
import { axis, lastMoment, stepsAt, wordsAt } from '../story.js';
import { lineOf, stage, toolWords, useLook, useStage } from '../stage.js';
import { Decision } from './approvals.js';

const title = r => (r.name === r.input ? r.name : String(r.input).split('\n')[0]);

export const RunTable = ({ runs, now, look }) => html`<div class="scroll"><table class="rows runs"><thead><tr><th>Run</th><th>Status</th><th class="wide-only">Map</th><th class="wide-only">Started by</th><th class="num">Time</th><th class="num">Cost</th><th>Started</th></tr></thead><tbody>
  ${runs.map(r => html`<tr key=${r.id} class="link" onMouseEnter=${() => look?.(r.id)} onClick=${e => { if (!e.target.closest('a')) go(r.to ?? `run-${r.id}`); }}><td class="main"><a href=${`#${r.to ?? `run-${r.id}`}`}>${title(r)}</a><small>${r.name}</small></td><td><${Status} value=${r.status} /></td>
    <td class="wide-only">${r.to ? html`<b class="tally">${r.count}</b> arrived` : html`<${MiniMap} graph=${r.graph} cast=${r.cast} steps=${r.steps} />`}</td><td class="wide-only">${TRIGGERS[r.trigger]}</td><td class="num">${span((r.endedAt ?? now) - r.startedAt)}</td><td class="num">${money(r.cost)}</td><td class="nowrap">${when(r.startedAt)}</td></tr>`)}</tbody></table></div>`;

export function Runs() {
  useStore();
  const [show, setShow] = useState('all');
  const [flow, setFlow] = useState('');
  const [q, setQ] = useState('');
  const all = grouped();
  const [seen, look] = useLook(all.find(r => r.workflowId)?.id);
  const now = useNow(all.some(active));
  const kinds = { all: () => true, active, done: r => r.status === 'done', failed: r => ['failed', 'cancelled', 'rejected'].includes(r.status) };
  const found = all.filter(r => (!flow || r.workflowId === flow) && (!q || `${r.name} ${r.input} ${r.output}`.toLowerCase().includes(q.toLowerCase())));
  const runs = found.filter(kinds[show]), run = all.find(r => r.id === seen);
  const names = [...new Map(all.filter(r => r.workflowId).map(r => [r.workflowId, store.workflows.get(r.workflowId)?.name ?? r.name]))];
  // The town at the end of the line is where finished runs end up.
  useStage({ focus: { line: run && lineOf(run), nodes: run?.graph.nodes.filter(n => n.type === 'output').map(n => n.id), town: true }, quiet: true });
  return html`<main class="sheet wide" data-cover="right"><header class="head"><h1>Runs</h1><p class="lede">Everything your agents have done, newest first. Every run that finishes adds a house to the town at the end of its line.</p></header>
    ${!all.length ? html`<${Empty} title="No runs yet">Start one from <a href="#home">Home</a>, or open a <a href="#workflows">workflow</a> and press Run.<//>` : html`
    <div class="bar"><${Tabs} value=${show} set=${setShow} options=${[['all', 'All', found.length], ['active', 'Active', found.filter(active).length], ['done', 'Done', found.filter(kinds.done).length], ['failed', 'Failed or stopped', found.filter(kinds.failed).length]]} />
      <${Select} aria-label="Workflow" value=${flow} set=${setFlow} empty="Every workflow" options=${names} /><input type="search" aria-label="Search runs" placeholder="Search input and output" value=${q} onInput=${e => setQ(e.target.value)} /></div>
    ${runs.length ? html`<${RunTable} runs=${runs.slice(0, 200)} now=${now} look=${look} />` : html`<${Empty} title="No runs match">Change the filters above to see more.<//>`}
    <${Spend} key=${mainRuns().length} />`}</main>`;
}

/** What the runs of the last two weeks cost. */
function Spend() {
  const [s, set] = useState(null);
  const [at, hover] = useState(null);
  useEffect(() => { api.get('stats?days=14').then(set, () => {}); }, []);
  if (!s) return html`<section class="spend"></section>`;
  const top = Math.max(...s.series.map(d => d.cost), 0.01), most = Math.max(...s.agents.map(a => a.cost), 0.0001);
  const day = d => new Date(d.date).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const d = s.series[at ?? 13], limit = store.settings.get('main').dailyBudget;
  const ended = s.done + s.failed;
  return html`<section class="spend"><h2>${s.simulated ? 'What this would cost' : 'Spend'}, last 14 days</h2>
    <div class="split"><div><p class="figures"><span><b>${money(s.cost)}</b>${s.simulated ? 'at list prices, not charged' : `total, ${money(s.today)} today${limit ? ` of ${money(limit)}` : ''}`}</span><span><b>${ended ? `${Math.round((s.done / ended) * 100)}%` : '–'}</b>finished without failing</span><span><b>${span(s.median)}</b>typical run</span></p>
    <div class="chart" onMouseLeave=${() => hover(null)}>${s.series.map((x, i) => html`<button type="button" key=${x.date} class=${i === (at ?? 13) ? 'on' : ''} aria-label=${`${day(x)}: ${money(x.cost)}, ${plural(x.runs, 'call')}`} onMouseEnter=${() => hover(i)} onFocus=${() => hover(i)} onBlur=${() => hover(null)}><i style=${`height:${x.cost ? Math.max(3, (x.cost / top) * 100) : 0}%`}></i></button>`)}</div>
    <p class="axis"><span>${day(s.series[0])}</span><strong>${at == null ? 'Today' : day(d)}: ${money(d.cost)}, ${plural(d.runs, 'run')}</strong></p></div>
    ${s.agents.length > 0 && html`<div><h3>By agent</h3><ul class="bars">${s.agents.slice(0, 6).map(a => html`<li key=${a.id}><${Bullet} agent=${agentOf(a.id)} size=${22} /><span>${agentOf(a.id).name}</span><i><u style=${`width:${(a.cost / most) * 100}%;--c:${agentOf(a.id).color}`}></u></i><small>${money(a.cost)}</small></li>`)}</ul></div>`}</div></section>`;
}

/** Loads one run with its log and keeps both current while it is on screen. */
export function useRun(id) {
  useStore();
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState(null);
  const [, tick] = useState(0);
  const live = useRef({});
  useEffect(() => {
    if (!id) return;
    let events = null, queue = [], frame;
    live.current = {};
    const draw = () => { frame ??= requestAnimationFrame(() => { frame = null; tick(n => n + 1); }); };
    const watch = m => {
      if (m.runId !== id) return;
      const key = x => `${x.nodeId}|${x.lane ?? ''}`;
      if (m.type === 'delta') {
        if (m.kind === 'reset') delete live.current[key(m)];
        else { const l = (live.current[key(m)] ??= { text: '', thinking: '' }); l[m.kind] += m.text; }
      } else {
        if (['text', 'thinking', 'tool', 'turn'].includes(m.event.type)) delete live.current[key(m.event)];
        events ? events.push(m.event) : queue.push(m.event);
      }
      draw();
    };
    watchers.add(watch);
    api.get(`runs/${id}`).then(d => {
      const last = d.events.at(-1)?.at ?? 0;
      events = d.events;
      events.push(...queue.filter(e => e.at > last));
      const known = store.runs.get(id);
      if (!known || known.slim) store.runs.set(id, d.run);
      setDetail({ ...d, events });
      changed();
    }).catch(e => setError(e.message));
    return () => { watchers.delete(watch); cancelAnimationFrame(frame); };
  }, [id]);
  const run = store.runs.get(id);
  // Files and inner runs are read again when the run ends.
  useEffect(() => { if (detail && run && !active(run)) api.get(`runs/${id}`).then(d => setDetail(x => ({ ...d, events: x.events })), () => {}); }, [run?.status]);
  return { run: run?.slim ? detail?.run : run, events: detail?.events ?? [], files: detail?.files ?? [], children: detail?.children ?? [], live: live.current, error, ready: Boolean(detail) };
}

/** The moment a run is shown at. `at` is null while it shows the present, or the end of a finished run. */
function useReplay(run) {
  const [at, setAt] = useState(null);
  const [playing, play] = useState(false);
  const [speed, setSpeed] = useState(null);
  const now = useNow(Boolean(run && active(run)), 500);
  const line = run && axis(run, active(run) ? now : Math.max(now, lastMoment(run)));
  const fit = line ? [1, 2, 4, 8, 16, 32, 64].find(x => line.busy / x < 40_000) ?? 128 : 1;
  const hand = useRef({});
  Object.assign(hand.current, { line, speed: speed ?? fit });
  const seek = t => { hand.current.at = t; setAt(t); };
  useEffect(() => {
    if (!playing) return;
    let last = performance.now(), frame, shown = 0;
    const step = now => {
      const h = hand.current;
      let t = h.at + (now - last) * h.speed;
      last = now;
      // Waiting is skipped: the replay goes on where something happens next.
      const on = h.line.stretches.find(([, b]) => b >= t);
      if (!on || t >= h.line.end) { play(false); seek(null); return; }
      h.at = t = Math.max(t, on[0]);
      if (now - shown > 60) { shown = now; setAt(t); }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing]);
  return {
    at, playing, line, speed: speed ?? fit, setSpeed, seek: t => { play(false); seek(line && t >= line.end ? null : t); },
    toggle: () => { if (playing) return play(false); if (hand.current.at == null) seek(line.first); play(true); },
    live: () => { play(false); seek(null); }, now: () => hand.current.at ?? Date.now(),
  };
}

export function Run({ id }) {
  const { run, events: all, files, children, live, error, ready } = useRun(id);
  const [picked, pick] = useState(null);
  const [wide, setWide] = useState(false);
  const [ride, setRide] = useState(false);
  const replay = useReplay(run), { at } = replay;
  const on = run && active(run);
  const now = useNow(on);
  const events = useMemo(() => (at == null ? all : all.filter(e => e.at <= at)), [all, all.length, at]);
  const said = at == null ? null : n => { const w = wordsAt(all, n, at); return typeof w === 'string' ? w : toolWords(w); };
  const past = run && at != null ? { ...run, steps: stepsAt(run, at), status: 'running', output: null, endedAt: null } : run;
  // While work is going on, the camera stays with it; the rest of the line is one drag away.
  const busy = past?.graph.nodes.filter(n => ['running', 'waiting'].includes(past.steps[n.id]?.status)).map(n => n.id) ?? [];
  const small = innerWidth <= 900;
  useStage({ focus: { line: run && lineOf(run), nodes: picked ? [picked] : small && busy.length && !ride ? busy.slice(0, 1) : undefined }, run: id, picked, frame: at == null ? 0 : Math.round(at / 200), at: replay.now, said, onPick: n => pick(o => (n === o ? null : n)) });
  useEffect(() => { if (stage.world) { stage.world.ride = ride; stage.world.wake(); } return () => { if (stage.world) stage.world.ride = false; }; }, [ride]);
  if (error) return html`<main class="sheet" data-cover="right"><h1>Run not found</h1><p class="lede">${error} <a href="#runs">See all runs</a></p></main>`;
  if (!run || !ready) return html`<main class="sheet" data-cover="right"><p class="boot">Loading the run…</p></main>`;
  const u = run.usage;
  const group = store.groups.get(run.groupId), standing = on ? run.standing ?? [] : [], held = on && (run.held || standing.length > 0);
  const asks = at == null ? pending().filter(a => a.runId === id) : [];
  const flow = store.workflows.get(run.workflowId);
  const failed = run.status === 'failed';
  const step = run.graph.nodes.find(n => n.id === picked);
  const again = async () => go(`run-${(await api.post(`workflows/${flow.id}/run`, { input: run.input })).id}`);
  const retry = from => async () => go(`run-${(await api.post(`runs/${id}/retry`, { from })).id}`);
  const hold = f => () => api.post(`runs/${id}/hold`, f);
  const names = ids => ids.map(x => `“${run.graph.nodes.find(n => n.id === x)?.name}”`).join(' and ');
  const remove = async () => { if (await confirmDelete('Delete this run?', 'Its log, output and files are removed for good.')) { await api.del(`runs/${id}`); go('runs'); } };
  return html`<main class=${`sheet run ${wide ? 'wide' : ''}`} data-cover="right">
    <div class="crumbs"><p class="crumb"><a href="#runs">Runs</a>${group ? html` / <a href=${`#${group.kind}-${group.id}`}>${group.kind === 'race' ? 'Race' : 'List'}</a>` : run.parentId ? html` / <a href=${`#run-${run.parentId}`}>outer run</a>` : flow && html` / <a href=${`#workflow-${flow.id}`}>${flow.name}</a>`}</p>
      <button type="button" class="quiet square widen" aria-pressed=${wide} aria-label="Wide page" title="Wide page" onClick=${() => setWide(!wide)}><${Icon} name="wide" /></button></div><header class="head"><h1>${title(run)}</h1></header>
    <p class="facts"><${Status} value=${run.status} />${run.simulated && html`<${Simulated} />`}<span>${span((run.endedAt ?? now) - run.startedAt)}</span><span title=${`${u.in.toLocaleString()} in, ${u.read.toLocaleString()} from cache, ${u.write.toLocaleString()} written to cache, ${u.out.toLocaleString()} out`}>${count(u.in + u.read + u.write + u.out)} tokens</span><span>${money(run.cost)}${run.budget ? ` of ${money(run.budget)}` : ''}</span><span>${TRIGGERS[run.trigger]}, ${when(run.startedAt)}</span></p>
    <div class="acts">${on ? html`${held ? html`<${Action} class="go" run=${hold({ held: false, stops: (run.stops ?? []).filter(x => !standing.includes(x)) })}><${Icon} name="play" size=${18} />Let it go<//>` : html`<${Action} run=${hold({ held: true })}><${Icon} name="pause" size=${18} />Hold<//>`}<${Action} class=${held ? '' : 'quiet'} run=${() => api.post(`runs/${id}/cancel`)}><${Icon} name="stop" />Stop<//>` : html`${failed && html`<${Action} class="go" run=${retry()}><${Icon} name="retry" />Continue from the failure<//>`}${flow && html`<${Action} run=${again}><${Icon} name="train" />Run again<//>`}<${Action} class="quiet" run=${remove}><${Icon} name="trash" />Delete<//>`}</div>
    ${failed && at == null && html`<p class="alert"><${Icon} name="bang" />${run.error}</p>`}
    ${held && at == null && html`<p class="note held"><${Icon} name="pause" size=${18} /><span>${standing.length ? `Held before ${names(standing)}. Until you let it go, you can pick a finished step and change its result.` : 'The train stops as soon as the steps at work are done.'}</span></p>`}
    ${run.sent && at == null && html`<p class=${run.sent.ok ? 'muted' : 'alert'}>${run.simulated ? `A live run would now have sent its result to ${run.sent.host}. In simulation nothing leaves this machine.` : run.sent.ok ? `The result was sent to ${run.sent.host}.` : html`<${Icon} name="bang" /><span>The result did not reach ${run.sent.host}: ${run.sent.answer}</span>`}</p>`}
    ${asks.map(a => html`<${Decision} key=${a.id} a=${a} bare />`)}
    ${step ? html`<${Step} key=${picked} run=${past} n=${step} events=${events} live=${at == null ? live : {}} said=${said} retry=${!on && !run.parentId ? retry(step.id) : null} doc=${at == null ? run : null} close=${() => pick(null)} />`
      : html`${!asks.length && html`<${Result} run=${past} events=${events} live=${at == null ? live : {}} said=${said} />`}
        <details class="more"><summary>Input</summary><${Markdown} text=${run.input} /></details>
        ${files.length > 0 && html`<h3>Files</h3><ul class="files">${files.map(f => html`<li key=${f.id}><${Action} class="quiet" run=${async () => download(f.name.split('/').pop(), (await api.get(`files/${f.runId}/${encodeURIComponent(f.name)}`)).content)}><${Icon} name="file" />${f.name}<small>${count(f.size)}B</small><//></li>`)}</ul>`}
        ${children.length > 0 && html`<h3>Inner runs</h3><ul class="files">${children.map(c => html`<li key=${c.id}><a href=${`#run-${c.id}`}>${c.name}</a> <${Status} value=${c.status} /></li>`)}</ul>`}`}</main>
    <${Reel} run=${run} replay=${replay} now=${now} picked=${picked} pick=${pick} ride=${ride} setRide=${setRide} />`;
}

/** Every step on a time axis, with a playhead: drag it to see the railway as it was at that moment. */
function Reel({ run, replay, now, picked, pick, ride, setRide }) {
  const { at, line, playing } = replay, on = active(run), head = line.pos(at ?? (on ? now : line.end));
  const rows = run.graph.nodes.filter(n => !['start', 'output'].includes(n.type) && run.steps[n.id]?.status !== 'skipped').map(n => [n, run.steps[n.id]]).sort((a, b) => (a[1]?.startedAt ?? Infinity) - (b[1]?.startedAt ?? Infinity));
  const tracks = useRef();
  const scrub = e => { const r = tracks.current.getBoundingClientRect(); replay.seek(line.time((e.clientX - r.left) / r.width)); };
  const shown = at == null ? run.steps : stepsAt(run, at);
  return html`<section class="reel" data-cover="bottom" aria-label="Timeline"><header>
      <button type="button" class="play" aria-label=${playing ? 'Pause' : 'Play'} onClick=${replay.toggle}><${Icon} name=${playing ? 'pause' : 'play'} /></button>
      <b class="time">${mmss((at ?? (on ? now : run.endedAt)) - run.startedAt)}<span> / ${mmss((run.endedAt ?? now) - run.startedAt)}</span></b>
      <${Select} aria-label="Speed" value=${String(replay.speed)} set=${v => replay.setSpeed(Number(v))} options=${[1, 2, 4, 8, 16, 32, 64, 128].map(x => [String(x), `${x}×`])} />
      ${on ? html`<button type="button" class=${`live-pill ${at == null ? 'on' : ''}`} onClick=${replay.live} aria-pressed=${at == null}><i></i>Live</button>` : at != null && html`<button type="button" class="quiet" onClick=${replay.live}>To the end</button>`}
      <span class="views"><button type="button" class="quiet" aria-pressed=${ride} onClick=${() => { setRide(!ride); if (!ride && !on && at == null) replay.toggle(); }}><${Icon} name="train" />Ride along</button>
        <button type="button" class="quiet square" aria-label="Show the whole line" title="Show the whole line" onClick=${() => { setRide(false); pick(null); stage.world?.home(); }}><${Icon} name="fit" /></button></span></header>
    <div class="rows"><ol>${rows.map(([n, s]) => html`<li key=${n.id}><button type="button" aria-pressed=${picked === n.id} onClick=${() => pick(picked === n.id ? null : n.id)}><${Status} value=${shown[n.id]?.status ?? 'queued'} small /><span>${n.name}</span><small>${s?.reused ? 'kept' : s?.startedAt ? span((s.endedAt ?? now) - s.startedAt) : ''}</small></button></li>`)}</ol>
      <div class="tracks" ref=${tracks} onPointerDown=${e => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); scrub(e); }} onPointerMove=${e => e.buttons && e.currentTarget.hasPointerCapture(e.pointerId) && scrub(e)}>
        ${rows.map(([n, s]) => { const a = s?.startedAt && !s.reused ? line.pos(s.startedAt) : 0, b = s?.startedAt && !s.reused ? line.pos(s.endedAt ?? now) : 0; return html`<div key=${n.id} class=${`lane-row ${s?.status ?? ''} t-${n.type}`}>${b > 0 && html`<i style=${`left:${a * 100}%;width:max(4px,${(b - a) * 100}%);--c:${n.agentId ? agentOf(n.agentId, run.cast).color : 'var(--ink)'}`}></i>`}</div>`; })}
        <span class="head" style=${`left:${head * 100}%`}></span>
        <input type="range" min="0" max="1000" value=${Math.round(head * 1000)} aria-label="Moment shown" aria-valuetext=${mmss((at ?? run.endedAt ?? now) - run.startedAt)} onInput=${e => replay.seek(line.time(e.target.value / 1000))} /></div></div></section>`;
}

function Result({ run, events, live, said }) {
  const text = run.output;
  if (text) return html`<article class="paper"><header><h2>Result</h2><${Action} class="quiet" run=${() => copy(text)}><${Icon} name="copy" size=${18} />Copy<//></header><${Markdown} text=${text} /></article>`;
  if (active(run)) {
    const busy = run.graph.nodes.filter(n => ['running', 'waiting'].includes(run.steps[n.id]?.status));
    return html`${busy.map(n => html`<${Glimpse} key=${n.id} n=${n} run=${run} events=${events} live=${live} said=${said} tall=${busy.length === 1} />`)}${!busy.length && html`<p class="muted">The train is on its way to the next stop.</p>`}`;
  }
  return html`<p class="muted">${run.status === 'cancelled' ? 'The run was stopped before it produced a result.' : run.status === 'rejected' ? 'The work was rejected, so there is no result.' : 'This run has no output.'} Pick a station to see what happened there.</p>`;
}

/** The latest words of a step that is still working. */
function Glimpse({ n, run, events, live, said, tall }) {
  const own = Object.entries(live).filter(([k]) => k.startsWith(`${n.id}|`)).map(([, v]) => v.text || v.thinking).join('\n\n');
  const last = own || said?.(n.id) || events.findLast(e => e.nodeId === n.id && ['text', 'thinking', 'tool'].includes(e.type));
  const words = typeof last === 'string' ? last : last?.type === 'tool' ? toolWords(last) : last?.text;
  const a = n.agentId && agentOf(n.agentId, run.cast);
  return html`<section class="glimpse"><header>${a ? html`<${Bullet} agent=${a} size=${28} />` : html`<${Status} value=${run.steps[n.id].status} small />`}<h2>${n.name}</h2></header><div class=${`tail ${tall ? 'tall' : ''}`}><${Markdown} text=${words || (run.steps[n.id].status === 'waiting' ? 'Waiting for your decision' : 'Starting…')} /></div>${!said && html`<${Radio} run=${run} n=${n} />`}</section>`;
}

/** Sends a message to an agent while it works. */
function Radio({ run, n }) {
  const [text, setText] = useState('');
  if (!HEARS.includes(n.type) || run.steps[n.id]?.status !== 'running' || !active(run)) return null;
  const who = agentOf(n.agentId, run.cast).name;
  const send = async () => { await api.post(`runs/${run.id}/say`, { nodeId: n.id, text }); setText(''); toast(`${who} reads this at the next turn`); };
  return html`<form class="radio" onSubmit=${e => { e.preventDefault(); e.currentTarget.querySelector('button').click(); }}><${Icon} name="radio" /><input value=${text} onInput=${e => setText(e.target.value)} aria-label=${`Message to ${who}`} placeholder=${`Tell ${who} something while it works`} /><${Action} class="square" aria-label="Send" disabled=${!text.trim()} run=${send}><${Icon} name="send" size=${18} /><//></form>`;
}

/** Tells an agent something it should do from now on. */
function Teach({ agentId, run }) {
  const [text, setText] = useState('');
  const agent = store.agents.get(agentId);
  if (!agent) return null;
  const send = async () => { await api.post(`agents/${agentId}/lessons`, { text, source: run.name }); setText(''); toast(`${agent.name} will work by this from now on`); };
  return html`<form class="radio teach" onSubmit=${e => { e.preventDefault(); e.currentTarget.querySelector('button').click(); }}><${Icon} name="memory" /><input value=${text} onInput=${e => setText(e.target.value)} maxlength="600" aria-label=${`Lesson for ${agent.name}`} placeholder=${`Teach ${agent.name} something for next time`} /><${Action} class="square" aria-label="Teach" disabled=${!text.trim()} run=${send}><${Icon} name="check" size=${18} /><//></form>`;
}

/** `doc` is the run as it really is, given only while the page shows the present. */
function Step({ run, n, events, live, said, retry, doc, close }) {
  const s = run.steps[n.id];
  const own = useMemo(() => events.filter(e => e.nodeId === n.id), [events, events.length, n.id]);
  const lanes = [...new Set(own.map(e => e.lane ?? ''))];
  const [tab, setTab] = useState(s?.output != null && !['running', 'waiting'].includes(s.status) ? 'output' : 'log');
  const [lane, setLane] = useState(null);
  const shown = lane != null && lanes.includes(lane) ? lane : lanes.length > 1 ? null : lanes[0] ?? '';
  const crew = stepAgents(n), on = doc && active(doc), stops = doc?.stops ?? [], set = stops.includes(n.id);
  const [draft, setDraft] = useState(null);
  const text = typeof s?.output === 'string' ? s.output : JSON.stringify(s?.output, null, 2);
  const open = doc && s?.status === 'done' && !['start', 'output'].includes(n.type) && (on ? ![...downstream(doc.graph, n.id)].some(x => doc.steps[x]) : Boolean(retry));
  const keep = async () => { const r = await api.put(`runs/${doc.id}/steps/${n.id}`, { output: draft }); setDraft(null); if (r.id !== doc.id) go(`run-${r.id}`); else toast('Changed. The next steps work with your version.'); };
  return html`<header class="sub"><h2>${n.name}</h2><button type="button" class="quiet square" aria-label="Back to the run" onClick=${close}><${Icon} name="close" /></button></header>
    <p class="facts"><${Status} value=${s?.status ?? 'queued'} />${crew.map(id => html`<span key=${id} class="who"><${Bullet} agent=${agentOf(id, run.cast)} size=${20} />${agentOf(id, run.cast).name}</span>`)}${s?.cost > 0 && html`<span>${money(s.cost)}</span>`}${s?.attempts > 1 && html`<span>${s.attempts} attempts</span>`}</p>
    ${on && !s && html`<button type="button" class="stop-here" aria-pressed=${set} onClick=${() => api.post(`runs/${doc.id}/hold`, { stops: set ? stops.filter(x => x !== n.id) : [...stops, n.id] }).catch(e => toast(e.message, 'bad'))}><i class="arm-icon" aria-hidden="true"></i>${set ? doc.standing?.includes(n.id) ? 'Clear the signal' : 'The train will stop before this step' : 'Stop the train before this step'}</button>`}
    ${s?.note && html`<p class="note">${s.note}</p>`}${s?.error && html`<p class="alert"><${Icon} name="bang" />${s.error}</p>`}
    ${s?.childId && html`<p><a href=${`#run-${s.childId}`}>Open the inner run</a></p>`}
    ${!said && html`<${Radio} run=${run} n=${n} />`}
    <div class="bar"><${Tabs} value=${tab} set=${setTab} options=${[['output', 'Output'], ['log', 'Log', own.length || null]]} />${retry && s && html`<${Action} class="quiet" run=${retry}><${Icon} name="retry" size=${18} />Run again from here<//>`}${open && draft == null && html`<button type="button" class="quiet" onClick=${() => { setTab('output'); setDraft(text); }}><${Icon} name="edit" size=${18} />Change it</button>`}</div>
    ${tab === 'output' ? html`${draft != null ? html`<${Area} rows=${14} value=${draft} set=${setDraft} aria-label=${`Result of ${n.name}`} /><div class="acts"><${Action} class="go" disabled=${!draft.trim() || draft === text} run=${keep}>${on ? 'Use my version' : 'Go on from my version'}<//><button type="button" class="quiet" onClick=${() => setDraft(null)}>Cancel</button></div>`
        : s?.output != null && s.output !== '' ? html`<${Markdown} text=${text} />` : html`<p class="muted">${s?.status === 'skipped' ? 'The run took another line, so this step was not needed.' : 'No output yet. The log shows what is happening.'}</p>`}
        ${s?.sources?.length > 0 && html`<h3>Sources</h3><ol class="sources">${s.sources.map(x => html`<li key=${x.url}><a href=${x.url} target="_blank" rel="noreferrer noopener">${x.title}</a></li>`)}</ol>`}${doc && draft == null && s?.status === 'done' && n.agentId && html`<${Teach} agentId=${n.agentId} run=${doc} />`}`
      : html`${lanes.length > 1 && html`<${Tabs} value=${shown} set=${setLane} options=${[[null, 'All'], ...lanes.map(l => [l, l || agentOf(n.agentId, run.cast).name])]} />`}<${Log} events=${shown == null ? own : own.filter(e => (e.lane ?? '') === shown)} live=${Object.entries(live).filter(([k]) => (shown == null ? k.startsWith(`${n.id}|`) : k === `${n.id}|${shown}`))} cast=${run.cast} many=${shown == null && lanes.length > 1} />`}`;
}

/** The log of a step as stops along a line. Tool calls are shown together with their results. */
export function Log({ events, live, cast, many }) {
  const results = new Map(events.filter(e => e.type === 'result').map(e => [e.id, e]));
  if (!events.length && !live.length) return html`<p class="muted">Nothing has happened in this step yet.</p>`;
  const tag = e => many && e.lane && html`<small class="lane">${e.lane}</small>`;
  return html`<ol class="log">${events.filter(e => e.type !== 'result').map((e, i) => {
    const c = e.agentId ? agentOf(e.agentId, cast).color : 'var(--ink)';
    const r = e.type === 'tool' && results.get(e.id);
    return html`<li key=${i} class=${`e-${e.type}`} style=${`--c:${c}`}>
      ${e.type === 'prompt' ? html`<details><summary>${tag(e)}Task given to ${e.agentId ? agentOf(e.agentId, cast).name : 'the model'}</summary><${Markdown} text=${e.text} /></details>`
        : e.type === 'thinking' ? html`<details><summary>${tag(e)}Thinking</summary><${Markdown} text=${e.text} /></details>`
        : e.type === 'text' ? html`${tag(e)}<${Markdown} text=${/^\s*\{/.test(e.text) ? `\`\`\`json\n${pretty(e.text)}\n\`\`\`` : e.text} />`
        : e.type === 'tool' ? html`<details class=${r?.failed ? 'failed' : ''}><summary>${tag(e)}<strong>${toolName(e.name)}</strong> <span>${brief(e.input)}</span>${r ? html`<small>${r.failed ? 'failed, ' : ''}${span(r.ms)}</small>` : html`<small class="busy-dot">working</small>`}</summary><h4>Input</h4><pre><code>${JSON.stringify(e.input, null, 2)}</code></pre>${r && html`<h4>Result</h4><pre><code>${r.output}</code></pre>`}</details>`
        : e.type === 'turn' ? html`<small>${tag(e)}${e.model} · ${count(e.usage.in + e.usage.read + e.usage.write)} in, ${count(e.usage.out)} out · ${money(e.usage.cost)} · ${span(e.ms)}</small>`
        : e.type === 'said' ? html`<b>You</b> ${e.text}`
        : html`${tag(e)}${e.text}`}</li>`;
  })}${live.map(([k, v]) => html`<li key=${k} class="e-text live">${many && html`<small class="lane">${k.split('|')[1]}</small>`}${v.text ? html`<${Markdown} text=${v.text} />` : html`<p class="muted">${v.thinking || 'Thinking…'}</p>`}</li>`)}</ol>`;
}
const pretty = t => { try { return JSON.stringify(JSON.parse(t), null, 2); } catch { return t; } };
const toolName = n => store.tools.find(t => t.id === n)?.label ?? (n === 'delegate' ? 'Delegate' : n);
const brief = i => { const v = i?.member ? `to ${i.member}: ${i.task}` : i?.query ?? i?.url ?? i?.name ?? i?.title ?? Object.values(i ?? {})[0]; const l = String(v ?? '').split('\n')[0]; return l.length > 90 ? `${l.slice(0, 88).trimEnd()}…` : l; };
