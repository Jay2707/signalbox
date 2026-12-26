// Sending one workflow several times: a list with a run for each row, or a race between models or versions.
import { html, useEffect, useRef, useState } from '../vendor/standalone.module.js';
import { active, api, go, groupRow, mainRuns, settings, store, useNow, useStore } from '../api.js';
import { Action, Icon, Markdown, Select, Simulated, Status, Tabs, confirmDelete, copy, download, toast } from '../ui.js';
import { csvOf, csvRows, fields, money, plural, rowName, span, when } from '../format.js';
import { lastMoment } from '../story.js';
import { stage, useLook, useStage } from '../stage.js';

const lines = text => text.split('\n').map(l => l.trim()).filter(Boolean);

/** The ways to send work, shared by the home page and the Run dialog. `text` is what is written in the box of the page. */
export function useSend(flow, text) {
  useStore();
  const [mode, setMode] = useState('once');
  const [file, setFile] = useState(null);
  const [versions, setVersions] = useState([]);
  const second = store.models.find(m => m.id !== (flow?.model ?? settings().model))?.id;
  const [cars, setCars] = useState(['now', `m:${second}`]);
  useEffect(() => {
    setVersions([]);
    setCars(c => (c.some(x => x[0] === 'v') ? ['now', `m:${second}`] : c));
    if (mode === 'race' && flow?.id) api.get(`workflows/${flow.id}/versions`).then(setVersions, () => {});
  }, [mode, flow?.id, flow?.version]);
  const rows = mode === 'list' ? file?.rows ?? lines(text) : [], n = mode === 'list' ? rows.length : mode === 'race' ? cars.length : 1;
  const input = text.trim() || flow?.sample || '';
  const costs = mainRuns().filter(r => r.workflowId === flow?.id && r.status === 'done' && r.simulated === store.provider.simulated).map(r => r.cost).sort((a, b) => a - b);
  const about = n > 1 && costs.length ? `About ${money(costs[costs.length >> 1] * n)} for ${n} runs, going by earlier ones.` : '';
  const options = [['now', 'As it is now'], ...store.models.map(m => [`m:${m.id}`, `All on ${m.name}`]), ...versions.map(v => [`v:${v.version}`, `Version ${v.version}, ${when(v.at)}`])];
  const read = async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const found = /\.(csv|tsv)$/i.test(f.name) ? csvRows(await f.text()) : lines(await f.text());
    if (!found.length || found.length > 100) return toast(found.length ? `${f.name} has ${found.length} rows. The limit is 100.` : `${f.name} is empty.`, 'bad');
    setFile({ name: f.name, rows: found });
  };
  return {
    mode, file, off: mode === 'list' ? !n || n > 100 : !input,
    label: mode === 'list' ? (n ? `Send ${plural(n, 'train')}` : 'Send the list') : mode === 'race' ? 'Start the race' : text.trim() || !flow?.sample ? 'Send it off' : 'Send off the sample',
    hint: mode === 'list' ? 'One piece of work on each line' : null,
    modes: html`<${Tabs} label="How to send it" value=${mode} set=${setMode} options=${[['once', 'Once'], ['list', 'A list'], ['race', 'A race']]} />`,
    extras: mode === 'list' ? html`<div class="extras">${file ? html`<p class="rows-file"><${Icon} name="file" /><span><b>${plural(file.rows.length, 'row')} from ${file.name}</b><small>${rowName(file.rows[0])}</small></span><button type="button" class="quiet square" aria-label="Remove the file" onClick=${() => setFile(null)}><${Icon} name="close" size=${18} /></button></p>`
        : html`<label class="button quiet"><${Icon} name="upload" size=${18} />Use a CSV file<input type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" class="sr" onChange=${read} /></label>`}
        <small>${n > 100 ? `${n} lines. The limit is 100.` : about || (file ? 'Prompts can use the columns, as in {{input.name}}.' : 'Every line becomes a run of its own.')}</small></div>`
      : mode === 'race' ? html`<div class="extras"><div class="entrants">${cars.map((c, i) => html`<span key=${i}><${Select} aria-label=${`Train ${i + 1}`} value=${c} set=${v => setCars(cars.map((x, k) => (k === i ? v : x)))} options=${options} />${cars.length > 2 && html`<button type="button" class="quiet square" aria-label=${`Remove train ${i + 1}`} onClick=${() => setCars(cars.filter((_, k) => k !== i))}><${Icon} name="close" size=${16} /></button>`}</span>`)}
          ${cars.length < 4 && html`<button type="button" class="quiet" onClick=${() => setCars([...cars, options.find(o => !cars.includes(o[0]) && o[0] !== `m:${settings().model}`)?.[0] ?? 'now'])}><${Icon} name="plus" size=${16} />Train</button>`}</div>
        <small>In a race approvals pass by themselves, and tools set to “Ask first” are declined. ${about}</small></div>` : null,
    /** Starts everything and returns the page that shows it. */
    async send() {
      if (mode === 'once') return `run-${(await api.post(`workflows/${flow.id}/run`, { input })).id}`;
      if (mode === 'list') return `batch-${(await api.post('groups', { kind: 'batch', workflowId: flow.id, rows })).id}`;
      return `race-${(await api.post('groups', { kind: 'race', workflowId: flow.id, input, entrants: cars.map(c => (c[0] === 'm' ? { model: c.slice(2) } : c[0] === 'v' ? { version: Number(c.slice(2)) } : {})) })).id}`;
    },
  };
}

/** The full documents of the runs in a group: the live list in the store has only the start of each result. */
function useFull(g, runs) {
  const [full, set] = useState({});
  const key = runs.map(r => `${r.id}${r.status}`).join();
  useEffect(() => { if (g) api.get(`groups/${g.id}`).then(d => set(Object.fromEntries(d.runs.map(r => [r.id, r]))), () => {}); }, [g?.id, key]);
  return full;
}

export function Group({ id }) {
  const g = useStore().groups.get(id);
  if (!g) return html`<${Gone} />`;
  return g.kind === 'race' ? html`<${Race} g=${g} />` : html`<${List} g=${g} />`;
}
function Gone() {
  useStage({ focus: {}, quiet: true });
  return html`<main class="sheet" data-cover="right"><h1>Nothing here any more</h1><p class="lede">This race or list was deleted. <a href="#runs">See all runs</a></p></main>`;
}

const Crumbs = ({ g, wide, setWide }) => { const flow = store.workflows.get(g.workflowId); return html`<div class="crumbs"><p class="crumb"><a href="#runs">Runs</a>${flow && html` / <a href=${`#workflow-${flow.id}`}>${flow.name}</a>`}</p>
  <button type="button" class="quiet square widen" aria-pressed=${wide} aria-label="Wide page" title="Wide page" onClick=${() => setWide(!wide)}><${Icon} name="wide" /></button></div>`; };
const remove = async g => { if (await confirmDelete(g.kind === 'race' ? 'Delete this race?' : 'Delete this list?', 'Its runs are removed with their logs and files.')) { await api.del(`groups/${g.id}`); go('runs'); } };

// ---- A race ----

/** Plays a finished race again on the railway, all trains leaving together. */
function useRerun(runs) {
  const [on, set] = useState(false), t0 = useRef(null);
  const first = Math.min(...runs.map(r => r.startedAt)), last = Math.max(...runs.map(r => lastMoment(r)));
  const speed = (last - first) / Math.min(14_000, Math.max(8000, last - first)); // short races play slower than they were
  const now = () => (t0.current == null ? Date.now() : Math.min(last, first + (performance.now() - t0.current) * speed));
  useEffect(() => {
    if (!on) return;
    t0.current = performance.now();
    const t = setInterval(() => { stage.world?.wake(); if (performance.now() - t0.current > (last - first) / speed + 1500) set(false); }, 100);
    return () => { clearInterval(t); t0.current = null; };
  }, [on]);
  return { on, now, toggle: () => set(!on) };
}

function Race({ g }) {
  const runs = g.entries.map(e => ({ ...e, run: store.runs.get(e.runId) })).filter(e => e.run);
  const row = groupRow(g), on = row && active(row), now = useNow(on, 250);
  const [picked, pick] = useState(null);
  const [wide, setWide] = useState(false);
  const full = useFull(g, runs.map(e => e.run));
  const again = useRerun(runs.map(e => e.run));
  useStage({ focus: { race: true }, race: g.id, quiet: true, at: again.now, onLine: pick });
  if (!row) return html`<${Gone} />`;
  const v = g.verdict, flow = store.workflows.get(g.workflowId);
  const time = r => (r.endedAt ?? now) - r.startedAt, slowest = Math.max(...runs.map(e => time(e.run)));
  const home = runs.filter(e => e.run.status === 'done').sort((a, b) => time(a.run) - time(b.run)), place = e => home.indexOf(e) + 1;
  const order = [...home, ...runs.filter(e => !home.includes(e))];
  const best = runs.find(e => e.runId === v?.winner), shown = runs.find(e => e.runId === picked) ?? best ?? order[0];
  const rerun = async () => go(`race-${(await api.post('groups', { kind: 'race', workflowId: g.workflowId, input: g.input, entrants: g.entries.map(e => (e.model ? { model: e.model } : { version: e.version })) })).id}`);
  const use = async () => {
    const doc = best.model ? { ...flow, model: best.model } : (await api.get(`workflows/${flow.id}/versions`)).find(x => x.version === best.version)?.doc;
    if (!doc) throw new Error('This version is no longer kept.');
    await api.put(`workflows/${flow.id}`, { ...doc, notify: flow.notify });
    toast(`${flow.name} now runs like the winner`);
  };
  const result = e => html`<article class="paper" key=${e.runId}><header><h2>${e.label}</h2><${Action} class="quiet square" aria-label="Copy the result" run=${() => copy(full[e.runId]?.output ?? '')}><${Icon} name="copy" size=${18} /><//></header>
    <p class="facts"><a href=${`#run-${e.runId}`}>Open the run</a>${!on && e.run.status === 'done' && (v?.winner === e.runId ? html`<b class="won"><${Icon} name="check" size=${16} />Winner</b>` : html`<${Action} class="linkish" run=${() => api.post(`groups/${g.id}/pick`, { runId: e.runId })}>Make it the winner<//>`)}</p>
    ${e.run.error ? html`<p class="alert"><${Icon} name="bang" />${e.run.error}</p>` : full[e.runId]?.output ? html`<${Markdown} text=${full[e.runId].output} />` : html`<p class="muted">${active(e.run) ? 'Still on its way.' : 'It ended without a result.'}</p>`}</article>`;
  return html`<main class=${`sheet run group ${wide ? 'wide' : ''}`} data-cover="right"><${Crumbs} g=${g} wide=${wide} setWide=${setWide} /><header class="head"><h1>${g.input.split('\n')[0]}</h1></header>
    <p class="facts"><${Status} value=${row.status} />${row.simulated && html`<${Simulated} />`}<span>${plural(runs.length, 'train')}</span><span>${money(row.cost)}</span><span>Race, ${when(g.at)}</span></p>
    <div class="acts">${on ? html`<${Action} run=${() => api.post(`groups/${g.id}/cancel`)}><${Icon} name="stop" />Stop the race<//>` : html`<button type="button" class="needs-3d" onClick=${again.toggle}><${Icon} name=${again.on ? 'stop' : 'play'} />${again.on ? 'Stop the replay' : 'Watch it again'}</button>${flow && html`<${Action} class="quiet" run=${rerun}><${Icon} name="retry" />Race again<//>`}<${Action} class="quiet square" aria-label="Delete the race" run=${() => remove(g)}><${Icon} name="trash" /><//>`}</div>
    <ol class="standings">${order.map(e => { const s = v?.scores?.find(x => x.runId === e.runId); return html`<li key=${e.runId} class=${v?.winner === e.runId ? 'won' : ''}><button type="button" aria-pressed=${shown === e} onClick=${() => pick(e.runId)}>
        <b class="place">${e.run.status === 'done' ? place(e) : html`<${Status} value=${e.run.status} small />`}</b><strong>${e.label}${v?.winner === e.runId && html`<span class="tag warn">Winner</span>`}</strong><span class="num">${span(time(e.run))}</span><span class="num">${money(e.run.cost)}</span>${v?.scores && html`<span class="num">${s ? `${s.score}/10` : '–'}</span>`}
        <i class="lap ${e.run.status}"><u style=${`width:${(time(e.run) / slowest) * 100}%`}></u></i>${s && html`<small>${s.reason}</small>`}</button></li>`; })}</ol>
    ${!on && home.length > 1 && !v?.scores && html`<div class="ask-judge"><${Action} class="go" run=${() => api.post(`groups/${g.id}/judge`)}><${Icon} name="tests" />Have a judge compare them<//><p>It reads the results without knowing which set-up made them. You can also pick the winner yourself.</p></div>`}
    ${best && flow && (best.model ? flow.model !== best.model : best.version) && html`<p class="note use"><span>${best.label} won. Use it for every run of ${flow.name} from now on?</span><${Action} run=${use}>Use the winner<//></p>`}
    ${row.simulated && html`<p class="muted">In a simulated race the times are made up, and every train carries the same canned text. The costs use list prices.</p>`}
    ${wide ? html`<div class="heats" style=${`--n:${runs.length}`}>${order.map(result)}</div>` : result(shown)}</main>`;
}

// ---- A list ----

/** The table to take away: columns of a CSV input stay columns. */
const table = runs => {
  const inputs = runs.map(r => fields(r.input) ?? { input: r.input });
  const head = [...new Set(inputs.flatMap(Object.keys))];
  return csvOf([[...head, 'status', 'result', 'seconds', 'usd'], ...runs.map((r, i) => [...head.map(h => inputs[i][h]), r.status, r.output ?? r.error, r.endedAt ? ((r.endedAt - r.startedAt) / 1000).toFixed(1) : '', r.cost.toFixed(4)])]);
};

function List({ g }) {
  const runs = g.entries.map(e => store.runs.get(e.runId)).filter(Boolean), row = groupRow(g), on = row && active(row), now = useNow(on);
  const [wide, setWide] = useState(false);
  const [seen, look] = useLook(null);
  const at = runs.find(r => r.id === seen) ?? runs.find(r => r.status === 'waiting') ?? runs.find(active) ?? runs.at(-1);
  useStage({ focus: { line: g.workflowId }, run: at?.id, onPick: () => at && go(`run-${at.id}`) });
  if (!row) return html`<${Gone} />`;
  const n = s => runs.filter(r => s.includes(r.status)).length, done = n(['done']), bad = n(['failed', 'cancelled']), waits = n(['waiting']);
  return html`<main class=${`sheet run group ${wide ? 'wide' : ''}`} data-cover="right"><${Crumbs} g=${g} wide=${wide} setWide=${setWide} /><header class="head"><h1>${plural(runs.length, 'train')} for ${g.name}</h1></header>
    <p class="facts"><${Status} value=${row.status} />${row.simulated && html`<${Simulated} />`}<span>${done} of ${runs.length} arrived</span><span>${span((row.endedAt ?? now) - g.at)}</span><span>${money(row.cost)}</span><span>List, ${when(g.at)}</span></p>
    <ol class="convoy" aria-label="Trains of this list"><li class="engine" aria-hidden="true"><${Icon} name="train" /></li>${runs.map((r, i) => html`<li key=${r.id}><a href=${`#run-${r.id}`} class=${`is-${r.status}`} aria-label=${`${i + 1}, ${r.status}`} title=${rowName(r.input)} onMouseEnter=${() => look(r.id)} onFocus=${() => look(r.id)}></a></li>`)}</ol>
    <div class="acts">${on && html`<${Action} run=${() => api.post(`groups/${g.id}/cancel`)}><${Icon} name="stop" />Stop all<//>`}${waits > 0 && html`<a class="button go" href="#approvals">Decide ${waits}</a>`}${!on && bad > 0 && html`<${Action} class="go" run=${() => api.post(`groups/${g.id}/retry`)}><${Icon} name="retry" />Run the ${bad} that failed again<//>`}
      ${done > 0 && html`<${Action} run=${async () => download(`${g.name}.csv`, table((await api.get(`groups/${g.id}`)).runs))}><${Icon} name="download" />Results as CSV<//>`}${!on && html`<${Action} class="quiet square" aria-label="Delete the list" run=${() => remove(g)}><${Icon} name="trash" /><//>`}</div>
    <ol class="freight">${runs.map((r, i) => html`<li key=${r.id} class=${at === r ? 'on' : ''} onMouseEnter=${() => look(r.id)}><a href=${`#run-${r.id}`} onFocus=${() => look(r.id)}><${Status} value=${r.status} small /><b>${i + 1}. ${rowName(r.input)}</b><span class="num">${span((r.endedAt ?? now) - r.startedAt)}</span><small>${r.output ?? r.error ?? ''}</small></a></li>`)}</ol></main>`;
}
