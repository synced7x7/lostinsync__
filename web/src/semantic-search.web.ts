import type { IgdbHit } from "../../src/data/igdb";

export const semanticSearchEnabled = false;

export function semanticQuery(_value: string): null {
  return null;
}

export function cleanSemanticQuery(value: string): string {
  return value.trim();
}

export function warmSemanticSearch(): Promise<void> {
  return Promise.resolve();
}

export async function igdbSemanticSearch(_query: string): Promise<IgdbHit[]> {
  throw new Error("Semantic search is only available in the desktop app.");
}
