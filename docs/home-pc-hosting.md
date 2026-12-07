# Hosting PulsePM on Your Home PC (Desktop + Phone PWA)

PulsePM compiles to a single **~4.8 MB** executable (`pms.exe`) using **~3.3 MB private RAM (~14 MB working set)** at idle, making it ideal to run 24/7 on a home PC as your personal **Life Organizer + Dev + Thesis Hub**.

---

## 1. 100% Open-Source, Zero-Overhead Security Stack

PulsePM ships with a hardened, zero-overhead built-in security layer designed for safe self-hosting:

- **Auto-loaded secrets (`~/.pms/secrets.env`)**: `pms serve` automatically loads `PMS_APP_PASSWORD`, `PMS_MCP_TOKEN`, and `PMS_BACKUP_DIR` from `$env:USERPROFILE\.pms\secrets.env` (`~/.pms/secrets.env`) when not set in the environment—so secrets never appear in Task Manager CLI arguments or Scheduled Task definitions.
- **Secret generation (`pms.exe gen-secrets`)**: Generates high-entropy values for `PMS_APP_PASSWORD` and `PMS_MCP_TOKEN`.
- **Signed session cookies**: `PMS_APP_PASSWORD` / `--app-password` mints RFC-2104 HMAC-SHA256 session cookies (`HttpOnly; SameSite=Lax`, plus `Secure` behind HTTPS) with a 14-day TTL.
- **Brute-force rate limiting (`SocketAddr` + `--trust-proxy`)**: `/api/auth/login` enforces a **5-attempt / 15-minute** lockout per client IP (`429 Too Many Requests` + `Retry-After`). By default it keys on the real TCP `SocketAddr` (ignoring spoofed forwarding headers); pass `--trust-proxy` only when running behind a trusted local reverse proxy (Caddy, `cloudflared`, nginx) so the rate limiter reads forwarded client IPs instead of `127.0.0.1`.
- **Strict browser headers & CSRF guard**: Sets strict Content-Security-Policy (CSP) and same-origin headers (no permissive CORS) and enforces the `X-PMS-Requested-With` custom header on state-changing API requests.
- **Request size limit**: Caps incoming HTTP request bodies at **2 MB**.
- **Fail-closed remote & proxy protection**:
  - Binding to a non-loopback address (e.g., `--host 0.0.0.0`) requires authentication unless `--allow-insecure-no-auth` is explicitly passed on a trusted private network.
  - Proxied requests carrying forwarding headers (`X-Forwarded-For`, `Forwarded`, `Cf-Connecting-Ip`, `X-Real-Ip`) to `/` or `/api/*` are automatically blocked (`403 Forbidden`) when `--app-password` / `PMS_APP_PASSWORD` is not enabled.

---

## 2. One-Command Windows Auto-Start Installer

After running `cargo build --release`, install PulsePM as a background service that starts automatically when you log in:

```powershell
# Default: binds 0.0.0.0:4310 (for WireGuard/Tailscale or LAN + auth)
.\scripts\install-home-pc.ps1

# Optional: sync backups directly to OneDrive / Google Drive and trust a local reverse proxy
.\scripts\install-home-pc.ps1 `
  -HostAddr 127.0.0.1 `
  -Port 4310 `
  -BackupDir "$env:USERPROFILE\OneDrive\PulsePM-Backups" `
  -TrustProxy

# Stop pms and remove the Scheduled Task
.\scripts\install-home-pc.ps1 -Uninstall
```

What `install-home-pc.ps1` does:
1. Copies `target\release\pms.exe` to `$env:USERPROFILE\.pms\bin\pms.exe`.
2. If `$env:USERPROFILE\.pms\secrets.env` does not exist yet, runs `pms.exe gen-secrets`, writes `PMS_APP_PASSWORD` and `PMS_MCP_TOKEN` (plus `PMS_BACKUP_DIR` if `-BackupDir` is provided), and locks NTFS permissions to your Windows user only (`icacls ... /inheritance:r /grant:r "$($env:USERNAME):(R,W)"`).
3. Registers and immediately starts a Windows Scheduled Task named **`PulsePM`** running `pms.exe serve --host <HostAddr> --port <Port>` (plus `--trust-proxy` if set) with automatic restart on failure and no 72-hour execution timeout.

Open `$env:USERPROFILE\.pms\secrets.env` to copy your generated `PMS_APP_PASSWORD` (for logging in from your phone/laptop) and `PMS_MCP_TOKEN` (for remote `/mcp` clients).

---

## 3. Recommended Open-Source, Low-RAM Remote Access Options

Pair PulsePM's built-in protections with one of these open-source networking tools depending on whether you want a private mesh/VPN or an HTTPS endpoint:

| Tool | Model & License | Approx. RAM | Best For |
| --- | --- | --- | --- |
| **WireGuard** | Kernel VPN (GPLv2) | **~0 MB** userspace RAM | Highest security, zero third-party control plane |
| **Tailscale / Headscale** | Private WireGuard mesh (OSS client / BSD-3-Clause self-hosted control server) | **~15–25 MB** | Easiest private access from phone + laptop |
| **Caddy** | Automatic HTTPS reverse proxy (Apache-2.0) | **~15–20 MB** | Clean custom domain with automatic Let's Encrypt TLS |
| **`cloudflared`** | Outbound encrypted tunnel (Apache-2.0) | **~15 MB** | Public HTTPS `/mcp` or dashboard without router port-forwarding |
| **`frp`** | Self-hosted reverse proxy tunnel (Apache-2.0) | **~10 MB** | Routing through your own cheap VPS without opening home ports |

