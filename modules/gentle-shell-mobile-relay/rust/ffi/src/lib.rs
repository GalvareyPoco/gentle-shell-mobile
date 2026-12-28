use anyhow::Result;
use pi_rpc::remote::{Connection, tailnet};
use serde_json::Value;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::{Arc, Mutex};

type Dial = Box<dyn FnOnce(&dyn Fn(&str)) -> Result<(Connection, Value)> + Send>;

mod magicdns;
mod paired;

pub use paired::*;

uniffi::setup_scaffolding!();

const CLOSED_HERE: &str = "closed";
const CLOSED_THERE: &str = "the host closed the connection";
const LISTENER_FAILED: &str = "the app's listener failed";

#[uniffi::export(callback_interface)]
pub trait RelayListener: Send + Sync {
    fn on_connected(&self, hello_json: String);
    fn on_message(&self, message_json: String);
    fn on_closed(&self, reason: String);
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
    ClosedHere,
    Cancelled,
    Ended,
}

#[derive(uniffi::Object)]
pub struct RelayConnection {
    state: Arc<Mutex<State>>,
    listener: Arc<dyn RelayListener>,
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

    pub fn close(&self) {
        let mut state = self.state.lock().unwrap();
        match std::mem::replace(&mut *state, State::ClosedHere) {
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
            let mut state = self.state.lock().unwrap();
            if matches!(*state, State::Cancelled) {
                *state = State::ClosedHere;
            }
        }
    }
}

impl Drop for RelayConnection {
    fn drop(&mut self) {
        self.close();
    }
}

#[uniffi::export]
pub fn connect_tailnet(
    host: String,
    port: u16,
    listener: Box<dyn RelayListener>,
) -> Arc<RelayConnection> {
    connect_with(move || dial_tailnet(&host, port), listener)
}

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

#[uniffi::export]
pub fn default_tailnet_port() -> u16 {
    tailnet::DEFAULT_PORT
}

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
        *state = State::Open(connection);
    }
    let forwarded = catch_unwind(AssertUnwindSafe(|| {
        listener.on_connected(hello.to_string());
        while let Ok(message) = incoming.recv_blocking() {
            if matches!(*state.lock().unwrap(), State::ClosedHere) {
                break;
            }
            listener.on_message(message.to_string());
        }
    }));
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
