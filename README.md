# SuiLingo

**在当前网页内完成阅读理解与外语表达的 Chrome 扩展（Manifest V3）。**

阅读外文网页时，划词即可在旁边查看译文与原文对照；写邮件、聊天或发评论时，在任意输入框直接输入中文，按一下快捷键即可原地替换为目标语言，再按一次无损还原为原文——全程无需切换标签页或反复复制粘贴。

---

## 核心特性

* **划词即译，低打扰阅读**：选中网页文字后在选区旁查看译文（支持「小图标点击 / 划词直接弹出 / 仅快捷键」三种触发模式），命中目标语言自动静默，支持原文对照、卡片固定与一键复制。
* **任意输入框单快捷键原地翻译 ↔ 还原**：兼容 `<input>`、`<textarea>`、`contenteditable` 富文本、Shadow DOM 与 iframe。按下 **`⌥ Enter`**（Windows/Linux 为 **`Alt + Enter`**）原地填入译文，再按同一快捷键立即切回原文继续编辑；在译文后直接追加中文还能自动拼接完整原文重新翻译。
* **读写双轨语言 + 默认 / 自定义语气**：独立设置「阅读目标语言」与「输出目标语言」，支持一键互换；输出表达支持「默认」或「自定义」自由描述语气（如“正式商务”、“简洁直接”）。
* **本地草稿防丢失**：按页面路径与输入框指纹暂存未发送草稿，页面误刷新或误删后聚焦输入框可一键恢复。
* **BYOK 自填 API & 本地密钥隔离**：支持 **OpenAI 兼容接口**（OpenAI / DeepSeek / OpenRouter / 本地 Ollama / 自定义端点）与 **Google Gemini 原生协议**，可选为划词阅读单独指定更轻快的模型。API Key 仅保存在浏览器本地 `chrome.storage.local` 并按端点隔离，内容脚本完全不接触密钥。

---

## 界面截图

### 扩展主面板（常用控制 & 模型配置）

<p align="center">
  <img src="./docs/screenshots/popup-general.png" width="380" alt="SuiLingo 常用面板" />
  <img src="./docs/screenshots/popup-model.png" width="380" alt="SuiLingo 模型与 API 配置" />
</p>

### 网页内划词阅读与输入框原地翻译

<p align="center">
  <img src="./docs/screenshots/reading-translate.png" width="760" alt="划词阅读与原文对照卡片" />
</p>

<p align="center">
  <img src="./docs/screenshots/compose-translate.png" width="760" alt="输入框单快捷键原地翻译与状态胶囊" />
</p>

---

## 安装教程

### 方式一：下载预构建压缩包安装（推荐，无需配置开发环境）

