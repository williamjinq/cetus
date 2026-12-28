//! User-defined **slash commands** — reusable prompt snippets the user triggers
//! by typing `/<name>` in the composer.
//!
//! A slash command is pure UI sugar: selecting one in the composer's slash menu
//! replaces the `/<name>` token with the command's `prompt` text. It never
//! reaches the agent as a command — the agent only ever sees the expanded text.
//! (Skills, by contrast, are real capabilities the agent loads; see `skills.rs`.
//! Both are surfaced together in the same slash menu, with distinct icons.)
//!
//! Storage is deliberately simple and local: the whole list is persisted as one
//! JSON blob in the `app_settings` table (key `slash_commands`), mirroring how
//! `skills.rs` keeps its metadata. No pi recycle is needed because
//! nothing here changes what the agent loads.

use crate::store::{now_ms, Store};
use crate::AppState;
use host::State;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

type CmdResult<T> = Result<T, String>;

const SETTINGS_KEY: &str = "slash_commands";
/// Cap the list so the menu + storage stay bounded.
const MAX_COMMANDS: usize = 200;
const MAX_NAME_CHARS: usize = 60;
const MAX_DESC_CHARS: usize = 200;
/// A prompt is a snippet, not a document — keep it sane.
const MAX_PROMPT_CHARS: usize = 20_000;

/// One slash command. `name` is the bare trigger (no leading `/`); `prompt` is
/// the text inserted into the composer when the command is picked.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlashCommand {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub prompt: String,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub updated_at: i64,
}

/// On-disk wrapper so the stored shape can grow a version/flags later without a
/// migration, exactly like `SkillState`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SlashStore {
    #[serde(default)]
    commands: Vec<SlashCommand>,
}

