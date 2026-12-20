use super::*;
use std::cell::RefCell;
use std::net::{Ipv4Addr, Ipv6Addr, UdpSocket};

const NAME: &str = "mac.tail1.ts.net";
const ID: u16 = 0xbeef;

fn ip(text: &str) -> IpAddr {
    text.parse().unwrap()
}

/// `name` in wire form, uncompressed.
fn wire_name(name: &str) -> Vec<u8> {
    let mut out = Vec::new();
    for label in name.split('.').filter(|label| !label.is_empty()) {
        out.push(label.len() as u8);
        out.extend_from_slice(label.as_bytes());
    }
    out.push(0);
    out
}

/// A response header and its question (`NAME`, at offset 12), with `flags` and `answers` as the
/// answer count.
fn response(id: u16, flags: u16, qtype: u16, answers: u16) -> Vec<u8> {
    let mut out = Vec::new();
    out.extend_from_slice(&id.to_be_bytes());
    out.extend_from_slice(&flags.to_be_bytes());
    out.extend_from_slice(&1u16.to_be_bytes());
    out.extend_from_slice(&answers.to_be_bytes());
    out.extend_from_slice(&[0, 0, 0, 0]);
    out.extend_from_slice(&wire_name(NAME));
    out.extend_from_slice(&qtype.to_be_bytes());
    out.extend_from_slice(&1u16.to_be_bytes());
    out
}

/// A standard answer's flags: response, recursion desired and available.
const OK: u16 = 0x8180;

/// One answer record: `owner` (already in wire form), `rtype`, class IN.
fn record(owner: &[u8], rtype: u16, data: &[u8]) -> Vec<u8> {
    let mut out = owner.to_vec();
    out.extend_from_slice(&rtype.to_be_bytes());
    out.extend_from_slice(&1u16.to_be_bytes());
    out.extend_from_slice(&60u32.to_be_bytes());
    out.extend_from_slice(&(data.len() as u16).to_be_bytes());
    out.extend_from_slice(data);
    out
}

/// A pointer to the question's name.
const TO_QUESTION: [u8; 2] = [0xc0, 12];

fn answered_a(octets: [u8; 4]) -> Vec<u8> {
    let mut message = response(ID, OK, 1, 1);
    message.extend(record(&TO_QUESTION, 1, &octets));
    message
}

#[test]
fn a_query_is_laid_out_as_rfc_1035_says() {
    let query = encode_query(ID, NAME, RecordType::A).unwrap();
    let mut expected = vec![0xbe, 0xef, 0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0];
    expected.extend(wire_name(NAME));
    expected.extend([0, 1, 0, 1]);
    assert_eq!(query, expected);
    let aaaa = encode_query(7, "mac", RecordType::Aaaa).unwrap();
    assert_eq!(&aaaa[..2], &[0, 7]);
    assert_eq!(&aaaa[12..], &[3, b'm', b'a', b'c', 0, 0, 28, 0, 1]);
}

#[test]
fn a_trailing_dot_is_the_same_query() {
    assert_eq!(
        encode_query(ID, "mac.tail1.ts.net.", RecordType::A),
        encode_query(ID, NAME, RecordType::A)
    );
}

#[test]
fn names_dns_cannot_carry_are_refused() {
    let long_label = "a".repeat(64);
    let long_name = vec!["a".repeat(63); 5].join(".");
    for name in ["", ".", "a..b", &long_label, &long_name, "máquina"] {
        assert_eq!(
            encode_query(ID, name, RecordType::A),
            Err(DnsError::InvalidName),
            "{name:?}"
        );
    }
    let longest_label = "a".repeat(63);
    assert!(encode_query(ID, &longest_label, RecordType::A).is_ok());
}

#[test]
fn an_a_answer_through_a_compression_pointer_is_read() {
    let message = answered_a([100, 101, 102, 103]);
    assert_eq!(
        decode_response(&message, ID, NAME, RecordType::A),
        Ok(vec![ip("100.101.102.103")])
    );
}

#[test]
fn the_question_is_matched_without_regard_to_case_or_a_trailing_dot() {
    let message = answered_a([100, 64, 0, 1]);
    assert_eq!(
        decode_response(&message, ID, "MAC.Tail1.TS.net.", RecordType::A),
        Ok(vec![ip("100.64.0.1")])
    );
}

#[test]
fn an_aaaa_answer_is_read() {
    let mut message = response(ID, OK, 28, 1);
    let address: Ipv6Addr = "fd7a:115c:a1e0::1".parse().unwrap();
    message.extend(record(&TO_QUESTION, 28, &address.octets()));
    assert_eq!(
        decode_response(&message, ID, NAME, RecordType::Aaaa),
        Ok(vec![IpAddr::V6(address)])
    );
}

