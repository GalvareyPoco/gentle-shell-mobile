//! Asks Tailscale's resolver directly when iOS's system resolver can't see MagicDNS names (e.g.
//! inside an app loader).

use pi_rpc::remote::tailnet::is_tailnet;
use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher as _, Hasher as _};
use std::net::{
    IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, SocketAddrV4, ToSocketAddrs as _, UdpSocket,
};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant, SystemTime};

/// Tailscale's resolver, inside every tailnet.
const MAGIC_DNS: SocketAddrV4 = SocketAddrV4::new(Ipv4Addr::new(100, 100, 100, 100), 53);
const TIMEOUT: Duration = Duration::from_millis(1500);
const ATTEMPTS: usize = 2;
/// The largest datagram read; a longer one is cut and then refused.
const MAX_MESSAGE: usize = 1500;
/// The longest name on the wire (RFC 1035 3.1).
const MAX_NAME: usize = 255;
const MAX_LABEL: usize = 63;
/// The most compression pointers followed in one name.
const MAX_JUMPS: usize = 16;
const CLASS_IN: u16 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RecordType {
    A = 1,
    Aaaa = 28,
}

const CNAME: u16 = 5;

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum DnsError {
    InvalidName,
    /// The message ends before what it says it holds.
    Truncated,
    /// The message breaks the format (a bad label or pointer, a wrong address size).
    Malformed,
    WrongId,
    /// The message is a query, or not a standard answer.
    NotAResponse,
    /// The server cut the answer short (the TC flag).
    TruncatedFlag,
    WrongQuestion,
    /// The server failed with this response code (not NXDOMAIN).
    Failed(u8),
}

/// What to dial for `host`: an address as typed; else the system resolver's first tailnet address,
/// then MagicDNS's; else the name as typed, so `pi-rpc` reports what it always did.
pub(crate) fn dial_host(
    host: &str,
    mut system: impl FnMut(&str) -> Vec<IpAddr>,
    mut magic: impl FnMut(&str) -> Vec<IpAddr>,
) -> String {
    if host.parse::<IpAddr>().is_ok() {
        return host.to_owned();
    }
    let mut names = vec![host.to_owned()];
    if !host.ends_with('.') {
        names.push(format!("{host}."));
    }
    let found = names
        .iter()
        .find_map(|name| tailnet_only(system(name)).into_iter().next())
        .or_else(|| tailnet_only(magic(host)).into_iter().next());
    match found {
        Some(ip) => ip.to_string(),
        None => host.to_owned(),
    }
}

/// `message`, an error from dialing `target` on `port`, as it would read had `host` been dialed:
/// the app keeps naming the machine as typed.
pub(crate) fn name_in_error(message: &str, target: &str, host: &str, port: u16) -> String {
    if target == host {
        return message.to_owned();
    }
    message.replace(&format!("{target}:{port}"), &format!("{host}:{port}"))
}

/// What the system resolver gives for `name`; empty when it fails.
pub(crate) fn system_lookup(name: &str) -> Vec<IpAddr> {
    (name, 0)
        .to_socket_addrs()
        .map(|addresses| addresses.map(|address| address.ip()).collect())
        .unwrap_or_default()
}

pub(crate) fn magic_lookup(name: &str) -> Vec<IpAddr> {
    lookup_at(SocketAddr::V4(MAGIC_DNS), name, TIMEOUT, ATTEMPTS)
}

/// The A records `server` gives for `name` when one is a tailnet address, else its AAAA records.
pub(crate) fn lookup_at(
    server: SocketAddr,
    name: &str,
    timeout: Duration,
    attempts: usize,
) -> Vec<IpAddr> {
    let v4 = query(server, name, RecordType::A, timeout, attempts);
    if v4.iter().any(|ip| is_tailnet(unwrap_ip(*ip))) {
        return v4;
    }
    query(server, name, RecordType::Aaaa, timeout, attempts)
}

/// The `rtype` addresses `server` gives for `name`; empty when it gives none, fails, or never
/// answers.
fn query(
    server: SocketAddr,
    name: &str,
    rtype: RecordType,
    timeout: Duration,
    attempts: usize,
) -> Vec<IpAddr> {
    let local: SocketAddr = match server {
        SocketAddr::V4(_) => (Ipv4Addr::UNSPECIFIED, 0).into(),
        SocketAddr::V6(_) => (Ipv6Addr::UNSPECIFIED, 0).into(),
    };
    let Ok(socket) = UdpSocket::bind(local) else {
        return Vec::new();
    };
    // Connected: datagrams from anyone else are dropped by the system.
    if socket.connect(server).is_err() {
        return Vec::new();
    }
    for _ in 0..attempts {
        let id = random_id();
        let Ok(message) = encode_query(id, name, rtype) else {
            return Vec::new();
        };
        if socket.send(&message).is_err() {
            return Vec::new();
        }
        if let Some(answer) = await_answer(&socket, id, name, rtype, timeout) {
            return answer.unwrap_or_default();
        }
    }
    Vec::new()
}

