use std::collections::BTreeMap;
use std::fmt::Write;

use anyhow::Result;
use serde_json::Value;

use crate::db::{now_iso, slugify, Database};
use crate::models::{LogEntry, Milestone, ModuleDefinition, ModuleItem, Project, Task};

pub const DEFAULT_MODULES_JSON: &str = include_str!("../../config/modules/modules.json");

#[derive(Debug, Clone)]
pub struct ModuleRegistry {
    modules: Vec<ModuleDefinition>,
}

impl ModuleRegistry {
    pub fn load_default() -> Result<Self> {
        let modules: Vec<ModuleDefinition> = serde_json::from_str(DEFAULT_MODULES_JSON)?;
        Ok(Self { modules })
    }

    pub fn list(&self) -> &[ModuleDefinition] {
        &self.modules
    }

    pub fn get(&self, id: &str) -> Option<&ModuleDefinition> {
        self.modules.iter().find(|m| m.id == id)
    }

    /// Normalize/validate status and ensure data is a JSON object.
    /// Allows custom unknown modules too for maximum extensibility.
    pub fn normalize_item(&self, module_id: &str, status: Option<String>, data: Value) -> (String, Value) {
        let default_status = self
            .get(module_id)
            .and_then(|m| m.statuses.first().cloned())
            .unwrap_or_else(|| "open".to_string());
        let final_status = status
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(default_status);
        let final_data = match data {
            Value::Object(_) => data,
            Value::Null => serde_json::json!({}),
            other => serde_json::json!({ "value": other }),
        };
        (final_status, final_data)
    }
}

pub fn export_project_json(db: &Database, project: &Project) -> Result<String> {
    let tasks = db.list_tasks(Some(&project.id), None, None, None)?;
    let milestones = db.list_milestones(Some(&project.id))?;
    let logs = db.list_logs(Some(&project.id), None, 500)?;
    let module_items = db.list_module_items(&project.id, None, None)?;

    let bundle = serde_json::json!({
        "version": 1,
        "exported_at": now_iso(),
        "project": project,
        "tasks": tasks,
        "milestones": milestones,
        "logs": logs,
        "module_items": module_items,
    });

    Ok(serde_json::to_string_pretty(&bundle)?)
}

pub fn export_project_markdown(
    db: &Database,
    registry: &ModuleRegistry,
    project: &Project,
) -> Result<String> {
    let tasks = db.list_tasks(Some(&project.id), None, None, None)?;
    let milestones = db.list_milestones(Some(&project.id))?;
    let logs = db.list_logs(Some(&project.id), None, 500)?;
    let module_items = db.list_module_items(&project.id, None, None)?;

    let mut out = String::new();

    writeln!(out, "# {}", project.name)?;
    writeln!(out)?;
    writeln!(out, "- **Slug:** `{}`", project.slug)?;
    writeln!(out, "- **Lifecycle:** `{}`", project.lifecycle)?;
    writeln!(out, "- **Template:** `{}`", project.template_id)?;
    let repo = project.repo_path.as_deref().filter(|s| !s.trim().is_empty()).unwrap_or("-");
    writeln!(out, "- **Repo:** `{}`", repo)?;
    let enabled = if project.enabled_modules.is_empty() {
        "-".to_string()
    } else {
        project.enabled_modules.join(", ")
    };
    writeln!(out, "- **Enabled Modules:** {}", enabled)?;
    writeln!(out, "- **Updated:** {}", project.updated_at)?;

    if !project.description.trim().is_empty() {
        writeln!(out)?;
        writeln!(out, "{}", project.description.trim())?;
    }

    if !project.resume_summary.trim().is_empty() {
        writeln!(out)?;
        writeln!(out, "## Resume Summary")?;
        writeln!(out)?;
        writeln!(out, "{}", project.resume_summary.trim())?;
    }

    write_milestones_md(&mut out, &milestones)?;
    write_tasks_md(&mut out, &tasks)?;
    write_modules_md(&mut out, registry, &module_items)?;
    write_logs_md(&mut out, &logs)?;

    Ok(out)
}