#[test]
fn a_cname_is_followed_to_its_a_record() {
    let mut message = response(ID, OK, 1, 2);
    // "real" then a pointer to "tail1.ts.net" in the question (offset 16).
    let mut target = vec![4];
    target.extend_from_slice(b"real");
    target.extend([0xc0, 16]);
    let cname_at = message.len() + 2 + 10;
    message.extend(record(&TO_QUESTION, 5, &target));
    message.extend(record(&[0xc0, cname_at as u8], 1, &[100, 64, 0, 7]));
    assert_eq!(
        decode_response(&message, ID, NAME, RecordType::A),
        Ok(vec![ip("100.64.0.7")])
    );
}

#[test]
fn records_for_other_names_or_types_are_ignored() {
    let mut message = response(ID, OK, 1, 3);
    message.extend(record(&wire_name("other.ts.net"), 1, &[100, 64, 0, 9]));
    message.extend(record(&TO_QUESTION, 16, b"\x03txt"));
    message.extend(record(&TO_QUESTION, 1, &[100, 64, 0, 2]));
    assert_eq!(
        decode_response(&message, ID, NAME, RecordType::A),
        Ok(vec![ip("100.64.0.2")])
    );
}

#[test]
fn a_pointer_to_itself_is_refused() {
    let mut message = response(ID, OK, 1, 1);
    let here = message.len() as u8;
    message.extend(record(&[0xc0, here], 1, &[100, 64, 0, 1]));
    assert_eq!(
        decode_response(&message, ID, NAME, RecordType::A),
        Err(DnsError::Malformed)
    );
}

#[test]
fn pointers_that_loop_through_each_other_are_refused() {
    let mut message = response(ID, OK, 1, 1);
    let owner_at = message.len();
    let data_at = owner_at + 2 + 10;
    // The CNAME's target points at its owner, which points at the target.
    message.extend(record(&[0xc0, data_at as u8], 5, &[0xc0, owner_at as u8]));
    assert_eq!(
        decode_response(&message, ID, NAME, RecordType::A),
        Err(DnsError::Malformed)
    );
}

#[test]
fn a_label_then_a_pointer_back_to_it_is_refused() {
    let mut message = response(ID, OK, 1, 1);
    let here = message.len() as u8;
    message.extend(record(&[1, b'a', 0xc0, here], 1, &[100, 64, 0, 1]));
    assert_eq!(
        decode_response(&message, ID, NAME, RecordType::A),
        Err(DnsError::Malformed)
    );
}

#[test]
fn cnames_that_alias_each_other_end_with_no_address() {
    let mut message = response(ID, OK, 1, 2);
    let mut other = vec![5];
    other.extend_from_slice(b"other");
    other.extend(TO_QUESTION);
    let other_at = message.len() + 2 + 10;
    message.extend(record(&TO_QUESTION, 5, &other));
    message.extend(record(&[0xc0, other_at as u8], 5, &TO_QUESTION));
    assert_eq!(
        decode_response(&message, ID, NAME, RecordType::A),
        Ok(vec![])
    );
}

#[test]
fn reserved_label_kinds_are_refused() {
    let mut message = response(ID, OK, 1, 1);
    message.extend(record(&[0x40, 0], 1, &[100, 64, 0, 1]));
    assert_eq!(
        decode_response(&message, ID, NAME, RecordType::A),
        Err(DnsError::Malformed)
    );
}

#[test]
fn a_short_message_is_truncated() {
    let message = answered_a([100, 64, 0, 1]);
    for cut in [0, 5, 11, 20, message.len() - 1] {
        assert_eq!(
            decode_response(&message[..cut], ID, NAME, RecordType::A),
            Err(DnsError::Truncated),
            "cut at {cut}"
        );
    }
}

#[test]
fn an_address_of_the_wrong_size_is_refused() {
    let mut message = response(ID, OK, 1, 1);
    message.extend(record(&TO_QUESTION, 1, &[100, 64, 0, 1, 0]));
    assert_eq!(
        decode_response(&message, ID, NAME, RecordType::A),
        Err(DnsError::Malformed)
    );
}

#[test]
fn another_queries_answer_is_refused() {
    let message = answered_a([100, 64, 0, 1]);
    assert_eq!(
        decode_response(&message, ID ^ 1, NAME, RecordType::A),
        Err(DnsError::WrongId)
    );
}

#[test]
fn a_query_is_not_an_answer() {
    let mut message = answered_a([100, 64, 0, 1]);
    message[2] &= 0x7f;
    assert_eq!(
        decode_response(&message, ID, NAME, RecordType::A),
        Err(DnsError::NotAResponse)
    );
}

#[test]
fn a_truncated_answer_is_refused() {
    let mut message = answered_a([100, 64, 0, 1]);
    message[2] |= 0x02;
    assert_eq!(
        decode_response(&message, ID, NAME, RecordType::A),
        Err(DnsError::TruncatedFlag)
    );
}

