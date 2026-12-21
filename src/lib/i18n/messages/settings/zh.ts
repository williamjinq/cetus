export const zh = {
  "search.placeholder": "搜索设置…",
  "search.clear": "清除搜索",
  "search.empty": "没有匹配的设置",

  "appearance.wallpaper.label": "背景图片",
  "appearance.wallpaper.description":
    "上传图片作为首页和聊天背景。支持 JPG、PNG、WebP，最大 20 MB，仅保存在本机。",
  "appearance.wallpaper.preview": "聊天背景预览",
  "appearance.wallpaper.upload": "上传图片",
  "appearance.wallpaper.replace": "更换图片",
  "appearance.wallpaper.remove": "移除",
  "appearance.wallpaper.saving": "保存中…",
  "appearance.wallpaper.fade": "背景淡化",
  "appearance.wallpaper.uploadError":
    "图片保存失败。请选择 20 MB 以内的有效 JPG、PNG 或 WebP 图片，并检查可用存储空间。",
  "appearance.wallpaper.saveError": "背景设置保存失败，请重试。",

  "models.model.reasoningHint":
    "有推理力度参数的模型请打开“推理”，然后勾选端点支持的档位。每个档位默认按档位名发送，也可填 token 覆盖（比如把档位映射到只认 low/medium/high 的端点）。“格式”选你的供应商期望的 effort 字段形态；未启用的档位会自动就近钳制到启用档。",
  "models.model.format": "格式",
  "models.model.reasoning": "推理",
  "nav.models": "模型",
  "models.title": "模型",
  "models.description":
    "配置 DeepSeek API 密钥（保存在系统钥匙串中，同时用于内置网页搜索与自动标题），或添加自定义 OpenAI 兼容模型供应商。",
  "models.deepseek.hint":
    "密钥保存在系统钥匙串中。保存后会重启 pi 子进程，新密钥即刻生效。",
  "models.custom.title": "自定义供应商",
  "models.custom.description":
    "添加你自己的 OpenAI 兼容模型供应商——填入 Base URL、API key 和模型 id，即可在会话的模型选择器里和 DeepSeek 一起使用。",
  "models.empty": "还没有自定义供应商。",
  "models.add": "添加供应商",
  "models.noKey": "未配 key",
  "models.footnote":
    "后台任务（自动标题）在配置了 DeepSeek key 时用 DeepSeek，否则用你的第一个自定义供应商。",
  "models.name.label": "名称",
  "models.name.placeholder": "OpenRouter、我的 vLLM 机器……",
  "models.baseUrl.label": "Base URL",
  "models.baseUrl.hint": "OpenAI 兼容端点，不带 /chat/completions。",
  "models.key.label": "API key",
  "models.key.placeholder": "sk-…（本地端点可留空）",
  "models.key.keepStored": "••••••••（已保存——输入即替换）",
  "models.models.label": "模型",
  "models.model.idPlaceholder": "模型 id",
  "models.model.namePlaceholder": "显示名（可选）",
  "models.model.vision": "视觉",
  "models.model.visionHint":
    "支持图片输入的模型请打开“视觉”——附件将直接发给模型。",
  "models.model.pricingLabel": "单价（$/1M tok，可选）",
  "models.model.inputPrice": "输入",
  "models.model.outputPrice": "输出",
  "models.model.cacheReadPrice": "缓存读取",
  "models.model.add": "添加模型",
  "page.title": "设置",

  "group.general": "通用",
  "group.intelligence": "智能",
  "group.inputCapture": "输入与采集",
  "group.app": "应用",
  "group.data": "数据",
  "nav.general": "通用",
  "nav.runtimes": "Runtime",
  "nav.remote": "远程访问",
  "general.title": "通用",
  "remote.title": "远程访问",
  "remote.description":
    "用 Cetus iPhone App 或另一台 Mac 继续这台 Mac 上的对话，全程端到端加密。",
  "remote.enable": "允许远程访问",
  "remote.enableDescription":
    "让已配对的 iPhone 通过 Cetus 中转（只转发密文）连到这台 Mac；装了 Tailscale 时也可直连。",
  "remote.keepAwake.label": "远程访问开启时保持 Mac 唤醒",
  "remote.keepAwake.description":
    "手机伴侣开启期间阻止 Mac 进入睡眠，确保手机随时能连上这台 Mac。屏幕仍会正常关闭并锁定。",
  "remote.ready": "Tailnet 地址已就绪",
  "remote.localOnly": "本地服务已就绪",
  "remote.scanHint": "首次扫描二维码完成配对，之后手机会保留已认证的会话。",
  "remote.phoneRequirement":
    "手机需安装 Tailscale App，并登录与这台 Mac 相同的 tailnet。",
  "remote.proxyHint":
    "手机开着代理（Clash、Shadowrocket、Surge 等）时，请先把 *.ts.net 设为直连——fake-IP DNS 会劫持 Tailscale 域名，导致配对页面打不开。",
  "remote.app.title": "配对 iPhone 或另一台 Mac",
  "remote.app.hint": "用 iPhone 上的 Cetus App 扫描此码，或把链接复制到另一台 Mac 的「设置 → 远程 → 其他 Mac」。每个码只能用一次，15 分钟后失效。",
  "remote.app.copy": "复制配对链接",
  "remote.relay.connected": "已连接中转",
  "remote.relay.connecting": "正在连接中转…",
  "remote.relay.error": "中转连不上：{error}",
  "remote.devices.title": "已配对的 iPhone",
  "remote.devices.empty": "还没有配对的 iPhone。",
  "remote.devices.online": "在线",
  "remote.devices.lastSeen": "上次在线 {when}",
  "remote.devices.revoke": "撤销",
  "remote.lan.label": "允许同一网络内直连",
  "remote.lan.description":
    "同一 Wi-Fi 下的其他 Mac 和 iPhone 会直接连到这台 Mac，不经过中继。通信依旧端到端加密。",
  "remote.macs.title": "其他 Mac",
  "remote.macs.description":
    "在这里使用另一台 Mac 上运行的 Agent。和你的 iPhone 配对过的 Mac 会自动互联；否则在那台 Mac 上打开上方的远程访问并复制配对链接，粘贴到下面即可。它的对话会以它的名字出现在侧边栏里。移除一台 Mac 或撤销一台设备，会把它从你所有的 Mac 上移除。",
  "remote.macs.pair": "配对",
  "remote.macs.paired": "已与 {name} 配对",
  "remote.macs.remove": "移除",
  "remote.macs.retry": "重试",
  "remote.macs.connecting": "连接中…",
  "remote.macs.offline": "离线",
  "remote.macs.onlineVia": "在线 · {via} · {ms} ms",
  "remote.macs.via.lan": "局域网",
  "remote.macs.via.tailscale": "Tailscale",
  "remote.macs.via.relay": "中继",
  "remote.browser.title": "浏览器访问（Tailscale）",
  "remote.copy": "复制配对链接",
  "remote.rotate": "撤销手机访问",
  "remote.security":
    "远程端只开放对话功能；API Key、终端控制、本地文件浏览和 Cetus 设置仍只保留在这台 Mac 上。",
  "general.description": "语言和应用级基础设置。",
  "runtimes.title": "Runtime",
  "runtimes.description":
    "选择哪些编程智能体显示在 Runtime 选择器中，并按你的偏好调整顺序。顺序同时决定 ⌃1…⌃9 快捷键：谁排在上面谁拿到靠前的键位，preset 也参与排序。",
  "runtimes.builtIn": "内置",
  "runtimes.lastEnabled": "至少需要保留一个 Runtime",
  "runtimes.installed": "已安装",
  "runtimes.notInstalled": "未安装",
  "runtimes.codexNotSignedIn": "未登录",
  "runtimes.codexNotSignedIn.hint":
    "已安装 Codex 但没有可用凭据——请在终端运行 codex login，否则会话会报缺少 OPENAI_API_KEY 的错误。Codex 桌面应用的登录不共享给 CLI。",
  "diagnostics.label": "诊断信息",
  "diagnostics.description":
    "复制一份脱敏报告（版本、PATH、运行时状态、最近日志），反馈问题时附上。",
  "diagnostics.copy": "复制报告",
  "diagnostics.copied": "已复制",
  "runtimes.dragToReorder": "拖拽排序",
  "runtimes.shortcutHint": "该位置的快捷键——调整顺序会跟着变",
  "runtimes.enabled": "启用 {runtime}",
  "runtimes.behavior.title": "Runtime 行为",
  "runtimes.behavior.description":
    "适用于外部 CLI 与 ACP Runtime 的共享执行设置。",
  "general.autoSortConversations.label": "有新消息时将对话移到顶部",
  "general.autoSortConversations.description":
    "对话收到新消息时自动重新排序。关闭后按创建顺序固定排列，新建的对话位于顶部。",
  "general.autoUpdate.label": "自动更新",
  "general.autoUpdate.description":
    "在后台下载更新，退出时安装；你离开电脑且没有任务在跑时，也会悄悄重启完成更新。",
  "general.confirmQuit.label": "退出前确认",
  "general.confirmQuit.description":
    "按 Cmd+Q 退出 Cetus 前先询问，避免误触打断正在运行的智能体。",
  "general.keepAwake.label": "任务运行时保持唤醒",
  "general.keepAwake.description":
    "智能体回合进行中时阻止 Mac 进入睡眠。屏幕仍会正常关闭并锁定，合盖仍会睡眠。",
  "general.cliAgents.label": "CLI 智能体：跳过权限确认",
  "general.cliAgents.description":
    "允许外部 Runtime 跳过逐项确认。关闭后工具调用会通过聊天中的审批卡片先询问。",
  "general.cliWorktree.label": "CLI 智能体：隔离在 git worktree 中",
  "general.cliWorktree.description":
    "每个会话在独立的 git worktree 和分支上运行，智能体不会触碰你当前检出的文件。关闭时智能体直接修改工作区，就像在终端里运行 CLI 一样。已有 worktree 的会话会继续使用原有 worktree。",
  "general.promptSuggestions.label": "建议下一句",
  "general.promptSuggestions.description":
    "Claude Code 每轮结束后，在空输入框里用灰字显示它猜你接下来要输入的内容，按 Tab 采用。对新启动的 Claude Code 会话生效。",
  "update.check.label": "更新",
  "update.check.current": "当前版本 v{version}。",
  "update.check.button": "检查更新",
  "update.check.checking": "检查中…",
  "update.check.upToDate": "已是最新版本。",
  "update.check.available": "有新版本 v{version}。",
  "update.check.install": "下载并安装",
  "update.check.restart": "立即重启",
  "update.installing": "正在下载更新…",
  "update.installed": "更新已下载 — 重启以应用。",
  "update.failed": "更新失败，请稍后重试。",
  "nav.slash-commands": "斜杠命令",
  "nav.launcher": "启动器",
  "nav.screen": "屏幕上下文",
  "nav.appearance": "外观",
  "nav.keyboard-shortcuts": "键盘快捷键",
  "nav.notifications": "通知",
  "nav.permissions": "权限",
  "nav.archived": "已归档对话",

  // --- 权限（与首次引导共用）-------------------------------------------
  "permissions.title": "权限",
  "permissions.description":
    "cetus 在这台 Mac 上能访问什么，以及每项权限分别解锁哪些功能。按需授权即可——少给某项不会影响其它功能。",
  "permissions.note":
    "授予某项权限后，macOS 可能需要你退出并重新打开 cetus 才会生效。",
  "permissions.recheck": "重新检查",
  "permissions.grant": "授权",
  "permissions.openSettings": "打开系统设置",
  "permissions.status.granted": "已授权",
  "permissions.status.needed": "待授权",
  "permissions.notifications.label": "通知",
  "permissions.notifications.description":
    "任务完成或需要你确认时弹出提醒。",
  "permissions.accessibility.label": "辅助功能",
  "permissions.accessibility.description":
    "全局快捷键、快速启动器，以及把智能体生成的文字输入到其它应用。",
  "permissions.screen.label": "屏幕录制",
  "permissions.screen.description":
    "截图启动器与屏幕上下文记忆（捕捉屏幕上的内容）。",
  "permissions.fullDisk.label": "完全磁盘访问",
  "permissions.fullDisk.description":
    "允许智能体读取其它应用目录里的文件（邮件、微信、备忘录等），不再反复弹出「访问其他 App 的数据」。",

  // --- 首次引导 ---------------------------------------------------------
  "onboarding.welcome.title": "选择你的智能体",
  "onboarding.welcome.subtitle":
    "cetus 直接复用这台 Mac 上已登录的智能体，无需填写 API 密钥。已就绪的已为你开启。",
  "onboarding.welcome.start": "继续",
  "onboarding.runtime.ready": "已就绪",
  "onboarding.runtime.notInstalled": "未安装",
  "onboarding.runtime.keyOptional": "尚未配置模型",
  "onboarding.runtime.deepseekKey": "DeepSeek API 密钥",
  "onboarding.runtime.save": "保存密钥",
  "onboarding.runtime.keyNote":
    "可选。可以现在填写，也可以稍后在「设置 → 模型」中配置。密钥保存在 macOS 钥匙串中。",
  "onboarding.runtime.note":
    "只有开启的智能体会出现在 Runtime 选择器中，之后可在「设置 → Runtime」中随时调整。",
  "onboarding.skip": "暂时跳过",
  "onboarding.back": "返回",
  "onboarding.done": "完成",
  "onboarding.permissions.title": "授予权限",
  "onboarding.permissions.subtitle":
    "现在授予你想用的权限即可。这些都能稍后在「设置 → 权限」里随时更改。",
  "onboarding.permissions.note":
    "全部可选——没有它们 cetus 也能正常运行，每项功能只需要它自己用到的权限。",

  "providers.deepseek": "DeepSeek",
  "apiKeys.stored": "● 已保存",
  "apiKeys.unsaved": "● 未保存",
  "apiKeys.replace": "替换",
  "apiKeys.deepseekUrl.label": "DeepSeek API 地址",
  "apiKeys.deepseekUrl.hint":
    "可选。将所有 DeepSeek 请求（主 agent、网页搜索与标题生成）改走自定义的 OpenAI 兼容地址（代理或自建）。留空则使用默认 api.deepseek.com。",

  "notifications.title": "通知",
  "notifications.description":
    "后台任务完成或需要你处理时收到桌面通知——长时间运行看板任务时很实用。",
  "notifications.enable.label": "启用通知",
  "notifications.enable.description": "所有桌面通知的总开关。",
  "notifications.blocked":
    "系统已屏蔽通知。请在系统设置中允许 Cetus 发送通知。",
  "notifications.recheck": "重新检查",
  "notifications.notifyAbout": "通知我以下情况",
  "notifications.behavior": "行为",
  "notifications.mute.label": "Cetus 处于前台时静音",
  "notifications.mute.description": "仅在窗口处于后台时通知。",
  "notifications.sound.label": "提示音",
  "notifications.sound.description": "随每条通知播放。选择一项即可试听。",
  "notifications.sound.default": "系统默认",
  "notifications.sound.none": "无",
  "notifications.event.task_finished.label": "任务完成",
  "notifications.event.task_finished.description":
    "一次智能体运行已结束——可能是对话回复、看板任务或定时任务（无论成功或出错）。",
  "notifications.event.awaiting_input.label": "需要你的输入",
  "notifications.event.awaiting_input.description":
    "智能体正在等待你回应提示。",

  "launcher.title": "快速启动器",
  "launcher.description":
    "随时随地唤出悬浮面板开始会话——还可以把屏幕截图作为上下文一并发送。",
  "launcher.needAccessibility":
    "启动器需要辅助功能权限，才能在全系统范围内识别 ⌘ 手势。",
  "launcher.grantAccess": "授予权限",
  "launcher.openSettings": "打开系统设置",
  "launcher.accessibilityGranted": "● 已授予辅助功能权限",
  "launcher.needScreenRecording":
    "截图需要屏幕录制权限——否则 Cetus 只能截取桌面壁纸，看不到屏幕上的窗口。",
  "launcher.screenRecordingGranted": "● 已授予屏幕录制权限",
  "launcher.macOnly": "全局 ⌘ 手势仅在 macOS 上可用。",
  "launcher.enable.label": "启用快速启动器",
  "launcher.enable.description":
    "触发方式：{gesture}。即便 Cetus 在后台也能使用。",
  "launcher.startup.label": "开机时启动",
  "launcher.startup.description": "登录时自动在后台启动 Cetus。",
  "launcher.gesture.doubleCmd": "双击 ⌘",
  "launcher.gesture.bothCmd": "同时按住两个 ⌘ 键",
  "launcher.gesture.label": "触发手势",
  "launcher.gesture.description": "随时随地唤出面板的方式。",
  "launcher.gesture.opt.both": "双 ⌘",
  "launcher.gesture.opt.bothOpt": "双 ⌥",
  "launcher.gesture.opt.double": "双击 ⌘",
  "launcher.gesture.opt.off": "关闭",
  "launcher.gesture.opt.doubleOpt": "双击右 ⌥",
  "launcher.fn.plain.label": "快速启动",
  "launcher.fn.plain.description": "唤出启动器（不带截图）。",
  "launcher.fn.shot.label": "快速启动 + 截图",
  "launcher.fn.shot.description":
    "先框选屏幕区域作为截图（单击=全屏），再唤出启动器。",
  "launcher.summon.label": "唤起 Cetus",
  "launcher.summon.description":
    "全局快捷键，将 Cetus 切到最前；若它在其他桌面会直接切换过去。",
  "launcher.summon.placeholder": "设置快捷键",
  "launcher.summon.recording": "请按下按键…",
  "launcher.summon.clear": "清除快捷键",
  "launcher.session.label": "默认会话",
  "launcher.session.description": "开启全新对话，或继续最近一次对话。",
  "launcher.session.opt.new": "新建",
  "launcher.session.opt.last": "最近",
  "launcher.screenshot.label": "默认截图",
  "launcher.screenshot.description":
    "每次打开面板时都把屏幕截图作为上下文。你仍可在每次启动时单独切换。",

  "appearance.title": "外观",
  "appearance.description": "设置 Cetus 各处使用的主题，更改即时生效。",
  "appearance.theme.label": "主题",
  "appearance.theme.description": "跟随系统外观，或锁定为浅色或深色。",
  "appearance.fontSize.label": "界面字号",
  "appearance.fontSize.description":
    "菜单、标签和侧边栏的基准字号。与 ⌘+/⌘− 窗口缩放相互独立。",
  "appearance.fontSize.default": "{size} px（默认）",
  "appearance.fontSize.option": "{size} px",
  "appearance.messageFontSize.label": "消息字号",
  "appearance.messageFontSize.description": "对话消息和输入框的字号。",
  "appearance.messageFontSize.followInterface": "跟随界面",
  "appearance.lineHeight.label": "行高",
  "appearance.lineHeight.description": "界面文字与对话正文的行间距。",
  "appearance.lineHeight.compact": "紧凑",
  "appearance.lineHeight.default": "默认",
  "appearance.lineHeight.relaxed": "宽松",
  "appearance.lineHeight.loose": "更宽松",
  "appearance.permaLayers.label": "平滑悬停渲染",
  "appearance.permaLayers.description":
    "为悬停淡入淡出保留专用合成层，避免分数缩放下的行抖动。会占用更多图形内存；可关闭以对比。",
  "appearance.skin.label": "皮肤",
  "appearance.skin.description":
    "先选一个模板，再微调这几个种子颜色，其余颜色都由它们推导。浅色和深色分别设置。",
  "appearance.skin.customized": "已自定义",
  "appearance.skin.variant.light": "浅色",
  "appearance.skin.variant.dark": "深色",
  "appearance.skin.reset": "重置为 {preset}",
  "appearance.skin.seed.surface": "背景",
  "appearance.skin.seed.ink": "文字",
  "appearance.skin.seed.accent": "强调色",
  "appearance.skin.seed.diffAdded": "Diff 新增",
  "appearance.skin.seed.diffRemoved": "Diff 删除",
  "appearance.skin.seed.skill": "技能",
  "appearance.skin.seed.contrast": "对比度",

  "keyboard.title": "键盘快捷键",
  "keyboard.description":
    "自定义 Cetus 处于前台时使用的应用内快捷键。启动器的全局快捷键仍在对应页面里设置。",
  "keyboard.search": "搜索快捷键",
  "keyboard.resetAll": "全部恢复默认",
  "keyboard.column.command": "命令",
  "keyboard.column.keybinding": "快捷键",
  "keyboard.empty": "没有匹配的快捷键。",
  "keyboard.unassigned": "未分配",
  "keyboard.clear": "清除快捷键",
  "keyboard.reset": "恢复默认",
  "keyboard.conflict": "也分配给了 {commands}。",
  "keyboard.runtimeSlot.current": "当前是 {runtime}。",
  "keyboard.runtimeSlot.pinned":
    "固定为 {runtime}——内置 Runtime 始终占第一位。",
  "keyboard.runtimeSlot.empty": "空位——可在「设置 › Runtime」中启用更多。",

  "screen.title": "屏幕上下文",
  "screen.description":
    "定期截取屏幕并在本地识别（Apple Vision OCR），让智能体能回忆你当时在做什么。图像和文字都保留在你的 Mac 上——不会上传。",
  "screen.macOnly": "屏幕采集针对 macOS 优化；本地 OCR 使用 Apple Vision。",
  "screen.browse": "浏览已采集画面",
  "screen.enable.label": "启用屏幕采集",
  "screen.enable.description":
    "默认关闭。开启后，Cetus 会在关键时刻采集——按下回车、保存或复制、切换窗口、输入停顿——外加一个兜底计时器。",
  "screen.interval.label": "兜底间隔",
  "screen.interval.description":
    "没有事件触发时计时采集的秒数。几乎相同的画面会自动跳过。",
  "screen.interval.unit": "秒",
  "screen.retention.label": "文字保留时长",
  "screen.retention.description":
    "早于该时长的可检索屏幕文字会被删除。文字很小，可以放心设长。设为 0 则永久保留。",
  "screen.retention.unit": "天",
  "screen.frameRetention.label": "图像保留时长",
  "screen.frameRetention.description":
    "早于该时长的完整画面和缩略图会从磁盘删除；上面的可检索文字仍会保留。图像约占磁盘用量的 99%。设为 0 则图像与文字保留一样久。",
  "screen.frameRetention.unit": "天",
  "screen.ocr.label": "本地识别文字（OCR）",
  "screen.ocr.description":
    "用 Apple Vision 提取屏幕上的文字，方便智能体检索。在本地运行。",
  "screen.excluded.label": "排除的应用",
  "screen.excluded.description":
    "以逗号分隔的应用名称或 bundle id。这些应用处于最前台时会跳过采集（如 1Password、信息）。",
  "screen.frames.one":
    "已采集 {count} 张画面 · 首次采集时 macOS 会请求屏幕录制权限。",
  "screen.frames.other":
    "已采集 {count} 张画面 · 首次采集时 macOS 会请求屏幕录制权限。",

  "ambient.title": "环境上下文",
  "ambient.description":
    "通过读取前台应用的辅助功能树（窗口标题、可见文字、浏览器网址）维护一份滚动的纯文本活动记忆。不截屏、不记录按键、绝不读取密码框。数据只留在本机。",
  "ambient.enable.label": "启用环境上下文",
  "ambient.enable.description":
    "默认关闭。开启后，对话可通过输入框的雷达开关附带最近活动摘要。",
  "ambient.retention.label": "历史保留时长",
  "ambient.retention.description": "较早的记录会自动删除。设为 0 则永久保留。",
  "ambient.retention.unit": "天",
  "ambient.excluded.label": "排除的应用",
  "ambient.excluded.description":
    "以逗号分隔的应用名称或 bundle id。这些应用处于最前台时不读取任何内容（如 1Password、银行类应用）。",
  "ambient.clear": "删除全部历史",
  "ambient.entries.one":
    "已存储 {count} 条记录 · 读取窗口文字使用辅助功能权限。",
  "ambient.entries.other":
    "已存储 {count} 条记录 · 读取窗口文字使用辅助功能权限。",

  "archived.title": "已归档对话",
  "archived.description":
    "你从侧边栏归档的对话。可恢复某个对话，或全部清除以释放空间——删除不可恢复。",
  "archived.loading": "加载中…",
  "archived.empty": "暂无已归档对话。",
  "archived.count.one": "{count} 个已归档对话",
  "archived.count.other": "{count} 个已归档对话",
  "archived.deleteAllPrompt": "删除全部 {count} 个？",
  "archived.deleting": "删除中…",
  "archived.deleteAll": "全部删除",
  "archived.untitled": "无标题",
  "archived.archivedOn": "归档于 {date}",
  "archived.restore": "恢复",
  "archived.deleteAria": "删除对话",

  "autoArchive.enable.label": "自动归档闲置对话",
  "autoArchive.enable.description":
    "把你长时间未处理的对话自动移入归档。归档后仍可在此恢复。",
  "autoArchive.threshold.label": "归档阈值",
  "autoArchive.threshold.description":
    "对话闲置多久后自动归档。正在打开的对话、还没读的运行结果，以及定时任务（Automation）产生的对话不会被归档。",
  "autoArchive.unit.hours": "小时",
  "autoArchive.unit.days": "天",

  "autoDelete.enable.label": "自动删除已归档对话",
  "autoDelete.enable.description":
    "把在归档里放了一段时间的对话永久删除。删除后无法恢复。",
  "autoDelete.threshold.label": "删除阈值",
  "autoDelete.threshold.description":
    "对话归档多久后自动删除。只影响已归档的对话，侧栏里的对话不会被动。",

};
