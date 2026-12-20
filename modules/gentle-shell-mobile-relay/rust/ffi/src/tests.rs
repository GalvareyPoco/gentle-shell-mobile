use super::*;
use pi_rpc::remote::Stream;
use serde_json::json;
use std::io::{BufRead as _, BufReader, Write as _};
use std::net::{TcpListener, TcpStream};
use std::sync::Mutex;
use std::sync::mpsc::{self, Receiver, Sender};
use std::time::Duration;

const WAIT: Duration = Duration::from_secs(5);
/// How long to watch for an event that must not come.
const QUIET: Duration = Duration::from_millis(300);

#[derive(Debug, PartialEq)]
pub(crate) enum Event {
    Connected(Value),
    Message(Value),
    Closed(String),
    PairingCode(String),
}

/// A listener that hands every call to the test, in order.
pub(crate) struct Recorder(Mutex<Sender<Event>>);

impl Recorder {
    pub(crate) fn listening() -> (Box<dyn RelayListener>, Receiver<Event>) {
        let (sent, events) = mpsc::channel();
        (Box::new(Self(Mutex::new(sent))), events)
    }

    fn record(&self, event: Event) {
        let _ = self.0.lock().unwrap().send(event);
    }
}

impl RelayListener for Recorder {
    fn on_connected(&self, hello_json: String) {
        self.record(Event::Connected(serde_json::from_str(&hello_json).unwrap()));
    }
    fn on_message(&self, message_json: String) {
        self.record(Event::Message(serde_json::from_str(&message_json).unwrap()));
    }
    fn on_closed(&self, reason: String) {
        self.record(Event::Closed(reason));
    }
    fn on_pairing_code(&self, code: String) {
        self.record(Event::PairingCode(code));
    }
}

pub(crate) fn next(events: &Receiver<Event>) -> Event {
    events.recv_timeout(WAIT).expect("an event within the wait")
}

pub(crate) fn assert_quiet(events: &Receiver<Event>) {
    if let Ok(event) = events.recv_timeout(QUIET) {
        panic!("no more events were expected, got {event:?}");
    }
}

fn hello() -> Value {
    json!({"type": "hello", "version": 1})
}

/// The host's end of one loopback relay connection.
struct Host {
    lines: std::io::Lines<BufReader<TcpStream>>,
    writer: TcpStream,
}

impl Host {
    fn say(&mut self, message: &Value) {
        let mut out = serde_json::to_vec(message).unwrap();
        out.push(b'\n');
        self.writer.write_all(&out).unwrap();
    }

    /// Say `message`, then close.
    fn say_last(mut self, message: &Value) {
        self.say(message);
        drop(self);
    }

    /// The next message the client sent, skipping keepalives; `None` once the client closed.
    fn heard(&mut self) -> Option<Value> {
        for line in self.lines.by_ref() {
            let line = line.ok()?;
            if !line.is_empty() {
                return Some(serde_json::from_str(&line).unwrap());
            }
        }
        None
    }
}

/// A bridge connection to a fake relay host on loopback: the connection, the listener's events and
/// the host's end.
fn connect_to_fake_host() -> (Arc<RelayConnection>, Receiver<Event>, Host) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    let (recorder, events) = Recorder::listening();
    let connection = connect_with(
        move || {
            let socket = TcpStream::connect(address)?;
            let connection = Connection::plain(Stream::Tcp(socket), "test".into())?;
            Ok((connection, hello()))
        },
        recorder,
    );
    let socket = accept_within(&listener, WAIT);
    socket.set_read_timeout(Some(WAIT)).unwrap();
    let host = Host {
        writer: socket.try_clone().unwrap(),
        lines: BufReader::new(socket).lines(),
    };
    (connection, events, host)
}

/// The first connection to `listener` within `wait`.
fn accept_within(listener: &TcpListener, wait: Duration) -> TcpStream {
    listener.set_nonblocking(true).unwrap();
    let deadline = std::time::Instant::now() + wait;
    loop {
        match listener.accept() {
            Ok((socket, _)) => {
                socket.set_nonblocking(false).unwrap();
                return socket;
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                assert!(
                    std::time::Instant::now() < deadline,
                    "nobody dialed the host"
                );
                std::thread::sleep(Duration::from_millis(10));
            }
            Err(e) => panic!("accept failed: {e}"),
        }
    }
}

