import { html, useEffect, useRef, useState } from '../vendor/standalone.module.js';
import { active, api, byName, go, list, pending, settings, store, useStore } from '../api.js';
import { Action, Area, Bullet, Empty, Field, Icon, Markdown, Select, Status, Tabs, Text, confirmDelete, toast } from '../ui.js';
import { plural, span, when } from '../format.js';
import { useStage } from '../stage.js';
import { stepAgents } from '../shared/graph.js';
import { Decision } from './approvals.js';
import { useRun } from './runs.js';

const usedIn = id => list('workflows', byName).filter(w => w.nodes.some(n => stepAgents(n).includes(id)));
const modelName = id => store.models.find(m => m.id === id)?.name ?? id;

/** What an agent has really done, counted from the runs that are kept. */
function record(id) {
  const steps = [...store.runs.values()].flatMap(r => r.graph.nodes.filter(n => stepAgents(n).includes(id)).map(n => r.steps[n.id]).filter(s => s?.startedAt && !s.reused));
  const done = steps.filter(s => s.status === 'done'), times = done.map(s => s.endedAt - s.startedAt).sort((x, y) => x - y);
  return { done: done.length, failed: steps.filter(s => s.status === 'failed').length, busy: steps.some(s => s.status === 'running'), time: times[times.length >> 1], last: Math.max(0, ...steps.map(s => s.startedAt)) };
}