#[test]
fn an_answer_to_another_question_is_refused() {
    let message = answered_a([100, 64, 0, 1]);
    for (name, rtype) in [
        ("other.tail1.ts.net", RecordType::A),
        (NAME, RecordType::Aaaa),
    ] {
        assert_eq!(
            decode_response(&message, ID, name, rtype),
            Err(DnsError::WrongQuestion),
            "{name} {rtype:?}"
        );
    }
    let mut no_question = message.clone();
    no_question[5] = 0;
    assert_eq!(
        decode_response(&no_question, ID, NAME, RecordType::A),
        Err(DnsError::WrongQuestion)
    );
}

#[test]
fn nxdomain_is_no_addresses() {
    let message = response(ID, 0x8183, 1, 0);
    assert_eq!(
        decode_response(&message, ID, NAME, RecordType::A),
        Ok(vec![])
    );
}

#[test]
fn a_server_failure_is_an_error() {
    let message = response(ID, 0x8182, 1, 0);
    assert_eq!(
        decode_response(&message, ID, NAME, RecordType::A),
        Err(DnsError::Failed(2))
    );
}

#[test]
fn ipv4_mapped_and_nat64_addresses_unwrap_to_ipv4() {
    assert_eq!(unwrap_ip(ip("::ffff:100.64.0.1")), ip("100.64.0.1"));
    assert_eq!(unwrap_ip(ip("64:ff9b::6440:1")), ip("100.64.0.1"));
    for same in [
        "fd7a:115c:a1e0::1",
        "100.64.0.1",
        "64:ff9b:1::6440:1",
        "::1",
    ] {
        assert_eq!(unwrap_ip(ip(same)), ip(same), "{same}");
    }
}

#[test]
fn only_tailnet_addresses_are_kept() {
    let kept = tailnet_only([
        ip("10.0.0.5"),
        ip("100.64.0.1"),
        ip("100.128.0.1"),
        ip("::ffff:100.64.1.1"),
        ip("64:ff9b::a00:5"),
        ip("fd7a:115c:a1e0::7"),
        ip("fd7a:115c:a1e1::7"),
        ip("64:ff9b::6440:2"),
    ]);
    assert_eq!(
        kept,
        vec![
            ip("100.64.0.1"),
            ip("100.64.1.1"),
            ip("fd7a:115c:a1e0::7"),
            ip("100.64.0.2"),
        ]
    );
}

/// Who was asked what, in order.
type Asked = RefCell<Vec<String>>;

fn resolve_with(host: &str, system: &[(&str, &[&str])], magic: &[&str]) -> (String, Vec<String>) {
    let asked = Asked::default();
    let target = dial_host(
        host,
        |name| {
            asked.borrow_mut().push(format!("system {name}"));
            system
                .iter()
                .find(|(asked_for, _)| *asked_for == name)
                .map(|(_, ips)| ips.iter().map(|text| ip(text)).collect())
                .unwrap_or_default()
        },
        |name| {
            asked.borrow_mut().push(format!("magic {name}"));
            magic.iter().map(|text| ip(text)).collect()
        },
    );
    (target, asked.into_inner())
}

#[test]
fn an_address_is_dialed_as_typed_without_asking_anyone() {
    for host in ["100.64.0.1", "fd7a:115c:a1e0::1", "10.0.0.1"] {
        assert_eq!(
            resolve_with(host, &[], &["100.64.0.9"]),
            (host.into(), vec![])
        );
    }
}

#[test]
fn the_system_resolver_comes_first() {
    let (target, asked) = resolve_with(NAME, &[(NAME, &["::ffff:100.64.0.3"])], &["100.64.0.9"]);
    assert_eq!(target, "100.64.0.3");
    assert_eq!(asked, vec![format!("system {NAME}")]);
}

#[test]
fn the_absolute_name_is_tried_with_the_system_next() {
    let absolute = format!("{NAME}.");
    let (target, asked) = resolve_with(
        NAME,
        &[(NAME, &["10.0.0.4"]), (&absolute, &["fd7a:115c:a1e0::3"])],
        &["100.64.0.9"],
    );
    assert_eq!(target, "fd7a:115c:a1e0::3");
    assert_eq!(
        asked,
        vec![format!("system {NAME}"), format!("system {absolute}")]
    );
}

#[test]
fn magicdns_is_asked_when_the_system_has_no_tailnet_address() {
    let absolute = format!("{NAME}.");
    let (target, asked) = resolve_with(NAME, &[(NAME, &["10.0.0.4"])], &["10.1.1.1", "100.64.0.9"]);
    assert_eq!(target, "100.64.0.9");
    assert_eq!(
        asked,
        vec![
            format!("system {NAME}"),
            format!("system {absolute}"),
            format!("magic {NAME}")
        ]
    );
}

