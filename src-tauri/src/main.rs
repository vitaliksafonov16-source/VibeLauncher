#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde_json::{json, Value};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

fn data_root() -> PathBuf {
    if let Ok(custom) = env::var("VIBE_TAURI_DATA") {
        return PathBuf::from(custom);
    }
    // A build launched from src-tauri/target/release must still find the
    // portable data folder that belongs to the 4.0.0 checkout.
    for start in [env::current_exe().ok().and_then(|p| p.parent().map(Path::to_path_buf)), env::current_dir().ok()].into_iter().flatten() {
        let mut probe = Some(start);
        for _ in 0..6 {
            let Some(dir) = probe else { break };
            let data = dir.join("data");
            if data.join("launcher.db").is_file() || data.join("config").is_dir() {
                return data;
            }
            probe = dir.parent().map(Path::to_path_buf);
        }
    }
    let candidates = vec![
        dirs::data_dir().map(|p| p.join("VibeLauncher")),
        dirs::data_local_dir().map(|p| p.join("VibeLauncher").join("data")),
        env::current_exe().ok().and_then(|p| p.parent().map(|d| d.join("data"))),
        env::current_dir().ok().map(|p| p.join("data")),
    ];
    for candidate in candidates.into_iter().flatten() {
        if candidate.join("launcher.db").is_file() || candidate.join("config").is_dir() {
            return candidate;
        }
    }
    dirs::data_dir()
        .map(|p| p.join("VibeLauncher"))
        .unwrap_or_else(|| PathBuf::from("VibeLauncher"))
}

fn read_json_file(path: &Path) -> Option<Value> {
    let text = fs::read_to_string(path).ok()?;
    serde_json::from_str(&text).ok()
}

fn read_settings(root: &Path) -> Value {
    if let Ok(conn) = rusqlite::Connection::open_with_flags(
        root.join("launcher.db"),
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
    ) {
        let row: Result<String, _> = conn.query_row(
            "SELECT value FROM settings WHERE key = 'settings'",
            [],
            |row| row.get(0),
        );
        if let Ok(text) = row {
            if let Ok(value) = serde_json::from_str::<Value>(&text) {
                return value;
            }
        }
    }
    read_json_file(&root.join("config").join("settings.json")).unwrap_or_else(|| json!({}))
}

fn game_dir(root: &Path, settings: &Value) -> PathBuf {
    settings
        .get("gameDir")
        .and_then(Value::as_str)
        .filter(|value| !value.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| root.to_path_buf())
}

fn accounts(root: &Path) -> Vec<Value> {
    let db = root.join("launcher.db");
    if !db.is_file() {
        return vec![];
    }
    let Ok(conn) = rusqlite::Connection::open_with_flags(
        db,
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
    ) else {
        return vec![];
    };
    let Ok(mut statement) = conn.prepare(
        "SELECT username, created_at, last_login_at FROM users ORDER BY last_login_at DESC, id DESC",
    ) else {
        return vec![];
    };
    let rows = statement.query_map([], |row| {
        Ok(json!({
            "username": row.get::<_, String>(0)?,
            "createdAt": row.get::<_, Option<String>>(1)?.unwrap_or_default(),
            "lastLoginAt": row.get::<_, Option<String>>(2)?.unwrap_or_default(),
        }))
    });
    match rows {
        Ok(rows) => rows.filter_map(Result::ok).collect(),
        Err(_) => vec![],
    }
}

fn versions(_root: &Path, game: &Path) -> Vec<Value> {
    let versions_dir = game.join("versions");
    let mut result = vec![];
    let Ok(entries) = fs::read_dir(&versions_dir) else {
        return result;
    };
    for entry in entries.flatten() {
        if !entry.path().is_dir() {
            continue;
        }
        let id = entry.file_name().to_string_lossy().to_string();
        let json_path = entry.path().join(format!("{id}.json"));
        let data = read_json_file(&json_path).unwrap_or_else(|| json!({}));
        let jar = entry.path().join(format!("{id}.jar")).is_file();
        let marker = entry.path().join("vibelauncher-install.json").is_file();
        result.push(json!({
            "id": id,
            "type": data.get("type").and_then(Value::as_str).unwrap_or("unknown"),
            "releaseTime": data.get("releaseTime").and_then(Value::as_str).unwrap_or(""),
            "installed": jar && marker,
            "path": entry.path().to_string_lossy(),
        }));
    }
    result.sort_by(|a, b| b["releaseTime"].as_str().unwrap_or("").cmp(a["releaseTime"].as_str().unwrap_or("")));
    result
}

