<p align="center"><img src="docs/logo.png" width="120" alt="Cetus logo" /></p>

<h1 align="center">Let your agents RSI on anything.</h1>

<p align="center">RSI is recursive self-improvement. Hand <strong>Cetus</strong> a goal. For weeks, your agent does the work, checks what worked, and rewrites the rules it works by. You approve what matters, from your Mac or your iPhone.</p>

<p align="center">Free, open-source Mac app. Runs on Claude Code, Codex, DeepSeek Harness, OpenCode, Grok Build, Kimi CLI, Antigravity, or the built-in runtime.</p>

<p align="center"><a href="https://cetus.run">Official website · cetus.run</a></p>

<p align="center">
  <a href="https://github.com/williamjinq/cetus/releases/latest/download/Cetus.dmg"><img alt="Download Cetus for macOS" src="https://img.shields.io/badge/Download-Cetus-111111?style=for-the-badge&logo=apple" /></a>
</p>

<p align="center">
  <a href="https://github.com/williamjinq/cetus/releases/latest"><img alt="Latest release" src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fwilliamjinq%2Fcetus%2Fmain%2Fpackage.json&query=%24.version&prefix=v&label=release&color=blue" /></a>
  <a href="https://github.com/williamjinq/cetus/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/williamjinq/cetus/total" /></a>
  <a href="https://github.com/williamjinq/cetus/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/williamjinq/cetus" /></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/williamjinq/cetus" /></a>
</p>

<p align="center"><strong>English</strong> · <a href="./README.zh-CN.md">简体中文</a></p>

![An example RSI project over seven weeks: it tries six new rules for itself, keeps four, reverts two, and weekly visits go from 700 to 1,240. Example data.](docs/rsi.gif)

<p align="center"><sub>One goal, seven weekly reviews. Crossed-out rules are ones it tried and dropped. Example data.</sub></p>

## Two loops

Give Cetus a goal: search traffic, a repo's health, or your coding agent's pass rate. That starts an **RSI project**: one agent on one goal for weeks. It runs two loops.

1. **It improves the work.** Each run looks at how things stand, follows up on earlier work, picks what matters most now, and does it.
2. **It improves itself.** Once a week it reviews its own runs and may put one new rule on trial, with a check date. If the rule helps, it stays. If not, it is reverted.

The second loop is what makes it RSI. What improves is the agent's written method, not the model's weights.

## What a project looks like

Every project has a page: the latest report, what is waiting on you, the rules the agent has kept and dropped, and what wakes it up next.

![An RSI project in Cetus: approve a request, replay how the agent changed its own rules, and see the schedule and monitors it set. Example data.](docs/rsi-project.gif)

- **You approve the start.** The agent checks where things stand, asks what it can't find out, and proposes a charter: what good looks like, a plan, and a schedule. Regular work waits for your yes.
- **It decides when to wake up.** It sets its own runs and follow-ups. It also writes monitors: small shell checks that use no tokens and wake it only when something new happens, like a failing build.
- **You set the limits.** Autonomous by default, or set it to ask first or draft only. It always asks before spending money or doing anything it can't undo. It is told never to loosen its own limits, and never to change how a number is measured to look better.
- **It stays out of your way.** Approvals and blockers land in one inbox. Code changes stay on separate branches, in their own worktrees.
- **Its memory is plain files.** `GOAL.md`, `METHOD.md`, `PLAYBOOK.md`, and a journal. Read them, edit them, or put them in git.

The goal can be a number to move, something to keep healthy, or work that keeps coming in. Work that takes days or weeks fits best. RSI projects are in beta: both loops have run on small test goals and are not yet proven over months.

## Approve from your iPhone

An agent that improves itself still waits on you. When a project needs a decision, **Cetus Remote** brings it to your iPhone: read what the agent did, approve it, or send it back. Your chats are there too. Answer a question on the train, start a task on any runtime, or open the CSV an agent just made.

