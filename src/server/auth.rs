use axum::http::{header, HeaderMap};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fmt::Write;
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub const SESSION_COOKIE_NAME: &str = "pms_session";
pub const SESSION_TTL_SECS: u64 = 14 * 24 * 3600;

const PROXY_HEADERS: [&str; 4] = [
    "cf-connecting-ip",
    "x-forwarded-for",
    "forwarded",
    "x-real-ip",
];
const LOGIN_WINDOW: Duration = Duration::from_secs(900);
const LOGIN_MAX_FAILURES: usize = 5;
const LOGIN_MAX_KEYS: usize = 1024;

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

/// Constant-time byte slice comparison via XOR fold over lengths and bytes.
pub fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    let mut diff: usize = a.len() ^ b.len();
    let max_len = a.len().max(b.len());
    for i in 0..max_len {
        let x = a.get(i).copied().unwrap_or(0);
        let y = b.get(i).copied().unwrap_or(0);
        diff |= (x ^ y) as usize;
    }
    diff == 0
}

pub fn verify_password(expected: &str, candidate: &str) -> bool {
    ct_eq(expected.as_bytes(), candidate.as_bytes())
}

/// Compute RFC 2104 HMAC-SHA256 over `msg` using `key`.
pub fn hmac_sha256(key: &[u8], msg: &[u8]) -> [u8; 32] {
    const BLOCK_SIZE: usize = 64;
    let mut k_block = [0u8; BLOCK_SIZE];
    if key.len() > BLOCK_SIZE {
        let hashed = Sha256::digest(key);
        let hashed_bytes: &[u8] = hashed.as_ref();
        k_block[..hashed_bytes.len()].copy_from_slice(hashed_bytes);
    } else {
        k_block[..key.len()].copy_from_slice(key);
    }

    let mut i_key_pad = [0x36u8; BLOCK_SIZE];
    let mut o_key_pad = [0x5cu8; BLOCK_SIZE];
    for i in 0..BLOCK_SIZE {
        i_key_pad[i] ^= k_block[i];
        o_key_pad[i] ^= k_block[i];
    }

    let mut inner = Sha256::new();
    inner.update(i_key_pad);
    inner.update(msg);
    let inner_digest = inner.finalize();

    let mut outer = Sha256::new();
    outer.update(o_key_pad);
    outer.update(inner_digest);
    let outer_digest = outer.finalize();

    let mut out = [0u8; 32];
    out.copy_from_slice(outer_digest.as_ref());
    out
}

fn compute_mac_hex(app_password: &str, exp_unix: u64) -> String {
    let msg = format!("pms-session-v1|{}", exp_unix);
    let mac = hmac_sha256(app_password.as_bytes(), msg.as_bytes());
    let mut hex = String::with_capacity(mac.len() * 2);
    for b in mac {
        let _ = write!(&mut hex, "{:02x}", b);
    }
    hex
}

pub fn create_session_token(app_password: &str) -> String {
    let exp_unix = now_unix_secs().saturating_add(SESSION_TTL_SECS);
    let hex_mac = compute_mac_hex(app_password, exp_unix);
    format!("{}.{}", exp_unix, hex_mac)
}

pub fn verify_session_token(app_password: &str, token: &str) -> bool {
    let Some((exp_str, mac_hex)) = token.split_once('.') else {
        return false;
    };
    let Ok(exp_unix) = exp_str.parse::<u64>() else {
        return false;
    };
    if exp_unix <= now_unix_secs() {
        return false;
    }
    let expected_mac = compute_mac_hex(app_password, exp_unix);
    ct_eq(expected_mac.as_bytes(), mac_hex.as_bytes())
}

pub fn extract_cookie<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    for value in headers.get_all(header::COOKIE) {
        let Ok(raw) = value.to_str() else {
            continue;
        };
        for part in raw.split(';') {
            let trimmed = part.trim();
            if let Some((k, v)) = trimmed.split_once('=') {
                if k.trim() == name {
                    return Some(v.trim());
                }
            }
        }
    }
    None
}

pub fn is_bearer_authenticated(app_password: Option<&str>, headers: &HeaderMap) -> bool {
    let Some(expected) = app_password else {
        return false;
    };
    if let Some(auth) = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
    {
        if let Some(bearer) = auth
            .strip_prefix("Bearer ")
            .or_else(|| auth.strip_prefix("bearer "))
        {
            if verify_password(expected, bearer.trim()) {
                return true;
            }
        }
    }
    false
}

