//! Pairing without Tailscale: TLS 1.3 with raw Ed25519 keys and a pinned host key (see `pi-rpc`'s
//! docs/remote.md).

use crate::{RelayConnection, RelayListener, connect_showing};
use anyhow::Context as _;
use pi_rpc::remote::{self, Identity, PairingLink, Unreachable};
use std::path::{Path, PathBuf};
use std::sync::Arc;

#[cfg(test)]
use crate::RelayError;

/// The device's identity as the app may see it: never the private key.
#[derive(Debug, Clone, PartialEq, Eq, uniffi::Record)]
pub struct DeviceIdentity {
    /// `SHA256:` and the base64url digest of the public key.
    pub fingerprint: String,
    /// The public key, base64url: what the host lists this device by.
    pub public_key: String,
}

/// Where a pairing link points: what the app stores for the paired machine.
#[derive(Debug, Clone, PartialEq, Eq, uniffi::Record)]
pub struct PairingTarget {
    pub host: String,
    pub port: u16,
    /// The host key's fingerprint, pinned from then on.
    pub fingerprint: String,
}

#[derive(Debug, PartialEq, Eq, thiserror::Error, uniffi::Error)]
pub enum PairingError {
    /// Not a pairing link `pi-rpc` reads; the reason never repeats it.
    #[error("{reason}")]
    InvalidLink { reason: String },
    #[error("pairing needs a device name")]
    InvalidName,
    #[error("{reason}")]
    Identity { reason: String },
}

const KEY_FILE: &str = "identity.key";

/// The identity in `identity_dir`, created on first use, moved there from where an earlier build
/// kept it, and its folder kept out of backups.
fn load_identity(identity_dir: &str) -> anyhow::Result<Identity> {
    load_identity_marked(identity_dir, backup::exclude)
}

/// [`load_identity`], marking the folder out of backups with `mark` once the key is in it.
fn load_identity_marked(
    identity_dir: &str,
    mark: impl FnOnce(&Path) -> std::io::Result<()>,
) -> anyhow::Result<Identity> {
    if identity_dir.is_empty() {
        anyhow::bail!("no directory for the device's identity");
    }
    let dir = Path::new(identity_dir);
    move_legacy_key(dir)?;
    let identity = Identity::load_or_create(dir)?;
    mark(dir).with_context(|| format!("could not keep {} out of device backups", dir.display()))?;
    Ok(identity)
}

/// The folder in the app's documents an earlier build kept the key in, for a protected `dir` of the
/// shape the app passes.
fn legacy_dir(dir: &Path) -> Option<PathBuf> {
    let name = dir.file_name()?;
    let parent = dir.parent()?;
    match parent.file_name()?.to_str()? {
        "no_backup" => Some(parent.parent()?.join("files").join(name)),
        "Application Support" => {
            let library = parent.parent()?;
            if library.file_name()? != "Library" {
                return None;
            }
            Some(library.parent()?.join("Documents").join(name))
        }
        _ => None,
    }
}

/// Move a key from [`legacy_dir`] into `dir` by rename (the same key, still owner-only), or delete
/// it when `dir` already has one (a move that copied and could not delete).
fn move_legacy_key(dir: &Path) -> anyhow::Result<()> {
    let Some(legacy) = legacy_dir(dir) else {
        return Ok(());
    };
    let old = legacy.join(KEY_FILE);
    if !old.exists() {
        return Ok(());
    }
    let new = dir.join(KEY_FILE);
    if new.exists() {
        std::fs::remove_file(&old)
            .with_context(|| format!("could not delete the old key {}", old.display()))?;
    } else {
        let mut builder = std::fs::DirBuilder::new();
        builder.recursive(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt as _;
            builder.mode(0o700);
        }
        builder
            .create(dir)
            .with_context(|| format!("could not create {}", dir.display()))?;
        std::fs::rename(&old, &new)
            .with_context(|| format!("could not move {} to {}", old.display(), new.display()))?;
    }
    // Only when empty; anything else in it stays.
    let _ = std::fs::remove_dir(&legacy);
    Ok(())
}

mod backup {
    use std::path::Path;

    /// Android: the app passes `no_backup`, which the platform never backs up, so there is nothing
    /// to mark; likewise on hosts (tests).
    #[cfg(not(target_vendor = "apple"))]
    pub(super) fn exclude(_dir: &Path) -> std::io::Result<()> {
        Ok(())
    }

