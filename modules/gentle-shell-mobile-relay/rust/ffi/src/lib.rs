//! The relay connection exported to the app with UniFFI: Rust owns dialing, framing and keepalive;
//! TypeScript owns the protocol.

use anyhow::Result;
use pi_rpc::remote::{Connection, tailnet};
use serde_json::Value;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::{Arc, Mutex};

/// A dial: makes the connection and returns the server's `hello`; `show` hands a pairing code to
/// the app.
type Dial = Box<dyn FnOnce(&dyn Fn(&str)) -> Result<(Connection, Value)> + Send>;

mod magicdns;
mod paired;

pub use paired::*;

uniffi::setup_scaffolding!();

/// What `on_closed` says after [`RelayConnection::close`].
const CLOSED_HERE: &str = "closed";
/// What `on_closed` says when the connection ends without a `close`: the host left, or the link
/// failed.
const CLOSED_THERE: &str = "the host closed the connection";
/// What `on_closed` says when the listener itself failed while it was told of the connection or of
/// a message: the connection ends with it.
const LISTENER_FAILED: &str = "the app's listener failed";

#[uniffi::export(callback_interface)]
pub trait RelayListener: Send + Sync {
    fn on_connected(&self, hello_json: String);
    fn on_message(&self, message_json: String);
    /// The connection ended, or never started; called exactly once, last.
    fn on_closed(&self, reason: String);
    /// Pairing only: the code this device shows while the host's owner confirms it.
    fn on_pairing_code(&self, code: String);
}

#[derive(Debug, PartialEq, Eq, thiserror::Error, uniffi::Error)]
pub enum RelayError {
    #[error("not a JSON object: {reason}")]
    InvalidMessage { reason: String },
    #[error("the connection is not up yet")]
    NotConnected,
    #[error("the connection is closed")]
    Closed,
}

enum State {
    Dialing,
    Open(Connection),
    /// `close` was called; the connection, if it came up, is finishing.
    ClosedHere,
    /// `close` was called while dialing, and `on_closed` already said so.
    Cancelled,
    /// The dial failed or the connection ended without a `close`.
    Ended,
}

#[derive(uniffi::Object)]
pub struct RelayConnection {
    state: Arc<Mutex<State>>,
    listener: Arc<dyn RelayListener>,
    /// Held while the app hears a pairing code or a cancellation, so a code never comes after
    /// `on_closed`.
    delivery: Arc<Mutex<()>>,
}

#[uniffi::export]
impl RelayConnection {
    pub fn send(&self, message_json: String) -> Result<(), RelayError> {
        let message: Value =
            serde_json::from_str(&message_json).map_err(|error| RelayError::InvalidMessage {
                reason: error.to_string(),
            })?;
        if !message.is_object() {
            return Err(RelayError::InvalidMessage {
                reason: "the message is not an object".into(),
            });
        }
        match &*self.state.lock().unwrap() {
            State::Dialing => Err(RelayError::NotConnected),
            State::Open(connection) => connection.send(&message).map_err(|_| RelayError::Closed),
            State::ClosedHere | State::Cancelled | State::Ended => Err(RelayError::Closed),
        }
    }

    /// Close in order: what was sent goes out first, then the connection closes and `on_closed`
    /// follows.
    pub fn close(&self) {
        let mut state = self.state.lock().unwrap();
        match std::mem::replace(&mut *state, State::ClosedHere) {
            // Finishing keeps going after the connection is dropped.
            State::Open(connection) => connection.finish(),
            State::Dialing => {
                *state = State::Cancelled;
                drop(state);
                self.report_cancelled();
            }
            State::ClosedHere => {}
            State::Cancelled => *state = State::Cancelled,
            State::Ended => *state = State::Ended,
        }
    }
}

impl RelayConnection {
    /// Tell the app the dial it cancelled is over, from a thread of ours: the dial itself may block
    /// until `pi-rpc`'s bounds end it.
    fn report_cancelled(&self) {
        let (listener, delivery) = (self.listener.clone(), self.delivery.clone());
        let report = move || {
            let _delivering = delivery.lock().unwrap_or_else(|e| e.into_inner());
            listener.on_closed(CLOSED_HERE.into());
        };
        if std::thread::Builder::new()
            .name("relay-cancel".into())
            .spawn(report)
            .is_err()
        {
            // No thread left: let the dial report it when it ends.
            let mut state = self.state.lock().unwrap();
            if matches!(*state, State::Cancelled) {
                *state = State::ClosedHere;
            }
        }
    }
}

impl Drop for RelayConnection {
    /// An app that lets go of the connection without closing it must not leave it open: the bridge
    /// thread keeps the state alive on its own.
    fn drop(&mut self) {
        self.close();
    }
}

