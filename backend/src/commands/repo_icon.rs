//! Best-effort project icon discovery for git workspaces.
//!
//! Resolution order per workspace (checking the workspace dir first, then the
//! git repo root if different):
//! 1. Conventional icon/logo/favicon paths (`REPO_ICON_CANDIDATES`)
//! 2. `package.json` `"icon"` / `"build.icon"` (VS Code extensions, Electron apps)
//! 3. Native platform app icons (Xcode `AppIcon.appiconset`, Android `mipmap-*/ic_launcher`)
//! 4. Local square-ish logo image referenced in the top header of `README.md`
//! 5. GitHub owner avatar fallback (`https://github.com/<owner>.png?size=64`)

use super::*;
use std::collections::VecDeque;

/// Where a git workspace's own picture comes from: an icon file checked into
/// the repo, or failing that its GitHub owner's avatar.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoIcon {
    pub(crate) path: Option<String>,
    pub(crate) url: Option<String>,
}

/// Icon files worth showing as a folder avatar, most specific first. Relative
/// to the workspace dir, then to the repo root.
const REPO_ICON_CANDIDATES: &[&str] = &[
    "icon.png",
    "icon.svg",
    "logo.png",
    "logo.svg",
    ".github/icon.png",
    ".github/logo.png",
    ".github/logo.svg",
    "public/icon.png",
    "public/icon.svg",
    "public/logo.png",
    "public/logo.svg",
    "public/favicon.svg",
    "public/favicon.png",
    "public/apple-touch-icon.png",
    "public/favicon.ico",
    "src/app/icon.png",
    "src/app/icon.svg",
    "src/app/favicon.ico",
    "app/icon.png",
    "app/icon.svg",
    "app/favicon.ico",
    "static/favicon.svg",
    "static/favicon.png",
    "static/favicon.ico",
    "assets/icon.png",
    "assets/icon.svg",
    "assets/logo.png",
    "assets/logo.svg",
    "assets/icons/icon.png",
    "assets/icons/icon.svg",
    "assets/logo/icon.png",
    "assets/logo/logo.png",
    "assets/logo/logo.svg",
    "build/icon.png",
    "resources/icon.png",
    "src-tauri/icons/icon.png",
    "backend/icons/icon.png",
    "docs/icon.png",
    "docs/icon.svg",
    "docs/logo.png",
    "docs/logo.svg",
    "favicon.svg",
    "favicon.png",
    "favicon.ico",
];

/// Anything bigger is artwork, not an icon; decoding it per sidebar row
/// would cost more than the avatar is worth.
const REPO_ICON_MAX_BYTES: u64 = 2 * 1024 * 1024;

/// Bounds for native app-icon directory traversal so even large monorepos stay
/// instantaneous (depth 7 covers `android/app/src/main/res/mipmap-xxxhdpi` and
/// nested monorepo `apps/mobile/ios/.../AppIcon.appiconset`).
const NATIVE_WALK_MAX_DEPTH: usize = 7;
const NATIVE_WALK_MAX_DIRS: usize = 500;

/// Only inspect the top portion of a README where project logos live.
const README_HEAD_MAX_BYTES: usize = 16 * 1024;
const README_HEAD_MAX_LINES: usize = 60;

/// Sidebar avatars are rendered as rounded squares with `object-cover`; reject
/// wide banners / wordmarks and tall phone screenshots.
const MAX_ICON_ASPECT_RATIO: f64 = 1.6;
const MIN_RASTER_ICON_PX: u32 = 16;

const SKIP_DIRS: &[&str] = &[
    ".git",
    ".hg",
    ".svn",
    "node_modules",
    "target",
    "dist",
    "build",
    "out",
    ".next",
    ".nuxt",
    ".output",
    ".turbo",
    ".cache",
    "DerivedData",
    "Pods",
    "Carthage",
    "vendor",
    ".build",
    ".swiftpm",
    "venv",
    ".venv",
    "__pycache__",
    ".gradle",
    "tmp",
    "coverage",
];

const AUX_TARGET_HINTS: &[&str] = &[
    "widget",
    "extension",
    "watch",
    "clip",
    "test",
    "preview",
    "example",
    "sample",
    "demo",
    "share",
    "notification",
    "intent",
    "sticker",
    "imessage",
];

const README_FILENAMES: &[&str] = &[
    "README.md",
    "readme.md",
    "README.MD",
    "Readme.md",
    "README.en.md",
];

