import type { NamespaceMessages } from "./types";

// Strings for Owners (long-running agents that own a goal): the Owners page,
// the New Owner dialog, and the sidebar badge. Locales without a table fall
// back to English.
export const owners = {
  en: {
    "view.title": "Owners",
    "view.new": "New owner",

    "row.waiting": "Waiting on you · {count}",
    "row.next": "Next {time}",

    "state.onboarding": "Onboarding",
    "state.active": "Active",
    "state.paused": "Paused",
    "state.stalled": "Stalled",
    "state.waiting": "Waiting on you",

    "intro.title": "Hand off a goal, not a task",
    "intro.body":
      "An owner is an agent that keeps working toward one goal for weeks: it plans, ships, measures, and adjusts. Its memory lives in plain files in its own folder, so it picks up where it left off every run.",
    "intro.step1": "Describe the goal and link the repos it works in.",
    "intro.step2":
      "It audits the current state, asks what it needs, and proposes a charter: metric, plan, and cadence.",
    "intro.step3":
      "You approve the charter. It schedules its own runs and works through its backlog.",
    "intro.step4":
      "It only interrupts you for approvals and blockers, and sends a weekly review.",
    "intro.examples":
      "Examples: grow a site's organic traffic, keep improving an app's App Store listing, source candidates every week.",

    "delete.confirm":
      "Delete {name}? Its schedules, inbox, and run history in Cetus are removed. Its home folder stays on disk.",
    "delete.done": "Owner deleted. Its files are still in {path}",

    "action.runNow": "Run now",
    "action.runWork": "Work run",
    "action.runReview": "Review run",
    "action.resume": "Resume",
    "action.pause": "Pause",
    "action.more": "More",
    "action.openHome": "Open home folder",
    "action.delete": "Delete owner",

    "meta.nextRun": "Next run",
    "meta.lastRun": "Last run",
    "meta.runsToday": "Runs today",
    "meta.runtime": "Runtime",
    "meta.home": "Home",
    "goal.more": "Show more",
    "goal.less": "Show less",

    "onboarding.inProgress":
      "Onboarding: the owner is auditing and will ask you what it needs in the chat.",
    "onboarding.charterReady": "The charter is ready for your review.",
    "onboarding.asking": "The owner has a question and is waiting for your answer.",
    "onboarding.answer": "Answer",
    "onboarding.review": "Review charter",
    "onboarding.continue": "Open onboarding chat",
    "onboarding.start": "Start onboarding",

    "stalled.body":
      "No progress in the last {count} runs. Check the activity, send guidance, or change the goal.",

    "tab.overview": "Overview",
    "tab.activity": "Activity",
    "tab.inbox": "Inbox",
    "tab.schedule": "Schedule",
    "tab.memory": "Memory",
    "tab.settings": "Settings",

    "overview.viewAll": "View all {count}",
    "overview.latestReport": "Latest report",
    "overview.progressed": "Made progress",
    "overview.noProgress": "No progress",
    "overview.openRun": "Open run",
    "overview.next": "Next:",
    "overview.noReport": "No report yet. The owner files one at the end of every run.",
    "overview.metrics": "Metrics",
    "overview.noMetrics":
      "No metrics yet. The owner records a baseline during onboarding, then every run.",

    "message.title": "Message the owner",
    "message.placeholder":
      "Guidance, a correction, a new priority… It is saved to FEEDBACK.md and the owner acts on it now.",
    "message.hint": "⌘↩ to send",
    "message.send": "Send",
    "message.sent": "Sent. The owner is on it.",
    "message.open": "Open",

    "metrics.sinceFirst": "since first",
    "metrics.chartLabel": "{name} over time",
    "metrics.onePoint": "One data point so far.",

    "activity.empty": "No runs yet.",
    "activity.deleted": "Conversation deleted",
    "activity.noReport": "No report filed",

    "run.kind.onboard": "Onboarding",
    "run.kind.work": "Work",
    "run.kind.review": "Review",
    "run.kind.followup": "Follow-up",
    "run.kind.message": "Message",
    "run.kind.inbox": "Inbox",

    "inbox.empty": "Nothing waiting on you.",
    "inbox.live": "Needs your reply",
    "inbox.resolved": "Resolved",
    "inbox.status.approved": "Approved",
    "inbox.status.rejected": "Rejected",
    "inbox.status.answered": "Answered",
    "inbox.status.dismissed": "Dismissed",
    "inbox.status.open": "Open",
    "inbox.delivered": "Seen by owner",
    "inbox.pending": "Not yet seen",
    "inbox.kind.question": "Question",
    "inbox.kind.approval": "Approval",
    "inbox.kind.blocker": "Blocker",
    "inbox.kind.charter": "Charter",
    "inbox.charterSchedules": "Schedules created on approval",
    "inbox.notePlaceholder": "Optional note for the owner",
    "inbox.answerPlaceholder": "Your answer",
    "inbox.approveCharter": "Approve and start",
    "inbox.approve": "Approve",
    "inbox.requestChanges": "Request changes",
    "inbox.reject": "Reject",
    "inbox.send": "Send answer",
    "inbox.dismiss": "Dismiss",
    "inbox.openRun": "Open the run that asked",

    "schedule.explainer":
      "The owner manages its own schedule and adds one-off follow-ups as it goes. Scheduled runs are skipped while paused, past the daily cap, or within 20 minutes of another run.",
    "schedule.empty": "No schedules. Add one, or ask the owner to set its cadence.",
    "schedule.emptyOnboarding": "Schedules are created when you approve the charter.",
    "schedule.skipped": "Skipped: {reason}",
    "schedule.runNow": "Run now",
    "schedule.remove": "Remove",
    "schedule.enabled": "Enabled",
    "schedule.add": "Add schedule",
    "schedule.namePlaceholder": "Name, e.g. Daily work",
    "schedule.notePlaceholder": "What this slot is for (optional)",
    "schedule.when.daily": "At a time",
    "schedule.when.interval": "Every N hours",
    "schedule.when.cron": "Cron",
    "schedule.every": "Every",
    "schedule.hours": "hours",
    "schedule.runInHome": "Run in the owner's home",
    "schedule.runIn": "Run in {dir}",
    "schedule.save": "Add",

    "common.cancel": "Cancel",

    "memory.journal": "Journal",
    "memory.edit": "Edit",
    "memory.save": "Save",
    "memory.emptyFile": "Empty.",
    "memory.about.GOAL.md":
      "What the owner is responsible for: goal, north-star metric, scope, constraints, never-do list. Yours to edit.",
    "memory.about.PLAYBOOK.md":
      "The owner's current strategy and what it has learned. Rewritten at each review.",
    "memory.about.BACKLOG.md": "Candidate work, highest value first.",
    "memory.about.EXPERIMENTS.md":
      "Every change as a bet: hypothesis, expected metric move, check date, result.",
    "memory.about.FEEDBACK.md":
      "Your standing guidance. Messages you send land here; the owner always follows it.",

    "settings.saved": "Saved",
    "settings.save": "Save changes",
    "settings.goalHint":
      "The short goal shown here and in every run prompt. The full charter lives in GOAL.md (Memory tab).",

    "field.name": "Name",
    "field.goal": "Goal",
    "field.autonomy": "Autonomy",
    "field.maxRuns": "Max runs per day",
    "field.maxRunsHint": "Scheduled runs past this are skipped. Runs you start always go.",
    "field.runtime": "Runtime",

    "repos.title": "Linked repos",
    "repos.hint":
      "Where the owner works. It never touches your checkout: changes happen on its own branches in separate worktrees.",
    "repos.unlink": "Unlink",
    "repos.rolePlaceholder": "Role, e.g. main site",
    "repos.link": "Link repo",
    "repos.choose": "Choose folder…",

    "autonomy.draft": "Draft only",
    "autonomy.draft.hint": "Prepares everything; you approve every publish, merge, or send.",
    "autonomy.ask": "Ask first",
    "autonomy.ask.hint":
      "Does private, reversible work alone; asks before anything public, irreversible, or paid.",
    "autonomy.auto": "Autonomous",
    "autonomy.auto.hint": "Acts within the goal's scope; still asks before spending money.",

    "new.title": "New owner",
    "new.subtitle":
      "Give it a goal. It starts with an onboarding chat: it audits, asks what it needs, and proposes a charter for you to approve.",
    "new.namePlaceholder": "SEO Growth",
    "new.goalPlaceholder":
      "Grow organic search traffic for example.com: optimize existing pages, publish new ones for long-tail keywords, and earn quality backlinks.",
    "new.reposHint": "Optional. You can link more later, and an owner can work across several.",
    "new.footer": "Creating opens the onboarding chat.",
    "new.required": "Name and goal are required.",
    "new.creating": "Starting…",
    "new.create": "Create and start onboarding",
  },
  zh: {
    "view.title": "负责人",
    "view.new": "新建负责人",

    "row.waiting": "等你处理 · {count}",
    "row.next": "下次 {time}",

    "state.onboarding": "入职中",
    "state.active": "运行中",
    "state.paused": "已暂停",
    "state.stalled": "停滞",
    "state.waiting": "等你处理",

    "intro.title": "交出去的是目标，不是任务",
    "intro.body":
      "负责人是一个围绕一个目标持续工作数周的 agent：规划、执行、度量、调整。它的记忆以普通文件的形式保存在自己的文件夹里，每次运行都能接着上次继续。",
    "intro.step1": "描述目标，关联它要工作的仓库。",
    "intro.step2": "它先审计现状、询问所需信息，然后提交一份章程：指标、计划和节奏。",
    "intro.step3": "你批准章程后，它自己安排运行，按 backlog 推进。",
    "intro.step4": "只在需要审批或被卡住时打扰你，每周给你一份复盘。",
    "intro.examples":
      "例如：提升网站自然流量、持续优化 App Store 页面、每周寻找候选人。",

    "delete.confirm":
      "删除「{name}」？它在 Cetus 中的定时任务、收件箱和运行记录会被移除，家目录文件保留在磁盘上。",
    "delete.done": "已删除。它的文件仍在 {path}",

    "action.runNow": "立即运行",
    "action.runWork": "工作运行",
    "action.runReview": "复盘运行",
    "action.resume": "恢复",
    "action.pause": "暂停",
    "action.more": "更多",
    "action.openHome": "打开家目录",
    "action.delete": "删除负责人",

    "meta.nextRun": "下次运行",
    "meta.lastRun": "上次运行",
    "meta.runsToday": "今日运行",
    "meta.runtime": "运行时",
    "meta.home": "家目录",
    "goal.more": "展开",
    "goal.less": "收起",

    "onboarding.inProgress": "入职中：负责人正在审计现状，会在对话里问你需要的信息。",
    "onboarding.charterReady": "章程已提交，等待你审阅。",
    "onboarding.asking": "负责人有问题要问你，正在等你回答。",
    "onboarding.answer": "去回答",
    "onboarding.review": "审阅章程",
    "onboarding.continue": "打开入职对话",
    "onboarding.start": "开始入职",

    "stalled.body": "最近 {count} 次运行都没有进展。看看活动记录、给它指示，或调整目标。",

    "tab.overview": "概览",
    "tab.activity": "活动",
    "tab.inbox": "收件箱",
    "tab.schedule": "日程",
    "tab.memory": "记忆",
    "tab.settings": "设置",

    "overview.viewAll": "查看全部 {count} 条",
    "overview.latestReport": "最新汇报",
    "overview.progressed": "有进展",
    "overview.noProgress": "无进展",
    "overview.openRun": "打开运行",
    "overview.next": "下一步：",
    "overview.noReport": "还没有汇报。负责人每次运行结束时都会提交一份。",
    "overview.metrics": "指标",
    "overview.noMetrics": "还没有指标。负责人会在入职时记录基线，之后每次运行都会更新。",

    "message.title": "给负责人留言",
    "message.placeholder": "指示、纠正、新的优先级…… 会保存到 FEEDBACK.md，负责人会立刻处理。",
    "message.hint": "⌘↩ 发送",
    "message.send": "发送",
    "message.sent": "已发送，负责人正在处理。",
    "message.open": "打开",

    "metrics.sinceFirst": "较首次",
    "metrics.chartLabel": "{name} 随时间变化",
    "metrics.onePoint": "目前只有一个数据点。",

    "activity.empty": "还没有运行记录。",
    "activity.deleted": "对话已删除",
    "activity.noReport": "未提交汇报",

    "run.kind.onboard": "入职",
    "run.kind.work": "工作",
    "run.kind.review": "复盘",
    "run.kind.followup": "跟进",
    "run.kind.message": "留言",
    "run.kind.inbox": "收件箱",

    "inbox.empty": "没有等你处理的事。",
    "inbox.live": "等你回应",
    "inbox.resolved": "已处理",
    "inbox.status.approved": "已批准",
    "inbox.status.rejected": "已拒绝",
    "inbox.status.answered": "已回答",
    "inbox.status.dismissed": "已忽略",
    "inbox.status.open": "待处理",
    "inbox.delivered": "负责人已读",
    "inbox.pending": "尚未送达",
    "inbox.kind.question": "问题",
    "inbox.kind.approval": "审批",
    "inbox.kind.blocker": "阻塞",
    "inbox.kind.charter": "章程",
    "inbox.charterSchedules": "批准后创建的日程",
    "inbox.notePlaceholder": "给负责人的备注（可选）",
    "inbox.answerPlaceholder": "你的回答",
    "inbox.approveCharter": "批准并开始",
    "inbox.approve": "批准",
    "inbox.requestChanges": "要求修改",
    "inbox.reject": "拒绝",
    "inbox.send": "发送回答",
    "inbox.dismiss": "忽略",
    "inbox.openRun": "打开提问的那次运行",

    "schedule.explainer":
      "负责人自己管理日程，也会随时添加一次性的跟进。暂停、超过每日上限、或与另一次运行间隔不足 20 分钟时，定时运行会被跳过。",
    "schedule.empty": "没有日程。可以手动添加，或让负责人自己设定节奏。",
    "schedule.emptyOnboarding": "批准章程后会自动创建日程。",
    "schedule.skipped": "已跳过：{reason}",
    "schedule.runNow": "立即运行",
    "schedule.remove": "删除",
    "schedule.enabled": "启用",
    "schedule.add": "添加日程",
    "schedule.namePlaceholder": "名称，例如 每日工作",
    "schedule.notePlaceholder": "这个时段做什么（可选）",
    "schedule.when.daily": "固定时间",
    "schedule.when.interval": "每隔 N 小时",
    "schedule.when.cron": "Cron",
    "schedule.every": "每隔",
    "schedule.hours": "小时",
    "schedule.runInHome": "在负责人家目录运行",
    "schedule.runIn": "在 {dir} 运行",
    "schedule.save": "添加",

    "common.cancel": "取消",

    "memory.journal": "日志",
    "memory.edit": "编辑",
    "memory.save": "保存",
    "memory.emptyFile": "空。",
    "memory.about.GOAL.md": "负责人的职责：目标、北极星指标、范围、约束、禁止事项。由你编辑。",
    "memory.about.PLAYBOOK.md": "负责人当前的策略和学到的经验，每次复盘时重写。",
    "memory.about.BACKLOG.md": "候选工作，价值最高的排在前面。",
    "memory.about.EXPERIMENTS.md": "每个改动都是一次实验：假设、预期指标变化、检查日期、结果。",
    "memory.about.FEEDBACK.md": "你的长期指示。你发的留言都会记在这里，负责人始终遵守。",

    "settings.saved": "已保存",
    "settings.save": "保存修改",
    "settings.goalHint": "这里的简短目标会出现在每次运行的提示里。完整章程在 GOAL.md（记忆标签页）。",

    "field.name": "名称",
    "field.goal": "目标",
    "field.autonomy": "自主程度",
    "field.maxRuns": "每日最多运行次数",
    "field.maxRunsHint": "超过后定时运行会被跳过，你手动发起的运行不受限制。",
    "field.runtime": "运行时",

    "repos.title": "关联仓库",
    "repos.hint": "负责人工作的地方。它不会动你的工作区：改动都在自己的分支和独立 worktree 里进行。",
    "repos.unlink": "取消关联",
    "repos.rolePlaceholder": "用途，例如 主站",
    "repos.link": "关联仓库",
    "repos.choose": "选择文件夹…",

    "autonomy.draft": "只出草稿",
    "autonomy.draft.hint": "准备好一切，发布、合并、发送都要你批准。",
    "autonomy.ask": "先问再做",
    "autonomy.ask.hint": "私下、可撤销的工作自己做；公开、不可逆或花钱的事先问你。",
    "autonomy.auto": "自主",
    "autonomy.auto.hint": "在目标范围内自行行动；花钱前仍会询问。",

    "new.title": "新建负责人",
    "new.subtitle":
      "给它一个目标。它会先开始入职对话：审计现状、询问所需信息，再提交一份章程等你批准。",
    "new.namePlaceholder": "SEO 增长",
    "new.goalPlaceholder":
      "提升 example.com 的自然搜索流量：优化现有页面，针对长尾词发布新页面，获取高质量外链。",
    "new.reposHint": "可选。之后可以继续关联，一个负责人可以跨多个仓库工作。",
    "new.footer": "创建后会打开入职对话。",
    "new.required": "名称和目标为必填项。",
    "new.creating": "正在启动…",
    "new.create": "创建并开始入职",
  },
  ja: {},
  ko: {},
  es: {},
  pt: {},
  fr: {},
  de: {},
  it: {},
  ru: {},
} satisfies NamespaceMessages;
