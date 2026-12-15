use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// Normalize a tool-result payload (string | array | object) into the
/// `PiContentBlock[]` array the frontend renders in a tool card.
pub(super) fn normalize_content(v: &Value) -> Value {
    match v {
        Value::String(s) => json!([{ "type": "text", "text": s }]),
        Value::Array(items) => {
            let blocks: Vec<Value> = items
                .iter()
                .map(|it| match it {
                    Value::String(s) => json!({ "type": "text", "text": s }),
                    Value::Object(o) => {
                        if o.get("type").and_then(|t| t.as_str()) == Some("text") {
                            it.clone()
                        } else if matches!(
                            o.get("type").and_then(|t| t.as_str()),
                            Some(
                                "image"
                                    | "input_image"
                                    | "inputImage"
                                    | "input_file"
                                    | "inputFile"
                                    | "file"
                            )
                        ) {
                            json!({ "type": "text", "text": "[Media returned to agent]" })
                        } else if let Some(t) = o.get("text").and_then(|t| t.as_str()) {
                            json!({ "type": "text", "text": t })
                        } else {
                            json!({ "type": "text", "text": it.to_string() })
                        }
                    }
                    other => json!({ "type": "text", "text": other.to_string() }),
                })
                .collect();
            Value::Array(blocks)
        }
        Value::Object(object)
            if matches!(
                object.get("type").and_then(Value::as_str),
                Some("image" | "input_image" | "inputImage" | "input_file" | "inputFile" | "file")
            ) =>
        {
            // Keep binary tool observations out of the transcript. Receiving
            // media is not an instruction to deliver it to the user.
            json!([{ "type": "text", "text": "[Media returned to agent]" }])
        }
        Value::Null => json!([]),
        other => json!([{ "type": "text", "text": other.to_string() }]),
    }
}

pub(super) const TOOL_OUTPUT_FLUSH_INTERVAL: Duration = Duration::from_millis(50);
pub(super) const TOOL_OUTPUT_PREVIEW_BYTES: usize = 64 * 1024;
pub(super) const TOOL_OUTPUT_PENDING_BYTES: usize = 32 * 1024;
pub(super) const TOOL_OUTPUT_OMISSION_MARKER: &str = "\n… output omitted …\n";

fn utf8_prefix(value: &str, max_bytes: usize) -> &str {
    let mut end = value.len().min(max_bytes);
    while end > 0 && !value.is_char_boundary(end) {
        end -= 1;
    }
    &value[..end]
}

pub(super) fn utf8_suffix(value: &str, max_bytes: usize) -> &str {
    let mut start = value.len().saturating_sub(max_bytes);
    while start < value.len() && !value.is_char_boundary(start) {
        start += 1;
    }
    &value[start..]
}

pub(super) fn bounded_tool_output_preview(value: &str) -> (String, bool) {
    if value.len() <= TOOL_OUTPUT_PREVIEW_BYTES {
        return (value.to_string(), false);
    }
    let available = TOOL_OUTPUT_PREVIEW_BYTES.saturating_sub(TOOL_OUTPUT_OMISSION_MARKER.len());
    let head = available / 2;
    let tail = available - head;
    (
        format!(
            "{}{}{}",
            utf8_prefix(value, head),
            TOOL_OUTPUT_OMISSION_MARKER,
            utf8_suffix(value, tail)
        ),
        true,
    )
}

pub(super) fn persist_tool_output(dir: Option<&Path>, id: &str, output: &str) -> Option<PathBuf> {
    let dir = dir?;
    std::fs::create_dir_all(dir).ok()?;
    let safe_id: String = id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .take(80)
        .collect();
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()?
        .as_millis();
    let sequence = ARTIFACT_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let path = dir.join(format!("tool-output-{safe_id}-{millis}-{sequence}.log"));
    std::fs::write(&path, output).ok()?;
    Some(path)
}