const README_EXCLUDED_PATH_HINTS: &[&str] = &[
    "badge",
    "shield",
    "screenshot",
    "screen_shot",
    "screen-shot",
    "demo",
    "banner",
    "cover",
    "hero",
    "preview",
    "diagram",
    "architecture",
    "flowchart",
    "workflow",
    "sponsor",
    "star-history",
    "og-image",
    "og_image",
    "social-preview",
    "social_preview",
];

const README_POSITIVE_HINTS: &[&str] = &["icon", "logo", "brand", "mark", "avatar", "mascot"];

fn git_stdout(dir: &Path, args: &[&str]) -> Option<String> {
    std::process::Command::new("git")
        .args(args)
        .current_dir(dir)
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty())
}

/// "git@github.com:owner/repo.git" / "https://github.com/owner/repo" → owner.
fn github_owner(remote_url: &str) -> Option<&str> {
    let rest = &remote_url[remote_url.find("github.com")? + "github.com".len()..];
    let owner = rest.trim_start_matches([':', '/']).split('/').next()?;
    let valid = !owner.is_empty() && owner.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    valid.then_some(owner)
}

/// The avatar a git workspace brings with it; null for non-git and remote
/// workspaces, and for repos with neither an icon file nor a GitHub remote.
#[host::command]
pub async fn workspace_repo_icon(workspace_dir: String) -> CmdResult<Option<RepoIcon>> {
    Ok(repo_icon(&workspace_dir))
}

/// Blocking (it runs git); the phone's RPC calls it off the async runtime.
pub(crate) fn repo_icon(workspace_dir: &str) -> Option<RepoIcon> {
    if cetus_bridge::remote::parse_remote_workspace(workspace_dir).is_some() {
        return None;
    }
    let dir = Path::new(workspace_dir);
    let root = git_stdout(dir, &["rev-parse", "--show-toplevel"])?;
    let root = Path::new(&root);
    let roots = if root == dir {
        vec![dir]
    } else {
        vec![dir, root]
    };

    if let Some(path) = find_local_repo_icon(&roots) {
        return Some(RepoIcon {
            path: Some(path.to_string_lossy().to_string()),
            url: None,
        });
    }

    let url = git_stdout(dir, &["config", "--get", "remote.origin.url"])
        .as_deref()
        .and_then(github_owner)
        .map(|owner| format!("https://github.com/{owner}.png?size=64"));
    url.map(|url| RepoIcon {
        path: None,
        url: Some(url),
    })
}

fn find_local_repo_icon(roots: &[&Path]) -> Option<PathBuf> {
    // 1. Direct conventional icon/logo/favicon paths.
    if let Some(path) = roots.iter().find_map(|base| find_candidate_icon(base)) {
        return Some(path);
    }
    // 2. Manifest icon (`package.json` `"icon"` / `"build.icon"`).
    if let Some(path) = roots.iter().find_map(|base| find_package_json_icon(base)) {
        return Some(path);
    }
    // 3. Native platform app icons (Xcode AppIcon.appiconset, Android mipmap).
    if let Some(path) = roots.iter().find_map(|base| find_native_app_icon(base)) {
        return Some(path);
    }
    // 4. Local square-ish logo referenced in the top header of README.md.
    roots.iter().find_map(|base| find_readme_logo(base))
}

fn is_valid_icon_file(path: &Path) -> bool {
    std::fs::metadata(path)
        .map(|m| m.is_file() && m.len() > 0 && m.len() <= REPO_ICON_MAX_BYTES)
        .unwrap_or(false)
}

fn is_supported_web_image_ext(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .as_deref(),
        Some("png" | "svg" | "webp" | "jpg" | "jpeg" | "ico")
    )
}

fn find_candidate_icon(base: &Path) -> Option<PathBuf> {
    REPO_ICON_CANDIDATES.iter().find_map(|rel| {
        let path = base.join(rel);
        is_valid_icon_file(&path).then_some(path)
    })
}

/// VS Code extensions (`"icon"`) and Electron apps (`"build": { "icon": ... }`).
fn find_package_json_icon(base: &Path) -> Option<PathBuf> {
    let pkg_path = base.join("package.json");
    let meta = std::fs::metadata(&pkg_path).ok()?;
    if !meta.is_file() || meta.len() == 0 || meta.len() > 256 * 1024 {
        return None;
    }
    let text = std::fs::read_to_string(&pkg_path).ok()?;
    let json: Value = serde_json::from_str(&text).ok()?;

    let candidates = [
        json.get("icon").and_then(Value::as_str),
        json.get("build")
            .and_then(|b| b.get("icon"))
            .and_then(Value::as_str),
    ];

    for raw in candidates.into_iter().flatten() {
        if let Some(path) = resolve_local_asset(base, raw) {
            if is_supported_web_image_ext(&path)
                && is_valid_icon_file(&path)
                && is_squareish_image(&path, true)
            {
                return Some(path);
            }
        }
    }
    None
}

