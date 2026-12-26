import { html, useState } from '../vendor/standalone.module.js';
import { api, byName, list, useStore } from '../api.js';
import { Action, Area, Dialog, Empty, Field, Icon, Markdown, Text, confirmDelete } from '../ui.js';
import { when } from '../format.js';
import { useStage } from '../stage.js';
import { searchMemories } from '../shared/tools.js';

export function Memory() {
  useStore();
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null);
  useStage({ focus: { line: list('workflows', byName)[0]?.id }, quiet: true });
  const all = list('memories'), hits = q.trim() ? searchMemories(all, q) : all;
  const remove = async m => { if (await confirmDelete(`Delete “${m.title}”?`, 'Agents will no longer find it.')) await api.del(`memories/${m.id}`); };
  return html`<main class="sheet wide" data-cover="right"><header class="head"><h1>Memory</h1><p class="lede">What all agents can look up. Those with “Save to memory” can add to it. Search here works exactly as it does for them.</p></header><div class="acts"><button type="button" class="go" onClick=${() => setEdit({ title: '', text: '', tags: [] })}><${Icon} name="plus" />Add</button></div>
    ${all.length > 0 && html`<div class="bar"><input type="search" class="big" aria-label="Search memory" placeholder="Search" value=${q} onInput=${e => setQ(e.target.value)} /></div>`}
    ${!all.length ? html`<${Empty} title="Nothing remembered yet">Add policies, names and preferences that agents should know.<//>` : !hits.length ? html`<${Empty} title="No match">An agent searching for this would find nothing.<//>` : html`<ul class="cards two">${hits.map(m => html`<li key=${m.id}><h2>${m.title}</h2><${Markdown} text=${m.text} />
      <footer><span class="facts">${m.tags?.map(t => html`<span key=${t} class="tag">${t}</span>`)}<span>${m.source}, ${when(m.at)}</span></span><button type="button" class="quiet" onClick=${() => setEdit(m)}>Edit</button><${Action} class="quiet square" aria-label="Delete" run=${() => remove(m)}><${Icon} name="trash" size=${18} /><//></footer></li>`)}</ul>`}
    ${edit && html`<${Form} m=${edit} onClose=${() => setEdit(null)} />`}</main>`;
}

function Form({ m: first, onClose }) {
  const [m, set] = useState({ ...first, tags: (first.tags ?? []).join(', ') });
  const save = async () => { const doc = { ...m, tags: m.tags.split(',').map(t => t.trim()).filter(Boolean) }; await (m.id ? api.put(`memories/${m.id}`, doc) : api.post('memories', doc)); onClose(); };
  return html`<${Dialog} title=${m.id ? 'Edit' : 'Add to memory'} onClose=${onClose}><${Field} label="Title"><${Text} value=${m.title} set=${title => set({ ...m, title })} autofocus /><//><${Field} label="Text"><${Area} rows=${6} value=${m.text} set=${text => set({ ...m, text })} /><//><${Field} label="Tags" hint="Separated by commas."><${Text} value=${m.tags} set=${tags => set({ ...m, tags })} /><//>
    <footer><button type="button" onClick=${onClose}>Cancel</button><${Action} class="go" disabled=${!m.title.trim() || !m.text.trim()} run=${save}>Save<//></footer><//>`;
}
