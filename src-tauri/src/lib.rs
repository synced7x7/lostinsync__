#![allow(dead_code)]

use rusqlite::{ Connection, OptionalExtension, params };
use serde::Serialize;
use std::sync::Mutex;
use std::time::{ Duration, Instant };
use tauri::{ Emitter, Manager };
use serde_json::{ json, Value };
use std::collections::{ HashMap, HashSet };
use std::hash::{ Hash, Hasher };
use base64::{ engine::general_purpose::STANDARD, Engine };

mod stores;

struct Database(Mutex<Connection>);

fn migrate(connection: &Connection) -> Result<(), rusqlite::Error> {
    connection.execute_batch(
        "PRAGMA foreign_keys = ON;
         CREATE TABLE IF NOT EXISTS schema_migrations (
           version INTEGER PRIMARY KEY NOT NULL,
           applied_at TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS app_state (
           id INTEGER PRIMARY KEY CHECK (id = 1),
           data_json TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS franchise_cache (
           key TEXT PRIMARY KEY NOT NULL,
           sig TEXT NOT NULL,
           fetched_at INTEGER NOT NULL,
           games_json TEXT NOT NULL
         );"
    )?;
    let applied: i64 = connection.query_row(
        "SELECT COUNT(*) FROM schema_migrations WHERE version = 1",
        [],
        |row| row.get(0)
    )?;
    if applied == 0 {
        connection.execute_batch(
            "INSERT INTO schema_migrations (version, applied_at)
             VALUES (1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));"
        )?;
    }
    Ok(())
}

#[tauri::command]
async fn load_app_data(
    database: tauri::State<'_, Database>
) -> Result<Option<serde_json::Value>, String> {
    let connection = database.0.lock().map_err(|_| "Database lock failed".to_string())?;
    let json: Option<String> = connection
        .query_row("SELECT data_json FROM app_state WHERE id = 1", [], |row| { row.get(0) })
        .optional()
        .map_err(|error| error.to_string())?;
    json.map(|value| serde_json::from_str(&value).map_err(|error| error.to_string())).transpose()
}

#[tauri::command]
async fn save_app_data(
    database: tauri::State<'_, Database>,
    data: serde_json::Value
) -> Result<(), String> {
    let connection = database.0.lock().map_err(|_| "Database lock failed".to_string())?;
    let json = serde_json::to_string(&data).map_err(|error| error.to_string())?;
    connection
        .execute(
            "INSERT INTO app_state (id, data_json) VALUES (1, ?1)
             ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json",
            params![json]
        )
        .map(|_| ())
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn franchise_cache_load(
    database: tauri::State<'_, Database>,
    keys: Vec<String>
) -> Result<Vec<Value>, String> {
    if keys.is_empty() {
        return Ok(vec![]);
    }
    let connection = database.0.lock().map_err(|_| "Database lock failed".to_string())?;
    let marks = vec!["?"; keys.len()].join(",");
    let sql = format!(
        "SELECT key, sig, fetched_at, games_json FROM franchise_cache WHERE key IN ({marks})"
    );
    let mut st = connection.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = st
        .query_map(rusqlite::params_from_iter(keys.iter()), |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
                r.get::<_, String>(3)?,
            ))
        })
        .map_err(|e| e.to_string())?;
    let mut out = vec![];
    for row in rows {
        let (key, sig, at, text) = row.map_err(|e| e.to_string())?;
        if let Ok(games) = serde_json::from_str::<Value>(&text) {
            out.push(json!({ "key": key, "sig": sig, "fetchedAt": at, "games": games }));
        }
    }
    Ok(out)
}

#[tauri::command]
async fn franchise_cache_save(
    database: tauri::State<'_, Database>,
    key: String,
    sig: String,
    games: Value
) -> Result<(), String> {
    let connection = database.0.lock().map_err(|_| "Database lock failed".to_string())?;
    let text = serde_json::to_string(&games).map_err(|e| e.to_string())?;
    let now = std::time::SystemTime
        ::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    connection
        .execute(
            "INSERT INTO franchise_cache (key, sig, fetched_at, games_json) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(key) DO UPDATE SET sig = excluded.sig, fetched_at = excluded.fetched_at, games_json = excluded.games_json",
            params![key, sig, now, text]
        )
        .map(|_| ())
        .map_err(|e| e.to_string())
}

fn images_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("images");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

#[tauri::command]
async fn images_path(app: tauri::AppHandle) -> Result<String, String> {
    Ok(images_dir(&app)?.to_string_lossy().into_owned())
}

#[tauri::command]
async fn database_path(app: tauri::AppHandle) -> Result<String, String> {
    let path = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("lost-in-sync.sqlite");
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
async fn store_image(app: tauri::AppHandle, data_uri: String) -> Result<String, String> {
    let (head, b64) = data_uri.split_once(',').ok_or("bad data uri")?;
    let ext = if head.contains("png") {
        "png"
    } else if head.contains("webp") {
        "webp"
    } else if head.contains("gif") {
        "gif"
    } else {
        "jpg"
    };
    let bytes = STANDARD.decode(b64).map_err(|e| e.to_string())?;
    let mut h = std::collections::hash_map::DefaultHasher::new();
    bytes.hash(&mut h);
    let name = format!("{:016x}-{}.{}", h.finish(), bytes.len(), ext);
    let path = images_dir(&app)?.join(&name);
    if !path.exists() {
        std::fs::write(&path, &bytes).map_err(|e| e.to_string())?;
    }
    Ok(name)
}

#[tauri::command]
async fn delete_images(app: tauri::AppHandle, names: Vec<String>) -> Result<(), String> {
    let dir = images_dir(&app)?;
    for name in names {
        if name.contains('/') || name.contains('\\') || name.contains("..") {
            continue;
        }
        let _ = std::fs::remove_file(dir.join(&name));
    }
    Ok(())
}

struct IgdbAuth(tauri::async_runtime::Mutex<Option<(String, Instant)>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct IgdbHit {
    id: i64,
    name: String,
    release_ts: Option<i64>,
    developer: Option<String>,
    cover: Option<String>,
    game_type: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct IgdbVideo {
    video_id: String,
    name: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct IgdbGame {
    id: i64,
    name: String,
    developer: Option<String>,
    release_ts: Option<i64>,
    description: Option<String>,
    genres: Vec<String>,
    platforms: Vec<String>,
    rating: Option<i64>,
    rating_count: Option<i64>,
    time_avg: Option<i64>,
    time_main: Option<i64>,
    time_full: Option<i64>,
    cover: Option<String>,
    background: Option<String>,
    videos: Vec<IgdbVideo>,
    screenshots: Vec<String>,
    game_type: Option<String>,
    game_status: Option<String>,
    franchises: Vec<String>,
    themes: Vec<String>,
    player_perspectives: Vec<String>,
    storyline: Option<String>,
    similar_games: Vec<Value>,
    updated_at: Option<i64>,
}

fn discover_query(fields: &str, where_clause: &str, sort: &str) -> String {
    format!("fields {fields}; where {where_clause}; sort {sort}; limit 20;")
}

static TRENDING_CACHE: std::sync::OnceLock<
    std::sync::Mutex<Option<(std::time::Instant, String, Vec<Value>)>>
> = std::sync::OnceLock::new();

async fn trending_games(
    auth: &IgdbAuth,
    fields: &str,
    offset: i64,
    limit: i64,
    client_id: &str,
    secret: &str
) -> Result<Vec<Value>, String> {
    let start = offset.max(0) as usize;
    let count = limit.max(0) as usize;
    let cache = TRENDING_CACHE.get_or_init(|| std::sync::Mutex::new(None));
    if let Ok(guard) = cache.lock() {
        if let Some((fetched_at, cached_fields, cached_rows)) = guard.as_ref() {
            if cached_fields == fields && fetched_at.elapsed() < std::time::Duration::from_secs(1800) {
                return Ok(cached_rows.iter().skip(start).take(count).cloned().collect());
            }
        }
    }

    // Query each IGDB-native PopScore primitive separately (top 500 per type)
    // to avoid scale mismatch with external metrics like Steam peak players.
    let visits = igdb_post(
        auth,
        "popularity_primitives",
        "fields game_id,value; where popularity_type = 1; sort value desc; limit 500;".to_string(),
        client_id,
        secret
    ).await?;
    let want_to_play = igdb_post(
        auth,
        "popularity_primitives",
        "fields game_id,value; where popularity_type = 2; sort value desc; limit 500;".to_string(),
        client_id,
        secret
    ).await?;
    let playing = igdb_post(
        auth,
        "popularity_primitives",
        "fields game_id,value; where popularity_type = 3; sort value desc; limit 500;".to_string(),
        client_id,
        secret
    ).await?;

    let mut scores: std::collections::HashMap<i64, f64> = std::collections::HashMap::new();
    let add_normalized = |rows: &Value, weight: f64, scores: &mut std::collections::HashMap<i64, f64>| {
        let arr = rows.as_array().map(|a| a.as_slice()).unwrap_or(&[]);
        let max_val = arr
            .iter()
            .filter_map(|p| p["value"].as_f64())
            .fold(0.0_f64, f64::max);
        if max_val <= 0.0 {
            return;
        }
        for p in arr {
            if let (Some(id), Some(val)) = (p["game_id"].as_i64(), p["value"].as_f64()) {
                *scores.entry(id).or_insert(0.0) += weight * (val / max_val);
            }
        }
    };

    add_normalized(&visits, 0.25, &mut scores);
    add_normalized(&want_to_play, 0.45, &mut scores);
    add_normalized(&playing, 0.30, &mut scores);

    let mut ranked: Vec<(i64, f64)> = scores.into_iter().collect();
    ranked.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));

    let now_ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let one_year_ago = now_ts - 365 * 86400;

    // Query /games in chunks of 500 across the full ranked PopScore pool so
    // "View all" has plenty of released games from the last 1 year.
    let mut rows: Vec<Value> = Vec::new();
    for chunk in ranked.chunks(500) {
        let chunk_ids: Vec<i64> = chunk.iter().map(|(id, _)| *id).collect();
        if chunk_ids.is_empty() {
            continue;
        }
        let games = igdb_post(
            auth,
            "games",
            format!(
                "fields {fields}; where id = ({}) & game_type = 0 & cover != null & first_release_date >= {one_year_ago} & first_release_date <= {now_ts}; limit {};",
                idlist(&chunk_ids),
                chunk_ids.len()
            ),
            client_id,
            secret
        ).await?;
        if let Some(arr) = games.as_array() {
            rows.extend(arr.iter().cloned());
        }
        // 120+ matches covers the max pagination range (offset up to 90 + limit up to 30)
        if rows.len() >= 120 {
            break;
        }
    }
    let score_map: std::collections::HashMap<i64, f64> = ranked.into_iter().collect();

    // Boost games released within the last 3 months (or upcoming), while keeping
    // PopScore as the primary ranking signal.
    rows.sort_by(|a, b| {
        let rank_score = |g: &Value| -> f64 {
            let base = g["id"].as_i64().and_then(|id| score_map.get(&id).copied()).unwrap_or(0.0);
            let recency_weight = match g["first_release_date"].as_i64() {
                Some(ts) if ts >= now_ts - 90 * 86400 => 1.35, // <= 3 months or upcoming
                Some(ts) if ts >= now_ts - 180 * 86400 => 1.15, // 3-6 months
                _ => 1.0, // 6-12 months
            };
            base * recency_weight
        };
        rank_score(b).partial_cmp(&rank_score(a)).unwrap_or(std::cmp::Ordering::Equal)
    });

    if let Ok(mut guard) = cache.lock() {
        *guard = Some((std::time::Instant::now(), fields.to_string(), rows.clone()));
    }

    // Apply offset and limit after final ranking
    Ok(rows.into_iter().skip(start).take(count).collect())
}

fn discover_games(rows: &Value) -> Vec<Value> {
    rows.as_array().cloned().unwrap_or_default()
}

fn discover_item(g: &Value) -> Value {
    let art = g["artworks"][0]["image_id"].as_str().or(g["screenshots"][0]["image_id"].as_str());
    json!({
        "id": g["id"], "name": g["name"], "cover": g["cover"]["image_id"].as_str().map(|i| img(i, "cover_big_2x")),
        "art": art.map(|i| img(i, "1080p")),
        "releaseTs": g["first_release_date"], "rating": g["total_rating"], "ratingCount": g["total_rating_count"],
        "hypes": g["hypes"], "follows": g["follows"], "summary": g["summary"]
    })
}

fn img(id: &str, size: &str) -> String {
    format!("https://images.igdb.com/igdb/image/upload/t_{size}/{id}.jpg")
}

fn developer_of(v: &Value) -> Option<String> {
    let list = v["involved_companies"].as_array()?;
    let pick = list
        .iter()
        .find(|c| c["developer"].as_bool() == Some(true))
        .or(list.first())?;
    pick["company"]["name"].as_str().map(String::from)
}

fn names(v: &Value) -> Vec<String> {
    v.as_array()
        .map(|a|
            a
                .iter()
                .filter_map(|x| x["name"].as_str().map(String::from))
                .collect()
        )
        .unwrap_or_default()
}

fn first_image_id(v: &Value) -> Option<&str> {
    v.as_array()?
        .iter()
        .find_map(|artwork| artwork["image_id"].as_str())
}

fn image_type_name(image_type: &Value, image_types: &Value) -> Option<String> {
    if let Some(name) = image_type["name"].as_str() {
        return Some(name.to_string());
    }
    let type_id = image_type.as_i64()?;
    image_types
        .as_array()?
        .iter()
        .find(|item| item["id"].as_i64() == Some(type_id))
        .and_then(|item| item["name"].as_str())
        .map(String::from)
}

fn preferred_artwork_id<'a>(artworks: &'a Value, image_types: &Value) -> Option<&'a str> {
    let priorities = [
        "key art without logo",
        "key art with logo",
        "historical artwork",
        "concept art",
        "artwork",
    ];
    for priority in priorities {
        if
            let Some(image_id) = artworks
                .as_array()?
                .iter()
                .find_map(|artwork| {
                    let name = image_type_name(&artwork["image_type"], image_types)?;
                    (name.to_ascii_lowercase() == priority)
                        .then(|| artwork["image_id"].as_str())
                        .flatten()
                })
        {
            return Some(image_id);
        }
    }
    None
}