// ---- Native app icons (Xcode AppIcon.appiconset & Android mipmap) ---------

fn is_aux_target_path(rel: &Path) -> bool {
    let lower = rel.to_string_lossy().to_ascii_lowercase();
    AUX_TARGET_HINTS.iter().any(|hint| lower.contains(hint))
}

fn android_density_rank(dir_name: &str) -> Option<u8> {
    match dir_name {
        "mipmap-xxxhdpi" => Some(0),
        "mipmap-xxhdpi" => Some(1),
        "mipmap-xhdpi" => Some(2),
        "mipmap-hdpi" => Some(3),
        "mipmap-mdpi" => Some(4),
        _ => None,
    }
}

fn find_native_app_icon(base: &Path) -> Option<PathBuf> {
    let mut queue: VecDeque<(PathBuf, usize)> = VecDeque::new();
    queue.push_back((base.to_path_buf(), 0));

    let mut visited = 0usize;
    let mut appiconsets: Vec<(bool, usize, PathBuf)> = Vec::new();
    let mut android_icons: Vec<(bool, u8, u8, usize, PathBuf)> = Vec::new();

    while let Some((dir, depth)) = queue.pop_front() {
        if visited >= NATIVE_WALK_MAX_DIRS {
            break;
        }
        visited += 1;

        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        let mut subdirs: Vec<PathBuf> = Vec::new();
        for entry in entries.flatten() {
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if !ft.is_dir() {
                continue;
            }
            let name_os = entry.file_name();
            let Some(name) = name_os.to_str() else {
                continue;
            };
            let child = entry.path();
            let rel = child.strip_prefix(base).unwrap_or(&child);

            if name == "AppIcon.appiconset" {
                appiconsets.push((is_aux_target_path(rel), depth + 1, child));
                continue;
            }
            if let Some(density) = android_density_rank(name) {
                for (variant, fname) in [
                    (0u8, "ic_launcher.png"),
                    (0u8, "ic_launcher.webp"),
                    (1u8, "ic_launcher_round.png"),
                    (1u8, "ic_launcher_round.webp"),
                ] {
                    let candidate = child.join(fname);
                    if is_valid_icon_file(&candidate) {
                        android_icons.push((
                            is_aux_target_path(rel),
                            density,
                            variant,
                            depth + 1,
                            candidate,
                        ));
                    }
                }
                continue;
            }

            if depth + 1 < NATIVE_WALK_MAX_DEPTH
                && !name.starts_with('.')
                && !SKIP_DIRS.contains(&name)
            {
                subdirs.push(child);
            }
        }
        subdirs.sort();
        for sub in subdirs {
            queue.push_back((sub, depth + 1));
        }
    }

    appiconsets.sort_by(|a, b| (a.0, a.1, &a.2).cmp(&(b.0, b.1, &b.2)));
    for (_, _, dir) in appiconsets {
        if let Some(icon) = pick_xcode_appicon(&dir) {
            return Some(icon);
        }
    }

    android_icons.sort_by(|a, b| (a.0, a.1, a.2, a.3, &a.4).cmp(&(b.0, b.1, b.2, b.3, &b.4)));
    android_icons.into_iter().next().map(|(_, _, _, _, p)| p)
}

fn pick_xcode_appicon(dir: &Path) -> Option<PathBuf> {
    if let Some(from_contents) = pick_xcode_appicon_from_contents(dir) {
        return Some(from_contents);
    }
    // Fallback: pick best `.png` directly inside `AppIcon.appiconset`.
    let mut pngs: Vec<(u8, u64, PathBuf)> = std::fs::read_dir(dir)
        .ok()?
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            if path
                .extension()
                .and_then(|e| e.to_str())
                .map(|s| s.eq_ignore_ascii_case("png"))
                != Some(true)
            {
                return None;
            }
            let meta = std::fs::metadata(&path).ok()?;
            if !meta.is_file() || meta.len() == 0 || meta.len() > REPO_ICON_MAX_BYTES {
                return None;
            }
            let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
            let appearance_rank = if name.contains("tinted") {
                2
            } else if name.contains("dark") {
                1
            } else {
                0
            };
            Some((appearance_rank, meta.len(), path))
        })
        .collect();
    pngs.sort_by(|a, b| {
        a.0.cmp(&b.0)
            .then_with(|| b.1.cmp(&a.1))
            .then_with(|| a.2.cmp(&b.2))
    });
    pngs.into_iter().next().map(|(_, _, p)| p)
}

