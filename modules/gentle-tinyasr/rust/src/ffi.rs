use std::ffi::{CStr, CString, OsStr, c_char};
use std::os::unix::ffi::OsStrExt;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::Path;
use std::ptr::null_mut;

use crate::open;
use crate::recognizer::{Failure, Heard, Recognizer};

#[repr(C)]
pub struct Reply {
    pub context: i32,
    pub code: *mut c_char,
    pub text: *mut c_char,
    pub language: *mut c_char,
}

impl Reply {
    fn done() -> Reply {
        Reply { context: 0, code: null_mut(), text: null_mut(), language: null_mut() }
    }

    fn coded(code: &str, reason: &str) -> Reply {
        Reply { code: owned(code), text: owned(reason), ..Reply::done() }
    }
}

impl From<Failure> for Reply {
    fn from(failure: Failure) -> Reply {
        match failure {
            Failure::Busy => Reply::coded("ERR_BUSY", "the model is already transcribing"),
            Failure::Released => Reply::coded("ERR_RELEASED", "the model was released"),
            Failure::Model(reason) => Reply::coded("ERR_MODEL", &reason),
            Failure::Audio(reason) => Reply::coded("ERR_AUDIO", &reason),
            Failure::Language(reason) => Reply::coded("ERR_LANGUAGE", &reason),
            Failure::Engine => Reply::coded("ERR_ENGINE", "the engine failed"),
        }
    }
}

impl From<Heard> for Reply {
    fn from(heard: Heard) -> Reply {
        match heard {
            Heard::Text { text, language } => Reply { text: owned(&text), language: owned(&language), ..Reply::done() },
            Heard::Nothing => Reply { text: owned(""), ..Reply::done() },
            Heard::Stopped => Reply::coded("STOPPED", ""),
        }
    }
}

fn owned(text: &str) -> *mut c_char {
    CString::new(text.replace('\0', "")).unwrap_or_default().into_raw()
}

fn guarded<T>(work: impl FnOnce() -> Result<T, Failure>) -> Result<T, Failure> {
    catch_unwind(AssertUnwindSafe(work)).unwrap_or(Err(Failure::Engine))
}

unsafe fn borrowed<'a>(text: *const c_char) -> &'a CStr {
    if text.is_null() { c"" } else { unsafe { CStr::from_ptr(text) } }
}

unsafe fn path<'a>(text: *const c_char) -> &'a Path {
    Path::new(OsStr::from_bytes(unsafe { borrowed(text) }.to_bytes()))
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn gentle_tinyasr_load(model_path: *const c_char, vad_path: *const c_char) -> Reply {
    let (model, vad) = unsafe { (path(model_path), path(vad_path)) };
    match guarded(|| Recognizer::load(model, vad).map(open::add)) {
        Ok(context) => Reply { context, ..Reply::done() },
        Err(failure) => failure.into(),
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn gentle_tinyasr_begin(context: i32) -> Reply {
    guarded(|| open::get(context)?.begin()).map_or_else(Reply::from, |()| Reply::done())
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn gentle_tinyasr_run(
    context: i32,
    wav_path: *const c_char,
    languages_by_line: *const c_char,
) -> Reply {
    let recording = unsafe { path(wav_path) };
    let languages = unsafe { borrowed(languages_by_line) }.to_string_lossy();
    let languages: Vec<&str> = languages.lines().collect();
    let Ok(recognizer) = open::get(context) else {
        return Heard::Stopped.into();
    };
    let heard = guarded(|| recognizer.run(recording, &languages));
    recognizer.end();
    heard.map_or_else(Reply::from, Reply::from)
}

#[unsafe(no_mangle)]
pub extern "C" fn gentle_tinyasr_stop(context: i32) {
    let _ = guarded(|| open::get(context).map(|recognizer| recognizer.stop()));
}

#[unsafe(no_mangle)]
pub extern "C" fn gentle_tinyasr_release(context: i32) {
    let _ = guarded(|| {
        if let Some(recognizer) = open::remove(context) {
            recognizer.release();
        }
        Ok(())
    });
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn gentle_tinyasr_free(reply: Reply) {
    for text in [reply.code, reply.text, reply.language] {
        if !text.is_null() {
            drop(unsafe { CString::from_raw(text) });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_panic_becomes_a_coded_reply() {
        let reply: Reply = match guarded(|| -> Result<Heard, Failure> { panic!("inside the engine") }) {
            Ok(heard) => heard.into(),
            Err(failure) => failure.into(),
        };
        assert_eq!(unsafe { CStr::from_ptr(reply.code) }, c"ERR_ENGINE");
        unsafe { gentle_tinyasr_free(reply) };
    }
}
