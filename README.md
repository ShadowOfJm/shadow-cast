# Shadow Cast · 影子卡片

> 把一天的照片、天气、心情和地点，合成一张"影子卡片"。

**Shadow Cast** 是一个纯本地、无后端的手机 App：选一个日期，挑最多 5 张照片，写下天气、心情、地点和一句话，挑一款模板（极简白 / 暗色 / 拍立得），App 会实时合成一张"影子卡片"。照片只存在手机本地，可以一键保存 PNG 到相册，或直接调起系统分享发给别人。

> **No backend. No cloud. No tracking.** 所有照片与文字都留在你的手机里。

## 直接下载安装

不想折腾环境的话，直接下载 APK：

**[⬇ 从 Releases 页下载](https://github.com/ShadowOfJm/shadow-cast/releases/latest)**（约 34 MB，arm64-v8a）

- 传到安卓手机后点击安装，首次需要允许"未知来源"
- 需要 **Android 7.0 (API 24) 以上**、arm64 架构的设备（2018 年后的手机基本都是）
- 换手机重装如果提示签名冲突，先卸载旧版

> **签名**：Release 由仓库 Secrets 里的自有证书签名。若未配置 `KEYSTORE_BASE64` 等四个 Secret，CI 会退回 Android 通用 debug 证书并打警告 —— 那种包只适合自己测试，不要分发：任何人用同一把公钥签同名包都能覆盖安装。

## 功能

- **新建卡片** — 选日期（默认今天）→ 选照片（0~5 张，自动压缩，最长边 1600px）→ 填天气 / 心情 / 地点（可选）/ 一句短句 → 选模板 → 实时预览 → 保存
- **保存到相册** — 整卡按 1080px 宽截图保存到系统相册（卡片包含日期、天气、心情、地点、短句与照片拼贴）
- **分享卡片** — 同一张 PNG 直接调起系统分享面板，发微信 / 存云盘 / 传电脑都不必先回相册
- **历史页** — 按日期倒序展示卡片缩略图，支持查看、删除（删除前提示将一并删除的照片数量，且不可恢复）、重新导出
- **设置页** — 清空全部数据（同时删除照片目录）、查看版本号
- **杀掉 App 重开历史仍在** — 元数据存在 SQLite

三套模板：

| 模板 | 名称 | 说明 |
| --- | --- | --- |
| `minimal` | 极简白 | 白底深字，干净利落 |
| `dark` | 暗色 | 深色底浅字，适合夜间记录 |
| `polaroid` | 拍立得 | 米色底 + 白色相框，照片带相纸边 |

## 技术栈

- **Expo SDK 58** + **React Native 0.88** + TypeScript（strict）
- **expo-router** — Stack 路由 + 自定义底部 Tab 栏
- **expo-image-picker** 选图 / **expo-image-manipulator** 压缩 / **expo-file-system** 本地存储
- **expo-sqlite** 卡片元数据 / **react-native-view-shot** PNG 导出 / **expo-media-library** 保存相册 / **expo-sharing** 系统分享
- 新架构（New Architecture / Fabric）开启，Hermes 引擎
- 原生 StyleSheet —— 无 Tailwind、无 UI 组件库、无后端、无云同步、无 AI、无登录

## 快速开始

需要 **Node.js ≥ 20**。

### 用 Expo Go 跑（最快）

```bash
npm install
npx expo start
```

用手机上的 [Expo Go](https://expo.dev/go) 扫描终端二维码（同 Wi-Fi；也可以用 Expo Go 的 "Enter URL manually" 输入终端里的 `exp://` 地址）。首次选照片 / 保存到相册时按系统弹窗授权即可。

### 装到手机上（脱离 Expo Go）

原生工程需要 Android Studio（自带 Android SDK 与 JDK 17）。

```bash
# 1. 生成原生工程（首次；已生成过可跳过）
npx expo prebuild --platform android

# 2. 命令行构建
cd android
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
```

产物在 `android/app/build/outputs/apk/release/app-release.apk`，传到手机安装即可（首次安装需允许"未知来源"）。

仓库自带构建脚本，会自动探测 JDK 17 与 Android SDK、检查依赖是否就绪，然后打包：

```bat
REM Windows
scripts\build-apk.bat
```

```bash
# Linux / macOS / Git Bash
scripts/build-apk.sh
```

常用参数：

| 参数 | 作用 |
| --- | --- |
| `--all-abis` | 构建全部四种 ABI（不只 arm64，包会大到 ~103 MB） |
| `--prebuild` | 先重新生成原生工程再构建 |
| `--clean` | 清掉 gradle / CMake 缓存后全量重建 |

脚本优先用环境变量 `JAVA_HOME` / `ANDROID_HOME`；本机的特殊路径（代理、独立的 gradle 缓存目录等）写进 `scripts/build-apk.local.sh`（Windows 用 `scripts/build-apk.local.bat`）—— 该文件已被 `.gitignore` 忽略，不会进仓库。

用 Android Studio 的话，直接 **Build → Generate Signed App Bundle / APK** 也一样。

> **签名**：本地 `./gradlew assembleRelease` 默认用 Android 通用 debug 证书签名 —— 能装，但任何人用同一把公钥签同名包都能覆盖安装，**不要这样分发**。仓库的 CI 走 `scripts/inject-signing.js`：只要配好四个仓库 Secret（`KEYSTORE_BASE64` / `KEYSTORE_PASSWORD` / `KEY_ALIAS` / `KEY_PASSWORD`），构建时就会把自有证书注入 release 变体；没配则退回 debug 证书并打警告。**keystore 永远不要提交进仓库。**
>
> 本项目是开源软件，**默认就用 debug 证书**：Release 页上的 APK 供人体验与二次分发；要上架应用商店，请用你自己的 keystore 重新签名。

### 命令行构建踩坑

- **只发一个 ABI 能显著减小体积**：`./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a`。默认会构建 armeabi-v7a / arm64-v8a / x86 / x86_64 四套，APK 约 103 MB；只留 arm64-v8a 约 **34 MB**（本仓库发布的版本就是只留 arm64）
- **NDK 版本要对上**：Expo SDK 58 要求的 NDK 版本见 `android/build.gradle` 里的 `ndkVersion`
- **Windows 构建还有两道长路径限制**（ninja 的 260 字符上限、CMake 建深层目录失败）。仓库附带了两个脚本处理它们，完整说明见 **[docs/build-windows.md](docs/build-windows.md)**

## 项目结构

```
app/                      expo-router 路由
  _layout.tsx             根 Stack 布局（初始化 SQLite）
  index.tsx               新建卡片
  history.tsx             历史
  settings.tsx            设置
  card/[id].tsx           卡片详情（保存相册 / 分享 / 删除）
src/
  types.ts                Card 数据模型
  database.ts             SQLite 封装（cards 表）
  photo.ts                选图 / 压缩 / 落盘 / 删除
  templates.ts            三套模板配色
  components/
    CardView.tsx          卡片渲染（1~5 张照片版式随宽度自适应）
    TabBar.tsx            底部 Tab 栏
assets/                   图标与启动图
scripts/
  build-apk.sh            命令行打 release APK（Linux / macOS / Git Bash）
  build-apk.bat           命令行打 release APK（Windows）
  inject-signing.js       往生成的 build.gradle 里注入 release 签名配置
  link-node-modules.bat   把 node_modules 移到短路径并联接回来（解决 260 字符限制）
  patch-sdk-ninja.bat     给 SDK 的 ninja.exe 打长路径补丁
  longpath-manifest.xml   上面那个脚本用的 manifest
```

`android/` 与 `ios/` 由 `npx expo prebuild` 生成，已在 `.gitignore` 中忽略。

## 数据与隐私

- 照片保存在 App 私有目录下的 `photos/` 子目录（SDK 58 expo-file-system：`new Directory(Paths.document, 'photos')`），删除卡片 / 清空数据时同步删除
- 卡片元数据（日期、天气、心情、地点、短句、模板、照片路径）存于 SQLite（`shadow-cast.db`）
- **本应用不包含任何网络上传逻辑**：没有后端、没有云同步、没有分析 SDK。照片与文字从不离开你的手机，导出 PNG 只写入系统相册
- 清空数据会删除 SQLite 全部记录与 `photos/` 目录，**不可恢复**

## 路线图

- [ ] 卡片编辑（改天气 / 心情 / 短句后重存）
- [ ] 照片拖拽排序
- [ ] 更多模板（胶片 / 杂志风）与自定义配色
- [ ] 年度影子卡片合集（本地导出长图）
- [ ] Widget / 快捷指令直出当日卡片

## 许可证

MIT License © 2026 ShadowOfJm

## 参与贡献

欢迎提 Issue 和 Pull Request。动手前建议先读一下：

- **[CONTRIBUTING.md](CONTRIBUTING.md)** — 怎么跑起来、怎么提 PR、提交信息怎么写
- **[docs/build-windows.md](docs/build-windows.md)** — Windows 构建的长路径坑

代码风格：TypeScript strict，组件拆到 `src/components/`，设计 token 集中在 `src/theme.ts`（不要在别处硬编码颜色和间距）。改完请跑 `npm run typecheck`。