fn pick_xcode_appicon_from_contents(dir: &Path) -> Option<PathBuf> {
    let contents_path = dir.join("Contents.json");
    let text = std::fs::read_to_string(contents_path).ok()?;
    let json: Value = serde_json::from_str(&text).ok()?;
    let images = json.get("images")?.as_array()?;

    let mut ranked: Vec<(u8, u32, u64, PathBuf)> = Vec::new();
    for entry in images {
        let Some(filename) = entry.get("filename").and_then(Value::as_str) else {
            continue;
        };
        if filename.is_empty() || filename.contains('/') || filename.contains('\\') {
            continue;
        }
        let path = dir.join(filename);
        let Ok(meta) = std::fs::metadata(&path) else {
            continue;
        };
        if !meta.is_file() || meta.len() == 0 || meta.len() > REPO_ICON_MAX_BYTES {
            continue;
        }
        if !is_supported_web_image_ext(&path) {
            continue;
        }

        let appearance_rank = match entry.get("appearances").and_then(Value::as_array) {
            None => 0,
            Some(list) if list.is_empty() => 0,
            Some(list) => {
                let is_tinted = list.iter().any(|a| {
                    a.get("value")
                        .and_then(Value::as_str)
                        .map(|v| v.eq_ignore_ascii_case("tinted"))
                        .unwrap_or(false)
                });
                let is_dark = list.iter().any(|a| {
                    a.get("value")
                        .and_then(Value::as_str)
                        .map(|v| v.eq_ignore_ascii_case("dark"))
                        .unwrap_or(false)
                });
                if is_tinted {
                    2
                } else if is_dark {
                    1
                } else {
                    0
                }
            }
        };

        let base_size = entry
            .get("size")
            .and_then(Value::as_str)
            .and_then(|s| s.split('x').next())
            .and_then(|n| n.parse::<f64>().ok())
            .unwrap_or(0.0);
        let scale = entry
            .get("scale")
            .and_then(Value::as_str)
            .and_then(|s| s.trim_end_matches('x').parse::<f64>().ok())
            .unwrap_or(1.0);
        let px = (base_size * scale).round().max(0.0) as u32;

        ranked.push((appearance_rank, px, meta.len(), path));
    }

    ranked.sort_by(|a, b| {
        a.0.cmp(&b.0)
            .then_with(|| b.1.cmp(&a.1))
            .then_with(|| b.2.cmp(&a.2))
            .then_with(|| a.3.cmp(&b.3))
    });
    ranked.into_iter().next().map(|(_, _, _, p)| p)
}

// ---- README header logo extraction ----------------------------------------

#[derive(Debug)]
struct ReadmeImageRef {
    src: String,
    alt: String,
    html_width: Option<f64>,
    html_height: Option<f64>,
    is_source_tag: bool,
    is_dark_media: bool,
    order: usize,
}

fn find_readme_logo(base: &Path) -> Option<PathBuf> {
    let repo_name = base
        .file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.to_ascii_lowercase())
        .filter(|s| s.len() >= 3);

    for filename in README_FILENAMES {
        let readme_path = base.join(filename);
        let Ok(mut file) = std::fs::File::open(&readme_path) else {
            continue;
        };
        let mut buf = vec![0u8; README_HEAD_MAX_BYTES];
        let Ok(n) = file.read(&mut buf) else {
            continue;
        };
        buf.truncate(n);
        let text = String::from_utf8_lossy(&buf);
        if let Some(found) = pick_logo_from_readme_text(base, &text, repo_name.as_deref()) {
            return Some(found);
        }
    }
    None
}

