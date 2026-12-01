# workflow-ui

Web UI for [workflow-engine](https://github.com/sternho/workflow-engine): browse
the engine's workflows, see each one's flow as a graph, and create or change
workflows with a drag-and-drop editor.

- Lists the workflows the engine has loaded, with a filter, and how each one
  starts: **HTTP** (`POST /run`) or **Kafka · topic**.
- Draws the selected workflow: one box per unit, arrows for its `routes`
  (labelled with the route) and `next` (dashed). The start unit, units where
  the run ends, and unreachable units are marked.
- Click a unit, in the graph or in the side list, to see its type, params,
  where each route leads and which units lead to it.
- A JSON tab shows the raw definition from the engine.
- The selected workflow and unit are kept in the URL
  (`?workflow=order_approval&unit=check_amount`), so links can be shared and
  Back works.

### Editing workflows

When the engine keeps its config in MongoDB (`WORKFLOW_CONFIG_SOURCE=mongodb`),
the UI shows **+ New** and **Edit**. With the YAML file source the editor
opens read-only.

- **Add units:** drag a unit type from the palette onto the canvas, or click it
  to add it in the middle. The palette lists the engine's unit types
  (`GET /unit-types`) with their routes, grouped as **Start** (`http_trigger`,
  `kafka_trigger`), **Process** and **End** (`respond`, `end`, `kafka_publish`);
  a new unit starts with example params.
- **One start unit:** a workflow begins with exactly one start unit. Adding one
  makes it the start, and the palette then offers no other. Nothing can connect
  into a start unit, and nothing leads out of an end unit; the editor marks both
  with a coloured band.
- **Connect units:** drag from a unit's bottom handle to another unit, then pick
  the route (`high`, `ok`, ...), `next` (the default move), or type another label.
- **Change a unit:** select it to edit its id (references follow), type, params
  (JSON), routes and `next` (end units have neither). Select a connection to
  rename its route or delete it. Delete or Backspace removes what is selected.
- **Arrange:** drag units around, or click **Tidy up** for an automatic layout.
  Positions are saved with the workflow, and the viewer shows them too.
- **Checks as you type:** the engine checks the draft (`?dry_run=true`) and the
  bar shows ✓ Valid or why it is not. An invalid workflow cannot be saved.
- **Save:** the engine checks it again, stores it and uses it at once. If someone
  else saved the workflow since you opened it, the save is refused (no silent
  overwrite) and you can load their version.
- **Admin token:** if the engine has an `ADMIN_TOKEN`, the first save asks for
  it. It is kept for the browser tab only (sessionStorage); **Set admin token**
  in the top bar changes or forgets it.
- Leaving the editor with unsaved changes asks first.

Built with React, TypeScript and Vite. The graph uses
[React Flow](https://reactflow.dev) with [dagre](https://github.com/dagrejs/dagre)
for the layout.

## Quick start

Needs Node.js 22.22 or newer, plus the engine, which needs Rust 1.89 or newer.

1. Start the engine:

   ```sh
   git clone https://github.com/sternho/workflow-engine
   cd workflow-engine
   cargo run          # http://localhost:8080
   ```

2. In another terminal, start the UI:

   ```sh
   git clone https://github.com/sternho/workflow-ui
   cd workflow-ui
   npm install
   npm run dev        # http://localhost:5173
   ```

3. Open <http://localhost:5173> and pick a workflow. The engine ships with two
   sample workflows, `order_approval` and `audit_log`.

To also **edit** workflows, run the engine with its config in MongoDB:

```sh
docker run -d -p 27017:27017 mongo:8
cd workflow-engine
export MONGODB_URI=mongodb://localhost:27017
cargo run -- import config/workflows.yaml       # copy the samples into MongoDB
WORKFLOW_CONFIG_SOURCE=mongodb ADMIN_TOKEN=change-me cargo run
```

## Running

The dev server forwards `/api/*` to the engine, so the browser only talks to
one origin and the engine needs no CORS setup. Point it at another engine
with `ENGINE_URL`:

```sh
ENGINE_URL=http://engine.internal:8080 npm run dev
```

## Building

```sh
npm run build        # static files in dist/
```

The built app calls the engine at `/api` unless `VITE_ENGINE_URL` was set at
build time. Either:

- serve `dist/` behind a reverse proxy that forwards `/api/*` to the engine
  (stripping the `/api` prefix), or
- build with `VITE_ENGINE_URL=https://engine.example.com npm run build` and start
  the engine with `CORS_ALLOW_ORIGINS=<the UI's origin>`.

See `.env.example`.

## Engine API used

| Call                              | For                                         |
|-----------------------------------|---------------------------------------------|
| `GET /workflows`                  | The workflow list, and whether it is editable |
| `GET /workflows/{name}`           | One workflow's units, edges and layout      |
| `GET /unit-types`                 | The editor's palette                        |
| `GET /workflows/{name}/config`    | The stored config and version, to edit      |
| `PUT /workflows/{name}?dry_run=true` | Checking a draft                         |
| `PUT /workflows/{name}`           | Saving (with the version, or creating)      |
| `DELETE /workflows/{name}?version=` | Deleting                                  |

The types in `src/api.ts` follow the engine's OpenAPI document
(`/api-docs/openapi.json`, or Swagger UI at `/swagger-ui` on the engine).

## Development

```sh
npm test             # Vitest + Testing Library
npm run lint         # oxlint
npm run typecheck
```

| Path                              | What                                            |
|-----------------------------------|-------------------------------------------------|
| `src/api.ts`                      | Engine client and types                         |
| `src/layout.ts`                   | Workflow definition → positioned graph (dagre)  |
| `src/components/WorkflowList.tsx` | Sidebar list                                    |
| `src/components/WorkflowDetails.tsx` | Summary, Flow / JSON tabs                    |
| `src/components/WorkflowGraph.tsx`   | The React Flow graph                         |
| `src/components/UnitDetails.tsx`     | Side panel for the selected unit             |
| `src/editor/model.ts`             | Pure edits of a workflow config (add, connect, rename, ...) |
| `src/editor/WorkflowEditor.tsx`   | The editor: canvas, checks, save, delete       |
| `src/editor/Palette.tsx`, `Inspector.tsx`, `ConnectDialog.tsx` | Its parts |
