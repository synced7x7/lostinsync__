import { IGDB_SEARCH_MAX_RESULTS, type IgdbCreds, type IgdbHit, type IgdbSemanticCandidate } from "./igdb";
import { igdbSearch, igdbSemanticCandidatesCached } from "./igdb";
import onnxWasmModuleUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";
import onnxWasmBinaryUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";

const MODEL = "Xenova/all-MiniLM-L6-v2";
const BATCH_SIZE = 8;

export type SemanticModelProgress = {
  phase: "download" | "indexing";
  percent: number | null;
  file?: string;
  completed?: number;
  total?: number;
};
type ProgressListener = (progress: SemanticModelProgress | null) => void;

type Extractor = Awaited<ReturnType<typeof createExtractor>>;
let extractorPromise: Promise<Extractor> | undefined;
const candidateEmbeddings = new Map<number, Float32Array>();
const progressListeners = new Set<ProgressListener>();
let indexingPromise: Promise<void> | undefined;

function publishModelProgress(progress: SemanticModelProgress | null) {
  for (const listener of progressListeners) listener(progress);
}

function cacheCandidateEmbedding(id: number, embedding: Float32Array) {
  candidateEmbeddings.delete(id);
  candidateEmbeddings.set(id, embedding);
  if (candidateEmbeddings.size > 600) candidateEmbeddings.delete(candidateEmbeddings.keys().next().value as number);
}

async function createExtractor() {
  const { env, pipeline } = await import("@huggingface/transformers");
  const wasm = env.backends.onnx.wasm;
  if (!wasm) throw new Error("ONNX Runtime WebAssembly backend is unavailable.");
  wasm.wasmPaths = { mjs: onnxWasmModuleUrl, wasm: onnxWasmBinaryUrl };
  return pipeline("feature-extraction", MODEL, {
    dtype: "q8",
    progress_callback: (progress) => {
      if (progress.status === "download") publishModelProgress({ phase: "download", percent: null, file: progress.file });
      else if (progress.status === "progress_total") publishModelProgress({ phase: "download", percent: progress.progress });
      else if (progress.status === "progress") publishModelProgress({ phase: "download", percent: progress.progress, file: progress.file });
      else if (progress.status === "ready") publishModelProgress(null);
    },
  });
}

async function getExtractor(onModelProgress?: ProgressListener) {
  if (onModelProgress) progressListeners.add(onModelProgress);
  if (!extractorPromise) {
    const pending = createExtractor();
    extractorPromise = pending;
    void pending.catch(() => {
      if (extractorPromise === pending) extractorPromise = undefined;
    });
  }
  try {
    return await extractorPromise;
  } finally {
    if (onModelProgress) progressListeners.delete(onModelProgress);
  }
}

async function embed(texts: string[], onModelProgress?: ProgressListener): Promise<Float32Array[]> {
  const extractor = await getExtractor(onModelProgress);
  const output = await extractor(texts, { pooling: "mean", normalize: true });
  return output.tolist().map((row) => Float32Array.from(row as number[]));
}

function candidateText(game: IgdbSemanticCandidate) {
  return [
    game.name,
    game.genres.join(", "),
    game.themes.join(", "),
    game.playerPerspectives.join(", "),
    game.summary?.slice(0, 360),
    game.storyline?.slice(0, 240),
    game.platforms.join(", "),
    game.developer,
  ].filter(Boolean).join(". ").slice(0, 900);
}

async function cacheCandidateEmbeddings(games: IgdbSemanticCandidate[], onModelProgress?: ProgressListener) {
  while (indexingPromise) await indexingPromise;
  const pending = (async () => {
    let completed = games.filter((game) => candidateEmbeddings.has(game.id)).length;
    const missing = games.filter((game) => !candidateEmbeddings.has(game.id));
    if (!missing.length) return;
    onModelProgress?.({ phase: "indexing", percent: Math.round(completed / games.length * 100), completed, total: games.length });
    for (let start = 0; start < missing.length; start += BATCH_SIZE) {
      const batch = missing.slice(start, start + BATCH_SIZE);
      const vectors = await embed(batch.map(candidateText), onModelProgress);
      batch.forEach((game, index) => cacheCandidateEmbedding(game.id, vectors[index]));
      completed += batch.length;
      onModelProgress?.({ phase: "indexing", percent: Math.round(completed / games.length * 100), completed, total: games.length });
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  })();
  indexingPromise = pending;
  try {
    await pending;
  } finally {
    if (indexingPromise === pending) indexingPromise = undefined;
  }
}

export function semanticQuery(value: string): string | null {
  return value.startsWith("@ ") ? value.slice(2).trim() : null;
}

export function cosineSimilarity(left: ArrayLike<number>, right: ArrayLike<number>): number {
  const length = Math.min(left.length, right.length);
  if (!length) return 0;
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let i = 0; i < length; i++) {
    dot += left[i] * right[i];
    leftNorm += left[i] * left[i];
    rightNorm += right[i] * right[i];
  }
  const denominator = Math.sqrt(leftNorm * rightNorm);
  return denominator ? dot / denominator : 0;
}

export function rankSemanticCandidates(
  candidates: IgdbSemanticCandidate[],
  queryEmbedding: ArrayLike<number>,
  embeddings: Map<number, Float32Array>,
): IgdbHit[] {
  return candidates
    .map((game, order) => ({ game, order, score: cosineSimilarity(queryEmbedding, embeddings.get(game.id) ?? []) }))
    .sort((a, b) => b.score - a.score || (b.game.rating ?? 0) - (a.game.rating ?? 0) || a.order - b.order)
    .slice(0, IGDB_SEARCH_MAX_RESULTS)
    .map(({ game }) => ({
      id: game.id, name: game.name, releaseTs: game.releaseTs, developer: game.developer,
      cover: game.cover, gameType: game.gameType,
    }));
}

export async function igdbSemanticSearch(
  query: string,
  credentials: IgdbCreds,
  onModelProgress?: ProgressListener,
): Promise<IgdbHit[]> {
  const cleanQuery = query.trim();
  if (cleanQuery.length < 2) return [];

  const [catalog, titleMatches] = await Promise.all([
    igdbSemanticCandidatesCached(credentials),
    igdbSearch(cleanQuery, credentials),
  ]);
  const candidates = new Map(catalog.map((game) => [game.id, game]));
  for (const hit of titleMatches) {
    if (!candidates.has(hit.id)) {
      candidates.set(hit.id, {
        ...hit, genres: [], themes: [], playerPerspectives: [], platforms: [],
      });
    }
  }

  const games = [...candidates.values()];
  const [queryEmbedding] = await embed([cleanQuery], onModelProgress);
  await cacheCandidateEmbeddings(games, onModelProgress);
  return rankSemanticCandidates(games, queryEmbedding, candidateEmbeddings);
}
