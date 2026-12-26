// First-run content: a small crew and four workflows, one for each way of working together.
import { arrange } from './graph.js';
import { DEFAULT_MODEL } from './models.js';

export const COLORS = ['#0a4fd6', '#e02a1f', '#00853c', '#ffc60a', '#a626aa', '#f26a10', '#00a1c9', '#8a5a2b', '#77b82a', '#5b6470'];

const agent = (id, name, letter, color, about, system, extra = {}) =>
  ({ id, name, letter, color: COLORS[color], about, system, model: DEFAULT_MODEL, effort: 'medium', tools: {}, servers: [], maxTurns: 20, ...extra });

const AGENTS = [
  agent('researcher', 'Researcher', 'R', 0, 'Finds facts on the web and cites them',
    'You are a careful researcher. Search the web, prefer primary and recent sources, and cite a link for every claim. Say plainly what you could not confirm. Write short findings, most important first.',
    { tools: { web_search: 'auto', web_fetch: 'auto', recall: 'auto' } }),
  agent('analyst', 'Analyst', 'A', 5, 'Works with numbers, sizes and trends',
    'You are a quantitative analyst. Work out sizes, rates and trends. Show the arithmetic briefly, state every assumption, and give a range when the data does not support a single number.',
    { tools: { web_search: 'auto', code_execution: 'auto' } }),
  agent('skeptic', 'Skeptic', 'K', 4, 'Looks for what could be wrong',
    'You look for the strongest reasons a plan or claim could be wrong. Name the three that matter most, how likely each is, and what evidence would settle it. Do not pad the list.'),
  agent('writer', 'Writer', 'W', 1, 'Turns notes into clear prose',
    'You write clear, concrete prose for busy readers. Lead with the conclusion. Use short sentences and plain words. Keep every fact and link from your material and add none of your own.',
    { tools: { save_file: 'auto' } }),
  agent('critic', 'Critic', 'C', 9, 'Scores work against criteria',
    'You are a demanding but fair reviewer. Judge only against the criteria you are given. Pass work that meets them, and when it does not, say exactly what to change.', { effort: 'low' }),
  agent('support', 'Support', 'S', 6, 'Answers customers kindly and precisely',
    'You answer customers. Be warm, brief and specific. Check shared memory for policy before you promise anything. If you cannot solve it, say what happens next and when.',
    { tools: { recall: 'auto' } }),
  agent('engineer', 'Engineer', 'E', 2, 'Diagnoses technical problems',
    'You are a senior engineer on support duty. Find the likely cause, give steps to confirm it, then the fix or workaround. Say what information is still missing.',
    { tools: { recall: 'auto', http_request: 'ask' } }),
  agent('lead', 'Lead', 'L', 3, 'Plans work and coordinates others',
    'You lead a small team. Break the goal into independent pieces, give each to the best person with full context, check what comes back, and combine it into one finished answer.', { effort: 'high' }),
];

const link = pairs => pairs.map(([from, to, when], i) => ({ id: `e${i + 1}`, from, to, ...(when && { when }) }));
const flow = (id, name, about, sample, nodes, pairs) => {
  const edges = link(pairs);
  return { id, name, about, sample, edges, nodes: arrange({ nodes: nodes.map(([nid, type, title, rest]) => ({ id: nid, type, name: title, ...rest })), edges }) };
};

