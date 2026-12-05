import type { IgdbHit } from "./igdb";

export type SemanticSearchRequest = { type: "search"; requestId: number; query: string };

export type SemanticSearchResponse =
  | { type: "ready" }
  | { type: "initialize-error"; message: string }
  | { type: "result"; requestId: number; hits: IgdbHit[]; cosineScores: { game: string; cosine: number }[]; cached?: boolean }
  | { type: "cancelled"; requestId: number }
  | { type: "error"; requestId: number; message: string };
