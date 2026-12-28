use crate::{RelayConnection, RelayListener, connect_showing};
use anyhow::Context as _;
use pi_rpc::remote::{self, Identity, PairingLink, Unreachable};
use std::path::{Path, PathBuf};
use std::sync::Arc;

#[cfg(test)]
use crate::RelayError;

#[derive(Debug, Clone, PartialEq, Eq, uniffi::Record)]
pub struct DeviceIdentity {
    pub fingerprint: String,
    pub public_key: String,
}

#[derive(Debug, Clone, PartialEq, Eq, uniffi::Record)]
pub struct PairingTarget {
    pub host: String,
    pub port: u16,
    pub fingerprint: String,
}

#[derive(Debug, PartialEq, Eq, thiserror::Error, uniffi::Error)]
pub enum PairingError {
    #[error("{reason}")]
    InvalidLink { reason: String },
    #[error("pairing needs a device name")]
    InvalidName,
    #[error("{reason}")]
    Identity { reason: String },
}

const KEY_FILE: &str = "identity.key";

fn load_identity(identity_dir: &str) -> anyhow::Result<Identity> {
    load_identity_marked(identity_dir, backup::exclude)
}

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
    let _ = std::fs::remove_dir(&legacy);
    Ok(())
}

mod backup {
    use std::path::Path;

    #[cfg(not(target_vendor = "apple"))]
    pub(super) fn exclude(_dir: &Path) -> std::io::Result<()> {
        Ok(())
    }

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

#[uniffi::export]
pub fn parse_pairing_link(link: String) -> Result<PairingTarget, PairingError> {
    let link = parse(&link)?;
    Ok(PairingTarget {
        host: link.host,
        port: link.port,
        fingerprint: link.fingerprint,
    })
}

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
