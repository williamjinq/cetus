<p align="center"><img src="docs/logo.png" width="120" alt="Cetus logo" /></p>

<h1 align="center">Let your agents RSI on anything.</h1>

<p align="center">RSI is recursive self-improvement. Give <strong>Cetus</strong> a goal with a number. Your agents ship changes, check their own predictions, and rewrite the rules they work by. Runs on Claude Code, Codex, DeepSeek Harness, OpenCode, Grok Build, Kimi CLI, Antigravity, or the built-in runtime.</p>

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

<p align="center"><sub>Crossed-out rules are ones it tried and threw away. Example data.</sub></p>

## How it works

Tell Cetus what to take care of, such as search traffic, a repo's health, or the pass rate of your own coding agent. It starts an **RSI project**: an agent that is responsible for that goal for weeks, and runs two loops.

1. **It improves the work.** Each run looks at how things stand, follows up on earlier work, picks what matters most now, and does it.
2. **It improves itself.** At each weekly review it looks at its own record and may change one of its working rules. The new rule is a trial with a check date. If it does not help, it is reverted.

The second loop is what makes it RSI. The agent improves its written method, not the model's weights.

- **It decides when to wake up.** It sets its own schedule and follow-ups, and writes monitors: small checks that run without a model and wake it only when something new happens, like a failing build.
- **You approve the start.** It audits the current state, asks what it needs, and proposes a charter: what good looks like, a plan, and a schedule. Regular work begins once you approve.
- **You set the limits.** Autonomous by default, or switch it to ask first or draft only. It always asks before spending money or doing something it can't undo. It is told never to loosen its own limits, and never to change how its number is measured to look better.
- **It only interrupts when it matters.** Approvals and blockers land in one inbox, on your Mac and your iPhone. Code changes stay on their own branches, in separate worktrees.
- **Its memory is plain files.** `GOAL.md`, `METHOD.md`, `PLAYBOOK.md`, and a journal. Read them, edit them, or put them in git.

The goal can be a number to move, something to keep healthy, or a stream of work to handle. Work that takes days or weeks fits best. RSI projects are in beta: both loops have run on small test goals and are not yet proven over months.

## Why it lives in a desktop app

An agent that improves itself still waits on you. Claude Code, Codex, and DeepSeek Harness can work for an hour on their own. What slows them down is the person they are waiting on: a permission prompt, a clarifying question, a finished task that nobody has reviewed yet.

And that person is usually juggling several products. Claude Code in one window, Codex in another, scheduled jobs that each report back in a different client. Every switch costs attention, and every minute you don't notice an agent waiting is a minute it sits idle.

Some tools, like Superset, put different runtimes side by side, but in a TUI. A terminal is a fine place for an agent to run and a poor place for a person to read: everything is monospaced text, plans, diffs, and questions all look alike, and whatever scrolls off is gone.

Cetus is built for the human side of the loop: a real desktop app where every agent's work is easy to read, easy to answer, and easy to review.

![Cetus demo — pick a runtime, send a task, answer a permission prompt, and approve finished work](docs/cetus-demo.gif)

## One client for every runtime

![Cetus runtime picker — Claude Code, Codex, DeepSeek Harness, OpenCode, Grok Build, Kimi CLI, and Antigravity in one macOS app](docs/screenshot-runtime-picker.png)

- **Every runtime in one window.** Use the CLI you already have installed and signed in to. Cetus reuses its login, model, and tools, so there is no second account to set up.
- **One place to respond.** Permission prompts, questions, and plans from any runtime show up as cards in the conversation. Steer a running turn or queue the next message without waiting for it to finish.
- **One board for review.** Every conversation is a card in **In progress · Needs review · Done**. Finished work waits for you instead of scrolling away in a terminal.
- **Parallel without collisions.** Per-conversation git worktrees let several agents edit the same repo at once.

## Built around the same loop

Everything else in Cetus exists to make your part of the loop shorter.

### Threads — see all your sessions at once

A workspace feed where every message starts its own session, on whichever runtime you `@mention`. Open any thread docked beside the feed, and follow the activity badges to the next session that needs you.

![Cetus Threads view](docs/screenshot-threads.png)

### Quick Launcher — any runtime, one hotkey away

Hold **both ⌘ keys** to summon an agent over any app. Cetus brings along the current screenshot, frontmost app, browser URL, and selected text as removable context chips, so you can ask in place instead of switching windows and explaining what you are looking at.

![Cetus quick launcher demo](docs/quick-launcher.gif)

### Automations — scheduled work lands in the same place

Turn any prompt into a one-off or recurring job (`at` / `every` / `cron` / `daily`) on any runtime. Each run works in a fresh background conversation and lands on the board for review, instead of reporting back in yet another client.

![Cetus Automations demo](docs/automation.gif)

### Cetus Remote — your agents in your pocket

The iPhone companion shows the same chats as your Mac, grouped by the same folders. Approve a `git push` from the couch, answer an agent's question on the train, start a new task on any runtime and model, or open the CSV or report an agent just sent. Approvals, questions, and finished runs arrive as push notifications, and you can allow or deny an approval right from the lock screen. Drafts follow you between phone and desktop. The phone pairs with your Mac by QR code over an end-to-end encrypted link, so the relay in between can't read your chats.

Free on the [App Store](https://apps.apple.com/app/cetus-remote/id6832189457).

![Cetus Remote on iPhone: chat list, an approval, a new chat, a CSV artifact, and a morning brief](docs/screenshot-iphone.png)

### Less explaining

The less context you have to type, the faster you get back out of the loop.

- **Screen context.** Cetus captures frames, dedupes them, and OCRs them on-device with Apple Vision, so the agent can recall what was on screen. Opt-in, with retention controls and an excluded-apps list.

### And more

- **Parallel solutions**: fan one prompt into N candidate runs, keep one, archive the rest
- **30+ model providers** for the built-in runtime, including Anthropic, OpenAI, Google, Bedrock, Ollama, LM Studio, and OpenRouter

Every capability that touches your screen, mic, or apps is opt-in, and everything stays on your Mac.

## Get started

Cetus runs on **Apple Silicon** Macs with macOS 13 or later, and updates itself.

1. [Download Cetus.dmg](https://github.com/williamjinq/cetus/releases/latest/download/Cetus.dmg), open it, and move Cetus to Applications.
2. Use the built-in runtime, or pick an installed and signed-in CLI, including `claude`, `codex`, `dsh` (DeepSeek Harness), or `agy` ([Antigravity setup](docs/antigravity.md)).
3. Open **RSI** in the sidebar and give it a goal with a number, or start a normal chat in any workspace.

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
