# 雨酱牌（Yujiangpai）MD3 安卓客户端

把 [play.piovium.org](https://play.piovium.org) 的七圣召唤对战前端封装为本地 WebView 安卓客户端，并保留了本地 AI、对局回放/复盘和回放转视频等功能。界面采用 Material Design 3 风格，网页资源随 APK 打包，接口仍请求 `https://play.piovium.org/api`。

> 本项目是基于官方开源 Web 项目的个人修改版，不是 Piovium 官方发布的安卓应用。账号登录方式已改为仅游客模式；原有 GitHub OAuth 登录已从界面和流程中移除。

> 当前版本 **2.3.5**：已合并官网最新源码 `88529c8`（游戏数据 v7.3.0 / core 0.23.0），接入新版 RoomInfo 卡片、新角色数据、头像与接口配置；本地 AI、回放/复盘、回放转视频、游客登录和 MD3 界面继续保留。2.3.5 增加了本机原生网络桥接、图片 CORS 预检应答和 GitHub 玩家头像失败时的本地回退。

## 功能

- **新版房间信息**：接入官网新的 RoomInfo 视觉（双方角色头像、空位加入、观战状态、Versus 对阵），同时保留 MD3 顶栏和底部导航。
- **原生网络桥接**：API 的 XHR GET、写操作 POST/PUT/DELETE、房间 SSE 读取和 `static-data` 图片都可由 Android 原生 `HttpURLConnection` 转发，绕开坏掉的 WebView 网络；图片请求携带 `X-Gi-Tcg-Assets-Manager` 触发的 CORS 预检在本地应答；GET 仍保持异步，网页 origin 和数据（游客、牌组、回放）保持不变。
- **玩家头像兜底**：非游客玩家的 GitHub 头像加载失败时改用本地游客头像，避免 RoomInfo 卡片出现空白圆圈。
- **游客登录**：无需账号，输入游客名即可进入；本地 AI、回放和视频不依赖登录服务器。
- **本地 AI 对战**：牌组和规则在本机运行，可直接和启发式 AI 练习。
- **对局回放与复盘**：本地 AI 和线上对局结束后自动保存日志；支持导入/导出 `gameLog.json`；回放页可按回合暂停、逐步前进/后退、切换视角、查看双方每一步操作并在棋盘上还原当时局面。
- **回放转视频**：在回放页打开“导出视频”，将棋盘、角色状态和操作详情逐步渲染为 1280×720 视频。支持 MP4（H.264，WebCodecs）并回退到 WebM（MediaRecorder），可设置每步停留时间和只录关键步骤。
- **移动端适配**：MD3 顶栏/底部导航、响应式棋盘、本地文件导出和 Android 文件选择器导入。

![回放界面](samples/screenshots/replay-viewer.png)

![视频导出](samples/screenshots/video-dialog.png)

## 目录结构

```text
.
├── android/                 # Android WebView 客户端（手工构建脚本）
│   ├── src/                 # Java 源码：MainActivity / Crash 处理等
│   ├── res/                 # 图标、主题资源
│   ├── AndroidManifest.xml
│   └── build.sh             # 打包 APK 的脚本
├── genius-invokation/       # 官方 Web 项目的本地源码（含本项目的 Web 改动）
│   ├── packages/            # core / data / web-ui-core / web-client / 等
│   ├── pnpm-workspace.yaml
│   └── pnpm-lock.yaml
├── samples/                 # 回放日志、视频样例和截图
├── LICENSE                  # AGPL-3.0（来自上游项目）
└── README.md
```

`android/build.sh` 默认从同级的 `genius-invokation/packages/web-client/dist` 读取 Web 构建产物，因此保持上面的目录布局即可直接构建。

## 构建

环境要求（本项目在本机 Android aarch64 / Termux proot 上验证）：

- Node.js `^26.15.1`
- pnpm `12.30.1`
- Android SDK：platform `android-35`、build-tools `35.0.0`
- JDK/javac（source/target 8）
- `aapt2`、`d8`、`zipalign`、`apksigner`

### 1. 构建 Web

```bash
cd genius-invokation
pnpm install
pnpm --filter @gi-tcg/web-client... build
```

`web-client` 依赖同一 monorepo 中的 `core`、`data`、`web-ui-core` 等包，`...` 会连带构建这些 workspace 依赖。应用只需要这条依赖图；不推荐直接运行上游的全量 `pnpm build`（会额外构建 server、脚本绑定等，且与本机的兼容构建层不同）。

**TypeScript 7 兼容说明**：上游 `88529c8` 使用 TypeScript 7.1 的原生 `tsgo` 生成声明。在 DSH 的 Android proot 中，原生编译器会把 bundled `lib.d.ts` 解析到宿主路径 `/data/user/.../tawcroot/link/lib.d.ts` 而崩溃，因此本仓库为手机端构建保留以下兼容层：

- TypeScript 固定为 `6.0.3`；
- 6 个使用 Vite dts 插件的库包（`web-ui-core`、`deck-builder`、`detail-log-viewer`、`card-data-viewer`、`state-editor`、`web-ui`）回退到 `unplugin-dts@1.0.0`；
- 根目录保留 `@microsoft/api-extractor` 以满足声明合并。

源码其余部分仍与官方 `88529c8` 对齐。若在普通 Linux/PC 上恢复官方 TS7 构建，可把 `pnpm-workspace.yaml` 中的 `typescript` 恢复到 `~7.1.2`、把上述 6 个 `vite.config.ts` 恢复为 `@gi-tcg/config/vite-lib-dts-plugin`，并移除本机兼容用的 `unplugin-dts` / `@microsoft/api-extractor`。

### 2. 构建安卓 APK

```bash
cd ../android
export ANDROID_HOME=/opt/android-sdk
export TERMUX_PREFIX=/opt/termux/data/data/com.termux/files/usr
bash build.sh
```

`build.sh` 支持的覆盖变量包括 `ANDROID_HOME`、`TERMUX_PREFIX`、`AAPT2`、`ZIPALIGN`、`APKSIGNER`、`WEB_DIST`、`OUTPUT`、`KEYSTORE`、`STORE_PASS`、`KEY_ALIAS`、`KEY_PASS`。在普通桌面 Linux 上，把 `AAPT2`、`ZIPALIGN`、`APKSIGNER` 指向对应 build-tools 的二进制，并按需设置 `LD_LIBRARY_PATH` / `TERMUX_PREFIX` 即可。

默认输出：`android/雨酱牌-MD3-2.3.5.apk`。

### 仓库体积清理

- 旧版本 APK（2.0.0–2.3.4）、旧 2.2.2 源码备份、合并临时目录和旧压缩包已删除；当前只保留 2.3.5 APK 与源码。
- 仓库历史中的上游 `docs/images` 大图、自动生成的 C#/Python 协议文件已移除；`assets-manager/src/data`、`typings/src/gen` 生成文件也不在工作区提交，构建时会重新生成或在首次构建时联网拉取。
- 当前本地源码的 `node_modules`（约 1.3G）保留用于重建；如果不再需要重建，可以单独删除后重新 `pnpm install`。

> `android/keys/` 是本机签名私钥，已被 `.gitignore` 排除，不会进入仓库。没有该目录时构建脚本会生成一把新的测试签名密钥，因此新构建的 APK 无法直接覆盖旧签名安装。正式发布请使用并妥善保管自己的签名密钥；不要把私钥提交到 GitHub。

## 本地仓库与推送到 GitHub

本目录本身就是一个 Git 仓库，默认分支 `main`，包含初始提交以及 `v2.2.2`、`v2.3.0`、`v2.3.2`、`v2.3.3`、`v2.3.4`、`v2.3.5` 标签。本地另外生成了一个单文件 Git bundle，便于在手机和电脑之间转移：

```bash
# 在电脑上从 bundle 克隆（路径按实际位置替换）
git clone yujiangpai-local-repo.bundle yujiangpai

# 在 GitHub 创建空仓库后
git remote add origin https://github.com/<你的账号>/yujiangpai.git
git push -u origin main --tags
```

如果直接使用本机目录，进入仓库后执行同样的 `git remote add` / `git push` 即可。本仓库没有预设远程地址，也没有包含任何账号凭据。

## 样例文件

- `samples/local-ai-log.json`：227 步本地 AI 对局日志，可在“回放”页导入测试棋盘还原、回合暂停和双方操作详情。
- `samples/replay-227.mp4`：由该日志生成的回放视频（86.6 秒，1280×720，H.264）。
- `samples/replay-short.mp4`：较短的本地 AI 对局回放视频（6.6 秒）。
- `samples/screenshots/`：回放页、视频导出弹窗和视频抽帧截图。

## 已知事项

- **网络**：网页外壳和本地 AI、回放、视频都在本机；线上房间、云端牌组和卡片详情需要 `play.piovium.org` 及 `static-data.piovium.org` / `ui-assets.piovium.org` 可访问。2.3.3 起 App 的 API GET 与图片走原生 GET 拦截器，写操作 XHR 走原生桥，SSE 用原生 GET 流式读取；GET 仍异步，避免 2.3.2 首屏空白问题。若原生网络也失败，请检查手机能否用 Chrome 打开官网并确认网络/私人 DNS（`dns.alidns.com` 或 `dns.google`）。顶栏保留了刷新按钮。
- **页面数据**：原生网络桥接不改变 WebView origin（仍是 `https://play.piovium.org`），已有的游客身份、游客牌组和 IndexedDB 回放数据不会被迁移或清空。
- **文件导入**：安卓文件选择器只显示系统媒体库已索引的文件。App 导出的 JSON 会保存到 `Download/雨酱牌/` 并被索引；从电脑手动拷贝进 Downloads 的 JSON 可能需要先在文件管理器中移动/重新扫描一次。
- **GitHub 登录**：本版本刻意不包含 GitHub OAuth 登录，只保留本地游客身份。
- **签名**：仓库不包含签名密钥和 APK，构建时请使用自己的密钥。

## 许可

本仓库包含的上游 Web 项目及修改以 AGPL-3.0-or-later 许可发布，详见 [`LICENSE`](LICENSE) 以及 `genius-invokation/` 中的上游声明。角色、卡牌、图像和游戏数据版权归其原权利人所有；本项目仅用于个人学习与本地使用。
