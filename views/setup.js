import { html, useState } from '../vendor/standalone.module.js';
import { DEMO, api, byName, list, remember, settings, useStore } from '../api.js';
import { Action, CMD, Dialog, Field, Icon, Select, Switch, Text, confirmDelete, toast } from '../ui.js';
import { noticesOn, play, soundOn } from '../sound.js';
import { useStage } from '../stage.js';

export function Setup() {
  const s = useStore();
  const [f, set] = useState(settings);
  const [adding, add] = useState(null);
  useStage({ focus: { line: list('workflows', byName)[0]?.id }, quiet: true });
  const put = x => set({ ...f, ...x });
  const p = s.provider, limit = v => (v === '' ? null : Number(v));
  const dirty = JSON.stringify(f) !== JSON.stringify(settings());
  const save = async () => { set(await api.put('settings', f)); toast('Saved'); };
  const check = async () => { const r = await api.post('provider/check'); toast(r.status === 'ready' ? 'Connected to Claude' : r.status === 'missing' ? 'No credentials found' : r.message, r.status === 'ready' ? 'good' : 'bad'); };
  return html`<main class="sheet wide" data-cover="right"><header class="head"><h1>Setup</h1></header><div class="acts"><${Action} class="go" disabled=${!dirty} run=${save}>Save<//></div>
    <section class=${`connection ${p.simulated ? 'sim' : p.status}`}><div><h2>${p.simulated ? 'Runs are simulated' : p.status === 'ready' ? 'Connected to Claude' : p.status === 'checking' ? 'Connecting to Claude…' : 'Claude cannot be reached'}</h2>
        <p>${p.simulated ? 'Agents answer with canned text and nothing is charged. Routing, tools, approvals and budgets work as they do live.' : p.status === 'error' ? p.message : 'Agents call the Claude API with the credentials of this server, and every run is billed to them.'}</p></div>
      ${DEMO ? html`<p>This page runs entirely in your browser. Run Signalbox on your own machine to connect it to Claude.</p>` : p.status === 'missing' ? html`<div class="how"><p>Sign in on this machine with <code>ant auth login</code>, or start the server with a key from the <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer noopener">Claude Console</a>. Keys are read from the environment and never stored here.</p><pre><code>ANTHROPIC_API_KEY=your-key npm start</code></pre></div>` : html`<${Action} run=${check}>Check again<//>`}</section>
    <div class="split even"><section class="form"><h2>Models</h2>
        ${!DEMO && html`<${Field} label="Runs use" hint="Simulate to try changes to a workflow without paying."><${Select} value=${f.mode} set=${mode => put({ mode })} options=${[['auto', 'Claude when credentials are found'], ['simulated', 'Always simulate']]} /><//>`}
        <${Field} label="Default model" hint="For new agents, routers, judges and the planner."><${Select} value=${f.model} set=${model => put({ model })} options=${s.models.map(m => [m.id, m.name])} /><//>
        <${Field} label="Parallel model calls" hint="Further calls wait their turn. Lower it if you hit rate limits."><${Text} type="number" min="1" max="50" value=${f.parallel} set=${v => put({ parallel: Number(v) })} /><//></section>
      <section class="form"><h2>Limits</h2><${Field} label="Budget for each run, in US dollars" hint="A run stops before the next model call once it has spent this. Calls already under way still finish."><${Text} type="number" min="0.01" step="0.5" value=${f.runBudget} set=${v => put({ runBudget: limit(v) })} placeholder="No limit" /><//>
        <${Field} label="Budget for each day, in US dollars" hint="Covers all runs together."><${Text} type="number" min="0.01" step="1" value=${f.dailyBudget} set=${v => put({ dailyBudget: limit(v) })} placeholder="No limit" /><//>
        <${Field} label="Runs to keep" hint="Older runs are deleted with their logs and files."><${Text} type="number" min="10" value=${f.keepRuns} set=${v => put({ keepRuns: Number(v) })} /><//>
        <${Field} label="Season outside" hint="Night follows the dark theme of your system."><${Select} value=${f.season ?? ''} set=${season => put({ season })} empty="Follow the calendar" options=${[['winter', 'Winter'], ['spring', 'Spring'], ['summer', 'Summer'], ['autumn', 'Autumn']]} /><//></section></div>
    <header class="sub"><h2>MCP servers</h2><button type="button" onClick=${() => add({ name: '', url: 'https://', tokenEnv: '' })}><${Icon} name="plus" size=${18} />Add</button></header><p class="muted">Remote tool servers that agents can use. Turn them on for each agent under Tools. Claude connects to them, so their address must be public.</p>
    <ul class="cards">${list('servers', byName).map(x => html`<li key=${x.id}><header><${Icon} name="nested" size=${24} /><div><h2>${x.name}</h2><p>${x.url}</p></div>${x.tokenEnv && html`<span class=${`tag ${x.tokenSet ? '' : 'warn'}`}>${x.tokenEnv} ${x.tokenSet ? 'is set' : 'is not set'}</span>`}<button type="button" class="quiet" onClick=${() => add(x)}>Edit</button><${Action} class="quiet square" aria-label="Delete" run=${async () => { if (await confirmDelete(`Remove ${x.name}?`, 'Agents lose access to its tools.')) await api.del(`servers/${x.id}`); }}><${Icon} name="trash" size=${18} /><//></header></li>`)}</ul>
    <h2>In this browser</h2><${Senses} />
    <h2>Keys</h2><dl class="keys">${[[`${CMD} K`, 'Find anything or start a workflow'], [`${CMD} Enter`, 'Send off the work on the home page'], [`${CMD} S`, 'Save the workflow'], [`${CMD} Z`, 'Undo in the editor'], [`Shift ${CMD} Z`, 'Redo in the editor'], ['Delete', 'Remove the picked step or line'], ['Arrows', 'Move the focused step']].map(([k, v]) => html`<div key=${k}><dt><kbd>${k}</kbd></dt><dd>${v}</dd></div>`)}</dl>
    ${adding && html`<${Server} first=${adding} onClose=${() => add(null)} />`}</main>`;
}

/** Choices that belong to the person at this screen, so they are kept in the browser and not on the server. */
function Senses() {
  const [, draw] = useState(0);
  const sound = v => { remember('sound', v ? 'on' : 'off'); play('leaves'); draw(n => n + 1); };
  const notices = async v => {
    if (v && !globalThis.Notification) return toast('This browser does not offer notices.', 'bad');
    if (v && (await Notification.requestPermission()) !== 'granted') toast('The browser does not allow notices from this page. You can change that in its site settings.', 'bad');
    else remember('notices', v ? 'on' : 'off');
    draw(n => n + 1);
  };
  return html`<div class="tools-list senses"><div><div><strong>Station sounds</strong><small>A whistle when work leaves, a chime when it arrives, a bell when it needs you.</small></div><${Switch} on=${soundOn()} set=${sound} label="Station sounds" /></div>
    <div><div><strong>Notices</strong><small>While you are in another tab, the browser tells you when a run ends or waits for you.</small></div><${Switch} on=${noticesOn()} set=${v => notices(v).catch(e => toast(e.message, 'bad'))} label="Notices" /></div></div>`;
}

function Server({ first, onClose }) {
  const [x, set] = useState(first);
  const save = async () => { await (x.id ? api.put(`servers/${x.id}`, x) : api.post('servers', x)); onClose(); };
  return html`<${Dialog} title=${x.id ? 'Edit MCP server' : 'Add an MCP server'} onClose=${onClose}><${Field} label="Name" hint="Letters, digits, - and _"><${Text} value=${x.name} set=${name => set({ ...x, name })} autofocus spellcheck="false" /><//><${Field} label="Address"><${Text} type="url" value=${x.url} set=${url => set({ ...x, url })} spellcheck="false" /><//>
    <${Field} label="Token variable (optional)" hint="Name of an environment variable on this server that starts with MCP_ and holds the access token. The token itself is never stored."><${Text} value=${x.tokenEnv ?? ''} set=${tokenEnv => set({ ...x, tokenEnv })} placeholder="MCP_LINEAR_TOKEN" spellcheck="false" /><//>
    <footer><button type="button" onClick=${onClose}>Cancel</button><${Action} class="go" run=${save}>Save<//></footer><//>`;
}