#[test]
fn a_name_typed_absolute_is_asked_once() {
    let absolute = format!("{NAME}.");
    let (target, asked) = resolve_with(&absolute, &[], &["100.64.0.9"]);
    assert_eq!(target, "100.64.0.9");
    assert_eq!(
        asked,
        vec![format!("system {absolute}"), format!("magic {absolute}")]
    );
}

#[test]
fn with_no_tailnet_address_the_name_goes_to_pi_rpc_as_typed() {
    let (target, asked) = resolve_with("mac", &[("mac", &["10.0.0.4"])], &["10.0.0.5"]);
    assert_eq!(target, "mac");
    assert_eq!(asked, vec!["system mac", "system mac.", "magic mac"]);
}

#[test]
fn errors_about_the_dialed_address_name_the_host() {
    assert_eq!(
        name_in_error(
            "could not reach 100.64.0.3:47471 on the tailnet: refused",
            "100.64.0.3",
            "mac",
            47471
        ),
        "could not reach mac:47471 on the tailnet: refused"
    );
    assert_eq!(
        name_in_error("could not reach mac:1 on the tailnet", "mac", "mac", 1),
        "could not reach mac:1 on the tailnet"
    );
}

/// A loopback stand-in for 100.100.100.100: answers each query with what `reply` makes of it (none,
/// one or several datagrams), recording the asked types.
fn fake_resolver(
    reply: impl Fn(&[u8]) -> Vec<Vec<u8>> + Send + 'static,
) -> (SocketAddr, std::sync::mpsc::Receiver<u16>) {
    let socket = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let address = socket.local_addr().unwrap();
    let (types, heard) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut buffer = [0; 512];
        while let Ok((size, from)) = socket.recv_from(&mut buffer) {
            let query = &buffer[..size];
            let _ = types.send(u16::from_be_bytes([query[size - 4], query[size - 3]]));
            for datagram in reply(query) {
                let _ = socket.send_to(&datagram, from);
            }
        }
    });
    (address, heard)
}

/// The answer to `query` (for `NAME`) with `records` after its question.
fn answer_to(query: &[u8], records: &[Vec<u8>]) -> Vec<u8> {
    let mut out = query.to_vec();
    out[2] = 0x81;
    out[3] = 0x80;
    out[7] = records.len() as u8;
    for record in records {
        out.extend_from_slice(record);
    }
    out
}

const SHORT: Duration = Duration::from_millis(200);

#[test]
fn magicdns_asks_for_a_then_aaaa_and_skips_stray_datagrams() {
    let (server, heard) = fake_resolver(|query| {
        let qtype = u16::from_be_bytes([query[query.len() - 4], query[query.len() - 3]]);
        let mut stray = answer_to(query, &[record(&TO_QUESTION, 28, &[0; 16])]);
        stray[0] ^= 0xff;
        let real = if qtype == 1 {
            answer_to(query, &[])
        } else {
            let address: Ipv6Addr = "fd7a:115c:a1e0::5".parse().unwrap();
            answer_to(query, &[record(&TO_QUESTION, 28, &address.octets())])
        };
        vec![b"junk".to_vec(), stray, real]
    });
    assert_eq!(
        lookup_at(server, NAME, SHORT, 2),
        vec![ip("fd7a:115c:a1e0::5")]
    );
    assert_eq!(heard.try_iter().collect::<Vec<_>>(), vec![1, 28]);
}

#[test]
fn magicdns_stops_at_a_tailnet_a_record() {
    let (server, heard) = fake_resolver(|query| {
        vec![answer_to(
            query,
            &[
                record(&TO_QUESTION, 1, &[10, 0, 0, 1]),
                record(&TO_QUESTION, 1, &[100, 64, 0, 8]),
            ],
        )]
    });
    assert_eq!(
        lookup_at(server, NAME, SHORT, 2),
        vec![ip("10.0.0.1"), ip("100.64.0.8")]
    );
    assert_eq!(heard.try_iter().collect::<Vec<_>>(), vec![1]);
}

#[test]
fn a_silent_resolver_is_retried_once_per_type_then_given_up() {
    let (server, heard) = fake_resolver(|_| vec![]);
    let started = std::time::Instant::now();
    assert_eq!(lookup_at(server, NAME, SHORT, 2), Vec::<IpAddr>::new());
    let took = started.elapsed();
    assert!(
        took >= SHORT * 4 && took < SHORT * 4 + Duration::from_secs(2),
        "{took:?}"
    );
    assert_eq!(heard.try_iter().collect::<Vec<_>>(), vec![1, 1, 28, 28]);
}

#[test]
fn query_ids_vary() {
    let ids: std::collections::HashSet<u16> = (0..32).map(|_| random_id()).collect();
    assert!(ids.len() > 16, "{ids:?}");
}
