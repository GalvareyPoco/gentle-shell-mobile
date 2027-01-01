pub fn claim_fast_cores() -> u32 {
    platform::claim().max(1)
}

#[cfg(any(target_os = "android", target_os = "linux"))]
mod platform {
    use std::ffi::{c_int, c_ulong};

    const WORD_BITS: usize = c_ulong::BITS as usize;
    const MASK_WORDS: usize = 1024 / WORD_BITS;

    unsafe extern "C" {
        fn sched_setaffinity(pid: c_int, bytes: usize, mask: *const c_ulong) -> c_int;
    }

    pub fn claim() -> u32 {
        let big = super::biggest(&capacities());
        if big.is_empty() || !pin_this_thread(&big) { 0 } else { big.len() as u32 }
    }

    fn capacities() -> Vec<u32> {
        (0..MASK_WORDS * WORD_BITS)
            .map_while(|cpu| std::fs::read_to_string(format!("/sys/devices/system/cpu/cpu{cpu}/cpu_capacity")).ok())
            .map(|text| text.trim().parse().unwrap_or(0))
            .collect()
    }

    fn pin_this_thread(cores: &[usize]) -> bool {
        let mut mask: [c_ulong; MASK_WORDS] = [0; MASK_WORDS];
        for core in cores {
            mask[core / WORD_BITS] |= 1 << (core % WORD_BITS);
        }
        unsafe { sched_setaffinity(0, size_of_val(&mask), mask.as_ptr()) == 0 }
    }
}

#[cfg(target_vendor = "apple")]
mod platform {
    use std::ffi::{c_char, c_int, c_void};

    unsafe extern "C" {
        fn sysctlbyname(
            name: *const c_char,
            old: *mut c_void,
            old_bytes: *mut usize,
            new: *mut c_void,
            new_bytes: usize,
        ) -> c_int;
    }

    pub fn claim() -> u32 {
        let mut cores: i32 = 0;
        let mut bytes = size_of::<i32>();
        let status = unsafe {
            sysctlbyname(
                c"hw.perflevel0.physicalcpu".as_ptr(),
                (&raw mut cores).cast(),
                &mut bytes,
                std::ptr::null_mut(),
                0,
            )
        };
        if status == 0 { cores.max(0) as u32 } else { 0 }
    }
}

#[cfg(any(target_os = "android", target_os = "linux", test))]
fn biggest(capacities: &[u32]) -> Vec<usize> {
    let largest = capacities.iter().copied().max().unwrap_or(0);
    if largest == 0 {
        return Vec::new();
    }
    let is_big = |capacity: u32| u64::from(capacity) * 10 >= u64::from(largest) * 9;
    capacities.iter().enumerate().filter(|&(_, &capacity)| is_big(capacity)).map(|(core, _)| core).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_big_cores_are_those_close_to_the_largest() {
        assert_eq!(biggest(&[379, 379, 923, 922, 1024, 1024]), [2, 3, 4, 5]);
        assert_eq!(biggest(&[300, 800, 1024]), [2]);
        assert_eq!(biggest(&[1024, 1024]), [0, 1]);
    }

    #[test]
    fn unknown_capacities_choose_no_core() {
        assert!(biggest(&[]).is_empty());
        assert!(biggest(&[0, 0]).is_empty());
    }

    #[test]
    fn there_is_always_a_thread_to_run_on() {
        std::thread::spawn(|| assert!(claim_fast_cores() >= 1)).join().unwrap();
    }
}
