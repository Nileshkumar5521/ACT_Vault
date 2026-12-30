use async_trait::async_trait;
use zeroize::Zeroizing;

use crate::auth::{AuthProvider, Credentials};
use crate::error::{AppError, AppResult};
use crate::vault::crypto::VaultDek;
use crate::vault::models::AuthMode;

/// Future LDAPS / StartTLS directory authentication slot.
/// Once enabled, this provider will bind via `ldap3`, inspect `memberOf`,
/// and unwrap the organization's vault DEK slot.
pub struct LdapAuthProvider;

#[async_trait]
impl AuthProvider for LdapAuthProvider {
    fn mode(&self) -> AuthMode {
        AuthMode::Ldap
    }

    async fn is_initialized(&self) -> AppResult<bool> {
        Ok(false)
    }

    async fn initialize_local(&self, _master_password: Zeroizing<String>) -> AppResult<VaultDek> {
        Err(AppError::LdapNotImplemented)
    }

    async fn authenticate(&self, _credentials: Credentials) -> AppResult<VaultDek> {
        Err(AppError::LdapNotImplemented)
    }

    async fn change_password(
        &self,
        _current: Zeroizing<String>,
        _next: Zeroizing<String>,
    ) -> AppResult<()> {
        Err(AppError::LdapNotImplemented)
    }

    async fn lock(&self) -> AppResult<()> {
        Ok(())
    }
}
