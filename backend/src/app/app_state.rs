use super::{scheduler, AppHandle, AppState, Arc, CliInput, CliSteer, CliTurnHandle};

impl AppState {
    pub fn claude_session(
        &self,
        conv_id: &str,
    ) -> Option<cetus_bridge::cli_agent::ClaudeSessionHandle> {
        let mut sessions = self.claude_sessions.lock().unwrap();
        if sessions.get(conv_id).is_some_and(|s| !s.is_alive()) {
            sessions.remove(conv_id);
        }
        sessions.get(conv_id).cloned()
    }

    pub fn set_claude_session(
        &self,
        conv_id: String,
        session: cetus_bridge::cli_agent::ClaudeSessionHandle,
    ) {
        if let Some(old) = self
            .claude_sessions
            .lock()
            .unwrap()
            .insert(conv_id, session)
        {
            old.shutdown();
        }
    }

    pub fn kill_claude_session(&self, conv_id: &str) {
        if let Some(session) = self.claude_sessions.lock().unwrap().remove(conv_id) {
            session.shutdown();
        }
        self.cli_commands.lock().unwrap().remove(conv_id);
    }

    pub fn codex_session(
        &self,
        conv_id: &str,
    ) -> Option<cetus_bridge::cli_agent::CodexSessionHandle> {
        let mut sessions = self.codex_sessions.lock().unwrap();
        if sessions.get(conv_id).is_some_and(|s| !s.is_alive()) {
            sessions.remove(conv_id);
        }
        sessions.get(conv_id).cloned()
    }

    pub fn set_codex_session(
        &self,
        conv_id: String,
        session: cetus_bridge::cli_agent::CodexSessionHandle,
    ) {
        if let Some(old) = self.codex_sessions.lock().unwrap().insert(conv_id, session) {
            old.shutdown();
        }
    }

    pub fn kill_codex_session(&self, conv_id: &str) {
        if let Some(session) = self.codex_sessions.lock().unwrap().remove(conv_id) {
            session.shutdown();
        }
        self.cli_commands.lock().unwrap().remove(conv_id);
    }

    pub fn acp_session(&self, conv_id: &str) -> Option<cetus_bridge::cli_agent::AcpSessionHandle> {
        let mut sessions = self.acp_sessions.lock().unwrap();
        if sessions
            .get(conv_id)
            .is_some_and(|session| !session.is_alive())
        {
            sessions.remove(conv_id);
        }
        sessions.get(conv_id).cloned()
    }

    pub fn set_acp_session(
        &self,
        conv_id: String,
        session: cetus_bridge::cli_agent::AcpSessionHandle,
    ) {
        if let Some(old) = self.acp_sessions.lock().unwrap().insert(conv_id, session) {
            old.shutdown();
        }
    }

    pub fn kill_acp_session(&self, conv_id: &str) {
        if let Some(session) = self.acp_sessions.lock().unwrap().remove(conv_id) {
            session.shutdown();
        }
        self.cli_commands.lock().unwrap().remove(conv_id);
    }

    /// End everything a conversation has running: its turn, its agent, and
    /// every background job the agent started, dev servers included. Returns
    /// how many background jobs were stopped. For deleting, and for archiving
    /// through [`Self::stop_for_archive`]; a
    /// session that is only being recreated leaves its jobs alone.
    pub async fn stop_conversation(&self, conv_id: &str) -> usize {
        let leftovers = self.background.take(conv_id);
        self.end_agent(conv_id);
        leftovers.stop().await
    }

    /// End a conversation's turn and agent, leaving its background jobs up.
    /// They stay tracked, so deleting the chat later still stops them.
    fn end_agent(&self, conv_id: &str) {
        self.abort_cli_turn(conv_id);
        self.kill_claude_session(conv_id);
        self.kill_codex_session(conv_id);
        self.kill_acp_session(conv_id);
    }

    /// What archiving ends: always the agent, and its background jobs too
    /// unless the user turned that off. Returns how many jobs were stopped.
    pub async fn stop_for_archive(&self, conv_id: &str) -> usize {
        // Its side chats go out of reach with it.
        for side in self.store.list_side_chats(conv_id).unwrap_or_default() {
            self.end_agent(&side.id);
        }
        if crate::auto_archive::load_settings(&self.store).stop_jobs {
            self.stop_conversation(conv_id).await
        } else {
            self.end_agent(conv_id);
            0
        }
    }

    /// Whether any agent process may be alive.
    pub fn has_cli_sessions(&self) -> bool {
        !self.claude_sessions.lock().unwrap().is_empty()
            || !self.codex_sessions.lock().unwrap().is_empty()
            || !self.acp_sessions.lock().unwrap().is_empty()
            || self.any_turn_active()
    }