/// The answer to query `id` within `timeout`, skipping datagrams that are not it; `None` when none
/// came.
fn await_answer(
    socket: &UdpSocket,
    id: u16,
    name: &str,
    rtype: RecordType,
    timeout: Duration,
) -> Option<Result<Vec<IpAddr>, DnsError>> {
    let deadline = Instant::now() + timeout;
    let mut buffer = [0; MAX_MESSAGE];
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() || socket.set_read_timeout(Some(left)).is_err() {
            return None;
        }
        let Ok(size) = socket.recv(&mut buffer) else {
            return None;
        };
        match decode_response(&buffer[..size], id, name, rtype) {
            // Stray or forged datagrams: keep waiting for the real one.
            Err(DnsError::WrongId | DnsError::WrongQuestion | DnsError::NotAResponse) => {}
            Err(DnsError::Truncated | DnsError::Malformed) => {}
            answer => return Some(answer),
        }
    }
}

/// A fresh query id, hard to guess from outside.
pub(crate) fn random_id() -> u16 {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let mut hasher = RandomState::new().build_hasher();
    hasher.write_u64(COUNTER.fetch_add(1, Ordering::Relaxed));
    if let Ok(now) = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH) {
        hasher.write_u128(now.as_nanos());
    }
    hasher.finish() as u16
}

/// `ip`, or the IPv4 address inside it when it is IPv4-mapped (`::ffff:a.b.c.d`) or NAT64
/// (`64:ff9b::/96`).
pub(crate) fn unwrap_ip(ip: IpAddr) -> IpAddr {
    let IpAddr::V6(v6) = ip else {
        return ip;
    };
    if let Some(v4) = v6.to_ipv4_mapped() {
        return IpAddr::V4(v4);
    }
    let segments = v6.segments();
    if segments[..6] == [0x64, 0xff9b, 0, 0, 0, 0] {
        let [.., a, b, c, d] = v6.octets();
        return IpAddr::V4(Ipv4Addr::new(a, b, c, d));
    }
    ip
}

pub(crate) fn tailnet_only(ips: impl IntoIterator<Item = IpAddr>) -> Vec<IpAddr> {
    ips.into_iter()
        .map(unwrap_ip)
        .filter(|ip| is_tailnet(*ip))
        .collect()
}

type Labels = Vec<Vec<u8>>;

fn labels_of(name: &str) -> Result<Labels, DnsError> {
    let name = name.strip_suffix('.').unwrap_or(name);
    if name.is_empty() || !name.is_ascii() {
        return Err(DnsError::InvalidName);
    }
    let labels: Labels = name
        .split('.')
        .map(|label| label.to_ascii_lowercase().into_bytes())
        .collect();
    let wire = labels.iter().map(|label| label.len() + 1).sum::<usize>() + 1;
    if wire > MAX_NAME
        || labels
            .iter()
            .any(|label| label.is_empty() || label.len() > MAX_LABEL)
    {
        return Err(DnsError::InvalidName);
    }
    Ok(labels)
}

pub(crate) fn encode_query(id: u16, name: &str, rtype: RecordType) -> Result<Vec<u8>, DnsError> {
    labels_of(name)?;
    let name = name.strip_suffix('.').unwrap_or(name);
    let mut out = Vec::with_capacity(18 + name.len());
    out.extend_from_slice(&id.to_be_bytes());
    // Recursion desired; one question.
    out.extend_from_slice(&[0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0]);
    for label in name.split('.') {
        out.push(label.len() as u8);
        out.extend_from_slice(label.as_bytes());
    }
    out.push(0);
    out.extend_from_slice(&(rtype as u16).to_be_bytes());
    out.extend_from_slice(&CLASS_IN.to_be_bytes());
    Ok(out)
}

struct Reader<'a> {
    message: &'a [u8],
}

