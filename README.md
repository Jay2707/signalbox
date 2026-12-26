# Signalbox

Run teams of AI agents, and see and steer what they do. Your workflows are a small railway: every agent drives its own engine, every step is a station, and a signal stops the train when a person has to decide. What the trains do is what the agents do.

**[Try the live demo](https://jay2707.github.io/signalbox/)**. It runs entirely in your browser with simulated agents and saves nothing.

It runs on your machine: one Node process, one SQLite file, no build step.

## Start

Needs Node 22.13 or newer.

```bash
npm install
npm start
```

Open http://localhost:4600. Without credentials every run is **simulated**: agents answer with canned text, nothing is charged, and routing, tools, approvals and budgets behave as they do live.

To use Claude, sign in or set a key, then start again:

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

New agents use Claude Opus 5.6, which needs 30-day data retention on your Anthropic account. You can pick another model for each agent.

## What it does

| | |
|---|---|
| **Workflows** | Drag-and-drop editor with undo, versions, import and export. Describe a goal and a model drafts the workflow for you. |
| **Steps** | Agent, Team (a lead that delegates as it goes), Refine (writer and critic until it passes), For each (parallel over a list), Router, Approval, Workflow in a workflow |
| **Agents** | Instructions, model, effort and tools for each. Test chat beside the settings. |
| **Tools** | Web search, web pages, code, HTTP requests, files, shared memory, remote MCP servers. Our own tools can be set to ask a person first. |
| **Lists and races** | Send a list and every line, or every row of a CSV file, becomes a run; take the results away as CSV. Or race two to four models or versions of a workflow on the same input, side by side on the railway, and let a judge compare the results without knowing which is which. |
| **Runs** | Watch agents write as they work, and send a working agent a message without stopping it. Replay any run at up to 128× along its timeline, or ride along on the train. Full log with tokens and cost. Hold a run, or put a signal before any step; change a result by hand and let the next steps work with your version. Stop, repeat, or continue from any step. Runs in progress survive a restart. |
| **Approvals** | Approve, edit, reject, or send back with comments |
| **Lessons** | Teach an agent something from a finished step or from your comment on its work. It follows its lessons in every later task. |
| **Limits** | Budget per run and per day, parallel calls, retries, turn limits |
| **Triggers** | Cron schedules, webhooks, and workflows that start when another one arrives or fails. Each workflow can send its results to a web address. |
| **Tests** | Fixed cases scored by a judge, compared across workflow versions |

Every finished run adds a house to the town at the end of its line. Point at a house to see which run built it, click it to open the run.

Station sounds and browser notices, for when a run ends or waits for you, are off until you turn them on in Setup.

Press Ctrl K (⌘ K) anywhere to find a page or start a workflow.

## Prompts

Steps can mention earlier results by name: `{{input}}`, `{{Find evidence}}`, or one field of a JSON result, `{{input.customer.email}}`. A step without a prompt receives what the steps before it produced.

## Settings in the environment

| Variable | Default | |
|---|---|---|
| `PORT` | `4600` | |
| `HOST` | `127.0.0.1` | Any other address requires `SIGNALBOX_TOKEN` |
| `SIGNALBOX_TOKEN` | | Protects the app. Open it once with `?token=…`, or send `Authorization: Bearer …` |
| `SIGNALBOX_DATA` | `./data` | Folder of the database |
| `MCP_…` | | Access tokens for MCP servers. Setup asks for the variable's name, never for the token |

Behind a proxy on the internet, use HTTPS and a long random token. There is one shared sign-in, no separate users.

## Good to know

- Budgets are checked before each model call, so calls already under way can go a little over.
- Costs use list prices from `src/models.js`. Web search and code execution fees are not included.
- If a safety classifier declines a request, the API retries it on a fallback model. The log says so.
- HTTP requests by agents, and results sent to a web address, cannot reach private or local addresses. In simulation nothing is sent.
- In a race nobody is asked: approvals pass by themselves and tools set to “Ask first” are declined. Steps after an approval do run, so think before you race a workflow that changes something outside.
- The railway needs WebGL. Without it, the same runs show on a flat map.
- A message to a working agent arrives with its next tool result, or as one more turn, so it can add a model call.

## Code

```
server.js         HTTP, live updates, webhooks, access checks
src/app.js        API, triggers, tests, planner
src/engine.js     Runs a workflow: order, parallel work, retries, budgets, approvals
src/agent.js      The loop of one agent: model, tools, structured output
src/claude.js     The only file that talks to Claude
src/simulated.js  Stands in for it without credentials
public/           Interface (Preact and htm, no build)
public/world/     The railway (three.js): every model is built in code, there are no image or model files
```

```bash
npm test
```

`./build-demo.sh` puts a version that runs entirely in the browser into `demo/`, for any static host. The live demo is that folder on the `gh-pages` branch; it does not update by itself.

## Licence

[MIT](LICENSE). The Sofia Sans fonts in `public/fonts` have their own licence, the [SIL Open Font License](public/fonts/OFL.txt).
