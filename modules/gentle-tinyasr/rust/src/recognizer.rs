use std::path::Path;
use std::sync::{Mutex, MutexGuard, PoisonError};

use tinyasr::{DEFAULT_BEAM, Models, Transcription, Word};

use crate::{cores, wav};

pub enum Failure {
    Busy,
    Released,
    Model(String),
    Audio(String),
    Language(String),
    Engine,
}

pub enum Heard {
    Text { text: String, language: String },
    Nothing,
    Stopped,
}

#[derive(Clone, Copy, PartialEq)]
enum Phase {
    Idle,
    Running,
    Stopping,
    Released,
}

pub struct Recognizer {
    models: Mutex<Option<Models>>,
    phase: Mutex<Phase>,
}

pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Recognizer {
    pub fn load(model: &Path, vad: &Path) -> Result<Recognizer, Failure> {
        let threads = cores::claim_fast_cores();
        let mut models = Models::load_file(model, vad).map_err(|reason| Failure::Model(reason.into()))?;
        models.set_threads(threads as usize);
        Ok(Recognizer { models: Mutex::new(Some(models)), phase: Mutex::new(Phase::Idle) })
    }

    pub fn begin(&self) -> Result<(), Failure> {
        let mut phase = lock(&self.phase);
        match *phase {
            Phase::Idle => {
                *phase = Phase::Running;
                Ok(())
            }
            Phase::Running | Phase::Stopping => Err(Failure::Busy),
            Phase::Released => Err(Failure::Released),
        }
    }

    pub fn run(&self, recording: &Path, languages: &[&str]) -> Result<Heard, Failure> {
        match &*lock(&self.models) {
            Some(models) => self.listen(models, recording, languages),
            None => Ok(Heard::Stopped),
        }
    }

    pub fn end(&self) {
        let mut phase = lock(&self.phase);
        if *phase != Phase::Released {
            *phase = Phase::Idle;
        }
    }

    pub fn stop(&self) {
        let mut phase = lock(&self.phase);
        if *phase == Phase::Running {
            *phase = Phase::Stopping;
        }
    }

    pub fn release(&self) {
        *lock(&self.phase) = Phase::Released;
        lock(&self.models).take();
    }

    fn is_interrupted(&self) -> bool {
        *lock(&self.phase) != Phase::Running
    }

    fn listen(&self, models: &Models, recording: &Path, languages: &[&str]) -> Result<Heard, Failure> {
        if languages.is_empty() {
            return Err(Failure::Language("no language given".into()));
        }
        let attempts = languages
            .iter()
            .map(|language| Transcription::new(models, language, DEFAULT_BEAM).map_err(Failure::Language))
            .collect::<Result<Vec<_>, _>>()?;
        let samples = wav::read(recording).map_err(Failure::Audio)?;
        cores::claim_fast_cores();
        for mut attempt in attempts {
            let mut text = String::new();
            attempt.push(&samples);
            let heard_all = self.drain(&mut attempt, &mut text) && {
                attempt.finish();
                self.drain(&mut attempt, &mut text)
            };
            if !heard_all {
                return Ok(Heard::Stopped);
            }
            if !text.trim().is_empty() {
                return Ok(Heard::Text { text, language: attempt.lang().into() });
            }
        }
        Ok(Heard::Nothing)
    }

    fn drain(&self, attempt: &mut Transcription, text: &mut String) -> bool {
        while !self.is_interrupted() {
            match attempt.next() {
                Some(words) => append(text, &words),
                None => return !self.is_interrupted(),
            }
        }
        false
    }
}

fn append(text: &mut String, words: &[Word]) {
    for word in words {
        if !word.join && !text.is_empty() {
            text.push(' ');
        }
        text.push_str(&word.text);
    }
}
