// Stands in for Claude when there are no credentials: same interface, canned text, no network, no cost.
// Local tools, approvals, routing and budgets still run for real, so workflows can be tried and tested.
import { SAID } from './agent.js';
import { priceUsage } from './models.js';

const topic = p => (p.match(/(?:question|on this question):\s*\n*([^\n]+)/i)?.[1] ?? p.split('\n').find(l => l.trim() && !l.startsWith('#')) ?? p).trim().slice(0, 160);
const section = (p, name) => p.split(`# ${name}\n`)[1]?.split('\n# ')[0].trim() ?? '';

const BRIEF = q => `# Decision brief

**Question:** ${q}

**Answer:** Yes, start with one client for six weeks, then decide. The likely gain is time, and the main risk is that clients do not log in.

## Why
- Status questions take up most of the back-and-forth, and a portal answers them without a reply.
- At 12 people, saving 40 minutes each a week is about 8 hours a week for the studio (sample figure).
- Setup is mostly one-off work: templates, access and a short guide for clients.

## What could go wrong
1. **Clients keep using email.** Likely. Send every update from the portal so that email leads back to it.
2. **Two places to look.** Possible. Move whole projects, never half of one.
3. **Lock-in.** Unlikely in six weeks. Check that files and comments can be exported first.

## Next step
Pick one willing client and one project lead this week. Stop if fewer than half of the client's replies happen in the portal by week four.`;

// What the lead's helpers bring back for the sample question of the research team.
const TEAM = {
  researcher: `Two patterns stand out. These are sample findings from the simulator, not real research.

1. **Libraries that last share a building.** They sit in a community centre or a school and pay little or no rent. [Sample source A](https://example.com/shared-space)
2. **A small paid role keeps them open.** Those run only by volunteers closed more often after the second year. [Sample source B](https://example.com/paid-role)

Not confirmed: how much of this depends on city grants.`,
  analyst: `| Yearly item | Low | Likely | High |
| --- | ---: | ---: | ---: |
| Coordinator, one day a week | $4,800 | $6,000 | $7,200 |
| Insurance | $900 | $1,200 | $1,800 |
| Repairs and spares | $800 | $1,200 | $2,000 |
| Total | $6,500 | $8,400 | $11,000 |

At $60 a year, 140 members cover the likely case. All inputs are sample figures.`,
  skeptic: `1. **Rent** (likely). At market rent the plan fails at any believable membership.
2. **Volunteers wear out** (likely). Two shifts a week need about eight people, not three.
3. **A claim over a power tool** (possible). One uninsured injury ends it.`,
};
const helping = p => /existing examples|yearly costs|fails in year one/.test(p);

