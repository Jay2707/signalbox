// The tool catalogue. Hosted tools run on Anthropic's servers; local tools run here and can be put behind approval.

const str = description => ({ type: 'string', description });
const object = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });

export const TOOLS = [
  { id: 'web_search', label: 'Web search', about: 'Searches the web and cites sources', hosted: true },
  { id: 'web_fetch', label: 'Read web pages', about: 'Opens links already in the conversation', hosted: true },
  { id: 'code_execution', label: 'Run code', about: 'Python and shell in a hosted sandbox', hosted: true },
  {
    id: 'http_request', label: 'HTTP request', about: 'Calls any public API or webhook', ask: true,
    description: 'Send an HTTP request to a public URL and get the status and body back. Use it to call APIs and webhooks.',
    input_schema: object({
      method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] },
      url: str('Absolute http or https URL'),
      headers: { type: 'object', description: 'Request headers' },
      body: str('Request body. Send JSON as a string.'),
    }, ['method', 'url']),
    run: (input, { http, signal }) => http(input, signal),
  },
  {
    id: 'save_file', label: 'Save files', about: 'Writes files you can download from the run',
    description: 'Save a text file to the shared folder of this run. Saving to an existing name replaces it. People can download the file.',
    input_schema: object({ name: str('File name such as report.md'), content: str('The full file content') }),
    run: ({ name, content }, { files }) => { files.save(name, content); return `Saved ${name} (${content.length} characters).`; },
  },
  {
    id: 'read_file', label: 'Read files', about: 'Reads files saved earlier in the run',
    description: 'Read a file from the shared folder of this run. Call it with an empty name to list the files.',
    input_schema: object({ name: str('File name, or an empty string to list files') }),
    run: ({ name }, { files }) => {
      if (!name) return files.list().join('\n') || 'No files yet.';
      const f = files.read(name);
      if (f == null) throw new Error(`There is no file called ${name}. Files: ${files.list().join(', ') || 'none'}`);
      return f;
    },
  },
  {
    id: 'recall', label: 'Recall memory', about: 'Looks things up in shared memory',
    description: 'Search the shared memory that all agents and people here can read. Use it before asking for facts that may already be known.',
    input_schema: object({ query: str('What to look for') }),
    run: ({ query }, { memory }) => {
      const hits = memory.search(query, 6);
      return hits.length ? hits.map(m => `# ${m.title}\n${m.text}`).join('\n\n') : 'Nothing in memory matches.';
    },
  },
  {
    id: 'remember', label: 'Save to memory', about: 'Keeps a fact for later runs',
    description: 'Save a lasting fact to shared memory so later runs can use it. Save conclusions, not raw notes.',
    input_schema: object({ title: str('Short title'), text: str('The fact, in one to three sentences') }),
    run: ({ title, text }, { memory }) => { memory.save(title, text); return `Remembered “${title}”.`; },
  },
];

/** Checks a model-written input against the small part of JSON Schema that the tools here use. */
export function checkInput(schema, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'Input must be an object.';
  for (const k of schema.required ?? []) if (input[k] === undefined) return `Missing “${k}”.`;
  for (const [k, v] of Object.entries(input)) {
    const p = schema.properties[k];
    if (!p) return `Unknown field “${k}”.`;
    const type = Array.isArray(v) ? 'array' : typeof v;
    if (p.type && p.type !== type) return `“${k}” must be a ${p.type}.`;
    if (p.enum && !p.enum.includes(v)) return `“${k}” must be one of: ${p.enum.join(', ')}.`;
  }
  return null;
}

const words = s => String(s).toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [];

/** Ranks memories by how many query words they contain; title words count triple. */
// shortcut: scans every memory per search, move to SQLite FTS5 past roughly 10,000 of them.
export function searchMemories(all, query, limit = 50) {
  const q = [...new Set(words(query))];
  if (!q.length) return all.slice(0, limit);
  return all
    .map(m => {
      const title = words(m.title), text = words(`${m.text} ${(m.tags ?? []).join(' ')}`);
      return [m, q.reduce((s, w) => s + (title.some(t => t.startsWith(w)) ? 3 : 0) + (text.some(t => t.startsWith(w)) ? 1 : 0), 0)];
    })
    .filter(([, s]) => s > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([m]) => m);
}