    pub fn kill_all_cli_sessions(&self) {
        for (_, session) in self.claude_sessions.lock().unwrap().drain() {
            session.shutdown();
        }
        for (_, session) in self.codex_sessions.lock().unwrap().drain() {
            session.shutdown();
        }
        for (_, session) in self.acp_sessions.lock().unwrap().drain() {
            session.shutdown();
        }
        self.cli_commands.lock().unwrap().clear();
    }

    pub fn cache_cli_commands(&self, conv_id: &str, commands: Vec<serde_json::Value>) {
        self.cli_commands
            .lock()
            .unwrap()
            .insert(conv_id.to_string(), commands);
    }

    pub fn cache_cli_command_catalog(&self, key: &str, commands: Vec<serde_json::Value>) {
        self.cli_command_catalogs
            .lock()
            .unwrap()
            .insert(key.to_string(), commands);
    }

    pub fn cli_command_catalog(&self, key: &str) -> Option<Vec<serde_json::Value>> {
        self.cli_command_catalogs.lock().unwrap().get(key).cloned()
    }

    pub fn cli_commands(&self, conv_id: &str) -> Vec<serde_json::Value> {
        self.cli_commands
            .lock()
            .unwrap()
            .get(conv_id)
            .cloned()
            .unwrap_or_default()
    }

    /// Register a CLI-backend turn for `conv_id`, returning its kill switch,
    /// the stdin-lines receiver, and the pending-steer counter for the runner.
    /// Errors when a turn is already running — one turn per conversation.
    #[allow(clippy::type_complexity)]
    pub fn begin_cli_turn(
        &self,
        conv_id: &str,
    ) -> Result<
        (
            Arc<tokio::sync::Notify>,
            tokio::sync::mpsc::UnboundedReceiver<CliInput>,
            Arc<std::sync::atomic::AtomicUsize>,
            Arc<std::sync::atomic::AtomicBool>,
        ),
        String,
    > {
        let mut turns = self.cli_turns.lock().unwrap();
        if turns.contains_key(conv_id) {
            return Err("agent is already running for this conversation".to_string());
        }
        let notify = Arc::new(tokio::sync::Notify::new());
        let (tx, rx) = tokio::sync::mpsc::unbounded_channel();
        let steer_pending = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let closing = Arc::new(std::sync::atomic::AtomicBool::new(false));
        turns.insert(
            conv_id.to_string(),
            CliTurnHandle {
                kill: notify.clone(),
                input: tx,
                steer_pending: steer_pending.clone(),
                done: Arc::new(tokio::sync::Notify::new()),
                closing: closing.clone(),
            },
        );
        Ok((notify, rx, steer_pending, closing))
    }

    /// Clear a finished CLI turn's registration and wake anyone waiting on
    /// its settlement (`cli_interrupt_turn`).
    pub fn end_cli_turn(&self, conv_id: &str) {
        if let Some(h) = self.cli_turns.lock().unwrap().remove(conv_id) {
            h.done.notify_one();
        }
    }

    /// Whether a CLI turn is currently registered for this conversation
    /// (running or still settling). Gates runtime switching: rebinding the
    /// backend mid-turn would route the next steer/prompt into the wrong
    /// CLI's stdin.
    pub fn cli_turn_active(&self, conv_id: &str) -> bool {
        self.cli_turns.lock().unwrap().contains_key(conv_id)
    }

    /// Whether any agent turn is in flight, on any runtime. A relaunch would
    /// cut it down mid-run, so the idle update restart waits for this to clear.
    pub fn any_turn_active(&self) -> bool {
        !self.cli_turns.lock().unwrap().is_empty()
    }

    /// Count a turn dispatch for this conversation and return the new
    /// generation. A scheduled auto-retry snapshots this and gives way when
    /// the generation moved on before it fired (something else dispatched).
    pub fn bump_cli_dispatch(&self, conv_id: &str) -> u64 {
        let mut map = self.cli_auto_retry.lock().unwrap();
        let entry = map.entry(conv_id.to_string()).or_default();
        entry.generation += 1;
        entry.generation
    }

    /// Current dispatch generation (see `bump_cli_dispatch`).
    pub fn cli_dispatch_generation(&self, conv_id: &str) -> u64 {
        self.cli_auto_retry
            .lock()
            .unwrap()
            .get(conv_id)
            .map(|entry| entry.generation)
            .unwrap_or(0)
    }