pub fn export_project_bibtex(db: &Database, project: &Project) -> Result<String> {
    let items = db.list_module_items(&project.id, Some("literature"), None)?;
    if items.is_empty() {
        return Ok(format!(
            "% No literature items found for project {}\n",
            project.name
        ));
    }

    let mut out = String::new();
    for (idx, item) in items.iter().enumerate() {
        if idx > 0 {
            writeln!(out)?;
        }
        let raw_bibtex = field_str(&item.data, "bibtex");
        if !raw_bibtex.is_empty() {
            writeln!(out, "{}", raw_bibtex)?;
            continue;
        }

        let cite_key_raw = field_str(&item.data, "cite_key");
        let cite_key = if cite_key_raw.is_empty() {
            slugify(&item.title)
        } else {
            cite_key_raw
                .split_whitespace()
                .collect::<Vec<_>>()
                .join("_")
        };

        let authors = field_str(&item.data, "authors");
        let year = field_str(&item.data, "year");
        let venue = field_str(&item.data, "venue");
        let doi_url = field_str(&item.data, "doi_url");
        let howpublished = match (venue.is_empty(), doi_url.is_empty()) {
            (false, false) => format!("{venue} ({doi_url})"),
            (false, true) => venue,
            (true, false) => doi_url,
            (true, true) => String::new(),
        };

        writeln!(out, "@misc{{{cite_key},")?;
        writeln!(out, "  title = {{{}}},", sanitize_bibtex_value(&item.title))?;
        writeln!(out, "  author = {{{}}},", sanitize_bibtex_value(&authors))?;
        writeln!(out, "  year = {{{}}},", sanitize_bibtex_value(&year))?;
        writeln!(
            out,
            "  howpublished = {{{}}},",
            sanitize_bibtex_value(&howpublished)
        )?;
        writeln!(
            out,
            "  note = {{Status: {}}}",
            sanitize_bibtex_value(&item.status)
        )?;
        writeln!(out, "}}")?;
    }

    Ok(out)
}

fn write_milestones_md(out: &mut String, milestones: &[Milestone]) -> Result<()> {
    writeln!(out)?;
    writeln!(out, "## Milestones")?;
    writeln!(out)?;
    if milestones.is_empty() {
        writeln!(out, "_No milestones._")?;
        return Ok(());
    }

    writeln!(out, "| Title | Kind | Due Date | Status |")?;
    writeln!(out, "| --- | --- | --- | --- |")?;
    for m in milestones {
        let due = m.due_date.as_deref().unwrap_or("-");
        writeln!(
            out,
            "| {} | {} | {} | {} |",
            md_cell(&m.title),
            md_cell(&m.kind),
            md_cell(due),
            md_cell(&m.status)
        )?;
    }
    Ok(())
}

fn write_tasks_md(out: &mut String, tasks: &[Task]) -> Result<()> {
    writeln!(out)?;
    writeln!(out, "## Tasks")?;
    writeln!(out)?;
    if tasks.is_empty() {
        writeln!(out, "_No tasks._")?;
        return Ok(());
    }

    writeln!(
        out,
        "| Title | Status | Priority | Assignee | Claimed By | Tags |"
    )?;
    writeln!(out, "| --- | --- | --- | --- | --- | --- |")?;
    for t in tasks {
        let assignee = t.assignee.as_deref().unwrap_or("-");
        let claimed_by = t.claimed_by_agent.as_deref().unwrap_or("-");
        let tags = if t.tags.is_empty() {
            "-".to_string()
        } else {
            t.tags.join(", ")
        };
        writeln!(
            out,
            "| {} | {} | {} | {} | {} | {} |",
            md_cell(&t.title),
            md_cell(&t.status),
            md_cell(&t.priority),
            md_cell(assignee),
            md_cell(claimed_by),
            md_cell(&tags)
        )?;
    }
    Ok(())
}

fn write_modules_md(
    out: &mut String,
    registry: &ModuleRegistry,
    module_items: &[ModuleItem],
) -> Result<()> {
    if module_items.is_empty() {
        return Ok(());
    }

    let mut grouped: BTreeMap<String, Vec<&ModuleItem>> = BTreeMap::new();
    for item in module_items {
        grouped.entry(item.module_id.clone()).or_default().push(item);
    }

    // Emit registered modules in registry order first, then any custom modules alphabetically.
    let mut ordered_ids: Vec<String> = Vec::new();
    for def in registry.list() {
        if grouped.contains_key(&def.id) {
            ordered_ids.push(def.id.clone());
        }
    }
    for key in grouped.keys() {
        if !ordered_ids.contains(key) {
            ordered_ids.push(key.clone());
        }
    }

    for module_id in ordered_ids {
        let Some(items) = grouped.get(&module_id) else {
            continue;
        };
        let def = registry.get(&module_id);
        let heading = def.map(|d| d.name.as_str()).unwrap_or(&module_id);

        writeln!(out)?;
        writeln!(out, "## {}", heading)?;
        writeln!(out)?;

        match module_id.as_str() {
            "literature" => write_literature_md(out, items)?,
            "experiments" => write_experiments_md(out, items)?,
            "chapters" => write_chapters_md(out, items)?,
            "advisor_notes" => write_advisor_notes_md(out, items)?,
            "git_links" => write_git_links_md(out, items)?,
            _ => write_custom_module_md(out, def, items)?,
        }
    }

    Ok(())
}

