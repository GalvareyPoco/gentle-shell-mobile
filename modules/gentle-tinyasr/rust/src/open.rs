use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

use crate::recognizer::{Failure, Recognizer, lock};

struct Open {
    last: i32,
    recognizers: BTreeMap<i32, Arc<Recognizer>>,
}

static OPEN: Mutex<Open> = Mutex::new(Open { last: 0, recognizers: BTreeMap::new() });

pub fn add(recognizer: Recognizer) -> i32 {
    let mut open = lock(&OPEN);
    open.last += 1;
    let context = open.last;
    open.recognizers.insert(context, Arc::new(recognizer));
    context
}

pub fn get(context: i32) -> Result<Arc<Recognizer>, Failure> {
    lock(&OPEN).recognizers.get(&context).cloned().ok_or(Failure::Released)
}

pub fn remove(context: i32) -> Option<Arc<Recognizer>> {
    lock(&OPEN).recognizers.remove(&context)
}
