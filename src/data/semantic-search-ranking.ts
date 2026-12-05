import { IGDB_SEARCH_MAX_RESULTS, type IgdbHit, type IgdbSemanticCandidate } from "./igdb";
import { candidateText } from "./semantic-document.mjs";

export { candidateText };

const SANITY_FLOOR = 0.48;
const MIN_RESULTS = 6;
const MAX_RESULTS = 15;
const MAX_DROP_FROM_TOP = 0.075;
const SEMANTIC_WEIGHT = 0.85;
const LEXICAL_WEIGHT = 1 - SEMANTIC_WEIGHT;
const QUERY_STOP_WORDS = new Set([
  "about", "after", "and", "are", "for", "from", "game", "games", "has", "have", "into",
  "like", "that", "the", "their", "there", "this", "those", "with", "you", "your", "what",
  "when", "where", "which", "who", "why", "could", "would", "should", "looking", "recommend",
  "want", "find", "play", "playing", "something",
]);

export type SemanticCandidateScore = {
  game: IgdbSemanticCandidate;
  cosine: number;
  score: number;
};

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

function lexicalOverlap(query: string, document: string): number {
  const queryTerms = new Set(
    query.toLowerCase().split(/[^\p{L}\p{N}]+/u)
      .filter((term) => term.length > 2 && !QUERY_STOP_WORDS.has(term)),
  );
  if (!queryTerms.size) return 0;
  const documentTerms = new Set(document.toLowerCase().split(/[^\p{L}\p{N}]+/u));
  let matches = 0;
  for (const term of queryTerms) if (documentTerms.has(term)) matches++;
  return matches / queryTerms.size;
}

export function scoreSemanticCandidates(
  candidates: IgdbSemanticCandidate[],
  queryEmbedding: ArrayLike<number>,
  embeddings: Map<number, Float32Array>,
  queryText = "",
): SemanticCandidateScore[] {
  return candidates.map((game) => {
    const cosine = cosineSimilarity(queryEmbedding, embeddings.get(game.id) ?? []);
    return {
      game,
      cosine,
      score: cosine * SEMANTIC_WEIGHT + lexicalOverlap(queryText, candidateText(game)) * LEXICAL_WEIGHT,
    };
  });
}

export function rankSemanticCandidates(
  candidates: IgdbSemanticCandidate[],
  queryEmbedding: ArrayLike<number>,
  embeddings: Map<number, Float32Array>,
  queryText = "",
): IgdbHit[] {
  return rankScoredSemanticCandidates(scoreSemanticCandidates(candidates, queryEmbedding, embeddings, queryText));
}

export function rankScoredSemanticCandidates(scores: SemanticCandidateScore[]): IgdbHit[] {
  const valid = scores
    .filter(({ cosine }) => cosine >= SANITY_FLOOR)
    .sort((a, b) => b.cosine - a.cosine || b.score - a.score);
  const topScore = valid[0]?.cosine;
  if (topScore === undefined) return [];

  return valid
    .filter((item, index) => index < MIN_RESULTS || topScore - item.cosine <= MAX_DROP_FROM_TOP)
    .sort((a, b) => b.score - a.score || (b.game.rating ?? 0) - (a.game.rating ?? 0))
    .slice(0, Math.min(MAX_RESULTS, IGDB_SEARCH_MAX_RESULTS))
    .map(({ game }) => ({
      id: game.id, name: game.name, releaseTs: game.releaseTs, developer: game.developer,
      cover: game.cover, gameType: game.gameType,
    }));
}
