import { describe, expect, it } from "vitest";
import type { IgdbSemanticCandidate } from "./igdb";
import { cosineSimilarity, rankSemanticCandidates, semanticQuery } from "./semantic-search";

const candidate = (id: number, rating?: number): IgdbSemanticCandidate => ({
  id, name: `Game ${id}`, genres: [], themes: [], playerPerspectives: [], platforms: [], rating,
});

describe("semanticQuery", () => {
  it("recognizes the @-space prefix and leaves ordinary searches alone", () => {
    expect(semanticQuery("@ cozy exploration")).toBe("cozy exploration");
    expect(semanticQuery("@   ")).toBe("");
    expect(semanticQuery("@cozy")).toBeNull();
    expect(semanticQuery("cozy")).toBeNull();
  });
});

describe("semantic result ranking", () => {
  it("ranks by vector similarity and uses rating only to break ties", () => {
    const games = [candidate(1, 100), candidate(2, 60), candidate(3, 80)];
    const vectors = new Map([
      [1, new Float32Array([0, 1])],
      [2, new Float32Array([1, 0])],
      [3, new Float32Array([1, 0])],
    ]);

    expect(rankSemanticCandidates(games, [1, 0], vectors).map((game) => game.id)).toEqual([3, 2, 1]);
  });

  it("returns zero similarity for empty or zero vectors", () => {
    expect(cosineSimilarity([], [1])).toBe(0);
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
    expect(cosineSimilarity([1, 0], [1, 0])).toBe(1);
  });

  it("caps semantic results at twenty", () => {
    const games = Array.from({ length: 25 }, (_, id) => candidate(id + 1));
    const vectors = new Map(games.map((game) => [game.id, new Float32Array([1, 0])]));

    expect(rankSemanticCandidates(games, [1, 0], vectors)).toHaveLength(20);
  });
});