/// Like [`connect_to_fake_host`], once `on_connected` came.
fn connected() -> (Arc<RelayConnection>, Receiver<Event>, Host) {
    let (connection, events, host) = connect_to_fake_host();
    assert_eq!(next(&events), Event::Connected(hello()));
    (connection, events, host)
}

#[test]
fn reports_the_hello_then_forwards_every_message_in_order() {
    let (_connection, events, mut host) = connect_to_fake_host();
    let messages = [
        json!({"type": "sessions", "sessions": []}),
        json!({"type": "event", "session": "a", "n": 1}),
        json!({"type": "event", "session": "a", "n": 2}),
    ];
    for message in &messages {
        host.say(message);
    }

    assert_eq!(next(&events), Event::Connected(hello()));
    for message in messages {
        assert_eq!(next(&events), Event::Message(message));
    }
    assert_quiet(&events);
}

#[test]
fn a_failed_dial_reports_closed_once_with_the_reason() {
    // Loopback is not a tailnet address: the real dial refuses it at once.
    let (recorder, events) = Recorder::listening();
    let connection = connect_tailnet("127.0.0.1".into(), 1, recorder);

    let Event::Closed(reason) = next(&events) else {
        panic!("the dial failure is reported as closed");
    };
    assert!(
        reason.contains("127.0.0.1 is not a tailnet address"),
        "{reason}"
    );
    assert_quiet(&events);
    assert_eq!(
        connection.send(json!({"type": "list"}).to_string()),
        Err(RelayError::Closed)
    );
}

#[test]
fn an_injected_dial_failure_is_reported_with_its_reason() {
    let (recorder, events) = Recorder::listening();
    let _connection = connect_with(|| Err(anyhow::anyhow!("no route to the host")), recorder);

    assert_eq!(next(&events), Event::Closed("no route to the host".into()));
    assert_quiet(&events);
}

#[test]
fn the_peer_closing_reports_closed_once() {
    let (_connection, events, host) = connected();
    host.say_last(&json!({"type": "sessions", "sessions": []}));

    assert_eq!(
        next(&events),
        Event::Message(json!({"type": "sessions", "sessions": []}))
    );
    assert_eq!(
        next(&events),
        Event::Closed("the host closed the connection".into())
    );
    assert_quiet(&events);
}