async fn igdb_token(auth: &IgdbAuth, client_id: &str, secret: &str) -> Result<String, String> {
    let mut guard = auth.0.lock().await;
    if let Some((token, expires)) = guard.as_ref() {
        if Instant::now() < *expires {
            return Ok(token.clone());
        }
    }
    let res = reqwest::Client
        ::new()
        .post("https://id.twitch.tv/oauth2/token")
        .query(
            &[
                ("client_id", client_id),
                ("client_secret", secret),
                ("grant_type", "client_credentials"),
            ]
        )
        .send().await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err("IGDB login failed. Check your Client ID and Secret in Settings.".into());
    }
    let body: Value = res.json().await.map_err(|e| e.to_string())?;
    let token = body["access_token"].as_str().ok_or("No token returned")?.to_string();
    let secs = body["expires_in"].as_u64().unwrap_or(3600).saturating_sub(300);
    *guard = Some((token.clone(), Instant::now() + Duration::from_secs(secs)));
    Ok(token)
}

async fn igdb_post(
    auth: &IgdbAuth,
    endpoint: &str,
    body: String,
    client_id: &str,
    secret: &str
) -> Result<Value, String> {
    let token = igdb_token(auth, client_id, secret).await?;
    let res = reqwest::Client
        ::new()
        .post(format!("https://api.igdb.com/v4/{endpoint}"))
        .header("Client-ID", client_id)
        .bearer_auth(token)
        .body(body)
        .send().await
        .map_err(|e| e.to_string())?;
    if res.status().as_u16() == 401 {
        *auth.0.lock().await = None;
        return Err("IGDB rejected the credentials. Check Settings.".into());
    }
    if !res.status().is_success() {
        return Err(format!("IGDB error {}", res.status()));
    }
    res.json().await.map_err(|e| e.to_string())
}

async fn igdb_sleep(d: Duration) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(d)).await;
}

/// Same as igdb_post, but when `pace` is on it waits 260 ms before each request and retries on 429.
/// Only the franchise lookups turn `pace` on, so nothing else in the app is slowed down.
async fn igdb_post_paced(
    auth: &IgdbAuth,
    pace: bool,
    endpoint: &str,
    body: String,
    client_id: &str,
    secret: &str
) -> Result<Value, String> {
    let mut attempt: u32 = 0;
    loop {
        if pace {
            igdb_sleep(Duration::from_millis(300)).await;
        }
        match igdb_post(auth, endpoint, body.clone(), client_id, secret).await {
            Err(e) if e.contains("429") && attempt < 4 => {
                attempt += 1;
                igdb_sleep(Duration::from_millis(700 * 2u64.pow(attempt))).await;
            }
            r => return r,
        }
    }
}

#[tauri::command]
async fn igdb_search(
    auth: tauri::State<'_, IgdbAuth>,
    query: String,
    client_id: String,
    client_secret: String
) -> Result<Vec<IgdbHit>, String> {
    let id_query = query
        .strip_prefix("& ")
        .map(str::trim)
        .filter(|value|
            value
                .parse::<i64>()
                .ok()
                .filter(|id| *id > 0)
                .is_some()
        );
    let strict_query = query
        .strip_prefix("/ ")
        .map(str::trim)
        .filter(|q| !q.is_empty());
    let q = strict_query.unwrap_or(query.trim()).replace('\\', "\\\\").replace('"', "\\\"");
    let body = if let Some(id) = id_query {
        format!(
            "fields name,first_release_date,game_type.type,cover.image_id,involved_companies.developer,involved_companies.company.name; where id = {id}; limit 1;"
        )
    } else if strict_query.is_some() {
        format!(
            "fields name,first_release_date,game_type.type,cover.image_id,involved_companies.developer,involved_companies.company.name; where version_parent = null & name = \"{q}\"; limit 20;"
        )
    } else {
        format!(
            "search \"{q}\"; fields name,first_release_date,game_type.type,cover.image_id,involved_companies.developer,involved_companies.company.name; where version_parent = null; limit 20;"
        )
    };
    let rows = igdb_post(&auth, "games", body, &client_id, &client_secret).await?;
    Ok(
        rows
            .as_array()
            .map(|a| {
                a.iter()
                    .filter(|g| {
                        if id_query.is_some() {
                            g["id"].as_i64().is_some()
                        } else {
                            strict_query
                                .map(|strict| g["name"].as_str() == Some(strict))
                                .unwrap_or(true)
                        }
                    })
                    .map(|g| IgdbHit {
                        id: g["id"].as_i64().unwrap_or(0),
                        name: g["name"].as_str().unwrap_or("").to_string(),
                        release_ts: g["first_release_date"].as_i64(),
                        developer: developer_of(g),
                        cover: g["cover"]["image_id"].as_str().map(|i| img(i, "cover_small")),
                        game_type: g["game_type"]["type"].as_str().map(String::from),
                    })
                    .collect()
            })
            .unwrap_or_default()
    )
}

