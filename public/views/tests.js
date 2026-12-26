import { html, useState } from '../vendor/standalone.module.js';
import { api, byName, go, list, store, useStore } from '../api.js';
import { Action, Area, Empty, Field, Icon, Select, Simulated, Status, Text, confirmDelete } from '../ui.js';
import { useStage } from '../stage.js';
import { money, plural, span, when } from '../format.js';

const score = r => `${r.rows.filter(x => x.status === 'passed').length}/${r.rows.length}`;

export function Tests() {
  useStore();
  const all = list('evals', byName);
  useStage({ focus: { line: all[0]?.workflowId }, quiet: true });
  return html`<main class="sheet wide" data-cover="right"><header class="head"><h1>Tests</h1><p class="lede">Run a workflow on fixed cases and have a judge score the results, so you know whether a change helped.</p></header><div class="acts"><a class="button go" href="#test-new"><${Icon} name="plus" />New test</a></div>
    ${!all.length && html`<${Empty} title="No tests yet">Start with three inputs you know the right answer to.<//>`}
    <ul class="lines">${all.map(t => { const r = t.results[0]; return html`<li key=${t.id}><a href=${`#test-${t.id}`}><div><h2>${t.name}</h2><p>${store.workflows.get(t.workflowId)?.name ?? 'Deleted workflow'}, ${plural(t.cases.length, 'case')}</p><p class="facts">${r ? html`<${Dots} rows=${r.rows} /><span>${r.endedAt ? `${score(r)} passed` : 'Running'}</span><span>${when(r.at)}</span>` : html`<span>Never run</span>`}</p></div></a></li>`; })}</ul></main>`;
}
const Dots = ({ rows }) => html`<span class="dots-row" aria-hidden="true">${rows.map((r, i) => html`<i key=${i} class=${`is-${r.status}`}></i>`)}</span>`;

export function Test({ id }) {
  const s = useStore();
  const saved = s.evals.get(id);
  const [t, set] = useState(() => (saved ? structuredClone(saved) : { name: '', workflowId: list('workflows', byName)[0]?.id, rubric: '', cases: [{ id: 'c1', input: '', expect: '' }], results: [] }));
  const [shown, show] = useState(0);
  useStage({ focus: { line: t.workflowId }, quiet: true });
  if (id !== 'new' && !saved) return html`<main class="sheet wide" data-cover="right"><h1>Test not found</h1><p class="lede"><a href="#tests">See all tests</a></p></main>`;
  const put = f => set({ ...t, ...f });
  const part = x => JSON.stringify([x.name, x.workflowId, x.rubric, x.cases]);
  const dirty = !saved || part(t) !== part(saved);
  const save = async () => { const doc = await (saved ? api.put(`evals/${id}`, t) : api.post('evals', t)); s.evals.set(doc.id, doc); if (!saved) go(`test-${doc.id}`); return doc; };
  const run = async () => { if (dirty) await save(); await api.post(`evals/${id}/run`); show(0); };
  const remove = async () => { if (await confirmDelete(`Delete ${saved.name}?`, 'Its cases and results are removed. The runs stay.')) { await api.del(`evals/${id}`); go('tests'); } };
  const results = saved?.results ?? [], r = results[shown], before = results[shown + 1];
  const busy = results.some(x => !x.endedAt);
  const ready = t.name.trim() && t.workflowId && t.rubric.trim() && t.cases.length && t.cases.every(c => c.input.trim());
  return html`<main class="sheet wide" data-cover="right"><p class="crumb"><a href="#tests">Tests</a></p><header class="head"><h1>${t.name || 'New test'}</h1></header><div class="acts">${saved && html`<${Action} class="quiet square" aria-label="Delete test" run=${remove}><${Icon} name="trash" /><//>`}<${Action} disabled=${!dirty || !ready} run=${save}>Save<//>${saved && html`<${Action} class="go" disabled=${busy || !ready} run=${run}><${Icon} name="play" size=${16} />${busy ? 'Running…' : dirty ? 'Save and run' : 'Run all cases'}<//>`}</div>
    ${r && html`<section class="results"><header class="sub"><h2>${r.endedAt ? `${score(r)} passed` : `${r.rows.filter(x => x.status !== 'running').length} of ${r.rows.length} finished`}</h2>${r.simulated && html`<${Simulated} />`}
        ${results.length > 1 && html`<${Select} aria-label="Result" value=${String(shown)} set=${v => show(Number(v))} options=${results.map((x, i) => [String(i), `${when(x.at)}, version ${x.version}, ${x.endedAt ? score(x) : 'running'}`])} />`}</header>
      <p class="facts"><span>Workflow version ${r.version}</span><span>${when(r.at)}</span><span>${money(r.rows.reduce((a, x) => a + (x.cost ?? 0), 0))} without judging</span>${before && html`<span>Before: ${score(before)} on version ${before.version}</span>`}</p>
      <div class="scroll"><table class="rows"><thead><tr><th>Result</th><th class="num">Score</th><th>Case</th><th>Why</th><th class="num">Time</th></tr></thead><tbody>${r.rows.map(x => html`<tr key=${x.caseId}><td><${Status} value=${x.status} /></td><td class="num">${x.score ?? '–'}</td><td class="main"><a href=${`#run-${x.runId}`}>${x.input.slice(0, 90)}</a></td><td>${x.reason}</td><td class="num">${span(x.ms)}</td></tr>`)}</tbody></table></div></section>`}
    <div class="split even"><section class="form"><h2>What is tested</h2><${Field} label="Name"><${Text} value=${t.name} set=${name => put({ name })} /><//><${Field} label="Workflow"><${Select} value=${t.workflowId} set=${workflowId => put({ workflowId })} options=${list('workflows', byName).map(w => [w.id, w.name])} /><//>
        <${Field} label="A good result" hint="The judge scores every output from 1 to 10 against this."><${Area} rows=${5} value=${t.rubric} set=${rubric => put({ rubric })} /><//><p class="muted">Approval steps pass by themselves in a test. Tools set to “Ask first” are declined.</p></section>
      <section class="form"><h2>Cases</h2>${t.cases.map((c, i) => html`<fieldset class="case" key=${c.id}><legend>Case ${i + 1}</legend><button type="button" class="quiet square" aria-label=${`Remove case ${i + 1}`} disabled=${t.cases.length < 2} onClick=${() => put({ cases: t.cases.filter(x => x !== c) })}><${Icon} name="close" size=${16} /></button>
          <${Field} label="Input"><${Area} rows=${2} value=${c.input} set=${input => put({ cases: t.cases.map(x => (x === c ? { ...c, input } : x)) })} /><//><${Field} label="Expected"><${Area} rows=${2} value=${c.expect} set=${expect => put({ cases: t.cases.map(x => (x === c ? { ...c, expect } : x)) })} /><//></fieldset>`)}
        <button type="button" onClick=${() => put({ cases: [...t.cases, { id: `c${Date.now().toString(36)}`, input: '', expect: '' }] })}><${Icon} name="plus" size=${18} />Add a case</button></section></div></main>`;
}