fn pick_logo_from_readme_text(
    base: &Path,
    readme_text: &str,
    repo_name: Option<&str>,
) -> Option<PathBuf> {
    let header = extract_readme_header(readme_text);
    let refs = extract_readme_image_refs(&header);

    let mut ranked: Vec<(u8, u8, u8, usize, PathBuf)> = Vec::new();
    for item in refs {
        if let (Some(w), Some(h)) = (item.html_width, item.html_height) {
            if !aspect_ratio_ok(w, h) || w.min(h) < MIN_RASTER_ICON_PX as f64 {
                continue;
            }
        }
        let Some(path) = resolve_local_asset(base, &item.src) else {
            continue;
        };
        if !is_supported_web_image_ext(&path) || !is_valid_icon_file(&path) {
            continue;
        }
        let rel_lower = path
            .strip_prefix(base)
            .unwrap_or(&path)
            .to_string_lossy()
            .to_ascii_lowercase();
        if README_EXCLUDED_PATH_HINTS
            .iter()
            .any(|hint| rel_lower.contains(hint))
        {
            continue;
        }
        let alt_lower = item.alt.to_ascii_lowercase();
        let has_positive_hint = README_POSITIVE_HINTS
            .iter()
            .any(|h| rel_lower.contains(h) || alt_lower.contains(h))
            || repo_name
                .map(|name| rel_lower.contains(name) || alt_lower.contains(name))
                .unwrap_or(false);

        if !is_squareish_image(&path, has_positive_hint) {
            continue;
        }

        let name_tier = if has_positive_hint { 0 } else { 1 };
        let tag_tier = if item.is_source_tag { 1 } else { 0 };
        let theme_tier = if item.is_dark_media { 1 } else { 0 };
        ranked.push((name_tier, tag_tier, theme_tier, item.order, path));
    }

    ranked.sort_by_key(|a| (a.0, a.1, a.2, a.3));
    ranked.into_iter().next().map(|(_, _, _, _, p)| p)
}

fn strip_html_comments(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find("<!--") {
        out.push_str(&rest[..start]);
        let after = &rest[start + 4..];
        if let Some(end) = after.find("-->") {
            rest = &after[end + 3..];
        } else {
            return out;
        }
    }
    out.push_str(rest);
    out
}

fn extract_readme_header(text: &str) -> String {
    let cleaned = strip_html_comments(text);
    let mut out = String::new();
    for (idx, line) in cleaned.lines().enumerate() {
        if idx >= README_HEAD_MAX_LINES {
            break;
        }
        let trimmed = line.trim_start();
        if trimmed.starts_with("## ") || trimmed.starts_with("### ") {
            break;
        }
        out.push_str(line);
        out.push('\n');
    }
    out
}

fn extract_readme_image_refs(header: &str) -> Vec<ReadmeImageRef> {
    let mut refs = Vec::new();
    let mut order = 0usize;

    // Scan HTML tags (`<img>` and `<source>`) and Markdown images (`![alt](src)`).
    let bytes = header.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'<' {
            if let Some(rel_end) = header[i + 1..].find('>') {
                let tag_body = &header[i + 1..i + 1 + rel_end];
                if let Some(mut item) = parse_html_image_tag(tag_body) {
                    item.order = order;
                    order += 1;
                    refs.push(item);
                }
                i += rel_end + 2;
                continue;
            }
        } else if bytes[i] == b'!' && i + 1 < bytes.len() && bytes[i + 1] == b'[' {
            if let Some((alt, src, consumed)) = parse_markdown_image(&header[i..]) {
                refs.push(ReadmeImageRef {
                    src,
                    alt,
                    html_width: None,
                    html_height: None,
                    is_source_tag: false,
                    is_dark_media: false,
                    order,
                });
                order += 1;
                i += consumed;
                continue;
            }
        }
        i += 1;
    }

    refs
}

fn parse_html_image_tag(tag_body: &str) -> Option<ReadmeImageRef> {
    let trimmed = tag_body.trim();
    let name_end = trimmed
        .find(|c: char| c.is_ascii_whitespace() || c == '/')
        .unwrap_or(trimmed.len());
    let tag_name = &trimmed[..name_end];
    let attrs = &trimmed[name_end..];

    if tag_name.eq_ignore_ascii_case("img") {
        let src = extract_html_attr(attrs, "src")?;
        let alt = extract_html_attr(attrs, "alt").unwrap_or_default();
        let html_width = extract_html_attr(attrs, "width").and_then(|v| parse_px_number(&v));
        let html_height = extract_html_attr(attrs, "height").and_then(|v| parse_px_number(&v));
        Some(ReadmeImageRef {
            src,
            alt,
            html_width,
            html_height,
            is_source_tag: false,
            is_dark_media: false,
            order: 0,
        })
    } else if tag_name.eq_ignore_ascii_case("source") {
        let srcset = extract_html_attr(attrs, "srcset")?;
        let first_url = srcset
            .split(',')
            .next()
            .and_then(|entry| entry.split_whitespace().next())
            .map(str::to_string)?;
        let media = extract_html_attr(attrs, "media").unwrap_or_default();
        let is_dark_media = media.to_ascii_lowercase().contains("dark");
        Some(ReadmeImageRef {
            src: first_url,
            alt: String::new(),
            html_width: None,
            html_height: None,
            is_source_tag: true,
            is_dark_media,
            order: 0,
        })
    } else {
        None
    }
}

