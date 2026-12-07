use anyhow::{Context, Result};
use clap::{Parser, Subcommand};
use sha2::{Digest, Sha256};
use std::fmt::Write;
use std::path::PathBuf;
use std::sync::Arc;

use pms::db::Database;
use pms::modules::ModuleRegistry;

#[derive(Parser)]
#[command(name = "pms", version, about = "Lightweight local-first PM dashboard & multi-agent MCP hub")]
struct Cli {
    /// Path to SQLite database file (defaults to ~/.pms/pms.db or PMS_DB_PATH)
    #[arg(long, env = "PMS_DB_PATH", global = true)]
    db: Option<PathBuf>,

    /// Path to env file for secrets/config overrides (defaults to ~/.pms/secrets.env or PMS_ENV_FILE)
    #[allow(dead_code)]
    #[arg(long = "env-file", env = "PMS_ENV_FILE", global = true)]
    env_file: Option<PathBuf>,

    /// Override directory for SQLite backup snapshots (defaults to <db-dir>/backups or PMS_BACKUP_DIR)
    #[arg(long = "backup-dir", env = "PMS_BACKUP_DIR", global = true)]
    backup_dir: Option<PathBuf>,

    /// Override directory for drop-in UI/module plugins (defaults to ~/.pms/plugins or PMS_PLUGINS_DIR)
    #[arg(long = "plugins-dir", env = "PMS_PLUGINS_DIR", global = true)]
    plugins_dir: Option<PathBuf>,

    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Start the local web dashboard, REST API, SSE stream, and /mcp HTTP endpoint
    Serve {
        #[arg(long, env = "PMS_HOST", default_value = "127.0.0.1")]
        host: String,
        #[arg(long, env = "PMS_PORT", default_value_t = 4310)]
        port: u16,
        /// Optional secret token protecting /mcp (and blocking proxied access to the dashboard unless --app-password is set)
        #[arg(long, env = "PMS_MCP_TOKEN")]
        mcp_token: Option<String>,
        /// Optional password protecting the web dashboard & REST API (for remote/tunneled access)
        #[arg(long, env = "PMS_APP_PASSWORD")]
        app_password: Option<String>,
        /// Allow binding to a non-loopback host without --app-password (only for trusted private networks)
        #[arg(long, default_value_t = false)]
        allow_insecure_no_auth: bool,
        /// Trust reverse-proxy IP headers (CF-Connecting-IP, X-Forwarded-For, X-Real-IP) for rate limiting
        #[arg(long, env = "PMS_TRUST_PROXY", default_value_t = false)]
        trust_proxy: bool,
    },
    /// Run as a stdio MCP server (local SQLite, or bridge to a remote Home-PC server via --remote)
    Mcp {
        /// Optional base URL of running local `pms serve` instance for instant SSE dashboard pings
        #[arg(long, env = "PMS_NOTIFY_URL", default_value = "http://127.0.0.1:4310")]
        notify_url: String,
        /// Optional remote PulsePM MCP endpoint (e.g. https://home-pc.tail1234.ts.net/mcp) for stdio-to-HTTPS bridging
        #[arg(long, env = "PMS_REMOTE_URL")]
        remote: Option<String>,
        /// Optional MCP Bearer token when bridging to a remote PulsePM server
        #[arg(long, env = "PMS_MCP_TOKEN")]
        mcp_token: Option<String>,
    },
    /// Export a project to markdown, json, or bibtex
    Export {
        /// Project ID or slug
        project: String,
        /// Format: markdown | json | bibtex
        #[arg(long, default_value = "markdown")]
        format: String,
    },
    /// Create a WAL-safe SQLite backup snapshot
    Backup,
    /// Restore the SQLite database from a verified backup snapshot
    Restore {
        /// Path to backup .db file
        file: PathBuf,
    },
    /// Generate random secrets suitable for PMS_APP_PASSWORD and PMS_MCP_TOKEN
    GenSecrets,
}

