# Session Link Titles

[English](README.md)

独立的 Obsidian 桌面插件：粘贴网址后自动生成带标题的 Markdown 链接；普通请求失败时，可通过 Obsidian 内置网页浏览器加载指定网站，复用其已有会话读取标题。

当前版本为 **0.2.0 测试版**，要求 Obsidian 1.15.0 或以上，已在[Obsidian 社区市场发布](https://community.obsidian.md/plugins/session-link-titles)。它不依赖 Named Links、Auto Link Title 或此前的本地辅助插件，也不会修改它们的源码。

[下载版本](https://github.com/cantbeblank96/Session_Link_Titles/releases) · [问题反馈](https://github.com/cantbeblank96/Session_Link_Titles/issues)

## 使用方式

- 正常粘贴一个网址或最多 20 个网址，等待占位符变成带标题链接。
- 在选中的文字上粘贴单个网址，直接用选中文字作为标题，不发送请求。
- Ctrl/Cmd+Shift+V 保留纯文本粘贴。
- 命令面板中可为光标所在网址、选中的纯网址补全标题，也可单独检查一个网址或清理缓存。
- 默认只对知乎、B 站及 b23.tv 启用浏览器回退；域名列表、等待时长和缓存时间均可配置。
- 成功结果只在内存缓存 5 分钟。同网址请求合并；浏览器请求依次执行。
- 已打开的对应网页优先复用。自行创建的临时页成功后关闭，失败页保留，方便手动登录或检查。

代码块、属性区、常见行内代码和已有 Markdown 链接目标不会自动转换。复杂嵌套 Markdown 的识别仍有边界；本版不支持移动端、拖放或批量重取已有 Markdown 链接标题。

## 安装与开发

普通用户可在 Obsidian 第三方插件市场搜索 **Session Link Titles**，或通过[社区页面](https://community.obsidian.md/plugins/session-link-titles)点击 **Add to Obsidian** 安装。手动安装则从 [GitHub Release](https://github.com/cantbeblank96/Session_Link_Titles/releases/latest) 下载 `main.js`、`manifest.json`、`styles.css`，复制到笔记库的 `.obsidian/plugins/session-link-titles/` 后启用即可，无需安装开发工具。以下命令用于从源码构建：

```sh
npm ci --ignore-scripts
npm test
npm run package
npm run install:local -- "你的笔记库绝对路径"
```

也可以把生成的 `main.js`、`manifest.json`、`styles.css` 复制到笔记库的 `.obsidian/plugins/session-link-titles/`，在 Obsidian 中刷新插件列表并启用。

安装脚本只复制文件，不自动启停插件。请停用其他自动获取标题的插件，避免争抢粘贴事件。需要浏览器回退时，另行启用核心插件「网页浏览器」。

普通请求默认等待 6 秒，浏览器回退最多再等 20 秒；多条浏览器任务需要排队。若出现登录或验证码，由用户手动完成后重试。它不能保证绕过网站风控。

## 可选的 B 站 Cookie 导入（0.2.0）

默认关闭。设置中打开 **Bilibili cookie import** → 点击 **Choose file…** → 选择自己的 JSON 导出或 Netscape `cookies.txt` → 查看数量后点击 **Import into Web viewer**。JSON 支持数组或含 `cookies` 数组的对象。只接受含域名信息的导出，不接受缺少域名的原始 `Cookie:` 请求头。请使用自己信任的工具导出；本插件不会安装浏览器扩展或读取 Chrome 用户目录。

仅导入 `bilibili.com` 及其子域名，跳过其他网站和已过期项。最多 1 MiB、200 条记录。界面不显示 Cookie 值，也不复制源文件。**源文件含账号凭据，请保存在笔记库、同步目录和 Git 仓库之外。**

导入时去掉持久有效期，作为当前应用会话的临时 Cookie 使用。可用 **Clear imported cookies** 清除本次插件运行中导入的条目；停用或卸载插件时也会尝试清除。导入可能覆盖原有同名 Cookie，清除可能使账号退出，原值不会备份或恢复。应用崩溃时不能保证执行清理；网站后续自行写入的 Cookie 按浏览器原有规则保存。导入后刷新已打开的 B 站网页，再重试获取标题。

Cookie 仅写入内置网页浏览器，不会加到普通 HTTP 请求头中。此功能同样依赖桌面版内部会话接口，不可用时会拒绝导入。自动化测试使用虚构 Cookie，不能证明所有真实账号都能成功登录，登录也不能保证通过网站风控。

## 隐私与会话

不使用第三方标题服务，不发送笔记正文，不包含遥测。普通请求仅访问目标网址和重定向目标。允许回退的网站会作为真实网页加载，可能运行网站自己的脚本、媒体和统计请求，并使用内置浏览器已有的登录状态。

日常取标题只读取网页网址和标题。可选的 B 站 Cookie 导入仅读取用户明确选择的导出文件，不自动读取浏览器 Cookie 数据库，不复制 Chrome 登录数据，不把账号凭据写入配置、笔记、日志或 Git。标题缓存仅在内存中。

**内置浏览器的会话依然有安全边界**：Obsidian 官方说明第三方插件可能访问该会话的 Cookie，敏感账号操作建议留在主浏览器。不要将不信任的域名加入回退列表。详见 [官方网页浏览器说明](https://help.obsidian.md/plugins/web-viewer)。

请求超时只停止等待，Obsidian 的底层请求可能继续；超过 2 MiB 的 HTML 是接收后跳过，不代表下载量被限制。

## 开源与社区上架

项目采用 MIT 许可证，包含独立 TypeScript 源码、测试、构建与本地安装脚本、CI 及发布文件整理脚本。源码仓库为 [cantbeblank96/Session_Link_Titles](https://github.com/cantbeblank96/Session_Link_Titles)。社区市场需通过 [Obsidian Community](https://community.obsidian.md) 登录账号、绑定 GitHub 并提交审核，GitHub Release 不等于已经上架。

浏览器桥接集中在 `src/browser.ts`，当前依赖 Obsidian 未公开的网页浏览器接口，因此应用升级可能需要适配。当前社区审核已完成，页面已公开发布。正式发布前需要补充干净笔记库、重启后及其他桌面系统的验证，并在审核时说明网络与会话行为。完整发布步骤与限制见英文 README。

2026-11-27 已在 Windows / Obsidian 1.15.0 中停用旧标题插件，实测普通网站、知乎文章 `655984589` 和 B 站视频 `BV16Z421e7yb` 的命令抓取与 Markdown 写回。B 站首次冷加载仍出现过 412，在网页加载成功后重试取得标题，因此不保证每次冷加载成功。现有 23 项自动化测试覆盖粘贴处理、异步编辑以及 Cookie 格式、域名边界、过期项、清理与错误处理。

## 请求头、缓存与账号登录

合理的 User-Agent、Accept、Referer 可能改善部分请求，但不能代替登录，也不能保证消除风控。浏览器缓存存放网页资源，真正的登录状态通常由 Cookie 等会话数据维持，复制完整 Chrome 用户目录并非本插件的实现方式。

目前支持的是在 Obsidian 内置网页浏览器里手动登录，再由网页使用其已有会话；也可选择下面的 B 站 Cookie 导入；插件不自动提取浏览器凭据，不导出 Cookie。[BiliNote](https://github.com/JefferyHcool/BiliNote) 提供的浏览器扩展会话与 Cookie 同步是另一种经用户授权的集成，与本插件的手动文件导入属于不同实现。任何登录方式都不保证一定通过所有网站风控。
