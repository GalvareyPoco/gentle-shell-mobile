use super::*;
use crate::tests::{Event, Recorder, assert_quiet};
use pi_rpc::remote::{CODE_LIFETIME, Host, Listener};
use serde_json::json;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant, SystemTime};

const WAIT: Duration = Duration::from_secs(10);

/// A fresh directory under the system temp dir, removed when dropped.
struct TempDir(PathBuf);

impl TempDir {
    fn new(name: &str) -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let n = NEXT.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "gentle-shell-mobile-paired-{}-{name}-{n}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&path);
        Self(path)
    }

    fn join(&self, name: &str) -> PathBuf {
        self.0.join(name)
    }

    fn dir(&self, name: &str) -> String {
        self.join(name).to_string_lossy().into_owned()
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// A pairing host whose owner answers by hand ([`Host::decide`]).
fn start(dir: &Path) -> (Arc<Host>, Listener) {
    let host = Host::open(dir).unwrap();
    let listener = host.listen("127.0.0.1:0".parse().unwrap()).unwrap();
    (host, listener)
}

fn link(host: &Host, listener: &Listener, issued: SystemTime) -> String {
    host.pairing_link("127.0.0.1", listener.local_addr().port(), issued)
        .unwrap()
        .to_string()
}

/// The request waiting on `host`, once one comes.
fn asked(host: &Host, listener: &Listener) -> pi_rpc::remote::PairingRequest {
    let requests = listener.requests();
    let deadline = Instant::now() + WAIT;
    loop {
        if let Some(request) = host.request() {
            return request;
        }
        assert!(Instant::now() < deadline, "no device asked to pair");
        let _ = requests.try_recv();
        std::thread::sleep(Duration::from_millis(10));
    }
}

fn wait(events: &Receiver<Event>) -> Event {
    events.recv_timeout(WAIT).expect("an event within the wait")
}

fn closed_reason(events: &Receiver<Event>) -> String {
    match wait(events) {
        Event::Closed(reason) => reason,
        other => panic!("expected the connection to close, got {other:?}"),
    }
}

fn pairing_code(events: &Receiver<Event>) -> String {
    match wait(events) {
        Event::PairingCode(code) => code,
        other => panic!("expected the code to show, got {other:?}"),
    }
}

/// Pair the device whose identity is in `identity` with `link`, the owner confirming it: the
/// connection and the listener's events after `on_connected`.
fn paired(
    host: &Host,
    listener: &Listener,
    link: String,
    identity: &str,
) -> (Arc<RelayConnection>, Receiver<Event>) {
    let (recorder, events) = Recorder::listening();
    let connection = pair_host(link, "Phone".into(), identity.into(), recorder).unwrap();
    let shown = pairing_code(&events);
    let request = asked(host, listener);
    assert_eq!(request.code, shown);
    assert!(host.decide(&request.key, true));
    let Event::Connected(hello) = wait(&events) else {
        panic!("the device is connected once the owner confirms");
    };
    assert_eq!(hello["type"], "hello");
    (connection, events)
}

#[test]
fn the_identity_is_created_once_private_and_exposes_only_public_parts() {
    let temp = TempDir::new("identity");
    let first = device_identity(temp.dir("phone")).unwrap();
    let again = device_identity(temp.dir("phone")).unwrap();
    assert_eq!(first, again);
    let reference = pi_rpc::remote::Identity::load_or_create(&temp.join("phone")).unwrap();
    assert_eq!(first.fingerprint, reference.fingerprint());
    assert_eq!(first.public_key, reference.public_key());
    assert!(first.fingerprint.starts_with("SHA256:"));
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt as _;
        let file = std::fs::metadata(temp.join("phone").join("identity.key")).unwrap();
        assert_eq!(file.permissions().mode() & 0o777, 0o600);
        let dir = std::fs::metadata(temp.join("phone")).unwrap();
        assert_eq!(dir.permissions().mode() & 0o777, 0o700);
    }
    let other = device_identity(temp.dir("laptop")).unwrap();
    assert_ne!(first.fingerprint, other.fingerprint);
}

#[test]
fn an_unreadable_identity_is_an_error() {
    let temp = TempDir::new("bad-identity");
    std::fs::create_dir_all(temp.join("phone")).unwrap();
    std::fs::write(temp.join("phone").join("identity.key"), b"not a key").unwrap();
    assert!(matches!(
        device_identity(temp.dir("phone")),
        Err(PairingError::Identity { .. })
    ));
}