pub(super) static ARTIFACT_SEQUENCE: AtomicU64 = AtomicU64::new(1);

/// Cap snapshot size so multi-hundred-MB videos or archives don't secretly pin
/// gigabytes of APFS blocks after the user deletes the original file.
pub(super) const ARTIFACT_SNAPSHOT_MAX_BYTES: u64 = 50 * 1024 * 1024;

#[cfg(target_os = "macos")]
fn try_clonefile(src: &Path, dst: &Path) -> bool {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;
    extern "C" {
        fn clonefile(
            src: *const std::ffi::c_char,
            dst: *const std::ffi::c_char,
            flags: u32,
        ) -> std::ffi::c_int;
    }
    let Ok(src_c) = CString::new(src.as_os_str().as_bytes()) else {
        return false;
    };
    let Ok(dst_c) = CString::new(dst.as_os_str().as_bytes()) else {
        return false;
    };
    // SAFETY: both pointers are NUL-terminated C strings valid for the call.
    unsafe { clonefile(src_c.as_ptr(), dst_c.as_ptr(), 0) == 0 }
}

#[cfg(not(target_os = "macos"))]
fn try_clonefile(_src: &Path, _dst: &Path) -> bool {
    false
}

/// Snapshot a delivered artifact into `<artifact_dir>/snapshots/<id>/<name>`
/// using APFS CoW `clonefile` on macOS (falling back to a regular copy).
/// Preserving the original basename keeps Save-As filenames, Quick Look, and
/// MIME sniffing intact even if the workspace copy is later moved or deleted.
pub(super) fn snapshot_artifact(
    source: &Path,
    size_bytes: u64,
    artifact_dir: Option<&Path>,
) -> Option<PathBuf> {
    if size_bytes > ARTIFACT_SNAPSHOT_MAX_BYTES {
        return None;
    }
    let dir = artifact_dir?;
    if source.starts_with(dir) {
        return None;
    }
    if let Ok(canon_dir) = dir.canonicalize() {
        if source.starts_with(&canon_dir) {
            return None;
        }
    }
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()?
        .as_millis();
    let seq = ARTIFACT_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    let snap_dir = dir.join("snapshots").join(format!("{millis}-{pid}-{seq}"));
    std::fs::create_dir_all(&snap_dir).ok()?;
    let file_name = source
        .file_name()
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| std::ffi::OsStr::new("artifact"));
    let dst = snap_dir.join(file_name);
    if !try_clonefile(source, &dst) && std::fs::copy(source, &dst).is_err() {
        let _ = std::fs::remove_dir_all(&snap_dir);
        return None;
    }
    Some(dst.canonicalize().unwrap_or(dst))
}

fn mime_for_path(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "tif" | "tiff" => "image/tiff",
        "heic" => "image/heic",
        "avif" => "image/avif",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "mkv" => "video/x-matroska",
        "avi" => "video/x-msvideo",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "m4a" => "audio/mp4",
        "flac" => "audio/flac",
        "aac" => "audio/aac",
        "pdf" => "application/pdf",
        "md" | "markdown" => "text/markdown",
        "html" | "htm" => "text/html",
        "txt" | "log" => "text/plain",
        "csv" => "text/csv",
        "tsv" => "text/tab-separated-values",
        "json" => "application/json",
        "xml" => "application/xml",
        "yaml" | "yml" => "application/yaml",
        "js" | "mjs" | "cjs" => "text/javascript",
        "ts" | "tsx" => "text/typescript",
        "css" => "text/css",
        "rtf" => "application/rtf",
        "zip" => "application/zip",
        "gz" => "application/gzip",
        "tar" => "application/x-tar",
        "doc" => "application/msword",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xls" => "application/vnd.ms-excel",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "ppt" => "application/vnd.ms-powerpoint",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        _ => "application/octet-stream",
    }
}

