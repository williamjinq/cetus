<p align="center"><img src="docs/logo.png" width="120" alt="Cetus logo" /></p>

<h1 align="center">Let your agents RSI on anything.</h1>

<p align="center">RSI 是递归自我改进。给 <strong>Cetus</strong> 一个目标，你的 agent 会连续几周持续推进、看结果，再改写自己的工作规则。关键决定由你批准，Mac 和 iPhone 都行。</p>

<p align="center">免费开源。支持 Claude Code、Codex、DeepSeek Harness、OpenCode、Grok Build、Kimi CLI、Antigravity 和内置 runtime。</p>

<p align="center"><a href="https://cetus.run">官方网站 · cetus.run</a></p>

<p align="center">
  <a href="https://github.com/williamjinq/cetus/releases/latest/download/Cetus.dmg"><img alt="下载 Cetus macOS 版" src="https://img.shields.io/badge/下载-Cetus-111111?style=for-the-badge&logo=apple" /></a>
</p>

<p align="center">
  <a href="https://github.com/williamjinq/cetus/releases/latest"><img alt="最新版本" src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fwilliamjinq%2Fcetus%2Fmain%2Fpackage.json&query=%24.version&prefix=v&label=release&color=blue" /></a>
  <a href="https://github.com/williamjinq/cetus/releases"><img alt="下载量" src="https://img.shields.io/github/downloads/williamjinq/cetus/total" /></a>
  <a href="https://github.com/williamjinq/cetus/stargazers"><img alt="GitHub Stars" src="https://img.shields.io/github/stars/williamjinq/cetus" /></a>
  <a href="LICENSE"><img alt="MIT 协议" src="https://img.shields.io/github/license/williamjinq/cetus" /></a>
</p>

<p align="center"><a href="./README.md">English</a> · <strong>简体中文</strong></p>

![一个示例 RSI 项目的七周：给自己试了六条新规则，留下四条，撤回两条，每周访问量从 700 涨到 1,240。示例数据。](docs/rsi.gif)

<p align="center"><sub>一个目标，七次周复盘。划掉的是试过又放弃的规则。示例数据。</sub></p>

## 两个循环

告诉 Cetus 你想让它负责什么，比如搜索流量、一个 repo 的健康度，或者你自己的 coding agent 的通过率。这就是一个 **RSI 项目**：一个 agent，连续几周对一个目标负责，同时跑两个循环。

1. **改进工作。** 每次运行都先看现状，跟进之前的事，再挑出眼下最重要的去做。
2. **改进自己。** 每周复盘自己的记录，最多试用一条新规则并定好检查日期。有帮助就留下，没帮助就撤回。

第二个循环才是 RSI。它改进的是写下来的工作方法，不是模型权重。

## 一个项目长什么样

每个项目有自己的页面：最新汇报、等你处理的事、agent 留下和放弃的规则，以及下一次什么会叫醒它。

![Cetus 里的一个 RSI 项目：批准请求，回放 agent 怎么改自己的规则，查看它自己定的日程和监控。示例数据。](docs/rsi-project.gif)

- **先批章程再开工。** 它先摸清现状，查不到的才问你，再交一份章程：成功标准、计划和日程。你点头后才开始日常运行。
- **什么时候醒由它定。** 它自己安排运行和跟进，还会写监控：不耗 token 的小检查，有新情况（比如构建挂了）才叫醒它。
- **边界由你定。** 默认自主，也可以改成先问再做或只出草稿。花钱或做不可撤销的事之前一定会问你。规则要求它不能放宽自己的限制，也不能为了数据好看去改指标的算法。
- **有要紧事才找你。** 审批和阻塞都进同一个收件箱。代码改动留在独立的分支和 worktree 里。
- **记忆就是普通文件。** `GOAL.md`、`METHOD.md`、`PLAYBOOK.md` 和工作日志，可以看、可以改，也可以放进 git。

目标可以是推动一个数字、维护好一个项目，或者处理持续进来的工作。要花几天到几周的事最合适。RSI 项目仍在 Beta：两个循环只在小的测试目标上跑过，还没有经过几个月的验证。

## 在哪都能点头

agent 再会自我改进，关键时候还是要等你拍板。项目需要决定时，**Cetus Remote** 会推送到你的 iPhone：看看它做了什么，批准或打回。对话也在手机上：通勤路上回个问题，用任意 runtime 开新任务，或打开刚生成的 CSV。

![iPhone 上的 Cetus Remote：RSI 审批和项目列表、项目页面，以及和 agent 的对话。示例数据。](docs/screenshot-iphone.png)

