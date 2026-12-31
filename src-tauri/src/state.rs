use std::sync::Arc;
use tokio::sync::RwLock;

use crate::auth::{local::LocalAuthProvider, AuthProvider};
use crate::error::{AppError, AppResult};
use crate::files::ftp_client::FtpClientManager;
use crate::files::ftp_server::FtpServerManager;
use crate::files::tftp::TftpServerManager;
use crate::remote::vnc::VncManager;
use crate::sessions::pty::SessionManager;
use crate::sessions::ssh::SshManager;
use crate::sessions::tunnels::TunnelManager;
use crate::updater::PendingUpdateAsset;
use crate::vault::crypto::VaultDek;
use crate::vault::db::VaultDb;

pub struct AppState {
    pub db: Arc<VaultDb>,
    pub local_auth: Arc<LocalAuthProvider>,
    pub sessions: Arc<SessionManager>,
    pub ssh: Arc<SshManager>,
    pub tunnels: Arc<TunnelManager>,
    pub ftp_client: Arc<FtpClientManager>,
    pub ftp_server: Arc<FtpServerManager>,
    pub tftp_server: Arc<TftpServerManager>,
    pub vnc: Arc<VncManager>,
    pending_update: RwLock<Option<PendingUpdateAsset>>,
    dek: RwLock<Option<VaultDek>>,
}

impl AppState {
    pub fn new(db: Arc<VaultDb>) -> Self {
        let local_auth = Arc::new(LocalAuthProvider::new(db.clone()));
        Self {
            db,
            local_auth,
            sessions: Arc::new(SessionManager::default()),
            ssh: Arc::new(SshManager::default()),
            tunnels: Arc::new(TunnelManager::default()),
            ftp_client: Arc::new(FtpClientManager::default()),
            ftp_server: Arc::new(FtpServerManager::default()),
            tftp_server: Arc::new(TftpServerManager::default()),
            vnc: Arc::new(VncManager::default()),
            pending_update: RwLock::new(None),
            dek: RwLock::new(None),
        }
    }

    pub fn auth_provider(&self) -> Arc<dyn AuthProvider> {
        self.local_auth.clone()
    }

    pub async fn set_dek(&self, dek: VaultDek) {
        let mut guard = self.dek.write().await;
        *guard = Some(dek);
    }

    pub async fn clear_dek(&self) {
        let mut guard = self.dek.write().await;
        *guard = None;
    }

    pub async fn is_unlocked(&self) -> bool {
        self.dek.read().await.is_some()
    }

    pub async fn require_dek(&self) -> AppResult<VaultDek> {
        self.dek
            .read()
            .await
            .clone()
            .ok_or(AppError::VaultLocked)
    }

    pub async fn set_pending_update(&self, asset: Option<PendingUpdateAsset>) {
        let mut guard = self.pending_update.write().await;
        *guard = asset;
    }

    pub async fn get_pending_update(&self) -> Option<PendingUpdateAsset> {
        self.pending_update.read().await.clone()
    }

    pub async fn close_all_runtime(&self) {
        self.sessions.close_all();
        self.ssh.remove_all().await;
        self.tunnels.stop_all().await;
        self.ftp_client.close_all().await;
        self.ftp_server.stop().await;
        self.tftp_server.stop().await;
        self.vnc.close_all().await;
    }
}