/// A key `device_identity` made in `legacy`, the folder an earlier build kept it in: its
/// fingerprint.
fn legacy_key(temp: &TempDir, legacy: &str) -> String {
    device_identity(temp.dir(legacy)).unwrap().fingerprint
}

#[cfg(unix)]
fn mode(path: &Path) -> u32 {
    use std::os::unix::fs::PermissionsExt as _;
    std::fs::metadata(path).unwrap().permissions().mode() & 0o777
}

#[test]
fn an_ios_key_in_documents_moves_once_to_application_support() {
    let temp = TempDir::new("ios-move");
    let legacy = "app/Documents/remote-identity";
    let protected = "app/Library/Application Support/remote-identity";
    let before = legacy_key(&temp, legacy);

    let moved = device_identity(temp.dir(protected)).unwrap();
    assert_eq!(moved.fingerprint, before, "the same key, so pairings hold");
    assert!(!temp.join(legacy).join("identity.key").exists());
    assert!(!temp.join(legacy).exists(), "the emptied folder goes too");
    #[cfg(unix)]
    {
        assert_eq!(mode(&temp.join(protected).join("identity.key")), 0o600);
        assert_eq!(mode(&temp.join(protected)), 0o700);
    }
    assert_eq!(device_identity(temp.dir(protected)).unwrap(), moved);
}

#[test]
fn an_android_key_in_files_moves_once_to_no_backup() {
    let temp = TempDir::new("android-move");
    let legacy = "data/files/remote-identity";
    let protected = "data/no_backup/remote-identity";
    let before = legacy_key(&temp, legacy);

    assert_eq!(
        device_identity(temp.dir(protected)).unwrap().fingerprint,
        before
    );
    assert!(!temp.join(legacy).exists());
    #[cfg(unix)]
    assert_eq!(mode(&temp.join(protected).join("identity.key")), 0o600);
}

#[test]
fn a_key_left_behind_beside_a_moved_one_is_deleted_and_the_moved_one_kept() {
    let temp = TempDir::new("leftover");
    let protected = "data/no_backup/remote-identity";
    let kept = device_identity(temp.dir(protected)).unwrap();
    let stale = legacy_key(&temp, "data/files/remote-identity");
    assert_ne!(stale, kept.fingerprint);

    assert_eq!(device_identity(temp.dir(protected)).unwrap(), kept);
    assert!(
        !temp
            .join("data/files/remote-identity/identity.key")
            .exists()
    );
}

#[test]
fn a_corrupt_legacy_key_is_refused_not_replaced_by_a_new_identity() {
    let temp = TempDir::new("corrupt-legacy");
    std::fs::create_dir_all(temp.join("data/files/remote-identity")).unwrap();
    std::fs::write(
        temp.join("data/files/remote-identity/identity.key"),
        b"not a key",
    )
    .unwrap();
    let protected = temp.dir("data/no_backup/remote-identity");

    let Err(PairingError::Identity { reason }) = device_identity(protected.clone()) else {
        panic!("a corrupt key is an error");
    };
    assert!(reason.contains("is not an identity key"), "{reason}");
    // Asked again, still refused: no fresh key took its place.
    assert!(matches!(
        device_identity(protected),
        Err(PairingError::Identity { .. })
    ));
    assert_eq!(
        std::fs::read(temp.join("data/no_backup/remote-identity/identity.key")).unwrap(),
        b"not a key"
    );
}

#[test]
fn a_folder_of_another_shape_looks_for_no_legacy_key() {
    let temp = TempDir::new("no-legacy");
    let other = legacy_key(&temp, "x/files/remote-identity");
    // `x/elsewhere` is neither `no_backup` nor `Library/Application Support`.
    let fresh = device_identity(temp.dir("x/elsewhere/remote-identity")).unwrap();
    assert_ne!(fresh.fingerprint, other);
    assert!(temp.join("x/files/remote-identity/identity.key").exists());
}

#[test]
fn the_identity_folder_is_marked_out_of_backups_and_a_failed_mark_refuses() {
    let temp = TempDir::new("backup-mark");
    let dir = temp.dir("phone");
    let marked = std::cell::RefCell::new(Vec::new());
    let identity = load_identity_marked(&dir, |path| {
        assert!(
            path.join("identity.key").exists(),
            "marked once the key is there"
        );
        marked.borrow_mut().push(path.to_path_buf());
        Ok(())
    })
    .unwrap();
    assert_eq!(*marked.borrow(), vec![temp.join("phone")]);
    assert_eq!(
        identity.fingerprint(),
        device_identity(dir.clone()).unwrap().fingerprint
    );

    let error = load_identity_marked(&dir, |_| Err(std::io::Error::other("no attribute")))
        .err()
        .expect("an unmarked folder refuses");
    assert_eq!(
        format!("{error:#}"),
        format!("could not keep {dir} out of device backups: no attribute")
    );
}

