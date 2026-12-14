use super::HybridHit;
use serde::Deserialize;
use std::{
    io::{BufRead, BufReader, Read, Write},
    path::Path,
    process::{Child, ChildStdin, Command, Stdio},
    sync::{mpsc, Mutex},
    thread,
    time::Duration,
};

static WORKER: Mutex<Option<Worker>> = Mutex::new(None);

#[derive(Deserialize)]
#[serde(untagged)]
enum Reply {
    Hits { hits: Vec<HybridHit> },
    Error { error: String },
}

struct Worker {
    process: Child,
    input: ChildStdin,
    output: mpsc::Receiver<Reply>,
}

impl Worker {
    fn start(dir: &Path) -> Result<Self, String> {
        let node = if cfg!(target_os = "macos") {
            "/opt/homebrew/bin/node"
        } else {
            "/usr/bin/node"
        };
        let mut process = Command::new(node)
            .arg(dir.join("worker.ts"))
            .current_dir(dir)
            .env_clear()
            .env("HOME", std::env::var_os("HOME").ok_or("unavailable")?)
            .env("PATH", "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| "unavailable")?;
        let input = process.stdin.take().ok_or("unavailable")?;
        let mut reader = BufReader::new(process.stdout.take().ok_or("unavailable")?);
        let (tx, output) = mpsc::sync_channel(1);
        thread::spawn(move || loop {
            let mut line = Vec::new();
            if reader
                .by_ref()
                .take(512 * 1024)
                .read_until(b'\n', &mut line)
                .is_err()
                || line.last() != Some(&b'\n')
            {
                break;
            }
            let Ok(reply) = serde_json::from_slice(&line) else {
                break;
            };
            if tx.send(reply).is_err() {
                break;
            }
        });
        Ok(Self {
            process,
            input,
            output,
        })
    }

    fn send(&mut self, data: &[u8]) -> Result<Reply, String> {
        self.input
            .write_all(data)
            .and_then(|_| self.input.flush())
            .map_err(|_| "unavailable")?;
        self.output
            .recv_timeout(Duration::from_millis(2300))
            .map_err(|e| {
                match e {
                    mpsc::RecvTimeoutError::Timeout => "timeout",
                    mpsc::RecvTimeoutError::Disconnected => "unavailable",
                }
                .into()
            })
    }

    fn close(mut self) {
        // EOF asks the worker to stop its model before exiting.
        drop(self.input);
        thread::spawn(move || {
            for _ in 0..50 {
                if matches!(self.process.try_wait(), Ok(Some(_))) {
                    return;
                }
                thread::sleep(Duration::from_millis(100));
            }
            let _ = self.process.kill();
            let _ = self.process.wait();
        });
    }
}

pub(super) fn request(dir: &Path, args: serde_json::Value) -> Result<Vec<HybridHit>, String> {
    let mut data = serde_json::to_vec(&args).map_err(|_| "invalid_request")?;
    if data.len() > 8192 {
        return Err("invalid_request".into());
    }
    data.push(b'\n');
    let mut slot = WORKER.try_lock().map_err(|_| "busy")?;
    if slot.is_none() {
        *slot = Some(Worker::start(dir)?);
    }
    match slot.as_mut().ok_or("unavailable")?.send(&data) {
        Ok(Reply::Hits { hits }) => Ok(hits),
        Ok(Reply::Error { error }) => Err(match error.as_str() {
            "invalid_request" | "not_allowed" | "stale" | "indexing" | "index_failed" => error,
            _ => "unavailable".into(),
        }),
        Err(error) => {
            if let Some(worker) = slot.take() {
                worker.close();
            }
            Err(error)
        }
    }
}
