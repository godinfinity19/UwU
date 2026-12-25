//! The two secrets the program is given, each a file nobody else on the host may read: the consumer's token, and the
//! key its own callers show. Neither has a way to be printed.

use std::fs;
use std::io;
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;

use sha2::{Digest, Sha256};

/// A token is 80 characters; a key file longer than this is not a key.
const MOST_BYTES: u64 = 4096;
const SHORTEST_KEY: usize = 32;

#[derive(Debug, PartialEq, Eq)]
pub enum BadSecret {
    Missing,
    /// Others on the host may read it.
    Open,
    /// It does not hold what it should.
    Shape,
    Unread(io::ErrorKind),
}

impl BadSecret {
    pub fn why(&self) -> &'static str {
        match self {
            BadSecret::Missing => "there is no such file",
            BadSecret::Open => "others on the host may read it: it must be 0400 or 0600",
            BadSecret::Shape => "it does not hold what it should",
            BadSecret::Unread(_) => "it cannot be read",
        }
    }
}

fn read_private(path: &PathBuf) -> Result<String, BadSecret> {
    let unread = |error: io::Error| match error.kind() {
        io::ErrorKind::NotFound => BadSecret::Missing,
        kind => BadSecret::Unread(kind),
    };
    let meta = fs::metadata(path).map_err(unread)?;
    if meta.permissions().mode() & 0o077 != 0 {
        return Err(BadSecret::Open);
    }
    if !meta.is_file() || meta.len() > MOST_BYTES {
        return Err(BadSecret::Shape);
    }
    let text = fs::read_to_string(path).map_err(unread)?;
    Ok(text.trim_end_matches(['\r', '\n']).to_owned())
}

/// The consumer's credential, `<consumer id>.<secret>`.
pub struct Token(String);

impl Token {
    /// Only a consumer's shape is one: an agent's key or an engine's secret is refused here, before it goes anywhere.
    pub fn parse(text: &str) -> Result<Self, BadSecret> {
        let ok = text
            .split_once('.')
            .is_some_and(|(id, secret)| is_uuid(id) && is_secret(secret));
        if ok {
            Ok(Token(text.to_owned()))
        } else {
            Err(BadSecret::Shape)
        }
    }

    /// The value of the `Authorization` header, the one place the token goes.
    pub(crate) fn bearer(&self) -> String {
        format!("Bearer {}", self.0)
    }

    /// Tells one token from another without holding either.
    pub(crate) fn fingerprint(&self) -> [u8; 32] {
        Sha256::digest(self.0.as_bytes()).into()
    }
}

fn is_uuid(id: &str) -> bool {
    id.len() == 36
        && id.char_indices().all(|(at, c)| match at {
            8 | 13 | 18 | 23 => c == '-',
            _ => matches!(c, '0'..='9' | 'a'..='f'),
        })
}

fn is_secret(secret: &str) -> bool {
    secret.len() == 43
        && secret
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// The file the token is in, read at each use so that a new token needs no restart.
pub struct TokenFile(Option<PathBuf>);

impl TokenFile {
    pub fn new(path: Option<PathBuf>) -> Self {
        TokenFile(path)
    }

    pub fn read(&self) -> Result<Token, BadSecret> {
        Token::parse(&read_private(self.0.as_ref().ok_or(BadSecret::Missing)?)?)
    }

    pub fn current(&self) -> Option<Token> {
        self.read().ok()
    }
}

/// The key a caller of this program shows, kept only as its digest.
pub struct InnerKey([u8; 32]);

impl InnerKey {
    pub fn read(path: &PathBuf) -> Result<Self, BadSecret> {
        InnerKey::of(&read_private(path)?)
    }

    pub fn of(key: &str) -> Result<Self, BadSecret> {
        if key.len() < SHORTEST_KEY {
            return Err(BadSecret::Shape);
        }
        Ok(InnerKey(Sha256::digest(key.as_bytes()).into()))
    }

    /// Compared digest against digest, every byte whatever the first difference.
    pub fn opens(&self, shown: &str) -> bool {
        let shown: [u8; 32] = Sha256::digest(shown.as_bytes()).into();
        self.0.iter().zip(shown).fold(0, |differs, (a, b)| differs | (a ^ b)) == 0
    }
}
