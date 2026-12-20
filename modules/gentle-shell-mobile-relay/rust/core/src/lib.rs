//! Client side of the `gentle-shell-server` session relay.

use anyhow::{Context as _, Result, anyhow, bail};
use pi_rpc::remote::{Connection, tailnet};
use serde_json::{Value, json};
use std::collections::VecDeque;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::{Duration, Instant};

pub use pi_rpc::remote::tailnet::DEFAULT_PORT;

#[derive(Debug, Clone, PartialEq)]
pub struct Session {
    pub id: String,
    pub title: String,
    /// The folder the agent runs in; only a server says it.
    pub cwd: Option<String>,
    pub state: Option<Value>,
}

impl Session {
    fn from_entry(entry: &Value) -> Option<Self> {
        Some(Self {
            id: entry["id"].as_str()?.to_owned(),
            title: entry["title"].as_str().unwrap_or_default().to_owned(),
            cwd: entry["cwd"].as_str().map(str::to_owned),
            state: entry.get("state").filter(|state| !state.is_null()).cloned(),
        })
    }
}

pub struct Client {
    connection: Connection,
    hello: Value,
    /// Everything the host sends, in order, off the connection's own channel so a wait can time
    /// out.
    inbox: mpsc::Receiver<Value>,
    /// Messages a wait read past: nothing asked for them yet.
    unclaimed: VecDeque<Value>,
    next_id: u64,
}

impl Client {
    /// Connect to the server at `host` (a MagicDNS name or a tailnet address) over Tailscale.
    pub fn tailnet(host: &str, port: u16) -> Result<Self> {
        let (connection, hello) = tailnet::connect(host, port)?;
        Ok(Self::over(connection, hello))
    }

    /// Wrap `connection`, whose `hello` exchange answered `hello`.
    pub fn over(connection: Connection, hello: Value) -> Self {
        let incoming = connection.incoming();
        let (sent, inbox) = mpsc::channel();
        // Ends when the connection closes or this client is dropped.
        std::thread::Builder::new()
            .name("relay-inbox".into())
            .spawn(move || {
                while let Ok(message) = incoming.recv_blocking() {
                    if sent.send(message).is_err() {
                        break;
                    }
                }
            })
            .expect("the inbox thread starts");
        Self {
            connection,
            hello,
            inbox,
            unclaimed: VecDeque::new(),
            next_id: 0,
        }
    }

    pub fn hello(&self) -> &Value {
        &self.hello
    }

    pub fn list(&mut self, wait: Duration) -> Result<Vec<Session>> {
        self.connection.send(&json!({"type": "list"}))?;
        let answer = self.wait_for("list", wait, |message| message["type"] == "sessions")?;
        Ok(answer["sessions"]
            .as_array()
            .map(|entries| entries.iter().filter_map(Session::from_entry).collect())
            .unwrap_or_default())
    }

    /// Start a session in the machine's folder `cwd`; its id.
    pub fn open(&mut self, cwd: &str, wait: Duration) -> Result<String> {
        let id = self.fresh_id();
        self.connection
            .send(&json!({"type": "open", "id": id, "cwd": cwd}))?;
        let answer = self.wait_for("open", wait, |message| {
            message["id"] == id.as_str()
                && matches!(message["type"].as_str(), Some("opened" | "error"))
        })?;
        answer["session"]
            .as_str()
            .map(str::to_owned)
            .ok_or_else(|| anyhow!("the host opened a session without naming it"))
    }

    pub fn attach(&mut self, session: &str, wait: Duration) -> Result<Value> {
        self.connection
            .send(&json!({"type": "attach", "session": session}))?;
        self.wait_for("attach", wait, |message| {
            message["session"] == session
                && matches!(message["type"].as_str(), Some("snapshot" | "error"))
        })
    }

    pub fn close(&mut self, session: &str) -> Result<()> {
        self.connection
            .send(&json!({"type": "close", "session": session}))
    }

    /// The next message nothing else claimed, within `wait`; `None` when none came.
    pub fn next_message(&mut self, wait: Duration) -> Result<Option<Value>> {
        if let Some(message) = self.unclaimed.pop_front() {
            return Ok(Some(message));
        }
        match self.inbox.recv_timeout(wait) {
            Ok(message) => Ok(Some(message)),
            Err(RecvTimeoutError::Timeout) => Ok(None),
            Err(RecvTimeoutError::Disconnected) => bail!("the connection closed"),
        }
    }

    fn fresh_id(&mut self) -> String {
        self.next_id += 1;
        format!("gn-{}", self.next_id)
    }

    /// The first message `is_answer` accepts, within `wait`.
    fn wait_for(
        &mut self,
        what: &str,
        wait: Duration,
        is_answer: impl Fn(&Value) -> bool,
    ) -> Result<Value> {
        let deadline = Instant::now() + wait;
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            let message = match self.inbox.recv_timeout(left) {
                Ok(message) => message,
                Err(RecvTimeoutError::Timeout) => {
                    bail!("the host did not answer {what} within {wait:?}")
                }
                Err(RecvTimeoutError::Disconnected) => {
                    return Err(anyhow!("the connection closed"))
                        .with_context(|| format!("waiting for the answer to {what}"));
                }
            };
            if !is_answer(&message) {
                self.unclaimed.push_back(message);
                continue;
            }
            if message["type"] == "error" {
                bail!(
                    "the host refused {what}: {}",
                    message["message"].as_str().unwrap_or("no reason given")
                );
            }
            return Ok(message);
        }
    }
}

impl Drop for Client {
    /// Close in order: a send never waits for the peer, so dropping the connection as it is would
    /// cut off what was just sent (a `close`).
    fn drop(&mut self) {
        self.connection.finish();
    }
}

#[cfg(test)]
mod tests;