export function Agents() {
  const s = useStore();
  const all = list('agents', byName);
  useStage({ focus: { agent: '' } });
  return html`<main class="sheet" data-cover="right"><header class="head"><h1>Agents</h1><p class="lede">Every agent drives its own engine, with its own colour, instructions, model and tools.</p></header>
    <div class="acts"><a class="button go" href="#agent-new"><${Icon} name="plus" />New agent</a></div>
    ${!all.length && html`<${Empty} title="No agents yet">An agent is a set of instructions, a model and the tools it may use.<//>`}
    <ul class="crew-list">${all.map(a => { const n = usedIn(a.id).length, r = record(a.id), tools = s.tools.filter(t => a.tools[t.id]); return html`<li key=${a.id}><a href=${`#agent-${a.id}`}><${Bullet} agent=${a} size=${44} /><div><h2>${a.name}${r.busy && html`<${Status} value="running" />`}</h2><p>${a.about}</p>
      <p class="facts"><span>${modelName(a.model)}</span><span>${tools.length ? plural(tools.length, 'tool') : 'No tools'}</span><span>${n ? `${plural(n, 'workflow')}` : 'Not used yet'}</span>${a.lessons?.length > 0 && html`<span>${plural(a.lessons.length, 'lesson')}</span>`}</p></div></a></li>`; })}</ul></main>`;
}

export function Agent({ id }) {
  const s = useStore();
  const saved = s.agents.get(id);
  const [a, set] = useState(() => saved ?? { name: '', letter: '', color: s.colors[s.agents.size % s.colors.length], about: '', system: '', model: settings().model, effort: 'medium', tools: {}, servers: [], maxTurns: 20 });
  const [tab, setTab] = useState(saved ? 'talk' : 'form');
  const put = f => set({ ...a, ...f });
  // Lessons are kept apart from the form: agents gain them while it is open.
  const form = ({ lessons, at, ...x } = {}) => JSON.stringify(x), dirty = form(a) !== form(saved);
  const preview = { ...a, letter: a.letter || a.name[0]?.toUpperCase() || '?' };
  const save = async () => {
    const doc = await (saved ? api.put(`agents/${id}`, preview) : api.post('agents', preview));
    s.agents.set(doc.id, doc);
    set(doc);
    toast(`Saved ${doc.name}`);
    if (!saved) go(`agent-${doc.id}`);
  };
  const used = saved ? usedIn(id) : [];
  const remove = async () => { if (await confirmDelete(`Delete ${saved.name}?`, used.length ? `${used.map(w => w.name).join(', ')} will not run until you choose another agent there.` : 'No workflow uses this agent.')) { await api.del(`agents/${id}`); go('agents'); } };
  const model = s.models.find(m => m.id === a.model);
  const r = saved && record(id);
  const missing = id !== 'new' && !saved;
  useStage({ focus: { agent: id }, paint: { id, color: a.color, letter: preview.letter, name: a.name || 'New agent' } });
  if (missing) return html`<main class="sheet" data-cover="right"><h1>Agent not found</h1><p class="lede">It may have been deleted. <a href="#agents">See all agents</a></p></main>`;
  return html`<main class="sheet" data-cover="right"><p class="crumb"><a href="#agents">Agents</a></p><header class="head"><h1>${a.name || 'New agent'}</h1>${a.about && html`<p class="lede">${a.about}</p>`}</header>
    ${saved && html`<div class="bar"><${Tabs} value=${tab} set=${setTab} options=${[['talk', 'Talk'], ['form', 'Set up'], ['lessons', 'Lessons', saved.lessons?.length || null], ['record', 'Record']]} />${dirty && tab !== 'form' && html`<button type="button" class="quiet" onClick=${() => setTab('form')}>Unsaved changes</button>`}</div>`}
    ${tab === 'talk' && saved ? html`<${Chat} agent=${saved} stale=${dirty} />`
      : tab === 'lessons' && saved ? html`<${Lessons} agent=${saved} />`
      : tab === 'record' && saved ? html`<p class="figures"><span><b>${r.done}</b>steps finished</span><span><b>${r.failed}</b>failed</span><span><b>${r.time ? span(r.time) : '–'}</b>typical step</span></p><p class="muted">${r.last ? `Last at work ${when(r.last)}. ` : 'It has not worked in a run yet. '}Counted from the runs that are kept.</p>
          <h2>Drives on</h2>${used.length ? html`<ul class="files">${used.map(w => html`<li key=${w.id}><a href=${`#workflow-${w.id}`}>${w.name}</a></li>`)}</ul>` : html`<p class="muted">No workflow uses this agent.</p>`}`
      : html`<section class="form">
      <div class="pair name"><${Field} label="Name"><${Text} value=${a.name} set=${name => put({ name })} maxlength="40" /><//><${Field} label="Letter"><${Text} value=${a.letter} set=${letter => put({ letter: letter.toUpperCase() })} maxlength="2" placeholder=${preview.letter} /><//></div>
      <fieldset class="colors"><legend>Line colour</legend>${s.colors.map((c, i) => html`<label key=${c} style=${`--c:${c}`}><input type="radio" name="color" aria-label=${`Colour ${i + 1}`} checked=${a.color === c} onChange=${() => put({ color: c })} /></label>`)}</fieldset>
      <${Field} label="What it is good at" hint="Team leads and the planner read this to decide who does what."><${Text} value=${a.about} set=${about => put({ about })} maxlength="300" /><//>
      <${Field} label="Instructions"><${Area} rows=${9} value=${a.system} set=${system => put({ system })} placeholder="You are a careful researcher. Prefer primary sources, and cite a link for every claim." /><//>
      <div class="pair"><${Field} label="Model" hint=${model ? `${model.note}. $${model.in} in, $${model.out} out per million tokens.` : ''}><${Select} value=${a.model} set=${m => put({ model: m })} options=${[...s.models.map(m => [m.id, m.name]), ...(model ? [] : [[a.model, a.model]])]} /><//>
        <${Field} label="Effort" hint="How hard it thinks. More effort costs more."><${Select} value=${a.effort} set=${effort => put({ effort })} options=${[['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['xhigh', 'Very high'], ['max', 'Maximum']]} /><//></div>
      <fieldset class="tools-list"><legend>Tools</legend>${s.tools.map(t => html`<div key=${t.id}><div><strong>${t.label}</strong><small>${t.about}</small></div><${Select} aria-label=${t.label} value=${a.tools[t.id] ?? 'off'} set=${v => { const tools = { ...a.tools }; v === 'off' ? delete tools[t.id] : (tools[t.id] = v); put({ tools }); }} options=${[['off', 'Off'], ['auto', 'Allowed'], ...(t.hosted ? [] : [['ask', 'Ask first']])]} /></div>`)}
        ${list('servers', byName).map(x => html`<div key=${x.id}><div><strong>${x.name}</strong><small>MCP server, ${new URL(x.url).host}</small></div><${Select} aria-label=${x.name} value=${a.servers.includes(x.id) ? 'auto' : 'off'} set=${v => put({ servers: v === 'auto' ? [...a.servers, x.id] : a.servers.filter(i => i !== x.id) })} options=${[['off', 'Off'], ['auto', 'Allowed']]} /></div>`)}
        <p class="muted">Web and code tools and MCP servers run on Anthropic’s side, so they cannot stop to ask. <a href="#setup">Add an MCP server</a></p></fieldset>
      <${Field} label="Turns at most" hint="One turn is one model call. Tool use takes extra turns."><${Text} type="number" min="1" max="200" value=${a.maxTurns} set=${v => put({ maxTurns: Number(v) || 20 })} /><//>
</section>
        <footer class="savebar"><${Action} class="go" disabled=${!dirty || !a.name.trim()} run=${save}>Save<//>${saved && html`<${Action} class="danger-quiet" run=${remove}><${Icon} name="trash" size=${18} />Delete<//>`}</footer>`}</main>`;
}

/** What people have taught an agent. It reads all of it before every task. */
function Lessons({ agent }) {
  const [text, setText] = useState('');
  const all = agent.lessons ?? [];
  const add = async () => { await api.post(`agents/${agent.id}/lessons`, { text }); setText(''); };
  return html`<p class="muted">${agent.name} reads these before every task. You can also teach it from a finished step, or when you send its work back.</p>
    ${all.length > 0 && html`<ol class="lessons">${all.map(l => html`<li key=${l.id}><div><p>${l.text}</p><small>${l.source === 'You' ? 'From you' : `From ${l.source}`}, ${when(l.at)}</small></div><${Action} class="quiet square" aria-label="Forget this lesson" title="Forget" run=${() => api.del(`agents/${agent.id}/lessons/${l.id}`)}><${Icon} name="trash" size=${18} /><//></li>`)}</ol>`}
    <${Field} label="New lesson"><${Area} rows=${3} value=${text} set=${setText} maxlength="600" placeholder="Write dates as 5 March 2027. Never promise a delivery day." /><//><${Action} disabled=${!text.trim()} run=${add}><${Icon} name="plus" size=${18} />Teach it<//>`;
}

/** Talks to one agent. Every message is a normal run, so tools, approvals and budgets work the same way. */
function Chat({ agent, stale }) {
  const [log, setLog] = useState([]);
  const [text, setText] = useState('');
  const [runId, setRunId] = useState(null);
  const { run, live } = useRun(runId);
  const end = useRef();
  const busy = Boolean(runId) && (!run || active(run));
  useEffect(() => {
    if (!run || active(run)) return;
    setLog(l => [...l, { role: 'assistant', content: run.output ?? '', error: run.status === 'failed' ? run.error : run.status === 'cancelled' ? 'Stopped' : null, runId: run.id }]);
    setRunId(null);
  }, [run?.status]);
  useEffect(() => end.current?.scrollTo({ top: end.current.scrollHeight }), [log.length, Object.values(live)[0]?.text.length, pending().length]);
  const send = async () => {
    const message = text.trim();
    if (!message || busy) return;
    const history = log.filter(m => !m.error && m.content).map(({ role, content }) => ({ role, content }));
    setText('');
    setLog(l => [...l, { role: 'user', content: message }]);
    try { setRunId((await api.post(`agents/${agent.id}/chat`, { message, history })).id); } catch (e) { setLog(l => [...l, { role: 'assistant', content: '', error: e.message }]); }
  };
  const now = Object.values(live)[0], starters = [...new Set(usedIn(agent.id).map(w => w.sample.split('\n')[0]).filter(Boolean))].slice(0, 3);
  const asks = pending().filter(a => a.runId === runId);
  return html`<div class="chat">
    <div class="talk" ref=${end} aria-live="polite">${!log.length && html`<div class="starters"><p class="muted">Give ${agent.name} a task to see how it answers. ${store.provider.simulated ? 'Answers are simulated. ' : ''}${stale ? 'Save first to test your changes.' : ''}</p>${starters.map(t => html`<button type="button" key=${t} onClick=${() => setText(t)}>${t}</button>`)}</div>`}
      ${log.map((m, i) => html`<div key=${i} class=${`say ${m.role}`}>${m.content && html`<${Markdown} text=${m.content} />`}${m.error && html`<p class="alert"><${Icon} name="bang" />${m.error}</p>`}${m.runId && html`<a class="fine" href=${`#run-${m.runId}`}>See the run</a>`}</div>`)}
      ${busy && !asks.length && html`<div class="say assistant live">${now?.text ? html`<${Markdown} text=${now.text} />` : html`<p class="muted">Thinking…</p>`}</div>`}${asks.map(a => html`<${Decision} key=${a.id} a=${a} bare />`)}</div>
    <div class="compose"><${Area} id="chat-input" rows=${2} value=${text} set=${setText} aria-label=${`Message to ${agent.name}`} placeholder=${`Message to ${agent.name}`} onKeyDown=${e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } }} />
      ${busy ? html`<${Action} class="square" aria-label="Stop" run=${() => api.post(`runs/${runId}/cancel`)}><${Icon} name="stop" /><//>` : html`<button type="button" class="go square" aria-label="Send" disabled=${!text.trim()} onClick=${send}><${Icon} name="send" /></button>`}</div></div>`;
}
