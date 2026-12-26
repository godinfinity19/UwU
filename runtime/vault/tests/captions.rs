//! `vault://captions/lines`: both formats, what is checked, and no text that makes it panic.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::{Duration, Instant};

use uwu_vault::functions::parse_captions;

fn texts(source: &str) -> Vec<String> {
    parse_captions(source)
        .unwrap()
        .lines
        .into_iter()
        .map(|line| line.text)
        .collect()
}

#[test]
fn srt_with_a_bom_crlf_markup_and_arabic() {
    let srt = "\u{feff}1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>مرحبا</i> {\\an8}بكم\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nsecond &amp;\r\nline\r\n";
    let parsed = parse_captions(srt).unwrap();
    assert_eq!(parsed.lines.len(), 2);
    assert_eq!(
        (parsed.lines[0].n, parsed.lines[0].from, parsed.lines[0].to),
        (1, 1.0, 2.5)
    );
    assert_eq!(texts(srt), ["مرحبا بكم", "second & line"]);
}

#[test]
fn vtt_with_a_header_notes_settings_and_short_stamps() {
    let vtt = "WEBVTT - a title\n\nNOTE not a cue\nat all\n\nSTYLE\n::cue { color: red }\n\nintro\n01:02.000 --> 01:03.000 align:start position:0%\n<c.yellow>one</c> <00:00:01.000>two\n";
    let parsed = parse_captions(vtt).unwrap();
    assert_eq!((parsed.lines[0].from, parsed.lines[0].to), (62.0, 63.0));
    assert_eq!(texts(vtt), ["one two"]);
}

#[test]
fn what_is_left_out_and_counted() {
    let srt = "00:00:05,000 --> 00:00:08,000\nlater\n\n00:00:01,000 --> 00:00:06,000\nearlier\n\n00:00:09,000 --> 00:00:09,000\nno time\n\n00:00:10,000 --> 00:00:11,000\n<i></i>\n";
    let parsed = parse_captions(srt).unwrap();
    assert_eq!((parsed.dropped, parsed.reordered, parsed.overlaps), (2, 1, 1));
    assert_eq!(texts(srt), ["earlier", "later"]);
}

#[test]
fn a_timing_line_that_cannot_be_read_is_refused_not_dropped() {
    for bad in [
        "00:00:01 --> 00:00:02,000",
        "00:61:00,000 --> 00:00:02,000",
        "x --> y",
        "00:00:01,00 --> 00:00:02,000",
        "99:00:00,000 --> 99:00:01,000",
    ] {
        assert!(parse_captions(&format!("1\n{bad}\nwords\n")).is_err(), "{bad}");
    }
    assert!(parse_captions("").is_err());
    assert!(parse_captions("WEBVTT\n").is_err());
}

#[test]
fn a_file_of_too_many_cues_is_refused() {
    let one = "00:00:01,000 --> 00:00:02,000\nx\n\n";
    assert!(parse_captions(&one.repeat(20_000)).is_ok());
    assert!(parse_captions(&one.repeat(20_001)).is_err());
}

// Looked for to the end of the text at each opening, a mark that never closes took 94 seconds in a body of two million
// bytes, and one call at work is one of eight.
#[test]
fn marks_that_never_close_are_words_read_in_one_pass() {
    for mark in ["<", "{\\"] {
        let words = mark.repeat(500_000 / mark.len());
        let started = Instant::now();
        assert_eq!(texts(&format!("00:00:01,000 --> 00:00:02,000\n{words}\n")), [words]);
        assert!(
            started.elapsed() < Duration::from_secs(2),
            "{mark}: {:?}",
            started.elapsed()
        );
    }
    assert_eq!(
        texts("00:00:01,000 --> 00:00:02,000\n<i>a</i> < b {\\an8}c {\\d\n"),
        ["a < b c {\\d"]
    );
}

#[test]
fn no_text_makes_it_panic() {
    let pieces = [
        "1",
        "\n",
        "\r",
        " --> ",
        "00:00:01,000",
        "<",
        ">",
        "{\\",
        "}",
        "&",
        "amp;",
        "ع",
        "😀",
        "\u{feff}",
        ":",
        ",",
        "NOTE",
        "WEBVTT",
        "9999999999999",
    ];
    let mut seed = 0x2545_f491_4f6c_dd1d_u64;
    for _ in 0..20_000 {
        let mut text = String::new();
        for _ in 0..(seed % 40) {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            text.push_str(pieces[(seed % pieces.len() as u64) as usize]);
        }
        seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1);
        let _ = parse_captions(&text);
    }
}
