<p align="center"><img src="docs/logo.png" width="120" alt="Cetus logo" /></p>

<h1 align="center">Let your agents RSI on anything.</h1>

<p align="center">RSI 是递归自我改进。给 <strong>Cetus</strong> 一个带数字的目标，你的 agent 会自己交付改动、检验自己的预测，再改写自己的工作规则。支持 Claude Code、Codex、DeepSeek Harness、OpenCode、Grok Build、Kimi CLI、Antigravity 和内置 runtime。</p>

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

<p align="center"><sub>划掉的是试过又撤回的规则。示例数据。</sub></p>

## 它怎么工作

告诉 Cetus 你想让它负责什么，比如搜索流量、一个 repo 的健康状况，或者你自己那个 coding agent 的通过率。它会启动一个 **RSI 项目**：一个连续几周对这个目标负责的 agent，同时跑两个循环。

1. **改进工作。** 每次运行都先看现状，跟进之前的事，再挑出眼下最重要的去做。
2. **改进自己。** 每周复盘时，它会看自己的记录，可以改一条自己的工作规则。新规则先试用，写明哪天检查。没有帮助就撤回。

第二个循环才是 RSI。它改进的是写下来的工作方法，不是模型权重。

- **什么时候醒由它定。** 它自己安排日程和跟进，还会写监控：不用模型的小检查，有新情况（比如构建挂了）才叫醒它。
- **开工要你批准。** 它先摸清现状，问清需要什么，再提出一份章程：做到什么样算好、计划和节奏。你批准后才开始日常工作。
- **边界由你定。** 默认自主，也可以改成先问再做或只出草稿。花钱或做不可撤销的事之前一定会问你。规则要求它不能放宽自己的限制，也不能为了好看去改指标的算法。
- **有要紧事才找你。** 审批和阻塞都进同一个收件箱，Mac 和 iPhone 上都能处理。代码改动留在独立的分支和 worktree 里。
- **记忆就是普通文件。** `GOAL.md`、`METHOD.md`、`PLAYBOOK.md` 和工作日志，可以看、可以改，也可以放进 git。

目标可以是推动一个数字、维护好一样东西，或者处理一类持续进来的工作。要花几天到几周的事最合适。RSI 项目目前是 Beta：两个循环都在小的测试目标上跑过，还没有经过几个月的验证。

## 为什么做成桌面 app

会自我改进的 agent，还是要等你。Claude Code、Codex、DeepSeek Harness 都能自己连续干一个小时。真正拖慢它们的，是它们在等的那个人：一个权限请求、一个澄清问题、一个做完了却还没人审阅的任务。

而这个人通常同时在用好几个产品：Claude Code 开一个窗口，Codex 开另一个，定时任务各自在不同的客户端里汇报结果。每切换一次都要消耗注意力；agent 在等你而你没注意到的每一分钟，它都在空转。

也有像 Superset 这样把不同 runtime 放到一起的工具，但它是 TUI。终端很适合 agent 运行，却不适合人阅读：所有内容都是等宽文字，计划、diff 和提问看起来都差不多，滚出屏幕就找不回来了。

Cetus 是为环里"人"这一侧做的：一个真正的桌面 app，让每个 agent 的工作都容易读、容易回应、容易审阅。

![Cetus 操作演示 —— 选择 runtime、发出任务、回应权限请求、审批完成的工作](docs/cetus-demo.gif)

## 一个客户端，接住所有 runtime

![Cetus runtime 选择器 —— Claude Code、Codex、DeepSeek Harness、OpenCode、Grok Build、Kimi CLI、Antigravity 都在同一个 macOS app 里](docs/screenshot-runtime-picker.png)

- **所有 runtime 在一个窗口里。** 直接用你已经装好、登录好的 CLI。Cetus 复用它的登录、模型和工具，不用再配第二个账号。
- **在一个地方响应。** 任何 runtime 的权限请求、提问和计划，都以卡片形式出现在对话里。turn 还在跑也能插话引导，或者把下一条消息排进队列。
- **在一块看板上审阅。** 每个对话都是 **进行中 · 待审阅 · 已完成** 里的一张卡片。做完的工作会等着你，不会在终端里被滚走。
- **并行但不打架。** 每个对话可以有独立的 git worktree，多个 agent 能同时改同一个仓库。

## 围绕同一个环做的能力

Cetus 的其它能力，都是为了缩短你在环里的那一段。

### Threads：一眼看到你所有的会话

一个以工作区为单位的信息流：每发一条消息就开一个独立会话，`@` 哪个 runtime 就用哪个。任意 thread 都能停靠在信息流旁边打开，跟着活动角标就能跳到下一个需要你的会话。

![Cetus Threads 视图](docs/screenshot-threads.png)

### Quick Launcher：一个快捷键，唤起任意 runtime

**同时按住左右 ⌘**，即可在任意 app 之上唤出 agent。Cetus 会把当前截图、前台 app、浏览器 URL 和选中文字作为可移除的 context 一起带进来，让你就地提问，不必切窗口、也不必先解释自己在看什么。

![Cetus 快捷启动器演示](docs/quick-launcher.gif)

### Automations：定时任务也回到同一个地方

把任意 prompt 变成单次或周期任务（`at` / `every` / `cron` / `daily`），可以跑在任意 runtime 上。每次运行都在新的后台对话中完成，结果落到看板上等你审阅，而不是又在另一个客户端里汇报。

![Cetus 自动化任务演示](docs/automation.gif)

### Cetus Remote：把 agent 装进口袋

iPhone 端和 Mac 上看到的是同一批对话，按同样的文件夹分组。窝在沙发上就能批准一次 `git push`，在地铁上回答 agent 的提问，用任意 runtime 和模型开一个新任务，或者直接打开 agent 刚发来的 CSV、报告。权限审批、提问和运行完成都会以推送通知送达，锁屏上就能直接允许或拒绝一次审批。草稿在手机和电脑之间同步。手机扫码就能和 Mac 配对，全程端到端加密，中间的中继服务器读不到你的对话。

在 [App Store](https://apps.apple.com/app/cetus-remote/id6832189457) 免费下载。

![iPhone 上的 Cetus Remote：会话列表、权限审批、新建对话、CSV 文件和晨间简报](docs/screenshot-iphone.png)

### 少解释一点

需要你手动交代的上下文越少，你就越快能离开这个环。

- **屏幕上下文。** Cetus 采集画面、去重，并用 Apple Vision 在本地做 OCR，agent 能回忆屏幕上出现过什么。需手动开启，提供保留时长设置和排除 app 列表。

### 还有更多

- **并行方案**：一个 prompt 分出 N 个候选运行，留一个、归档其余
- 内置 runtime 支持 **30+ 模型供应商**，包括 Anthropic、OpenAI、Google、Bedrock、Ollama、LM Studio 和 OpenRouter

所有涉及屏幕、麦克风或其它 app 的能力都需要你手动开启，数据都留在你的 Mac 上。

## 立即使用

Cetus 支持 **Apple Silicon** Mac，需要 macOS 13 或更高版本，会自动更新。

1. [下载 Cetus.dmg](https://github.com/williamjinq/cetus/releases/latest/download/Cetus.dmg)，打开后把 Cetus 拖进「应用程序」。
2. 使用内置 runtime，或选择一个已安装并登录的 CLI，包括 `claude`、`codex`、`dsh`（DeepSeek Harness）或 `agy`（[Antigravity 配置](docs/antigravity.md)）。
3. 打开侧边栏的 **RSI**，给它一个带数字的目标；也可以在任意工作区里正常开始聊天。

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