fn write_literature_md(out: &mut String, items: &[&ModuleItem]) -> Result<()> {
    writeln!(
        out,
        "| Title | Authors | Year | Status | Theme | Chapter | Key Findings | Research Gap | DOI/URL |"
    )?;
    writeln!(
        out,
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- |"
    )?;
    for item in items {
        let authors = field_str(&item.data, "authors");
        let year = field_str(&item.data, "year");
        let theme = field_str(&item.data, "theme");
        let chapter = field_str(&item.data, "chapter");
        let key_findings = field_str(&item.data, "key_findings");
        let research_gap = field_str(&item.data, "research_gap");
        let doi_url = field_str(&item.data, "doi_url");
        writeln!(
            out,
            "| {} | {} | {} | {} | {} | {} | {} | {} | {} |",
            md_cell(&item.title),
            md_cell(&authors),
            md_cell(&year),
            md_cell(&item.status),
            md_cell(&theme),
            md_cell(&chapter),
            md_cell(&key_findings),
            md_cell(&research_gap),
            md_cell(&doi_url)
        )?;
    }
    Ok(())
}

fn write_experiments_md(out: &mut String, items: &[&ModuleItem]) -> Result<()> {
    for (idx, item) in items.iter().enumerate() {
        if idx > 0 {
            writeln!(out)?;
        }
        writeln!(out, "### {}", item.title)?;
        writeln!(out)?;
        writeln!(out, "- **Status:** `{}`", item.status)?;
        write_labeled_field(out, "Hypothesis", &field_str(&item.data, "hypothesis"))?;
        write_labeled_field(out, "Parameters", &field_str(&item.data, "parameters"))?;
        write_labeled_field(out, "Dataset", &field_str(&item.data, "dataset"))?;
        write_labeled_field(out, "Code Version", &field_str(&item.data, "code_version"))?;
        write_labeled_field(out, "Metrics", &field_str(&item.data, "metrics"))?;
        write_labeled_field(out, "Conclusion", &field_str(&item.data, "conclusion"))?;
    }
    Ok(())
}

fn write_chapters_md(out: &mut String, items: &[&ModuleItem]) -> Result<()> {
    writeln!(out, "| Section | Title | Status | Words |")?;
    writeln!(out, "| --- | --- | --- | --- |")?;

    let mut total_words: u64 = 0;
    let mut total_target: u64 = 0;

    for item in items {
        let section_code = field_str(&item.data, "section_code");
        let words = json_u64(item.data.get("word_count"));
        let target = json_u64(item.data.get("word_target"));
        total_words = total_words.saturating_add(words);
        total_target = total_target.saturating_add(target);

        let words_display = if target > 0 {
            format!("{words} / {target}")
        } else {
            format!("{words} / -")
        };

        writeln!(
            out,
            "| {} | {} | {} | {} |",
            md_cell(&section_code),
            md_cell(&item.title),
            md_cell(&item.status),
            md_cell(&words_display)
        )?;
    }

    writeln!(out)?;
    if total_target > 0 {
        writeln!(
            out,
            "**Total Words:** {} / {}",
            total_words, total_target
        )?;
    } else {
        writeln!(out, "**Total Words:** {}", total_words)?;
    }
    Ok(())
}

fn write_advisor_notes_md(out: &mut String, items: &[&ModuleItem]) -> Result<()> {
    for (idx, item) in items.iter().enumerate() {
        if idx > 0 {
            writeln!(out)?;
        }
        writeln!(out, "### {}", item.title)?;
        writeln!(out)?;
        writeln!(
            out,
            "- **Date:** {}",
            field_or_dash(&item.data, "meeting_date")
        )?;
        writeln!(out, "- **Advisor:** {}", field_or_dash(&item.data, "advisor"))?;
        writeln!(out, "- **Status:** `{}`", item.status)?;
        write_labeled_field(out, "Agenda", &field_str(&item.data, "agenda"))?;
        write_labeled_field(out, "Feedback", &field_str(&item.data, "feedback"))?;
        write_labeled_field(out, "Action Items", &field_str(&item.data, "action_items"))?;
    }
    Ok(())
}

