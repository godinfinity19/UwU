//! What a release's artifact says: the container images each component runs, each named by its digest, and nothing a
//! host would run or open because it says so.

use uwu_agent::{Component, Malformed, Stack};

const N8N: &str =
    "engine n8n docker.io/n8nio/n8n@sha256:1111111111111111111111111111111111111111111111111111111111111111";
const POSTGRES: &str =
    "engine postgres docker.io/library/postgres@sha256:2222222222222222222222222222222222222222222222222222222222222222";
const MEDIA: &str =
    "media voice-cleaner ghcr.io/uwu/media@sha256:3333333333333333333333333333333333333333333333333333333333333333";

fn document(lines: &[&str]) -> String {
    let mut text = "uwu-stack 1\n".to_owned();
    for line in lines {
        text.push_str(line);
        text.push('\n');
    }
    text
}

fn read(text: &str) -> Stack {
    Stack::read(text.as_bytes()).unwrap_or_else(|_| panic!("not read: {text}"))
}

#[test]
fn a_component_runs_the_images_its_lines_name_by_their_digests() {
    let stack = read(&document(&[N8N, POSTGRES, MEDIA]));

    assert_eq!(
        stack.file_of(Component::Engine).as_deref(),
        Some(concat!(
            "IMAGE_N8N=docker.io/n8nio/n8n@sha256:1111111111111111111111111111111111111111111111111111111111111111\n",
            "IMAGE_POSTGRES=docker.io/library/postgres@sha256:2222222222222222222222222222222222222222222222222222222222222222\n",
        ))
    );
    assert_eq!(
        stack.file_of(Component::Media).as_deref(),
        Some("IMAGE_VOICE_CLEANER=ghcr.io/uwu/media@sha256:3333333333333333333333333333333333333333333333333333333333333333\n")
    );
}

#[test]
fn a_component_it_does_not_name_is_not_on_the_host() {
    assert_eq!(read(&document(&[N8N])).file_of(Component::Media), None);
}

#[test]
fn a_document_that_is_not_the_one_spelling_says_nothing() {
    let good = document(&[N8N, POSTGRES, MEDIA]);
    let changed = |from: &str, to: &str| {
        let text = good.replacen(from, to, 1);
        assert_ne!(text, good, "{from}");
        text
    };
    let cases = [
        ("empty", String::new()),
        ("no images", document(&[])),
        ("another version", changed("uwu-stack 1", "uwu-stack 2")),
        ("no last newline", good.trim_end().to_owned()),
        ("a blank line", document(&[N8N, "", MEDIA])),
        ("a carriage return", changed("\n", "\r\n")),
        ("a component there is not", changed("media voice", "proxy voice")),
        ("the same part twice", document(&[N8N, N8N])),
        ("out of order", document(&[MEDIA, N8N])),
        ("parts out of order", document(&[POSTGRES, N8N])),
        ("a part in capitals", changed("engine n8n", "engine N8N")),
        ("a part that is a path", changed("engine n8n", "engine ../n8n")),
        ("a part with an underscore", changed("voice-cleaner", "voice_cleaner")),
        ("a tag", changed("n8n@sha256", "n8n:latest@sha256")),
        (
            "a tag and no digest",
            document(&["engine n8n docker.io/n8nio/n8n:1.2.3"]),
        ),
        ("a short digest", changed("1111\n", "111\n")),
        ("a digest in capitals", changed("3333\n", "333F\n")),
        ("another digest", changed("@sha256:", "@sha512:")),
        ("no registry named", changed("docker.io/n8nio/n8n", "n8nio/n8n")),
        ("a registry alone", changed("docker.io/n8nio/n8n", "docker.io")),
        ("a path that climbs", changed("docker.io/n8nio", "docker.io/../n8nio")),
        ("an address with a user", changed("docker.io", "me@docker.io")),
        ("a scheme", changed("docker.io", "https://docker.io")),
        ("a variable", changed("docker.io", "docker.io/${HOME}")),
        ("a fourth word", changed("engine n8n", "engine n8n --privileged")),
        ("two spaces", changed("engine n8n", "engine  n8n")),
    ];
    for (name, text) in cases {
        assert_eq!(Stack::read(text.as_bytes()).err(), Some(Malformed), "{name}");
    }
}

#[test]
fn a_document_longer_than_any_stack_is_not_read() {
    let lines: Vec<String> = (10..60)
        .map(|nth| N8N.replacen("engine n8n", &format!("engine part-{nth}"), 1))
        .collect();
    let lines: Vec<&str> = lines.iter().map(String::as_str).collect();
    let within = document(lines.get(..20).unwrap_or_default());
    assert!(within.len() <= 4096 && document(&lines).len() > 4096);

    assert!(Stack::read(within.as_bytes()).is_ok());
    assert_eq!(Stack::read(document(&lines).as_bytes()).err(), Some(Malformed));
}
