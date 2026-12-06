# Ship It Shop — Store Agents

Next.js storefront for the Vercel Agent Foundations certification, extended with two separate agents:

- **Shopping agent** (storefront, robot icon in the header): product discovery, product details and order returns.
- **Store admin agent** (`/admin`): read-only back-office investigation, computation in Vercel Sandbox and persistent memory.

Both agents use the AI SDK (`WorkflowAgent` from `@ai-sdk/workflow`), run inside Vercel Workflows, route model calls through Vercel AI Gateway and render their chats with AI Elements.

## Tech stack

- **Next.js 16** (App Router), **React 19**, **TypeScript** (`strict`)
- **AI SDK 7** (`ai`, `@ai-sdk/react`, `@ai-sdk/workflow`) — agents, tool calling, streaming UI
- **Workflow DevKit** (`workflow`) — durable, resumable runs (`"use workflow"` / `"use step"`)
- **Vercel AI Gateway** — model access (`provider/model` ids, OIDC or API key)
- **Vercel Sandbox** (`@vercel/sandbox`) — isolated command execution and memory for the admin agent
- **AI Elements** (`components/ai-elements/`) + shadcn/ui + Tailwind CSS v4
- **pnpm**

## Setup

Prerequisites: Node.js 22+ LTS, pnpm, Vercel CLI, a Vercel team with AI Gateway enabled.

```bash
pnpm install
vercel link                    # link to your Vercel project
./scripts/setup-env.sh         # adds BYPASS_SECRET / API_BASE_URL to the project and pulls .env.local
pnpm dev
```

`scripts/setup-env.sh` reads the store values from the terminal (hidden input), adds them to Development, Preview and Production and runs `vercel env pull .env.local`. If the variables already exist on the project, `vercel env pull .env.local` is enough.

The OIDC token pulled into `.env.local` authenticates AI Gateway and Vercel Sandbox locally and expires after 12 hours: rerun `vercel env pull .env.local`. On Vercel deployments OIDC is automatic.

Open http://localhost:3000 for the storefront and http://localhost:3000/admin for the admin agent (demo password from the assignment).

## Environment variables

Template: `.env.example`. Never commit `.env.local`, never prefix secrets with `NEXT_PUBLIC_`.

| Variable | Required | Description |
| --- | --- | --- |
| `BYPASS_SECRET` | Yes | Store API access value, sent server-side as `x-vercel-protection-bypass`. |
| `API_BASE_URL` | No | Store API base URL. Defaults to `https://vercel-agentic-swag-store-api.vercel.app/api`. |
| `VERCEL_OIDC_TOKEN` | Local dev | Pulled by `vercel env pull`; authenticates AI Gateway and Vercel Sandbox. Automatic on Vercel. |
| `AI_GATEWAY_API_KEY` | No | Alternative to OIDC for AI Gateway. |
| `SHOPPING_AGENT_MODEL` | No | AI Gateway model id for the shopping agent. Default `anthropic/claude-sonnet-5.5`. |
| `ADMIN_AGENT_MODEL` | No | AI Gateway model id for the admin agent. Default `anthropic/claude-sonnet-5.5`. |
| `ADMIN_SANDBOX_NAME` | No | Name of the persistent admin sandbox. Default `ship-shop-admin`. |
| `ADMIN_SANDBOX_TIMEOUT_MS` | No | Admin sandbox session timeout. Default 10 minutes. |
| `NEXT_PUBLIC_SITE_URL` | No | Public site URL used for metadata. |

## Architecture

```
Storefront chat ──POST /api/chat──────────► shoppingChat (workflow, WorkflowAgent)
   │  └─GET /api/chat/[runId]/stream (reconnect)   ├─ searchProducts / getAllCategories / getProductDetails (steps)
   │                                               └─ returnOrder (step) ──start()──► processReturn (workflow)
   │                                                                                  notify → preauthorize → file
/admin chat ──POST /api/admin/chat (admin cookie)─► adminChat (workflow, WorkflowAgent)
      └─GET /api/admin/chat/[runId]/stream          ├─ getSupportTickets / getReturnsHistory / getInventoryStock / getSalesAnalytics
                                                    ├─ searchProducts / getAllCategories
                                                    ├─ bash ─────────► Vercel Sandbox "ship-shop-admin" (persistent)
                                                    └─ saveMemory ───► same sandbox: memory/MEMORY.md
```

