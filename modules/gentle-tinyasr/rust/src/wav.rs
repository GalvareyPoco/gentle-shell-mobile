use std::path::Path;

const MAX_SAMPLES: usize = 16_000 * 60 * 5;
const MAX_FILE_BYTES: u64 = MAX_SAMPLES as u64 * 2 + 64 * 1024;
const RECORDER_FORMAT: Format = Format { encoding: 1, channels: 1, rate: 16_000, bits: 16 };

#[derive(PartialEq)]
struct Format {
    encoding: u16,
    channels: u16,
    rate: u32,
    bits: u16,
}

pub fn read(path: &Path) -> Result<Vec<f32>, String> {
    let unreadable = |error: std::io::Error| format!("cannot read the recording: {error}");
    if std::fs::metadata(path).map_err(unreadable)?.len() > MAX_FILE_BYTES {
        return Err(too_long());
    }
    samples(&std::fs::read(path).map_err(unreadable)?)
}

fn too_long() -> String {
    "the recording is longer than 5 minutes".into()
}

fn samples(file: &[u8]) -> Result<Vec<f32>, String> {
    if file.len() < 12 || &file[..4] != b"RIFF" || &file[8..12] != b"WAVE" {
        return Err("the recording is not a WAV file".into());
    }
    let mut format = None;
    let mut rest = &file[12..];
    while rest.len() >= 8 {
        let (header, after) = rest.split_at(8);
        let size = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
        let body = &after[..size.min(after.len())];
        match &header[..4] {
            b"fmt " => format = read_format(body),
            b"data" => return decode(format, body),
            _ => {}
        }
        rest = after.get(size.saturating_add(size % 2)..).unwrap_or(&[]);
    }
    Err("the WAV file has no audio".into())
}

fn read_format(body: &[u8]) -> Option<Format> {
    let short = |at: usize| Some(u16::from_le_bytes(body.get(at..at + 2)?.try_into().ok()?));
    Some(Format {
        encoding: short(0)?,
        channels: short(2)?,
        rate: u32::from_le_bytes(body.get(4..8)?.try_into().ok()?),
        bits: short(14)?,
    })
}

fn decode(format: Option<Format>, data: &[u8]) -> Result<Vec<f32>, String> {
    let format = format.ok_or("the WAV file does not say its format")?;
    if format != RECORDER_FORMAT {
        return Err(format!(
            "the recording must be 16000 Hz, 1 channel, 16-bit PCM; this one is {} Hz, {} channels, {}-bit, encoding {}",
            format.rate, format.channels, format.bits, format.encoding
        ));
    }
    if data.len() / 2 > MAX_SAMPLES {
        return Err(too_long());
    }
    Ok(data.as_chunks().0.iter().map(|&pair| f32::from(i16::from_le_bytes(pair)) / 32768.0).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wav(format: Format, extra: &[u8], data: &[u8]) -> Vec<u8> {
        let mut file = b"RIFF\0\0\0\0WAVEfmt \x10\0\0\0".to_vec();
        file.extend(format.encoding.to_le_bytes());
        file.extend(format.channels.to_le_bytes());
        file.extend(format.rate.to_le_bytes());
        file.extend([0; 6]);
        file.extend(format.bits.to_le_bytes());
        file.extend(extra);
        file.extend(b"data");
        file.extend((data.len() as u32).to_le_bytes());
        file.extend(data);
        file
    }

    #[test]
    fn reads_the_samples_after_any_other_chunk() {
        let file = wav(RECORDER_FORMAT, b"LIST\x03\0\0\0abc\0", &[0, 0, 0, 0x40, 0, 0x80]);
        assert_eq!(samples(&file).unwrap(), [0.0, 0.5, -1.0]);
    }

    #[test]
    fn refuses_every_other_format() {
        let others = [
            Format { rate: 44_100, ..RECORDER_FORMAT },
            Format { channels: 2, ..RECORDER_FORMAT },
            Format { bits: 8, ..RECORDER_FORMAT },
            Format { encoding: 3, bits: 32, ..RECORDER_FORMAT },
        ];
        for other in others {
            assert!(samples(&wav(other, &[], &[0; 8])).unwrap_err().contains("must be 16000 Hz"));
        }
    }

    #[test]
    fn refuses_what_is_not_a_whole_wav() {
        assert!(samples(b"").unwrap_err().contains("not a WAV"));
        assert!(samples(b"ID3 something else").unwrap_err().contains("not a WAV"));
        assert!(samples(b"RIFF\0\0\0\0WAVE").unwrap_err().contains("no audio"));
        assert!(samples(b"RIFF\0\0\0\0WAVEdata\x02\0\0\0\0\0").unwrap_err().contains("format"));
        assert!(samples(b"RIFF\0\0\0\0WAVEfmt \xff\xff\xff\xff\x01\0").unwrap_err().contains("no audio"));
    }

    #[test]
    fn five_minutes_fit_and_one_sample_more_does_not() {
        let mut data = vec![0; MAX_SAMPLES * 2];
        assert_eq!(samples(&wav(RECORDER_FORMAT, &[], &data)).unwrap().len(), MAX_SAMPLES);
        data.extend([0, 0]);
        assert!(samples(&wav(RECORDER_FORMAT, &[], &data)).unwrap_err().contains("5 minutes"));
    }
}
