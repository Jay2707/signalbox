import { html, useMemo, useState } from '../vendor/standalone.module.js';
import { DEMO, api, byName, go, list, store, useNow, useStore } from '../api.js';
import { Action, Area, Dialog, Empty, Field, Icon, Select, Switch, Text, confirmDelete, copy, toast } from '../ui.js';
import { when } from '../format.js';
import { useLook, useStage } from '../stage.js';
import { nextTime } from '../shared/cron.js';

const PRESETS = [['0 9 * * 1-5', 'Weekdays at 9:00'], ['0 8 * * *', 'Every day at 8:00'], ['0 9 * * 1', 'Mondays at 9:00'], ['0 * * * *', 'Every hour'], ['*/15 * * * *', 'Every 15 minutes'], ['0 9 1 * *', 'First of the month at 9:00']];
const ENDS = { done: 'arrives', failed: 'fails', any: 'arrives or fails' };
const starts = t => (t.kind === 'schedule' ? label(t.cron) : t.kind === 'webhook' ? 'When its address is called' : `When ${store.workflows.get(t.afterId)?.name ?? 'a deleted workflow'} ${ENDS[t.when]}`);
const label = cron => PRESETS.find(p => p[0] === cron)?.[1] ?? cron;
const hookUrl = t => `${DEMO ? 'http://localhost:4600' : location.origin}/hooks/${t.id}/${t.secret}`;