const SCRIPTS = {
  researcher: p => ({
    search: topic(p).slice(0, 80),
    text: helping(p) ? TEAM.researcher : `Three findings bear on this. These are sample findings from the simulator, not real research.

1. **Status questions are the largest share of client email.** Teams that moved updates to a shared page reported fewer check-in messages. [Sample source A](https://example.com/client-email)
2. **Adoption depends on the first two weeks.** Clients who were walked through the portal once kept using it. [Sample source B](https://example.com/portal-adoption)
3. **Export matters.** Studios that switched tools later named file export as the step they wished they had checked. [Sample source C](https://example.com/export)

Not confirmed: whether any of this differs for studios under 15 people.`,
  }),
  analyst: p => ({
    ...(helping(p) ? { code: 'print(100 * 60 + 1200 + 1200)', out: '8400' } : { code: 'people, minutes, rate = 12, 40, 65\nhours = people * minutes / 60\nprint(hours, "h/week,", round(hours * rate * 46), "USD/year")',
    out: '8.0 h/week, 23920 USD/year' }),
    text: helping(p) ? TEAM.analyst : `| Item | Low | Likely | High |
| --- | ---: | ---: | ---: |
| Time saved per person, minutes a week | 15 | 40 | 60 |
| Studio total, hours a week | 3 | 8 | 12 |
| Value a year at $65 an hour | $8,970 | $23,920 | $35,880 |
| Tool cost a year | $1,400 | $2,900 | $5,800 |

Assumes 46 working weeks and 12 people. All inputs are sample figures. The result turns negative only if savings fall below about 5 minutes a week each.`,
  }),
  skeptic: p => ({
    text: helping(p) ? TEAM.skeptic : `1. **Clients may not log in** (likely). One more password is a real cost to them. Settle it with a single pilot client.
2. **The time saved may move instead of disappear** (possible). Someone has to keep the portal current. Measure that person's time too.
3. **The pain may be unclear scope, not email** (possible). A portal would show the same confusion faster. Read the last 50 threads and count the reasons for them.`,
  }),
  writer: (p, { tag }) => {
    if (/# Evidence/.test(p)) return { calls: [['save_file', { name: 'brief.md', content: BRIEF(topic(p)) }]], text: BRIEF(topic(p)) + (/reviewer asked/i.test(p) ? `\n\n*Revised as asked: ${p.split('these changes:\n\n')[1]?.trim()}*` : '') };
    if (/Translate/.test(p)) return { text: {
      Spanish: 'El control de tiempo ahora puede redondear los registros a 5, 10 o 15 minutos. Resulta útil si facturas por bloques. Está desactivado por defecto: actívalo en Workspace settings.',
      German: 'Die Zeiterfassung kann Einträge jetzt auf 5, 10 oder 15 Minuten runden. Das hilft allen, die in festen Blöcken abrechnen. Standardmäßig ist es aus und lässt sich unter Workspace settings einschalten.',
      Japanese: 'タイムトラッカーの記録を5分、10分、15分単位で丸められるようになりました。一定の単位で請求する場合に便利です。初期設定ではオフです。Workspace settings で有効にできます。',
    }[tag.lane?.split('. ')[1]] ?? 'Simulated translation.' };
    if (/launch note/i.test(p)) return { text: /previous draft/.test(p)
      ? 'Time entries can now round to the nearest 5, 10 or 15 minutes. If you bill in fixed blocks, your timesheets and invoices will match without edits. Rounding is off by default. Turn it on in Workspace settings.'
      : 'We are thrilled to announce smarter time tracking! Entries can now round to the nearest 5, 10 or 15 minutes, for a seamless billing experience.' };
    if (/reply to this customer/i.test(p)) {
      const bits = [];
      if (/refund|charged/i.test(p)) bits.push('You were charged twice for March, and that was our mistake. The second payment is on its way back to you in full and should arrive within 3 business days.');
      if (/export|firefox/i.test(p)) bits.push('The export problem comes from Firefox’s strict tracking protection. Until our fix is out, allow our site in the shield menu, or use CSV export on the Reports page.');
      if (!bits.length) bits.push('Thanks for asking. I do not have a confirmed answer to this, so I have passed it to the account team. They will write to you within one business day.');
      return { text: `Hi,\n\n${bits.join('\n\n')}\n\nReply here if anything still looks wrong.\n\nThe support team` };
    }
  },
  support: p => ({ calls: [['recall', { query: /charg|refund|invoice/i.test(p) ? 'refund duplicate charge policy' : topic(p) }]], text: /charg/i.test(p)
    ? 'Duplicate charge for March on order 20418. Policy: refund the duplicate in full within 3 business days, no approval needed. The customer also reports that export does nothing in Firefox, which matches a known issue with a workaround.'
    : 'There is no policy or known answer for this in memory. Do not promise anything. The account team should follow up within one business day.' }),
  engineer: () => ({
    calls: [['recall', { query: 'export Firefox' }], ['http_request', { method: 'GET', url: 'https://status.example.com/api/export' }]],
    text: 'Likely cause: Firefox Strict tracking protection blocks the export worker. To confirm, open the shield icon and look for a blocked request. Workaround: allow the site, or use CSV export from Reports. The status API shows the export service itself is healthy.',
  }),
  lead: (p, { agent }) => ({
    delegate: [
      ['Researcher', `Find two or three existing examples and what made them last. Goal: ${topic(p)}`],
      ['Analyst', `Estimate yearly costs and the income needed to cover them. Goal: ${topic(p)}`],
      ['Skeptic', `Name the three most likely reasons this fails in year one. Goal: ${topic(p)}`],
    ],
    text: `**It can pay for itself with about 150 members, if a partner gives you the space.** Sample answer from the simulator.

## What it takes
- **Space:** 40 to 60 m², free or nearly free. Rent is the cost that breaks the plan.
- **Stock:** 300 well-kept tools beat 1,000 tired ones. Start from donations and buy only the ten most requested.
- **People:** two open shifts a week, with one paid coordinator for a day.

## The numbers
150 members at $60 a year bring in $9,000, against $8,400 for the coordinator, insurance and repairs. Below 140 members it needs a grant.

## Settle these first
1. A written promise of space for two years.
2. Insurance that covers power tools.
3. 60 signed-up members before opening day.`,
  }),
};

const PLAN = goal => ({
  name: goal.replace(/[.?!].*$/s, '').split(/\s+/).slice(0, 6).join(' '),
  about: goal.slice(0, 140),
  agents: [],
  steps: [
    { name: 'Gather facts', type: 'agent', agent: 'Researcher', second: '', members: [], prompt: `Find what we need to know for this goal: ${goal}\n\n{{input}}`, items: '', criteria: '', after: [] },
    { name: 'Look for problems', type: 'agent', agent: 'Skeptic', second: '', members: [], prompt: `What could go wrong with this goal? ${goal}\n\n{{input}}`, items: '', criteria: '', after: [] },
    { name: 'Draft and polish', type: 'refine', agent: 'Writer', second: 'Critic', members: [], prompt: `${goal}\n\n# Facts\n{{Gather facts}}\n\n# Watch out for\n{{Look for problems}}`, items: '', criteria: 'Does what the goal asks, uses only the facts given, and is clear on first reading.', after: ['Gather facts', 'Look for problems'] },
    { name: 'Approve', type: 'approval', agent: '', second: '', members: [], prompt: 'Is this good to go?', items: '', criteria: '', after: ['Draft and polish'] },
  ],
});

function answerSchema(schema, prompt, tag) {
  const p = schema.properties;
  if (p.steps) return PLAN(prompt.split('# Goal\n')[1]?.split('\n\n# ')[0].trim() ?? prompt);
  if (p.route) {
    const work = section(prompt, 'Work').toLowerCase();
    const about = section(prompt, 'Routes').split('\n').map(l => l.slice(2).toLowerCase());
    const stem = { billing: /charg|refund|invoice|paid|price/, bug: /not work|does nothing|broken|error|crash/ };
    const i = p.route.enum.findIndex((r, k) => stem[r.toLowerCase()]?.test(work) || about[k].split(/\W+/).some(w => w.length > 4 && work.includes(w)));
    const route = p.route.enum[i < 0 ? p.route.enum.length - 1 : i];
    return { reason: `The message reads most like “${route}”.`, route };
  }
  if (p.winner) return { scores: p.winner.enum.map((entry, i) => ({ entry, reason: 'Simulated score. All trains carried the same canned text.', score: 9 - i })), winner: p.winner.enum[0] };
  if (p.feedback) return tag.lane === 'Review 1'
    ? { score: 6, passed: false, feedback: 'Remove “thrilled”, “smarter” and “seamless”. Say who it helps, and say how to turn it on.' }
    : { score: 9, passed: true, feedback: '' };
  if (p.passed) return { score: /refund|firefox|account team/i.test(prompt) ? 9 : 5, passed: /refund|firefox|account team/i.test(prompt), reason: 'Simulated verdict based on a keyword check.' };
  return Object.fromEntries(Object.entries(p).map(([k, s]) => [k, s.enum?.[0] ?? { string: 'Simulated', number: 1, integer: 1, boolean: true, array: [] }[s.type]]));
}

// Invented, so that a race can be watched without a key: they say nothing about the real models.
const HASTE = { 'claude-haiku-5-5': 0.45, 'claude-sonnet-5-6': 0.75, 'claude-fable-5-2': 1.4 };

/** `pace` is the pause between words in ms; 0 answers at once (tests). */
export function createSimulated({ pace = 14 } = {}) {
  const pause = (ms, signal) => new Promise((ok, no) => {
    if (signal?.aborted) return no(signal.reason);
    if (!pace) return ok();
    const t = setTimeout(ok, ms * (pace / 14));
    signal?.addEventListener('abort', () => { clearTimeout(t); no(signal.reason); }, { once: true });
  });
  return {
    simulated: true,
    check: async () => ({ status: 'ready' }),
    async turn({ model, system, messages, tools = [], serverTools = [], schema, signal, onDelta, onBlock, meta }) {
      const rest = ms => pause(ms * (HASTE[model] ?? 1), signal);
      const prompt = messages.findLast(m => m.role === 'user' && typeof m.content === 'string' && !m.content.startsWith(SAID)).content;
      const said = messages.flatMap(m => (typeof m.content === 'string' ? [m.content] : m.content.map(b => b.text ?? ''))).filter(t => t.startsWith(SAID)).map(t => t.split('\n\n').slice(1, -1).join('\n\n'));
      const script = SCRIPTS[meta.agent.id]?.(prompt, meta) ?? {
        text: `This is a simulated reply from ${meta.agent.name}. No model was called.\n\n**Task received**\n\n> ${topic(prompt)}\n\nSetup shows how to connect Claude for real answers.`,
      };
      const content = [];
      const add = b => { content.push(b); onBlock(b); };
      const id = k => `sim_${meta.turn}_${k}_${Math.random().toString(36).slice(2, 8)}`;
      let stop = 'end_turn';
      await rest(350 + Math.random() * 500);

      const say = async text => {
        for (const word of text.match(/\S+\s*|\s+/g) ?? []) { onDelta('text', word); await rest(10 + Math.random() * 12); }
        add({ type: 'text', text });
      };
      const hosted = async (name, input, result) => {
        const use = id(name);
        add({ type: 'server_tool_use', id: use, name, input });
        await rest(900 + Math.random() * 600);
        add({ ...result, tool_use_id: use });
      };
      const offered = n => tools.some(t => t.name === n);
      const calls = (script.delegate && offered('delegate') ? script.delegate.map(([member, task]) => ['delegate', { member, task }]) : script.calls ?? []).filter(([n]) => offered(n));

      if (schema) add({ type: 'text', text: JSON.stringify(answerSchema(schema, prompt, meta.tag)) });
      else if (meta.turn === 1 && calls.length) {
        for (const [name, input] of calls) add({ type: 'tool_use', id: id(name), name, input });
        stop = 'tool_use';
      } else {
        if (script.search && serverTools.includes('web_search')) await hosted('web_search', { query: script.search }, { type: 'web_search_tool_result', content: [
          { type: 'web_search_result', title: 'Sample source A', url: 'https://example.com/client-email' }, { type: 'web_search_result', title: 'Sample source B', url: 'https://example.com/portal-adoption' }] });
        if (script.code && serverTools.includes('code_execution')) await hosted('code_execution', { code: script.code }, { type: 'bash_code_execution_tool_result', content: { stdout: script.out, stderr: '', return_code: 0 } });
        const taught = system.split('earlier work. Follow it wherever it applies:\n')[1]?.split('\n\n')[0].split('\n').map(l => l.slice(2)) ?? [];
        await say(script.text + taught.map(t => `\n\n*Kept in mind: ${t}*`).join('') + said.map(t => `\n\n*Changed after your message: ${t}*`).join(''));
      }
      const size = v => Math.ceil(JSON.stringify(v).length / 4);
      return { content, stop, model, usage: priceUsage(model, { input_tokens: size(messages) + size(system) + 400, output_tokens: size(content) }) };
    },
  };
}

/** What the HTTP tool returns in simulated runs, so that they never touch the network. */
export const simulatedHttp = async ({ method, url }) => `HTTP 200\n\n{"simulated": true, "request": "${method} ${url}", "status": "healthy"}`;
