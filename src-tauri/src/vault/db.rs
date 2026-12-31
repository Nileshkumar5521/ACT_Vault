use std::path::{Path, PathBuf};
use std::sync::Mutex;

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::vault::crypto::{
    decrypt_string, encrypt_string, EncryptedBlob, KdfParams, VaultDek,
};
use crate::vault::models::{
    BookmarkInput, BookmarkItem, BrowserCredInput, BrowserCredItem, CredentialInput,
    CredentialItem, DiagramInput, DiagramItem, Folder, LdapConfig, MacroInput, MacroItem,
    MacroStep, SessionInput, SessionItem, SessionProtocol, SnippetInput, SnippetItem,
    TunnelInput, TunnelItem,
};

pub struct VaultDb {
    conn: Mutex<Connection>,
    pub path: PathBuf,
    pub portable_mode: bool,
}

impl VaultDb {
    pub fn open_default(app_data_dir: PathBuf) -> AppResult<Self> {
        let (path, portable_mode) = resolve_vault_path(&app_data_dir)?;
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(&path)?;
        conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;")?;
        let db = Self {
            conn: Mutex::new(conn),
            path,
            portable_mode,
        };
        db.migrate()?;
        Ok(db)
    }

    fn conn(&self) -> AppResult<std::sync::MutexGuard<'_, Connection>> {
        self.conn
            .lock()
            .map_err(|_| AppError::Internal("Database mutex poisoned".into()))
    }

    fn migrate(&self) -> AppResult<()> {
        let conn = self.conn()?;
        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS auth_slots (
                id TEXT PRIMARY KEY,
                provider_type TEXT NOT NULL,
                label TEXT NOT NULL,
                kdf_params_json TEXT NOT NULL,
                wrapped_dek_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS folders (
                id TEXT PRIMARY KEY,
                parent_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
                name TEXT NOT NULL,
                color TEXT,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY,
                folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
                name TEXT NOT NULL,
                protocol TEXT NOT NULL,
                host TEXT NOT NULL,
                port INTEGER NOT NULL,
                username TEXT NOT NULL DEFAULT '',
                password_enc TEXT,
                private_key_enc TEXT,
                favorite INTEGER NOT NULL DEFAULT 0,
                color TEXT,
                tags_json TEXT NOT NULL DEFAULT '[]',
                notes TEXT NOT NULL DEFAULT '',
                extra_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS credentials (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                username TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                password_enc TEXT,
                private_key_enc TEXT,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS snippets (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT 'General',
                command TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS macros (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                steps_enc TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS bookmarks (
                id TEXT PRIMARY KEY,
                folder TEXT NOT NULL DEFAULT 'General',
                title TEXT NOT NULL,
                url TEXT NOT NULL,
                tags_json TEXT NOT NULL DEFAULT '[]',
                pinned INTEGER NOT NULL DEFAULT 0,
                linked_session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS browser_history (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                url TEXT NOT NULL,
                visited_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS tunnels (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
                tunnel_type TEXT NOT NULL,
                local_host TEXT NOT NULL DEFAULT '127.0.0.1',
                local_port INTEGER NOT NULL,
                remote_host TEXT NOT NULL DEFAULT '',
                remote_port INTEGER NOT NULL DEFAULT 0,
                auto_start INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS known_hosts (
                host_port TEXT PRIMARY KEY,
                algorithm TEXT NOT NULL,
                fingerprint TEXT NOT NULL,
                first_seen TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS diagrams (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                data_json TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS browser_creds (
                id TEXT PRIMARY KEY,
                origin TEXT NOT NULL,
                label TEXT NOT NULL DEFAULT '',
                username TEXT NOT NULL,
                password_enc TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            ",
        )?;

        conn.execute(
            "INSERT OR IGNORE INTO meta (key, value) VALUES ('schema_version', '1')",
            [],
        )?;
        Ok(())
    }

    pub fn has_local_slot(&self) -> AppResult<bool> {
        let conn = self.conn()?;
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM auth_slots WHERE provider_type = 'local'",
            [],
            |r| r.get(0),
        )?;
        Ok(count > 0)
    }

    pub fn insert_auth_slot(
        &self,
        id: &str,
        provider_type: &str,
        label: &str,
        kdf_params: &KdfParams,
        wrapped_dek: &EncryptedBlob,
    ) -> AppResult<()> {
        let conn = self.conn()?;
        let kdf_json = serde_json::to_string(kdf_params)?;
        let wrapped_json = serde_json::to_string(wrapped_dek)?;
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO auth_slots (id, provider_type, label, kdf_params_json, wrapped_dek_json, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, provider_type, label, kdf_json, wrapped_json, now],
        )?;
        Ok(())
    }

    pub fn get_local_slot(&self) -> AppResult<(String, KdfParams, EncryptedBlob)> {
        let conn = self.conn()?;
        let row: Option<(String, String, String)> = conn
            .query_row(
                "SELECT id, kdf_params_json, wrapped_dek_json FROM auth_slots
                 WHERE provider_type = 'local' ORDER BY created_at ASC LIMIT 1",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?;
        match row {
            Some((id, kdf_json, wrapped_json)) => {
                let kdf: KdfParams = serde_json::from_str(&kdf_json)?;
                let wrapped: EncryptedBlob = serde_json::from_str(&wrapped_json)?;
                Ok((id, kdf, wrapped))
            }
            None => Err(AppError::NotInitialized),
        }
    }

    pub fn update_auth_slot(
        &self,
        slot_id: &str,
        kdf_params: &KdfParams,
        wrapped_dek: &EncryptedBlob,
    ) -> AppResult<()> {
        let conn = self.conn()?;
        let kdf_json = serde_json::to_string(kdf_params)?;
        let wrapped_json = serde_json::to_string(wrapped_dek)?;
        conn.execute(
            "UPDATE auth_slots SET kdf_params_json = ?1, wrapped_dek_json = ?2 WHERE id = ?3",
            params![kdf_json, wrapped_json, slot_id],
        )?;
        Ok(())
    }

    pub fn get_meta(&self, key: &str) -> AppResult<Option<String>> {
        let conn = self.conn()?;
        let val = conn
            .query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| r.get(0))
            .optional()?;
        Ok(val)
    }

    pub fn set_meta(&self, key: &str, value: &str) -> AppResult<()> {
        let conn = self.conn()?;
        conn.execute(
            "INSERT INTO meta (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        Ok(())
    }

    pub fn get_auto_lock_minutes(&self) -> AppResult<u32> {
        Ok(self
            .get_meta("auto_lock_minutes")?
            .and_then(|s| s.parse().ok())
            .unwrap_or(15))
    }

    pub fn set_auto_lock_minutes(&self, minutes: u32) -> AppResult<()> {
        self.set_meta("auto_lock_minutes", &minutes.to_string())
    }

    pub fn get_ldap_config(&self) -> AppResult<LdapConfig> {
        match self.get_meta("ldap_config_json")? {
            Some(j) => Ok(serde_json::from_str(&j).unwrap_or_default()),
            None => Ok(LdapConfig::default()),
        }
    }

    pub fn set_ldap_config(&self, cfg: &LdapConfig) -> AppResult<()> {
        self.set_meta("ldap_config_json", &serde_json::to_string(cfg)?)
    }

    pub fn save_github_token(&self, dek: &VaultDek, token: &str) -> AppResult<()> {
        let trimmed = token.trim();
        if trimmed.is_empty() {
            let conn = self.conn()?;
            conn.execute("DELETE FROM meta WHERE key = 'github_token_enc'", [])?;
            return Ok(());
        }
        let enc = encrypt_string(dek, trimmed)?;
        self.set_meta("github_token_enc", &enc)
    }

    pub fn has_github_token(&self) -> AppResult<bool> {
        Ok(self.get_meta("github_token_enc")?.is_some())
    }

    pub fn get_github_token(&self, dek: &VaultDek) -> AppResult<Option<String>> {
        match self.get_meta("github_token_enc")? {
            Some(enc) => Ok(Some(decrypt_string(dek, &enc)?)),
            None => Ok(None),
        }
    }

    // ─── Folders ───────────────────────────────────────────────────────────────

    pub fn list_folders(&self) -> AppResult<Vec<Folder>> {
        let conn = self.conn()?;
        let mut stmt = conn.prepare(
            "SELECT id, parent_id, name, color, created_at FROM folders ORDER BY name COLLATE NOCASE",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(Folder {
                    id: r.get(0)?,
                    parent_id: r.get(1)?,
                    name: r.get(2)?,
                    color: r.get(3)?,
                    created_at: r.get(4)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn create_folder(
        &self,
        name: String,
        parent_id: Option<String>,
        color: Option<String>,
    ) -> AppResult<Folder> {
        let name = name.trim().to_string();
        if name.is_empty() {
            return Err(AppError::InvalidInput("Folder name cannot be empty".into()));
        }
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();
        let conn = self.conn()?;
        conn.execute(
            "INSERT INTO folders (id, parent_id, name, color, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![id, parent_id, name, color, now],
        )?;
        Ok(Folder {
            id,
            parent_id,
            name,
            color,
            created_at: now,
        })
    }

    pub fn delete_folder(&self, id: &str) -> AppResult<()> {
        let conn = self.conn()?;
        conn.execute("DELETE FROM folders WHERE id = ?1", [id])?;
        Ok(())
    }

    pub fn rename_folder(&self, id: &str, name: &str) -> AppResult<()> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err(AppError::InvalidInput("Folder name cannot be empty".into()));
        }
        let conn = self.conn()?;
        conn.execute("UPDATE folders SET name = ?1 WHERE id = ?2", params![trimmed, id])?;
        Ok(())
    }

    pub fn move_session_to_folder(&self, session_id: &str, folder_id: Option<String>) -> AppResult<()> {
        let conn = self.conn()?;
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "UPDATE sessions SET folder_id = ?1, updated_at = ?2 WHERE id = ?3",
            params![folder_id, now, session_id],
        )?;
        Ok(())
    }

    // ─── Sessions ──────────────────────────────────────────────────────────────

    pub fn list_sessions(&self) -> AppResult<Vec<SessionItem>> {
        let conn = self.conn()?;
        let mut stmt = conn.prepare(
            "SELECT id, folder_id, name, protocol, host, port, username,
                    password_enc IS NOT NULL, private_key_enc IS NOT NULL,
                    favorite, color, tags_json, notes, extra_json, created_at, updated_at
             FROM sessions ORDER BY favorite DESC, name COLLATE NOCASE",
        )?;
        let rows = stmt
            .query_map([], |r| {
                let proto_s: String = r.get(3)?;
                let tags_s: String = r.get(11)?;
                let tags: Vec<String> = serde_json::from_str(&tags_s).unwrap_or_default();
                Ok(SessionItem {
                    id: r.get(0)?,
                    folder_id: r.get(1)?,
                    name: r.get(2)?,
                    protocol: SessionProtocol::from_db(&proto_s),
                    host: r.get(4)?,
                    port: r.get::<_, u32>(5)? as u16,
                    username: r.get(6)?,
                    has_password: r.get::<_, i64>(7)? != 0,
                    has_private_key: r.get::<_, i64>(8)? != 0,
                    favorite: r.get::<_, i64>(9)? != 0,
                    color: r.get(10)?,
                    tags,
                    notes: r.get(12)?,
                    extra_json: r.get(13)?,
                    created_at: r.get(14)?,
                    updated_at: r.get(15)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn upsert_session(&self, dek: &VaultDek, input: SessionInput) -> AppResult<SessionItem> {
        let name = input.name.trim().to_string();
        if name.is_empty() {
            return Err(AppError::InvalidInput("Session name is required".into()));
        }
        let now = Utc::now().to_rfc3339();
        let tags_json = serde_json::to_string(&input.tags)?;
        let extra_json = input.extra_json.unwrap_or_else(|| "{}".into());

        let id = input.id.clone().unwrap_or_else(|| Uuid::new_v4().to_string());
        let conn = self.conn()?;

        let existing: Option<(Option<String>, Option<String>, String)> = conn
            .query_row(
                "SELECT password_enc, private_key_enc, created_at FROM sessions WHERE id = ?1",
                [&id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?;

        let (prev_pw, prev_key, created_at) = existing.unwrap_or((None, None, now.clone()));

        let password_enc = if input.clear_password.unwrap_or(false) {
            None
        } else if let Some(pw) = input.password.filter(|s| !s.is_empty()) {
            Some(encrypt_string(dek, &pw)?)
        } else {
            prev_pw
        };

        let private_key_enc = if input.clear_private_key.unwrap_or(false) {
            None
        } else if let Some(k) = input.private_key.filter(|s| !s.is_empty()) {
            Some(encrypt_string(dek, &k)?)
        } else {
            prev_key
        };

        conn.execute(
            "INSERT INTO sessions (id, folder_id, name, protocol, host, port, username, password_enc,
                private_key_enc, favorite, color, tags_json, notes, extra_json, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
             ON CONFLICT(id) DO UPDATE SET
                folder_id = excluded.folder_id,
                name = excluded.name,
                protocol = excluded.protocol,
                host = excluded.host,
                port = excluded.port,
                username = excluded.username,
                password_enc = excluded.password_enc,
                private_key_enc = excluded.private_key_enc,
                favorite = excluded.favorite,
                color = excluded.color,
                tags_json = excluded.tags_json,
                notes = excluded.notes,
                extra_json = excluded.extra_json,
                updated_at = excluded.updated_at",
            params![
                id,
                input.folder_id,
                name,
                input.protocol.as_str(),
                input.host.trim(),
                input.port as u32,
                input.username.trim(),
                password_enc,
                private_key_enc,
                if input.favorite { 1i64 } else { 0i64 },
                input.color,
                tags_json,
                input.notes,
                extra_json,
                created_at,
                now,
            ],
        )?;

        Ok(SessionItem {
            id,
            folder_id: input.folder_id,
            name,
            protocol: input.protocol,
            host: input.host.trim().to_string(),
            port: input.port,
            username: input.username.trim().to_string(),
            has_password: password_enc.is_some(),
            has_private_key: private_key_enc.is_some(),
            favorite: input.favorite,
            color: input.color,
            tags: input.tags,
            notes: input.notes,
            extra_json,
            created_at,
            updated_at: now,
        })
    }

    pub fn get_session_secret(
        &self,
        dek: &VaultDek,
        session_id: &str,
        field: &str,
    ) -> AppResult<Option<String>> {
        let col = match field {
            "password" => "password_enc",
            "private_key" => "private_key_enc",
            _ => return Err(AppError::InvalidInput("Invalid secret field".into())),
        };
        let conn = self.conn()?;
        let sql = format!("SELECT {col} FROM sessions WHERE id = ?1");
        let enc: Option<Option<String>> = conn
            .query_row(&sql, [session_id], |r| r.get(0))
            .optional()?;
        match enc.flatten() {
            Some(blob) => Ok(Some(decrypt_string(dek, &blob)?)),
            None => Ok(None),
        }
    }

    pub fn get_session_by_id(&self, session_id: &str) -> AppResult<SessionItem> {
        let conn = self.conn()?;
        conn.query_row(
            "SELECT id, folder_id, name, protocol, host, port, username,
                    password_enc IS NOT NULL, private_key_enc IS NOT NULL,
                    favorite, color, tags_json, notes, extra_json, created_at, updated_at
             FROM sessions WHERE id = ?1",
            [session_id],
            |r| {
                let proto_s: String = r.get(3)?;
                let tags_s: String = r.get(11)?;
                Ok(SessionItem {
                    id: r.get(0)?,
                    folder_id: r.get(1)?,
                    name: r.get(2)?,
                    protocol: SessionProtocol::from_db(&proto_s),
                    host: r.get(4)?,
                    port: r.get::<_, u32>(5)? as u16,
                    username: r.get(6)?,
                    has_password: r.get::<_, i64>(7)? != 0,
                    has_private_key: r.get::<_, i64>(8)? != 0,
                    favorite: r.get::<_, i64>(9)? != 0,
                    color: r.get(10)?,
                    tags: serde_json::from_str(&tags_s).unwrap_or_default(),
                    notes: r.get(12)?,
                    extra_json: r.get(13)?,
                    created_at: r.get(14)?,
                    updated_at: r.get(15)?,
                })
            },
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("Session {session_id}")))
    }

    pub fn delete_session(&self, id: &str) -> AppResult<()> {
        let conn = self.conn()?;
        conn.execute("DELETE FROM sessions WHERE id = ?1", [id])?;
        Ok(())
    }

    // ─── Credentials ───────────────────────────────────────────────────────────

    pub fn list_credentials(&self) -> AppResult<Vec<CredentialItem>> {
        let conn = self.conn()?;
        let mut stmt = conn.prepare(
            "SELECT id, name, username, description, password_enc IS NOT NULL,
                    private_key_enc IS NOT NULL, created_at
             FROM credentials ORDER BY name COLLATE NOCASE",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(CredentialItem {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    username: r.get(2)?,
                    description: r.get(3)?,
                    has_password: r.get::<_, i64>(4)? != 0,
                    has_private_key: r.get::<_, i64>(5)? != 0,
                    created_at: r.get(6)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn upsert_credential(
        &self,
        dek: &VaultDek,
        input: CredentialInput,
    ) -> AppResult<CredentialItem> {
        let id = input.id.unwrap_or_else(|| Uuid::new_v4().to_string());
        let now = Utc::now().to_rfc3339();
        let conn = self.conn()?;
        let existing: Option<(Option<String>, Option<String>, String)> = conn
            .query_row(
                "SELECT password_enc, private_key_enc, created_at FROM credentials WHERE id = ?1",
                [&id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?;
        let (prev_pw, prev_key, created_at) = existing.unwrap_or((None, None, now));
        let pw_enc = match input.password.filter(|s| !s.is_empty()) {
            Some(p) => Some(encrypt_string(dek, &p)?),
            None => prev_pw,
        };
        let key_enc = match input.private_key.filter(|s| !s.is_empty()) {
            Some(k) => Some(encrypt_string(dek, &k)?),
            None => prev_key,
        };
        conn.execute(
            "INSERT INTO credentials (id, name, username, description, password_enc, private_key_enc, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               username = excluded.username,
               description = excluded.description,
               password_enc = excluded.password_enc,
               private_key_enc = excluded.private_key_enc",
            params![id, input.name.trim(), input.username.trim(), input.description, pw_enc, key_enc, created_at],
        )?;
        Ok(CredentialItem {
            id,
            name: input.name.trim().to_string(),
            username: input.username.trim().to_string(),
            description: input.description,
            has_password: pw_enc.is_some(),
            has_private_key: key_enc.is_some(),
            created_at,
        })
    }

    pub fn get_credential_password(&self, dek: &VaultDek, id: &str) -> AppResult<Option<String>> {
        let conn = self.conn()?;
        let enc: Option<Option<String>> = conn
            .query_row("SELECT password_enc FROM credentials WHERE id = ?1", [id], |r| r.get(0))
            .optional()?;
        match enc.flatten() {
            Some(blob) => Ok(Some(decrypt_string(dek, &blob)?)),
            None => Ok(None),
        }
    }

    pub fn delete_credential(&self, id: &str) -> AppResult<()> {
        let conn = self.conn()?;
        conn.execute("DELETE FROM credentials WHERE id = ?1", [id])?;
        Ok(())
    }

    // ─── Snippets ──────────────────────────────────────────────────────────────

    pub fn list_snippets(&self) -> AppResult<Vec<SnippetItem>> {
        let conn = self.conn()?;
        let mut stmt = conn.prepare(
            "SELECT id, name, category, command, description, created_at
             FROM snippets ORDER BY category, name COLLATE NOCASE",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(SnippetItem {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    category: r.get(2)?,
                    command: r.get(3)?,
                    description: r.get(4)?,
                    created_at: r.get(5)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn upsert_snippet(&self, input: SnippetInput) -> AppResult<SnippetItem> {
        let id = input.id.unwrap_or_else(|| Uuid::new_v4().to_string());
        let now = Utc::now().to_rfc3339();
        let conn = self.conn()?;
        conn.execute(
            "INSERT INTO snippets (id, name, category, command, description, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               category = excluded.category,
               command = excluded.command,
               description = excluded.description",
            params![id, input.name.trim(), input.category.trim(), input.command, input.description, now],
        )?;
        Ok(SnippetItem {
            id,
            name: input.name.trim().to_string(),
            category: input.category.trim().to_string(),
            command: input.command,
            description: input.description,
            created_at: now,
        })
    }

    pub fn delete_snippet(&self, id: &str) -> AppResult<()> {
        let conn = self.conn()?;
        conn.execute("DELETE FROM snippets WHERE id = ?1", [id])?;
        Ok(())
    }

    // ─── Macros (Encrypted Steps) ──────────────────────────────────────────────

    pub fn list_macros(&self, dek: &VaultDek) -> AppResult<Vec<MacroItem>> {
        let conn = self.conn()?;
        let mut stmt = conn.prepare(
            "SELECT id, name, description, steps_enc, created_at, updated_at
             FROM macros ORDER BY name COLLATE NOCASE",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        let mut out = Vec::with_capacity(rows.len());
        for (id, name, description, steps_enc, created_at, updated_at) in rows {
            let steps_json = decrypt_string(dek, &steps_enc)?;
            let steps: Vec<MacroStep> = serde_json::from_str(&steps_json).unwrap_or_default();
            out.push(MacroItem {
                id,
                name,
                description,
                steps,
                created_at,
                updated_at,
            });
        }
        Ok(out)
    }

    pub fn upsert_macro(&self, dek: &VaultDek, input: MacroInput) -> AppResult<MacroItem> {
        let id = input.id.unwrap_or_else(|| Uuid::new_v4().to_string());
        let now = Utc::now().to_rfc3339();
        let steps_json = serde_json::to_string(&input.steps)?;
        let steps_enc = encrypt_string(dek, &steps_json)?;
        let conn = self.conn()?;
        conn.execute(
            "INSERT INTO macros (id, name, description, steps_enc, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               description = excluded.description,
               steps_enc = excluded.steps_enc,
               updated_at = excluded.updated_at",
            params![id, input.name.trim(), input.description, steps_enc, now, now],
        )?;
        Ok(MacroItem {
            id,
            name: input.name.trim().to_string(),
            description: input.description,
            steps: input.steps,
            created_at: now.clone(),
            updated_at: now,
        })
    }

    pub fn delete_macro(&self, id: &str) -> AppResult<()> {
        let conn = self.conn()?;
        conn.execute("DELETE FROM macros WHERE id = ?1", [id])?;
        Ok(())
    }

    // ─── Bookmarks ─────────────────────────────────────────────────────────────

    pub fn list_bookmarks(&self) -> AppResult<Vec<BookmarkItem>> {
        let conn = self.conn()?;
        let mut stmt = conn.prepare(
            "SELECT id, folder, title, url, tags_json, pinned, linked_session_id, created_at
             FROM bookmarks ORDER BY pinned DESC, folder, title COLLATE NOCASE",
        )?;
        let rows = stmt
            .query_map([], |r| {
                let tags_s: String = r.get(4)?;
                Ok(BookmarkItem {
                    id: r.get(0)?,
                    folder: r.get(1)?,
                    title: r.get(2)?,
                    url: r.get(3)?,
                    tags: serde_json::from_str(&tags_s).unwrap_or_default(),
                    pinned: r.get::<_, i64>(5)? != 0,
                    linked_session_id: r.get(6)?,
                    created_at: r.get(7)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn upsert_bookmark(&self, input: BookmarkInput) -> AppResult<BookmarkItem> {
        let id = input.id.unwrap_or_else(|| Uuid::new_v4().to_string());
        let now = Utc::now().to_rfc3339();
        let tags_json = serde_json::to_string(&input.tags)?;
        let folder = if input.folder.trim().is_empty() {
            "General".to_string()
        } else {
            input.folder.trim().to_string()
        };
        let conn = self.conn()?;
        conn.execute(
            "INSERT INTO bookmarks (id, folder, title, url, tags_json, pinned, linked_session_id, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(id) DO UPDATE SET
               folder = excluded.folder,
               title = excluded.title,
               url = excluded.url,
               tags_json = excluded.tags_json,
               pinned = excluded.pinned,
               linked_session_id = excluded.linked_session_id",
            params![
                id,
                folder,
                input.title.trim(),
                input.url.trim(),
                tags_json,
                if input.pinned { 1i64 } else { 0i64 },
                input.linked_session_id,
                now
            ],
        )?;
        Ok(BookmarkItem {
            id,
            folder,
            title: input.title.trim().to_string(),
            url: input.url.trim().to_string(),
            tags: input.tags,
            pinned: input.pinned,
            linked_session_id: input.linked_session_id,
            created_at: now,
        })
    }

    pub fn delete_bookmark(&self, id: &str) -> AppResult<()> {
        let conn = self.conn()?;
        conn.execute("DELETE FROM bookmarks WHERE id = ?1", [id])?;
        Ok(())
    }

    // ─── Tunnels ───────────────────────────────────────────────────────────────

    pub fn list_tunnels(&self) -> AppResult<Vec<TunnelItem>> {
        let conn = self.conn()?;
        let mut stmt = conn.prepare(
            "SELECT id, name, session_id, tunnel_type, local_host, local_port,
                    remote_host, remote_port, auto_start, created_at
             FROM tunnels ORDER BY name COLLATE NOCASE",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(TunnelItem {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    session_id: r.get(2)?,
                    tunnel_type: r.get(3)?,
                    local_host: r.get(4)?,
                    local_port: r.get::<_, u32>(5)? as u16,
                    remote_host: r.get(6)?,
                    remote_port: r.get::<_, u32>(7)? as u16,
                    auto_start: r.get::<_, i64>(8)? != 0,
                    created_at: r.get(9)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn upsert_tunnel(&self, input: TunnelInput) -> AppResult<TunnelItem> {
        let id = input.id.unwrap_or_else(|| Uuid::new_v4().to_string());
        let now = Utc::now().to_rfc3339();
        let conn = self.conn()?;
        conn.execute(
            "INSERT INTO tunnels (id, name, session_id, tunnel_type, local_host, local_port, remote_host, remote_port, auto_start, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               session_id = excluded.session_id,
               tunnel_type = excluded.tunnel_type,
               local_host = excluded.local_host,
               local_port = excluded.local_port,
               remote_host = excluded.remote_host,
               remote_port = excluded.remote_port,
               auto_start = excluded.auto_start",
            params![
                id,
                input.name.trim(),
                input.session_id,
                input.tunnel_type,
                input.local_host.trim(),
                input.local_port as u32,
                input.remote_host.trim(),
                input.remote_port as u32,
                if input.auto_start { 1i64 } else { 0i64 },
                now
            ],
        )?;
        Ok(TunnelItem {
            id,
            name: input.name.trim().to_string(),
            session_id: input.session_id,
            tunnel_type: input.tunnel_type,
            local_host: input.local_host.trim().to_string(),
            local_port: input.local_port,
            remote_host: input.remote_host.trim().to_string(),
            remote_port: input.remote_port,
            auto_start: input.auto_start,
            created_at: now,
        })
    }

    pub fn delete_tunnel(&self, id: &str) -> AppResult<()> {
        let conn = self.conn()?;
        conn.execute("DELETE FROM tunnels WHERE id = ?1", [id])?;
        Ok(())
    }

    // ─── Known Hosts (SSH TOFU) ────────────────────────────────────────────────

    pub fn get_known_host(&self, host_port: &str) -> AppResult<Option<(String, String)>> {
        let conn = self.conn()?;
        let row = conn
            .query_row(
                "SELECT algorithm, fingerprint FROM known_hosts WHERE host_port = ?1",
                [host_port],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        Ok(row)
    }

    pub fn save_known_host(&self, host_port: &str, algorithm: &str, fingerprint: &str) -> AppResult<()> {
        let conn = self.conn()?;
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO known_hosts (host_port, algorithm, fingerprint, first_seen)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(host_port) DO UPDATE SET
               algorithm = excluded.algorithm,
               fingerprint = excluded.fingerprint,
               first_seen = excluded.first_seen",
            params![host_port, algorithm, fingerprint, now],
        )?;
        Ok(())
    }

    pub fn list_known_hosts(&self) -> AppResult<Vec<(String, String, String, String)>> {
        let conn = self.conn()?;
        let mut stmt = conn.prepare(
            "SELECT host_port, algorithm, fingerprint, first_seen FROM known_hosts ORDER BY host_port",
        )?;
        let rows = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn delete_known_host(&self, host_port: &str) -> AppResult<()> {
        let conn = self.conn()?;
        conn.execute("DELETE FROM known_hosts WHERE host_port = ?1", [host_port])?;
        Ok(())
    }

    // ─── Architecture / Switch Topology Diagrams ───────────────────────────────

    pub fn list_diagrams(&self) -> AppResult<Vec<DiagramItem>> {
        let conn = self.conn()?;
        let mut stmt = conn.prepare(
            "SELECT id, name, description, data_json, created_at, updated_at
             FROM diagrams ORDER BY updated_at DESC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(DiagramItem {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    description: r.get(2)?,
                    data_json: r.get(3)?,
                    created_at: r.get(4)?,
                    updated_at: r.get(5)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn upsert_diagram(&self, input: DiagramInput) -> AppResult<DiagramItem> {
        let name = input.name.trim().to_string();
        if name.is_empty() {
            return Err(AppError::InvalidInput("Diagram name is required".into()));
        }
        let id = input.id.unwrap_or_else(|| Uuid::new_v4().to_string());
        let now = Utc::now().to_rfc3339();
        let conn = self.conn()?;
        let existing_created: Option<String> = conn
            .query_row("SELECT created_at FROM diagrams WHERE id = ?1", [&id], |r| r.get(0))
            .optional()?;
        let created_at = existing_created.unwrap_or_else(|| now.clone());
        conn.execute(
            "INSERT INTO diagrams (id, name, description, data_json, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               description = excluded.description,
               data_json = excluded.data_json,
               updated_at = excluded.updated_at",
            params![id, name, input.description, input.data_json, created_at, now],
        )?;
        Ok(DiagramItem {
            id,
            name,
            description: input.description,
            data_json: input.data_json,
            created_at,
            updated_at: now,
        })
    }

    pub fn delete_diagram(&self, id: &str) -> AppResult<()> {
        let conn = self.conn()?;
        conn.execute("DELETE FROM diagrams WHERE id = ?1", [id])?;
        Ok(())
    }

    // ─── Built-in Browser Saved Logins (Encrypted) ─────────────────────────────

    pub fn list_browser_creds(&self) -> AppResult<Vec<BrowserCredItem>> {
        let conn = self.conn()?;
        let mut stmt = conn.prepare(
            "SELECT id, origin, label, username, password_enc IS NOT NULL, created_at, updated_at
             FROM browser_creds ORDER BY origin COLLATE NOCASE, username COLLATE NOCASE",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(BrowserCredItem {
                    id: r.get(0)?,
                    origin: r.get(1)?,
                    label: r.get(2)?,
                    username: r.get(3)?,
                    has_password: r.get::<_, i64>(4)? != 0,
                    created_at: r.get(5)?,
                    updated_at: r.get(6)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn upsert_browser_cred(
        &self,
        dek: &VaultDek,
        input: BrowserCredInput,
    ) -> AppResult<BrowserCredItem> {
        let origin = input.origin.trim().to_string();
        if origin.is_empty() {
            return Err(AppError::InvalidInput("Site origin / host is required".into()));
        }
        let id = input.id.unwrap_or_else(|| Uuid::new_v4().to_string());
        let now = Utc::now().to_rfc3339();
        let conn = self.conn()?;
        let existing: Option<(Option<String>, String)> = conn
            .query_row(
                "SELECT password_enc, created_at FROM browser_creds WHERE id = ?1",
                [&id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let (prev_pw, created_at) = existing.unwrap_or((None, now.clone()));
        let pw_enc = match input.password.filter(|s| !s.is_empty()) {
            Some(p) => Some(encrypt_string(dek, &p)?),
            None => prev_pw,
        };
        let label = if input.label.trim().is_empty() {
            origin.clone()
        } else {
            input.label.trim().to_string()
        };
        conn.execute(
            "INSERT INTO browser_creds (id, origin, label, username, password_enc, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET
               origin = excluded.origin,
               label = excluded.label,
               username = excluded.username,
               password_enc = excluded.password_enc,
               updated_at = excluded.updated_at",
            params![id, origin, label, input.username.trim(), pw_enc, created_at, now],
        )?;
        Ok(BrowserCredItem {
            id,
            origin,
            label,
            username: input.username.trim().to_string(),
            has_password: pw_enc.is_some(),
            created_at,
            updated_at: now,
        })
    }

    pub fn get_browser_cred_secret(
        &self,
        dek: &VaultDek,
        id: &str,
    ) -> AppResult<(String, String)> {
        let conn = self.conn()?;
        let row: Option<(String, Option<String>)> = conn
            .query_row(
                "SELECT username, password_enc FROM browser_creds WHERE id = ?1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let (username, pw_enc) = row.ok_or_else(|| AppError::NotFound("Browser login".into()))?;
        let password = match pw_enc {
            Some(blob) => decrypt_string(dek, &blob)?,
            None => String::new(),
        };
        Ok((username, password))
    }

    pub fn delete_browser_cred(&self, id: &str) -> AppResult<()> {
        let conn = self.conn()?;
        conn.execute("DELETE FROM browser_creds WHERE id = ?1", [id])?;
        Ok(())
    }

    /// Seed helpful starter snippets on initial vault creation.
    pub fn seed_defaults(&self) -> AppResult<()> {
        let starters = vec![
            ("System Uptime & Load", "Linux", "uptime && free -h && df -h", "Quick host health overview"),
            ("Listening Ports", "Network", "ss -tulpn || netstat -tulpn", "Show open TCP/UDP sockets"),
            ("Tail Syslog", "Linux", "journalctl -n 50 --no-pager", "Last 50 systemd journal entries"),
            ("Active SSH Host Info", "Linux", "whoami && hostname -f && uname -a", "Identity and kernel summary"),
        ];
        for (name, cat, cmd, desc) in starters {
            let _ = self.upsert_snippet(SnippetInput {
                id: None,
                name: name.into(),
                category: cat.into(),
                command: cmd.into(),
                description: desc.into(),
            });
        }
        Ok(())
    }

    /// Export raw vault file bytes path (encrypted secrets stay encrypted inside SQLite).
    pub fn checkpoint_and_copy_to(&self, dest: &Path) -> AppResult<()> {
        let conn = self.conn()?;
        let _ = conn.execute_batch("PRAGMA wal_checkpoint(FULL);");
        drop(conn);
        std::fs::copy(&self.path, dest)?;
        Ok(())
    }
}

fn resolve_vault_path(app_data_dir: &Path) -> AppResult<(PathBuf, bool)> {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let portable_dir = dir.join("data");
            let portable_flag = dir.join("portable.flag");
            if portable_dir.is_dir() || portable_flag.exists() {
                return Ok((portable_dir.join("vault.db"), true));
            }
        }
    }
    Ok((app_data_dir.join("vault.db"), false))
}
