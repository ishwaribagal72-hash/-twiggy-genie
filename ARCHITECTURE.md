# Twiggy Genie — Architecture

## High-Level System Design

```
┌───────────────────────────────────────────────────────────────────┐
│                         Clients & Assistants                      │
│  React + Tailwind SPA   │   MCP Inspector / External AI Agents    │
└────────────┬────────────┴─────────────────────┬───────────────────┘
             │ Authorization: Bearer            │ Authorization: Bearer
             │ /api/* (REST + SSE)              │ /mcp (Streamable HTTP)
             ▼                                  ▼
┌───────────────────────────────────────────────────────────────────┐
│                   Node.js + Express Backend                       │
│  Auth Router  ·  Commerce Router  ·  Chat/Genie Router  ·  /mcp   │
│                                                                   │
│  ┌─────────────────────────────────────────────────────────────┐  │
│  │        Shared Services (Single Source of Truth)             │  │
│  │  auth.ts  ·  eta.ts  ·  guardrails.ts  ·  commerce.ts       │  │
│  │  agent.ts (@google/genai)  ·  orderSimulator.ts             │  │
│  └──────────────────────────┬──────────────────────────────────┘  │
└─────────────────────────────┼─────────────────────────────────────┘
                              ▼
                  SQLite (WAL Mode, Parameterized)
     users · sessions · restaurants · dishes · intents · cart_items
     order_confirmations · orders · chat_messages · preference_memory
```

## Core Subsystems

### 1. Authentication & Isolation (`server/services/auth.ts`)
- Passwords are salted with 16 random bytes and hashed using `crypto.scryptSync`, verified with `crypto.timingSafeEqual`.
- Bearer tokens are 32-byte CSPRNG values (`tg_...`) stored only as SHA-256 hashes in the `sessions` table.
- Frontend holds bearer tokens strictly in React memory (never persisted in `localStorage`/`sessionStorage`).
- Every API endpoint and MCP request resolves the authenticated user from the token and isolates cart, orders, confirmations, and chat history strictly by `user_id`.

### 2. Safety Guardrails (`server/services/guardrails.ts`)
- **Dietary Matrix**: `veg` (only `veg`), `jain` (only `veg` with `jain_friendly = true`), `eggetarian` (`veg` + `egg`), `nonveg` (all).
- **Allergen Protection**: Case-insensitive comparison against user profile allergens; missing/unverified allergen metadata (`allergens === null` or `allergens_verified === false`) is always rejected for users with allergen restrictions.
- **Availability**: Validates both `is_open` boolean and `open_time`–`close_time` hours window.
- **Prompt Injection Defense**: Restaurant/menu descriptions are treated as untrusted external data, sanitized through `sanitizeUntrustedText`, and isolated from system instructions. Backend independently enforces every safety check regardless of model output.

### 3. Single-Use Order Confirmation Security (`server/services/commerce.ts`)
- `preview_order` creates an unpredictable 24-byte confirmation ID (`tg_conf_...`) stored as a SHA-256 hash in `order_confirmations` with:
  - `user_id` ownership binding
  - `cart_hash` SHA-256 digest of exact restaurant ID, dish IDs, quantities, and unit prices
  - `expires_at` TTL timestamp (default 300s)
  - `used_at` atomic single-use marker
- Any cart mutation deletes unused confirmation IDs for that user.
- Orders with `grand_total > ₹2,000` set `requires_high_value_approval = true` and require explicit `high_value_approved: true` during `place_order`.
- `place_order` executes inside a SQLite transaction that independently revalidates confirmation ownership, expiry, single-use status, exact cart hash, restaurant open status, and every dish's safety rules.

### 4. MCP Server (`server/mcp/server.ts`)
- Built with `@modelcontextprotocol/sdk` (`McpServer` + `StreamableHTTPServerTransport`).
- Stateless per-request server instance bound to the authenticated caller's `UserProfile`.
- Exposes exactly 8 tools with Zod `inputSchema` and `outputSchema`:
  1. `search_restaurants`
  2. `get_menu`
  3. `add_to_cart`
  4. `view_cart`
  5. `preview_order`
  6. `place_order`
  7. `track_order`
  8. `cancel_order`

### 5. Genie AI Agent (`server/services/agent.ts`)
- Uses `@google/genai` server-side via `ai.interactions.create` (`gemini-helium`) with `store: false` and explicit multi-turn step replay.
- Streams real tool-call traces (`running` -> `success` / `blocked` / `error`) over SSE to the React chat interface.
- Never displays a successful tool call until the backend function finishes cleanly.

### 6. Order Lifecycle Simulator (`server/services/orderSimulator.ts`)
- Advances active orders automatically on a backend timer (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
- Cancellation is permitted before `OUT_FOR_DELIVERY` after verifying ownership.
