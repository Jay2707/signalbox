// Runs the whole app inside the page: the same engine and API as the server, with simulated agents and nothing saved.
import { createApp } from './shared/app.js';
import { createDb } from './shared/db.js';
import { createSimulated, simulatedHttp } from './shared/simulated.js';

const quick = createSimulated({ pace: 2 }), normal = createSimulated();
let warming = true;
const app = createApp({ db: createDb(), claude: null, simulated: { ...normal, turn: x => (warming ? quick : normal).turn(x) }, http: simulatedHttp });

const run = async id => { const { workflows } = await app.handle('GET', 'state', {}, {}); return app.handle('POST', `workflows/${id}/run`, { input: workflows.find(w => w.id === id).sample }, {}); };
// Two finished runs, a race and a run under way, so that every page has something to show.
const ready = (async () => {
  await app.begin();
  await app.handle('POST', 'provider/check', {}, {});
  const race = await app.handle('POST', 'groups', { kind: 'race', workflowId: 'brief', input: 'Should we open a second workshop in spring?', entrants: [{}, { model: 'claude-sonnet-5-6' }, { model: 'claude-haiku-5-5' }] }, {});
  const ids = [...(await Promise.all([run('launch'), run('triage')])).map(r => r.id), ...race.entries.map(e => e.runId)];
  await Promise.all(ids.map(id => app.engine.finished(id)));
  warming = false;
  await run('brief');
})();

export const transport = {
  async call(method, path, body) {
    await ready;
    const [route, query = ''] = path.split('?');
    // Copies keep the page from changing the engine's own objects, as a network would.
    return structuredClone(await app.handle(method, route, structuredClone(body ?? {}), Object.fromEntries(new URLSearchParams(query))));
  },
  listen(onMessage, onOpen) {
    app.subscribe(m => onMessage(structuredClone(m)));
    ready.then(onOpen, e => console.error(e));
  },
};
