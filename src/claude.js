import Anthropic from '@anthropic-ai/sdk';
import { DEFAULT_MODEL, priceUsage } from './models.js';

const SERVER_TOOLS = {
  web_search: { type: 'web_search_20260318', name: 'web_search', max_uses: 8 },
  web_fetch: { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 8 },
  code_execution: { type: 'code_execution_20260521', name: 'code_execution' },
};

export function createClaude() {
  const client = new Anthropic();
  // Proxies and gateways may reject eager streaming, so it is only used against the API itself.
  const eager = new URL(client.baseURL).hostname === 'api.anthropic.com';

  return {
    /** 'ready', 'missing' (no credentials) or 'error' with a message. */
    async check() {
      try {
        await client.models.retrieve(DEFAULT_MODEL);
        return { status: 'ready' };
      } catch (e) {
        if (e instanceof Anthropic.AuthenticationError) return { status: 'error', message: 'Anthropic rejected these credentials.' };
        if (e instanceof Anthropic.APIConnectionError) return { status: 'error', message: 'Could not reach the Claude API.' };
        if (e instanceof Anthropic.APIError) return { status: 'error', message: e.message };
        return { status: 'missing' };
      }
    },

    /**
     * One model turn. `tools` are our own client tools, `serverTools` are names from SERVER_TOOLS.
     * The caller keeps `messages` append-only: thinking blocks are only valid in an unedited history.
     */
    async turn({ model, effort, system, messages, tools = [], serverTools = [], mcp = [], schema, container, signal, onDelta, onBlock }) {
      const betas = [];
      const params = {
        model,
        max_tokens: 64_000,
        cache_control: { type: 'ephemeral' },
        thinking: { type: 'adaptive', display: 'summarized' },
        output_config: { effort, ...(schema && { format: { type: 'json_schema', schema } }) },
        messages,
        ...(system && { system }),
        ...(container && { container }),
      };
      const all = [
        ...tools.map(t => ({ name: t.name, description: t.description, input_schema: t.input_schema, ...(eager && { eager_input_streaming: true }) })),
        ...serverTools.map(n => SERVER_TOOLS[n]),
        ...mcp.map(s => ({ type: 'mcp_toolset', mcp_server_name: s.name })),
      ];
      if (all.length) params.tools = all;
      if (mcp.length) {
        betas.push('mcp-client-2026-09-15');
        params.mcp_servers = mcp.map(s => ({ type: 'url', url: s.url, name: s.name, ...(s.token && { authorization_token: s.token }) }));
      }
      // If a safety classifier declines, the API retries on a fallback model. Haiku has no server-side fallback.
      if (!model.includes('haiku')) {
        betas.push('server-side-fallback-2026-07-01');
        params.fallbacks = 'default';
      }

      for (let attempt = 0; ; attempt++) {
        const stream = client.beta.messages.stream({ ...params, betas }, { signal });
        stream.on('text', d => onDelta('text', d));
        stream.on('thinking', d => onDelta('thinking', d));
        stream.on('contentBlock', b => onBlock(b));
        try {
          const m = await stream.finalMessage();
          return { content: m.content, stop: m.stop_reason, details: m.stop_details, model: m.model, container: m.container?.id, usage: priceUsage(m.model, m.usage) };
        } catch (e) {
          // The SDK already retries API errors. What is left is unparseable tool input or a dropped stream.
          if (e instanceof Anthropic.APIError || signal?.aborted || attempt >= 2) throw friendly(e);
          onDelta('reset');
        }
      }
    },
  };
}

function friendly(e) {
  if (e instanceof Anthropic.AuthenticationError) return new Error('Anthropic rejected the API credentials. Check them in Setup.');
  if (e instanceof Anthropic.RateLimitError) return new Error('Rate limited by the Claude API. Lower “Parallel model calls” in Setup or try again shortly.');
  if (e instanceof Anthropic.APIConnectionError) return new Error('Could not reach the Claude API.');
  return e;
}
