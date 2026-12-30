use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("Vault is locked")]
    VaultLocked,

    #[error("Vault is already initialized")]
    AlreadyInitialized,

    #[error("Vault is not initialized yet")]
    NotInitialized,

    #[error("Invalid credentials")]
    InvalidCredentials,

    #[error("LDAP authentication is not yet enabled in this build")]
    LdapNotImplemented,

    #[error("Crypto error: {0}")]
    Crypto(String),

    #[error("Database error: {0}")]
    Database(#[from] rusqlite::Error),

    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),

    #[error("Serialization error: {0}")]
    Serde(#[from] serde_json::Error),

    #[error("Not found: {0}")]
    NotFound(String),

    #[error("Invalid input: {0}")]
    InvalidInput(String),

    #[error("Session error: {0}")]
    Session(String),

    #[error("Tauri error: {0}")]
    Tauri(String),

    #[error("Internal error: {0}")]
    Internal(String),
}

impl From<tauri::Error> for AppError {
    fn from(e: tauri::Error) -> Self {
        AppError::Tauri(e.to_string())
    }
}

#[derive(Debug, Serialize)]
pub struct ErrorPayload {
    pub code: String,
    pub message: String,
}

impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        let code = match self {
            AppError::VaultLocked => "VAULT_LOCKED",
            AppError::AlreadyInitialized => "ALREADY_INITIALIZED",
            AppError::NotInitialized => "NOT_INITIALIZED",
            AppError::InvalidCredentials => "INVALID_CREDENTIALS",
            AppError::LdapNotImplemented => "LDAP_NOT_IMPLEMENTED",
            AppError::Crypto(_) => "CRYPTO_ERROR",
            AppError::Database(_) => "DB_ERROR",
            AppError::Io(_) => "IO_ERROR",
            AppError::Serde(_) => "SERDE_ERROR",
            AppError::NotFound(_) => "NOT_FOUND",
            AppError::InvalidInput(_) => "INVALID_INPUT",
            AppError::Session(_) => "SESSION_ERROR",
            AppError::Tauri(_) => "TAURI_ERROR",
            AppError::Internal(_) => "INTERNAL_ERROR",
        };
        let payload = ErrorPayload {
            code: code.to_string(),
            message: self.to_string(),
        };
        payload.serialize(serializer)
    }
}

pub type AppResult<T> = Result<T, AppError>;