#[tauri::command]
async fn igdb_details(
    auth: tauri::State<'_, IgdbAuth>,
    id: i64,
    client_id: String,
    client_secret: String
) -> Result<IgdbGame, String> {
    let body = format!(
        "fields name,updated_at,summary,storyline,first_release_date,game_type.type,game_status.status,franchises.name,genres.name,themes.name,player_perspectives.name,platforms.name,total_rating,total_rating_count,cover.image_id,screenshots.image_id,videos.video_id,videos.name,similar_games.name,similar_games.cover.image_id,involved_companies.developer,involved_companies.company.name; where id = {id};"
    );
    let rows = igdb_post(&auth, "games", body, &client_id, &client_secret).await?;
    let g = rows.get(0).ok_or("Game not found on IGDB.")?;
    let ttb = igdb_post(
        &auth,
        "game_time_to_beats",
        format!("fields hastily,normally,completely; where game_id = {id};"),
        &client_id,
        &client_secret
    ).await.unwrap_or(Value::Null);
    let t = ttb.get(0).cloned().unwrap_or(Value::Null);
    let image_types = igdb_post(
        &auth,
        "image_types",
        "fields id,name; limit 100;".to_string(),
        &client_id,
        &client_secret
    ).await?;
    let artworks = igdb_post(
        &auth,
        "artworks",
        format!("fields image_id,image_type; where game = {id}; limit 100;"),
        &client_id,
        &client_secret
    ).await?;
    let background_id = preferred_artwork_id(&artworks, &image_types)
        .or_else(|| first_image_id(&artworks))
        .or_else(|| g["screenshots"][0]["image_id"].as_str());
    let videos: Vec<IgdbVideo> = g["videos"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|v| {
                    Some(IgdbVideo {
                        video_id: v["video_id"].as_str()?.to_string(),
                        name: v["name"].as_str().map(String::from),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    let screenshots: Vec<String> = g["screenshots"]
        .as_array()
        .map(|a|
            a
                .iter()
                .filter_map(|s| s["image_id"].as_str().map(|i| img(i, "screenshot_big")))
                .collect()
        )
        .unwrap_or_default();
    Ok(IgdbGame {
        id,
        name: g["name"].as_str().unwrap_or("").to_string(),
        developer: developer_of(g),
        release_ts: g["first_release_date"].as_i64(),
        description: g["summary"].as_str().map(String::from),
        genres: names(&g["genres"]),
        platforms: names(&g["platforms"]),
        rating: g["total_rating"].as_f64().map(|r| r.round() as i64),
        rating_count: g["total_rating_count"].as_i64(),
        time_avg: t["normally"].as_i64(),
        time_main: t["hastily"].as_i64(),
        time_full: t["completely"].as_i64(),
        cover: g["cover"]["image_id"].as_str().map(|i| img(i, "cover_big_2x")),
        background: background_id.map(|i| img(i, "1080p")),
        videos,
        screenshots,
        game_type: g["game_type"]["type"].as_str().map(String::from),
        game_status: g["game_status"]["status"].as_str().map(String::from),
        franchises: names(&g["franchises"]),
        themes: names(&g["themes"]),
        player_perspectives: names(&g["player_perspectives"]),
        storyline: g["storyline"].as_str().map(String::from),
        similar_games: g["similar_games"]
            .as_array()
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .map(
                |game|
                    json!({
            "id": game["id"], "name": game["name"],
            "cover": game["cover"]["image_id"].as_str().map(|i| img(i, "cover_big_2x"))
        })
            )
            .collect(),
        updated_at: g["updated_at"].as_i64(),
    })
}

#[tauri::command]
async fn igdb_images(
    auth: tauri::State<'_, IgdbAuth>,
    id: i64,
    client_id: String,
    client_secret: String
) -> Result<Value, String> {
    let image_types = igdb_post(
        &auth,
        "image_types",
        "fields id,name; limit 100;".to_string(),
        &client_id,
        &client_secret
    ).await?;
    let type_name = |image_type: &Value| -> Option<String> {
        if let Some(name) = image_type["name"].as_str() {
            return Some(name.to_string());
        }

        let type_id = image_type.as_i64()?;
        image_types
            .as_array()?
            .iter()
            .find(|item| item["id"].as_i64() == Some(type_id))
            .and_then(|item| item["name"].as_str())
            .map(String::from)
    };
    let mut images = Vec::new();
    for (endpoint, category, fields) in [
        ("covers", "cover", "image_id,image_type,width,height"),
        ("artworks", "artwork", "image_id,image_type,width,height"),
        ("screenshots", "screenshot", "image_id,width,height"),
    ] {
        let rows = igdb_post(
            &auth,
            endpoint,
            format!("fields {fields}; where game = {id}; limit 100;"),
            &client_id,
            &client_secret
        ).await?;
        for image in rows.as_array().cloned().unwrap_or_default() {
            let image_id = match image["image_id"].as_str() {
                Some(value) => value,
                None => {
                    continue;
                }
            };
            images.push(
                json!({
                "category": category,
                "imageId": image_id,
                "imageType": type_name(&image["image_type"]),
                "url": img(image_id, if category == "cover" { "cover_big_2x" } else { "1080p" }),
                "width": image["width"],
                "height": image["height"],
            })
            );
        }
    }
    Ok(Value::Array(images))
}

#[tauri::command]
async fn igdb_discover(
    auth: tauri::State<'_, IgdbAuth>,
    preferred_genres: Vec<String>,
    client_id: String,
    client_secret: String
) -> Result<Value, String> {
    let now = std::time::SystemTime
        ::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_secs() as i64;
    let fields =
        "name,summary,first_release_date,rating,rating_count,total_rating,total_rating_count,hypes,follows,cover.image_id";
    let genre_filter = preferred_genres
        .iter()
        .take(3)
        .filter_map(|genre| {
            let value = genre.trim().replace('\\', "\\\\").replace('"', "\\\"");
            (!value.is_empty()).then(|| format!("genres.name = \"{value}\""))
        })
        .collect::<Vec<_>>()
        .join(" | ");
    let for_you_where = if genre_filter.is_empty() {
        "rating != null & rating_count > 25".to_string()
    } else {
        format!("({genre_filter}) & rating != null")
    };
    let queries = [
        (
            "popular",
            discover_query(fields, "total_rating_count != null", "total_rating_count desc"),
        ),
        ("forYou", discover_query(fields, &for_you_where, "total_rating desc")),
        (
            "latest",
            discover_query(
                fields,
                &format!("first_release_date <= {now}"),
                "first_release_date desc"
            ),
        ),
        (
            "upcoming",
            discover_query(
                fields,
                &format!("first_release_date > {now}"),
                "first_release_date asc"
            ),
        ),
        (
            "topRated",
            discover_query(
                fields,
                "total_rating != null & total_rating_count > 1500",
                "total_rating desc"
            ),
        ),
        (
            "anticipated",
            discover_query(
                fields,
                &format!("first_release_date > {now} & hypes != null"),
                "hypes desc"
            ),
        ),
        (
            "indie",
            discover_query(
                fields,
                "involved_companies.company != null & genres != null",
                "total_rating desc"
            ),
        ),
        (
            "story",
            discover_query(fields, "storyline != null & themes != null", "total_rating desc"),
        ),
    ];
    let mut result = serde_json::Map::new();
    for (name, query) in queries {
        let rows = igdb_post(&auth, "games", query, &client_id, &client_secret).await?;
        result.insert(
            name.to_string(),
            Value::Array(discover_games(&rows).iter().map(discover_item).collect())
        );
    }
    let trending = trending_games(&auth, fields, 0, 20, &client_id, &client_secret).await?;
    result.insert(
        "trending".to_string(),
        Value::Array(trending.iter().map(discover_item).collect())
    );

    Ok(Value::Object(result))
}

// ───────── Discover ranking: IGDB retrieves candidates, Rust ranks them ─────────
const DEFAULT_GLOBAL_AVG: f64 = 72.0;
const M_FOR_YOU: f64 = 100.0;
const M_TOP_RATED: f64 = 1500.0;
const M_INDIE: f64 = 100.0;
const M_STORY: f64 = 100.0;
const STORY_MIN_NARRATIVE: f64 = 0.4;

fn num(v: &Value) -> f64 {
    v.as_f64().unwrap_or(0.0)
}

/// Bayesian-adjusted rating: games with few ratings are pulled toward the global mean `c`.
fn bayes(rating: f64, count: f64, m: f64, c: f64) -> f64 {
    (count * rating + m * c) / (count + m)
}

fn sort_desc(scored: &mut Vec<(f64, Value)>) {
    scored.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
}

fn q(s: &str) -> String {
    s.trim().replace('\\', "\\\\").replace('"', "\\\"")
}

/// "C" in the Bayesian formula: mean rating of an un-sorted sample of eligible games, cached per session.
static GLOBAL_AVG: Mutex<Option<f64>> = Mutex::new(None);

fn mean_rating(rows: &Value) -> f64 {
    let v: Vec<f64> = rows
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .filter_map(|g| g["total_rating"].as_f64())
        .collect();
    if v.is_empty() { DEFAULT_GLOBAL_AVG } else { v.iter().sum::<f64>() / (v.len() as f64) }
}

async fn global_avg(auth: &IgdbAuth, now: i64, client_id: &str, secret: &str) -> f64 {
    let cached = *GLOBAL_AVG.lock().unwrap();
    if let Some(c) = cached {
        return c;
    }
    let body = format!(
        "fields total_rating; where total_rating != null & total_rating_count >= 10 & game_type = 0 & first_release_date <= {now}; limit 500;"
    );
    match igdb_post(auth, "games", body, client_id, secret).await {
        Ok(rows) => {
            let c = mean_rating(&rows);
            *GLOBAL_AVG.lock().unwrap() = Some(c);
            c
        }
        Err(_) => DEFAULT_GLOBAL_AVG,
    }
}

async fn fetch_pool(
    auth: &IgdbAuth,
    fields: &str,
    where_clause: &str,
    sort: &str,
    limit: i64,
    client_id: &str,
    secret: &str
) -> Result<Vec<Value>, String> {
    let body = format!("fields {fields}; where {where_clause}; sort {sort}; limit {limit};");
    let rows = igdb_post(auth, "games", body, client_id, secret).await?;
    Ok(rows.as_array().cloned().unwrap_or_default())
}

fn page(rows: Vec<Value>, offset: i64, limit: i64) -> Value {
    Value::Array(
        rows
            .iter()
            .skip(offset.clamp(0, 90) as usize)
            .take(limit.clamp(1, 30) as usize)
            .map(discover_item)
            .collect()
    )
}

/// Soft diversity rule: never place a 3rd game with the same dominant genre in a row if another candidate can go instead.
fn diversify(mut ranked: Vec<(Value, String)>) -> Vec<Value> {
    let mut out: Vec<Value> = Vec::with_capacity(ranked.len());
    let mut tail: Vec<String> = Vec::new();
    while !ranked.is_empty() {
        let blocked = |g: &str| tail.len() >= 2 && tail[tail.len() - 1] == g && tail[tail.len() - 2] == g;
        let pick = ranked.iter().position(|(_, g)| !blocked(g)).unwrap_or(0);
        let (item, genre) = ranked.remove(pick);
        tail.push(genre);
        out.push(item);
    }
    out
}

/// For You: S = 0.65 * quality + 0.35 * confidence * genre affinity; owned games removed; diversity re-rank.
fn rank_for_you(
    rows: Vec<Value>,
    weights: &HashMap<String, f64>,
    owned: &HashSet<i64>,
    confidence: f64,
    c: f64
) -> Vec<Value> {
    let mut scored: Vec<(f64, Value)> = rows
        .into_iter()
        .filter(|g| !owned.contains(&g["id"].as_i64().unwrap_or(-1)))
        .map(|g| {
            let qn = bayes(num(&g["total_rating"]), num(&g["total_rating_count"]), M_FOR_YOU, c) / 100.0;
            let matched: Vec<f64> = names(&g["genres"]).iter().filter_map(|n| weights.get(n).copied()).collect();
            let a = if matched.is_empty() { 0.0 } else { matched.iter().sum::<f64>() / (matched.len() as f64) };
            (0.65 * qn + 0.35 * confidence * a, g)
        })
        .collect();
    sort_desc(&mut scored);
    let ranked = scored
        .into_iter()
        .map(|(_, g)| {
            let dominant = names(&g["genres"])
                .into_iter()
                .max_by(|x, y| {
                    let (wx, wy) = (weights.get(x).copied().unwrap_or(0.0), weights.get(y).copied().unwrap_or(0.0));
                    wx.partial_cmp(&wy).unwrap_or(std::cmp::Ordering::Equal)
                })
                .unwrap_or_default();
            (g, dominant)
        })
        .collect();
    diversify(ranked)
}

/// Top Rated: Bayesian-adjusted rating, m = 1500.
fn rank_top_rated(rows: Vec<Value>, c: f64) -> Vec<Value> {
    let mut scored: Vec<(f64, Value)> = rows
        .into_iter()
        .map(|g| (bayes(num(&g["total_rating"]), num(&g["total_rating_count"]), M_TOP_RATED, c), g))
        .collect();
    sort_desc(&mut scored);
    scored.into_iter().map(|(_, g)| g).collect()
}

// Curated overrides (lower-case company names). Extend when IGDB's company data is incomplete.
const INDIE_DEVELOPERS: &[&str] = &["team cherry", "supergiant games", "concernedape", "re-logic", "motion twin", "mega crit"];
const NOT_INDIE_DEVELOPERS: &[&str] = &[];

/// Confirmed (override) > Likely (no developer has a parent company + "Indie" genre) > Uncertain (excluded).
fn is_indie(g: &Value) -> bool {
    let devs: Vec<&Value> = g["involved_companies"]
        .as_array()
        .map(|a| a.iter().filter(|c| c["developer"].as_bool() == Some(true)).collect())
        .unwrap_or_default();
    if devs.is_empty() {
        return false;
    }
    let dev_name = |c: &Value| c["company"]["name"].as_str().unwrap_or("").to_lowercase();
    if devs.iter().any(|c| NOT_INDIE_DEVELOPERS.contains(&dev_name(c).as_str())) {
        return false;
    }
    if devs.iter().any(|c| INDIE_DEVELOPERS.contains(&dev_name(c).as_str())) {
        return true;
    }
    let owned_by_parent = devs.iter().any(|c| !c["company"]["parent"].is_null());
    let indie_genre = names(&g["genres"]).iter().any(|n| n == "Indie");
    !owned_by_parent && indie_genre
}

/// Indie Spotlight: classified indie games ranked by Bayesian-adjusted rating, m = 100.
fn rank_indie(rows: Vec<Value>, c: f64) -> Vec<Value> {
    let mut seen = HashSet::new();
    let mut scored: Vec<(f64, Value)> = rows
        .into_iter()
        .filter(|g| seen.insert(g["id"].as_i64().unwrap_or(-1)) && is_indie(g))
        .map(|g| (bayes(num(&g["total_rating"]), num(&g["total_rating_count"]), M_INDIE, c), g))
        .collect();
    sort_desc(&mut scored);
    scored.into_iter().map(|(_, g)| g).collect()
}

const NARRATIVE_GENRES: &[&str] = &["Adventure", "Role-playing (RPG)", "Visual Novel", "Point-and-click"];
const NARRATIVE_GENRES_PARTIAL: &[&str] = &["Shooter", "Hack and slash/Beat 'em up"];
const NARRATIVE_THEMES: &[&str] = &["Fantasy", "Science fiction", "Horror", "Historical", "Mystery", "Drama", "Thriller", "Romance"];
const NARRATIVE_KEYWORDS: &[&str] = &[
    "story rich", "narrative", "choices matter", "multiple endings", "branching story", "cinematic", "interactive fiction",
    "detective", "mystery", "investigation", "emotional", "dialogue", "plot twist", "character development", "narration",
];

/// Narrative relevance 0–1: storyline 25 + genre 30 + keywords 20 + theme 15 + single-player 10.
fn narrative_score(g: &Value) -> f64 {
    let genres = names(&g["genres"]);
    let themes = names(&g["themes"]);
    let keywords: Vec<String> = names(&g["keywords"]).into_iter().map(|s| s.to_lowercase()).collect();
    let mut s = 0.0;
    if g["storyline"].as_str().map(|t| !t.trim().is_empty()).unwrap_or(false) {
        s += 25.0;
    }
    if genres.iter().any(|x| NARRATIVE_GENRES.contains(&x.as_str())) {
        s += 30.0;
    } else if genres.iter().any(|x| NARRATIVE_GENRES_PARTIAL.contains(&x.as_str())) {
        s += 12.0;
    }
    let hits = keywords.iter().filter(|k| NARRATIVE_KEYWORDS.iter().any(|n| k.contains(n))).count();
    s += ((hits as f64) * 10.0).min(20.0);
    if themes.iter().any(|x| NARRATIVE_THEMES.contains(&x.as_str())) {
        s += 15.0;
    }
    if names(&g["game_modes"]).iter().any(|m| m == "Single player") {
        s += 10.0;
    }
    s / 100.0
}

/// Story-Driven: S = 0.65 * Bayesian quality + 0.35 * narrative relevance. Clearly non-narrative games are dropped.
fn rank_story(rows: Vec<Value>, c: f64) -> Vec<Value> {
    let mut scored: Vec<(f64, Value)> = rows
        .into_iter()
        .filter_map(|g| {
            let n = narrative_score(&g);
            if n < STORY_MIN_NARRATIVE {
                return None;
            }
            let qn = bayes(num(&g["total_rating"]), num(&g["total_rating_count"]), M_STORY, c) / 100.0;
            Some((0.65 * qn + 0.35 * n, g))
        })
        .collect();
    sort_desc(&mut scored);
    scored.into_iter().map(|(_, g)| g).collect()
}

#[tauri::command]
async fn igdb_discover_feed(
    auth: tauri::State<'_, IgdbAuth>,
    feed: String,
    genre_weights: Option<HashMap<String, f64>>,
    owned_ids: Option<Vec<i64>>,
    confidence: Option<f64>,
    offset: i64,
    limit: i64,
    client_id: String,
    client_secret: String
) -> Result<Value, String> {
    let now = std::time::SystemTime
        ::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_secs() as i64;

    if feed == "trending" {
        let fields =
            "name,summary,first_release_date,total_rating,total_rating_count,hypes,follows,cover.image_id";
        let rows = trending_games(
            &auth,
            fields,
            offset.clamp(0, 90),
            limit.clamp(1, 30),
            &client_id,
            &client_secret
        ).await?;
        return Ok(Value::Array(rows.iter().map(discover_item).collect()));
    }

    let base = "name,summary,first_release_date,total_rating,total_rating_count,hypes,follows,cover.image_id";
    let released = format!("game_type = 0 & first_release_date <= {now}");

const DISCOVER_CACHE_TTL: std::time::Duration = std::time::Duration::from_secs(1800);

static SIMPLE_FEED_CACHE: std::sync::OnceLock<
    Mutex<std::collections::HashMap<String, (std::time::Instant, Value)>>
> = std::sync::OnceLock::new();

static RANKED_FEED_CACHE: std::sync::OnceLock<
    Mutex<std::collections::HashMap<String, (std::time::Instant, Vec<Value>)>>
> = std::sync::OnceLock::new();

static FOR_YOU_CACHE: std::sync::OnceLock<
    Mutex<Option<(std::time::Instant, String, Vec<Value>)>>
> = std::sync::OnceLock::new();

fn for_you_cache_key(
    weights: &std::collections::HashMap<String, f64>,
    owned: &[i64],
    confidence: f64,
) -> String {
    let mut w: Vec<(&String, &f64)> = weights.iter().collect();
    w.sort_by(|a, b| a.0.cmp(b.0));
    let mut ids = owned.to_vec();
    ids.sort_unstable();
    let w_str = w
        .into_iter()
        .map(|(k, v)| format!("{k}:{v:.4}"))
        .collect::<Vec<_>>()
        .join(",");
    let id_str = ids
        .into_iter()
        .map(|i| i.to_string())
        .collect::<Vec<_>>()
        .join(",");
    format!("{confidence:.4}|{w_str}|{id_str}")
}

    // Sections that IGDB can sort and page by itself.
    // (IGDB allows only one sort field, so the guide's secondary "total_rating desc" sort for Popular is not possible.)
    let simple: Option<(String, &str)> = match feed.as_str() {
        "popular" => Some((format!("total_rating_count > 0 & {released}"), "total_rating_count desc")),
        "latest" => Some((released.clone(), "first_release_date desc")),
        "upcoming" => Some((format!("first_release_date > {now}"), "first_release_date asc")),
        "anticipated" => Some((format!("first_release_date > {now} & hypes != null"), "hypes desc")),
        _ => None,
    };
    if let Some((where_clause, sort)) = simple {
        let clamped_limit = limit.clamp(1, 30);
        let clamped_offset = offset.clamp(0, 90);
        let cache_key = format!("{feed}:{clamped_offset}:{clamped_limit}");
        let cache = SIMPLE_FEED_CACHE.get_or_init(|| Mutex::new(std::collections::HashMap::new()));
        if let Ok(guard) = cache.lock() {
            if let Some((fetched_at, cached_val)) = guard.get(&cache_key) {
                if fetched_at.elapsed() < DISCOVER_CACHE_TTL {
                    return Ok(cached_val.clone());
                }
            }
        }
        let fields = if feed == "anticipated" { format!("{base},artworks.image_id,screenshots.image_id") } else { base.to_string() };
        let body = format!(
            "fields {fields}; where {where_clause}; sort {sort}; limit {clamped_limit}; offset {clamped_offset};"
        );
        let rows = igdb_post(&auth, "games", body, &client_id, &client_secret).await?;
        let val = Value::Array(discover_games(&rows).iter().map(discover_item).collect());
        if let Ok(mut guard) = cache.lock() {
            guard.insert(cache_key, (std::time::Instant::now(), val.clone()));
        }
        return Ok(val);
    }

    // Sections ranked in Rust: fetch a candidate pool from IGDB, score it, then page the result.
    if feed == "forYou" {
        let weights = genre_weights.unwrap_or_default();
        let owned_vec = owned_ids.unwrap_or_default();
        let conf = confidence.unwrap_or(1.0).clamp(0.0, 1.0);
        let cache_key = for_you_cache_key(&weights, &owned_vec, conf);
        let cache = FOR_YOU_CACHE.get_or_init(|| Mutex::new(None));
        if let Ok(guard) = cache.lock() {
            if let Some((fetched_at, cached_key, cached_ranked)) = guard.as_ref() {
                if cached_key == &cache_key && fetched_at.elapsed() < DISCOVER_CACHE_TTL {
                    return Ok(page(cached_ranked.clone(), offset, limit));
                }
            }
        }
        let c = global_avg(&auth, now, &client_id, &client_secret).await;
        let owned: HashSet<i64> = owned_vec.into_iter().collect();
        let mut by_weight: Vec<(&String, &f64)> = weights.iter().collect();
        by_weight.sort_by(|a, b| b.1.partial_cmp(a.1).unwrap_or(std::cmp::Ordering::Equal));
        let genre_filter = by_weight
            .iter()
            .take(12)
            .map(|(g, _)| format!("genres.name = \"{}\"", q(g)))
            .collect::<Vec<_>>()
            .join(" | ");
        let where_clause = if genre_filter.is_empty() {
            // empty library: popular, highly rated main games
            format!("total_rating != null & total_rating_count > 500 & {released}")
        } else {
            format!("({genre_filter}) & total_rating != null & total_rating_count > 10 & {released}")
        };
        let pool = fetch_pool(&auth, &format!("{base},genres.name"), &where_clause, "total_rating desc", 200, &client_id, &client_secret).await?;
        let ranked = rank_for_you(pool, &weights, &owned, conf, c);
        if let Ok(mut guard) = cache.lock() {
            *guard = Some((std::time::Instant::now(), cache_key, ranked.clone()));
        }
        return Ok(page(ranked, offset, limit));
    }

    let ranked_cache = RANKED_FEED_CACHE.get_or_init(|| Mutex::new(std::collections::HashMap::new()));
    if let Ok(guard) = ranked_cache.lock() {
        if let Some((fetched_at, cached_ranked)) = guard.get(&feed) {
            if fetched_at.elapsed() < DISCOVER_CACHE_TTL {
                return Ok(page(cached_ranked.clone(), offset, limit));
            }
        }
    }

    let c = global_avg(&auth, now, &client_id, &client_secret).await;
    let ranked: Vec<Value> = match feed.as_str() {
        "topRated" => {
            let w = format!("total_rating != null & total_rating_count > 1500 & {released}");
            rank_top_rated(fetch_pool(&auth, base, &w, "total_rating desc", 100, &client_id, &client_secret).await?, c)
        }
        "indie" => {
            let fields = format!("{base},genres.name,involved_companies.developer,involved_companies.company.name,involved_companies.company.parent");
            let common = format!("involved_companies != null & total_rating != null & total_rating_count >= 30 & {released}");
            let mut pool = fetch_pool(&auth, &fields, &format!("genres.name = \"Indie\" & {common}"), "total_rating desc", 200, &client_id, &client_secret).await?;
            let by_company = INDIE_DEVELOPERS
                .iter()
                .map(|n| format!("involved_companies.company.name ~ \"{}\"", q(n)))
                .collect::<Vec<_>>()
                .join(" | ");
            if !by_company.is_empty() {
                if let Ok(extra) = fetch_pool(&auth, &fields, &format!("({by_company}) & {common}"), "total_rating desc", 100, &client_id, &client_secret).await {
                    pool.extend(extra);
                }
            }
            rank_indie(pool, c)
        }
        "story" => {
            let fields = format!("{base},storyline,genres.name,themes.name,keywords.name,game_modes.name");
            let w = format!("storyline != null & total_rating != null & total_rating_count >= 100 & {released}");
            rank_story(fetch_pool(&auth, &fields, &w, "total_rating desc", 200, &client_id, &client_secret).await?, c)
        }
        _ => {
            return Err("Unknown discovery feed.".into());
        }
    };
    if let Ok(mut guard) = ranked_cache.lock() {
        guard.insert(feed, (std::time::Instant::now(), ranked.clone()));
    }
    Ok(page(ranked, offset, limit))
}

fn idlist(v: &[i64]) -> String {
    v.iter()
        .map(|i| i.to_string())
        .collect::<Vec<_>>()
        .join(",")
}

fn emit_igdb_series_progress(
    app: &tauri::AppHandle,
    event: &str,
    collections: &[Value],
    relations: &[(i64, i64)],
    games: &[Value],
    complete: bool
) -> Result<(), String> {
    app.emit(event, json!({
        "collections": collections,
        "relations": relations,
        "games": games,
        "complete": complete,
    }))
    .map_err(|e| e.to_string())
}

async fn fetch_igdb_series_games(
    auth: &IgdbAuth,
    app: &tauri::AppHandle,
    event: &str,
    pace: bool,
    client_id: &str,
    client_secret: &str,
    types: Option<&[i64]>,
    new_collections: &[Value],
    collections: &[Value],
    relations: &[(i64, i64)],
    games: &mut Vec<Value>,
    seen_games: &mut HashSet<i64>
) -> Result<(), String> {
    let filt = match types {
        Some(t) if !t.is_empty() => format!(" & (game_type = ({}) | game_type = null)", idlist(t)),
        _ => String::new(),
    };
    let mut gids = vec![];
    for collection in new_collections {
        for game in collection["games"].as_array().cloned().unwrap_or_default() {
            if let Some(id) = game.as_i64() {
                if seen_games.insert(id) {
                    gids.push(id);
                }
            }
        }
    }

    for chunk in gids.chunks(500) {
        let query = format!(
            "fields name,first_release_date,cover.image_id,game_type; where id = ({}){}; limit 500;",
            idlist(chunk),
            filt
        );
        let rows = igdb_post_paced(auth, pace, "games", query, client_id, client_secret).await?;
        for row in rows.as_array().cloned().unwrap_or_default() {
            games.push(json!({
                "id": row["id"],
                "name": row["name"],
                "releaseTs": row["first_release_date"],
                "gameType": row["game_type"],
                "cover": row["cover"]["image_id"].as_str().map(|image_id| img(image_id, "cover_big_2x")),
            }));
        }
        emit_igdb_series_progress(app, event, collections, relations, games, false)?;
    }
    Ok(())
}

#[tauri::command]
async fn igdb_series(
    app: tauri::AppHandle,
    auth: tauri::State<'_, IgdbAuth>,
    id: i64,
    client_id: String,
    client_secret: String,
    types: Option<Vec<i64>>,
    request_id: String
) -> Result<Value, String> {
    let event = format!("igdb-series-progress:{request_id}");
    let pace = types.is_some();
    let g = igdb_post_paced(
        &auth,
        pace,
        "games",
        format!("fields collections; where id = {id};"),
        &client_id,
        &client_secret
    ).await?;
    let start: Vec<i64> = g[0]["collections"]
        .as_array()
        .map(|a|
            a
                .iter()
                .filter_map(|x| x.as_i64())
                .collect()
        )
        .unwrap_or_default();
    if start.is_empty() {
        emit_igdb_series_progress(&app, &event, &[], &[], &[], true)?;
        return Ok(json!({ "collections": [], "relations": [], "games": [] }));
    }

    let mut relations: Vec<(i64, i64)> = vec![]; // (parent, child)
    let mut known: HashSet<i64> = start.iter().cloned().collect();
    let initial_collections = igdb_post_paced(
        &auth,
        pace,
        "collections",
        format!("fields name,games; where id = ({}); limit 500;", idlist(&start)),
        &client_id,
        &client_secret
    ).await?
        .as_array()
        .cloned()
        .unwrap_or_default();
    let mut collections = initial_collections.clone();
    let mut games: Vec<Value> = vec![];
    let mut seen_games = HashSet::new();
    emit_igdb_series_progress(&app, &event, &collections, &relations, &games, false)?;
    fetch_igdb_series_games(
        &auth,
        &app,
        &event,
        pace,
        &client_id,
        &client_secret,
        types.as_deref(),
        &initial_collections,
        &collections,
        &relations,
        &mut games,
        &mut seen_games
    ).await?;

    // 1) climb up to the top-level series
    let mut frontier = start.clone();
    for _ in 0..4 {
        if frontier.is_empty() {
            break;
        }
        let q = format!(
            "fields parent_collection,child_collection; where child_collection = ({}); limit 500;",
            idlist(&frontier)
        );
        let rows = igdb_post_paced(&auth, pace, "collection_relations", q, &client_id, &client_secret).await?;
        frontier = vec![];
        let mut discovered = vec![];
        for r in rows.as_array().cloned().unwrap_or_default() {
            if
                let (Some(p), Some(c)) = (
                    r["parent_collection"].as_i64(),
                    r["child_collection"].as_i64(),
                )
            {
                if !relations.contains(&(p, c)) {
                    relations.push((p, c));
                }
                if known.insert(p) {
                    frontier.push(p);
                    discovered.push(p);
                }
            }
        }
        if !discovered.is_empty() {
            let new_collections = igdb_post_paced(
                &auth,
                pace,
                "collections",
                format!("fields name,games; where id = ({}); limit 500;", idlist(&discovered)),
                &client_id,
                &client_secret
            ).await?;
            let new_collections = new_collections.as_array().cloned().unwrap_or_default();
            collections.extend(new_collections.clone());
            fetch_igdb_series_games(
                &auth,
                &app,
                &event,
                pace,
                &client_id,
                &client_secret,
                types.as_deref(),
                &new_collections,
                &collections,
                &relations,
                &mut games,
                &mut seen_games
            ).await?;
        }
        emit_igdb_series_progress(&app, &event, &collections, &relations, &games, false)?;
    }

    // 2) walk back down through every sub-series
    let mut frontier: Vec<i64> = known.iter().cloned().collect();
    for _ in 0..4 {
        if frontier.is_empty() {
            break;
        }
        let q = format!(
            "fields parent_collection,child_collection; where parent_collection = ({}); limit 500;",
            idlist(&frontier)
        );
        let rows = igdb_post_paced(&auth, pace, "collection_relations", q, &client_id, &client_secret).await?;
        frontier = vec![];
        let mut discovered = vec![];
        for r in rows.as_array().cloned().unwrap_or_default() {
            if
                let (Some(p), Some(c)) = (
                    r["parent_collection"].as_i64(),
                    r["child_collection"].as_i64(),
                )
            {
                if !relations.contains(&(p, c)) {
                    relations.push((p, c));
                }
                if known.insert(c) {
                    frontier.push(c);
                    discovered.push(c);
                }
            }
        }
        if !discovered.is_empty() {
            let new_collections = igdb_post_paced(
                &auth,
                pace,
                "collections",
                format!("fields name,games; where id = ({}); limit 500;", idlist(&discovered)),
                &client_id,
                &client_secret
            ).await?;
            let new_collections = new_collections.as_array().cloned().unwrap_or_default();
            collections.extend(new_collections.clone());
            fetch_igdb_series_games(
                &auth,
                &app,
                &event,
                pace,
                &client_id,
                &client_secret,
                types.as_deref(),
                &new_collections,
                &collections,
                &relations,
                &mut games,
                &mut seen_games
            ).await?;
        }
        emit_igdb_series_progress(&app, &event, &collections, &relations, &games, false)?;
    }

    emit_igdb_series_progress(&app, &event, &collections, &relations, &games, true)?;
    Ok(json!({ "collections": collections, "relations": relations, "games": games }))
}

fn qstr(s: &str) -> String {
    s.replace('\\', "\\\\").replace('"', "\\\"")
}

/// IGDB `franchises` endpoint: the game ids of a franchise. Looks it up by name; if that finds nothing,
/// falls back to the franchises of the given library games.
#[tauri::command]
async fn igdb_franchise(
    auth: tauri::State<'_, IgdbAuth>,
    name: String,
    game_ids: Vec<i64>,
    client_id: String,
    client_secret: String
) -> Result<Value, String> {
    let mut rows = igdb_post_paced(
        &auth,
        true,
        "franchises",
        format!("fields name,games; where name ~ \"{}\"; limit 50;", qstr(&name)),
        &client_id,
        &client_secret
    ).await?
        .as_array()
        .cloned()
        .unwrap_or_default();
    if rows.is_empty() && !game_ids.is_empty() {
        let gs = igdb_post_paced(
            &auth,
            true,
            "games",
            format!("fields franchises; where id = ({}); limit 50;", idlist(&game_ids)),
            &client_id,
            &client_secret
        ).await?;
        let mut fids: Vec<i64> = vec![];
        for g in gs.as_array().cloned().unwrap_or_default() {
            for f in g["franchises"].as_array().cloned().unwrap_or_default() {
                if let Some(i) = f.as_i64() {
                    if !fids.contains(&i) {
                        fids.push(i);
                    }
                }
            }
        }
        if !fids.is_empty() {
            rows = igdb_post_paced(
                &auth,
                true,
                "franchises",
                format!("fields name,games; where id = ({}); limit 50;", idlist(&fids)),
                &client_id,
                &client_secret
            ).await?
                .as_array()
                .cloned()
                .unwrap_or_default();
        }
    }
    let mut ids: Vec<i64> = vec![];
    let mut seen: HashSet<i64> = HashSet::new();
    for f in &rows {
        for x in f["games"].as_array().cloned().unwrap_or_default() {
            if let Some(i) = x.as_i64() {
                if seen.insert(i) {
                    ids.push(i);
                }
            }
        }
    }
    let franchises: Vec<Value> = rows
        .iter()
        .map(|f| json!({ "id": f["id"], "name": f["name"] }))
        .collect();
    Ok(json!({ "gameIds": ids, "franchises": franchises }))
}

/// Game details for a chunk of ids, optionally limited to certain game_type ids (games with no type are kept).
#[tauri::command]
async fn igdb_games_by_ids(
    auth: tauri::State<'_, IgdbAuth>,
    ids: Vec<i64>,
    types: Option<Vec<i64>>,
    client_id: String,
    client_secret: String
) -> Result<Value, String> {
    if ids.is_empty() {
        return Ok(json!([]));
    }
    let filt = match &types {
        Some(t) if !t.is_empty() => format!(" & (game_type = ({}) | game_type = null)", idlist(t)),
        _ => String::new(),
    };
    let rows = igdb_post_paced(
        &auth,
        true,
        "games",
        format!(
            "fields name,first_release_date,cover.image_id,game_type; where id = ({}){}; limit 500;",
            idlist(&ids),
            filt
        ),
        &client_id,
        &client_secret
    ).await?;
    let out: Vec<Value> = rows
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .map(|r|
            json!({
                "id": r["id"],
                "name": r["name"],
                "releaseTs": r["first_release_date"],
                "cover": r["cover"]["image_id"].as_str().map(|i| img(i, "cover_big_2x")),
                "gameType": r["game_type"],
            })
        )
        .collect();
    Ok(json!(out))
}

#[tauri::command]
async fn igdb_platforms(
    auth: tauri::State<'_, IgdbAuth>,
    client_id: String,
    client_secret: String
) -> Result<Vec<(i64, String)>, String> {
    let mut out: Vec<(i64, String)> = Vec::new();
    let mut offset = 0;
    loop {
        let rows = igdb_post(
            &auth,
            "platforms",
            format!("fields id,name; limit 500; offset {offset};"),
            &client_id,
            &client_secret
        ).await?;
        let list = rows.as_array().cloned().unwrap_or_default();
        let n = list.len();
        out.extend(
            list.iter().filter_map(|p| Some((p["id"].as_i64()?, p["name"].as_str()?.to_string())))
        );
        if n < 500 {
            break;
        }
        offset += 500;
    }
    Ok(out)
}

/// Exact storefront entries for a game from IGDB `external_games` (real product URLs).
#[tauri::command]
async fn igdb_external_games(
    auth: tauri::State<'_, IgdbAuth>,
    game_id: i64,
    client_id: String,
    client_secret: String
) -> Result<Vec<Value>, String> {
    let rows = igdb_post(
        &auth,
        "external_games",
        format!(
            "fields external_game_source,category,url,name,platform,year; where game = {game_id}; limit 100;"
        ),
        &client_id,
        &client_secret
    ).await?;
    Ok(
        rows
            .as_array()
            .cloned()
            .unwrap_or_default()
            .iter()
            .filter_map(|r| {
                let source = r["external_game_source"].as_i64().or_else(|| r["category"].as_i64())?;
                Some(
                    json!({
            "source": source,
            "url": r["url"].as_str(),
            "name": r["name"].as_str(),
            "platform": r["platform"].as_i64(),
            "year": r["year"].as_i64()
        })
                )
            })
            .collect()
    )
}

/// Cheap check for sync: returns (id, updated_at) for up to thousands of ids, 500 per request.
#[tauri::command]
async fn igdb_sync_check(
    auth: tauri::State<'_, IgdbAuth>,
    ids: Vec<i64>,
    client_id: String,
    client_secret: String
) -> Result<Vec<(i64, Option<i64>)>, String> {
    let mut out = Vec::new();
    for chunk in ids.chunks(500) {
        let rows = igdb_post(
            &auth,
            "games",
            format!("fields id,updated_at; where id = ({}); limit 500;", idlist(chunk)),
            &client_id,
            &client_secret
        ).await?;
        for r in rows.as_array().cloned().unwrap_or_default() {
            if let Some(id) = r["id"].as_i64() {
                out.push((id, r["updated_at"].as_i64()));
            }
        }
    }
    Ok(out)
}

/// Everything the Add flow fetches (details + images + time to beat), for many games in ~3 requests.
#[tauri::command]
async fn igdb_import_batch(
    auth: tauri::State<'_, IgdbAuth>,
    ids: Vec<i64>,
    client_id: String,
    client_secret: String
) -> Result<Vec<Value>, String> {
    if ids.is_empty() {
        return Ok(vec![]);
    }
    let list = idlist(&ids);
    let n = ids.len();
    let rows = igdb_post(
        &auth,
        "games",
        format!(
            "fields name,summary,first_release_date,updated_at,game_type.type,game_status.status,franchises.name,genres.name,themes.name,player_perspectives.name,platforms.name,total_rating,total_rating_count,cover.image_id,cover.image_type,cover.width,cover.height,screenshots.image_id,screenshots.width,screenshots.height,videos.video_id,videos.name,artworks.image_id,artworks.image_type,artworks.width,artworks.height,involved_companies.developer,involved_companies.company.name; where id = ({list}); limit {n};"
        ),
        &client_id,
        &client_secret
    ).await?;
    let ttb = igdb_post(
        &auth,
        "game_time_to_beats",
        format!("fields game_id,hastily,normally,completely; where game_id = ({list}); limit {n};"),
        &client_id,
        &client_secret
    ).await.unwrap_or(Value::Null);
    let image_types = igdb_post(
        &auth,
        "image_types",
        "fields id,name; limit 100;".to_string(),
        &client_id,
        &client_secret
    ).await?;

    let mut out = Vec::new();
    for g in rows.as_array().cloned().unwrap_or_default() {
        let id = match g["id"].as_i64() {
            Some(v) => v,
            None => {
                continue;
            }
        };
        let t = ttb
            .as_array()
            .and_then(|a| a.iter().find(|x| x["game_id"].as_i64() == Some(id)))
            .cloned()
            .unwrap_or(Value::Null);
        let background_id = preferred_artwork_id(&g["artworks"], &image_types)
            .or_else(|| first_image_id(&g["artworks"]))
            .or_else(|| g["screenshots"][0]["image_id"].as_str());

        let mut images: Vec<Value> = Vec::new();
        {
            let mut push = |category: &str, v: &Value| {
                if let Some(image_id) = v["image_id"].as_str() {
                    images.push(
                        json!({
                        "category": category,
                        "imageId": image_id,
                        "imageType": image_type_name(&v["image_type"], &image_types),
                         "url": img(image_id, if category == "cover" { "cover_big_2x" } else { "1080p" }),
                        "width": v["width"],
                        "height": v["height"],
                    })
                    );
                }
            };
            push("cover", &g["cover"]);
            for a in g["artworks"].as_array().into_iter().flatten().take(100) {
                push("artwork", a);
            }
            for s in g["screenshots"].as_array().into_iter().flatten().take(100) {
                push("screenshot", s);
            }
        }
        let videos: Vec<IgdbVideo> = g["videos"]
            .as_array()
            .map(|a| {
                a.iter()
                    .filter_map(|v| {
                        Some(IgdbVideo {
                            video_id: v["video_id"].as_str()?.to_string(),
                            name: v["name"].as_str().map(String::from),
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();
        let game = IgdbGame {
            id,
            name: g["name"].as_str().unwrap_or("").to_string(),
            developer: developer_of(&g),
            release_ts: g["first_release_date"].as_i64(),
            description: g["summary"].as_str().map(String::from),
            genres: names(&g["genres"]),
            platforms: names(&g["platforms"]),
            rating: g["total_rating"].as_f64().map(|r| r.round() as i64),
            rating_count: g["total_rating_count"].as_i64(),
            time_avg: t["normally"].as_i64(),
            time_main: t["hastily"].as_i64(),
            time_full: t["completely"].as_i64(),
            cover: g["cover"]["image_id"].as_str().map(|i| img(i, "cover_big_2x")),
            background: background_id.map(|i| img(i, "1080p")),
            videos,
            screenshots: vec![],
            game_type: g["game_type"]["type"].as_str().map(String::from),
            game_status: g["game_status"]["status"].as_str().map(String::from),
            franchises: names(&g["franchises"]),
            themes: names(&g["themes"]),
            player_perspectives: names(&g["player_perspectives"]),
            storyline: None,
            similar_games: vec![],
            updated_at: g["updated_at"].as_i64(),
        };
        out.push(json!({ "game": game, "images": images }));
    }
    Ok(out)
}

/// Native "Save as…" dialog + write. Returns the chosen path, or None if the user cancelled.
#[tauri::command]
async fn save_text_file(
    app: tauri::AppHandle,
    default_name: String,
    contents: String,
    filter_name: String,
    ext: String
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let dialog = app
        .dialog()
        .file()
        .set_file_name(&default_name)
        .add_filter(&filter_name, &[ext.as_str()]);
    let picked = tauri::async_runtime
        ::spawn_blocking(move || dialog.blocking_save_file()).await
        .map_err(|e| e.to_string())?;
    let Some(file) = picked else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, contents).map_err(|e| e.to_string())?;
    Ok(Some(path.to_string_lossy().to_string()))
}

/// Games that belong to a bundle (IGDB stores this on the child: `bundles` = "bundles this game is part of").
#[tauri::command]
async fn igdb_bundle_contents(
    auth: tauri::State<'_, IgdbAuth>,
    id: i64,
    client_id: String,
    client_secret: String
) -> Result<Vec<Value>, String> {
    let rows = igdb_post(
        &auth,
        "games",
        format!(
            "fields name,summary,first_release_date,total_rating,total_rating_count,cover.image_id; where bundles = [{id}]; sort first_release_date asc; limit 50;"
        ),
        &client_id,
        &client_secret
    ).await?;
    Ok(discover_games(&rows).iter().map(discover_item).collect())
}

// --- Store import commands (desktop only; credentials never enter AppData) ---

#[tauri::command]
async fn stores_status(app: tauri::AppHandle, steam_connected: bool) -> Result<Value, String> {
    Ok(stores::status(&stores::read_credentials(&app)?, steam_connected))
}

#[tauri::command]
async fn stores_auth_url(store: String) -> Result<String, String> {
    stores::auth_url(&store)
}

#[tauri::command]
async fn stores_complete_auth(
    app: tauri::AppHandle,
    store: String,
    code: String,
    steam_connected: bool
) -> Result<Value, String> {
    stores::complete_auth(&app, &store, &code, steam_connected).await
}

#[tauri::command]
async fn stores_fetch(
    app: tauri::AppHandle,
    store: String,
    steam_key: Option<String>,
    steam_id: Option<String>
) -> Result<Vec<Value>, String> {
    let credentials = stores::read_credentials(&app)?;
    stores::fetch(&store, &credentials, steam_key.as_deref(), steam_id.as_deref()).await
}

#[tauri::command]
async fn stores_fetch_achievements(
    store: String,
    store_id: String,
    steam_key: Option<String>,
    steam_id: Option<String>
) -> Result<Value, String> {
    if store != "steam" {
        return Ok(json!({ "achieved": 0, "total": 0 }));
    }
    stores::achievements(steam_key.as_deref(), steam_id.as_deref(), &store_id).await
}

/// Direct IGDB `external_games` lookup by store uid. Tries the current field name, then the old one.
#[tauri::command]
async fn igdb_external_lookup(
    auth: tauri::State<'_, IgdbAuth>,
    uid: String,
    source: i64,
    client_id: String,
    client_secret: String
) -> Result<Option<i64>, String> {
    let escaped = uid.replace('"', "");
    let modern = format!(
        "fields game; where uid = \"{}\" & external_game_source = {}; limit 1;",
        escaped,
        source
    );
    let legacy = format!(
        "fields game; where uid = \"{}\" & category = {}; limit 1;",
        escaped,
        source
    );
    let rows = match igdb_post(&auth, "external_games", modern, &client_id, &client_secret).await {
        Ok(rows) => rows,
        Err(_) => igdb_post(&auth, "external_games", legacy, &client_id, &client_secret).await?,
    };
    Ok(
        rows
            .as_array()
            .and_then(|array| array.first())
            .and_then(|row| row.get("game"))
            .and_then(Value::as_i64)
    )
}

/// Drop characters that would break an IGDB string literal. Store ids are opaque, so this is safe.
fn igdb_literal(value: &str) -> String {
    value.trim().replace('"', "")
}

/// Normalize store/IGDB titles for tie-breaking. Epic sometimes returns `Rocket League R` where
/// the `R` is a mangled `®`, so a trailing standalone mark token is ignored as well as punctuation.
fn epic_name_key(value: &str) -> String {
    let mut tokens: Vec<&str> = value.split_whitespace().collect();
    if let Some(last) = tokens.last() {
        let clean = last.trim_matches(|c: char| !c.is_ascii_alphanumeric());
        if
            clean.eq_ignore_ascii_case("r") ||
            clean.eq_ignore_ascii_case("tm") ||
            clean.eq_ignore_ascii_case("c")
        {
            tokens.pop();
        }
    }
    tokens
        .into_iter()
        .collect::<String>()
        .to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect()
}

fn epic_names_match(left: &str, right: &str) -> bool {
    let a = epic_name_key(left);
    !a.is_empty() && a == epic_name_key(right)
}

fn epic_games_query(uid: &str) -> String {
    format!("fields id,name; where external_games.uid = \"{}\"; limit 10;", igdb_literal(uid))
}

fn epic_external_query(uid: &str) -> String {
    format!(
        "fields game,external_game_source,category,name; where uid = \"{}\"; limit 10;",
        igdb_literal(uid)
    )
}

/// Pick the IGDB id from `games` rows. The external uid is authoritative; names only break ties.
fn epic_pick_game(rows: &[Value], title: &str) -> Option<i64> {
    let ids: Vec<(i64, String)> = rows
        .iter()
        .filter_map(|row|
            Some((
                row.get("id")?.as_i64()?,
                row.get("name").and_then(Value::as_str).unwrap_or("").to_string(),
            ))
        )
        .collect();
    if ids.len() == 1 {
        return Some(ids[0].0);
    }
    let mut matches = ids
        .iter()
        .filter(|(_, name)| epic_names_match(name, title))
        .map(|(id, _)| *id);
    let first = matches.next()?;
    matches.all(|id| id == first).then_some(first)
}

/// Pick the IGDB id from `external_games` rows. Epic catalog ids are GUIDs, so a uid match is
/// authoritative even if IGDB tagged the row with a non-Epic source; Epic/legacy sources win ties.
fn epic_pick_external(rows: &[Value], title: &str) -> Option<i64> {
    let ids: Vec<(i64, String, bool)> = rows
        .iter()
        .filter_map(|row| {
            let game = row.get("game")?.as_i64()?;
            let source = row
                .get("external_game_source")
                .and_then(Value::as_i64)
                .or_else(|| row.get("category").and_then(Value::as_i64))
                .unwrap_or(-1);
            let name = row.get("name").and_then(Value::as_str).unwrap_or("").to_string();
            Some((game, name, source == 26 || source == 0))
        })
        .collect();

    // Prefer correctly-tagged Epic rows, then fall back to any GUID match.
    for epic_only in [true, false] {
        let candidates: Vec<&(i64, String, bool)> = ids
            .iter()
            .filter(|row| row.2 == epic_only)
            .collect();
        if candidates.len() == 1 {
            return Some(candidates[0].0);
        }
        if candidates.len() > 1 {
            let mut matches = candidates
                .iter()
                .filter(|row| row.1.is_empty() || epic_names_match(&row.1, title))
                .map(|row| row.0);
            if let Some(first) = matches.next() {
                if matches.all(|id| id == first) {
                    return Some(first);
                }
            }
        }
    }
    None
}

/// Resolve an Epic catalog item id straight to an IGDB game id. Epic's title can differ from
/// IGDB's, so the external id is authoritative and the name is only used to break ties.
#[tauri::command]
async fn igdb_epic_lookup(
    auth: tauri::State<'_, IgdbAuth>,
    uid: String,
    title: String,
    client_id: String,
    client_secret: String
) -> Result<Option<i64>, String> {
    if igdb_literal(&uid).is_empty() {
        return Ok(None);
    }

    if
        let Ok(rows) = igdb_post(
            &auth,
            "games",
            epic_games_query(&uid),
            &client_id,
            &client_secret
        ).await
    {
        if let Some(id) = rows.as_array().and_then(|array| epic_pick_game(array, &title)) {
            return Ok(Some(id));
        }
    }

    let rows = igdb_post(
        &auth,
        "external_games",
        epic_external_query(&uid),
        &client_id,
        &client_secret
    ).await?;
    Ok(rows.as_array().and_then(|array| epic_pick_external(array, &title)))
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct BacklogRecommendation {
    game_id: String,
    score: f64,
    similarity_score: f64,
    quality_score: f64,
    reasons: Vec<String>,
    similar_played_games: Vec<String>,
}

fn parse_ts(s: &str) -> Option<i64> {
    let s = s.trim();
    if s.is_empty() { return None; }
    // Accept YYYY-MM-DD or full ISO; parse date portion.
    let date = s.get(0..10)?;
    let parts: Vec<i64> = date.split('-').filter_map(|p| p.parse().ok()).collect();
    if parts.len() != 3 { return None; }
    let (y, m, d) = (parts[0], parts[1], parts[2]);
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) { return None; }
    // Days since epoch (civil date algorithm).
    let (y, m) = if m <= 2 { (y - 1, m + 9) } else { (y, m - 3) };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * m + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + doe - 719468;
    Some(days * 86_400)
}

fn last_touched_ts(g: &Value) -> i64 {
    ["lastPlayedAt", "activeSince", "finishedAt", "startedAt", "createdAt"]
        .iter()
        .filter_map(|k| g[k].as_str().and_then(parse_ts))
        .max()
        .unwrap_or(0)
}

fn game_features(g: &Value) -> Vec<String> {
    let mut out = Vec::new();
    let push_names = |out: &mut Vec<String>, prefix: &str, v: &Value| {
        if let Some(arr) = v.as_array() {
            for x in arr { if let Some(s) = x.as_str() { let t = s.trim(); if !t.is_empty() { out.push(format!("{prefix}:{t}")); } } }
        }
    };
    push_names(&mut out, "genre", &g["genres"]);
    if g["genres"].as_array().map(|a| a.is_empty()).unwrap_or(true) {
        if let Some(s) = g["genre"].as_str() {
            for part in s.split(',') { let t = part.trim(); if !t.is_empty() { out.push(format!("genre:{t}")); } }
        }
    }
    push_names(&mut out, "theme", &g["themes"]);
    push_names(&mut out, "perspective", &g["playerPerspectives"]);
    if let Some(s) = g["gameType"].as_str() { let t = s.trim(); if !t.is_empty() { out.push(format!("type:{t}")); } }
    out.sort();
    out.dedup();
    out
}

fn normalize_profile(map: &HashMap<String, f64>) -> HashMap<String, f64> {
    let max = map.values().copied().fold(0.0_f64, f64::max);
    if max <= 0.0 { return HashMap::new(); }
    map.iter().map(|(k, v)| (k.clone(), (v / max).clamp(0.0, 1.0))).collect()
}

#[tauri::command]
async fn get_backlog_recommendations(
    database: tauri::State<'_, Database>,
    limit: Option<usize>
) -> Result<Vec<BacklogRecommendation>, String> {
    let limit = limit.unwrap_or(6).clamp(1, 20);
    let json: Option<String> = {
        let connection = database.0.lock().map_err(|_| "Database lock failed".to_string())?;
        connection
            .query_row("SELECT data_json FROM app_state WHERE id = 1", [], |row| { row.get(0) })
            .optional()
            .map_err(|error| error.to_string())?
    };
    let Some(json) = json else { return Ok(vec![]); };
    let data: Value = serde_json::from_str(&json).map_err(|e| e.to_string())?;
    let games = data["games"].as_array().cloned().unwrap_or_default();
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);

    let is_history = |g: &Value| {
        let status = g["status"].as_str().unwrap_or("");
        matches!(status, "Completed" | "Playing" | "Abandoned" | "On hold")
            || g["rating"].as_f64().is_some()
            || g["startedAt"].as_str().is_some()
            || g["finishedAt"].as_str().is_some()
            || g["lastPlayedAt"].as_str().is_some()
    };

    let mut long_raw: HashMap<String, f64> = HashMap::new();
    let mut recent_raw: HashMap<String, f64> = HashMap::new();
    for g in &games {
        if !is_history(g) { continue; }
        let rating = g["rating"].as_f64().filter(|r| *r > 0.0);
        let r = rating.map(|v| (v / 10.0).clamp(0.0, 1.0)).unwrap_or(0.5);
        let days = ((now - last_touched_ts(g)).max(0) as f64) / 86_400.0;
        let t = 2.0_f64.powf(-days / 60.0);
        let w_long = r;
        let w_recent = r * t;
        for f in game_features(g) {
            *long_raw.entry(f.clone()).or_insert(0.0) += w_long;
            *recent_raw.entry(f).or_insert(0.0) += w_recent;
        }
    }
    let long_p = normalize_profile(&long_raw);
    let recent_p = normalize_profile(&recent_raw);
    let has_profile = !long_p.is_empty() || !recent_p.is_empty();

    let mut candidates: Vec<(f64, f64, f64, Vec<String>, Vec<String>, String, Value)> = Vec::new();
    for g in &games {
        let status = g["status"].as_str().unwrap_or("");
        if status != "Backlog" { continue; }
        let gid = g["id"].as_str().unwrap_or("").to_string();
        if gid.is_empty() { continue; }
        let feats = game_features(g);
        let feat_set: HashSet<String> = feats.iter().cloned().collect();

        let mut sim_sum = 0.0;
        let mut sim_w = 0.0;
        let mut matched: Vec<(f64, String)> = Vec::new();
        for f in &feats {
            let lp = long_p.get(f).copied().unwrap_or(0.0);
            let rp = recent_p.get(f).copied().unwrap_or(0.0);
            let pref = 0.7 * lp + 0.3 * rp;
            let weight = 1.0 + pref;
            sim_sum += weight * pref;
            sim_w += weight;
            if pref > 0.15 { matched.push((pref, f.clone())); }
        }
        let similarity = if sim_w > 0.0 { (sim_sum / sim_w).clamp(0.0, 1.0) } else { 0.0 };

        let igdb_rating = g["igdbRating"].as_f64().unwrap_or(0.0);
        let igdb_count = g["igdbRatingCount"].as_f64().unwrap_or(0.0);
        let quality = if igdb_rating > 0.0 && igdb_count > 0.0 {
            (bayes(igdb_rating, igdb_count, 50.0, 72.0) / 100.0).clamp(0.0, 1.0)
        } else if igdb_rating > 0.0 { (igdb_rating / 100.0).clamp(0.0, 1.0) } else { 0.45 };

        // Small diversity/exploration bonus for candidates with at least some overlap but not identical.
        let diversity = if has_profile {
            let overlap = feats.iter().filter(|f| long_p.contains_key(*f) || recent_p.contains_key(*f)).count() as f64;
            let total = feats.len().max(1) as f64;
            let ratio = overlap / total;
            if ratio > 0.2 && ratio < 0.95 { 0.15 } else if ratio >= 0.95 { 0.05 } else { 0.02 }
        } else { 0.0 };

        let (ws, wq, wd) = if has_profile { (0.70, 0.20, 0.10) } else { (0.0, 0.85, 0.15) };
        let final_score = ws * similarity + wq * quality + wd * diversity;

        matched.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
        let mut reasons: Vec<String> = Vec::new();
        for (_, f) in matched.iter().take(3) {
            if let Some((cat, name)) = f.split_once(':') {
                let label = match cat { "genre" => "genre", "theme" => "theme", "perspective" => "perspective", "type" => "type", _ => cat };
                reasons.push(format!("Matches your {label} preference: {name}"));
            }
        }
        if reasons.is_empty() && has_profile { reasons.push("A good quality pick to explore from your backlog".to_string()); }
        if !has_profile { reasons.push("Ranked by game quality (add ratings for personalized picks)".to_string()); }

        // Find similar played games that contributed most.
        let mut contrib: Vec<(f64, String)> = Vec::new();
        for pg in &games {
            if !is_history(pg) { continue; }
            let pid = pg["id"].as_str().unwrap_or("").to_string();
            if pid.is_empty() || pid == gid { continue; }
            let pfeats = game_features(pg);
            let mut overlap_score = 0.0;
            for f in &pfeats {
                if feat_set.contains(f) {
                    let lp = long_p.get(f).copied().unwrap_or(0.0);
                    let rp = recent_p.get(f).copied().unwrap_or(0.0);
                    overlap_score += 0.7 * lp + 0.3 * rp;
                }
            }
            let pr = pg["rating"].as_f64().unwrap_or(5.0) / 10.0;
            overlap_score *= 0.5 + 0.5 * pr;
            if overlap_score > 0.0 { contrib.push((overlap_score, pid)); }
        }
        contrib.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
        let similar_played_games: Vec<String> = contrib.into_iter().take(4).map(|(_, id)| id).collect();

        candidates.push((final_score, similarity, quality, reasons, similar_played_games, gid, g.clone()));
    }

    // Sort by score desc, apply light diversity: avoid 3 same dominant genre in a row.
    candidates.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
    let mut pool: Vec<(String, String, f64, f64, f64, Vec<String>, Vec<String>)> = candidates
        .into_iter()
        .map(|(s, sim, q, reasons, similar, gid, g)| {
            let dom = game_features(&g).into_iter().find(|f| f.starts_with("genre:")).unwrap_or_default();
            (gid, dom, s, sim, q, reasons, similar)
        })
        .collect();
    let mut out: Vec<BacklogRecommendation> = Vec::new();
    let mut tail_genres: Vec<String> = Vec::new();
    while !pool.is_empty() && out.len() < limit {
        let blocked = |g: &str| tail_genres.len() >= 2 && tail_genres[tail_genres.len() - 1] == g && tail_genres[tail_genres.len() - 2] == g && !g.is_empty();
        let pick = pool.iter().position(|(_, dom, _, _, _, _, _)| !blocked(dom)).unwrap_or(0);
        let (gid, dom, s, sim, q, reasons, similar) = pool.remove(pick);
        tail_genres.push(dom);
        out.push(BacklogRecommendation { game_id: gid, score: s, similarity_score: sim, quality_score: q, reasons, similar_played_games: similar });
    }
    Ok(out)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder
        ::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let path = app.path().app_data_dir()?.join("lost-in-sync.sqlite");
            std::fs::create_dir_all(path.parent().expect("database path has a parent"))?;
            let connection = Connection::open(path)?;
            migrate(&connection)?;
            app.manage(Database(Mutex::new(connection)));
            app.manage(IgdbAuth(tauri::async_runtime::Mutex::new(None)));
            Ok(())
        })
        .invoke_handler(
            tauri::generate_handler![
                load_app_data,
                save_app_data,
                get_backlog_recommendations,
                franchise_cache_load,
                franchise_cache_save,
                images_path,
                database_path,
                store_image,
                delete_images,
                igdb_search,
                igdb_details,
                igdb_images,
                igdb_series,
                igdb_franchise,
                igdb_games_by_ids,
                igdb_bundle_contents,
                igdb_discover,
                igdb_discover_feed,
                igdb_platforms,
                igdb_external_games,
                igdb_sync_check,
                igdb_import_batch,
                save_text_file,
                stores_status,
                stores_auth_url,
                stores_complete_auth,
                stores_fetch,
                stores_fetch_achievements,
                igdb_external_lookup,
                igdb_epic_lookup
            ]
        )
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}

#[cfg(test)]
mod tests {
    use super::{
        epic_external_query,
        epic_games_query,
        epic_name_key,
        epic_names_match,
        epic_pick_external,
        epic_pick_game,
    };
    use serde_json::json;

    #[test]
    fn epic_name_normalization_handles_mangled_trademark() {
        assert_eq!(epic_name_key("Rocket League R"), "rocketleague");
        assert_eq!(epic_name_key("Rocket League®"), "rocketleague");
        assert_eq!(epic_name_key("Monster Hunter"), "monsterhunter");
        assert!(epic_names_match("Rocket League R", "Rocket League"));
    }

    #[test]
    fn epic_games_query_filters_by_external_uid() {
        assert_eq!(
            epic_games_query("abc-123"),
            "fields id,name; where external_games.uid = \"abc-123\"; limit 10;"
        );
    }

    #[test]
    fn epic_external_query_looks_up_by_uid() {
        assert_eq!(
            epic_external_query("abc-123"),
            "fields game,external_game_source,category,name; where uid = \"abc-123\"; limit 10;"
        );
    }

    #[test]
    fn epic_pick_game_accepts_a_unique_uid_link() {
        let rows = vec![json!({ "id": 100, "name": "Rocket League" })];
        assert_eq!(epic_pick_game(&rows, "Rocket League R"), Some(100));
        let ambiguous = vec![json!({ "id": 1, "name": "A" }), json!({ "id": 2, "name": "B" })];
        assert_eq!(epic_pick_game(&ambiguous, "Rocket League R"), None);
    }

    #[test]
    fn epic_pick_external_accepts_legacy_and_modern_sources() {
        let modern = vec![
            json!({ "game": 42, "external_game_source": 26, "name": "Rocket League" })
        ];
        assert_eq!(epic_pick_external(&modern, "Rocket League R"), Some(42));
        let legacy = vec![json!({ "game": 42, "category": 0, "name": "Rocket League" })];
        assert_eq!(epic_pick_external(&legacy, "Rocket League R"), Some(42));
        let other = vec![json!({ "game": 99, "external_game_source": 1, "name": "Rocket League" })];
        assert_eq!(epic_pick_external(&other, "Rocket League R"), Some(99));
        // Correctly tagged Epic rows still win when both sources share the same uid.
        let mixed = vec![
            json!({ "game": 99, "external_game_source": 1, "name": "Rocket League" }),
            json!({ "game": 42, "external_game_source": 26, "name": "Rocket League" })
        ];
        assert_eq!(epic_pick_external(&mixed, "Rocket League R"), Some(42));
    }
}