#[test]
fn send_delivers_the_object_to_the_host() {
    let (connection, _events, mut host) = connected();

    connection.send(r#"{"type": "list"}"#.into()).unwrap();

    assert_eq!(host.heard(), Some(json!({"type": "list"})));
}

#[test]
fn send_rejects_what_is_not_a_json_object_and_sends_nothing() {
    let (connection, _events, mut host) = connected();

    for invalid in ["not json", "[1, 2]", "\"list\"", ""] {
        let error = connection.send(invalid.into()).unwrap_err();
        assert!(
            matches!(error, RelayError::InvalidMessage { .. }),
            "{invalid:?}: {error:?}"
        );
    }
    connection.send(r#"{"type": "list"}"#.into()).unwrap();

    // The first thing the host hears is the valid message.
    assert_eq!(host.heard(), Some(json!({"type": "list"})));
}

#[test]
fn close_sends_what_was_just_sent_then_reports_closed_once() {
    let (connection, events, mut host) = connected();

    connection
        .send(r#"{"type": "close", "session": "a"}"#.into())
        .unwrap();
    connection.close();
    connection.close();

    assert_eq!(host.heard(), Some(json!({"type": "close", "session": "a"})));
    assert_eq!(host.heard(), None, "the client closed after it");
    assert_eq!(next(&events), Event::Closed("closed".into()));
    assert_quiet(&events);
}

#[test]
fn send_after_close_fails() {
    let (connection, _events, _host) = connected();
    connection.close();

    assert_eq!(
        connection.send(r#"{"type": "list"}"#.into()),
        Err(RelayError::Closed)
    );
}

#[test]
fn send_before_the_connection_is_up_fails() {
    let (go, wait) = mpsc::channel::<()>();
    let (recorder, events) = Recorder::listening();
    let connection = connect_with(
        move || {
            let _ = wait.recv();
            Err(anyhow::anyhow!("never connected"))
        },
        recorder,
    );

    assert_eq!(
        connection.send(r#"{"type": "list"}"#.into()),
        Err(RelayError::NotConnected)
    );
    go.send(()).unwrap();
    assert_eq!(next(&events), Event::Closed("never connected".into()));
}

#[test]
fn close_while_dialing_reports_closed_once_without_connecting() {
    let (go, wait) = mpsc::channel::<()>();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    let (recorder, events) = Recorder::listening();
    let connection = connect_with(
        move || {
            let _ = wait.recv();
            let socket = TcpStream::connect(address)?;
            Ok((
                Connection::plain(Stream::Tcp(socket), "test".into())?,
                hello(),
            ))
        },
        recorder,
    );

    connection.close();
    go.send(()).unwrap();

    assert_eq!(next(&events), Event::Closed("closed".into()));
    assert_quiet(&events);
}

#[test]
fn close_while_dialing_reports_closed_before_the_dial_ends() {
    let (go, wait) = mpsc::channel::<()>();
    let (recorder, events) = Recorder::listening();
    let connection = connect_with(
        move || {
            let _ = wait.recv();
            Err(anyhow::anyhow!("the dial ended late"))
        },
        recorder,
    );

    connection.close();

    // Heard while the dial still blocks, not when it ends.
    assert_eq!(next(&events), Event::Closed("closed".into()));
    go.send(()).unwrap();
    assert_quiet(&events);
    assert_eq!(
        connection.send(r#"{"type": "list"}"#.into()),
        Err(RelayError::Closed)
    );
}

#[test]
fn the_default_port_is_the_servers() {
    assert_eq!(
        default_tailnet_port(),
        pi_rpc::remote::tailnet::DEFAULT_PORT
    );
}

#[test]
fn dropping_the_connection_closes_it_like_close() {
    let (connection, events, mut host) = connect_to_fake_host();
    assert_eq!(next(&events), Event::Connected(hello()));

    drop(connection);

    assert_eq!(host.heard(), None);
    assert_eq!(next(&events), Event::Closed("closed".into()));
    assert_quiet(&events);
}

/// A listener whose `on_message` fails, as an app handler that throws does.
struct FailsOnMessage(Recorder);

impl RelayListener for FailsOnMessage {
    fn on_connected(&self, hello_json: String) {
        self.0.on_connected(hello_json);
    }
    fn on_message(&self, _message_json: String) {
        panic!("the app's handler threw");
    }
    fn on_closed(&self, reason: String) {
        self.0.on_closed(reason);
    }
    fn on_pairing_code(&self, code: String) {
        self.0.on_pairing_code(code);
    }
}

#[test]
fn a_listener_that_fails_ends_the_connection_and_still_hears_it_closed() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    let (sent, events) = mpsc::channel();
    let connection = connect_with(
        move || {
            let socket = TcpStream::connect(address)?;
            let connection = Connection::plain(Stream::Tcp(socket), "test".into())?;
            Ok((connection, hello()))
        },
        Box::new(FailsOnMessage(Recorder(Mutex::new(sent)))),
    );
    let socket = accept_within(&listener, WAIT);
    socket.set_read_timeout(Some(WAIT)).unwrap();
    let mut host = Host {
        writer: socket.try_clone().unwrap(),
        lines: BufReader::new(socket).lines(),
    };
    assert_eq!(next(&events), Event::Connected(hello()));

    host.say(&json!({"type": "sessions", "sessions": []}));

    assert_eq!(
        next(&events),
        Event::Closed("the app's listener failed".into())
    );
    assert_quiet(&events);
    // The connection is gone on both ends, not left open and deaf.
    assert_eq!(host.heard(), None);
    assert_eq!(
        connection.send(r#"{"type":"list"}"#.into()),
        Err(RelayError::Closed)
    );
}