权限请求、提问和运行完成都会推送通知，普通权限在锁屏上就能批准或拒绝。手机扫码配对 Mac，全程端到端加密，中继服务器读不到你的对话。在 [App Store](https://apps.apple.com/app/cetus-remote/id6832189457) 免费下载。

## 你在用的 agent，放进一个 app

很多人同时开着好几个 agent：Claude Code 一个窗口，Codex 另一个，定时任务又在别处汇报。它们迟早会卡住，等一个权限、一句回答，或一次没人看的审阅。Cetus 把它们收进同一个 Mac app，计划、diff 和提问一目了然，随手就能处理。

![Cetus runtime 选择器：Claude Code、Codex、DeepSeek Harness、OpenCode、Grok Build、Kimi CLI、Antigravity 都在同一个 macOS app 里](docs/screenshot-runtime-picker.png)

- **所有 runtime 在一个窗口里。** 直接用你已经装好、登录好的 CLI。Cetus 复用它的登录、模型和工具，不用再配第二个账号。
- **在一个地方响应。** 权限请求、提问和计划都以卡片形式出现在对话里。agent 还在跑的时候也能插话纠偏，或者把下一条消息排进队列。
- **在一块看板上审阅。** 每个对话都是 **进行中 · 待审阅 · 已完成** 里的一张卡片。
- **并行但不打架。** 每个对话可以有独立的 git worktree，多个 agent 能同时改同一个仓库。

<details>
<summary>看一个任务从发出到批准</summary>

![选择 runtime、发出任务、回应权限请求、审批完成的工作](docs/cetus-demo.gif)

</details>

## 其它能力

其余能力，都是为了缩短你介入的时间。

### Threads：一眼看到你所有的会话

按工作区组织的信息流：发一条消息就开一个独立会话，`@` 哪个 runtime 就调哪个。任意 thread 都能直接展开在侧边，跟着角标就能跳到下一个等你的会话。

![Cetus Threads 视图](docs/screenshot-threads.png)

### Quick Launcher：一个快捷键，唤起任意 runtime

**同时按住左右 ⌘**，在任意 app 里都能直接唤出 agent。Cetus 会自动带上当前截图、前台 app、浏览器 URL 和选中文字（可随时移除），就地提问，不用切窗口，也不用解释自己在看什么。

![Cetus 快捷启动器演示](docs/quick-launcher.gif)

### Automations：定时任务也回到同一个地方

把任意 prompt 变成单次或周期任务（`at` / `every` / `cron` / `daily`），可以跑在任意 runtime 上。每次运行都在新的后台对话中完成，结果落到看板上等你审阅，而不是又在另一个客户端里汇报。

![Cetus 自动化任务演示](docs/automation.gif)

### 屏幕上下文：少解释一点

Cetus 采集画面、去重，并用 Apple Vision 在本地做 OCR，agent 能回忆屏幕上出现过什么。需手动开启，提供保留时长设置和排除 app 列表。

### 还有更多

- **并行方案**：一个 prompt 分出 N 个候选运行，留一个、归档其余
- 内置 runtime 支持 **30+ 模型供应商**，包括 Anthropic、OpenAI、Google、Bedrock、Ollama、LM Studio 和 OpenRouter

所有涉及屏幕、麦克风或其它 app 的能力都需要你手动开启，采集到的内容都存在你的 Mac 上。

## 立即使用

Cetus 支持 **Apple Silicon** Mac，需要 macOS 13 或更高版本，会自动更新。

1. [下载 Cetus.dmg](https://github.com/williamjinq/cetus/releases/latest/download/Cetus.dmg)，打开后把 Cetus 拖进「应用程序」。
2. 使用内置 runtime，或选择一个已安装并登录的 CLI，包括 `claude`、`codex`、`dsh`（DeepSeek Harness）或 `agy`（[Antigravity 配置](docs/antigravity.md)）。
3. 打开侧边栏的 **RSI**，给它一个目标；也可以在任意工作区里正常开始聊天。

> **早期版本：** Cetus 仍在快速迭代中。遇到问题或缺少某个工作流，欢迎[提 issue](https://github.com/williamjinq/cetus/issues)。

## 社区

⭐️ 给仓库点个 Star，第一时间收到新版本通知。想交流使用体验和建议，欢迎微信扫码加入群聊。

<p align="center"><img src="docs/cetus-community-wechat.jpg" width="280" alt="Cetus 社区微信群二维码" /></p>

<details>
<summary>友情链接</summary>

- [LINUX DO](https://linux.do) —— 有理想的新社区。

</details>

## 许可证

MIT
