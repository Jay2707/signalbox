import { TOOLS, checkInput } from './tools.js';

const HANDOFF = `You are one agent in an automated workflow. Your final message is passed on exactly as written to the next step or to a person, so it must contain the finished work itself, with no greeting and no note about what you did or could do next.`;

export const SAID = 'A message from the person supervising this run:';

/** Tools of an agent, split by where they run. `agent.tools` maps a tool id to 'auto' or 'ask'. */
function toolsOf(agent) {
  const on = TOOLS.filter(t => agent.tools?.[t.id]);
  return { local: on.filter(t => !t.hosted).map(t => ({ ...t, name: t.id })), hosted: on.filter(t => t.hosted).map(t => t.id) };
}

/**
 * Runs one agent until it finishes. `ctx` supplies the model, logging, budget and approvals.
 * Returns { text, data }, where data is the parsed object if a schema was given.
 * A `deaf` agent leaves messages from a person to the other agents of its step.
 */
export async function runAgent(ctx, { agent, prompt, history = [], schema, extraTools = [], extraSystem = '', tag, deaf }) {
  const { local, hosted } = toolsOf(agent);
  const tools = schema ? [] : [...local, ...extraTools];
  const messages = [...history, { role: 'user', content: prompt }];
  const lessons = agent.lessons?.length ? `What people have taught you in earlier work. Follow it wherever it applies:\n${agent.lessons.map(l => `- ${l.text}`).join('\n')}` : '';
  const system = [agent.system, lessons, HANDOFF, extraSystem, `Today is ${new Date().toDateString()}.`].filter(Boolean).join('\n\n');
  const who = { ...tag, agentId: agent.id };
  const maxTurns = agent.maxTurns || 20;
  const heard = () => (schema || deaf ? [] : ctx.said(who.nodeId));
  let container;
  let badSchema = 0;
  ctx.log({ ...who, type: 'prompt', text: prompt });

  for (let turn = 1; turn <= maxTurns; turn++) {
    const began = Date.now();
    const calls = new Map();
    const reply = await ctx.model({
      model: agent.model, effort: agent.effort, system, messages, tools, schema, container,
      serverTools: schema ? [] : hosted,
      mcp: schema ? [] : ctx.servers(agent.servers),
      onDelta: (kind, text) => ctx.delta({ ...who, kind, text }),
      onBlock: b => logBlock(ctx, who, b, calls),
      meta: { agent, tag, turn },
    });
    container = reply.container ?? container;
    ctx.log({ ...who, type: 'turn', model: reply.model, usage: reply.usage, ms: Date.now() - began });

    const text = reply.content.filter(b => b.type === 'text').map(b => b.text).join('');
    if (reply.stop === 'refusal') throw new Error(`The model declined this request${reply.details?.category ? ` (${reply.details.category})` : ''}.`);
    if (reply.stop === 'schema_enforcement_failed') {
      if (badSchema++) throw new Error('The model could not produce the required format.');
      continue;
    }
    if (reply.stop === 'pause_turn') { messages.push({ role: 'assistant', content: reply.content }); continue; }
    if (reply.stop !== 'tool_use') {
      if (reply.stop === 'max_tokens') {
        if (schema) throw new Error('The answer was cut off at the length limit.');
        ctx.log({ ...who, type: 'note', text: 'The answer was cut off at the length limit.' });
      }
      // Someone wrote while the agent was finishing: it gets another turn to take that in.
      const said = turn < maxTurns ? heard() : [];
      if (said.length) { messages.push({ role: 'assistant', content: reply.content }, { role: 'user', content: note(said) }); continue; }
      return { text, data: schema && JSON.parse(reply.content.findLast(b => b.type === 'text').text) };
    }

    messages.push({ role: 'assistant', content: reply.content });
    const uses = reply.content.filter(b => b.type === 'tool_use');
    const results = await Promise.all(uses.map(async use => {
      const t0 = Date.now();
      let content, failed = false;
      try {
        content = await callTool(ctx, agent, tools.find(t => t.name === use.name), use, who);
      } catch (e) {
        if (ctx.signal.aborted || e.fatal) throw e;
        content = e.message;
        failed = true;
      }
      ctx.log({ ...who, type: 'result', id: use.id, output: content, failed, ms: Date.now() - t0 });
      return { type: 'tool_result', tool_use_id: use.id, content, ...(failed && { is_error: true }) };
    }));
    const said = heard();
    messages.push({ role: 'user', content: said.length ? [...results, { type: 'text', text: note(said) }] : results });
  }
  throw new Error(`${agent.name} used all ${maxTurns} of its turns without finishing. Raise the turn limit or narrow the task.`);
}

/** Messages a person sent while the step was running. The final answer still has to be the finished work alone. */
const note = said => `${SAID}\n\n${said.join('\n\n')}\n\nTake this into account. Your final message must again be the complete finished work.`;

async function callTool(ctx, agent, tool, use, who) {
  if (!tool) throw new Error(`There is no tool called ${use.name}.`);
  // Streamed tool input is not validated by the API, so it is checked before anything runs.
  const bad = checkInput(tool.input_schema, use.input);
  if (bad) throw new Error(`Invalid input: ${bad}`);
  if (agent.tools?.[tool.id] === 'ask') {
    const answer = await ctx.approve({ ...who, kind: 'tool', tool: tool.id, title: `${agent.name} wants to use ${tool.label}`, input: use.input });
    if (answer.decision !== 'approved') throw new Error(`A person declined this action.${answer.comment ? ` They said: ${answer.comment}` : ''}`);
  }
  return String(await tool.run(use.input, { ...ctx.toolbox, signal: ctx.signal, call: use }));
}

/** Writes finished content blocks to the run log. Hosted tool calls arrive already executed. */
function logBlock(ctx, who, b, calls) {
  if (b.type === 'thinking') { if (b.thinking) ctx.log({ ...who, type: 'thinking', text: b.thinking }); }
  else if (b.type === 'text') {
    if (b.text) ctx.log({ ...who, type: 'text', text: b.text });
    const sources = (b.citations ?? []).filter(c => c.url).map(c => ({ url: c.url, title: c.title || c.url }));
    if (sources.length) ctx.source(who.nodeId, sources);
  } else if (b.type === 'tool_use' || b.type === 'server_tool_use' || b.type === 'mcp_tool_use') {
    calls.set(b.id, Date.now());
    ctx.log({ ...who, type: 'tool', id: b.id, name: b.server_name ? `${b.server_name}: ${b.name}` : b.name, input: b.input });
  } else if (b.type.endsWith('_tool_result')) {
    const c = b.content;
    const output = Array.isArray(c) ? c.map(r => (r.url ? `${r.title}\n${r.url}` : r.text ?? '')).join('\n\n')
      : c?.error_code ? `Error: ${c.error_code}`
      : c?.url ? c.url
      : [c?.stdout, c?.stderr].filter(Boolean).join('\n') || 'Done';
    ctx.log({ ...who, type: 'result', id: b.tool_use_id, output, failed: Boolean(c?.error_code || b.is_error), ms: Date.now() - (calls.get(b.tool_use_id) ?? Date.now()) });
  } else if (b.type === 'fallback') {
    ctx.log({ ...who, type: 'note', text: `${b.from.model} declined, ${b.to.model} answered instead.` });
  }
}
