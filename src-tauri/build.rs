use std::env;
use std::fs;
use std::path::PathBuf;

fn xor_encode(value: &str, seed: u8) -> (Vec<u8>, Vec<u8>) {
    let mut bytes = Vec::with_capacity(value.len());
    let mut mask = Vec::with_capacity(value.len());
    let mut state = seed.wrapping_mul(31).wrapping_add(17);
    for (i, b) in value.as_bytes().iter().enumerate() {
        state = state.wrapping_mul(73).wrapping_add((i as u8).wrapping_mul(19).wrapping_add(41));
        let k = state ^ 0xA5;
        mask.push(k);
        bytes.push(b ^ k);
    }
    (bytes, mask)
}

fn fmt_bytes(bytes: &[u8]) -> String {
    let inner = bytes
        .iter()
        .map(|b| format!("0x{b:02X}"))
        .collect::<Vec<_>>()
        .join(", ");
    format!("&[{inner}]")
}

fn read_json_string(raw: &str, key: &str) -> Option<String> {
    let needle = format!("\"{key}\"");
    let pos = raw.find(&needle)?;
    let rest = &raw[pos + needle.len()..];
    let colon = rest.find(':')?;
    let after = rest[colon + 1..].trim_start();
    if !after.starts_with('"') {
        return None;
    }
    let inner = &after[1..];
    let end = inner.find('"')?;
    Some(inner[..end].to_string())
}

fn read_json_string_array(raw: &str, key: &str) -> Option<Vec<String>> {
    let needle = format!("\"{key}\"");
    let pos = raw.find(&needle)?;
    let rest = &raw[pos + needle.len()..];
    let colon = rest.find(':')?;
    let after = rest[colon + 1..].trim_start();
    if !after.starts_with('[') {
        return None;
    }
    let end = after.find(']')?;
    let slice = &after[1..end];
    let mut out = Vec::new();
    let mut cur = slice;
    while let Some(s) = cur.find('"') {
        let rest = &cur[s + 1..];
        let Some(e) = rest.find('"') else { break };
        out.push(rest[..e].to_string());
        cur = &rest[e + 1..];
    }
    Some(out)
}

fn main() {
    println!("cargo:rerun-if-changed=updater.local.json");
    println!("cargo:rerun-if-env-changed=ACT_VAULT_UPDATE_OWNER");
    println!("cargo:rerun-if-env-changed=ACT_VAULT_UPDATE_REPO");
    println!("cargo:rerun-if-env-changed=ACT_VAULT_UPDATE_API_HOST");

    let local_raw = fs::read_to_string("updater.local.json").ok();

    let owner = env::var("ACT_VAULT_UPDATE_OWNER")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| local_raw.as_deref().and_then(|r| read_json_string(r, "owner")));
    let repo = env::var("ACT_VAULT_UPDATE_REPO")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| local_raw.as_deref().and_then(|r| read_json_string(r, "repo")));
    let api_host = env::var("ACT_VAULT_UPDATE_API_HOST")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| local_raw.as_deref().and_then(|r| read_json_string(r, "api_host")));
    let dl_hosts = local_raw
        .as_deref()
        .and_then(|r| read_json_string_array(r, "dl_hosts"))
        .unwrap_or_default();

    let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR missing"));
    let dest = out_dir.join("update_cfg.rs");

    let code = if let (Some(owner), Some(repo), Some(api_host)) = (owner, repo, api_host) {
        let (owner_b, owner_m) = xor_encode(owner.trim(), 0x3D);
        let (repo_b, repo_m) = xor_encode(repo.trim(), 0x71);
        let (host_b, host_m) = xor_encode(api_host.trim(), 0x9B);
        let (accept_b, accept_m) = xor_encode("application/json", 0x55);
        let (ver_hdr_b, ver_hdr_m) = xor_encode("", 0x2F);
        let (ver_val_b, ver_val_m) = xor_encode("", 0xC3);

        let hosts_src = dl_hosts
            .iter()
            .enumerate()
            .map(|(i, h)| {
                let (hb, hm) = xor_encode(h.trim(), 0x47u8.wrapping_add((i as u8) * 13));
                format!("({}, {})", fmt_bytes(&hb), fmt_bytes(&hm))
            })
            .collect::<Vec<_>>()
            .join(", ");

        format!(
            "pub const UPDATE_CONFIGURED: bool = true;\n\
             pub const ENC_OWNER: (&[u8], &[u8]) = ({}, {});\n\
             pub const ENC_REPO: (&[u8], &[u8]) = ({}, {});\n\
             pub const ENC_API_HOST: (&[u8], &[u8]) = ({}, {});\n\
             pub const ENC_ACCEPT: (&[u8], &[u8]) = ({}, {});\n\
             pub const ENC_VER_HDR: (&[u8], &[u8]) = ({}, {});\n\
             pub const ENC_VER_VAL: (&[u8], &[u8]) = ({}, {});\n\
             pub const ENC_DL_HOSTS: &[(&[u8], &[u8])] = &[{hosts_src}];\n",
            fmt_bytes(&owner_b),
            fmt_bytes(&owner_m),
            fmt_bytes(&repo_b),
            fmt_bytes(&repo_m),
            fmt_bytes(&host_b),
            fmt_bytes(&host_m),
            fmt_bytes(&accept_b),
            fmt_bytes(&accept_m),
            fmt_bytes(&ver_hdr_b),
            fmt_bytes(&ver_hdr_m),
            fmt_bytes(&ver_val_b),
            fmt_bytes(&ver_val_m),
        )
    } else {
        "pub const UPDATE_CONFIGURED: bool = false;\n\
         pub const ENC_OWNER: (&[u8], &[u8]) = (&[], &[]);\n\
         pub const ENC_REPO: (&[u8], &[u8]) = (&[], &[]);\n\
         pub const ENC_API_HOST: (&[u8], &[u8]) = (&[], &[]);\n\
         pub const ENC_ACCEPT: (&[u8], &[u8]) = (&[], &[]);\n\
         pub const ENC_VER_HDR: (&[u8], &[u8]) = (&[], &[]);\n\
         pub const ENC_VER_VAL: (&[u8], &[u8]) = (&[], &[]);\n\
         pub const ENC_DL_HOSTS: &[(&[u8], &[u8])] = &[];\n"
            .to_string()
    };

    fs::write(dest, code).expect("failed to write update_cfg.rs");
    tauri_build::build()
}
