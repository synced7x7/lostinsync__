import type { IgdbSemanticCandidate } from "./igdb";
import { rankScoredSemanticCandidates, scoreSemanticCandidates } from "./semantic-search-ranking";
import { candidateText } from "./semantic-document.mjs";
import type { SemanticSearchRequest, SemanticSearchResponse } from "./semantic-search-protocol";
import onnxWasmModuleUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";
import onnxWasmBinaryUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";

const MODEL = "Xenova/bge-small-en-v1.5";
const QUERY_INSTRUCTION = "Represent this sentence for searching relevant passages: ";
const VECTOR_ENDPOINT = "/semantic/catalog-vectors.bin";
const CATALOG_ENDPOINT = "/semantic/catalog-games.json";

type Extractor = Awaited<ReturnType<typeof createExtractor>>;
type BundledCatalog = { games: IgdbSemanticCandidate[]; vectors: Map<number, Float32Array>; dimensions: number };
type PendingSearch = SemanticSearchRequest;

let extractorPromise: Promise<Extractor> | undefined;
let catalogPromise: Promise<BundledCatalog> | undefined;
let latestRequestId = 0;
let pendingSearch: PendingSearch | undefined;
let processing = false;
const searchCache = new Map<string, { hits: Awaited<ReturnType<typeof rankScoredSemanticCandidates>>; cosineScores: { game: string; cosine: number }[] }>();
const maxCachedSearches = 32;

function send(response: SemanticSearchResponse) {
  self.postMessage(response);
}

function createExtractor() {
  return import("@huggingface/transformers").then(({ env, pipeline }) => {
    const wasm = env.backends.onnx.wasm;
    if (!wasm) throw new Error("ONNX Runtime WebAssembly backend is unavailable.");
    env.localModelPath = new URL("/models/", self.location.href).href;
    env.allowLocalModels = true;
    env.allowRemoteModels = false;
    wasm.wasmPaths = { mjs: onnxWasmModuleUrl, wasm: onnxWasmBinaryUrl };
    return pipeline("feature-extraction", MODEL, { dtype: "q8" });
  });
}

function getExtractor(): Promise<Extractor> {
  if (!extractorPromise) {
    const pending = createExtractor();
    extractorPromise = pending;
    void pending.catch(() => {
      if (extractorPromise === pending) extractorPromise = undefined;
    });
  }
  return extractorPromise;
}

function isCandidate(value: unknown): value is IgdbSemanticCandidate {
  if (!value || typeof value !== "object") return false;
  const game = value as Record<string, unknown>;
  return Number.isSafeInteger(game.id)
    && typeof game.name === "string"
    && ["genres", "themes", "keywords", "playerPerspectives", "platforms"].every((key) => Array.isArray(game[key]));
}

function loadCatalog(): Promise<BundledCatalog> {
  if (!catalogPromise) {
    const pending = (async () => {
      const base = self.location.origin;
      const [metadataResponse, vectorsResponse] = await Promise.all([
        fetch(new URL(CATALOG_ENDPOINT, base)),
        fetch(new URL(VECTOR_ENDPOINT, base)),
      ]);
      if (!metadataResponse.ok) throw new Error(`Bundled semantic catalog is missing (HTTP ${metadataResponse.status}). Rebuild the desktop assets.`);
      if (!vectorsResponse.ok) throw new Error(`Bundled semantic vectors are missing (HTTP ${vectorsResponse.status}). Rebuild the desktop assets.`);

      const metadata = await metadataResponse.json() as { model?: unknown; dimensions?: unknown; games?: unknown };
      if (metadata.model !== MODEL || !Number.isSafeInteger(metadata.dimensions) || (metadata.dimensions as number) < 1) {
        throw new Error("The bundled semantic catalog has an unsupported model or vector format.");
      }
      if (!Array.isArray(metadata.games) || metadata.games.length === 0 || !metadata.games.every(isCandidate)) {
        throw new Error("The bundled semantic catalog contains invalid game metadata.");
      }

      const games = metadata.games;
      const dimensions = metadata.dimensions as number;
      const binary = await vectorsResponse.arrayBuffer();
      const expectedBytes = games.length * dimensions * Float32Array.BYTES_PER_ELEMENT;
      if (binary.byteLength !== expectedBytes) throw new Error("The bundled semantic vectors do not match the catalog metadata.");

      const data = new DataView(binary);
      const vectors = new Map<number, Float32Array>();
      for (let gameIndex = 0; gameIndex < games.length; gameIndex++) {
        const game = games[gameIndex];
        if (vectors.has(game.id)) throw new Error("The bundled semantic catalog contains duplicate game IDs.");
        const vector = new Float32Array(dimensions);
        const start = gameIndex * dimensions * Float32Array.BYTES_PER_ELEMENT;
        for (let index = 0; index < dimensions; index++) {
          vector[index] = data.getFloat32(start + index * Float32Array.BYTES_PER_ELEMENT, true);
        }
        vectors.set(game.id, vector);
      }
      return { games, vectors, dimensions };
    })();
    catalogPromise = pending;
    void pending.catch(() => {
      if (catalogPromise === pending) catalogPromise = undefined;
    });
  }
  return catalogPromise;
}