fn resolve_env_file_from_args() -> Option<PathBuf> {
    let mut args = std::env::args_os().skip(1);
    while let Some(arg) = args.next() {
        let s = arg.to_string_lossy();
        if s == "--" {
            break;
        }
        if s == "--env-file" {
            if let Some(val) = args.next() {
                if !val.is_empty() {
                    return Some(PathBuf::from(val));
                }
            }
        } else if let Some(rest) = s.strip_prefix("--env-file=") {
            if !rest.is_empty() {
                return Some(PathBuf::from(rest));
            }
        }
    }
    if let Some(val) = std::env::var_os("PMS_ENV_FILE") {
        if !val.is_empty() {
            return Some(PathBuf::from(val));
        }
    }
    dirs::home_dir().map(|h| h.join(".pms").join("secrets.env"))
}

fn load_env_overrides() {
    let Some(env_path) = resolve_env_file_from_args() else {
        return;
    };
    if !env_path.is_file() {
        return;
    }
    for (k, v) in pms::server::auth::load_env_file(&env_path) {
        if std::env::var_os(&k).is_none() {
            std::env::set_var(&k, &v);
        }
    }
}

fn resolve_db_path(explicit: Option<PathBuf>) -> PathBuf {
    if let Some(p) = explicit {
        return p;
    }
    if let Some(home) = dirs::home_dir() {
        return home.join(".pms").join("pms.db");
    }
    PathBuf::from("pms.db")
}

fn open_db_and_registry(
    explicit: Option<PathBuf>,
    backup_dir: Option<PathBuf>,
) -> Result<(Arc<Database>, Arc<ModuleRegistry>)> {
    let db_path = resolve_db_path(explicit);
    let db = Arc::new(Database::open_with_backup_dir(&db_path, backup_dir)?);
    let registry = Arc::new(ModuleRegistry::load_default()?);
    Ok((db, registry))
}

fn generate_hex_secret(label: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(label);
    hasher.update(uuid::Uuid::new_v4().as_bytes());
    hasher.update(uuid::Uuid::new_v4().as_bytes());
    let digest = hasher.finalize();
    let bytes: &[u8] = digest.as_ref();
    let mut hex = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        let _ = write!(&mut hex, "{:02x}", b);
    }
    hex
}