fn write_git_links_md(out: &mut String, items: &[&ModuleItem]) -> Result<()> {
    writeln!(
        out,
        "| Title | Kind | Ref | CI Status | Agent | URL | Notes |"
    )?;
    writeln!(out, "| --- | --- | --- | --- | --- | --- | --- |")?;
    for item in items {
        writeln!(
            out,
            "| {} | {} | {} | {} | {} | {} | {} |",
            md_cell(&item.title),
            md_cell(&field_str(&item.data, "kind")),
            md_cell(&field_str(&item.data, "ref_name")),
            md_cell(&field_str(&item.data, "ci_status")),
            md_cell(&field_str(&item.data, "agent")),
            md_cell(&field_str(&item.data, "url")),
            md_cell(&field_str(&item.data, "notes"))
        )?;
    }
    Ok(())
}

fn write_custom_module_md(
    out: &mut String,
    def: Option<&ModuleDefinition>,
    items: &[&ModuleItem],
) -> Result<()> {
    for item in items {
        writeln!(out, "- **{}** (`{}`)", item.title, item.status)?;
        if let Some(obj) = item.data.as_object() {
            for (k, v) in obj {
                let label = def
                    .and_then(|d| d.fields.iter().find(|f| f.key == *k))
                    .map(|f| f.label.as_str())
                    .unwrap_or(k.as_str());
                let val = json_str(Some(v));
                if !val.is_empty() {
                    writeln!(out, "  - **{}:** {}", label, val.replace('\n', " "))?;
                }
            }
        }
    }
    Ok(())
}

fn write_logs_md(out: &mut String, logs: &[LogEntry]) -> Result<()> {
    writeln!(out)?;
    writeln!(out, "## Decision & Activity Log")?;
    writeln!(out)?;
    if logs.is_empty() {
        writeln!(out, "_No log entries._")?;
        return Ok(());
    }

    for entry in logs {
        writeln!(
            out,
            "- **{}** `[{}]` **{}** — {}",
            entry.created_at, entry.kind, entry.author, entry.title
        )?;
        if !entry.body.trim().is_empty() {
            for line in entry.body.trim().lines() {
                writeln!(out, "  {}", line)?;
            }
        }
        if !entry.links.is_empty() {
            writeln!(out, "  - Links: {}", entry.links.join(", "))?;
        }
    }
    Ok(())
}

fn write_labeled_field(out: &mut String, label: &str, value: &str) -> Result<()> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        writeln!(out, "- **{}:** -", label)?;
    } else if trimmed.contains('\n') {
        writeln!(out, "- **{}:**", label)?;
        for line in trimmed.lines() {
            writeln!(out, "  {}", line)?;
        }
    } else {
        writeln!(out, "- **{}:** {}", label, trimmed)?;
    }
    Ok(())
}

fn field_str(data: &Value, key: &str) -> String {
    json_str(data.get(key))
}

fn field_or_dash(data: &Value, key: &str) -> String {
    let s = field_str(data, key);
    if s.is_empty() {
        "-".to_string()
    } else {
        s
    }
}

fn json_str(val: Option<&Value>) -> String {
    match val {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Bool(b)) => b.to_string(),
        Some(Value::Array(arr)) => arr
            .iter()
            .map(|v| json_str(Some(v)))
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(", "),
        Some(other) => other.to_string(),
    }
}

fn json_u64(val: Option<&Value>) -> u64 {
    match val {
        Some(Value::Number(n)) => n
            .as_u64()
            .or_else(|| n.as_f64().map(|f| f.max(0.0) as u64))
            .unwrap_or(0),
        Some(Value::String(s)) => s.trim().parse::<u64>().unwrap_or(0),
        _ => 0,
    }
}

fn md_cell(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return "-".to_string();
    }
    trimmed
        .replace('|', "\\|")
        .replace("\r\n", "<br>")
        .replace('\n', "<br>")
}

fn sanitize_bibtex_value(raw: &str) -> String {
    raw.trim()
        .replace("\r\n", " ")
        .replace('\n', " ")
        .replace('{', "\\{")
        .replace('}', "\\}")
}