#[test]
fn a_link_parses_to_its_target_without_the_code() {
    let temp = TempDir::new("parse");
    let (host, listener) = start(&temp.join("host"));
    let text = link(&host, &listener, SystemTime::now());
    let code = pi_rpc::remote::PairingLink::parse(&text).unwrap().code;

    let target = parse_pairing_link(text).unwrap();
    assert_eq!(
        target,
        PairingTarget {
            host: "127.0.0.1".into(),
            port: listener.local_addr().port(),
            fingerprint: host.identity().fingerprint(),
        }
    );
    assert!(!format!("{target:?}").contains(&code));
}

#[test]
fn a_malformed_link_is_refused_without_repeating_it() {
    let secret = "gentle-shell://pair?v=1&host=10.0.0.2&port=47470&code=SeCrEtCoDe&fp=bad";
    for text in [
        secret,
        "https://example.com",
        "gentle-shell://pair?v=2&host=a&port=1&code=x&fp=y",
        "",
    ] {
        let Err(PairingError::InvalidLink { reason }) = parse_pairing_link(text.into()) else {
            panic!("{text:?} is not a pairing link");
        };
        assert!(!reason.contains("SeCrEtCoDe"), "{reason}");
    }
    let temp = TempDir::new("malformed");
    let (recorder, events) = Recorder::listening();
    let Err(PairingError::InvalidLink { reason }) =
        pair_host(secret.into(), "Phone".into(), temp.dir("phone"), recorder)
    else {
        panic!("pairing refuses a malformed link at once");
    };
    assert!(!reason.contains("SeCrEtCoDe"), "{reason}");
    assert_quiet(&events);
}

#[test]
fn pairing_needs_a_device_name() {
    let temp = TempDir::new("noname");
    let (host, listener) = start(&temp.join("host"));
    let (recorder, events) = Recorder::listening();
    let result = pair_host(
        link(&host, &listener, SystemTime::now()),
        "  ".into(),
        temp.dir("phone"),
        recorder,
    );
    assert!(matches!(result, Err(PairingError::InvalidName)));
    assert_quiet(&events);
    assert!(host.devices().unwrap().is_empty());
}

