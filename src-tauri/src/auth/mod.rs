pub mod ldap_stub;
pub mod local;

use async_trait::async_trait;
use zeroize::Zeroizing;

use crate::error::AppResult;
use crate::vault::crypto::VaultDek;
use crate::vault::models::AuthMode;

#[derive(Debug, Clone)]
pub struct Credentials {
    pub username: Option<String>,
    pub password: Zeroizing<String>,
}

#[async_trait]
pub trait AuthProvider: Send + Sync {
    fn mode(&self) -> AuthMode;
    async fn is_initialized(&self) -> AppResult<bool>;
    async fn initialize_local(&self, master_password: Zeroizing<String>) -> AppResult<VaultDek>;
    async fn authenticate(&self, credentials: Credentials) -> AppResult<VaultDek>;
    async fn change_password(
        &self,
        current: Zeroizing<String>,
        next: Zeroizing<String>,
    ) -> AppResult<()>;
    async fn lock(&self) -> AppResult<()>;
}