pub fn is_authenticated(app_password: Option<&str>, headers: &HeaderMap) -> bool {
    let Some(expected) = app_password else {
        return true;
    };
    if let Some(token) = extract_cookie(headers, SESSION_COOKIE_NAME) {
        if verify_session_token(expected, token) {
            return true;
        }
    }
    is_bearer_authenticated(Some(expected), headers)
}

pub fn is_proxied(headers: &HeaderMap) -> bool {
    PROXY_HEADERS.iter().any(|name| headers.contains_key(*name))
}

fn extract_forwarded_ip(headers: &HeaderMap) -> Option<String> {
    if let Some(ip) = headers
        .get("cf-connecting-ip")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(',').next())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return Some(ip.to_string());
    }
    if let Some(ip) = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(',').next())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return Some(ip.to_string());
    }
    if let Some(ip) = headers
        .get("x-real-ip")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return Some(ip.to_string());
    }
    None
}

pub fn client_key(headers: &HeaderMap) -> String {
    extract_forwarded_ip(headers).unwrap_or_else(|| "local".to_string())
}

pub fn effective_client_key(
    peer: Option<std::net::SocketAddr>,
    headers: &HeaderMap,
    trust_proxy: bool,
) -> String {
    if trust_proxy {
        if let Some(ip) = extract_forwarded_ip(headers) {
            return ip;
        }
    }
    peer.map(|p| p.ip().to_string())
        .unwrap_or_else(|| "local".to_string())
}

/// Parses a `.env` / `secrets.env` file into key-value pairs.
/// Trims whitespace, skips blank and `#` comment lines, splits on the first `=`,
/// and strips matching single or double quotes around the value.
pub fn load_env_file(path: &std::path::Path) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Ok(contents) = std::fs::read_to_string(path) else {
        return map;
    };
    for raw_line in contents.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((raw_key, raw_val)) = line.split_once('=') else {
            continue;
        };
        let key = raw_key.trim();
        if key.is_empty() {
            continue;
        }
        let mut val = raw_val.trim();
        if val.len() >= 2
            && ((val.starts_with('"') && val.ends_with('"'))
                || (val.starts_with('\'') && val.ends_with('\'')))
        {
            val = &val[1..val.len() - 1];
        }
        map.insert(key.to_string(), val.to_string());
    }
    map
}

pub fn verify_csrf_origin(headers: &HeaderMap) -> bool {
    if headers
        .get("x-pms-requested-with")
        .and_then(|v| v.to_str().ok())
        == Some("1")
    {
        return true;
    }
    let Some(origin_val) = headers.get(header::ORIGIN) else {
        return true;
    };
    let Ok(origin_str) = origin_val.to_str() else {
        return false;
    };
    let trimmed = origin_str.trim();
    let after_scheme = if trimmed
        .get(..7)
        .is_some_and(|s| s.eq_ignore_ascii_case("http://"))
    {
        &trimmed[7..]
    } else if trimmed
        .get(..8)
        .is_some_and(|s| s.eq_ignore_ascii_case("https://"))
    {
        &trimmed[8..]
    } else {
        return false;
    };
    let origin_host = after_scheme.split('/').next().unwrap_or("").trim();
    if origin_host.is_empty()
        || origin_host.contains('@')
        || origin_host.contains('?')
        || origin_host.contains('#')
    {
        return false;
    }
    let Some(host_str) = headers.get(header::HOST).and_then(|v| v.to_str().ok()) else {
        return false;
    };
    origin_host.eq_ignore_ascii_case(host_str.trim())
}

/// Per-IP sliding-window rate limiter for failed login attempts.
pub struct LoginRateLimiter {
    attempts: Mutex<HashMap<String, Vec<Instant>>>,
}

impl Default for LoginRateLimiter {
    fn default() -> Self {
        Self::new()
    }
}

impl LoginRateLimiter {
    pub fn new() -> Self {
        Self {
            attempts: Mutex::new(HashMap::new()),
        }
    }