    /// Record one more auto-retry attempt; returns the 1-based attempt number,
    /// or None once `max` consecutive attempts have been spent.
    pub fn next_cli_auto_retry(&self, conv_id: &str, max: u32) -> Option<u32> {
        let mut map = self.cli_auto_retry.lock().unwrap();
        let entry = map.entry(conv_id.to_string()).or_default();
        if entry.attempts >= max {
            return None;
        }
        entry.attempts += 1;
        Some(entry.attempts)
    }

    /// Reset the consecutive auto-retry counter (a turn settled without a
    /// transient error, so the next failure starts a fresh retry budget).
    pub fn reset_cli_auto_retry(&self, conv_id: &str) {
        if let Some(entry) = self.cli_auto_retry.lock().unwrap().get_mut(conv_id) {
            entry.attempts = 0;
        }
    }

    /// Return the settlement signal only when a registered turn has already
    /// emitted `agent_end`. Native steer is no longer valid in this narrow
    /// phase; callers should wait and dispatch a normal next turn instead.
    pub fn cli_turn_done_if_closing(&self, conv_id: &str) -> Option<Arc<tokio::sync::Notify>> {
        let turns = self.cli_turns.lock().unwrap();
        let handle = turns.get(conv_id)?;
        handle
            .closing
            .load(std::sync::atomic::Ordering::SeqCst)
            .then(|| handle.done.clone())
    }

    /// Fire the kill switch of a running CLI turn. No-op when idle.
    pub fn abort_cli_turn(&self, conv_id: &str) {
        if let Some(h) = self.cli_turns.lock().unwrap().get(conv_id) {
            h.kill.notify_one();
        }
    }

    /// Kill a running CLI turn and hand back its settlement signal (fired by
    /// `end_cli_turn` after the outcome persisted). None when no turn is
    /// running — the caller should dispatch normally instead.
    pub fn cli_interrupt_turn(&self, conv_id: &str) -> Option<Arc<tokio::sync::Notify>> {
        let turns = self.cli_turns.lock().unwrap();
        let h = turns.get(conv_id)?;
        h.kill.notify_one();
        Some(h.done.clone())
    }

    /// Try to inject a steer user message into a running CLI turn's stdin.
    ///  - `Idle`: no turn is running — dispatch a fresh turn.
    ///  - `Closing`: the turn already emitted `agent_end` (its stdin is dead) —
    ///    the caller should wait on the returned settlement signal, then
    ///    redispatch the prompt as a fresh resuming turn. This catches the
    ///    follow-up queue's flush, which fires on exactly that `agent_end` while
    ///    the turn is still registered (unregistration trails persistence).
    ///  - `Steered`: injected into a live turn.
    pub fn cli_steer(&self, conv_id: &str, line: String, message: serde_json::Value) -> CliSteer {
        let turns = self.cli_turns.lock().unwrap();
        let Some(h) = turns.get(conv_id) else {
            return CliSteer::Idle;
        };
        if h.closing.load(std::sync::atomic::Ordering::SeqCst) {
            return CliSteer::Closing(h.done.clone());
        }
        // Count first: the runner must never see the message on stdin while
        // the counter still reads zero (it would close the turn on `result`
        // with the steer unread).
        h.steer_pending
            .fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        if h.input.send(CliInput::Steer { line, message }).is_ok() {
            CliSteer::Steered
        } else {
            // Receiver gone (child exited between the closing check and the
            // send) — treat as closing so the prompt still lands.
            CliSteer::Closing(h.done.clone())
        }
    }

    /// Write one line into a running CLI turn's stdin (a control_response
    /// answering a permission prompt or AskUserQuestion).
    pub fn cli_send_input(&self, conv_id: &str, line: String) -> Result<(), String> {
        let turns = self.cli_turns.lock().unwrap();
        let Some(h) = turns.get(conv_id) else {
            return Err("no running agent turn for this conversation".to_string());
        };
        h.input
            .send(CliInput::Line(line))
            .map_err(|_| "the agent turn already ended".to_string())
    }

    pub async fn set_active_conversation(&self, conv_id: Option<String>) {
        *self.active_conversation.lock().await = conv_id;
    }

    pub async fn active_conversation(&self) -> Option<String> {
        self.active_conversation.lock().await.clone()
    }

    pub fn handle(&self) -> &AppHandle {
        &self.handle
    }

    /// Bundle the dependencies the background scheduler needs into a cheap,
    /// `'static`-friendly clone (shares the live pi pool and store).
    pub fn scheduler_ctx(&self) -> scheduler::SchedulerCtx {
        scheduler::SchedulerCtx {
            store: self.store.clone(),
            inflight: self.inflight.clone(),
            handle: self.handle.clone(),
            default_workspace: self.default_workspace.clone(),
        }
    }
}
