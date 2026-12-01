//! `fluid-api` binary entry point: reads `FLUID_ADDR` and serves
//! [`fluid_api::app`].

use std::net::SocketAddr;

/// Default bind address, overridable with the `FLUID_ADDR` env var.
const DEFAULT_ADDR: &str = "127.0.0.1:8080";

#[tokio::main]
async fn main() {
    let addr_str = std::env::var("FLUID_ADDR").unwrap_or_else(|_| DEFAULT_ADDR.to_string());
    let addr: SocketAddr = addr_str
        .parse()
        .unwrap_or_else(|e| panic!("FLUID_ADDR must be a valid socket address: {e}"));

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .unwrap_or_else(|e| panic!("failed to bind {addr}: {e}"));
    println!("fluid-api listening on {addr}");
    axum::serve(listener, fluid_api::app())
        .await
        .expect("server error");
}
