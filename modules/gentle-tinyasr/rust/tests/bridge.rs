use std::ffi::{CStr, CString, c_char};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use gentle_tinyasr::*;

const APPLE_QUEUE_STACK: usize = 512 * 1024;

struct Answer {
    context: i32,
    code: Option<String>,
    text: String,
    language: Option<String>,
}

fn answer(reply: Reply) -> Answer {
    let read =
        |text: *mut c_char| (!text.is_null()).then(|| unsafe { CStr::from_ptr(text) }.to_str().unwrap().to_owned());
    let answer = Answer {
        context: reply.context,
        code: read(reply.code),
        text: read(reply.text).unwrap_or_default(),
        language: read(reply.language),
    };
    unsafe { gentle_tinyasr_free(reply) };
    answer
}

fn say(line: &str) {
    writeln!(std::io::stderr(), "{line}").unwrap();
}

fn c(path: &Path) -> CString {
    CString::new(path.to_str().unwrap()).unwrap()
}

fn vad() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../ios/assets/silero_vad.onnx")
}

fn load(model: &Path) -> Answer {
    answer(unsafe { gentle_tinyasr_load(c(model).as_ptr(), c(&vad()).as_ptr()) })
}

fn begin(context: i32) -> Option<String> {
    answer(gentle_tinyasr_begin(context)).code
}

fn run(context: i32, wav: &Path, languages: &str) -> Answer {
    let languages = CString::new(languages).unwrap();
    answer(unsafe { gentle_tinyasr_run(context, c(wav).as_ptr(), languages.as_ptr()) })
}

fn transcribe(context: i32, wav: &Path, languages: &str) -> Answer {
    assert_eq!(begin(context), None);
    run(context, wav, languages)
}

fn from_environment(test: &str, name: &str) -> Option<PathBuf> {
    let value = std::env::var_os(name);
    if value.is_none() {
        say(&format!("SKIPPED {test}: set {name}"));
    }
    value.map(PathBuf::from)
}

struct Given {
    context: i32,
    spanish: PathBuf,
    english: PathBuf,
}

impl Drop for Given {
    fn drop(&mut self) {
        gentle_tinyasr_release(self.context);
    }
}

fn given(test: &str) -> Option<Given> {
    let model = from_environment(test, "TINYASR_MODEL")?;
    let spanish = from_environment(test, "TINYASR_SPANISH_WAV")?;
    let english = from_environment(test, "TINYASR_ENGLISH_WAV")?;
    let loaded = load(&model);
    assert_eq!(loaded.code, None, "{}", loaded.text);
    Some(Given { context: loaded.context, spanish, english })
}

struct Scratch(PathBuf);

