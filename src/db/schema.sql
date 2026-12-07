PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS spaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT '●',
    color TEXT NOT NULL DEFAULT '#6366f1',
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS custom_modules (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'custom',
    description TEXT NOT NULL DEFAULT '',
    storage TEXT NOT NULL DEFAULT 'module_items',
    renderer TEXT NOT NULL DEFAULT 'table',
    statuses_json TEXT NOT NULL DEFAULT '["open","in_progress","done"]',
    fields_json TEXT NOT NULL DEFAULT '[]',
    is_builtin INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS templates (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    default_modules TEXT NOT NULL DEFAULT '[]',
    columns_json TEXT NOT NULL DEFAULT '[]',
    custom_field_schema TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    lifecycle TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle IN ('active', 'sidelined', 'completed', 'archived')),
    domain TEXT NOT NULL DEFAULT 'dev',
    template_id TEXT NOT NULL DEFAULT 'dev',
    enabled_modules TEXT NOT NULL DEFAULT '["kanban","sprints","timeline","git_links"]',
    columns_json TEXT NOT NULL DEFAULT '["backlog","todo","in_progress","in_review","done"]',
    wip_limits_json TEXT NOT NULL DEFAULT '{"in_progress":3,"in_review":3}',
    repo_path TEXT,
    resume_summary TEXT NOT NULL DEFAULT '',
    custom_fields TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_projects_lifecycle ON projects(lifecycle);
CREATE INDEX IF NOT EXISTS idx_projects_slug ON projects(slug);

CREATE TABLE IF NOT EXISTS sprints (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    goal TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'active', 'completed')),
    start_date TEXT,
    end_date TEXT,
    committed_points INTEGER NOT NULL DEFAULT 0,
    completed_points INTEGER NOT NULL DEFAULT 0,
    retro_went_well TEXT NOT NULL DEFAULT '',
    retro_to_improve TEXT NOT NULL DEFAULT '',
    retro_actions TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sprints_project_status ON sprints(project_id, status);

CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'todo',
    priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
    assignee TEXT,
    claimed_by_agent TEXT,
    claimed_at TEXT,
    tags TEXT NOT NULL DEFAULT '[]',
    due_date TEXT,
    custom_fields TEXT NOT NULL DEFAULT '{}',
    position REAL NOT NULL DEFAULT 0.0,
    sprint_id TEXT REFERENCES sprints(id) ON DELETE SET NULL,
    story_points INTEGER,
    started_at TEXT,
    completed_at TEXT,
    blocked_reason TEXT,
    checklist_json TEXT NOT NULL DEFAULT '[]',
    is_focus INTEGER NOT NULL DEFAULT 0,
    recurrence TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_project_status ON tasks(project_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_claimed ON tasks(claimed_by_agent);

CREATE TABLE IF NOT EXISTS milestones (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL DEFAULT 'custom' CHECK (kind IN ('release', 'academic', 'defense', 'submission', 'custom')),
    due_date TEXT,
    status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'in_progress', 'completed', 'missed')),
    depends_on TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_milestones_project ON milestones(project_id);

CREATE TABLE IF NOT EXISTS agent_presence (
    agent_id TEXT PRIMARY KEY,
    agent_name TEXT NOT NULL,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
    state TEXT NOT NULL DEFAULT 'idle' CHECK (state IN ('working', 'in_review', 'blocked', 'idle')),
    current_action TEXT NOT NULL DEFAULT '',
    workspace TEXT,
    branch TEXT,
    metadata TEXT NOT NULL DEFAULT '{}',
    last_heartbeat TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_agent_presence_project ON agent_presence(project_id);
CREATE INDEX IF NOT EXISTS idx_agent_presence_heartbeat ON agent_presence(last_heartbeat);

CREATE TABLE IF NOT EXISTS logs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
    kind TEXT NOT NULL DEFAULT 'progress' CHECK (kind IN ('decision', 'handoff', 'progress', 'blocker', 'advisor_note', 'git_event')),
    author TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    links TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_logs_project_created ON logs(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_logs_kind ON logs(kind);

CREATE TABLE IF NOT EXISTS module_items (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    module_id TEXT NOT NULL,
    item_type TEXT NOT NULL DEFAULT 'item',
    title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    data_json TEXT NOT NULL DEFAULT '{}',
    position REAL NOT NULL DEFAULT 0.0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_module_items_project_mod ON module_items(project_id, module_id);

CREATE TABLE IF NOT EXISTS inbox_items (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    domain TEXT NOT NULL DEFAULT 'life',
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'promoted', 'archived')),
    promoted_task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_inbox_status ON inbox_items(status, created_at DESC);

CREATE TABLE IF NOT EXISTS weekly_reviews (
    id TEXT PRIMARY KEY,
    week_start TEXT NOT NULL UNIQUE,
    wins TEXT NOT NULL DEFAULT '',
    drainers TEXT NOT NULL DEFAULT '',
    next_week_focus TEXT NOT NULL DEFAULT '',
    energy_score INTEGER NOT NULL DEFAULT 3 CHECK (energy_score BETWEEN 1 AND 5),
    stats_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
