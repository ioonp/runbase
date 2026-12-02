# mova

Stays for people who move.

Describe a trip in a sentence ("Lisbon half marathon weekend, 2 nights, near the start, quiet room") and mova answers with three real hotels, each checked against your needs, with live prices and rooms from LiteAPI.

Live: https://runbase-flame.vercel.app · Evals: https://runbase-flame.vercel.app/evals

## How it works

- **Language at the edges, code in the middle.** An LLM turns the conversation into a structured intent (`lib/intent.ts`). Ranking, need checks and budget filtering are deterministic code (`lib/chat.ts`, `lib/checks.ts`).
- **Prices, availability and photos come only from LiteAPI** (`/hotels/rates`, `/data/hotel`), never from a model.
- **Hotel profiles** (early breakfast, quiet, sauna/pool, …) are extracted offline from descriptions and reviews; every claim must quote the source text verbatim or it is dropped (`lib/enrich.ts`).
- **One LLM entry point**, `complete()` in `lib/llm.ts`. Provider is chosen by `LLM_PROVIDER` (`anthropic` | `nebius`).

## Setup

```bash
cp .env.example .env.local   # fill in LITEAPI_KEY and ANTHROPIC_API_KEY or NEBIUS_API_KEY
npm install
npm run dev
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run smoke` | Lists Nebius models (if keyed), one `complete()` call, one LiteAPI call |
| `npm run prep` | Fetches ~40 Lisbon/Cascais hotels with details and reviews → `data/hotels.json` |
| `npm run enrich` | Builds hotel profiles → `data/profiles.<provider>-<model>.json` |
| `npm run eval:gold` | Drafts gold labels for the 30-hotel eval set (human review expected) |
| `npm run eval -- --config all` | Scores every config and updates `data/evals.json` (shown at `/evals`) |

## Data

`data/loops.json` and `data/places.json` are curated demo data (running spots, race-start access points) with approximate coordinates.