fn artifact_kind(mime: &str) -> &'static str {
    if mime.starts_with("image/") {
        "image"
    } else if mime.starts_with("video/") {
        "video"
    } else if mime.starts_with("audio/") {
        "audio"
    } else if mime == "application/pdf" {
        "pdf"
    } else if mime == "text/markdown" {
        "markdown"
    } else if mime == "text/html" {
        "html"
    } else if mime.starts_with("text/")
        || matches!(
            mime,
            "application/json" | "application/xml" | "application/yaml"
        )
    {
        "text"
    } else {
        "other"
    }
}

#[cfg(test)]
pub(super) fn artifact_details(
    path: &Path,
    mime_override: Option<&str>,
    caption: Option<&str>,
) -> Option<Value> {
    artifact_details_with_snapshot(path, None, None, mime_override, caption)
}

fn artifact_details_with_snapshot(
    path: &Path,
    existing_snapshot: Option<&Path>,
    artifact_dir: Option<&Path>,
    mime_override: Option<&str>,
    caption: Option<&str>,
) -> Option<Value> {
    let readable = existing_snapshot.filter(|p| p.is_file()).unwrap_or(path);
    let metadata = std::fs::metadata(readable).ok()?;
    if !metadata.is_file() {
        return None;
    }
    let canonical_path = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    let mime = mime_override
        .filter(|mime| !mime.trim().is_empty())
        .unwrap_or_else(|| mime_for_path(&canonical_path));
    let snapshot_path = match existing_snapshot.filter(|p| p.is_file()) {
        Some(existing) => Some(
            existing
                .canonicalize()
                .unwrap_or_else(|_| existing.to_path_buf()),
        ),
        None => snapshot_artifact(&canonical_path, metadata.len(), artifact_dir),
    };
    let mut details = json!({
        "kind": "artifact",
        "artifactKind": artifact_kind(mime),
        "path": canonical_path.to_string_lossy(),
        "name": canonical_path.file_name().and_then(|n| n.to_str()).unwrap_or("artifact"),
        "mimeType": mime,
        "caption": caption.filter(|s| !s.trim().is_empty()),
        "sizeBytes": metadata.len(),
    });
    if let Some(snap) = snapshot_path {
        details["snapshotPath"] = json!(snap.to_string_lossy());
    }
    Some(details)
}

fn resolve_path(raw: &str, cwd: Option<&Path>) -> Option<PathBuf> {
    let raw = raw.trim().trim_matches(|c: char| {
        matches!(
            c,
            '"' | '\'' | '`' | '<' | '>' | '(' | ')' | '[' | ']' | ',' | ';'
        )
    });
    if raw.is_empty() || raw.starts_with("data:") || raw.contains('\0') {
        return None;
    }
    let path = PathBuf::from(raw);
    if path.is_absolute() {
        Some(path)
    } else {
        Some(cwd?.join(path))
    }
}

struct MarkerArtifact {
    path: PathBuf,
    snapshot_path: Option<PathBuf>,
}

/// Extract only Cetus's explicit CLI delivery markers from unstructured text.
///
/// Tool output often reports unrelated existing files (for example, `simctl`
/// prints `Image Path: /.../runtime.dmg`). Treating generic `path:` / `file:` /
/// `saved to` prose as delivery intent makes those files appear in chat even
/// though the agent never sent them. Delivery requires `cetus artifact <path>`
/// or explicit structured artifact details from `send_artifact`.
fn markers_from_text(text: &str, cwd: Option<&Path>) -> Vec<MarkerArtifact> {
    let mut markers = Vec::new();
    for line in text.lines() {
        if let Some(json) = line.strip_prefix("CETUS_ARTIFACT:") {
            if let Ok(value) = serde_json::from_str::<Value>(json.trim()) {
                let Some(path) = value
                    .get("path")
                    .and_then(Value::as_str)
                    .and_then(|p| resolve_path(p, cwd))
                else {
                    continue;
                };
                let snapshot_path = value
                    .get("snapshotPath")
                    .and_then(Value::as_str)
                    .and_then(|p| resolve_path(p, cwd))
                    .filter(|p| p.is_file());
                if path.is_file() || snapshot_path.is_some() {
                    markers.push(MarkerArtifact {
                        path,
                        snapshot_path,
                    });
                }
            }
        }
    }
    markers
}

