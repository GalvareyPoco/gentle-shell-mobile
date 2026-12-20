use super::*;
use pi_rpc::remote::Stream;
use serde_json::json;
use std::io::{BufRead as _, BufReader, Write as _};
use std::net::{TcpListener, TcpStream};
use std::thread::JoinHandle;

const WAIT: Duration = Duration::from_secs(5);

/// A relay host on loopback that answers each message it receives with what `answer` returns for
/// it, and hands back every message it received once the client leaves.
fn fake_host(
    answer: impl Fn(&Value) -> Vec<Value> + Send + 'static,
) -> (Client, JoinHandle<Vec<Value>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    let host = std::thread::spawn(move || {
        let (socket, _) = listener.accept().unwrap();
        let mut writer = socket.try_clone().unwrap();
        let mut received = Vec::new();
        for line in BufReader::new(socket).lines() {
            let Ok(line) = line else { break };
            // An empty line is the connection's keepalive.
            if line.is_empty() {
                continue;
            }
            let message: Value = serde_json::from_str(&line).unwrap();
            for reply in answer(&message) {
                let mut out = serde_json::to_vec(&reply).unwrap();
                out.push(b'\n');
                if writer.write_all(&out).is_err() {
                    break;
                }
            }
            received.push(message);
        }
        received
    });
    let socket = TcpStream::connect(address).unwrap();
    let connection = Connection::plain(Stream::Tcp(socket), "test".into()).unwrap();
    let client = Client::over(connection, json!({"type": "hello", "version": 1}));
    (client, host)
}

#[test]
fn list_returns_the_sessions_the_host_lists() {
    let (mut client, host) = fake_host(|message| match message["type"].as_str() {
        Some("list") => vec![json!({"type": "sessions", "sessions": [
            {"id": "a1", "title": "First", "cwd": "/work/one", "state": "working"},
            {"id": "b2", "title": "Second"},
        ]})],
        _ => vec![],
    });

    let sessions = client.list(WAIT).unwrap();

    assert_eq!(
        sessions,
        vec![
            Session {
                id: "a1".into(),
                title: "First".into(),
                cwd: Some("/work/one".into()),
                state: Some(json!("working")),
            },
            Session {
                id: "b2".into(),
                title: "Second".into(),
                cwd: None,
                state: None,
            },
        ]
    );
    drop(client);
    assert_eq!(host.join().unwrap(), vec![json!({"type": "list"})]);
}

#[test]
fn open_returns_the_session_answered_to_its_own_request() {
    // The host lists the new session before `opened`, and may answer another request first: neither
    // is this open's answer.
    let (mut client, host) = fake_host(|message| match message["type"].as_str() {
        Some("open") => vec![
            json!({"type": "sessions", "sessions": [{"id": "new", "title": ""}]}),
            json!({"type": "opened", "id": "someone-else", "session": "other"}),
            json!({"type": "opened", "id": message["id"], "session": "new"}),
        ],
        _ => vec![],
    });

    let session = client.open("/work/one", WAIT).unwrap();

    assert_eq!(session, "new");
    drop(client);
    let received = host.join().unwrap();
    assert_eq!(received.len(), 1);
    assert_eq!(received[0]["type"], "open");
    assert_eq!(received[0]["cwd"], "/work/one");
    assert!(received[0]["id"].is_string(), "{}", received[0]);
}

#[test]
fn open_fails_with_the_reason_the_host_gives() {
    let (mut client, _host) = fake_host(|message| match message["type"].as_str() {
        Some("open") => {
            vec![json!({"type": "error", "id": message["id"], "message": "no such folder"})]
        }
        _ => vec![],
    });

    let error = client.open("/missing", WAIT).unwrap_err();

    assert_eq!(error.to_string(), "the host refused open: no such folder");
}

#[test]
fn attach_returns_the_snapshot_and_keeps_the_records_after_it() {
    let (mut client, host) = fake_host(|message| match message["type"].as_str() {
        Some("attach") => vec![
            json!({"type": "event", "session": "other", "record": {"type": "stray"}}),
            json!({"type": "snapshot", "session": "a1", "messages": [1, 2], "state": {}, "questions": []}),
            json!({"type": "event", "session": "a1", "record": {"type": "agent_start"}}),
        ],
        _ => vec![],
    });

    let snapshot = client.attach("a1", WAIT).unwrap();

    assert_eq!(snapshot["messages"], json!([1, 2]));
    // What came before the snapshot was not lost, and order is kept.
    let first = client.next_message(WAIT).unwrap().unwrap();
    assert_eq!(first["record"]["type"], "stray");
    let second = client.next_message(WAIT).unwrap().unwrap();
    assert_eq!(second["record"]["type"], "agent_start");
    assert_eq!(
        client.next_message(Duration::from_millis(50)).unwrap(),
        None
    );
    drop(client);
    assert_eq!(
        host.join().unwrap(),
        vec![json!({"type": "attach", "session": "a1"})]
    );
}

#[test]
fn close_asks_the_host_to_stop_the_session() {
    let (mut client, host) = fake_host(|_| vec![]);

    client.close("a1").unwrap();

    drop(client);
    assert_eq!(
        host.join().unwrap(),
        vec![json!({"type": "close", "session": "a1"})]
    );
}
