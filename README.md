# dsh-meow-notifier

[![test](https://github.com/Oliver-314/dsh-meow-notifier/actions/workflows/test.yml/badge.svg)](https://github.com/Oliver-314/dsh-meow-notifier/actions/workflows/test.yml)
[![npm](https://img.shields.io/npm/v/dsh-meow-notifier.svg)](https://www.npmjs.com/package/dsh-meow-notifier)
[![license](https://img.shields.io/npm/l/dsh-meow-notifier.svg)](https://github.com/Oliver-314/dsh-meow-notifier/blob/main/LICENSE)

把 DeepSeek Harness 的关键状态推送到手机，离开电脑时也能收到项目的最新消息。支持 [MeoW](https://www.chuckfang.com/MeoW/api_doc.html)（鸿蒙）、[Bark](https://bark.day.app)（iOS）和 [ntfy](https://docs.ntfy.sh/publish/)（Android / 跨平台），**填写多个渠道会同时发送**。

- **任务完成 / 出错 / 中止**：一轮工作结束、Agent 回到空闲时发送。
- **等待你确认**：工具调用需要批准且等待超过 2 秒时发送（自动批准或秒答不会打扰）。
- **AI 向你提问**：`ask_user_question` 等待回答时发送。
- **子代理完成（可选）**：默认关闭，可在设置页开启；子代理独立完成任务时发送通知。
- **长任务定时状态（可选）**：默认关闭，按设定间隔发送最近活动摘要，适合长时间运行的任务。
- 插件挂在 profile 层，**所有工作区、所有会话**（含新开会话）都生效。

## 推送渠道

| 渠道 | 平台 | 需要填写 | 可选 |
|---|---|---|---|
| MeoW（鸿蒙） | 鸿蒙 | 昵称 | 通知分类 |
| Bark | iOS | 设备 key | 自建服务器地址 |
| ntfy | Android / 跨平台 | 主题 | 自建服务器地址、访问令牌 |

只填一个渠道也能用；填几个就向几个渠道发送。某个渠道失败不会影响其他渠道，设置页会逐个显示结果。

## 安装

要求：DeepSeek Harness 0.2.x、0.3.x 或 0.4.x（`package.json` 的 `engines.dsh` 声明为 `>=0.2.0 <0.5.0-0`，`-0` 上界同时排除 0.5.0 预发布版），Node 22+。

从 npm 安装：

```bash
dsh plugin add dsh-meow-notifier
```

从源码安装（本地目录会被链接，修改后需重启 Harness 加载 Host 代码）：

```bash
git clone https://github.com/Oliver-314/dsh-meow-notifier.git
dsh plugin add ./dsh-meow-notifier
```

也可以在 Web 界面的 **插件（Plugins） → Add plugin** 里填包名或本地目录，安装后启用 **推送通知（Push Notifications）**。

## 配置

1. 打开侧边栏 **插件（Plugins） → Installed plugins → 推送通知**。
2. 三个渠道以标签页排列，点标签切换；页面默认停在已填写的第一个渠道。按需填写：
   - **MeoW（鸿蒙）**：MeoW App 里注册的昵称。昵称需完全一致，多次输错可能导致 IP 被封禁。
   - **Bark（iOS）**：Bark App 里的设备 key。也可以直接粘贴 App 显示的 `https://api.day.app/<key>`，会自动识别。
   - **ntfy（Android / 跨平台）**：在 ntfy App 里订阅的主题名。主题相当于密码，请使用不易猜到的随机名字；受保护的主题再填访问令牌（`tk_...`）。
3. 可选：修改通知分类（最多 10 个字，Bark 用它作为通知分组）、通知开关（任务完成 / 等待确认 / AI 提问 / 子代理完成 / 长任务定时状态）、定时间隔、仅新活动通知和消息格式。
4. 点 **保存**，再点 **发送测试通知** 确认手机能收到；会向所有已填写的渠道发送。
5. 页面底部会显示“最近一次通知”的逐渠道结果，便于排查。

### 消息格式

手机通知栏大约显示 180 个字符，页面提供三档：

| 格式 | 内容 | 长度 |
|---|---|---|
| 完整版 | 会话、项目 + 完整回复摘要 | MeoW 最长 1490 字；ntfy 最长 4096 字节；Bark 沿用原有 1000 字限制 |
| 精简版（默认） | `已完成 · 会话` + 项目 + 尽量完整的摘要 | 标题 + 正文 ≤ 180 字 |
| 仅状态 | `已完成 · 会话` | 约 10–20 字 |

状态词包括：`已完成 / 进行中 / 出错 / 已中止 / 超出长度上限 / 被阻断 / 等待确认 / 需要回答`。精简版会把通知标题也计入 180 字预算，从摘要开头保留尽可能多的内容，超出时在末尾加 `…`，不再只取第一句话。完整版按渠道分别截断：MeoW 最长 1490 个字符，ntfy 最长 4096 个 UTF-8 字节并开启 Markdown 渲染，Bark 保持原有限制。以上摘要都是本地文本处理，不调用模型，不产生额外费用。

设置保存在 `$DSH_HOME/meow-notify/state.json`（默认 `~/.dsh/meow-notify/state.json`），包含昵称、Bark 设备 key、ntfy 主题与令牌；除各渠道自身的接口外不会上传任何内容。

### 子代理完成通知

设置页的 **子代理完成时** 开关默认关闭。开启后，由 `origin: 'subagent'` 或 `delegationDepth > 0` 标识的子代理独立完成任务时发送通知；等待确认和提问仍由各自开关控制。关闭时只跳过子代理完成通知，子代理的定时状态通知也会一并跳过，主会话不受影响。

### 长任务定时状态

设置页的 **开启定时状态通知** 默认关闭，开启后默认每 30 分钟发送一次最近活动摘要。间隔可选 15 / 30 / 60 / 120 分钟，也可以在输入框中填写 **5–1440** 的整数分钟。修改间隔或开关后立即生效，并从头重新计时。

计时从任务进入运行状态开始，只在该会话仍运行时发送；等待确认或回答时暂停，恢复后接着剩余时间继续；任务结束时不补发。摘要取最近一次助手回复的第一句和最近一次工具调用，都是本地文本处理。开启 **仅在有新活动时通知** 后，每个周期只有在最近回复或工具调用发生变化时才发送，否则跳过。

## 工作原理

插件是一个 DSH bundle，包含两部分：

| 部分 | 文件 | 职责 |
|---|---|---|
| Host 半 | `host.js` | 监听 `agent/status`、`approval/request`、`user-questions/request`，组装消息并发送到各渠道；在 `/meow-notify/api/` 下提供设置读写和测试发送的路由 |
| 浏览器半 | `client.js` | 在插件页注册 `plugins.bundle.config`，渲染设置表单（React 来自浏览器模块表，样式使用 `--dsw-alias-*` 主题变量） |

Host 半是纯 ESM，浏览器半是 `window.__ModuleLoader__` 工厂格式，**没有构建步骤，也没有运行时依赖**。

发送队列串行执行：最小间隔 4.5 秒，避免触发渠道限流；MeoW 另有每小时 60 条、每天 1000 条的上限。推送不是幂等操作，超时、断连或服务端错误都不自动重试。仅当 Harness 对外公布的地址不是 `127.0.0.1` / `localhost` 时，通知才附带打开链接。

各渠道的请求形状：

| 渠道 | 请求 | 成功判定 |
|---|---|---|
| MeoW | `POST https://api.chuckfang.com/<昵称>`，JSON `{title,msg,url?,category?}` | 业务 JSON 中 `status=200` 且 `data=true` |
| Bark | `POST <服务器>/push`，JSON `{device_key,title,body,group,level,url?}` | `code=200`；等待确认用 `timeSensitive` |
| ntfy | `POST <服务器>/`，JSON `{topic,title,message,markdown:true,priority,tags,click?}`，令牌走 `Authorization: Bearer` | 返回带 `id` 的 JSON；等待确认 priority 4，其余 3 |

## 已知限制

- MeoW 每天允许输错昵称 3 次，超过会封禁 IP 一天；昵称务必与 App 中完全一致。
- 尽量避免通过多人共享的公共出口 IP 发送：同一 IP 向多个昵称推送可能被判定为攻击流量。
- ntfy.sh 免费额度约为每天 250 条、每秒 1 次请求，且同一出口 IP 共享额度；量大时建议自建服务器。
- Bark 设备 key 和 ntfy 主题都相当于密码：拿到 key 的人可以向你推送，拿到主题的人可以订阅你的消息。不要把它们提交到仓库或发给他人。
- 当前会话审批策略为 `never` 时工具调用会被自动拒绝，不会产生“等待确认”提醒；需要把权限策略调到会询问的模式。
- MeoW 与 Bark 发送纯文本；ntfy 发送正文时启用 Markdown 渲染，正文仍按 4096 字节截断。

## 开发

没有依赖需要安装。克隆后直接跑测试：

```bash
npm test
```

或者分别运行：

```bash
node test/host.test.mjs      # 事件、消息组装、限流、发送队列
node test/style.test.mjs     # 三种消息格式的长度与内容
node test/channels.test.mjs  # 多渠道分发、优先级与失败聚合
node test/client.test.mjs    # 设置页渲染冒烟
node test/periodic.test.mjs  # 定时状态、活动摘要与仅新活动模式
node test/toggles.test.mjs   # 设置页开关与定时配置的真实路由集成
```

修改 Host 代码后需要重启 Harness 才会加载新模块（Node ESM 缓存）；浏览器半由客户端按文件变更刷新。

发布说明见 [RELEASING.md](https://github.com/Oliver-314/dsh-meow-notifier/blob/main/RELEASING.md)，贡献指南见 [CONTRIBUTING.md](https://github.com/Oliver-314/dsh-meow-notifier/blob/main/CONTRIBUTING.md)，安全问题见 [SECURITY.md](https://github.com/Oliver-314/dsh-meow-notifier/blob/main/SECURITY.md)。

## English

Push DeepSeek Harness task completion, approval, question, and optional long-task status alerts to your phone through MeoW (HarmonyOS), Bark (iOS), or ntfy (Android / cross-platform). Every configured channel receives each notification.

```bash
dsh plugin add dsh-meow-notifier
```

Open **Plugins → Push Notifications** and fill in at least one channel. The three channels are tabs; the page opens on the first one that already has a value.

- **MeoW (HarmonyOS)**: the nickname registered in the MeoW app.
- **Bark**: the device key from the Bark app; a full `https://api.day.app/<key>` URL is accepted too.
- **ntfy**: the topic you subscribed to in the ntfy app. Topics act like passwords, so pick an unguessable name; add an access token for protected topics.

Save, then send a test notification. Completion messages carry the session title, project folder, and the last reply; approvals and questions wait 2 and 1.5 seconds so instant answers stay quiet.

The settings page also has two opt-in switches, both off by default. **Subagent finished** notifies when a delegated child agent completes; approvals and questions from a child still follow their own switches. **Periodic status** sends the latest activity while a task keeps running, every 15/30/60/120 minutes or a custom 5–1440 minute interval (default 30). It starts when the task begins running, pauses while an approval or question waits, resumes with the remaining time, and stops on completion. **Only when there is new activity** skips ticks where neither the latest reply nor tool call has changed. The summary combines the first sentence of the latest assistant reply with the latest tool call.

Phone notification bars show roughly 180 characters, so the page offers three formats: **Full** (up to 1490 characters on MeoW, up to 4096 UTF-8 bytes with Markdown enabled on ntfy, while Bark keeps its existing limits), **Compact** (default, fitting the notification title plus body within 180 characters and keeping as much of the reply as fits, cut with an ellipsis), and **Status only** (for example `已完成 · 重构登录页`). The summary is local text processing and never calls a model. Pushes are spaced 4.5 seconds apart and capped at 60 per hour for MeoW; a failing channel never blocks the others.

## License

[MIT](https://github.com/Oliver-314/dsh-meow-notifier/blob/main/LICENSE)
