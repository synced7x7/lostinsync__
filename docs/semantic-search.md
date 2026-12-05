# Semantic Search

This document describes how semantic game search works in the Lost in Sync desktop app, how its offline assets are prepared, and how to maintain and troubleshoot the feature.

## Overview

Semantic search lets someone describe the kind of game they want instead of searching only by title. In the desktop app, type `@ ` followed by a description in either:

- The search field in the **Discover** tab.
- The game title field in **Add Game** in the Library tab.

For example:

```text
@ cozy farming game with crafting and a relaxed pace
```

The app embeds that description with the local `Xenova/bge-small-en-v1.5` model, compares it with precomputed game vectors, and displays up to 15 matches. Query inference and vector ranking run locally in a web worker. The search operation does not send the query to IGDB.

Semantic search is **desktop-only**. The web build substitutes a disabled implementation and does not copy the desktop model or catalog into its output.

## Architecture

```text
Build / asset preparation
  IGDB API ── eligible released games (up to 4,000)
  Hugging Face ── quantized BGE model files
        │
        ├── document text ── local Transformers.js ── normalized game vectors
        └── metadata + little-endian Float32 vectors
                    │
                    ▼
             public/semantic/
             public/models/
                    │
             Vite copies assets to dist/
                    │
             Tauri bundles dist/

Desktop runtime
  @ description ── 400 ms UI debounce ── semantic-search worker
                                           │
                  local BGE query vector ◄─┤
                  bundled catalog/vectors ◄┤
                  cosine + lexical ranking ┤
                                           ▼
                                  up to 15 IGDB game hits
```

### Main files

| File | Responsibility |
|---|---|
| [`scripts/prepare-semantic-assets.mjs`](../scripts/prepare-semantic-assets.mjs) | Gets the eligible IGDB catalog, downloads missing model files, creates normalized catalog embeddings, and writes generated assets. |
| [`src/data/semantic-document.mjs`](../src/data/semantic-document.mjs) | Builds the shared text document used to embed each game. |
| [`src/data/semantic-search.worker.ts`](../src/data/semantic-search.worker.ts) | Loads local model/catalog assets, embeds queries, ranks candidates, and caches recent query results. |
| [`src/data/semantic-search-ranking.ts`](../src/data/semantic-search-ranking.ts) | Computes cosine similarity, lexical overlap, and result filtering/order. |
| [`src/data/semantic-search.ts`](../src/data/semantic-search.ts) | Creates the worker, warms it, and sends search requests from the UI. |
| [`src/data/semantic-search-protocol.ts`](../src/data/semantic-search-protocol.ts) | Defines messages between the UI thread and worker. |
| [`web/src/semantic-search.web.ts`](../web/src/semantic-search.web.ts) | Web-build replacement; semantic search is disabled. |
| [`web/vite.config.ts`](../web/vite.config.ts) | Swaps desktop-only modules and disables copying the root `public/` assets into the web build. |

## Asset preparation and catalog

### Catalog source and selection

The build-time script authenticates with Twitch OAuth using `IGDB_CLIENT_ID` and `IGDB_CLIENT_SECRET`, then requests IGDB games in six pages of up to 500. It selects main games (`game_type = 0`) without a parent version, with a summary, at least 15 total rating votes, and a release date that is not in the future. Results are ordered by `total_rating_count` descending and deduplicated by IGDB ID.

The script requires 4,000 eligible games. If IGDB returns fewer, preparation fails explicitly rather than silently producing a smaller catalog. This broadens the candidate pool beyond the former 500-game limit, but does not guarantee that every niche or user-created title is present.

Catalog metadata includes fields such as title, summary, genres, themes, keywords, player perspectives, platforms, rating, release date, developer, game type, and cover URL. The document embedded for a game is composed in this order:

1. Title.
2. Up to 8 genres.
3. Up to 12 themes.
4. Up to 12 keywords/tags.
5. Up to 4 player perspectives.
6. Up to 8 platforms.
7. Up to 700 characters of summary.