1. 前往本仓库 [Releases](https://github.com/Nei-Xin/Suilingo/releases) 页面下载最新的 `suilingo-*-chrome.zip`（例如 `suilingo-0.1.1-chrome.zip`；也可在 [Actions → Release Extension](https://github.com/Nei-Xin/Suilingo/actions/workflows/release.yml) 中下载最新构建产物）。
2. 将压缩包**解压**到本地固定目录（Chrome 运行期间会直接读取该目录，请勿放在临时下载目录后误删）。
3. 打开 Google Chrome（或 Edge / Arc / Brave 等 Chromium 内核浏览器），地址栏访问 `chrome://extensions`。
4. 开启右上角的 **「开发者模式」** 开关。
5. 点击左上角 **「加载已解压的扩展程序」**，选择刚刚解压得到的文件夹。
   > 请确保所选目录内直接包含 `manifest.json`；如果解压软件多嵌套了一层同名文件夹，请选中包含 `manifest.json` 的内层目录。
6. 建议点击浏览器右上角拼图图标，将 **SuiLingo** 固定到工具栏，方便随时切换语言。

> **为什么使用 `.zip` 而不是 `.crx`？** 现代 Chrome 会拦截或禁用非 Chrome 应用商店来源的 `.crx` 安装；分发预构建 `.zip` 并通过「加载已解压的扩展程序」安装，在 macOS / Windows / Linux 下都最稳定，同时该 `.zip` 也符合 Chrome 应用商店上传格式。

### 方式二：从源码构建安装（开发者）

#### 1. 环境要求

* **Node.js** `>= 20`（推荐 `22+`）
* **pnpm** `>= 9`
* **Google Chrome** 或基于 Chromium 的浏览器（Edge / Arc / Brave 等）

#### 2. 克隆并构建扩展

```bash
git clone https://github.com/Nei-Xin/Suilingo.git suilingo
cd suilingo
pnpm install
pnpm build
```

构建完成后，扩展产物位于项目根目录的 `.output/chrome-mv3/`（如需同时打包为可分发的 `.zip`，可执行 `pnpm zip` 生成 `.output/suilingo-0.1.1-chrome.zip`）。

#### 3. 加载到 Chrome 浏览器

1. 打开 Chrome 地址栏，访问 `chrome://extensions`，开启右上角 **「开发者模式」**。
2. 点击左上角 **「加载已解压的扩展程序」**，选择构建输出目录：`.output/chrome-mv3`。
   > **macOS 提示**：`.output` 是以点号开头的隐藏文件夹。在系统文件选择窗口中按下 **`⌘ + ⇧ + .`**（`Command + Shift + 英文句号`）即可显示，或按 **`⌘ + ⇧ + G`** 直接粘贴路径进入。
3. 将 **SuiLingo** 固定到工具栏即可使用。

### 配置翻译模型（BYOK）

1. 点击工具栏中的 **SuiLingo** 图标，首次使用未配置 Key 时会自动定位到 **「模型」** 页。
2. 选择预设（`OpenAI` / `Google Gemini` / `DeepSeek` / `OpenRouter` / `本地 Ollama` / `自定义 OpenAI 兼容`），填入 **API Key** 与模型名称。
3. 点击 **「测速」** 验证连通性与响应延迟，确认无误后点击 **「保存配置」**。

---

## 使用指南与快捷键

### 默认快捷键（支持在面板内点击录制修改）

| 功能 | macOS | Windows / Linux |
| :--- | :--- | :--- |
| **输入框原地翻译 / 还原原文** | **`⌥ Enter`** (`Option + Enter`) | **`Alt + Enter`** |
| **划词 / 立即强制重译** | **`⌥ T`** (`Option + T`) | **`Alt + T`** |
| **关闭浮层 / 取消当前翻译** | **`Esc`** | **`Esc`** |

### 日常使用流程

1. **网页划词阅读**：选中任意外文段落，点击旁边出现的 `译` 小圆标（或直接按 `⌥ T`）即可在 Shadow DOM 浮层查看译文，支持切换原文对照、固定卡片或复制译文。
2. **外语输入与发送前确认**：
   * 在聊天框、邮件正文或评论区直接输入中文。
   * 按下 **`⌥ Enter`**，文本会原地替换为目标语言，右下角出现紧凑状态胶囊 `已翻译`。
   * 译文保持原样时，再按 **`⌥ Enter`** 或点「还原」，会回到本次翻译的原文。在译文末尾追加中文，再按 **`⌥ Enter`** 会把原文和新增内容合起来重译。
   * 如果直接改写译文或整段换成新消息，**`⌥ Enter`** 会翻译输入框里的最新文字。想对当前措辞再翻译一次，可以按 **`⌥ T`**。
   * 工具**永远不会替你点击发送**，所有内容最终由你确认后发出。

---

## 本地开发与项目结构

### 常用开发命令

```bash
pnpm dev         # 启动 WXT 开发模式（自动打开测试浏览器并支持热更新）
pnpm build       # 构建生产扩展包到 .output/chrome-mv3/
pnpm zip         # 打包生成可分发的 .zip 压缩包
pnpm typecheck   # 运行 TypeScript 严格类型检查
pnpm test        # 运行全部 Vitest 单元测试
```

### 打包与发布新版本（维护者）

* **本地手动打包**：运行 `pnpm zip`，产物将输出到 `.output/suilingo-0.1.1-chrome.zip`（版本号与 `package.json` 一致），可直接分发给用户解压安装，或上传至 Chrome 应用商店。
* **GitHub Actions 自动发布**：
  1. 同步更新 `package.json` 与 `wxt.config.ts` 中的 `version` 并提交。
  2. 推送带 `v` 前缀的版本标签（如 `git tag v0.1.1 && git push origin v0.1.1`），`.github/workflows/release.yml` 会自动执行类型检查、单元测试、`pnpm zip` 打包，并将 `.zip` 附件发布到 GitHub **Releases**。
  3. 如需在不打标签时临时打包测试，可在仓库 **Actions → Release Extension → Run workflow** 手动触发，从 workflow 产物下载 `suilingo-chrome-extension`。

### 目录结构

```text
suilingo/
├── .github/workflows/
│   └── release.yml                # 自动类型检查、单测、打包 .zip 与发布 Release
├── entrypoints/
│   ├── background.ts              # Service Worker：流式代理、心跳与超时控制、LRU 缓存
│   ├── content/
│   │   ├── index.ts               # 内容脚本入口与 Shadow DOM 挂载（allFrames + 失效清理）
│   │   ├── controller.ts          # 划词与输入主控制器、草稿恢复、快捷键分发
│   │   ├── translation-client.ts  # 独立 Port 通信与背景断开/重载恢复
│   │   ├── style.css              # Shadow DOM 独立 px 样式（支持深浅色自适应）
│   │   └── ui/                    # ReadingCard 与 ComposeStatusPill
│   ├── popup/                     # 扩展弹出面板入口
│   └── options/                   # 独立设置页入口
├── src/
│   ├── adapters/                  # 原生 input/textarea 与富文本 contenteditable 适配器
│   ├── core/                      # 双向状态机、段落增量 Diff、语种检测、LRU 缓存、草稿存储
│   ├── providers/                 # OpenAI 兼容与 Gemini SSE 流式解析适配器
│   ├── shared/                    # 类型定义、默认常量、消息协议与本地存储封装
│   └── ui/                        # MainPanel 与 ModelSettingsForm
├── docs/screenshots/              # README 展示截图
└── tests/                         # Vitest 单元测试与回归测试
```

### 隐私与安全设计

* **密钥本地隔离**：API Key 仅保存于浏览器 `chrome.storage.local`，且每个接口端点独立隔离存储；内容脚本与目标网页均无法访问密钥，所有外部请求由后台 Service Worker 发起。
* **敏感字段自动跳过**：自动忽略 `password`、`hidden` 及包含 `cc-` / `one-time-code` / `*-password` 的表单输入框，避免对密码或验证码误操作。