    /// iOS (and macOS): set the folder's `NSURLIsExcludedFromBackupKey`
    /// (`kCFURLIsExcludedFromBackupKey`) through Core Foundation.
    #[cfg(target_vendor = "apple")]
    pub(super) fn exclude(dir: &Path) -> std::io::Result<()> {
        use std::ffi::c_void;
        use std::os::unix::ffi::OsStrExt as _;

        type CFTypeRef = *const c_void;

        #[link(name = "CoreFoundation", kind = "framework")]
        unsafe extern "C" {
            static kCFURLIsExcludedFromBackupKey: CFTypeRef;
            static kCFBooleanTrue: CFTypeRef;
            fn CFURLCreateFromFileSystemRepresentation(
                allocator: CFTypeRef,
                buffer: *const u8,
                length: isize,
                is_directory: u8,
            ) -> CFTypeRef;
            fn CFURLSetResourcePropertyForKey(
                url: CFTypeRef,
                key: CFTypeRef,
                value: CFTypeRef,
                error: *mut CFTypeRef,
            ) -> u8;
            fn CFRelease(object: CFTypeRef);
        }

        let bytes = dir.as_os_str().as_bytes();
        let length = isize::try_from(bytes.len()).map_err(std::io::Error::other)?;
        // SAFETY: `bytes` outlives the calls; the URL and any error are created here (the Create
        // rule) and released once each; the key and the value are Core Foundation's constants.
        let set = unsafe {
            let url = CFURLCreateFromFileSystemRepresentation(
                std::ptr::null(),
                bytes.as_ptr(),
                length,
                1,
            );
            if url.is_null() {
                return Err(std::io::Error::other("the folder has no file URL"));
            }
            let mut error: CFTypeRef = std::ptr::null();
            let set = CFURLSetResourcePropertyForKey(
                url,
                kCFURLIsExcludedFromBackupKey,
                kCFBooleanTrue,
                &mut error,
            );
            if !error.is_null() {
                CFRelease(error);
            }
            CFRelease(url);
            set != 0
        };
        if set {
            Ok(())
        } else {
            Err(std::io::Error::other(
                "the system did not set the exclusion",
            ))
        }
    }
}

fn identity_error(error: anyhow::Error) -> PairingError {
    PairingError::Identity {
        reason: format!("could not load the device's identity: {error:#}"),
    }
}

fn parse(link: &str) -> Result<PairingLink, PairingError> {
    PairingLink::parse(link.trim()).map_err(|error| PairingError::InvalidLink {
        // `pi-rpc`'s parse errors never repeat the link.
        reason: format!("{error:#}"),
    })
}

#[uniffi::export]
pub fn device_identity(identity_dir: String) -> Result<DeviceIdentity, PairingError> {
    let identity = load_identity(&identity_dir).map_err(identity_error)?;
    Ok(DeviceIdentity {
        fingerprint: identity.fingerprint(),
        public_key: identity.public_key(),
    })
}

/// Read a pairing link: where it points, without its code.
#[uniffi::export]
pub fn parse_pairing_link(link: String) -> Result<PairingTarget, PairingError> {
    let link = parse(&link)?;
    Ok(PairingTarget {
        host: link.host,
        port: link.port,
        fingerprint: link.fingerprint,
    })
}

/// Pair the identity in `identity_dir` with the host `link` points at, listed there as
/// `device_name`.
#[uniffi::export]
pub fn pair_host(
    link: String,
    device_name: String,
    identity_dir: String,
    listener: Box<dyn RelayListener>,
) -> Result<Arc<RelayConnection>, PairingError> {
    let link = parse(&link)?;
    let name = device_name.trim().to_owned();
    if name.is_empty() {
        return Err(PairingError::InvalidName);
    }
    let identity = load_identity(&identity_dir).map_err(identity_error)?;
    Ok(connect_showing(
        Box::new(move |show| {
            remote::pair(&link, &name, &identity, show)
                .map_err(|error| anyhow::anyhow!(failure_reason(&error)))
        }),
        listener,
    ))
}

/// Connect the identity in `identity_dir` to a host it paired with, at `host`:`port`, accepting
/// only the key whose fingerprint is `fingerprint`.
#[uniffi::export]
pub fn connect_paired(
    host: String,
    port: u16,
    fingerprint: String,
    identity_dir: String,
    listener: Box<dyn RelayListener>,
) -> Arc<RelayConnection> {
    connect_showing(
        Box::new(move |_| {
            let identity = load_identity(&identity_dir)
                .context("could not load the device's identity")
                .map_err(|error| anyhow::anyhow!("failed: {error:#}"))?;
            remote::connect(&host, port, &fingerprint, &identity)
                .map_err(|error| anyhow::anyhow!(failure_reason(&error)))
        }),
        listener,
    )
}

/// `<kind>: <error>` for a failed pairing or paired connection, the kind read from `pi-rpc`'s
/// errors.
pub(crate) fn failure_reason(error: &anyhow::Error) -> String {
    let text = format!("{error:#}");
    let kind = if error.downcast_ref::<Unreachable>().is_some() {
        "unreachable"
    } else if text.contains("the pairing code is wrong, expired or already used") {
        "code"
    } else if text.contains("owner declined this device") {
        "declined"
    } else if text.contains("didn't confirm this device in time") {
        "unanswered"
    } else if text.contains("this device is not paired with this host") {
        "not_paired"
    } else if text.contains("does not match the pinned fingerprint") {
        "fingerprint"
    } else if text.contains("timed out") {
        "timeout"
    } else if text.contains("the host refused") {
        "refused"
    } else {
        "failed"
    };
    format!("{kind}: {text}")
}

#[cfg(test)]
mod tests;
