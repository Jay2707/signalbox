// First-party list prices in USD per million tokens (December 2026).
export const MODELS = [
  { id: 'claude-opus-5-6', name: 'Opus 5.6', note: 'Default. Strong at long, multi-step work', in: 4, out: 20, read: 0.2 },
  { id: 'claude-sonnet-5-6', name: 'Sonnet 5.6', note: 'Balanced speed and cost', in: 2, out: 10, read: 0.1 },
  { id: 'claude-haiku-5-5', name: 'Haiku 5.5', note: 'Fast and cheap: routing, extraction', in: 0.1, out: 0.5, read: 0.01, longPrompt: 5 },
  { id: 'claude-fable-5-2', name: 'Fable 5.2', note: 'Most capable, for the hardest work', in: 8, out: 40, read: 0.2 },
];
export const DEFAULT_MODEL = MODELS[0].id;
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const SEARCH_USD = 0.01;

/** Turns API usage into our flat shape plus an estimated cost. */
export function priceUsage(model, u = {}) {
  const m = MODELS.find(x => x.id === model) ?? MODELS[0];
  const t = {
    in: u.input_tokens ?? 0,
    out: u.output_tokens ?? 0,
    read: u.cache_read_input_tokens ?? 0,
    write: u.cache_creation_input_tokens ?? 0,
  };
  // Haiku 5.5 charges 5x once the prompt passes 100K tokens.
  const k = m.longPrompt && t.in + t.read + t.write > 100_000 ? m.longPrompt : 1;
  const searches = u.server_tool_use?.web_search_requests ?? 0;
  const cost = (k * (t.in * m.in + t.write * m.in * 1.25 + t.read * m.read + t.out * m.out)) / 1e6 + searches * SEARCH_USD;
  return { ...t, cost };
}