![Cetus Remote on iPhone: RSI approvals and projects, one project's page, and chats with your agents. Example data.](docs/screenshot-iphone.png)

Permission requests, questions, and finished runs arrive as push notifications. You can allow or deny ordinary permission prompts from the lock screen. Pair by QR code over an end-to-end encrypted link so the relay can't read your chats. Free on the [App Store](https://apps.apple.com/app/cetus-remote/id6832189457).

## One app for the agents you already use

Claude Code in one window, Codex in another, scheduled jobs reporting somewhere else. Sooner or later each one stops at a permission prompt, a question, or a finished task nobody has reviewed. Cetus brings them into one Mac app where plans, diffs, and questions are easy to tell apart and answer.

![Cetus runtime picker: Claude Code, Codex, DeepSeek Harness, OpenCode, Grok Build, Kimi CLI, and Antigravity in one macOS app](docs/screenshot-runtime-picker.png)

- **Every runtime in one window.** Use the CLI you already have installed and signed in to. Cetus reuses its login, model, and tools, so there is no second account to set up.
- **One place to respond.** Permission prompts, questions, and plans show up as cards in the conversation. Steer a running turn or queue the next message without waiting for it to finish.
- **One board for review.** Every conversation is a card in **In progress · Needs review · Done**.
- **Parallel without collisions.** Per-conversation git worktrees let several agents edit the same repo at once.

<details>
<summary>Watch a task go from prompt to approval</summary>

![Pick a runtime, send a task, answer a permission prompt, and approve finished work](docs/cetus-demo.gif)

</details>

## The rest of the app

Everything else shortens your part of the loop.

### Threads: all your sessions at once

A workspace feed where every message starts its own session, on whichever runtime you `@mention`. Open any thread docked beside the feed, and follow the activity badges to the next session that needs you.

![Cetus Threads view](docs/screenshot-threads.png)

### Quick Launcher: any runtime, one hotkey away

Hold **both ⌘ keys** to open an agent over any app. Cetus attaches the current screenshot, frontmost app, browser URL, and selected text as removable chips. Ask in place instead of switching windows to explain what you see.

![Cetus quick launcher demo](docs/quick-launcher.gif)

### Automations: scheduled work lands in the same place

Turn any prompt into a one-off or recurring job (`at` / `every` / `cron` / `daily`) on any runtime. Each run starts a fresh background conversation and lands on your review board.

![Cetus Automations demo](docs/automation.gif)

### Screen context: less to explain

Cetus captures frames, dedupes them, and OCRs them on-device with Apple Vision, so the agent can recall what was on screen. Opt-in, with retention controls and an excluded-apps list.

### And more

- **Parallel solutions**: fan one prompt into N candidate runs, keep one, archive the rest
- **30+ model providers** for the built-in runtime, including Anthropic, OpenAI, Google, Bedrock, Ollama, LM Studio, and OpenRouter

Screen, mic, and app access are all opt-in, and what they capture is stored on your Mac.

## Get started

Cetus runs on **Apple Silicon** Macs with macOS 13 or later, and updates itself.

1. [Download Cetus.dmg](https://github.com/williamjinq/cetus/releases/latest/download/Cetus.dmg), open it, and move Cetus to Applications.
2. Use the built-in runtime, or pick an installed and signed-in CLI, including `claude`, `codex`, `dsh` (DeepSeek Harness), or `agy` ([Antigravity setup](docs/antigravity.md)).
3. Open **RSI** in the sidebar and give it a goal, or start a normal chat in any workspace.

> **Early release:** Cetus is under active development. Please [open an issue](https://github.com/williamjinq/cetus/issues) if something breaks or a workflow is missing.

## Community

⭐️ Star the repo to get notified about new releases. To share feedback, scan the QR code with WeChat to join the group chat.

<p align="center"><img src="docs/cetus-community-wechat.jpg" width="280" alt="WeChat QR code for the Cetus community group" /></p>

<details>
<summary>Friendly links</summary>

- [LINUX DO](https://linux.do) — A community of idealists.

</details>

## License

MIT