impl Reader<'_> {
    fn bytes(&self, at: usize, len: usize) -> Result<&[u8], DnsError> {
        at.checked_add(len)
            .and_then(|end| self.message.get(at..end))
            .ok_or(DnsError::Truncated)
    }

    fn u16(&self, at: usize) -> Result<u16, DnsError> {
        let bytes = self.bytes(at, 2)?;
        Ok(u16::from_be_bytes([bytes[0], bytes[1]]))
    }

    /// The name at `at`, following compression pointers, and where what follows it starts.
    fn name(&self, mut at: usize) -> Result<(Labels, usize), DnsError> {
        let mut labels = Labels::new();
        let mut wire = 1;
        let mut after = None;
        let mut jumps = 0;
        // Each pointer must go before everything read so far: that alone rules out loops; the jump
        // count bounds the work besides.
        let mut limit = at;
        loop {
            let length = self.bytes(at, 1)?[0];
            match length & 0xc0 {
                0x00 if length == 0 => {
                    return Ok((labels, after.unwrap_or(at + 1)));
                }
                0x00 => {
                    let length = usize::from(length);
                    wire += length + 1;
                    if wire > MAX_NAME {
                        return Err(DnsError::Malformed);
                    }
                    labels.push(self.bytes(at + 1, length)?.to_ascii_lowercase());
                    at += 1 + length;
                }
                0xc0 => {
                    let target = usize::from(self.u16(at)? & 0x3fff);
                    jumps += 1;
                    if jumps > MAX_JUMPS || target >= limit {
                        return Err(DnsError::Malformed);
                    }
                    after.get_or_insert(at + 2);
                    limit = target;
                    at = target;
                }
                _ => return Err(DnsError::Malformed),
            }
        }
    }
}

struct Answer {
    owner: Labels,
    rtype: u16,
    data: Vec<u8>,
    alias: Option<Labels>,
}

/// The `rtype` addresses in `message`, the answer to query `id` for `name`, following CNAMEs.
pub(crate) fn decode_response(
    message: &[u8],
    id: u16,
    name: &str,
    rtype: RecordType,
) -> Result<Vec<IpAddr>, DnsError> {
    let reader = Reader { message };
    let header = reader.bytes(0, 12)?;
    if u16::from_be_bytes([header[0], header[1]]) != id {
        return Err(DnsError::WrongId);
    }
    let flags = u16::from_be_bytes([header[2], header[3]]);
    let (response, opcode, truncated, rcode) = (
        flags & 0x8000 != 0,
        (flags >> 11) & 0xf,
        flags & 0x0200 != 0,
        (flags & 0xf) as u8,
    );
    if !response || opcode != 0 {
        return Err(DnsError::NotAResponse);
    }
    if truncated {
        return Err(DnsError::TruncatedFlag);
    }
    if reader.u16(4)? != 1 {
        return Err(DnsError::WrongQuestion);
    }
    let asked = labels_of(name).map_err(|_| DnsError::WrongQuestion)?;
    let (question, at) = reader.name(12)?;
    if question != asked || reader.u16(at)? != rtype as u16 || reader.u16(at + 2)? != CLASS_IN {
        return Err(DnsError::WrongQuestion);
    }
    match rcode {
        0 => {}
        3 => return Ok(Vec::new()),
        code => return Err(DnsError::Failed(code)),
    }
    let mut at = at + 4;
    let mut answers = Vec::new();
    for _ in 0..reader.u16(6)? {
        let (owner, fixed) = reader.name(at)?;
        let (kind, class) = (reader.u16(fixed)?, reader.u16(fixed + 2)?);
        let length = usize::from(reader.u16(fixed + 8)?);
        let data_at = fixed + 10;
        let data = reader.bytes(data_at, length)?.to_vec();
        at = data_at + length;
        if class != CLASS_IN {
            continue;
        }
        let alias = match kind {
            CNAME => {
                let (target, end) = reader.name(data_at)?;
                if end != at {
                    return Err(DnsError::Malformed);
                }
                Some(target)
            }
            1 if length != 4 => return Err(DnsError::Malformed),
            28 if length != 16 => return Err(DnsError::Malformed),
            _ => None,
        };
        answers.push(Answer {
            owner,
            rtype: kind,
            data,
            alias,
        });
    }
    // The name and every alias it leads to; each round adds one or stops.
    let mut names = vec![asked];
    for _ in 0..answers.len() {
        let next = answers.iter().find_map(|answer| {
            answer
                .alias
                .as_ref()
                .filter(|target| names.contains(&answer.owner) && !names.contains(target))
        });
        match next {
            Some(target) => names.push(target.clone()),
            None => break,
        }
    }
    Ok(answers
        .iter()
        .filter(|answer| answer.rtype == rtype as u16 && names.contains(&answer.owner))
        .filter_map(|answer| match rtype {
            RecordType::A => <[u8; 4]>::try_from(answer.data.as_slice())
                .ok()
                .map(IpAddr::from),
            RecordType::Aaaa => <[u8; 16]>::try_from(answer.data.as_slice())
                .ok()
                .map(IpAddr::from),
        })
        .collect())
}

#[cfg(test)]
mod tests;
