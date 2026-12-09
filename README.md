# Shadow Cast · 影子卡片

> 把一天的照片、天气、心情和地点，合成一张"影子卡片"。

**Shadow Cast** 是一个纯本地、无后端的手机 App：选一个日期，挑 3~5 张照片，写下天气、心情、地点和一句话，挑一款模板（极简白 / 暗色 / 拍立得），App 会实时合成一张"影子卡片"。照片只存在手机本地，可以一键导出 PNG 存进系统相册。

> **No backend. No cloud. No tracking.** 所有照片与文字都留在你的手机里。

## 直接下载安装

不想折腾环境的话，直接下载 APK：

**[⬇ 下载 shadow-cast-release.apk](https://github.com/<your-account>/shadow-cast/releases/latest/download/shadow-cast-release.apk)**（约 34 MB，arm64-v8a）

- 传到安卓手机后点击安装，首次需要允许"未知来源"
- 已用 **debug 证书**签名 —— 可以直接装，但**不能上架应用商店**；换手机重装如果提示签名冲突，先卸载旧版
- 需要 **Android 7.0 (API 24) 以上**、arm64 架构的设备（2018 年后的手机基本都是）

<!-- TODO: 把上面的链接换成你自己的仓库地址；APK 用 GitHub Release 托管，不要直接提交进仓库 -->

## 功能

- **新建卡片** — 选日期（默认今天）→ 选 3~5 张照片（自动压缩，最长边 1600px）→ 填天气 / 心情 / 地点（可选）/ 一句短句 → 选模板 → 实时预览 → 保存
- **导出 PNG** — 整卡截图保存到系统相册（卡片包含日期、天气、心情、地点、短句与照片拼贴）
- **历史页** — 按日期倒序展示卡片缩略图，支持查看、删除（同时删除本地照片文件）、重新导出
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
- **expo-sqlite** 卡片元数据 / **react-native-view-shot** PNG 导出 / **expo-media-library** 保存相册
- 新架构（New Architecture / Fabric）开启，Hermes 引擎
- 原生 StyleSheet —— 无 Tailwind、无 UI 组件库、无后端、无云同步、无 AI、无登录

## 快速开始

需要 **Node.js ≥ 20**。

### 用 Expo Go 跑（最快）

```bash
npm install
npx expo start
```

用手机上的 [Expo Go](https://expo.dev/go) 扫描终端二维码（同 Wi-Fi；也可以用 Expo Go 的 "Enter URL manually" 输入终端里的 `exp://` 地址）。首次选照片 / 导出 PNG 时按系统弹窗授权即可。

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

Windows 上也可以直接用仓库里的脚本（会检查 JDK / SDK / node_modules 是否就绪）：

```bat
set JAVA_HOME=C:\Program Files\Java\jdk-17
set ANDROID_HOME=C:\Users\<you>\AppData\Local\Android\Sdk
scripts\build-apk.bat
```

用 Android Studio 的话，直接 **Build → Generate Signed App Bundle / APK** 也一样。

> **签名**：release 变体默认使用 debug 签名，APK 可以安装但**不能上架应用商店**。正式发布请生成自己的 keystore，并替换 `android/app/build.gradle` 里的 `signingConfig`。**不要把 keystore 提交进仓库。**

### 命令行构建踩坑

- **只发一个 ABI 能显著减小体积**：`./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a`。默认会构建 armeabi-v7a / arm64-v8a / x86 / x86_64 四套，APK 约 103 MB；只留 arm64-v8a 约 **34 MB**（本仓库发布的版本就是只留 arm64）
- **NDK 版本要对上**：Expo SDK 58 要求的 NDK 版本见 `android/build.gradle` 里的 `ndkVersion`

#### Windows 长路径（最容易卡住的地方）

在 Windows 上构建 React Native 原生代码，有**两道**各自独立的长度限制。CMake 会在 `node_modules` 下面生成 `.cpp.o` 的中间产物路径：

```
<项目目录>\node_modules\<pkg>\...\<Name>.cpp.o
```

ninja 对**相对路径**有 260 字符的硬上限，路径一超就会报：

```
ninja: error: Stat(...): Filename longer than 260 characters
```

解决思路只有一个：**让 `node_modules` 实际存放的路径变短**，而不是改 ninja。仓库提供了现成脚本：

```bat
REM 把 node_modules 移到短路径，再用目录联接（junction）接回项目
scripts\link-node-modules.bat D:\nm
```

脚本会把 `node_modules` 移到 `D:\nm\node_modules`，再在项目里建一个 junction。CMake 记录路径时用的是联接的短路径，长度就降下来了。也可以手动做：

```bat
move node_modules D:\nm\node_modules
mklink /J node_modules D:\nm\node_modules
```

> ⚠️ 联接必须指向 **`node_modules` 这一层目录本身**，不能指向"包含 node_modules 的目录"，否则 node 的模块解析会失败（报 `Cannot find module 'expo-modules-autolinking/package.json'`）。

另外还有一道限制跟 ninja 本身有关：CMake 要 **创建**那串深目录时，未打补丁的 `ninja.exe` 会报 `mkdir(...): No such file or directory`。给 SDK 里的 ninja 打上 `longPathAware` manifest 就能过这一关：

```bat
scripts\patch-sdk-ninja.bat
```

这个脚本会找到 Android SDK 里的 `ninja.exe`、备份原件（`ninja.exe.orig`），然后用 Windows SDK 的 `mt.exe` 注入 manifest。前提是系统已开启长路径支持（`HKLM\SYSTEM\CurrentControlSet\Control\FileSystem\LongPathsEnabled = 1`）。

> 注意：**打补丁只能解决 mkdir 那一道，解决不了上面 260 字符的 Stat 那一道。** 深层目录下的 clone 必须用 `link-node-modules.bat`。

## 项目结构

```
app/                      expo-router 路由
  _layout.tsx             根 Stack 布局（初始化 SQLite）
  index.tsx               新建卡片
  history.tsx             历史
  settings.tsx            设置
  card/[id].tsx           卡片详情（导出 PNG / 删除）
src/
  types.ts                Card 数据模型
  database.ts             SQLite 封装（cards 表）
  photo.ts                选图 / 压缩 / 落盘 / 删除
  templates.ts            三套模板配色
  components/
    CardView.tsx          卡片渲染（1~5 张照片布局稳定）
    TabBar.tsx            底部 Tab 栏
assets/                   图标与启动图
scripts/
  build-apk.bat           命令行打 release APK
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

MIT License © 2026 Shadow Cast