    pub fn check_allowed(&self, key: &str) -> std::result::Result<(), u64> {
        let now = Instant::now();
        let mut guard = self.attempts.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(times) = guard.get_mut(key) {
            times.retain(|t| now.saturating_duration_since(*t) < LOGIN_WINDOW);
            if times.len() >= LOGIN_MAX_FAILURES {
                let oldest = times.iter().copied().min().unwrap_or(now);
                let elapsed = now.saturating_duration_since(oldest);
                let retry_after = LOGIN_WINDOW.saturating_sub(elapsed).as_secs().max(1);
                return Err(retry_after);
            }
            if times.is_empty() {
                guard.remove(key);
            }
        }
        Ok(())
    }

    pub fn record_failure(&self, key: &str) {
        let now = Instant::now();
        let mut guard = self.attempts.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(times) = guard.get_mut(key) {
            times.retain(|t| now.saturating_duration_since(*t) < LOGIN_WINDOW);
        }
        if !guard.contains_key(key) && guard.len() >= LOGIN_MAX_KEYS {
            guard.retain(|_, times| {
                times.retain(|t| now.saturating_duration_since(*t) < LOGIN_WINDOW);
                !times.is_empty()
            });
            if guard.len() >= LOGIN_MAX_KEYS {
                if let Some(oldest_key) = guard
                    .iter()
                    .min_by_key(|(_, times)| times.last().copied().unwrap_or(now))
                    .map(|(k, _)| k.clone())
                {
                    guard.remove(&oldest_key);
                }
            }
        }
        guard.entry(key.to_string()).or_default().push(now);
    }

    pub fn record_success(&self, key: &str) {
        let mut guard = self.attempts.lock().unwrap_or_else(|e| e.into_inner());
        guard.remove(key);
    }
}

pub fn build_session_cookie_header(token: &str, secure: bool) -> String {
    if secure {
        format!(
            "{}={}; HttpOnly; SameSite=Lax; Path=/; Max-Age={}; Secure",
            SESSION_COOKIE_NAME, token, SESSION_TTL_SECS
        )
    } else {
        format!(
            "{}={}; HttpOnly; SameSite=Lax; Path=/; Max-Age={}",
            SESSION_COOKIE_NAME, token, SESSION_TTL_SECS
        )
    }
}

