use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use rand::rngs::OsRng;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use zeroize::{Zeroize, ZeroizeOnDrop};

use crate::error::{AppError, AppResult};

pub const KEY_LEN: usize = 32;
pub const NONCE_LEN: usize = 12;
pub const SALT_LEN: usize = 16;

/// Random 256-bit Data Encryption Key kept strictly in memory and wiped on drop.
#[derive(Clone, Zeroize, ZeroizeOnDrop)]
pub struct VaultDek(pub [u8; KEY_LEN]);

impl VaultDek {
    pub fn generate() -> Self {
        let mut bytes = [0u8; KEY_LEN];
        OsRng.fill_bytes(&mut bytes);
        Self(bytes)
    }

    pub fn from_bytes(bytes: &[u8]) -> AppResult<Self> {
        let arr: [u8; KEY_LEN] = bytes
            .try_into()
            .map_err(|_| AppError::Crypto("Invalid DEK length".into()))?;
        Ok(Self(arr))
    }

    pub fn as_bytes(&self) -> &[u8; KEY_LEN] {
        &self.0
    }
}

/// Parameters persisted alongside a wrapped DEK slot (Argon2id + AES-256-GCM).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KdfParams {
    pub memory_kib: u32,
    pub iterations: u32,
    pub parallelism: u32,
    pub salt_b64: String,
}

impl Default for KdfParams {
    fn default() -> Self {
        let mut salt = [0u8; SALT_LEN];
        OsRng.fill_bytes(&mut salt);
        Self {
            memory_kib: 65536, // 64 MiB
            iterations: 3,
            parallelism: 1,
            salt_b64: B64.encode(salt),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EncryptedBlob {
    pub nonce_b64: String,
    pub ciphertext_b64: String,
}

/// Derive a 256-bit Key Encryption Key (KEK) from a password and persisted Argon2id params.
pub fn derive_kek(password: &str, params: &KdfParams) -> AppResult<VaultDek> {
    let salt = B64
        .decode(&params.salt_b64)
        .map_err(|e| AppError::Crypto(format!("Invalid KDF salt: {e}")))?;
    let argon_params = Params::new(
        params.memory_kib,
        params.iterations,
        params.parallelism,
        Some(KEY_LEN),
    )
    .map_err(|e| AppError::Crypto(format!("Invalid Argon2 params: {e}")))?;
    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, argon_params);
    let mut out = [0u8; KEY_LEN];
    argon2
        .hash_password_into(password.as_bytes(), &salt, &mut out)
        .map_err(|e| AppError::Crypto(format!("Argon2 derivation failed: {e}")))?;
    Ok(VaultDek(out))
}

pub fn encrypt_bytes(key: &VaultDek, plaintext: &[u8]) -> AppResult<EncryptedBlob> {
    let cipher = Aes256Gcm::new_from_slice(key.as_bytes())
        .map_err(|e| AppError::Crypto(format!("Cipher init failed: {e}")))?;
    let mut nonce_bytes = [0u8; NONCE_LEN];
    OsRng.fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ciphertext = cipher
        .encrypt(nonce, plaintext)
        .map_err(|e| AppError::Crypto(format!("Encryption failed: {e}")))?;
    Ok(EncryptedBlob {
        nonce_b64: B64.encode(nonce_bytes),
        ciphertext_b64: B64.encode(ciphertext),
    })
}

pub fn decrypt_bytes(key: &VaultDek, blob: &EncryptedBlob) -> AppResult<Vec<u8>> {
    let cipher = Aes256Gcm::new_from_slice(key.as_bytes())
        .map_err(|e| AppError::Crypto(format!("Cipher init failed: {e}")))?;
    let nonce_bytes = B64
        .decode(&blob.nonce_b64)
        .map_err(|e| AppError::Crypto(format!("Invalid nonce: {e}")))?;
    if nonce_bytes.len() != NONCE_LEN {
        return Err(AppError::Crypto("Invalid nonce length".into()));
    }
    let ciphertext = B64
        .decode(&blob.ciphertext_b64)
        .map_err(|e| AppError::Crypto(format!("Invalid ciphertext: {e}")))?;
    let nonce = Nonce::from_slice(&nonce_bytes);
    cipher
        .decrypt(nonce, ciphertext.as_ref())
        .map_err(|_| AppError::InvalidCredentials)
}

pub fn encrypt_string(key: &VaultDek, plaintext: &str) -> AppResult<String> {
    let blob = encrypt_bytes(key, plaintext.as_bytes())?;
    Ok(serde_json::to_string(&blob)?)
}

pub fn decrypt_string(key: &VaultDek, json_blob: &str) -> AppResult<String> {
    let blob: EncryptedBlob = serde_json::from_str(json_blob)
        .map_err(|e| AppError::Crypto(format!("Invalid encrypted envelope: {e}")))?;
    let bytes = decrypt_bytes(key, &blob)?;
    String::from_utf8(bytes).map_err(|e| AppError::Crypto(format!("UTF-8 decode error: {e}")))
}

pub fn sha256_hex(input: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn wrap_dek(dek: &VaultDek, kek: &VaultDek) -> AppResult<EncryptedBlob> {
    encrypt_bytes(kek, dek.as_bytes())
}

pub fn unwrap_dek(wrapped: &EncryptedBlob, kek: &VaultDek) -> AppResult<VaultDek> {
    let mut bytes = decrypt_bytes(kek, wrapped)?;
    let res = VaultDek::from_bytes(&bytes);
    bytes.zeroize();
    res
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kek_dek_roundtrip() {
        let dek = VaultDek::generate();
        let params = KdfParams {
            memory_kib: 8192,
            iterations: 1,
            parallelism: 1,
            salt_b64: B64.encode([7u8; SALT_LEN]),
        };
        let kek = derive_kek("hunter2-strong!", &params).unwrap();
        let wrapped = wrap_dek(&dek, &kek).unwrap();
        let unwrapped = unwrap_dek(&wrapped, &kek).unwrap();
        assert_eq!(dek.as_bytes(), unwrapped.as_bytes());

        let wrong_kek = derive_kek("wrong-password", &params).unwrap();
        assert!(unwrap_dek(&wrapped, &wrong_kek).is_err());
    }

    #[test]
    fn encrypt_decrypt_string_roundtrip() {
        let dek = VaultDek::generate();
        let enc = encrypt_string(&dek, "super-secret-ssh-pass").unwrap();
        assert!(!enc.contains("super-secret-ssh-pass"));
        let dec = decrypt_string(&dek, &enc).unwrap();
        assert_eq!(dec, "super-secret-ssh-pass");
    }
}