fn extract_html_attr(attrs: &str, target: &str) -> Option<String> {
    let bytes = attrs.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        while i < bytes.len() && (bytes[i].is_ascii_whitespace() || bytes[i] == b'/') {
            i += 1;
        }
        if i >= bytes.len() {
            break;
        }
        let name_start = i;
        while i < bytes.len()
            && !bytes[i].is_ascii_whitespace()
            && bytes[i] != b'='
            && bytes[i] != b'/'
        {
            i += 1;
        }
        let name = &attrs[name_start..i];
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() || bytes[i] != b'=' {
            continue;
        }
        i += 1; // '='
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() {
            break;
        }
        let val = if bytes[i] == b'"' || bytes[i] == b'\'' {
            let quote = bytes[i];
            i += 1;
            let start = i;
            while i < bytes.len() && bytes[i] != quote {
                i += 1;
            }
            let slice = &attrs[start..i];
            if i < bytes.len() {
                i += 1;
            }
            slice
        } else {
            let start = i;
            while i < bytes.len() && !bytes[i].is_ascii_whitespace() && bytes[i] != b'/' {
                i += 1;
            }
            &attrs[start..i]
        };
        if name.eq_ignore_ascii_case(target) {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

fn parse_markdown_image(input: &str) -> Option<(String, String, usize)> {
    debug_assert!(input.starts_with("!["));
    let close_bracket = input[2..].find(']')?;
    let alt = &input[2..2 + close_bracket];
    if alt.contains('\n') {
        return None;
    }
    let after_bracket = &input[2 + close_bracket + 1..];
    if !after_bracket.starts_with('(') {
        return None;
    }
    let inner = &after_bracket[1..];
    let close_paren = inner.find(')')?;
    let target_raw = inner[..close_paren].trim();
    if target_raw.is_empty() || target_raw.contains('\n') {
        return None;
    }
    let src = if let Some(rest) = target_raw.strip_prefix('<') {
        rest.split('>').next()?.trim()
    } else {
        target_raw.split_whitespace().next()?
    };
    let consumed = 2 + close_bracket + 1 + 1 + close_paren + 1;
    Some((alt.to_string(), src.to_string(), consumed))
}

fn resolve_local_asset(base: &Path, raw: &str) -> Option<PathBuf> {
    let trimmed = raw.trim().trim_matches(|c| c == '<' || c == '>');
    if trimmed.is_empty() {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("//")
        || lower.starts_with("data:")
        || lower.starts_with("mailto:")
        || lower.contains("://")
    {
        return None;
    }
    let no_frag = trimmed.split(['?', '#']).next().unwrap_or("");
    let decoded = percent_decode(no_frag)?;
    let stripped = decoded.trim_start_matches("./").trim_start_matches('/');
    if stripped.is_empty() {
        return None;
    }
    let rel = Path::new(stripped);
    let mut clean = PathBuf::new();
    for comp in rel.components() {
        match comp {
            std::path::Component::Normal(seg) => clean.push(seg),
            std::path::Component::CurDir => {}
            std::path::Component::ParentDir
            | std::path::Component::RootDir
            | std::path::Component::Prefix(_) => return None,
        }
    }
    if clean.as_os_str().is_empty() {
        return None;
    }
    let full = base.join(&clean);
    // Reject symlinks escaping outside the workspace/repo root.
    if let (Ok(canon_base), Ok(canon_full)) =
        (std::fs::canonicalize(base), std::fs::canonicalize(&full))
    {
        if !canon_full.starts_with(&canon_base) {
            return None;
        }
    }
    Some(full)
}

fn percent_decode(input: &str) -> Option<String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok()?;
            if let Ok(val) = u8::from_str_radix(hex, 16) {
                out.push(val);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).ok()
}

fn aspect_ratio_ok(w: f64, h: f64) -> bool {
    if w <= 0.0 || h <= 0.0 || !w.is_finite() || !h.is_finite() {
        return false;
    }
    let ratio = w.max(h) / w.min(h);
    ratio <= MAX_ICON_ASPECT_RATIO
}

fn parse_px_number(raw: &str) -> Option<f64> {
    let s = raw.trim().to_ascii_lowercase();
    if s.ends_with('%') {
        return None;
    }
    let num = s.trim_end_matches("px").trim();
    num.parse::<f64>()
        .ok()
        .filter(|v| *v > 0.0 && v.is_finite())
}

fn is_squareish_image(path: &Path, allow_unsized_svg: bool) -> bool {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase());
    match ext.as_deref() {
        Some("png" | "jpg" | "jpeg" | "webp") => match image::image_dimensions(path) {
            Ok((w, h)) => {
                w >= MIN_RASTER_ICON_PX
                    && h >= MIN_RASTER_ICON_PX
                    && aspect_ratio_ok(w as f64, h as f64)
            }
            Err(_) => false,
        },
        Some("ico") => true,
        Some("svg") => match svg_dimensions(path) {
            Some((w, h)) => aspect_ratio_ok(w, h),
            None => allow_unsized_svg,
        },
        _ => false,
    }
}

fn svg_dimensions(path: &Path) -> Option<(f64, f64)> {
    let mut file = std::fs::File::open(path).ok()?;
    let mut buf = vec![0u8; 4096];
    let n = file.read(&mut buf).ok()?;
    buf.truncate(n);
    let text = String::from_utf8_lossy(&buf);
    let lower = text.to_ascii_lowercase();
    let start = lower.find("<svg")?;
    let end = text[start..].find('>')?;
    let tag = &text[start + 4..start + end];

    if let Some(vb) = extract_html_attr(tag, "viewBox") {
        let nums: Vec<f64> = vb
            .split(|c: char| c.is_ascii_whitespace() || c == ',')
            .filter(|s| !s.is_empty())
            .filter_map(|s| s.parse::<f64>().ok())
            .collect();
        if nums.len() == 4 && nums[2] > 0.0 && nums[3] > 0.0 {
            return Some((nums[2], nums[3]));
        }
    }
    let w = extract_html_attr(tag, "width").and_then(|v| parse_px_number(&v))?;
    let h = extract_html_attr(tag, "height").and_then(|v| parse_px_number(&v))?;
    Some((w, h))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write_png(path: &Path, w: u32, h: u32) {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).unwrap();
        }
        let img = image::RgbaImage::from_pixel(w, h, image::Rgba([255, 200, 0, 255]));
        img.save(path).unwrap();
    }

    fn temp_repo(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("cetus-repo-icon-{label}-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn picks_default_xcode_appicon_over_dark_tinted_and_widget() {
        let root = temp_repo("xcode");
        let main_set = root.join("ios/App/Resources/Assets.xcassets/AppIcon.appiconset");
        let widget_set = root.join("ios/AppWidget/Assets.xcassets/AppIcon.appiconset");
        write_png(&main_set.join("AppIcon.png"), 64, 64);
        write_png(&main_set.join("AppIcon-Dark.png"), 64, 64);
        write_png(&main_set.join("AppIcon-Tinted.png"), 64, 64);
        std::fs::write(
            main_set.join("Contents.json"),
            r#"{
              "images": [
                { "filename": "AppIcon-Tinted.png", "size": "1024x1024", "appearances": [{"appearance": "luminosity", "value": "tinted"}] },
                { "filename": "AppIcon-Dark.png", "size": "1024x1024", "appearances": [{"appearance": "luminosity", "value": "dark"}] },
                { "filename": "AppIcon.png", "size": "1024x1024" }
              ]
            }"#,
        )
        .unwrap();
        write_png(&widget_set.join("WidgetIcon.png"), 64, 64);
        std::fs::write(
            widget_set.join("Contents.json"),
            r#"{"images": [{"filename": "WidgetIcon.png", "size": "1024x1024"}]}"#,
        )
        .unwrap();

        let found = find_local_repo_icon(&[root.as_path()]).unwrap();
        assert_eq!(found, main_set.join("AppIcon.png"));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn picks_android_highest_density_launcher_icon() {
        let root = temp_repo("android");
        let hdpi = root.join("android/app/src/main/res/mipmap-hdpi/ic_launcher.png");
        let xxxhdpi = root.join("android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png");
        write_png(&hdpi, 48, 48);
        write_png(&xxxhdpi, 192, 192);

        let found = find_local_repo_icon(&[root.as_path()]).unwrap();
        assert_eq!(found, xxxhdpi);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn parses_readme_picture_and_ignores_banners_and_screenshots() {
        let root = temp_repo("readme-picture");
        let light = root.join("assets/brand/app-icon-light.png");
        let dark = root.join("assets/brand/app-icon-dark.png");
        let banner = root.join("assets/brand/banner.png");
        let shot = root.join("assets/screenshots/chat.png");
        write_png(&light, 128, 128);
        write_png(&dark, 128, 128);
        write_png(&banner, 800, 200);
        write_png(&shot, 300, 650);

        std::fs::write(
            root.join("README.md"),
            r#"
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/app-icon-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="assets/brand/app-icon-light.png">
    <img src="assets/brand/app-icon-light.png" width="128" alt="MyApp">
  </picture>
</p>
<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="license">
</p>
<img src="assets/brand/banner.png" alt="banner">
<img src="assets/screenshots/chat.png" alt="chat">
"#,
        )
        .unwrap();

        let found = find_local_repo_icon(&[root.as_path()]).unwrap();
        assert_eq!(found, light);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn skips_wide_wordmark_and_body_images_in_readme() {
        let root = temp_repo("readme-filter");
        let wordmark = root.join("media/wordmark.png");
        let body_square = root.join("media/icon-in-body.png");
        write_png(&wordmark, 600, 120);
        write_png(&body_square, 128, 128);

        std::fs::write(
            root.join("README.md"),
            r#"# Project

![wordmark](media/wordmark.png)

## Features

![icon](media/icon-in-body.png)
"#,
        )
        .unwrap();

        assert_eq!(find_local_repo_icon(&[root.as_path()]), None);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn picks_square_markdown_svg_logo_and_rejects_wide_svg() {
        let root = temp_repo("readme-svg");
        let wide = root.join("media/wide-banner-mark.svg");
        let square = root.join("media/brand-mark.svg");
        std::fs::create_dir_all(root.join("media")).unwrap();
        std::fs::write(&wide, r#"<svg viewBox="0 0 400 80"></svg>"#).unwrap();
        std::fs::write(&square, r#"<svg viewBox="0 0 64 64"></svg>"#).unwrap();

        std::fs::write(
            root.join("README.md"),
            "![wide](media/wide-banner-mark.svg)\n![logo](media/brand-mark.svg)\n",
        )
        .unwrap();

        let found = find_local_repo_icon(&[root.as_path()]).unwrap();
        assert_eq!(found, square);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn picks_package_json_icon_for_vscode_extension() {
        let root = temp_repo("pkg-icon");
        let ext_icon = root.join("media/extension-icon.png");
        write_png(&ext_icon, 128, 128);
        std::fs::write(
            root.join("package.json"),
            r#"{ "name": "my-ext", "icon": "media/extension-icon.png" }"#,
        )
        .unwrap();

        let found = find_local_repo_icon(&[root.as_path()]).unwrap();
        assert_eq!(found, ext_icon);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rejects_parent_dir_traversal_in_readme() {
        let root = temp_repo("traversal");
        let outside = root
            .parent()
            .unwrap()
            .join(format!("escape-{}.png", Uuid::new_v4()));
        write_png(&outside, 64, 64);
        let fname = outside.file_name().unwrap().to_string_lossy();
        std::fs::write(root.join("README.md"), format!("![logo](../{fname})\n")).unwrap();

        assert_eq!(find_local_repo_icon(&[root.as_path()]), None);
        std::fs::remove_file(outside).unwrap();
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn falls_back_to_source_srcset_and_handles_cjk_readme() {
        let root = temp_repo("readme-source-cjk");
        let light = root.join("docs/brand/light.png");
        let dark = root.join("docs/brand/dark.png");
        write_png(&light, 128, 128);
        write_png(&dark, 128, 128);

        std::fs::write(
            root.join("README.md"),
            r#"
<!-- <img src="docs/brand/dark.png"> -->
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/dark.png 2x">
    <source media="(prefers-color-scheme: light)" srcset="docs/brand/light.png 2x">
    <img src="https://example.com/remote-only.png" alt="奶蛙">
  </picture>
</p>
<h1 align="center">奶蛙</h1>
"#,
        )
        .unwrap();

        let found = find_local_repo_icon(&[root.as_path()]).unwrap();
        assert_eq!(found, light);
        std::fs::remove_dir_all(root).unwrap();
    }
}