const WORKFLOWS = [
  flow('brief', 'Decision brief', 'Three agents look at a question from different sides, one writes it up, and you sign it off.',
    'Should a 12-person design studio move from email to a client portal?',
    [
      ['start', 'start', 'Question'],
      ['research', 'agent', 'Find evidence', { agentId: 'researcher', prompt: 'Find the best available evidence on this question:\n\n{{input}}', retries: 1 }],
      ['numbers', 'agent', 'Run the numbers', { agentId: 'analyst', prompt: 'Estimate the costs and gains that matter for this question:\n\n{{input}}', retries: 1 }],
      ['risks', 'agent', 'Challenge it', { agentId: 'skeptic', prompt: 'What could make a confident answer to this question wrong?\n\n{{input}}', retries: 1 }],
      ['write', 'agent', 'Write the brief', { agentId: 'writer', prompt: 'Write a one-page decision brief that answers this question: {{input}}\n\n# Evidence\n{{Find evidence}}\n\n# Numbers\n{{Run the numbers}}\n\n# Risks\n{{Challenge it}}', retries: 1 }],
      ['sign', 'approval', 'Sign-off', { message: 'Is this brief ready to send?' }],
      ['out', 'output', 'Brief'],
    ],
    [['start', 'research'], ['start', 'numbers'], ['start', 'risks'], ['research', 'write'], ['numbers', 'write'], ['risks', 'write'], ['write', 'sign'], ['sign', 'out', 'approved']]),

  flow('triage', 'Support triage', 'Reads a customer message, sends it to the right specialist and drafts the reply.',
    'Hi, I was charged twice for March and the export button does nothing in Firefox. Can you help? Order 20418.',
    [
      ['start', 'start', 'Message'],
      ['route', 'router', 'What is it about?', { mode: 'model', routes: [{ name: 'Billing', about: 'Charges, refunds, invoices' }, { name: 'Bug', about: 'Something does not work' }, { name: 'Question', about: 'Anything else' }] }],
      ['bill', 'agent', 'Resolve billing', { agentId: 'support', prompt: 'Work out what this customer is owed under our policy:\n\n{{input}}' }],
      ['bug', 'agent', 'Diagnose', { agentId: 'engineer', prompt: 'Diagnose the technical problem in this message:\n\n{{input}}' }],
      ['ask', 'agent', 'Find the answer', { agentId: 'support', prompt: 'Find the answer to this question:\n\n{{input}}' }],
      ['reply', 'agent', 'Draft the reply', { agentId: 'writer', prompt: 'Write the reply to this customer, in our voice and under 120 words.\n\n# Their message\n{{input}}\n\n# What we found\n{{Resolve billing}}{{Diagnose}}{{Find the answer}}' }],
      ['out', 'output', 'Reply'],
    ],
    [['start', 'route'], ['route', 'bill', 'Billing'], ['route', 'bug', 'Bug'], ['route', 'ask', 'Question'], ['bill', 'reply'], ['bug', 'reply'], ['ask', 'reply'], ['reply', 'out']]),

  flow('launch', 'Launch note in three languages', 'Drafts and critiques until the note passes, then translates it in parallel.',
    'Our time tracker now rounds entries to the nearest 5, 10 or 15 minutes. It is off by default and lives in Workspace settings.',
    [
      ['start', 'start', 'Feature'],
      ['draft', 'refine', 'Draft and polish', { agentId: 'writer', criticId: 'critic', rounds: 3, prompt: 'Write a launch note of at most 80 words for this feature:\n\n{{input}}', criteria: 'At most 80 words. Says what changed, who it helps and how to turn it on. No hype words. No invented facts.' }],
      ['langs', 'map', 'Translate', { agentId: 'writer', items: '["Spanish", "German", "Japanese"]', prompt: 'Translate this launch note into {{item}}. Keep names and settings paths as they appear in the product.\n\n{{Draft and polish}}' }],
      ['out', 'output', 'Notes', { template: '# English\n\n{{Draft and polish}}\n\n{{Translate}}' }],
    ],
    [['start', 'draft'], ['draft', 'langs'], ['langs', 'out']]),

  flow('team', 'Research team', 'A lead splits an open question between specialists as it goes.',
    'What would it take to run a neighbourhood tool library that pays for itself?',
    [
      ['start', 'start', 'Goal'],
      ['lead', 'team', 'Work it out', { agentId: 'lead', memberIds: ['researcher', 'analyst', 'skeptic'], prompt: '{{input}}' }],
      ['out', 'output', 'Answer'],
    ],
    [['start', 'lead'], ['lead', 'out']]),
];

const MEMORIES = [
  ['Refund policy', 'Duplicate charges are refunded in full within 3 business days, no approval needed. Other refunds up to $100 can be given within 30 days of purchase.', ['support', 'billing']],
  ['Known issue: Firefox export', 'Exports fail silently in Firefox when Enhanced Tracking Protection is set to Strict. Workaround: allow the site or use CSV export from the Reports page. A fix is planned.', ['support', 'bug']],
  ['Voice', 'Plain, friendly and exact. No exclamation marks, no “simply” or “just”, and never blame the customer.', ['writing']],
];

export function seed(db) {
  if (db.get('settings', 'main')) return;
  const at = Date.now();
  db.put('settings', { id: 'main', mode: 'auto', model: DEFAULT_MODEL, parallel: 6, runBudget: 5, dailyBudget: 25, keepRuns: 1000 });
  AGENTS.forEach(a => db.put('agents', { ...a, at }));
  WORKFLOWS.forEach(w => db.put('workflows', { ...w, budget: null, version: 1, at }));
  MEMORIES.forEach(([title, text, tags], i) => db.put('memories', { id: `m${i + 1}`, title, text, tags, source: 'Sample', at }));
  db.put('evals', {
    id: 'triage-check', name: 'Triage quality', workflowId: 'triage', at, results: [],
    rubric: 'The reply is under 120 words, follows our refund policy, does not promise anything the policy does not allow, and answers what the customer asked.',
    cases: [
      { id: 'c1', input: 'I was charged twice for March. Order 20418.', expect: 'Confirms a full refund within 3 business days.' },
      { id: 'c2', input: 'The export button does nothing in Firefox.', expect: 'Gives the tracking protection workaround or the CSV route.' },
      { id: 'c3', input: 'Do you offer a discount for schools?', expect: 'Does not invent a discount. Says who will follow up.' },
    ],
  });
  db.put('triggers', { id: 'weekday-brief', name: 'Weekday market question', kind: 'schedule', cron: '0 9 * * 1-5', workflowId: 'brief', input: 'What changed this week that a small design studio should act on?', on: false, at });
}