pub fn build_clear_cookie_header() -> String {
    format!(
        "{}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0",
        SESSION_COOKIE_NAME
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    #[test]
    fn ct_eq_checks_length_and_contents() {
        assert!(ct_eq(b"secret", b"secret"));
        assert!(!ct_eq(b"secret", b"secreT"));
        assert!(!ct_eq(b"secret", b"secret1"));
        assert!(!ct_eq(b"secret", b"sec"));
        assert!(ct_eq(b"", b""));
    }

    #[test]
    fn session_token_roundtrip_and_tamper_rejection() {
        let pass = "hunter2";
        let token = create_session_token(pass);
        assert!(verify_session_token(pass, &token));
        assert!(!verify_session_token("wrong", &token));
        assert!(!verify_session_token(pass, "0.deadbeef"));
        assert!(!verify_session_token(pass, "malformed"));
    }

    #[test]
    fn cookie_and_bearer_auth() {
        let pass = "top-secret";
        let token = create_session_token(pass);

        let mut headers = HeaderMap::new();
        assert!(is_authenticated(None, &headers));
        assert!(!is_authenticated(Some(pass), &headers));

        headers.insert(
            header::COOKIE,
            HeaderValue::from_str(&format!("foo=bar; {}={}", SESSION_COOKIE_NAME, token)).unwrap(),
        );
        assert!(is_authenticated(Some(pass), &headers));

        let mut bearer_headers = HeaderMap::new();
        bearer_headers.insert(
            header::AUTHORIZATION,
            HeaderValue::from_str(&format!("Bearer {}", pass)).unwrap(),
        );
        assert!(is_authenticated(Some(pass), &bearer_headers));
    }

    #[test]
    fn cookie_header_formatting() {
        assert_eq!(
            build_session_cookie_header("abc.123", false),
            "pms_session=abc.123; HttpOnly; SameSite=Lax; Path=/; Max-Age=1209600"
        );
        assert_eq!(
            build_session_cookie_header("abc.123", true),
            "pms_session=abc.123; HttpOnly; SameSite=Lax; Path=/; Max-Age=1209600; Secure"
        );
        assert_eq!(
            build_clear_cookie_header(),
            "pms_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0"
        );
    }

    #[test]
    fn hmac_sha256_matches_rfc_4231_vectors_and_long_keys() {
        fn to_hex(bytes: &[u8]) -> String {
            let mut s = String::with_capacity(bytes.len() * 2);
            for b in bytes {
                let _ = write!(&mut s, "{:02x}", b);
            }
            s
        }

        // RFC 4231 Test Case 1
        let mac1 = hmac_sha256(&[0x0b; 20], b"Hi There");
        assert_eq!(
            to_hex(&mac1),
            "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7"
        );

        // RFC 4231 Test Case 2
        let mac2 = hmac_sha256(b"Jefe", b"what do ya want for nothing?");
        assert_eq!(
            to_hex(&mac2),
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );

        // Keys longer than 64-byte block size are pre-hashed per RFC 2104
        let long_key = [0xaa; 131];
        let hashed_key = Sha256::digest(long_key);
        assert_eq!(
            hmac_sha256(&long_key, b"payload"),
            hmac_sha256(hashed_key.as_ref(), b"payload")
        );
    }

    #[test]
    fn login_rate_limiter_locks_on_fifth_failure_and_clears_on_success() {
        let limiter = LoginRateLimiter::new();
        let ip = "203.0.113.10";

        assert!(limiter.check_allowed(ip).is_ok());
        for _ in 0..4 {
            limiter.record_failure(ip);
            assert!(limiter.check_allowed(ip).is_ok());
        }

        limiter.record_failure(ip);
        let err = limiter.check_allowed(ip).expect_err("5th failure must lock");
        assert!(err >= 1 && err <= 900);

        // Other keys remain unaffected
        assert!(limiter.check_allowed("203.0.113.11").is_ok());

        limiter.record_success(ip);
        assert!(limiter.check_allowed(ip).is_ok());
    }

    #[test]
    fn verify_csrf_origin_validates_same_origin_and_custom_header() {
        // Absent Origin -> allowed
        let empty = HeaderMap::new();
        assert!(verify_csrf_origin(&empty));

        // Explicit X-PMS-Requested-With: 1 -> allowed even on mismatching Origin
        let mut with_custom = HeaderMap::new();
        with_custom.insert(header::ORIGIN, HeaderValue::from_static("https://evil.example"));
        with_custom.insert(header::HOST, HeaderValue::from_static("127.0.0.1:4310"));
        with_custom.insert("x-pms-requested-with", HeaderValue::from_static("1"));
        assert!(verify_csrf_origin(&with_custom));

        // Same-origin HTTP / HTTPS (case-insensitive host) -> allowed
        let mut same_http = HeaderMap::new();
        same_http.insert(header::ORIGIN, HeaderValue::from_static("http://LOCALHOST:4310"));
        same_http.insert(header::HOST, HeaderValue::from_static("localhost:4310"));
        assert!(verify_csrf_origin(&same_http));

        let mut same_https = HeaderMap::new();
        same_https.insert(header::ORIGIN, HeaderValue::from_static("https://pms.example.com"));
        same_https.insert(header::HOST, HeaderValue::from_static("pms.example.com"));
        assert!(verify_csrf_origin(&same_https));

        // Cross-origin or port mismatch or missing Host -> rejected
        let mut cross_origin = HeaderMap::new();
        cross_origin.insert(header::ORIGIN, HeaderValue::from_static("https://evil.example"));
        cross_origin.insert(header::HOST, HeaderValue::from_static("pms.example.com"));
        assert!(!verify_csrf_origin(&cross_origin));

        let mut port_mismatch = HeaderMap::new();
        port_mismatch.insert(header::ORIGIN, HeaderValue::from_static("http://127.0.0.1:9999"));
        port_mismatch.insert(header::HOST, HeaderValue::from_static("127.0.0.1:4310"));
        assert!(!verify_csrf_origin(&port_mismatch));

        let mut null_origin = HeaderMap::new();
        null_origin.insert(header::ORIGIN, HeaderValue::from_static("null"));
        null_origin.insert(header::HOST, HeaderValue::from_static("127.0.0.1:4310"));
        assert!(!verify_csrf_origin(&null_origin));

        let mut missing_host = HeaderMap::new();
        missing_host.insert(header::ORIGIN, HeaderValue::from_static("http://127.0.0.1:4310"));
        assert!(!verify_csrf_origin(&missing_host));
    }
}