async function embedQuery(query: string) {
  const extractor = await getExtractor();
  const output = await extractor([`${QUERY_INSTRUCTION}${query}`], { pooling: "mean", normalize: true });
  const [vector] = output.tolist();
  if (!vector?.length) throw new Error("The local semantic model returned an empty query vector.");
  return Float32Array.from(vector);
}

async function initialize() {
  await Promise.all([loadCatalog(), getExtractor()]);
}

function errorMessage(reason: unknown) {
  return reason instanceof Error ? reason.message : String(reason);
}

async function processSearch(request: PendingSearch) {
  const cached = searchCache.get(request.query);
  if (cached) {
    if (request.requestId !== latestRequestId) {
      send({ type: "cancelled", requestId: request.requestId });
      return;
    }
    searchCache.delete(request.query);
    searchCache.set(request.query, cached);
    send({ type: "result", requestId: request.requestId, ...cached, cached: true });
    return;
  }

  const [catalog, queryVector] = await Promise.all([loadCatalog(), embedQuery(request.query)]);
  if (queryVector.length !== catalog.dimensions) {
    throw new Error("The local model does not match the bundled semantic vectors. Rebuild the desktop assets.");
  }
  const scores = scoreSemanticCandidates(catalog.games, queryVector, catalog.vectors, request.query);
  const hits = rankScoredSemanticCandidates(scores);
  const cosineScores = [...scores]
    .sort((a, b) => b.cosine - a.cosine)
    .slice(0, 20)
    .map(({ game, cosine }) => ({ game: game.name, cosine: Number(cosine.toFixed(3)) }));
  searchCache.set(request.query, { hits, cosineScores });
  if (searchCache.size > maxCachedSearches) {
    const oldestQuery = searchCache.keys().next().value;
    if (oldestQuery !== undefined) searchCache.delete(oldestQuery);
  }
  if (request.requestId !== latestRequestId) {
    send({ type: "cancelled", requestId: request.requestId });
    return;
  }
  send({ type: "result", requestId: request.requestId, hits, cosineScores });
}

async function processQueue() {
  if (processing) return;
  processing = true;
  try {
    while (pendingSearch) {
      const request = pendingSearch;
      pendingSearch = undefined;
      try {
        await processSearch(request);
      } catch (reason) {
        send({ type: "error", requestId: request.requestId, message: errorMessage(reason) });
      }
    }
  } finally {
    processing = false;
    if (pendingSearch) void processQueue();
  }
}

self.addEventListener("message", (event) => {
  const message = (event as MessageEvent<{ type?: string; requestId?: number; query?: string }>).data;
  if (message?.type === "initialize") {
    void initialize().then(
      () => send({ type: "ready" }),
      (reason) => send({ type: "initialize-error", message: errorMessage(reason) }),
    );
    return;
  }
  if (message?.type !== "search" || typeof message.requestId !== "number" || !Number.isSafeInteger(message.requestId) || typeof message.query !== "string") return;
  if (pendingSearch) send({ type: "cancelled", requestId: pendingSearch.requestId });
  latestRequestId = message.requestId;
  pendingSearch = { type: "search", requestId: message.requestId, query: message.query };
  void processQueue();
});
