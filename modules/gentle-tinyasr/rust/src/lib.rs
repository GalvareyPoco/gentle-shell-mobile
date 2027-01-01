#![allow(clippy::missing_safety_doc)]

mod cores;
mod ffi;
mod open;
mod recognizer;
mod wav;

pub use ffi::{
    Reply, gentle_tinyasr_begin, gentle_tinyasr_free, gentle_tinyasr_load, gentle_tinyasr_release, gentle_tinyasr_run,
    gentle_tinyasr_stop,
};