| Path | Purpose |
| --- | --- |
| `lib/tools/catalog.ts` | Catalog tools shared by both agents (durable steps). |
| `lib/tools/shopping.ts` | `returnOrder` tool and shopping tool set/types. |
| `lib/tools/admin.ts` | Back-office tools, `bash`, `saveMemory`. |
| `lib/tools/result.ts` | `ok/false` result envelope and safe error mapping. |
| `lib/workflows/chat-flow.ts` | Shopping workflow + instructions. |
| `lib/workflows/return-flow.ts` | Return workflow (notify, pre-authorize, file). |
| `lib/workflows/admin-chat-flow.ts` | Admin workflow + instructions (with saved memory). |
| `lib/sandbox.ts` | Persistent admin sandbox: run commands, read/write files, memory. |
| `lib/admin-session.ts` | Admin cookie check for API routes. |
| `lib/ai-config.ts` | Model ids (env-configurable). |
| `components/agent-chat.tsx`, `components/shopping/` | Shopping chat and generative UI. |
| `components/admin-agent-chat.tsx`, `components/admin/` | Admin chat, tool and sandbox output UI. |

## Implementation decisions

**Agents and model access.** Each agent is a `WorkflowAgent` with its own instructions and tool set; nothing admin-only is registered on the shopping agent. Models are AI Gateway ids configured through environment variables, so changing provider or model requires no code change.

**Durability.** Every chat turn starts a workflow run. Each model call and each tool `execute` is a workflow step, so transient failures are retried and completed steps are not re-run after a crash. Tools rethrow transient API errors (network, 429, 5xx) so the step retries; validation errors, missing records and empty results are returned as `{ ok: false, code, message }` so the agent explains them instead of inventing success.

**Chat recovery.** The POST route returns the run id in `x-workflow-run-id`. The client (`WorkflowChatTransport`) stores the chat transcript and the in-flight run id in `localStorage`. After a refresh or a dropped connection, `useChat` resumes by calling `GET /api/.../[runId]/stream`, which replays the durable stream; the transform drops partial and duplicated chunks, so the answer continues without duplicate output and without starting the task again.

**Returns.** `returnOrder` validates the order (exists, `fulfilled`, requested items belong to it) and then starts a separate `processReturn` workflow without waiting for it, so the shopper gets a confirmation immediately. `processReturn` runs three steps in order — notify the customer, pre-authorize the refund, file the return. Step results are persisted, so a retry of a failed later step does not repeat a notification or a pre-authorization that already happened. The run is started with a per-order hook token, so the same order cannot be filed twice concurrently or by a repeated tool call.

**Generative UI.** Tool parts are rendered as components: product grids with images, names, formatted prices and links to product pages; a product detail card with description, tags and live stock; category chips; a return status card; progress shimmers while tools run and readable error states. The admin chat renders data-fetch summaries, sandbox commands with their output and failure states, and memory saves.

**Sandbox computation.** Back-office tools return a compact summary to the model and write the full JSON result to `data/` in the admin sandbox. The `bash` tool runs commands (Node, jq) over those files, so aggregates and joins — e.g. return rates per product, low-stock top sellers — are computed, not guessed. Command, exit code and output are shown in the chat.

**Persistent memory.** Memory is `memory/MEMORY.md` inside the same persistent sandbox (`Sandbox.getOrCreate({ name, persistent: true })`). The admin API route reads it in application code at the start of every request and adds it to the agent instructions ("No saved memory yet." when empty). `saveMemory` appends dated notes (preferences, corrections, business context). Store data is never stored in memory and is always fetched fresh.

**Security.** The store access value and admin password stay server-side and are never returned in tool results or messages; error mapping drops request details that could contain URLs. Admin API routes require the admin cookie (now scoped to `/` so it reaches `/api/admin/*`) and use a timing-safe comparison. Back-office access is read-only and the admin agent is instructed not to claim changes.

## Known limitations

- The storefront has no customer accounts, so `returnOrder` cannot verify that the shopper owns the order; it accepts an order id and reason as specified. A production version should require an authenticated session or an order-bound secret (e.g. order email).
- Stopping a response in the UI stops following the stream; the server run finishes in the background.
- Admin login is the starter's demo gate (fixed password); replace it with real authentication before any real use.

## Scripts

| Command | Description |
| --- | --- |
| `pnpm dev` | Dev server on http://localhost:3000 |
| `pnpm build` | Production build |
| `pnpm start` | Serve the production build |
| `./scripts/setup-env.sh` | Configure store env vars on the linked Vercel project |