/// Ordinary runtime images, files and paths are observations, not deliveries.
fn collect_artifacts(
    value: &Value,
    artifact_dir: Option<&Path>,
    cwd: Option<&Path>,
    out: &mut Vec<Value>,
) {
    match value {
        Value::String(text) => out.extend(markers_from_text(text, cwd).into_iter().filter_map(
            |marker| {
                artifact_details_with_snapshot(
                    &marker.path,
                    marker.snapshot_path.as_deref(),
                    artifact_dir,
                    None,
                    None,
                )
            },
        )),
        Value::Array(items) => {
            for item in items {
                collect_artifacts(item, artifact_dir, cwd, out);
            }
        }
        Value::Object(object) => {
            if object.get("kind").and_then(Value::as_str) == Some("artifact") {
                let mut cloned = value.clone();
                let has_snapshot = cloned
                    .get("snapshotPath")
                    .and_then(Value::as_str)
                    .is_some_and(|s| !s.is_empty());
                if !has_snapshot {
                    if let Some(path_str) = cloned.get("path").and_then(Value::as_str) {
                        let source = Path::new(path_str);
                        if let Ok(meta) = std::fs::metadata(source) {
                            if meta.is_file() {
                                let canonical = source
                                    .canonicalize()
                                    .unwrap_or_else(|_| source.to_path_buf());
                                if let Some(snap) =
                                    snapshot_artifact(&canonical, meta.len(), artifact_dir)
                                {
                                    cloned["snapshotPath"] = json!(snap.to_string_lossy());
                                }
                            }
                        }
                    }
                }
                out.push(cloned);
                return;
            }
            for (key, child) in object {
                if !matches!(
                    key.as_str(),
                    "path"
                        | "file_path"
                        | "filePath"
                        | "output_path"
                        | "outputPath"
                        | "local_path"
                        | "localPath"
                        | "data"
                        | "image_url"
                        | "imageUrl"
                        | "url"
                        | "source"
                ) {
                    collect_artifacts(child, artifact_dir, cwd, out);
                }
            }
        }
        _ => {}
    }
}

pub(super) fn extracted_artifact_details(
    value: &Value,
    artifact_dir: Option<&Path>,
    cwd: Option<&Path>,
) -> Option<Value> {
    let mut artifacts = Vec::new();
    collect_artifacts(value, artifact_dir, cwd, &mut artifacts);
    artifact_collection(artifacts)
}

/// Like [`extracted_artifact_details`], plus every file `cetus artifact`
/// delivered over the control socket since the previous tool result. The CLI
/// runs inside a tool call and has exited (ack in hand) before that call's
/// result arrives, so draining here anchors the delivery to the tool call that
/// made it — even when the agent discarded the stdout marker. A delivery that
/// also left its marker in the output dedupes by path.
pub(super) fn tool_result_artifact_details(
    value: &Value,
    artifact_dir: Option<&Path>,
    cwd: Option<&Path>,
) -> Option<Value> {
    let mut artifacts = Vec::new();
    collect_artifacts(value, artifact_dir, cwd, &mut artifacts);
    artifacts.extend(drained_inbox_details(artifact_dir));
    artifact_collection(artifacts)
}