export function Triggers() {
  useStore();
  useNow(true, 30_000);
  const [edit, setEdit] = useState(null);
  const all = list('triggers', byName);
  const [seen, look] = useLook(all[0]?.workflowId);
  useStage({ focus: { line: seen, nodes: store.workflows.get(seen)?.nodes.filter(n => n.type === 'start').map(n => n.id) }, quiet: true });
  const toggle = t => on => api.put(`triggers/${t.id}`, { ...t, on }).catch(e => toast(e.message, 'bad'));
  const remove = async t => { if (await confirmDelete(`Delete ${t.name}?`, t.kind === 'webhook' ? 'Its address stops working at once.' : 'It will not run again.')) await api.del(`triggers/${t.id}`); };
  return html`<main class="sheet wide" data-cover="right"><header class="head"><h1>Triggers</h1><p class="lede">Start workflows on a schedule, after one another, or from another system with a web request.</p></header><div class="acts"><button type="button" class="go" onClick=${() => setEdit({ kind: 'schedule', cron: PRESETS[0][0], on: true })}><${Icon} name="plus" />New trigger</button></div>
    ${!all.length && html`<${Empty} title="No triggers yet">A trigger starts a workflow without anyone pressing Run.<//>`}
    <ul class="cards">${all.map(t => { const w = store.workflows.get(t.workflowId); return html`<li key=${t.id} class=${t.on ? '' : 'off'} onMouseEnter=${() => look(t.workflowId)}><header><${Icon} name=${{ schedule: 'clock', webhook: 'nested', after: 'workflows' }[t.kind]} size=${24} /><div><h2>${t.name}</h2><p>${starts(t)}, runs ${w ? html`<a href=${`#workflow-${w.id}`}>${w.name}</a>` : 'a deleted workflow'}</p></div><${Switch} on=${t.on} set=${toggle(t)} label=${`${t.name} is on`} /></header>
      ${t.kind === 'webhook' && html`<div class="copyline"><code>curl -X POST '${hookUrl(t)}?wait=1' -d 'Your input'</code><button type="button" class="quiet square" aria-label="Copy" onClick=${() => copy(`curl -X POST '${hookUrl(t)}?wait=1' -d 'Your input'`)}><${Icon} name="copy" /></button></div>`}
      ${t.lastError && html`<p class="alert"><${Icon} name="bang" />${t.lastError}</p>`}
      <footer><span class="facts">${t.kind === 'schedule' && html`<span>${t.on ? `Next ${when(t.nextAt)}` : 'Paused'}</span>`}<span>${t.lastAt ? html`Last ${t.lastRunId ? html`<a href=${`#run-${t.lastRunId}`}>${when(t.lastAt)}</a>` : when(t.lastAt)}` : 'Has not run yet'}</span></span>
        <${Action} class="quiet" run=${async () => go(`run-${(await api.post(`triggers/${t.id}/fire`, {})).id}`)}><${Icon} name="play" size=${16} />Run now<//><button type="button" class="quiet" onClick=${() => setEdit(t)}>Edit</button><${Action} class="quiet square" aria-label="Delete" run=${() => remove(t)}><${Icon} name="trash" size=${18} /><//></footer></li>`; })}</ul>
    ${edit && html`<${Form} t=${edit} onClose=${() => setEdit(null)} />`}</main>`;
}

function Form({ t: first, onClose }) {
  const [t, set] = useState(first);
  const put = f => set({ ...t, ...f });
  const [custom, setCustom] = useState(first.id && !PRESETS.some(p => p[0] === first.cron));
  const next = useMemo(() => { if (t.kind !== 'schedule') return null; try { const out = []; let at = Date.now(); for (let i = 0; i < 3 && at; i++) out.push(at = nextTime(t.cron, at)); return { out: out.filter(Boolean) }; } catch (e) { return { error: e.message }; } }, [t.cron, t.kind]);
  const save = async () => { await (t.id ? api.put(`triggers/${t.id}`, t) : api.post('triggers', t)); onClose(); };
  return html`<${Dialog} title=${t.id ? 'Edit trigger' : 'New trigger'} onClose=${onClose}><${Field} label="Name"><${Text} value=${t.name} set=${name => put({ name })} autofocus /><//>
    <${Field} label="Starts"><${Select} value=${t.kind} set=${kind => put({ kind, cron: t.cron ?? PRESETS[0][0], when: t.when ?? 'done' })} options=${[['schedule', 'On a schedule'], ['after', 'When another workflow ends'], ['webhook', 'When another system calls it']]} /><//>
    ${t.kind === 'after' && html`<div class="pair"><${Field} label="After"><${Select} value=${t.afterId} set=${afterId => put({ afterId })} empty="Choose a workflow" options=${list('workflows', byName).map(w => [w.id, w.name])} /><//><${Field} label="If it"><${Select} value=${t.when} set=${v => put({ when: v })} options=${Object.entries(ENDS)} /><//></div>`}
    ${t.kind === 'schedule' && html`<${Field} label="When"><${Select} value=${custom ? 'custom' : t.cron} set=${v => { setCustom(v === 'custom'); if (v !== 'custom') put({ cron: v }); }} options=${[...PRESETS, ['custom', 'Custom…']]} /><//>
      ${custom && html`<${Field} label="Cron expression" hint="Minute, hour, day, month, weekday, in the time of this server."><${Text} value=${t.cron} set=${cron => put({ cron })} spellcheck="false" /><//>`}
      <p class=${next.error ? 'alert' : 'muted'}>${next.error ?? `Next: ${next.out.map(x => when(x)).join(', then ') || 'never'}`}</p>`}
    <${Field} label=${t.kind === 'after' ? 'Then run' : 'Workflow'}><${Select} value=${t.workflowId} set=${workflowId => put({ workflowId })} empty="Choose a workflow" options=${list('workflows', byName).map(w => [w.id, w.name])} /><//>
    <${Field} label="Input" hint=${t.kind === 'webhook' ? 'Empty passes on the request body. {{input.field}} reads one value from a JSON body.' : t.kind === 'after' ? 'Empty passes on what the first workflow produced. Add your own words around {{input}}.' : 'Empty uses the sample input of the workflow.'}><${Area} rows=${3} value=${t.input} set=${input => put({ input })} /><//>
    <footer><button type="button" onClick=${onClose}>Cancel</button><${Action} class="go" disabled=${!t.name?.trim() || !t.workflowId || (t.kind === 'after' && !t.afterId) || Boolean(next?.error)} run=${save}>Save<//></footer><//>`;
}
