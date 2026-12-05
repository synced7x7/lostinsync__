import { describe, expect, it } from "vitest";
import type { IgdbSemanticCandidate } from "./igdb";
import {
  cleanSemanticQuery, cosineSimilarity, rankSemanticCandidates, semanticQuery,
} from "./semantic-search";

const candidate = (id: number, rating?: number, fields: Partial<IgdbSemanticCandidate> = {}): IgdbSemanticCandidate => ({
  ...fields,
  id: fields.id ?? id,
  name: fields.name ?? `Game ${id}`,
  genres: fields.genres ?? [],
  themes: fields.themes ?? [],
  keywords: fields.keywords ?? [],
  playerPerspectives: fields.playerPerspectives ?? [],
  platforms: fields.platforms ?? [],
  rating: fields.rating ?? rating,
});

describe("semanticQuery", () => {
  it("recognizes the @-space prefix and leaves ordinary searches alone", () => {
    expect(semanticQuery("@ cozy exploration")).toBe("cozy exploration");
    expect(semanticQuery("@   ")).toBe("");
    expect(semanticQuery("@cozy")).toBeNull();
    expect(semanticQuery("cozy")).toBeNull();
    expect(cleanSemanticQuery("  @  cozy exploration  ")).toBe("cozy exploration");
  });
});

describe("semantic result ranking", () => {
  it("ranks by vector similarity, uses rating for ties, and filters weak matches", () => {
    const games = [candidate(1, 100), candidate(2, 60), candidate(3, 80)];
    const vectors = new Map([
      [1, new Float32Array([0, 1])],
      [2, new Float32Array([1, 0])],
      [3, new Float32Array([1, 0])],
    ]);

    expect(rankSemanticCandidates(games, [1, 0], vectors).map((game) => game.id)).toEqual([3, 2]);
  });

  it("uses query terms to distinguish candidates with equal embedding similarity", () => {
    const games = [
      candidate(1, undefined, { name: "Seaside", summary: "A cozy seaside exploration adventure." }),
      candidate(2, undefined, { name: "Arena", summary: "A competitive tactical shooter." }),
    ];
    const vectors = new Map(games.map((game) => [game.id, new Float32Array([1, 0])]));

    expect(rankSemanticCandidates(games, [1, 0], vectors, "cozy seaside exploration").map((game) => game.id))
      .toEqual([1, 2]);
  });

  it("keeps the minimum results and uses a softer relative cutoff for the tail", () => {
    const scores = [0.577, 0.564, 0.549, 0.518];
    const games = scores.map((_, index) => candidate(index + 1));
    const vectors = new Map(games.map((game, index) => [
      game.id,
      new Float32Array([scores[index], Math.sqrt(1 - scores[index] ** 2)]),
    ]));

    expect(rankSemanticCandidates(games, [1, 0], vectors).map((game) => game.id)).toEqual([1, 2, 3, 4]);
  });

  it("keeps six relevant candidates when the top score is below the old cutoff", () => {
    const scores = [0.523, 0.499, 0.49, 0.48, 0.47, 0.461, 0.459];
    const games = scores.map((_, index) => candidate(index + 1));
    const vectors = new Map(games.map((game, index) => [
      game.id,
      new Float32Array([scores[index], Math.sqrt(1 - scores[index] ** 2)]),
    ]));

    expect(rankSemanticCandidates(games, [1, 0], vectors).map((game) => game.id)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("returns no results when every candidate is below the sanity floor", () => {
    const game = candidate(1);
    const vectors = new Map([[game.id, new Float32Array([0.459, Math.sqrt(1 - 0.459 ** 2)])]]);

    expect(rankSemanticCandidates([game], [1, 0], vectors)).toEqual([]);
  });

  it("filters candidates below the minimum cosine similarity", () => {
    const game = candidate(1);
    const vectors = new Map([[game.id, new Float32Array([0, 1])]]);

    expect(rankSemanticCandidates([game], [1, 0], vectors)).toEqual([]);
  });

  it("returns zero similarity for empty or zero vectors", () => {
    expect(cosineSimilarity([], [1])).toBe(0);
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
    expect(cosineSimilarity([1, 0], [1, 0])).toBe(1);
  });

  it("caps semantic results at fifteen", () => {
    const games = Array.from({ length: 25 }, (_, id) => candidate(id + 1));
    const vectors = new Map(games.map((game) => [game.id, new Float32Array([1, 0])]));

    expect(rankSemanticCandidates(games, [1, 0], vectors)).toHaveLength(15);
  });
});