impl Scratch {
    fn new() -> Scratch {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let name = format!("gentle-tinyasr-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed));
        let folder = std::env::temp_dir().join(name);
        std::fs::create_dir(&folder).unwrap();
        Scratch(folder)
    }

    fn file(&self, name: &str, content: &[u8]) -> PathBuf {
        let path = self.0.join(name);
        std::fs::write(&path, content).unwrap();
        path
    }

    fn wav(&self, name: &str, rate: u32, pcm: &[u8]) -> PathBuf {
        let mut file = b"RIFF\0\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0".to_vec();
        file.extend(rate.to_le_bytes());
        file.extend((rate * 2).to_le_bytes());
        file.extend([2, 0, 16, 0]);
        file.extend(b"data");
        file.extend((pcm.len() as u32).to_le_bytes());
        file.extend(pcm);
        self.file(name, &file)
    }

    fn five_minutes_of(&self, wav: &Path) -> PathBuf {
        let file = std::fs::read(wav).unwrap();
        let data = file.windows(4).position(|name| name == b"data").unwrap() + 8;
        let pcm: Vec<u8> = file[data..].iter().copied().cycle().take(5 * 60 * 32_000).collect();
        self.wav("long.wav", 16_000, &pcm)
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn a_corrupt_or_missing_model_says_why() {
    let scratch = Scratch::new();
    for model in [scratch.file("corrupt.tzf", &[7; 4096]), scratch.file("empty.tzf", &[]), scratch.0.join("missing")] {
        let loaded = load(&model);
        assert_eq!((loaded.context, loaded.code.as_deref()), (0, Some("ERR_MODEL")));
        assert!(!loaded.text.is_empty());
    }
    let nothing = answer(unsafe { gentle_tinyasr_load(std::ptr::null(), std::ptr::null()) });
    assert_eq!(nothing.code.as_deref(), Some("ERR_MODEL"));
}

#[test]
fn a_cut_model_says_why() {
    let Some(model) = from_environment("a_cut_model_says_why", "TINYASR_MODEL") else { return };
    let whole = std::fs::read(model).unwrap();
    let scratch = Scratch::new();
    let loaded = load(&scratch.file("cut.tzf", &whole[..whole.len() / 2]));
    assert_eq!(loaded.code.as_deref(), Some("ERR_MODEL"));
    say(&format!("a cut model: {}", loaded.text));
    assert!(!loaded.text.is_empty());
}

#[test]
fn an_unknown_context_is_released_and_harmless() {
    assert_eq!(begin(-1).as_deref(), Some("ERR_RELEASED"));
    assert_eq!(run(-1, Path::new("/nothing"), "es").code.as_deref(), Some("STOPPED"));
    gentle_tinyasr_stop(-1);
    gentle_tinyasr_release(-1);
}

#[test]
fn hears_spanish_on_a_stack_as_small_as_an_apple_queue() {
    let Some(given) = given("hears_spanish_on_a_stack_as_small_as_an_apple_queue") else { return };
    let (context, wav) = (given.context, given.spanish.clone());
    let heard = thread::Builder::new()
        .stack_size(APPLE_QUEUE_STACK)
        .spawn(move || transcribe(context, &wav, "es"))
        .unwrap()
        .join()
        .unwrap();
    say(&format!("heard: {}", heard.text));
    assert_eq!((heard.code, heard.language.as_deref()), (None, Some("es")));
    assert!(heard.text.split(' ').count() > 3);
}

#[test]
fn a_language_that_hears_nothing_gives_way_to_the_next() {
    let Some(given) = given("a_language_that_hears_nothing_gives_way_to_the_next") else { return };
    let wrong = transcribe(given.context, &given.spanish, "en");
    assert_eq!((wrong.code, wrong.text.as_str(), wrong.language), (None, "", None));
    let spanish = transcribe(given.context, &given.spanish, "en\nes");
    assert_eq!(spanish.language.as_deref(), Some("es"));
    assert_eq!(spanish.text, transcribe(given.context, &given.spanish, "es\nen").text);
    let english = transcribe(given.context, &given.english, "es\nen");
    assert_eq!(english.language.as_deref(), Some("en"));
}

#[test]
fn silence_is_heard_as_nothing_in_any_language() {
    let Some(given) = given("silence_is_heard_as_nothing_in_any_language") else { return };
    let scratch = Scratch::new();
    let heard = transcribe(given.context, &scratch.wav("silence.wav", 16_000, &[0; 96_000]), "es\nen\nit\npt");
    assert_eq!((heard.code, heard.text.as_str(), heard.language), (None, "", None));
}

#[test]
fn refuses_other_audio_and_languages_and_stays_usable() {
    let Some(given) = given("refuses_other_audio_and_languages_and_stays_usable") else { return };
    let scratch = Scratch::new();
    let fast = transcribe(given.context, &scratch.wav("44.wav", 44_100, &[0; 8]), "es");
    assert_eq!(fast.code.as_deref(), Some("ERR_AUDIO"));
    assert!(fast.text.contains("44100 Hz"));
    let missing = transcribe(given.context, &scratch.0.join("missing.wav"), "es");
    assert_eq!(missing.code.as_deref(), Some("ERR_AUDIO"));
    for languages in ["fr", "es\nfr", "es,en", ""] {
        assert_eq!(transcribe(given.context, &given.spanish, languages).code.as_deref(), Some("ERR_LANGUAGE"));
    }
    assert_eq!(transcribe(given.context, &given.spanish, "es").code, None);
}

#[test]
fn a_busy_context_refuses_a_second_run_and_stops_soon() {
    let Some(given) = given("a_busy_context_refuses_a_second_run_and_stops_soon") else { return };
    let scratch = Scratch::new();
    let long = scratch.five_minutes_of(&given.spanish);
    let context = given.context;
    gentle_tinyasr_stop(context);
    assert_eq!(begin(context), None);
    let running = thread::spawn(move || run(context, &long, "es"));
    thread::sleep(Duration::from_millis(500));
    assert_eq!(begin(context).as_deref(), Some("ERR_BUSY"));
    assert!(!running.is_finished());
    let asked = Instant::now();
    gentle_tinyasr_stop(context);
    assert_eq!(running.join().unwrap().code.as_deref(), Some("STOPPED"));
    let took = asked.elapsed();
    say(&format!("stopped in {took:?}"));
    assert!(took < Duration::from_secs(3));
    assert_eq!(transcribe(context, &given.spanish, "es").code, None);
}

#[test]
fn a_stop_between_begin_and_run_is_not_lost() {
    let Some(given) = given("a_stop_between_begin_and_run_is_not_lost") else { return };
    assert_eq!(begin(given.context), None);
    gentle_tinyasr_stop(given.context);
    assert_eq!(run(given.context, &given.spanish, "es").code.as_deref(), Some("STOPPED"));
    assert_eq!(transcribe(given.context, &given.spanish, "es").code, None);
}

#[test]
fn a_release_while_running_stops_it_and_frees_the_context() {
    let Some(given) = given("a_release_while_running_stops_it_and_frees_the_context") else { return };
    let scratch = Scratch::new();
    let long = scratch.five_minutes_of(&given.spanish);
    let context = given.context;
    assert_eq!(begin(context), None);
    let running = thread::spawn(move || run(context, &long, "es"));
    thread::sleep(Duration::from_millis(500));
    assert!(!running.is_finished());
    gentle_tinyasr_release(context);
    assert_eq!(running.join().unwrap().code.as_deref(), Some("STOPPED"));
    assert_eq!(begin(context).as_deref(), Some("ERR_RELEASED"));
    gentle_tinyasr_release(context);
}
