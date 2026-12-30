//! One request from a stream of bytes, or why it is not taken. No input makes it panic.

use std::io::Read;

/// The request line and the headers together.
pub const MOST_HEAD: usize = 16 * 1024;
const MOST_REQUEST_LINE: usize = 8 * 1024;

#[derive(Debug, PartialEq, Eq)]
pub struct Request {
    pub method: String,
    pub path: String,
    /// Names in lower case.
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Request {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers.iter().find(|(n, _)| n == name).map(|(_, v)| v.as_str())
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refused {
    Malformed,
    /// A method with a body came without a length.
    Length,
    TooLarge,
    HeadTooLarge,
    /// A transfer encoding, which is not read.
    Encoding,
    /// The caller was too slow.
    Slow,
    /// The caller went away: there is nobody to answer.
    Closed,
}

impl Refused {
    pub fn status(self) -> u16 {
        match self {
            Refused::Malformed | Refused::Closed => 400,
            Refused::Length => 411,
            Refused::TooLarge => 413,
            Refused::HeadTooLarge => 431,
            Refused::Encoding => 501,
            Refused::Slow => 408,
        }
    }
}

struct Source<'a, R> {
    stream: &'a mut R,
    late: &'a dyn Fn() -> bool,
    got: Vec<u8>,
}

impl<R: Read> Source<'_, R> {
    /// One more read, or why there is none.
    fn more(&mut self) -> Result<(), Refused> {
        let mut chunk = [0; 4096];
        if (self.late)() {
            return Err(Refused::Slow);
        }
        match self.stream.read(&mut chunk) {
            Ok(0) => Err(Refused::Closed),
            Ok(n) => {
                self.got.extend_from_slice(chunk.get(..n).unwrap_or_default());
                Ok(())
            }
            Err(error) => match error.kind() {
                std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut => Err(Refused::Slow),
                std::io::ErrorKind::Interrupted => Ok(()),
                _ => Err(Refused::Closed),
            },
        }
    }
}

/// Reads one request with a body of `most_body` bytes at most; `late` says whether the caller has had its time.
pub fn read_request<R: Read>(stream: &mut R, most_body: usize, late: &dyn Fn() -> bool) -> Result<Request, Refused> {
    let mut source = Source {
        stream,
        late,
        got: Vec::new(),
    };
    let head_end = head_end(&mut source)?;
    let head = std::str::from_utf8(source.got.get(..head_end).unwrap_or_default()).map_err(|_| Refused::Malformed)?;
    let (method, path, headers) = parse_head(head)?;
    let length = length_of(&method, &headers, most_body)?;
    let start = head_end + 4;
    while source.got.len() < start + length {
        source.more()?;
    }
    let body = source.got.get(start..start + length).ok_or(Refused::Closed)?.to_vec();
    Ok(Request {
        method,
        path,
        headers,
        body,
    })
}

fn head_end<R: Read>(source: &mut Source<'_, R>) -> Result<usize, Refused> {
    loop {
        if let Some(at) = source.got.windows(4).position(|w| w == b"\r\n\r\n") {
            return if at > MOST_HEAD {
                Err(Refused::HeadTooLarge)
            } else {
                Ok(at)
            };
        }
        if source.got.len() > MOST_HEAD {
            return Err(Refused::HeadTooLarge);
        }
        source.more()?;
    }
}

type Head = (String, String, Vec<(String, String)>);

fn parse_head(head: &str) -> Result<Head, Refused> {
    let mut rows = head.split("\r\n");
    let line = rows.next().ok_or(Refused::Malformed)?;
    if line.len() > MOST_REQUEST_LINE {
        return Err(Refused::HeadTooLarge);
    }
    let parts: Vec<&str> = line.split(' ').collect();
    let [method, path, version] = parts.as_slice() else {
        return Err(Refused::Malformed);
    };
    let method_is_word = !method.is_empty() && method.bytes().all(|b| b.is_ascii_uppercase());
    if !method_is_word || !path.starts_with('/') || !matches!(*version, "HTTP/1.1" | "HTTP/1.0") {
        return Err(Refused::Malformed);
    }
    let headers = rows.map(header).collect::<Result<Vec<_>, _>>()?;
    Ok(((*method).to_owned(), (*path).to_owned(), headers))
}

fn header(row: &str) -> Result<(String, String), Refused> {
    let (name, value) = row.split_once(':').ok_or(Refused::Malformed)?;
    // a name with a space before its colon, or a row that continues the one above, is read differently by proxies
    let plain = !name.is_empty() && name.bytes().all(|b| b.is_ascii_graphic());
    let clean = !value.bytes().any(|b| b == b'\r' || b == b'\n' || b == 0);
    if !plain || !clean {
        return Err(Refused::Malformed);
    }
    Ok((name.to_ascii_lowercase(), value.trim().to_owned()))
}

fn length_of(method: &str, headers: &[(String, String)], most_body: usize) -> Result<usize, Refused> {
    let all = |name: &'static str| headers.iter().filter(move |(n, _)| n == name).map(|(_, v)| v.as_str());
    let lengths: Vec<&str> = all("content-length").collect();
    if all("transfer-encoding").next().is_some() {
        return Err(if lengths.is_empty() {
            Refused::Encoding
        } else {
            Refused::Malformed
        });
    }
    match lengths.as_slice() {
        [] if matches!(method, "POST" | "PUT" | "PATCH") => Err(Refused::Length),
        [] => Ok(0),
        [one] if !one.is_empty() && one.bytes().all(|b| b.is_ascii_digit()) => {
            // a number too long to hold is past the bound all the same
            let length: usize = one.parse().map_err(|_| Refused::TooLarge)?;
            if length > most_body {
                Err(Refused::TooLarge)
            } else {
                Ok(length)
            }
        }
        _ => Err(Refused::Malformed),
    }
}