#[test]
fn pairing_shows_the_code_then_connects_once_the_owner_confirms() {
    let temp = TempDir::new("pair");
    let (host, listener) = start(&temp.join("host"));
    let identity = temp.dir("phone");
    let (recorder, events) = Recorder::listening();
    let connection = pair_host(
        link(&host, &listener, SystemTime::now()),
        "Phone".into(),
        identity.clone(),
        recorder,
    )
    .unwrap();

    let shown = pairing_code(&events);
    let request = asked(&host, &listener);
    assert_eq!(request.code, shown);
    assert_eq!(request.name, "Phone");
    assert_eq!(
        request.key,
        device_identity(identity.clone()).unwrap().public_key
    );
    assert_quiet(&events);
    assert!(host.devices().unwrap().is_empty());

    assert!(host.decide(&request.key, true));
    assert_eq!(
        wait(&events),
        Event::Connected(json!({"type": "hello", "version": 1}))
    );
    assert_eq!(host.devices().unwrap().len(), 1);

    // Both ends talk over the paired connection.
    let served = listener.connections().recv_blocking().unwrap();
    served
        .send(&json!({"type": "sessions", "sessions": []}))
        .unwrap();
    assert_eq!(
        wait(&events),
        Event::Message(json!({"type": "sessions", "sessions": []}))
    );
    connection.send(r#"{"type":"list"}"#.into()).unwrap();
    assert_eq!(
        served.incoming().recv_blocking().unwrap(),
        json!({"type": "list"})
    );
    connection.close();
    assert_eq!(wait(&events), Event::Closed("closed".into()));
    assert_quiet(&events);
}

#[test]
fn a_wrong_code_is_refused_and_lists_nothing() {
    let temp = TempDir::new("wrong");
    let (host, listener) = start(&temp.join("host"));
    let valid =
        pi_rpc::remote::PairingLink::parse(&link(&host, &listener, SystemTime::now())).unwrap();
    let mut wrong = valid.clone();
    let first = if valid.code.starts_with('x') {
        'y'
    } else {
        'x'
    };
    wrong.code = format!("{first}{}", &valid.code[1..]);
    let (recorder, events) = Recorder::listening();
    let _connection = pair_host(
        wrong.to_string(),
        "Phone".into(),
        temp.dir("phone"),
        recorder,
    )
    .unwrap();

    let reason = closed_reason(&events);
    assert!(reason.starts_with("code: "), "{reason}");
    assert!(!reason.contains(&valid.code), "{reason}");
    assert!(!reason.contains(&wrong.code), "{reason}");
    assert_quiet(&events);
    assert!(host.devices().unwrap().is_empty());
}

#[test]
fn an_expired_code_is_refused() {
    let temp = TempDir::new("expired");
    let (host, listener) = start(&temp.join("host"));
    let issued = SystemTime::now() - CODE_LIFETIME - Duration::from_secs(1);
    let text = link(&host, &listener, issued);
    let code = pi_rpc::remote::PairingLink::parse(&text).unwrap().code;
    let (recorder, events) = Recorder::listening();
    let _connection = pair_host(text, "Phone".into(), temp.dir("phone"), recorder).unwrap();

    let reason = closed_reason(&events);
    assert!(reason.starts_with("code: "), "{reason}");
    assert!(!reason.contains(&code), "{reason}");
    assert_quiet(&events);
    assert!(host.devices().unwrap().is_empty());
}

#[test]
fn a_declined_device_hears_it_and_is_not_listed() {
    let temp = TempDir::new("declined");
    let (host, listener) = start(&temp.join("host"));
    let text = link(&host, &listener, SystemTime::now());
    let code = pi_rpc::remote::PairingLink::parse(&text).unwrap().code;
    let (recorder, events) = Recorder::listening();
    let _connection = pair_host(text, "Phone".into(), temp.dir("phone"), recorder).unwrap();
    pairing_code(&events);
    let request = asked(&host, &listener);
    assert!(host.decide(&request.key, false));

    let reason = closed_reason(&events);
    assert!(reason.starts_with("declined: "), "{reason}");
    assert!(!reason.contains(&code), "{reason}");
    assert_quiet(&events);
    assert!(host.devices().unwrap().is_empty());
}

#[test]
fn a_host_that_stops_listening_while_asked_refuses_the_device() {
    let temp = TempDir::new("withdrawn");
    let (host, listener) = start(&temp.join("host"));
    let (recorder, events) = Recorder::listening();
    let _connection = pair_host(
        link(&host, &listener, SystemTime::now()),
        "Phone".into(),
        temp.dir("phone"),
        recorder,
    )
    .unwrap();
    pairing_code(&events);
    asked(&host, &listener);
    drop(listener);

    let reason = closed_reason(&events);
    assert!(reason.starts_with("refused: "), "{reason}");
    assert!(host.devices().unwrap().is_empty());
}

#[test]
fn an_unreachable_host_is_reported_as_such() {
    let temp = TempDir::new("unreachable");
    // A port nobody listens on: bind one, then let it go.
    let port = std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port();
    let (recorder, events) = Recorder::listening();
    let fingerprint = device_identity(temp.dir("other")).unwrap().fingerprint;
    let _connection = connect_paired(
        "127.0.0.1".into(),
        port,
        fingerprint,
        temp.dir("phone"),
        recorder,
    );

    let reason = closed_reason(&events);
    assert!(reason.starts_with("unreachable: "), "{reason}");
    assert_quiet(&events);
}

#[test]
fn a_paired_device_reconnects_with_the_pinned_fingerprint() {
    let temp = TempDir::new("reconnect");
    let (host, listener) = start(&temp.join("host"));
    let identity = temp.dir("phone");
    let text = link(&host, &listener, SystemTime::now());
    let target = parse_pairing_link(text.clone()).unwrap();
    let (first, _events) = paired(&host, &listener, text, &identity);
    first.close();
    let listed = host.devices().unwrap();

    let (recorder, events) = Recorder::listening();
    let _again = connect_paired(
        target.host,
        target.port,
        target.fingerprint,
        identity,
        recorder,
    );
    assert_eq!(
        wait(&events),
        Event::Connected(json!({"type": "hello", "version": 1}))
    );
    // No new entry and no code: the same device.
    assert_eq!(host.devices().unwrap(), listed);
    assert_eq!(host.request(), None);
}

#[test]
fn a_host_with_another_key_is_refused() {
    let temp = TempDir::new("impostor");
    let (host, listener) = start(&temp.join("host"));
    let identity = temp.dir("phone");
    paired(
        &host,
        &listener,
        link(&host, &listener, SystemTime::now()),
        &identity,
    );
    let impostor = device_identity(temp.dir("impostor")).unwrap();

    let (recorder, events) = Recorder::listening();
    let _connection = connect_paired(
        "127.0.0.1".into(),
        listener.local_addr().port(),
        impostor.fingerprint,
        identity,
        recorder,
    );
    let reason = closed_reason(&events);
    assert!(reason.starts_with("fingerprint: "), "{reason}");
    assert_quiet(&events);
}

#[test]
fn a_revoked_device_is_told_it_is_not_paired() {
    let temp = TempDir::new("revoked");
    let (host, listener) = start(&temp.join("host"));
    let identity = temp.dir("phone");
    let (first, _events) = paired(
        &host,
        &listener,
        link(&host, &listener, SystemTime::now()),
        &identity,
    );
    first.close();
    let key = device_identity(identity.clone()).unwrap().public_key;
    assert!(host.revoke(&key).unwrap());

    let (recorder, events) = Recorder::listening();
    let _connection = connect_paired(
        "127.0.0.1".into(),
        listener.local_addr().port(),
        host.identity().fingerprint(),
        identity,
        recorder,
    );
    let reason = closed_reason(&events);
    assert!(reason.starts_with("not_paired: "), "{reason}");
}

#[test]
fn cancelling_while_the_owner_decides_reports_closed_at_once_and_nothing_after() {
    let temp = TempDir::new("cancel");
    let (host, listener) = start(&temp.join("host"));
    let (recorder, events) = Recorder::listening();
    let connection = pair_host(
        link(&host, &listener, SystemTime::now()),
        "Phone".into(),
        temp.dir("phone"),
        recorder,
    )
    .unwrap();
    pairing_code(&events);
    let request = asked(&host, &listener);

    let cancelled = Instant::now();
    connection.close();
    assert_eq!(wait(&events), Event::Closed("closed".into()));
    assert!(cancelled.elapsed() < Duration::from_secs(2));
    assert_eq!(
        connection.send(r#"{"type":"list"}"#.into()),
        Err(RelayError::Closed)
    );

    // The owner confirming late connects nobody on this side.
    assert!(host.decide(&request.key, true));
    assert_quiet(&events);
}

#[test]
fn failures_are_sorted_by_kind() {
    let cases = [
        (
            "the host refused: the pairing code is wrong, expired or already used",
            "code",
        ),
        (
            "the host refused: this host's owner declined this device",
            "declined",
        ),
        (
            "the host refused: this host's owner didn't confirm this device in time",
            "unanswered",
        ),
        (
            "the host refused: this device is not paired with this host",
            "not_paired",
        ),
        (
            "could not open a secure connection to h:1: TLS failed: the host's key does not match the pinned fingerprint",
            "fingerprint",
        ),
        (
            "could not open a secure connection to h:1: authentication timed out",
            "timeout",
        ),
        ("the host refused: the host stopped listening", "refused"),
        ("something else", "failed"),
    ];
    for (text, kind) in cases {
        assert_eq!(
            failure_reason(&anyhow::anyhow!(text)),
            format!("{kind}: {text}")
        );
    }
}

#[test]
fn a_link_naming_another_host_key_is_refused_before_pairing() {
    let temp = TempDir::new("wrong-pin");
    let (host, listener) = start(&temp.join("host"));
    let mut forged =
        pi_rpc::remote::PairingLink::parse(&link(&host, &listener, SystemTime::now())).unwrap();
    forged.fingerprint = device_identity(temp.dir("other")).unwrap().fingerprint;
    let (recorder, events) = Recorder::listening();
    let _connection = pair_host(
        forged.to_string(),
        "Phone".into(),
        temp.dir("phone"),
        recorder,
    )
    .unwrap();

    let reason = closed_reason(&events);
    assert!(reason.starts_with("fingerprint: "), "{reason}");
    assert!(!reason.contains(&forged.code), "{reason}");
    assert_quiet(&events);
    assert!(host.devices().unwrap().is_empty());
    assert_eq!(host.request(), None);
}