### Option A (Recommended) — Tailscale Serve (Private HTTPS for UI, Phone PWA & MCP)

Browsers require **HTTPS** on non-localhost URLs to register Service Workers and install PulsePM as a native mobile PWA. **`tailscale serve`** gives your Home PC an automatic private Let's Encrypt HTTPS URL (`https://<home-pc>.<tailnet>.ts.net`) accessible **only** to your signed-in Tailscale devices — zero router port-forwarding, zero public internet exposure, and `pms.exe` stays bound strictly to `127.0.0.1`:

1. Install **Tailscale** on your Home PC, phone, and any other laptops, sign in to the same Tailscale account, and enable **MagicDNS + HTTPS Certificates** in your Tailscale admin console.
2. On your Home PC, install PulsePM bound strictly to loopback with `--trust-proxy`:
   ```powershell
   .\scripts\install-home-pc.ps1 -HostAddr 127.0.0.1 -Port 4310 -TrustProxy
   ```
3. Expose port `4310` privately over HTTPS to your tailnet (persists across reboots):
   ```powershell
   tailscale serve --bg 4310
   ```
4. **Access UI + Phone PWA from any device:** Open `https://<home-pc>.<tailnet>.ts.net` on your phone or laptop, sign in once with `PMS_APP_PASSWORD` from `$env:USERPROFILE\.pms\secrets.env` (14-day `HttpOnly; Secure` session), and install it to your Home Screen (see Section 4).
5. **Access MCP from other laptops or mobile AI apps:**
   - **Direct Streamable HTTP MCP** (clients supporting remote HTTP MCP + bearer auth): point to `https://<home-pc>.<tailnet>.ts.net/mcp` with `Authorization: Bearer <PMS_MCP_TOKEN>` (or `?token=<PMS_MCP_TOKEN>`).
   - **Stdio MCP clients on another laptop** (Claude Code, Codex, Antigravity, Cursor): copy `pms.exe` to the laptop and use the built-in stdio-to-HTTPS bridge (`pms.exe mcp --remote https://<home-pc>.<tailnet>.ts.net/mcp` with `PMS_MCP_TOKEN`). See [docs/mcp-setup.md](mcp-setup.md) Section 5 for the exact JSON snippet.

### Option B — Plain WireGuard or Tailscale HTTP (LAN/VPN Only)

1. Connect your Home PC, laptop, and phone via **WireGuard** (or **Tailscale** / self-hosted **Headscale**).
2. Run `.\scripts\install-home-pc.ps1` (defaults to `-HostAddr 0.0.0.0 -Port 4310`, loading `PMS_APP_PASSWORD` from `$env:USERPROFILE\.pms\secrets.env`).
3. On your phone or laptop, open `http://<home-pc-vpn-ip-or-tailnet-name>:4310` and sign in with the password from `$env:USERPROFILE\.pms\secrets.env`.

### Option C — Caddy / `cloudflared` / `frp` (Public Domain HTTPS Reverse Proxy or Tunnel)

Keep PulsePM bound strictly to loopback (`127.0.0.1`) with `--trust-proxy` so the proxy terminates TLS in front of it:

```powershell
# Installed via Scheduled Task bound to loopback + trusting local proxy headers:
.\scripts\install-home-pc.ps1 -HostAddr 127.0.0.1 -Port 4310 -TrustProxy

# Reverse proxy example using Caddy:
# caddy reverse-proxy --from pms.example.com --to 127.0.0.1:4310
```

- Opening the HTTPS URL prompts for your passphrase and sets an `HttpOnly; SameSite=Lax; Secure` 14-day session cookie.
- If you run `pms serve` with `PMS_MCP_TOKEN` and **no** `PMS_APP_PASSWORD`, proxied requests to the dashboard and `/api/*` are automatically rejected with `403 Forbidden`.

---

## 4. Install as a Phone App (PWA)

- **Android (Chrome):** Menu `⋮` → **Add to Home screen / Install app**
- **iOS (Safari):** Share button → **Add to Home Screen**

---

## 5. Automatic, Cloud-Synced & Downloadable SQLite Backups + Restore

- **Automatic:** On startup (if no snapshot from today exists) and every 24 hours, `pms serve` creates a WAL-safe hot snapshot via `VACUUM INTO` in `$env:USERPROFILE\.pms\backups\pms-YYYY-MM-DD-HHMMSS.db` (keeping the latest 14 snapshots).
- **Cloud Drive Sync (`--backup-dir` / `PMS_BACKUP_DIR`):** Point backups to a synced folder such as OneDrive or Google Drive (`C:\Users\<YOU>\OneDrive\PulsePM-Backups`) via `--backup-dir`, `PMS_BACKUP_DIR` in `~/.pms/secrets.env`, or `-BackupDir` in `install-home-pc.ps1`.
- **1-Click UI Backup & Download:** Open **Backups** in the sidebar footer → click **Backup Now** to create a snapshot or **Download** on any snapshot to save a `.db` copy directly to your phone or laptop.
- **Manual CLI Backup:**
  ```powershell
  pms.exe backup
  # Or specify a custom destination directory:
  pms.exe backup --backup-dir "C:\Users\<YOU>\OneDrive\PulsePM-Backups"
  ```
- **Safe CLI Restore:** Stop `pms serve` (or let `restore` create an automatic pre-restore safety snapshot first), then run:
  ```powershell
  pms.exe restore "C:\Users\<YOU>\.pms\backups\pms-2026-12-04-120000.db"
  ```
  `pms restore` validates the backup file's SQLite integrity (`PRAGMA integrity_check`), saves a safety snapshot of the current database before replacing it, and cleans up stale `-wal`/`-shm` sidecars.
