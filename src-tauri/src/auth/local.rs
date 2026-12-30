use std::sync::Arc;

use async_trait::async_trait;
use uuid::Uuid;
use zeroize::Zeroizing;

use crate::auth::{AuthProvider, Credentials};
use crate::error::{AppError, AppResult};
use crate::vault::crypto::{derive_kek, unwrap_dek, wrap_dek, KdfParams, VaultDek};
use crate::vault::db::VaultDb;
use crate::vault::models::AuthMode;

pub struct LocalAuthProvider {
    db: Arc<VaultDb>,
}

impl LocalAuthProvider {
    pub fn new(db: Arc<VaultDb>) -> Self {
        Self { db }
    }
}

#[async_trait]
impl AuthProvider for LocalAuthProvider {
    fn mode(&self) -> AuthMode {
        AuthMode::Local
    }

    async fn is_initialized(&self) -> AppResult<bool> {
        self.db.has_local_slot()
    }

    async fn initialize_local(&self, master_password: Zeroizing<String>) -> AppResult<VaultDek> {
        if self.db.has_local_slot()? {
            return Err(AppError::AlreadyInitialized);
        }
        if master_password.len() < 8 {
            return Err(AppError::InvalidInput(
                "Master password must be at least 8 characters".into(),
            ));
        }

        let db = self.db.clone();
        tokio::task::spawn_blocking(move || {
            let dek = VaultDek::generate();
            let kdf = KdfParams::default();
            let kek = derive_kek(&master_password, &kdf)?;
            let wrapped = wrap_dek(&dek, &kek)?;
            db.insert_auth_slot(&Uuid::new_v4().to_string(), "local", "Master Password", &kdf, &wrapped)?;
            db.seed_defaults()?;
            Ok(dek)
        })
        .await
        .map_err(|e| AppError::Internal(e.to_string()))?
    }

    async fn authenticate(&self, credentials: Credentials) -> AppResult<VaultDek> {
        let db = self.db.clone();
        tokio::task::spawn_blocking(move || {
            let (_slot_id, kdf, wrapped) = db.get_local_slot()?;
            let kek = derive_kek(&credentials.password, &kdf)?;
            unwrap_dek(&wrapped, &kek)
        })
        .await
        .map_err(|e| AppError::Internal(e.to_string()))?
    }

    async fn change_password(
        &self,
        current: Zeroizing<String>,
        next: Zeroizing<String>,
    ) -> AppResult<()> {
        if next.len() < 8 {
            return Err(AppError::InvalidInput(
                "New master password must be at least 8 characters".into(),
            ));
        }
        let db = self.db.clone();
        tokio::task::spawn_blocking(move || {
            let (slot_id, old_kdf, old_wrapped) = db.get_local_slot()?;
            let old_kek = derive_kek(&current, &old_kdf)?;
            let dek = unwrap_dek(&old_wrapped, &old_kek)?;

            // Re-wrap existing DEK with a fresh Argon2id salt & KEK — no DB re-encryption needed.
            let new_kdf = KdfParams::default();
            let new_kek = derive_kek(&next, &new_kdf)?;
            let new_wrapped = wrap_dek(&dek, &new_kek)?;
            db.update_auth_slot(&slot_id, &new_kdf, &new_wrapped)?;
            Ok(())
        })
        .await
        .map_err(|e| AppError::Internal(e.to_string()))?
    }

    async fn lock(&self) -> AppResult<()> {
        Ok(())
    }
}