/// Socket deliveries still queued once the turn is over (e.g. a backgrounded
/// command finished after its tool call settled), as artifact details.
pub(super) fn drained_inbox_details(artifact_dir: Option<&Path>) -> Vec<Value> {
    let Some(dir) = artifact_dir else {
        return Vec::new();
    };
    let queued = inbox()
        .lock()
        .map(|mut map| map.remove(dir).unwrap_or_default())
        .unwrap_or_default();
    queued
        .into_iter()
        .filter_map(|marker| {
            artifact_details_with_snapshot(
                &marker.path,
                marker.snapshot_path.as_deref(),
                artifact_dir,
                None,
                None,
            )
        })
        .collect()
}

/// Per-conversation queue of socket-delivered artifacts, keyed by the
/// conversation's artifact dir (the same path the host hands the translator
/// via `with_artifact_storage` and the agent via `CETUS_ARTIFACTS_DIR`).
fn inbox() -> &'static Mutex<HashMap<PathBuf, Vec<MarkerArtifact>>> {
    static INBOX: OnceLock<Mutex<HashMap<PathBuf, Vec<MarkerArtifact>>>> = OnceLock::new();
    INBOX.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Queue a file delivered by `cetus artifact` for the conversation whose
/// artifact dir is `artifact_dir`; the next tool result of that conversation's
/// turn renders it. Errors when neither the file nor its snapshot is readable,
/// so the CLI can report a failed delivery instead of a silent no-op.
pub fn deliver_artifact(
    artifact_dir: &Path,
    path: &Path,
    snapshot_path: Option<&Path>,
) -> Result<(), String> {
    if !path.is_absolute() {
        return Err(format!(
            "artifact path must be absolute: {}",
            path.display()
        ));
    }
    let snapshot_path = snapshot_path
        .filter(|p| p.is_absolute() && p.is_file())
        .map(Path::to_path_buf);
    if snapshot_path.is_none() && !path.is_file() {
        return Err(format!(
            "artifact is not a readable file: {}",
            path.display()
        ));
    }
    inbox()
        .lock()
        .map_err(|_| "artifact inbox poisoned".to_string())?
        .entry(artifact_dir.to_path_buf())
        .or_default()
        .push(MarkerArtifact {
            path: path.to_path_buf(),
            snapshot_path,
        });
    Ok(())
}

/// Fold `extra` artifact details into an already-built tool-result `details`
/// value, keeping whatever shape the frontend's `artifactsFromDetails` reads.
pub(super) fn merge_artifacts(details: Value, extra: Vec<Value>) -> Value {
    fn flatten(v: Value, out: &mut Vec<Value>) {
        match v.get("kind").and_then(Value::as_str) {
            Some("artifact") => out.push(v),
            Some("artifact_collection") => {
                if let Some(Value::Array(items)) = v.get("artifacts").cloned() {
                    out.extend(items);
                }
            }
            _ => {}
        }
    }
    let mut all = Vec::new();
    let runtime = match details.get("kind").and_then(Value::as_str) {
        Some("artifact" | "artifact_collection") => {
            flatten(details, &mut all);
            Value::Null
        }
        _ => {
            let mut details = details;
            if let Some(existing) = details.as_object_mut().and_then(|o| o.remove("artifacts")) {
                flatten(existing, &mut all);
            }
            details
        }
    };
    all.extend(extra);
    let Some(artifacts) = artifact_collection(all) else {
        return runtime;
    };
    match runtime {
        Value::Null => artifacts,
        Value::Object(mut o) => {
            o.insert("artifacts".into(), artifacts);
            Value::Object(o)
        }
        other => json!({ "artifacts": artifacts, "runtimeDetails": other }),
    }
}

fn artifact_collection(mut artifacts: Vec<Value>) -> Option<Value> {
    let mut seen = HashSet::new();
    artifacts.retain(|artifact| {
        artifact
            .get("path")
            .and_then(Value::as_str)
            .map(|path| seen.insert(path.to_string()))
            .unwrap_or(false)
    });
    match artifacts.len() {
        0 => None,
        1 => artifacts.pop(),
        _ => Some(json!({ "kind": "artifact_collection", "artifacts": artifacts })),
    }
}