/// The fields the editor sends. `id` present → update that command; absent →
/// create (or overwrite a same-named one).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlashCommandInput {
    #[serde(default)]
    pub id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub prompt: String,
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn load_store(store: &Store) -> SlashStore {
    store
        .get_setting(SETTINGS_KEY)
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_store(store: &Store, s: &SlashStore) -> CmdResult<()> {
    store
        .set_setting(SETTINGS_KEY, &serde_json::to_string(s).map_err(err)?)
        .map_err(err)
}

/// Drop a leading `/` and surrounding whitespace — users naturally type the slash.
fn normalize_name(raw: &str) -> String {
    raw.trim().trim_start_matches('/').trim().to_string()
}

/// A trigger must start alphanumeric and otherwise hold only `[A-Za-z0-9_-]`, so
/// `/<name>` parses cleanly out of the composer text (no spaces, no surprises).
fn is_valid_name(name: &str) -> bool {
    let mut chars = name.chars();
    match chars.next() {
        Some(c) if c.is_ascii_alphanumeric() => {}
        _ => return false,
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// Truncate to a char boundary so stored strings stay bounded.
fn clamp(s: &str, max: usize) -> String {
    let t = s.trim();
    if t.chars().count() > max {
        t.chars().take(max).collect()
    } else {
        t.to_string()
    }
}

#[host::command]
pub async fn list_slash_commands(state: State<'_, AppState>) -> CmdResult<Vec<SlashCommand>> {
    Ok(list(&state.store))
}

/// Create or update a command. With `id`, edits that entry; without, creates one
/// (replacing any existing command with the same name, case-insensitively, so a
/// trigger maps to exactly one prompt).
#[host::command]
pub async fn upsert_slash_command(
    state: State<'_, AppState>,
    input: SlashCommandInput,
) -> CmdResult<SlashCommand> {
    let mut s = load_store(&state.store);
    let result = upsert(&mut s, input)?;
    save_store(&state.store, &s)?;
    Ok(result)
}

fn upsert(s: &mut SlashStore, input: SlashCommandInput) -> CmdResult<SlashCommand> {
    let name = clamp(&normalize_name(&input.name), MAX_NAME_CHARS);
    if name.is_empty() {
        return Err("a command needs a name".into());
    }
    if !is_valid_name(&name) {
        return Err("use letters, numbers, dashes or underscores only".into());
    }
    let prompt = clamp(&input.prompt, MAX_PROMPT_CHARS);
    if prompt.is_empty() {
        return Err("a command needs a prompt".into());
    }
    let description = clamp(&input.description, MAX_DESC_CHARS);
    let now = now_ms();

    // Locate the target: by id when editing, else by matching name.
    let existing_idx = match &input.id {
        Some(id) => s.commands.iter().position(|c| &c.id == id),
        None => s
            .commands
            .iter()
            .position(|c| c.name.eq_ignore_ascii_case(&name)),
    };

    // Editing/creating must not collide with a *different* command's name.
    let clash = s
        .commands
        .iter()
        .enumerate()
        .any(|(i, c)| Some(i) != existing_idx && c.name.eq_ignore_ascii_case(&name));
    if clash {
        return Err(format!("a command named /{name} already exists"));
    }

    if let Some(i) = existing_idx {
        let entry = &mut s.commands[i];
        entry.name = name;
        entry.description = description;
        entry.prompt = prompt;
        entry.updated_at = now;
        return Ok(entry.clone());
    }
    if s.commands.len() >= MAX_COMMANDS {
        return Err(format!(
            "command limit reached ({MAX_COMMANDS}); remove one first"
        ));
    }
    let entry = SlashCommand {
        id: Uuid::new_v4().to_string(),
        name,
        description,
        prompt,
        created_at: now,
        updated_at: now,
    };
    s.commands.push(entry.clone());
    Ok(entry)
}

#[host::command]
pub async fn delete_slash_command(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    let mut s = load_store(&state.store);
    let before = s.commands.len();
    s.commands.retain(|c| c.id != id);
    if s.commands.len() == before {
        return Ok(()); // already gone — idempotent
    }
    save_store(&state.store, &s)
}

// ---- `cetus slash …` ------------------------------------------------------
// Same store and validation as the editor, but addressed by name (what the user
// calls a command) and strict: an agent must not overwrite a command it didn't
// know about, nor hear "deleted" about one that was never there.

/// What `cetus slash edit` changes; absent fields stay as they are.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlashCommandPatch {
    pub name: Option<String>,
    pub description: Option<String>,
    pub prompt: Option<String>,
}

fn find(s: &SlashStore, name: &str) -> CmdResult<usize> {
    let name = normalize_name(name);
    s.commands
        .iter()
        .position(|c| c.name.eq_ignore_ascii_case(&name))
        .ok_or_else(|| format!("no command named /{name} — see `cetus slash list`"))
}

/// The editor trims an overlong prompt the user can see; an agent would never
/// notice the lost tail, so tell it instead.
fn check_lengths(
    name: Option<&str>,
    description: Option<&str>,
    prompt: Option<&str>,
) -> CmdResult<()> {
    for (what, value, max) in [
        ("name", name, MAX_NAME_CHARS),
        ("description", description, MAX_DESC_CHARS),
        ("prompt", prompt, MAX_PROMPT_CHARS),
    ] {
        let n = value.map_or(0, |v| v.trim().chars().count());
        if n > max {
            return Err(format!(
                "{what} is too long: {n} characters, the limit is {max}"
            ));
        }
    }
    Ok(())
}

fn create(s: &mut SlashStore, input: SlashCommandInput) -> CmdResult<SlashCommand> {
    check_lengths(
        Some(&input.name),
        Some(&input.description),
        Some(&input.prompt),
    )?;
    if find(s, &input.name).is_ok() {
        let name = normalize_name(&input.name);
        return Err(format!(
            "a command named /{name} already exists; change it with `cetus slash edit {name}`"
        ));
    }
    upsert(s, SlashCommandInput { id: None, ..input })
}

fn edit(s: &mut SlashStore, name: &str, patch: SlashCommandPatch) -> CmdResult<SlashCommand> {
    check_lengths(
        patch.name.as_deref(),
        patch.description.as_deref(),
        patch.prompt.as_deref(),
    )?;
    let current = s.commands[find(s, name)?].clone();
    upsert(
        s,
        SlashCommandInput {
            id: Some(current.id),
            name: patch.name.unwrap_or(current.name),
            description: patch.description.unwrap_or(current.description),
            prompt: patch.prompt.unwrap_or(current.prompt),
        },
    )
}

pub fn list(store: &Store) -> Vec<SlashCommand> {
    let mut commands = load_store(store).commands;
    commands.sort_by_key(|c| c.name.to_lowercase());
    commands
}

pub fn cli_get(store: &Store, name: &str) -> CmdResult<SlashCommand> {
    let s = load_store(store);
    find(&s, name).map(|i| s.commands[i].clone())
}

pub fn cli_create(store: &Store, input: SlashCommandInput) -> CmdResult<SlashCommand> {
    let mut s = load_store(store);
    let saved = create(&mut s, input)?;
    save_store(store, &s)?;
    Ok(saved)
}

pub fn cli_edit(store: &Store, name: &str, patch: SlashCommandPatch) -> CmdResult<SlashCommand> {
    let mut s = load_store(store);
    let saved = edit(&mut s, name, patch)?;
    save_store(store, &s)?;
    Ok(saved)
}

pub fn cli_delete(store: &Store, name: &str) -> CmdResult<SlashCommand> {
    let mut s = load_store(store);
    let i = find(&s, name)?;
    let removed = s.commands.remove(i);
    save_store(store, &s)?;
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(name: &str, prompt: &str) -> SlashCommandInput {
        SlashCommandInput {
            id: None,
            name: name.into(),
            description: "d".into(),
            prompt: prompt.into(),
        }
    }

    #[test]
    fn create_refuses_to_overwrite() {
        let mut s = SlashStore::default();
        create(&mut s, input("/review", "one")).unwrap();
        assert_eq!(s.commands[0].name, "review");
        assert!(create(&mut s, input("Review", "two"))
            .unwrap_err()
            .contains("already exists"));
        assert_eq!(s.commands[0].prompt, "one");
        assert!(create(&mut s, input("分析", "x")).is_err());
        assert!(create(&mut s, input("empty", "  ")).is_err());
    }

    #[test]
    fn edit_keeps_fields_it_was_not_given() {
        let mut s = SlashStore::default();
        let made = create(&mut s, input("a", "one")).unwrap();
        create(&mut s, input("b", "two")).unwrap();
        let patch = SlashCommandPatch {
            prompt: Some("new".into()),
            ..Default::default()
        };
        let saved = edit(&mut s, "/A", patch).unwrap();
        assert_eq!(
            (
                saved.id,
                saved.name.as_str(),
                saved.description.as_str(),
                saved.prompt.as_str()
            ),
            (made.id, "a", "d", "new")
        );
        let rename = |to: &str| SlashCommandPatch {
            name: Some(to.into()),
            ..Default::default()
        };
        assert!(edit(&mut s, "a", rename("B")).is_err());
        assert_eq!(edit(&mut s, "a", rename("c")).unwrap().name, "c");
        assert!(edit(&mut s, "a", rename("d")).is_err());
    }

    #[test]
    fn overlong_text_is_refused_not_cut() {
        let mut s = SlashStore::default();
        let long = "长".repeat(MAX_PROMPT_CHARS + 1);
        assert!(create(&mut s, input("a", &long))
            .unwrap_err()
            .contains("too long"));
        assert!(s.commands.is_empty());
    }
}