/// Connect to the server at `host` (a MagicDNS name or a tailnet address) on `port` over Tailscale.
#[uniffi::export]
pub fn connect_tailnet(
    host: String,
    port: u16,
    listener: Box<dyn RelayListener>,
) -> Arc<RelayConnection> {
    connect_with(move || dial_tailnet(&host, port), listener)
}

/// Dial `host` on `port` through `pi-rpc`, finding a name's tailnet address first, asking MagicDNS
/// directly when the system cannot (see [`magicdns`]).
fn dial_tailnet(host: &str, port: u16) -> Result<(Connection, Value)> {
    let target = magicdns::dial_host(host, magicdns::system_lookup, magicdns::magic_lookup);
    tailnet::connect(&target, port).map_err(|error| {
        if target == host {
            error
        } else {
            anyhow::anyhow!(magicdns::name_in_error(
                &format!("{error:#}"),
                &target,
                host,
                port
            ))
        }
    })
}

/// The port a server listens on in the tailnet unless told another.
#[uniffi::export]
pub fn default_tailnet_port() -> u16 {
    tailnet::DEFAULT_PORT
}

/// [`connect_tailnet`] with the dial given: `dial` makes the connection and returns the server's
/// `hello`.
fn connect_with(
    dial: impl FnOnce() -> Result<(Connection, Value)> + Send + 'static,
    listener: Box<dyn RelayListener>,
) -> Arc<RelayConnection> {
    connect_showing(Box::new(move |_| dial()), listener)
}

fn connect_showing(dial: Dial, listener: Box<dyn RelayListener>) -> Arc<RelayConnection> {
    let listener: Arc<dyn RelayListener> = Arc::from(listener);
    let connection = Arc::new(RelayConnection {
        state: Arc::new(Mutex::new(State::Dialing)),
        listener: listener.clone(),
        delivery: Arc::new(Mutex::new(())),
    });
    let started = {
        let (state, delivery) = (connection.state.clone(), connection.delivery.clone());
        std::thread::Builder::new()
            .name("relay-bridge".into())
            .spawn(move || run(dial, &state, &delivery, &*listener))
    };
    if let Err(error) = started {
        // No thread to dial on: the connection never starts.
        *connection.state.lock().unwrap() = State::Ended;
        connection
            .listener
            .on_closed(format!("could not start the connection: {error}"));
    }
    connection
}

fn run(dial: Dial, state: &Mutex<State>, delivery: &Mutex<()>, listener: &dyn RelayListener) {
    let show = |code: &str| {
        let _delivering = delivery.lock().unwrap_or_else(|e| e.into_inner());
        if matches!(*state.lock().unwrap(), State::Dialing) {
            // A listener that fails here does not stop the pairing.
            let _ = catch_unwind(AssertUnwindSafe(|| {
                listener.on_pairing_code(code.to_owned());
            }));
        }
    };
    let (connection, hello) = match dial(&show) {
        Ok(dialed) => dialed,
        Err(error) => {
            let mut state = state.lock().unwrap();
            let reason = match *state {
                State::Cancelled => return,
                State::ClosedHere => CLOSED_HERE.to_owned(),
                _ => {
                    *state = State::Ended;
                    format!("{error:#}")
                }
            };
            drop(state);
            listener.on_closed(reason);
            return;
        }
    };
    let incoming = connection.incoming();
    {
        let mut state = state.lock().unwrap();
        match *state {
            State::Cancelled => {
                drop(state);
                connection.finish();
                return;
            }
            State::ClosedHere => {
                drop(state);
                connection.finish();
                listener.on_closed(CLOSED_HERE.into());
                return;
            }
            _ => {}
        }
        // Up before the app hears it, so it may send from `on_connected`.
        *state = State::Open(connection);
    }
    // A listener that fails (an app handler that throws) unwinds through here: caught, so the
    // connection still ends and is still reported.
    let forwarded = catch_unwind(AssertUnwindSafe(|| {
        listener.on_connected(hello.to_string());
        while let Ok(message) = incoming.recv_blocking() {
            // After `close` nothing more is delivered.
            if matches!(*state.lock().unwrap(), State::ClosedHere) {
                break;
            }
            listener.on_message(message.to_string());
        }
    }));
    // No lock is held while the listener runs, so a failure leaves it sound.
    let mut state = state.lock().unwrap();
    let reason = match (&*state, forwarded) {
        (State::ClosedHere, _) => CLOSED_HERE,
        (_, outcome) => {
            *state = State::Ended;
            if outcome.is_ok() {
                CLOSED_THERE
            } else {
                LISTENER_FAILED
            }
        }
    };
    drop(state);
    listener.on_closed(reason.into());
}

#[cfg(test)]
mod tests;
