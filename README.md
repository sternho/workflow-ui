# workflow-ui

Web UI for [workflow-engine](https://github.com/sternho/workflow-engine): browse
the engine's workflows and see each one's flow as a graph.

- Lists the workflows the engine has loaded, with a filter.
- Draws the selected workflow: one box per unit, arrows for its `routes`
  (labelled with the route) and `next` (dashed). The start unit, units where
  the run ends, and unreachable units are marked.
- Click a unit, in the graph or in the side list, to see its type, params,
  where each route leads and which units lead to it.
- A JSON tab shows the raw definition from the engine.
- The selected workflow and unit are kept in the URL
  (`?workflow=order_approval&unit=check_amount`), so links can be shared and
  Back works.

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

| Call                       | For                              |
|----------------------------|----------------------------------|
| `GET /workflows`           | The workflow list                |
| `GET /workflows/{name}`    | One workflow's units and edges   |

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
