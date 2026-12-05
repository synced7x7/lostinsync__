import type { IgdbHit } from "./igdb";
import type { SemanticSearchResponse } from "./semantic-search-protocol";

export { cosineSimilarity, rankSemanticCandidates, scoreSemanticCandidates } from "./semantic-search-ranking";
export const semanticSearchEnabled = true;

type PendingSearch = {
  resolve: (hits: IgdbHit[]) => void;
  reject: (error: Error) => void;
};

let worker: Worker | undefined;
let nextRequestId = 0;
let initialization: { resolve: () => void; reject: (error: Error) => void } | undefined;
let initializationPromise: Promise<void> | undefined;
const pendingSearches = new Map<number, PendingSearch>();

function finishSearch(requestId: number, hits?: IgdbHit[], error?: Error) {
  const pending = pendingSearches.get(requestId);
  if (!pending) return;
  pendingSearches.delete(requestId);
  if (error) pending.reject(error);
  else pending.resolve(hits ?? []);
}

function getWorker(): Worker {
  if (worker) return worker;
  const instance = new Worker(new URL("./semantic-search.worker.ts", import.meta.url), { type: "module" });
  instance.onmessage = (event: MessageEvent<SemanticSearchResponse>) => {
    const message = event.data;
    if (message.type === "ready") {
      initialization?.resolve();
      initialization = undefined;
    } else if (message.type === "initialize-error") {
      initialization?.reject(new Error(message.message));
      initialization = undefined;
      initializationPromise = undefined;
    } else if (message.type === "result") {
      if (import.meta.env.DEV && !message.cached) console.debug("Semantic-search cosine scores", message.cosineScores);
      finishSearch(message.requestId, message.hits);
    } else if (message.type === "cancelled") {
      finishSearch(message.requestId, []);
    } else {
      finishSearch(message.requestId, undefined, new Error(message.message));
    }
  };
  instance.onerror = (event) => {
    const error = new Error(event.message || "The semantic search worker failed.");
    for (const requestId of pendingSearches.keys()) finishSearch(requestId, undefined, error);
    initialization?.reject(error);
    initialization = undefined;
    initializationPromise = undefined;
    instance.terminate();
    if (worker === instance) worker = undefined;
  };
  worker = instance;
  return instance;
}

export function semanticQuery(value: string): string | null {
  return value.startsWith("@ ") ? value.slice(2).trim() : null;
}

export function cleanSemanticQuery(value: string): string {
  return value.trim().replace(/^@\s*/, "").trim();
}

export function warmSemanticSearch(): Promise<void> {
  if (initializationPromise) return initializationPromise;
  const instance = getWorker();
  initializationPromise = new Promise<void>((resolve, reject) => {
    initialization = { resolve, reject };
    instance.postMessage({ type: "initialize" });
  });
  return initializationPromise;
}

export async function igdbSemanticSearch(query: string): Promise<IgdbHit[]> {
  const cleanQuery = cleanSemanticQuery(query);
  if (cleanQuery.length < 2) return [];

  const requestId = ++nextRequestId;
  return new Promise<IgdbHit[]>((resolve, reject) => {
    pendingSearches.set(requestId, { resolve, reject });
    getWorker().postMessage({ type: "search", requestId, query: cleanQuery });
  });
}