The shared formatter is used by both asset generation and runtime lexical ranking, keeping the indexed representation consistent.

### Embeddings and generated files

The asset generator uses Transformers.js with `Xenova/bge-small-en-v1.5` in quantized (`q8`) mode. Game documents are processed in batches of 16 with mean pooling and normalized vectors. The model's reported embedding dimension is stored in the catalog metadata.

Generated files live under ignored local `public/` paths:

```text
public/
├── models/Xenova/bge-small-en-v1.5/
│   ├── config.json
│   ├── tokenizer.json
│   ├── tokenizer_config.json
│   ├── special_tokens_map.json
│   ├── vocab.txt
│   └── onnx/model_quantized.onnx
└── semantic/
    ├── catalog-games.json
    └── catalog-vectors.bin
```

`catalog-vectors.bin` stores little-endian 32-bit floats. Vector order matches the `games` array in `catalog-games.json`; the metadata also includes the model name and vector dimension. At runtime, the worker verifies the model identifier, metadata, duplicate IDs, and exact vector-file size before using the catalog.

The app's worker sets Transformers.js to use `/models/` and disallows remote model loading. ONNX Runtime WebAssembly files are imported as local Vite assets. The root Vite config emits workers as ES modules so the worker's code-split dynamic imports are valid in production builds. Thus the model and catalog are downloaded/generated during preparation, not during a user's search. If those local assets are missing or invalid, the worker reports an error instead of silently falling back to remote inference.

### Prepare or refresh assets

`pnpm tauri:dev` first runs `pnpm semantic:prepare`, then starts Tauri. Its `beforeDevCommand` (`pnpm dev:desktop`) also invokes preparation before Vite, but reuses the already-generated catalog and model files. This preflight is intentional: the first 4,000-game embedding run can take longer than Tauri's 180-second frontend-server wait, so preparation must finish before that wait begins. Subsequent pre-dev preparation should be quick.

`pnpm tauri:build` runs `pnpm build`, which typechecks, prepares semantic assets, and builds the frontend.

Set credentials in the current PowerShell session; do not put them in source control or paste them into logs:

```powershell
$env:IGDB_CLIENT_ID = "<your IGDB client id>"
$env:IGDB_CLIENT_SECRET = "<your IGDB client secret>"
pnpm tauri:dev
```

An existing catalog with fewer than 4,000 games is regenerated when both credentials are available. To refresh a current 4,000-game catalog, set the refresh flag:

```powershell
$env:REFRESH_SEMANTIC_CATALOG = "1"
pnpm tauri:dev
```

To prepare without launching the desktop app, run `pnpm semantic:prepare`. Preparation needs internet access to obtain IGDB data and any missing model files. Once the files are generated and included in the desktop bundle, semantic query inference uses local files. The generated `public/models/` and `public/semantic/` directories are git-ignored; each developer or build environment must generate or otherwise provide them locally.

## Runtime query flow

1. The desktop app calls `warmSemanticSearch()` during startup. The worker begins loading the catalog/vector files and initializes the local model in parallel.
2. The UI recognizes semantic syntax only when the input begins with `@ ` (at-sign followed by a space). The prefix is removed and surrounding whitespace is trimmed before the worker receives the query.
3. Discover automatically submits a semantic query after 400 ms without typing, provided the search field is open and the query contains at least two characters. Enter or the search button can submit immediately. Add Game also waits 400 ms before searching.
4. The worker embeds the query with the BGE retrieval instruction:

   ```text
   Represent this sentence for searching relevant passages: <query>
   ```

   It uses the same quantized model, mean pooling, and normalization as catalog generation.
5. The worker checks the query vector dimension against the catalog dimension, computes similarities against all bundled games, ranks valid matches, and returns result fields needed by the UI.
6. The UI displays the results. Selecting a game may separately request full details and media from IGDB for the selected title.

### Similarity, lexical signal, and filtering

For each catalog game, ranking calculates:

