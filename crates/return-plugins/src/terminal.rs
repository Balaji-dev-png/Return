use crate::{PluginError, PluginResult};
use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::{Arc, Mutex};
use uuid::Uuid;

pub struct TerminalSession {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
}

/// Cross-platform integrated terminal manager powered by `portable-pty`
/// (ConPTY on Windows, Unix PTY on Linux).
pub struct TerminalManager {
    sessions: Arc<Mutex<HashMap<String, TerminalSession>>>,
}

impl Default for TerminalManager {
    fn default() -> Self {
        Self::new()
    }
}

impl TerminalManager {
    pub fn new() -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn spawn<F>(
        &self,
        cwd: &Path,
        cols: u16,
        rows: u16,
        mut on_output: F,
    ) -> PluginResult<String>
    where
        F: FnMut(String) + Send + 'static,
    {
        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| PluginError::Terminal(e.to_string()))?;

        let shell = default_local_shell();
        let mut cmd = CommandBuilder::new(shell);
        cmd.cwd(cwd);

        let _child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| PluginError::Terminal(e.to_string()))?;

        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| PluginError::Terminal(e.to_string()))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|e| PluginError::Terminal(e.to_string()))?;

        let id = Uuid::new_v4().to_string();
        self.sessions
            .lock()
            .map_err(|_| PluginError::Terminal("Terminal lock poisoned".into()))?
            .insert(
                id.clone(),
                TerminalSession {
                    master: pair.master,
                    writer,
                },
            );

        std::thread::spawn(move || {
            let mut buf = [0u8; 4096];
            while let Ok(n) = reader.read(&mut buf) {
                if n == 0 {
                    break;
                }
                let text = String::from_utf8_lossy(&buf[..n]).into_owned();
                on_output(text);
            }
        });

        Ok(id)
    }

    pub fn write_input(&self, session_id: &str, data: &str) -> PluginResult<()> {
        let mut guard = self
            .sessions
            .lock()
            .map_err(|_| PluginError::Terminal("Terminal lock poisoned".into()))?;
        let session = guard
            .get_mut(session_id)
            .ok_or_else(|| PluginError::NotFound(session_id.to_string()))?;
        session.writer.write_all(data.as_bytes())?;
        session.writer.flush()?;
        Ok(())
    }

    pub fn resize(&self, session_id: &str, cols: u16, rows: u16) -> PluginResult<()> {
        let guard = self
            .sessions
            .lock()
            .map_err(|_| PluginError::Terminal("Terminal lock poisoned".into()))?;
        let session = guard
            .get(session_id)
            .ok_or_else(|| PluginError::NotFound(session_id.to_string()))?;
        session
            .master
            .resize(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| PluginError::Terminal(e.to_string()))
    }
}

fn default_local_shell() -> String {
    if cfg!(windows) {
        std::env::var("COMSPEC").unwrap_or_else(|_| "powershell.exe".to_string())
    } else {
        std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".to_string())
    }
}
