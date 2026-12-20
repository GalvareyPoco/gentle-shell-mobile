use anyhow::{Context as _, Result, bail};
use gentle_shell_mobile_core::{Client, DEFAULT_PORT};
use std::process::ExitCode;
use std::time::{Duration, Instant};

const USAGE: &str = "\
Usage: gsm-probe <host> [--port <port>] [--open <folder>] [--watch <seconds>]

  <host>             The server's MagicDNS name or tailnet address.
  --port <port>      Its tailnet port (default 47471).
  --open <folder>    Start a session in that folder of the server's machine,
                     attach to it, watch it, then close it.
  --watch <seconds>  How long to watch the opened session (default 5).
";

const WAIT: Duration = Duration::from_secs(20);

struct Args {
    host: String,
    port: u16,
    open: Option<String>,
    watch: Duration,
}

fn parse(mut args: impl Iterator<Item = String>) -> Result<Args> {
    let mut host = None;
    let mut port = DEFAULT_PORT;
    let mut open = None;
    let mut watch = Duration::from_secs(5);
    while let Some(arg) = args.next() {
        let mut value = |name: &str| args.next().with_context(|| format!("{name} needs a value"));
        match arg.as_str() {
            "--port" => port = value("--port")?.parse().context("--port is not a port")?,
            "--open" => open = Some(value("--open")?),
            "--watch" => {
                let seconds: u64 = value("--watch")?
                    .parse()
                    .context("--watch is not a number of seconds")?;
                watch = Duration::from_secs(seconds);
            }
            flag if flag.starts_with('-') => bail!("unknown option {flag}"),
            _ if host.is_none() => host = Some(arg),
            _ => bail!("unexpected argument {arg}"),
        }
    }
    Ok(Args {
        host: host.context("no host given")?,
        port,
        open,
        watch,
    })
}

fn run(args: &Args) -> Result<()> {
    let mut client = Client::tailnet(&args.host, args.port)?;
    let hello = client.hello();
    let offers: Vec<&str> = hello
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(_, value)| **value == true)
        .map(|(name, _)| name.as_str())
        .collect();
    println!(
        "connected: protocol {}, os {}",
        hello["version"],
        hello["os"].as_str().unwrap_or("unknown")
    );
    println!("offers: {}", offers.join(", "));

    let sessions = client.list(WAIT)?;
    println!("sessions: {}", sessions.len());
    for session in &sessions {
        println!(
            "  {}  {}  {}",
            session.id,
            session.cwd.as_deref().unwrap_or("-"),
            session.title
        );
    }

    let Some(folder) = &args.open else {
        return Ok(());
    };
    let session = client.open(folder, WAIT)?;
    println!("opened: {session}");
    // Whatever happens next, the session this probe started is closed.
    let watched = watch(&mut client, &session, args.watch);
    client.close(&session)?;
    println!("closed: {session}");
    watched
}

fn watch(client: &mut Client, session: &str, time: Duration) -> Result<()> {
    let snapshot = client.attach(session, WAIT)?;
    println!(
        "snapshot: {} message(s), {} question(s)",
        snapshot["messages"].as_array().map_or(0, Vec::len),
        snapshot["questions"].as_array().map_or(0, Vec::len)
    );
    let until = Instant::now() + time;
    let mut seen = 0;
    loop {
        let left = until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            break;
        }
        let Some(message) = client.next_message(left)? else {
            break;
        };
        seen += 1;
        // Only what kind of message it is: a record may hold the conversation.
        let kind = message["type"].as_str().unwrap_or("?");
        match message["record"]["type"].as_str() {
            Some(record) => println!("  {kind}: {record}"),
            None => println!("  {kind}"),
        }
    }
    println!("watched: {seen} message(s) in {time:?}");
    Ok(())
}

fn main() -> ExitCode {
    let args = match parse(std::env::args().skip(1)) {
        Ok(args) => args,
        Err(error) => {
            eprintln!("gsm-probe: {error:#}\n\n{USAGE}");
            return ExitCode::from(2);
        }
    };
    match run(&args) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("gsm-probe: {error:#}");
            ExitCode::FAILURE
        }
    }
}
