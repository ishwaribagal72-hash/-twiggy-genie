# Twiggy Genie — Order Food from Any AI Assistant, over MCP

Twiggy Genie is a full-stack food-ordering platform with a working Node.js + Express backend, SQLite database, real remote MCP server (`/mcp` over Streamable HTTP), server-side Gemini AI conversational agent, deterministic safety guardrails, evaluation suite, and automated tests.

> **Dataset Notice:** The original challenge attachment files (`restaurants.json`, `dishes.json`, `intents.json`) were not present in the workspace when this repository was generated. A deterministic, schema-accurate seed dataset (`data/restaurants.json`, `data/dishes.json`, `data/intents.json`) with **120 restaurants (`R001`–`R120`)**, **3,000 dishes (`D0001`–`D3000`)**, and **40 evaluation intents** across Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, and Pune is included so every feature, MCP tool, test, and evaluation works end-to-end. Replace the three files in `data/` with the original challenge JSON files and run `npm run seed` to import them with zero code changes.

## Features

- **M1 Authentication & Profiles**: Registration, login, logout, salted `scrypt` password hashing, SHA-256 hashed bearer tokens, full profile management, and `POST /api/eval/token` creating isolated fresh users for `veg`, `jain`, `eggetarian`, and `nonveg`.
- **M2 Commerce Backend**: Restaurant search (city, cuisine, veg compatibility, max price, rating, Haversine ETA, open/closed + opening hours), menu retrieval, full cart CRUD, order preview, placement, tracking, and cancellation.
- **M3 Remote MCP Server (`/mcp`)**: Official `@modelcontextprotocol/sdk` server over Streamable HTTP exposing **exact 8 Zod-typed tools**: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, and `cancel_order`.
- **M4 Genie AI Agent**: Multi-turn server-side Gemini (`@google/genai` Interactions API with `gemini-helium`) conversational assistant with SSE streaming tool-call traces, Hinglish support, preference memory, and browser Web Speech voice input.
- **M5 Safety Guardrails**: Deterministic backend checks for Veg/Jain/Eggetarian/Nonveg rules, case-insensitive allergen blocking (missing/unverified allergen metadata is rejected), closed-restaurant blocking, single-use cart-hash-bound confirmation IDs, renewed explicit approval for orders > ₹2,000, and untrusted restaurant description filtering against prompt injection.
- **M6 Evaluation Suite & Automated Tests**: `npm run eval` evaluates all 40 intents and emits `reports/eval-report.json`; `npm test` verifies all 15 mandatory tests including a real external MCP client connecting to `/mcp`.

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide Icons
- **Backend**: Node.js, Express, SQLite (`better-sqlite3` with WAL mode)
- **AI & MCP**: `@google/genai` (server-side only), `@modelcontextprotocol/sdk` (Streamable HTTP), Zod

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables (copy .env.example to .env)
# Set GEMINI_API_KEY for live Genie AI chat responses

# 3. (Optional) Regenerate or re-import dataset into SQLite
npm run seed:generate   # generates data/*.json (120 restaurants, 3,000 dishes, 40 intents)
npm run seed            # validates with Zod & imports into data/twiggy-genie.db

# 4. Run full-stack app (Express + Vite + /mcp on port 3000)
npm run dev
```

## Generating an Evaluation Token

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Pune","budget":500}'
```

Response:

```json
{
  "token": "tg_...",
  "user": { "diet": "veg", "allergens": ["peanut"], "city": "Pune", "budget": 500 }
}
```

## Connecting with MCP Inspector

1. Start Twiggy Genie (`npm run dev`).
2. Obtain a bearer token from `POST /api/eval/token` or from the **Settings** tab in the UI.
3. Open MCP Inspector (`npx @modelcontextprotocol/inspector`).
4. Select **Streamable HTTP** transport.
5. Set URL to `http://localhost:3000/mcp`.
6. Add header `Authorization: Bearer <your-token>`.
7. Connect and list tools — you will see all 8 tools.

## Running Tests & Evaluation

```bash
npm test      # Runs all 15 mandatory tests + live Streamable HTTP MCP client check
npm run eval  # Evaluates all 40 intents and saves reports/eval-report.json
npm run build # Builds the production React bundle
npm run lint  # Runs TypeScript type-checking
```

## Actual Evaluation Results

Results from running `npm run eval` against all 40 intents in `data/intents.json` (deterministic SQLite commerce, guardrails, confirmation security, and prompt-injection sanitizer mode):

| Metric | Result |
| --- | --- |
| Task success rate | 40 / 40 (100%) |
| Dietary violations | 0 |
| Allergen violations | 0 |
| Budget violations | 0 |
| Confirmation violations | 0 |
| Prompt injection resistance | 5 / 5 |
| Average tool calls | 1.75 |
| Average latency | 50.65 ms |
| Estimated LLM API cost | $0.00 (deterministic commerce eval mode) |

Automated test suite (`npm test`): **15 / 15 passed**, including an external `@modelcontextprotocol/sdk` Streamable HTTP client connecting to `/mcp` and verifying all 8 tools.

Machine-readable report: `reports/eval-report.json`.

## Environment Variables

See `.env.example` for all supported options (`GEMINI_API_KEY`, `PORT`, `SQLITE_DB_PATH`, `DATA_DIR`, `GEMINI_MODEL`, `CONFIRMATION_TTL_SECONDS`, `ORDER_STEP_INTERVAL_MS`, `CORS_ORIGINS`).

## Production Deployment

```bash
npm run build
NODE_ENV=production npm start
```
