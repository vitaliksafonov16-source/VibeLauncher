#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde_json::{json, Value};
use std::env;
use std::fs;
use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;
#[cfg(windows)]
use std::os::windows::process::CommandExt;

fn data_root() -> PathBuf {
    if let Ok(custom) = env::var("VIBE_TAURI_DATA").or_else(|_| env::var("VIBE_DATA_DIR")) {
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
    let mods_off = root.join("mods.off");
    let off_count = fs::read_dir(&mods_off)
        .map(|entries| entries.flatten().count())
        .unwrap_or(0);
    let mods_count = result["mods"]["count"].as_u64().unwrap_or(0);
    result["modsEnabled"] = json!(mods_count > 0 || off_count == 0);
    result["modsOff"] = json!({ "path": mods_off.to_string_lossy(), "count": off_count });
    result
}

#[tauri::command]
fn toggle_mods(version_id: String, game_dir: String, enabled: bool) -> Result<Value, String> {
    let instance = PathBuf::from(&game_dir).join("instances").join(&version_id);
    let mods = instance.join("mods");
    let off = instance.join("mods.off");
    if enabled {
        if mods.is_dir() && fs::read_dir(&mods).map(|mut e| e.next().is_some()).unwrap_or(false) {
            return Ok(json!({ "enabled": true, "moved": false }));
        }
        if off.is_dir() {
            if mods.is_dir() {
                let _ = fs::remove_dir(&mods);
            }
            fs::rename(&off, &mods).map_err(|error| error.to_string())?;
            return Ok(json!({ "enabled": true, "moved": true }));
        }
        return Err("Папка mods.off не найдена.".into());
    }
    if mods.is_dir() {
        if off.is_dir() {
            fs::remove_dir_all(&off).map_err(|error| error.to_string())?;
        }
        fs::rename(&mods, &off).map_err(|error| error.to_string())?;
        return Ok(json!({ "enabled": false, "moved": true }));
    }
    Ok(json!({ "enabled": false, "moved": false }))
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

#[derive(Default)]
struct AppState {
    child: Mutex<Option<Child>>,
}

fn rule_matches(rule: &Value) -> bool {
    if let Some(os) = rule.get("os") {
        if let Some(name) = os.get("name").and_then(Value::as_str) {
            if name != "windows" {
                return false;
            }
        }
        if let Some(arch) = os.get("arch").and_then(Value::as_str) {
            if arch != "x86_64" && arch != "x64" && arch != "amd64" {
                return false;
            }
        }
    }
    if let Some(features) = rule.get("features").and_then(Value::as_object) {
        for value in features.values() {
            if value.as_bool().unwrap_or(false) {
                return false;
            }
        }
    }
    true
}

fn rules_allow(value: &Value) -> bool {
    let Some(rules) = value.get("rules").and_then(Value::as_array) else {
        return true;
    };
    let mut allowed = false;
    for rule in rules {
        if rule_matches(rule) {
            allowed = rule.get("action").and_then(Value::as_str) == Some("allow");
        }
    }
    allowed
}

fn append_argument(value: &Value, target: &mut Vec<String>) {
    match value {
        Value::String(text) => target.push(text.clone()),
        Value::Array(items) => {
            for item in items {
                append_argument(item, target);
            }
        }
        Value::Object(map) => {
            if rules_allow(value) {
                if let Some(inner) = map.get("value") {
                    append_argument(inner, target);
                }
            }
        }
        _ => {}
    }
}

fn maven_relative(name: &str) -> Option<String> {
    let parts: Vec<&str> = name.split(':').collect();
    if parts.len() < 3 {
        return None;
    }
    let group = parts[0].replace('.', "/");
    let artifact = parts[1];
    let version = parts[2];
    let classifier = parts.get(3).map(|value| format!("-{value}")).unwrap_or_default();
    Some(format!("{group}/{artifact}/{version}/{artifact}-{version}{classifier}.jar"))
}

fn library_relative(library: &Value) -> Option<String> {
    if let Some(path) = library
        .get("downloads")
        .and_then(|downloads| downloads.get("artifact"))
        .and_then(|artifact| artifact.get("path"))
        .and_then(Value::as_str)
    {
        return Some(path.to_string());
    }
    library.get("name").and_then(Value::as_str).and_then(maven_relative)
}

fn collect_classpath(metadata: &Value, libraries: &Path, classpath: &mut Vec<String>) {
    let Some(items) = metadata.get("libraries").and_then(Value::as_array) else {
        return;
    };
    for library in items {
        if !rules_allow(library) {
            continue;
        }
        if let Some(relative) = library_relative(library) {
            let path = libraries.join(relative);
            let text = path.to_string_lossy().to_string();
            if !classpath.contains(&text) {
                classpath.push(text);
            }
        }
    }
}

fn java_executable(root: &Path, major: u64) -> String {
    let mut fallback = None;
    if let Ok(entries) = fs::read_dir(root.join("runtimes")) {
        for entry in entries.flatten() {
            let exe = entry.path().join("bin").join("java.exe");
            if !exe.is_file() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_lowercase();
            if name.contains(&major.to_string()) {
                return exe.to_string_lossy().to_string();
            }
            fallback = Some(exe.to_string_lossy().to_string());
        }
    }
    fallback.unwrap_or_else(|| "java".to_string())
}

fn local_username(root: &Path) -> Option<String> {
    let conn = rusqlite::Connection::open_with_flags(
        root.join("launcher.db"),
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
    )
    .ok()?;
    conn.query_row(
        "SELECT username FROM users ORDER BY last_login_at DESC, id DESC LIMIT 1",
        [],
        |row| row.get(0),
    )
    .ok()
}

fn replace_placeholders(value: &str, replacements: &[(&str, &str)]) -> String {
    let mut result = value.to_string();
    for (from, to) in replacements {
        result = result.replace(from, to);
    }
    result
}

#[tauri::command]
fn launch_game(
    state: State<'_, AppState>,
    version_id: String,
    game_dir: String,
) -> Result<Value, String> {
    let root = PathBuf::from(&game_dir);
    let version_dir = root.join("versions").join(&version_id);
    let base_file = version_dir.join(format!("{version_id}.json"));
    let base: Value = read_json_file(&base_file).ok_or_else(|| "Версия Minecraft не найдена.".to_string())?;
    if !version_dir.join(format!("{version_id}.jar")).is_file() {
        return Err("Клиент версии не установлен.".into());
    }
    let username = local_username(&root).ok_or_else(|| "Нет локального аккаунта. Сначала войди в 4.0.0.".to_string())?;
    let profile = read_json_file(&version_dir.join("vibelauncher-fabric.json"))
        .and_then(|value| value.get("profile").cloned());

    let mut child_guard = state.child.lock().map_err(|_| "Не удалось получить состояние запуска.".to_string())?;
    if let Some(child) = child_guard.as_mut() {
        if child.try_wait().map_err(|error| error.to_string())?.is_none() {
            return Err("Minecraft уже запущен.".into());
        }
    }
    *child_guard = None;

    let game_cwd = {
        let instance = root.join("instances").join(&version_id);
        if instance.is_dir() { instance } else { root.clone() }
    };
    let natives = version_dir.join("natives");
    if !natives.is_dir() {
        return Err(format!("Папка natives не найдена: {}", natives.display()));
    }
    let libraries = root.join("libraries");
    let mut classpath = Vec::new();
    collect_classpath(&base, &libraries, &mut classpath);
    if let Some(profile) = profile.as_ref() {
        collect_classpath(profile, &libraries, &mut classpath);
    }
    classpath.push(version_dir.join(format!("{version_id}.jar")).to_string_lossy().to_string());

    let assets = root.join("assets");
    let libraries_text = libraries.to_string_lossy().to_string();
    let asset_index = base.get("assets").and_then(Value::as_str).unwrap_or("legacy");
    let version_type = base.get("type").and_then(Value::as_str).unwrap_or("release");
    let main_class = profile
        .as_ref()
        .and_then(|profile| profile.get("mainClass"))
        .and_then(Value::as_str)
        .or_else(|| base.get("mainClass").and_then(Value::as_str))
        .ok_or_else(|| "В версии нет mainClass.".to_string())?;
    let major = base
        .get("javaVersion")
        .and_then(|java| java.get("majorVersion"))
        .and_then(Value::as_u64)
        .unwrap_or(21);
    let java = java_executable(&root, major);
    let classpath_text = classpath.join(";");
    let natives_text = natives.to_string_lossy().to_string();
    let game_text = game_cwd.to_string_lossy().to_string();
    let assets_text = assets.to_string_lossy().to_string();
    let uuid = "00000000-0000-3000-8000-000000000000";
    let replacements = [
        ("${auth_player_name}", username.as_str()),
        ("${version_name}", version_id.as_str()),
        ("${game_directory}", game_text.as_str()),
        ("${assets_root}", assets_text.as_str()),
        ("${assets_index_name}", asset_index),
        ("${auth_uuid}", uuid),
        ("${auth_access_token}", "0"),
        ("${clientid}", ""),
        ("${auth_xuid}", ""),
        ("${user_type}", "legacy"),
        ("${version_type}", version_type),
        ("${natives_directory}", natives_text.as_str()),
        ("${launcher_name}", "VibeLauncher"),
        ("${launcher_version}", "5.0.0-alpha"),
        ("${classpath}", classpath_text.as_str()),
        ("${classpath_separator}", ";"),
        ("${library_directory}", libraries_text.as_str()),
    ];

    let mut jvm = Vec::new();
    if let Some(profile) = profile.as_ref() {
        if let Some(arguments) = profile.get("arguments").and_then(|a| a.get("jvm")) {
            append_argument(arguments, &mut jvm);
        }
    }
    if let Some(arguments) = base.get("arguments").and_then(|a| a.get("jvm")) {
        append_argument(arguments, &mut jvm);
    }
    let mut jvm: Vec<String> = jvm
        .into_iter()
        .map(|argument| replace_placeholders(&argument, &replacements))
        .collect();
    if !jvm.iter().any(|argument| argument == "-cp" || argument == "-classpath") {
        jvm.push("-cp".into());
        jvm.push(classpath_text.clone());
    }
    jvm.push(format!("-Djava.library.path={natives_text}"));

    let mut game_args = Vec::new();
    if let Some(arguments) = base.get("arguments").and_then(|a| a.get("game")) {
        append_argument(arguments, &mut game_args);
    }
    if let Some(profile) = profile.as_ref() {
        if let Some(arguments) = profile.get("arguments").and_then(|a| a.get("game")) {
            append_argument(arguments, &mut game_args);
        }
    }
    game_args = game_args
        .into_iter()
        .map(|argument| replace_placeholders(&argument, &replacements))
        .collect();

    let log_dir = root.join("logs");
    fs::create_dir_all(&log_dir).map_err(|error| error.to_string())?;
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let log_path = log_dir.join(format!("tauri-{version_id}-{stamp}.log"));
    let mut log = File::create(&log_path).map_err(|error| error.to_string())?;
    writeln!(log, "[VibeLauncher Tauri] version={version_id} java={java}").map_err(|error| error.to_string())?;
    writeln!(log, "[VibeLauncher Tauri] gameDir={game_text}").map_err(|error| error.to_string())?;
    writeln!(log, "[VibeLauncher Tauri] account={username}").map_err(|error| error.to_string())?;
    let stderr = log.try_clone().map_err(|error| error.to_string())?;

    let mut command = Command::new(&java);
    command.args(&jvm).arg(main_class).args(&game_args).current_dir(&game_cwd);
    command.stdout(Stdio::from(log)).stderr(Stdio::from(stderr));
    #[cfg(windows)]
    command.creation_flags(0x08000000);

    let child = command.spawn().map_err(|error| format!("Не удалось запустить Java: {error}"))?;
    let pid = child.id();
    *child_guard = Some(child);

    Ok(json!({
        "pid": pid,
        "versionId": version_id,
        "java": java,
        "log": log_path.to_string_lossy(),
        "gameDir": game_text,
    }))
}

#[tauri::command]
fn launch_status(state: State<'_, AppState>) -> Value {
    let Ok(mut guard) = state.child.lock() else {
        return json!({ "running": false });
    };
    let Some(child) = guard.as_mut() else {
        return json!({ "running": false });
    };
    match child.try_wait() {
        Ok(Some(status)) => {
            let code = status.code();
            *guard = None;
            json!({ "running": false, "exitCode": code })
        }
        Ok(None) => json!({ "running": true, "pid": child.id() }),
        Err(error) => json!({ "running": false, "error": error.to_string() }),
    }
}

#[tauri::command]
fn launch_stop(state: State<'_, AppState>) -> Result<(), String> {
    let mut guard = state.child.lock().map_err(|_| "Нет состояния запуска.".to_string())?;
    if let Some(child) = guard.as_mut() {
        let _ = Command::new("taskkill")
            .args(["/PID", &child.id().to_string(), "/T", "/F"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
        let _ = child.kill();
    }
    *guard = None;
    Ok(())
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
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            app_info,
            load_dashboard,
            save_settings,
            open_path,
            instance_scan,
            toggle_mods,
            skins_list,
            launch_game,
            launch_status,
            launch_stop
        ])
        .run(tauri::generate_context!())
        .expect("error while running VibeLauncher Alpha");
}