- **Cosine similarity** between the normalized query and catalog vectors.
- **Lexical overlap**: the fraction of unique query terms found in the candidate's formatted game document. Terms shorter than three characters and common stop words are ignored.
- **Combined ordering score**:

  ```text
  combined = cosine * 0.85 + lexicalOverlap * 0.15
  ```

Filtering is based on cosine similarity, not the combined score:

1. Discard candidates below the **0.48 sanity floor**.
2. Keep at least the closest **6 eligible candidates**, even if they fall outside the relative band.
3. Beyond the first 6, retain candidates within **0.075 cosine** of the best candidate.
4. Sort the remaining results by combined score, using IGDB rating as a tie-breaker.
5. Return at most **15 results**.

The minimum is conditional: it does not fabricate results. If fewer than six games clear the sanity floor, only those games are returned; if none clear it, the result list is empty. The ceiling is also subject to the shared IGDB search result limit.

These are relevance heuristics, not calibrated probabilities. Similarity scores should be compared within a query rather than interpreted as confidence percentages. The development console logs the top cosine scores for uncached queries to aid evaluation.

### Worker caching and request handling

The worker keeps the initialized model and parsed catalog in memory for its lifetime. It also keeps an LRU cache of up to 32 completed query results. Repeated identical queries can return cached hits without another model inference; cached results do not repeat the development score log. If newer requests arrive while a query is processing, stale results are cancelled and only the latest request is returned to the UI.

## Desktop-only behavior and IGDB dependency

The search model, catalog, and query inference are local to the desktop app. The web build uses Vite module replacements and `publicDir: false`; it does not include desktop semantic search or the root public model/catalog assets.

There are still IGDB-related requirements around the surrounding UI:

- Discover itself requires IGDB credentials for its feeds and search screen.
- Add Game's search controls are gated by the current desktop/IGDB settings.
- Selecting a semantic result can fetch its full details/images from IGDB.

Those operations are separate from embedding the semantic query. Semantic search does not call an IGDB candidate endpoint at query time.

## Troubleshooting

| Symptom | Likely cause and action |
|---|---|
| Asset preparation says credentials are missing | Set both `IGDB_CLIENT_ID` and `IGDB_CLIENT_SECRET` in the environment running `pnpm tauri:dev`, `pnpm tauri:build`, or `pnpm semantic:prepare`. |
| Existing 500-game catalog is still used | Confirm the script is the latest version and both credentials are set. Catalogs below 4,000 games are regenerated automatically; set `REFRESH_SEMANTIC_CATALOG=1` to force a refresh of a full-size catalog. |
| IGDB request fails or fewer than 4,000 eligible games are returned | Check connectivity and IGDB credentials/availability. Preparation intentionally fails rather than shipping a partial index. |
| Model download fails | Preparation requires internet access if any required model file is missing. Retry once connectivity is restored. Runtime does not enable remote model downloads as a fallback. |
| Catalog/vector asset is missing or malformed | Run `pnpm semantic:prepare`, then restart the desktop app. Verify both catalog files were generated together. |
| Worker reports vector format/dimension mismatch | Regenerate the catalog vectors with the same model configuration as the bundled runtime, then rebuild the desktop app. |
| Search returns fewer than six results or none | Only candidates at or above the 0.48 sanity floor are eligible; the six-result minimum applies only among those. Inspect the development cosine scores and confirm the current catalog is populated. |
| Semantic syntax appears unavailable in the browser build | This is expected: semantic search is intentionally disabled outside the Tauri desktop app. |

## Tests and checks

Focused ranking and query parsing tests are in [`src/data/semantic-search.test.ts`](../src/data/semantic-search.test.ts). Run:

```powershell
pnpm test -- src/data/semantic-search.test.ts
pnpm typecheck
pnpm exec tsc --noEmit -p web/tsconfig.json
node --check scripts\prepare-semantic-assets.mjs
```

The test suite covers query prefix handling, cosine calculation, lexical tie-breaking, the sanity floor, minimum-result behavior, relative-tail filtering, and the 15-result cap. The build-time asset generator requires IGDB credentials and network access, so its live catalog generation is not part of the unit tests.
