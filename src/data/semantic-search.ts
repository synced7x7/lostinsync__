import type { IgdbCreds, IgdbHit, IgdbSemanticCandidate } from "./igdb";
import { igdbSearch, igdbSemanticCandidatesCached } from "./igdb";

const MODEL = "Xenova/all-MiniLM-L6-v2";
const BATCH_SIZE = 24;
const MAX_RESULTS = 8;

type Extractor = Awaited<ReturnType<typeof createExtractor>>;
let extractorPromise: Promise<Extractor> | undefined;
const candidateEmbeddings = new Map<number, Float32Array>();
const candidateEmbeddingPromises = new Map<number, Promise<Float32Array>>();

function cacheCandidateEmbedding(id: number, embedding: Float32Array) {
  candidateEmbeddings.delete(id);
  candidateEmbeddings.set(id, embedding);
  if (candidateEmbeddings.size > 600) candidateEmbeddings.delete(candidateEmbeddings.keys().next().value as number);
}

async function createExtractor() {
  const { pipeline } = await import("@huggingface/transformers");
  return pipeline("feature-extraction", MODEL, { dtype: "q8" });
}

async function getExtractor() {
  if (!extractorPromise) {
    const pending = createExtractor();
    extractorPromise = pending;
    void pending.catch(() => {
      if (extractorPromise === pending) extractorPromise = undefined;
    });
  }
  return extractorPromise;
}

async function embed(texts: string[]): Promise<Float32Array[]> {
  const extractor = await getExtractor();
  const output = await extractor(texts, { pooling: "mean", normalize: true });
  return output.tolist().map((row) => Float32Array.from(row as number[]));
}

function candidateText(game: IgdbSemanticCandidate) {
  return [
    game.name,
    game.genres.join(", "),
    game.themes.join(", "),
    game.playerPerspectives.join(", "),
    game.summary,
    game.storyline,
    game.platforms.join(", "),
    game.developer,
  ].filter(Boolean).join(". ").slice(0, 1800);
}

async function cacheCandidateEmbeddings(games: IgdbSemanticCandidate[]) {
  const missing = games.filter((game) => !candidateEmbeddings.has(game.id) && !candidateEmbeddingPromises.has(game.id));
  for (let start = 0; start < missing.length; start += BATCH_SIZE) {
    const batch = missing.slice(start, start + BATCH_SIZE);
    const pending = embed(batch.map(candidateText));
    batch.forEach((game, index) => {
      const vector = pending.then((vectors) => vectors[index]);
      candidateEmbeddingPromises.set(game.id, vector);
      void vector.then(
        (embedding) => {
          cacheCandidateEmbedding(game.id, embedding);
          if (candidateEmbeddingPromises.get(game.id) === vector) candidateEmbeddingPromises.delete(game.id);
        },
        () => { if (candidateEmbeddingPromises.get(game.id) === vector) candidateEmbeddingPromises.delete(game.id); },
      );
    });
  }
  await Promise.all(games.map(async (game) => {
    if (candidateEmbeddings.has(game.id)) return;
    const vector = await candidateEmbeddingPromises.get(game.id);
    if (vector) cacheCandidateEmbedding(game.id, vector);
  }));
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
    .slice(0, MAX_RESULTS)
    .map(({ game }) => ({
      id: game.id, name: game.name, releaseTs: game.releaseTs, developer: game.developer,
      cover: game.cover, gameType: game.gameType,
    }));
}

export async function igdbSemanticSearch(query: string, credentials: IgdbCreds): Promise<IgdbHit[]> {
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
  await cacheCandidateEmbeddings(games);

  const [queryEmbedding] = await embed([cleanQuery]);
  return rankSemanticCandidates(games, queryEmbedding, candidateEmbeddings);
}