fn java_runtimes(root: &Path) -> Vec<Value> {
    let mut result = vec![];
    let runtimes = root.join("runtimes");
    let Ok(entries) = fs::read_dir(runtimes) else {
        return result;
    };
    for entry in entries.flatten() {
        let exe = entry.path().join("bin").join("java.exe");
        if !exe.is_file() {
            continue;
        }
        result.push(json!({
            "name": entry.file_name().to_string_lossy(),
            "path": exe.to_string_lossy(),
        }));
    }
    result
}

fn dashboard(root: &Path) -> Value {
    let settings = read_settings(root);
    let game = game_dir(root, &settings);
    json!({
        "name": "VibeLauncher",
        "version": "5.0.0-alpha",
        "engine": "Tauri 2 + Rust",
        "dataRoot": root.to_string_lossy(),
        "gameDir": game.to_string_lossy(),
        "settings": settings,
        "accounts": accounts(root),
        "versions": versions(root, &game),
        "java": java_runtimes(root),
    })
}

#[tauri::command]
fn instance_scan(version_id: String, game_dir: String) -> Value {
    let root = PathBuf::from(&game_dir).join("instances").join(&version_id);
    let mut result = json!({ "versionId": version_id, "instancePath": root.to_string_lossy() });
    for (name, folder) in [
        ("mods", "mods"),
        ("shaderpacks", "shaderpacks"),
        ("resourcepacks", "resourcepacks"),
        ("saves", "saves"),
    ] {
        let dir = root.join(folder);
        let count = fs::read_dir(&dir)
            .map(|entries| entries.flatten().count())
            .unwrap_or(0);
        result[name] = json!({ "path": dir.to_string_lossy(), "count": count });
    }
    result
}

#[tauri::command]
fn skins_list(root: String) -> Vec<Value> {
    let dir = PathBuf::from(root).join("skins");
    let Ok(entries) = fs::read_dir(dir) else {
        return vec![];
    };
    entries
        .flatten()
        .filter(|entry| entry.path().extension().map(|e| e.eq_ignore_ascii_case("png")).unwrap_or(false))
        .map(|entry| json!({
            "name": entry.file_name().to_string_lossy(),
            "size": entry.metadata().map(|m| m.len()).unwrap_or(0),
        }))
        .collect()
}

#[tauri::command]
fn app_info() -> Value {
    let root = data_root();
    let settings = read_settings(&root);
    let game = game_dir(&root, &settings);
    json!({
        "name": "VibeLauncher",
        "version": "5.0.0-alpha",
        "engine": "Tauri 2 + Rust",
        "dataRoot": root.to_string_lossy(),
        "gameDir": game.to_string_lossy(),
    })
}

#[tauri::command]
fn load_dashboard() -> Result<Value, String> {
    let root = data_root();
    Ok(dashboard(&root))
}

#[tauri::command]
fn save_settings(patch: Value) -> Result<Value, String> {
    let root = data_root();
    let config = root.join("config");
    fs::create_dir_all(&config).map_err(|error| error.to_string())?;
    let file = config.join("settings.json");
    let mut settings = read_settings(&root);
    if let (Some(target), Some(source)) = (settings.as_object_mut(), patch.as_object()) {
        for (key, value) in source {
            target.insert(key.clone(), value.clone());
        }
    }
    let text = serde_json::to_string_pretty(&settings).map_err(|error| error.to_string())?;
    fs::write(&file, text).map_err(|error| error.to_string())?;
    if let Ok(conn) = rusqlite::Connection::open(root.join("launcher.db")) {
        let _ = conn.execute(
            "INSERT INTO settings (key, value) VALUES ('settings', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [serde_json::to_string(&settings).map_err(|error| error.to_string())?],
        );
    }
    Ok(settings)
}

#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    let target = PathBuf::from(&path);
    if !target.exists() {
        return Err("Путь не существует.".into());
    }
    Command::new("explorer")
        .arg(&target)
        .spawn()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            app_info,
            load_dashboard,
            save_settings,
            open_path,
            instance_scan,
            skins_list
        ])
        .run(tauri::generate_context!())
        .expect("error while running VibeLauncher Alpha");
}
