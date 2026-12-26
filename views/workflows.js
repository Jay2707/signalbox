import { html, useState } from '../vendor/standalone.module.js';
import { api, byName, go, list, mainRuns, store, useStore } from '../api.js';
import { Action, Area, Bullet, Dialog, Empty, Field, Icon, Status, toast } from '../ui.js';
import { MiniMap, RunMap } from '../map.js';
import { plural } from '../format.js';
import { stepAgents, validate } from '../shared/graph.js';
import { useLook, useStage } from '../stage.js';
import { drafts } from './editor.js';
import { useSend } from './groups.js';

const crewOf = w => [...new Set(w.nodes.flatMap(stepAgents))].map(id => store.agents.get(id)).filter(Boolean);

export function Workflows() {
  useStore();
  const [dialog, open] = useState(null);
  const all = list('workflows', byName), runs = mainRuns();
  const [seen, look] = useLook(all[0]?.id);
  useStage({ focus: { line: seen }, onLine: id => go(`workflow-${id}`), onPick: n => n && go(`workflow-${seen}`) });
  const read = e => {
    const f = e.target.files[0];
    e.target.value = '';
    f?.text().then(t => api.post('import', JSON.parse(t))).then(w => { toast(`Added ${w.name}`); go(`workflow-${w.id}`); }).catch(err => toast(err instanceof SyntaxError ? 'That file is not JSON.' : err.message, 'bad'));
  };
  return html`<main class="sheet" data-cover="right"><header class="head"><h1>Workflows</h1><p class="lede">Each workflow is a railway line. Work travels along it, and agents on parallel tracks work at the same time.</p></header>
      <div class="acts"><a class="button go" href="#workflow-new"><${Icon} name="plus" />New</a><button type="button" onClick=${() => open('plan')}><${Icon} name="spark" />Design from a goal</button><label class="button quiet"><${Icon} name="upload" />Import<input type="file" accept=".json,application/json" class="sr" onChange=${read} /></label></div>
    ${!all.length && html`<${Empty} title="No workflows yet">Draw one yourself, or describe a goal and let a model design it.<//>`}
    <ul class="lines">${all.map(w => {
      const own = runs.filter(r => r.workflowId === w.id), last = own[0];
      const problems = validate(w, { agents: Object.fromEntries(store.agents), workflows: Object.fromEntries(store.workflows), selfId: w.id });
      return html`<li key=${w.id} class=${seen === w.id ? 'on' : ''} onMouseEnter=${() => look(w.id)} onFocusIn=${() => look(w.id)}><a href=${`#workflow-${w.id}`}><h2>${w.name}${drafts.has(w.id) && html`<span class="tag">Unsaved changes</span>`}${problems.length > 0 && html`<span class="tag warn">${plural(problems.length, 'problem')}</span>`}</h2><${MiniMap} graph=${w} /><p>${w.about}</p></a>
          <footer><p class="facts"><span class="crew">${crewOf(w).map(a => html`<${Bullet} key=${a.id} agent=${a} size=${22} title=${a.name} />`)}</span>${last ? html`<${Status} value=${last.status} /><span>${plural(own.length, 'run')}</span>` : html`<span>Never run</span>`}</p>
          <${Action} disabled=${problems.length > 0} aria-label=${`Run ${w.name}`} run=${() => open(w)}><${Icon} name="play" size=${16} />Run<//></footer></li>`;
    })}</ul>
    ${dialog === 'plan' && html`<${Planner} onClose=${() => open(null)} />`}${dialog?.id && html`<${Starting} flow=${dialog} onClose=${() => open(null)} />`}</main>`;
}

/** Asks for the input of a run and starts it. */
export function Starting({ flow, onClose, before }) {
  const [input, setInput] = useState(flow.sample ?? '');
  const way = useSend({ ...flow, sample: '' }, input);
  const start = async () => { await before?.(); const to = await way.send(); onClose(); go(to); };
  return html`<${Dialog} title=${`Run ${flow.name}`} onClose=${onClose}>${way.modes}${!way.file && html`<${Field} label=${flow.nodes.find(n => n.type === 'start')?.name || 'Input'} hint=${way.hint ? `${way.hint}.` : 'Prompts use this as {{input}}. JSON works too: {{input.field}} reads one value.'}><${Area} rows=${7} value=${input} set=${setInput} autofocus /><//>`}${way.extras}
    <footer><button type="button" onClick=${onClose}>Cancel</button><${Action} class="go" disabled=${way.off} run=${start}><${Icon} name="train" />${way.mode === 'once' ? 'Run' : way.label}<//></footer><//>`;
}

/** Turns a goal into a workflow draft that is shown before it is saved. */
export function Planner({ goal: first = '', onClose }) {
  const [goal, setGoal] = useState(first);
  const [plan, setPlan] = useState(null);
  const cast = plan && Object.fromEntries(plan.agents.map(a => [a.id, a]));
  const save = async () => { const w = await api.post('import', plan); onClose(); toast(`Added ${w.name}`); go(`workflow-${w.id}`); };
  return html`<${Dialog} title=${plan ? plan.workflow.name : 'Design a workflow'} onClose=${onClose} wide=${Boolean(plan)}>
    ${plan ? html`<p>${plan.workflow.about}</p><div class="panel"><${RunMap} graph=${plan.workflow} cast=${cast} /></div>
        ${plan.fresh.length > 0 && html`<h3>New agents this adds</h3><ul class="fresh">${plan.agents.filter(a => plan.fresh.includes(a.id)).map(a => html`<li key=${a.id}><${Bullet} agent=${a} size=${28} /><div><strong>${a.name}</strong><p>${a.about}</p></div></li>`)}</ul>`}
        <footer><button type="button" onClick=${() => setPlan(null)}><${Icon} name="undo" />Change the goal</button><${Action} class="go" run=${save}>Save and open<//></footer>`
      : html`<${Field} label="What should it achieve?" hint=${store.provider.simulated ? 'Runs are simulated, so you will get the same standard design for every goal.' : 'Say what goes in, what should come out, and who has to approve it.'}><${Area} rows=${5} value=${goal} set=${setGoal} autofocus placeholder="Every Friday, turn our closed tickets into a short update for clients. I want to approve it before it goes out." /><//>
        <footer><button type="button" onClick=${onClose}>Cancel</button><${Action} class="go" disabled=${!goal.trim()} run=${async () => setPlan(await api.post('plan', { goal }))}><${Icon} name="spark" />Design it<//></footer>`}<//>`;
}