#[tokio::main]
async fn main() -> Result<()> {
    load_env_overrides();
    let cli = Cli::parse();

    match cli.command {
        Commands::Serve {
            host,
            port,
            mcp_token,
            app_password,
            allow_insecure_no_auth,
            trust_proxy,
        } => {
            if !matches!(host.as_str(), "127.0.0.1" | "localhost" | "::1")
                && app_password
                    .as_deref()
                    .map(|s| s.trim().is_empty())
                    .unwrap_or(true)
                && !allow_insecure_no_auth
            {
                anyhow::bail!(
                    "Refusing to bind non-loopback host '{}' without --app-password / PMS_APP_PASSWORD (pass --allow-insecure-no-auth only on trusted private networks).",
                    host
                );
            }
            let (db, registry) = open_db_and_registry(cli.db, cli.backup_dir)?;
            tracing_subscriber::fmt()
                .with_env_filter(
                    tracing_subscriber::EnvFilter::try_from_default_env()
                        .unwrap_or_else(|_| "pms=info".into()),
                )
                .init();
            pms::server::run_server(
                db,
                registry,
                &host,
                port,
                mcp_token,
                app_password,
                trust_proxy,
                cli.plugins_dir,
            )
            .await?;
        }
        Commands::Mcp {
            notify_url,
            remote,
            mcp_token,
        } => {
            // Never log to stdout in stdio MCP mode; stderr only
            tracing_subscriber::fmt()
                .with_writer(std::io::stderr)
                .with_env_filter(
                    tracing_subscriber::EnvFilter::try_from_default_env()
                        .unwrap_or_else(|_| "pms=warn".into()),
                )
                .init();

            if let Some(remote_url) = remote.filter(|s| !s.trim().is_empty()) {
                pms::mcp::run_stdio_remote(remote_url, mcp_token).await?;
            } else {
                let (db, registry) = open_db_and_registry(cli.db, cli.backup_dir)?;
                pms::mcp::run_stdio(db, registry, Some(notify_url)).await?;
            }
        }
        Commands::Export { project, format } => {
            let (db, registry) = open_db_and_registry(cli.db, cli.backup_dir)?;
            let proj = db
                .get_project_by_id_or_slug(&project)?
                .ok_or_else(|| anyhow::anyhow!("Project not found: {}", project))?;
            let output = match format.as_str() {
                "json" => pms::modules::export_project_json(&db, &proj)?,
                "bibtex" => pms::modules::export_project_bibtex(&db, &proj)?,
                _ => pms::modules::export_project_markdown(&db, &registry, &proj)?,
            };
            println!("{}", output);
        }
        Commands::Backup => {
            let (db, _) = open_db_and_registry(cli.db, cli.backup_dir)?;
            let info = db.create_backup(14)?;
            println!("Created backup: {} ({} bytes)", info.filename, info.size_bytes);
        }
        Commands::Restore { file } => {
            if !file.is_file() {
                anyhow::bail!("Backup file does not exist or is not a regular file: {}", file.display());
            }
            {
                let check_conn = rusqlite::Connection::open(&file).with_context(|| {
                    format!("Failed to open backup file as SQLite DB: {}", file.display())
                })?;
                let _count: i64 = check_conn
                    .query_row("SELECT count(*) FROM sqlite_master", [], |r| r.get(0))
                    .with_context(|| {
                        format!(
                            "Backup file failed SQLite integrity query: {}",
                            file.display()
                        )
                    })?;
            }

            let db_path = resolve_db_path(cli.db);
            if db_path.exists() {
                if let (Ok(src_canon), Ok(dst_canon)) =
                    (std::fs::canonicalize(&file), std::fs::canonicalize(&db_path))
                {
                    if src_canon == dst_canon {
                        anyhow::bail!(
                            "Source backup and destination database are the same file: {}",
                            db_path.display()
                        );
                    }
                }
                let db = Database::open_with_backup_dir(&db_path, cli.backup_dir)?;
                let safety = db.create_backup(14)?;
                println!(
                    "Created pre-restore safety backup: {} ({} bytes)",
                    safety.filename, safety.size_bytes
                );
                db.checkpoint_wal()?;
                drop(db);
            } else if let Some(parent) = db_path.parent() {
                if !parent.as_os_str().is_empty() {
                    std::fs::create_dir_all(parent).with_context(|| {
                        format!("Failed to create database directory: {}", parent.display())
                    })?;
                }
            }

            for suffix in ["-wal", "-shm"] {
                let mut sidecar = db_path.as_os_str().to_os_string();
                sidecar.push(suffix);
                let sidecar_path = PathBuf::from(sidecar);
                if sidecar_path.exists() {
                    std::fs::remove_file(&sidecar_path).with_context(|| {
                        format!("Failed to remove stale sidecar: {}", sidecar_path.display())
                    })?;
                }
            }

            let bytes = std::fs::copy(&file, &db_path).with_context(|| {
                format!(
                    "Failed to copy backup {} to {}",
                    file.display(),
                    db_path.display()
                )
            })?;
            println!(
                "Restored database from {} to {} ({} bytes)",
                file.display(),
                db_path.display(),
                bytes
            );
        }
        Commands::GenSecrets => {
            println!("PMS_APP_PASSWORD={}", generate_hex_secret(b"pms-app-password"));
            println!("PMS_MCP_TOKEN={}", generate_hex_secret(b"pms-mcp-token"));
        }
    }

    Ok(())
}
