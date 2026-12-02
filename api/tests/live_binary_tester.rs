//! Tester-added AC4 coverage: run the real `fluid-api` binary and talk HTTP.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::process::{Child, Command, Stdio};

struct Guard(Child);
impl Drop for Guard {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn request(addr: SocketAddr, req: &str) -> String {
    let mut s = TcpStream::connect(addr).expect("connect");
    s.write_all(req.as_bytes()).unwrap();
    let mut out = String::new();
    s.read_to_string(&mut out).unwrap();
    out
}

fn free_addr() -> SocketAddr {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    l.local_addr().unwrap()
}

#[test]
fn fluid_addr_overrides_bind_and_serves_health_and_calculate() {
    let addr = free_addr();
    let mut child = Command::new(env!("CARGO_BIN_EXE_fluid-api"))
        .env("FLUID_ADDR", addr.to_string())
        .stdout(Stdio::piped())
        .spawn()
        .expect("spawn fluid-api");
    let stdout = child.stdout.take().unwrap();
    let _guard = Guard(child);
    let mut line = String::new();
    BufReader::new(stdout).read_line(&mut line).unwrap();
    assert_eq!(line.trim(), format!("fluid-api listening on {addr}"));

    let health = request(
        addr,
        "GET /api/v1/health HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n",
    );
    assert!(health.starts_with("HTTP/1.1 200"), "{health}");
    assert!(
        health
            .to_lowercase()
            .contains("content-type: application/json")
    );
    assert!(health.contains("\"schema_version\":2"), "{health}");
    assert!(health.contains("\"engine_version\":\"0.1.0\""), "{health}");

    let body = "{not json";
    let post = request(
        addr,
        &format!(
            "POST /api/v1/calculate HTTP/1.1\r\nHost: x\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}",
            body.len()
        ),
    );
    assert!(post.starts_with("HTTP/1.1 422"), "{post}");
    assert!(post.contains("schema_violation"), "{post}");
}

#[test]
fn invalid_fluid_addr_fails_to_start() {
    let out = Command::new(env!("CARGO_BIN_EXE_fluid-api"))
        .env("FLUID_ADDR", "nope")
        .output()
        .unwrap();
    assert!(!out.status.success());
    assert!(
        String::from_utf8_lossy(&out.stderr).contains("FLUID_ADDR must be a valid socket address")
    );
}
