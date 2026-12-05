import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { candidateText } from "../src/data/semantic-document.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = path.join(root, "public");
const modelDir = path.join(publicDir, "models");
const model = "Xenova/bge-small-en-v1.5";
const modelFiles = [
  "config.json",
  "special_tokens_map.json",
  "tokenizer.json",
  "tokenizer_config.json",
  "vocab.txt",
  "onnx/model_quantized.onnx",
];
const catalogDir = path.join(publicDir, "semantic");
const catalogPath = path.join(catalogDir, "catalog-games.json");
const vectorsPath = path.join(catalogDir, "catalog-vectors.bin");
const catalogSize = 4000;
const igdbPageSize = 500;
const batchSize = 16;

async function fileExists(filePath, minimumSize = 1) {
  try {
    return (await stat(filePath)).size >= minimumSize;
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

async function downloadModelFiles() {
  for (const file of modelFiles) {
    const destination = path.join(modelDir, model, file);
    const minimumSize = file.endsWith(".onnx") ? 10_000_000 : 32;
    if (await fileExists(destination, minimumSize)) continue;

    await mkdir(path.dirname(destination), { recursive: true });
    const url = `https://huggingface.co/${model}/resolve/main/${file}`;
    console.log(`Downloading local model asset: ${file}`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Model asset download failed (${response.status}): ${file}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    const temporaryPath = `${destination}.tmp`;
    await writeFile(temporaryPath, bytes);
    await rename(temporaryPath, destination);
  }
}

function names(value) {
  return Array.isArray(value) ? value.map((item) => item?.name).filter((name) => typeof name === "string") : [];
}

function developerOf(game) {
  const companies = Array.isArray(game.involved_companies) ? game.involved_companies : [];
  return (companies.find((item) => item?.developer === true) ?? companies[0])?.company?.name;
}

function mapCandidate(game) {
  const coverId = game.cover?.image_id;
  return {
    id: game.id,
    name: game.name ?? "",
    releaseTs: game.first_release_date,
    developer: developerOf(game),
    cover: typeof coverId === "string" ? `https://images.igdb.com/igdb/image/upload/t_cover_small/${coverId}.jpg` : undefined,
    gameType: game.game_type?.type,
    summary: game.summary,
    genres: names(game.genres),
    themes: names(game.themes),
    keywords: names(game.keywords),
    playerPerspectives: names(game.player_perspectives),
    platforms: names(game.platforms),
    rating: typeof game.total_rating === "number" ? game.total_rating : undefined,
    ratingCount: game.total_rating_count,
  };
}

async function fetchCatalog() {
  const clientId = process.env.IGDB_CLIENT_ID;
  const clientSecret = process.env.IGDB_CLIENT_SECRET;
  const cachedCatalog = await fileExists(catalogPath) && await fileExists(vectorsPath);
  if (cachedCatalog && process.env.REFRESH_SEMANTIC_CATALOG !== "1") {
    const metadata = JSON.parse(await readFile(catalogPath, "utf8"));
    if (Array.isArray(metadata.games) && metadata.games.length >= catalogSize) return null;
  }
  if (!clientId || !clientSecret) {
    throw new Error(`Set IGDB_CLIENT_ID and IGDB_CLIENT_SECRET to generate the ${catalogSize}-game bundled semantic catalog.`);
  }

  const tokenResponse = await fetch("https://id.twitch.tv/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: "client_credentials" }),
  });
  if (!tokenResponse.ok) throw new Error(`IGDB build authentication failed (HTTP ${tokenResponse.status}).`);
  const token = (await tokenResponse.json()).access_token;
  if (typeof token !== "string" || !token) throw new Error("IGDB build authentication returned no access token.");

  const now = Math.floor(Date.now() / 1000);
  const games = [];
  const seenIds = new Set();
  for (let offset = 0; offset < catalogSize; offset += igdbPageSize) {
    const query = [
      "fields name,summary,first_release_date,game_type.type,genres.name,themes.name,keywords.name,player_perspectives.name,platforms.name,total_rating,total_rating_count,cover.image_id,involved_companies.developer,involved_companies.company.name;",
      `where version_parent = null & game_type = 0 & summary != null & total_rating_count >= 15 & first_release_date != null & first_release_date <= ${now};`,
      "sort total_rating_count desc;",
      `limit ${igdbPageSize};`,
      `offset ${offset};`,
    ].join(" ");
    const response = await fetch("https://api.igdb.com/v4/games", {
      method: "POST",
      headers: { "Client-ID": clientId, Authorization: `Bearer ${token}`, "Content-Type": "text/plain" },
      body: query,
    });
    if (!response.ok) throw new Error(`IGDB catalog request failed at offset ${offset} (HTTP ${response.status}).`);
    const rows = await response.json();
    const page = Array.isArray(rows)
      ? rows.filter((game) => Number.isInteger(game?.id) && typeof game?.name === "string" && typeof game?.summary === "string")
      : [];
    for (const game of page) {
      if (seenIds.has(game.id)) continue;
      seenIds.add(game.id);
      games.push(mapCandidate(game));
    }
    console.log(`Fetched semantic catalog games: ${games.length}/${catalogSize}`);
    if (page.length < igdbPageSize) break;
  }
  if (!games.length) throw new Error("IGDB returned no eligible games for the bundled semantic catalog.");
  if (games.length < catalogSize) {
    throw new Error(`IGDB returned only ${games.length} eligible games; ${catalogSize} are required for the bundled semantic catalog.`);
  }
  return games;
}

async function buildCatalog(games) {
  const { env, pipeline } = await import("@huggingface/transformers");
  env.localModelPath = `${modelDir}${path.sep}`;
  env.allowLocalModels = true;
  env.allowRemoteModels = false;
  const extractor = await pipeline("feature-extraction", model, { dtype: "q8" });
  const vectors = [];
  let dimensions = 0;

  for (let start = 0; start < games.length; start += batchSize) {
    const batch = games.slice(start, start + batchSize);
    const output = await extractor(batch.map(candidateText), { pooling: "mean", normalize: true });
    const rows = output.tolist();
    if (rows.length !== batch.length || !rows.length) throw new Error("The local model returned an invalid embedding batch.");
    if (!dimensions) dimensions = rows[0].length;
    if (rows.some((row) => row.length !== dimensions)) throw new Error("The local model returned inconsistent embedding dimensions.");
    vectors.push(...rows);
    console.log(`Precomputed semantic vectors: ${Math.min(start + batch.length, games.length)}/${games.length}`);
  }

  const binary = Buffer.alloc(games.length * dimensions * Float32Array.BYTES_PER_ELEMENT);
  let offset = 0;
  for (const vector of vectors) {
    for (const value of vector) {
      binary.writeFloatLE(value, offset);
      offset += Float32Array.BYTES_PER_ELEMENT;
    }
  }

  await mkdir(catalogDir, { recursive: true });
  const metadata = JSON.stringify({ model, dimensions, games }, null, 2);
  const metadataTemp = `${catalogPath}.tmp`;
  const vectorsTemp = `${vectorsPath}.tmp`;
  await writeFile(vectorsTemp, binary);
  await writeFile(metadataTemp, metadata);
  await rename(vectorsTemp, vectorsPath);
  await rename(metadataTemp, catalogPath);
}

async function main() {
  const clientId = process.env.IGDB_CLIENT_ID;
  const clientSecret = process.env.IGDB_CLIENT_SECRET;
  if (Boolean(clientId) !== Boolean(clientSecret)) {
    throw new Error("Set both IGDB_CLIENT_ID and IGDB_CLIENT_SECRET, or unset both to reuse the existing bundled catalog.");
  }
  const games = await fetchCatalog();
  await downloadModelFiles();
  if (games) {
    await buildCatalog(games);
    console.log(`Prepared offline semantic assets for ${games.length} IGDB games.`);
  } else {
    console.log("Using the existing offline semantic catalog.");
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
