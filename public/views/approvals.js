import { html, useState } from '../vendor/standalone.module.js';
import { api, list, pending, store, useStore } from '../api.js';
import { Action, Area, Bullet, Empty, Icon, Lever, Markdown, Status, agentOf, toast } from '../ui.js';
import { when } from '../format.js';
import { incoming } from '../shared/graph.js';
import { lineOf, useLook, useStage } from '../stage.js';

const show = v => (typeof v === 'string' ? v : JSON.stringify(v, null, 2));

/** One open question from a run, with everything needed to answer it. */
export function Decision({ a, bare }) {
  const [comment, setComment] = useState('');
  const [edited, setEdited] = useState(null);
  const [teach, setTeach] = useState(false);
  const run = store.runs.get(a.runId);
  const send = decision => async () => {
    if (decision === 'revise' && !comment.trim()) throw new Error('Say what should change first.');
    await api.post(`approvals/${a.id}`, { decision, comment, ...(edited != null && { content: edited }), ...(teach && comment.trim() && { teach }) });
    toast({ approved: 'Approved. The run continues.', rejected: a.kind === 'tool' ? 'Declined. The agent was told.' : 'Rejected.', revise: 'Sent back for changes.' }[decision]);
  };
  const tool = a.kind === 'tool';
  // The agent whose work is being judged, which can learn from the comment.
  const pupil = store.agents.get(a.agentId ?? (run && incoming(run.graph, a.nodeId).map(e => run.graph.nodes.find(n => n.id === e.from)).find(n => n.agentId && run.steps[n.id]?.status !== 'skipped')?.agentId));
  return html`<article class="decision" aria-label=${`${a.title}, ${a.runName}, ${when(a.at)}`}>
    <header>${tool ? html`<${Bullet} agent=${agentOf(a.agentId, run?.cast)} size=${32} />` : html`<span class="signal waiting"><i></i><i></i><i></i></span>`}
      <div><h2>${a.title}</h2><p>${!bare && html`<a href=${`#run-${a.runId}`}>${a.runName}</a>, `}asked ${when(a.at)}</p></div></header>
    ${a.message && html`<p class="question">${a.message}</p>`}
    ${tool ? html`<dl class="input">${Object.entries(a.input).map(([k, v]) => html`<dt key=${k}>${k}</dt><dd><code>${show(v)}</code></dd>`)}</dl>`
      : a.content && html`<div class="content" tabindex="0" role="group" aria-label="Content to decide on">${edited == null ? html`<${Markdown} text=${a.content} />` : html`<${Area} rows=${12} value=${edited} set=${setEdited} aria-label="Edited text" />`}</div>
        <button type="button" class="quiet" onClick=${() => setEdited(edited == null ? a.content : null)}><${Icon} name=${edited == null ? 'edit' : 'undo'} size=${18} />${edited == null ? 'Edit the text' : 'Drop my edits'}</button>`}
    <${Area} rows=${2} value=${comment} set=${setComment} aria-label="Comment" placeholder=${tool ? 'Tell the agent why (optional)' : a.canRevise ? 'Comment, or what should change' : 'Comment (optional)'} />
    ${pupil && comment.trim() && html`<label class="teach-too"><input type="checkbox" checked=${teach} onChange=${e => setTeach(e.target.checked)} />Teach ${pupil.name} this for next time as well</label>`}
    <footer><${Lever} run=${send('approved')} label=${tool ? 'Allow once' : edited != null ? 'Approve my version' : 'Approve'} hint="Pull it down, or click" />
      <div>${a.canRevise && html`<${Action} run=${send('revise')}><${Icon} name="retry" size=${18} />Ask for changes<//>`}<${Action} class="danger-quiet" run=${send('rejected')}><${Icon} name="cross" size=${18} />${tool ? 'Decline' : 'Reject'}<//></div></footer>
  </article>`;
}

export function Approvals() {
  useStore();
  const open = pending();
  const past = list('approvals').filter(a => a.status !== 'pending').slice(0, 50);
  const [seen, look] = useLook(null);
  const a = open.find(x => x.id === seen) ?? open[0], run = store.runs.get(a?.runId);
  useStage({ focus: { line: run && lineOf(run), nodes: a?.nodeId ? [a.nodeId] : undefined }, run: run?.id, picked: a?.nodeId });
  return html`<main class="sheet" data-cover="right"><header class="head"><h1>Approvals</h1><p class="lede">Trains wait at a red signal until you decide.</p></header>
    ${open.length ? open.map(x => html`<div key=${x.id} onMouseEnter=${() => look(x.id)} onFocusIn=${() => look(x.id)}><${Decision} a=${x} /></div>`) : html`<${Empty} title="Nothing is waiting for you">Add an Approval step to a workflow, or set a tool to “Ask first” on an agent, and the questions will appear here.<//>`}
    ${past.length > 0 && html`<h2>Decided</h2><ul class="past">${past.map(x => html`<li key=${x.id}><${Status} value=${x.status} /><div><strong>${x.title}</strong><a href=${`#run-${x.runId}`}>${x.runName}</a>${x.comment && html`<q>${x.comment}</q>`}</div><small>${when(x.decidedAt)}</small></li>`)}</ul>`}</main>`;
}
