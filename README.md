# Shadow Cast · 影子卡片

> 把一天的照片、天气、心情和地点，合成一张"影子卡片"。

**Shadow Cast** 是一个纯本地、无后端的手机 App：选一个日期，挑最多 5 张照片，写下天气、心情、地点和一句话，挑一款模板（极简白 / 暗色 / 拍立得），App 会实时合成一张"影子卡片"。照片只存在手机本地，可以一键保存 PNG 到相册，或直接调起系统分享发给别人。

> **No backend. No cloud. No tracking.** 所有照片与文字都留在你的手机里。

## 直接下载安装

不想折腾环境的话，直接下载 APK：

**[⬇ 从 Releases 页下载](https://github.com/ShadowOfJm/shadow-cast/releases/latest)**（约 34 MB，arm64-v8a）

- 传到安卓手机后点击安装，首次需要允许"未知来源"
- 需要 **Android 7.0 (API 24) 以上**、arm64 架构的设备（2018 年后的手机基本都是）
- 覆盖安装升级**不会**动你的卡片和照片；只有卸载才会清空

> **签名（重要，请勿更改）**：Release 页上所有 APK 一律用**同一把固定证书**签名 —— 即 Android 通用 debug 证书（`CN=Android Debug`，SHA-256 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`）。这不是疏忽，是本项目的既定策略：Android 只允许"同签名"的包覆盖安装，一旦换证书，所有人升级时都会撞上签名冲突，唯一的出路是卸载重装 —— 而卸载会连同本地 SQLite 与 `photos/` 一起删除，数据不可恢复。
>
> 这把证书的密钥对存放在仓库里的 **[`signing/shadow-cast.keystore`](signing/shadow-cast.keystore)**（别名 `shadowcast`，口令 `shadowcast`），**必须提交进仓库**：任何机器、任何人都要能打出同一个签名的包，公开在 GitHub 上本来也藏不住。它是一把**公开发布证书，不是隐私密钥** —— 它的唯一作用就是让 APK 的签名固定下来；谁拿到它都能签出能覆盖安装的包，这是本项目**故意**接受的代价，换来的好处是用户永远不需要卸载重装。
>
> 所以：**不要**给本项目配置 `KEYSTORE_BASE64` 等签名 Secret，也不要换成自己的 keystore。真要换，等价于"让所有现有用户清空一次数据"，必须提前在 Release 说明里讲清楚。

### 升级安装（保住卡片和照片）

**核心只有一句：覆盖安装，不要卸载。** 卸载会把 App 私有目录整个删掉，卡片数据库（`files/SQLite/shadow-cast.db`）和照片（`files/photos/`）当场消失且无法恢复；覆盖安装只替换 App 本体，这两处原地不动。

升级步骤：

1. 打开 [Releases 页](https://github.com/ShadowOfJm/shadow-cast/releases/latest)，下载最新的 `shadow-cast-release.apk`
2. **直接点击安装**，不要先卸载旧版
3. 系统提示"是否更新此应用"时，选 **更新 / 安装**
4. 装完打开 App → 底部「设置」→ 看版本号是否已变成新版（如 `1.2.1`）
5. 回到「历史」，确认旧卡片和照片都还在

安装过程中如果失败，**不要卸载重装**，先来提 Issue —— 卸载了就真的没法救：

| 报错 | 原因 |
| --- | --- |
| `应用未安装` / `INSTALL_FAILED_UPDATE_INCOMPATIBLE` | 手机上现有版本不是从本 Release 页装的（签名不同）。确认旧版来源，或先在设置页记下卡片数量再求助 |
| `INSTALL_FAILED_VERSION_DOWNGRADE` | 下的包比手机上的旧，回 Release 页确认拿的是最新版 |

覆盖安装能成立的两个前提，都在 CI 里守着：Release 页所有 APK 用同一把固定证书（见上一段），`scripts/check-version.js` 保证 `versionCode` 严格递增。数据库结构变化则由 `src/database.ts` 的 `MIGRATIONS` 在启动时自动升级，老库原样保留。

## 功能

- **新建卡片** — 选日期（默认今天）→ 选照片（0~5 张，自动压缩，最长边 1600px）→ 填天气 / 心情 / 地点（可选）/ 一句短句 → 选模板 → 实时预览 → 保存
- **编辑已保存卡片** — 详情页点「编辑」回到同一套表单，改日期 / 天气 / 心情 / 地点 / 短句 / 模板 / 照片后重存（卡片 id 与创建时间保持不变，被换掉的照片会顺手回收）
- **照片拖拽排序** — 长按缩略图进入拖动，松手落到新位置，卡片里的照片顺序就是这里的顺序
- **保存到相册** — 整卡按 1080px 宽截图保存到系统相册（卡片包含日期、天气、心情、地点、短句与照片拼贴）
- **分享卡片** — 同一张 PNG 直接调起系统分享面板，发微信 / 存云盘 / 传电脑都不必先回相册
- **天气图标与氛围光** — 天气在卡片上带 emoji，卡片日期带星期；卡片顶部再叠一层该天气的语义色渐变（晴偏暖、雨偏蓝、雪偏亮），三套模板各自调过浓度
- **日光弧线** — 在设置里选所在城市后，卡片会画一条日出到日落的弧线，并用圆点标出「此刻」太阳走到哪；白昼越长的季节弧线越宽越高，没选城市或极昼极夜时整条不画
- **历史页** — 按年月分组、组内按日期倒序展示卡片缩略图，条目带天气图标与中文日期（含星期），支持查看与删除（删除前提示不再被其他卡片使用的照片会一并删除，且不可恢复）；点进详情页即可重新保存 / 分享（等于重新导出 PNG）
- **导入去重** — 同一张照片重复选入只落一份盘（按文件内容 SHA-256 指纹判断），换张卡片复用它也不会再多存一个文件
- **孤儿照片清理** — 启动时对比数据库里被引用的路径与实际文件，把没人引用的照片删掉，避免换图 / 删卡片后残留
- **设置页** — 选所在城市（只用于算日光弧线）、清空全部数据（同时删除照片目录）、查看版本号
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
- **vitest** 覆盖 `src/lib/` 下的纯函数（不测 RN 组件，不引入 jest-expo）
- 原生 StyleSheet —— 无 Tailwind、无 UI 组件库、无后端、无云同步、无 AI、无登录

## 快速开始

需要 **Node.js ≥ 20**。

常用脚本：

| 命令 | 作用 |
| --- | --- |
| `npm run typecheck` | TypeScript 类型检查（`tsc --noEmit`），必须 0 错误 |
| `npm test` | 跑 vitest 用例（`src/**/*.test.ts`） |
| `npm start` | 起 Expo 开发服务器 |
| `npm run build:apk` | 命令行打 release APK（等价于 `scripts/build-apk.sh`） |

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

仓库自带构建脚本，会自动探测 JDK 17+ 与 Android SDK、检查依赖是否就绪、重新生成原生工程、绑定固定证书、校验版本号，然后打包：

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
| `--abis x86_64` | 显式指定要构建的 ABI（逗号分隔），模拟器用 x86_64 |
| `--no-prebuild` | 跳过原生工程生成，直接用现有的 `android/`（默认是**会**重新生成） |
| `--fresh` | 先删掉整个 `android/` 再重新生成 |
| `--clean` | 清掉 gradle / CMake 缓存后全量重建 |

脚本优先用环境变量 `JAVA_HOME` / `ANDROID_HOME`；本机的特殊路径（代理、独立的 gradle 缓存目录等）写进 `scripts/build-apk.local.sh`（Windows 用 `scripts/build-apk.local.bat`）—— 该文件已被 `.gitignore` 忽略，不会进仓库。

用 Android Studio 的话，直接 **Build → Generate Signed App Bundle / APK** 也一样。

> **签名**：本地构建出来的 release APK 会由 `scripts/apply-release-signing.js` 自动绑定仓库里的固定证书（`signing/shadow-cast.keystore`），签名与 Release 页上的包完全一致 —— 所以**本地打的包可以直接覆盖安装到手机上**，不会丢数据，也不用卸载。
>
> ⚠️ 但也正因如此：**不要用本地打的包对外分发**。任何人都能用仓库里这把公开证书签出能覆盖安装的包。
>
> CI 侧还有一层：`scripts/inject-signing.js` 会优先用四个仓库 Secret（`KEYSTORE_BASE64` / `KEYSTORE_PASSWORD` / `KEY_ALIAS` / `KEY_PASSWORD`）注入的私有证书；没配这些 Secret 时，才回退到仓库里的固定证书。**本项目默认不要配这些 Secret** —— 那会让 Release 页的包换证书，等于让所有现有用户卸载重装、数据清空。要上架应用商店，请用你自己的 keystore 重新签名。
>
> CI 还会用 `apksigner verify --print-certs` 核对产物证书的 SHA-256 是否等于 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`，不等就直接让构建失败 —— 换证书这件事在 CI 里过不去。

### 命令行构建踩坑

- **只发一个 ABI 能显著减小体积**：`./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a`。默认会构建 armeabi-v7a / arm64-v8a / x86 / x86_64 四套，APK 约 103 MB；只留 arm64-v8a 约 **34 MB**（本仓库发布的版本就是只留 arm64）
- **NDK 版本要对上**：Expo SDK 58 要求的 NDK 版本见 `android/build.gradle` 里的 `ndkVersion`
- **Windows 构建还有两道长路径限制**（ninja 的 260 字符上限、CMake 建深层目录失败）。仓库附带了两个脚本处理它们，完整说明见 **[docs/build-windows.md](docs/build-windows.md)**

## 项目结构

```
app/                      expo-router 路由
  _layout.tsx             根 Stack 布局（初始化 SQLite、启动时清扫孤儿照片）
  index.tsx               新建卡片
  edit/[id].tsx           编辑已保存卡片（与新建共用 CardForm）
  history.tsx             历史（按年月分组）
  settings.tsx            设置（所在城市 / 清空数据 / 版本号）
  card/[id].tsx           卡片详情（保存相册 / 分享 / 编辑 / 删除）
src/
  types.ts                Card 数据模型
  database.ts             SQLite 封装（cards 表 + settings 表）
  cardService.ts          卡片与照片的联动（删除卡片、清空数据、回收未被引用的照片、清扫孤儿文件）
  photo.ts                选图 / 压缩 / 按内容指纹去重 / 落盘 / 删除
  templates.ts            三套模板配色
  theme.ts                设计 token（颜色 / 间距 / 圆角 / 字号 / 行高 / 阴影）
  hooks/
    useSunTimes.ts        按卡片日期 + 设置里的城市算日出日落
    useTabBarPadding.ts   给页面底部留出 Tab 栏高度
  lib/                    纯函数（无 RN 依赖，可直接被 vitest 覆盖）
    arc.ts                日光弧线的几何计算（跨度、高度、圆点坐标）
    captionLayout.ts      短句折行估算与字号降档
    cities.ts             可选城市经纬度表
    date.ts               本地日期格式化、月份网格、显示日期解析
    id.ts                 卡片主键生成
    photoLayout.ts        1~5 张照片的行列版式
    photoPath.ts          缩略图路径推导
    sun.ts                日出日落计算（NOAA 算法）
    weather.ts            天气 emoji、文案与氛围色渐变
  components/
    CardView.tsx          卡片渲染（照片版式、天气渐变层、日光弧线）
    CardForm.tsx          新建 / 编辑共用的表单
    PhotoPicker.tsx       照片选择与拖拽排序
    Calendar.tsx          日期选择
    ChipRow.tsx           天气 / 心情胶囊选择
    TemplatePicker.tsx    模板选择
    SectionTitle.tsx      小节标题
    PressableScale.tsx    按下缩放反馈
    TabBar.tsx            底部 Tab 栏
assets/                   图标与启动图；donate/ 下是 README 用的收款码
vitest.config.ts          测试配置（node 环境，只收 src/**/*.test.ts）
scripts/
  build-apk.sh            命令行打 release APK（Linux / macOS / Git Bash）
  build-apk.bat           命令行打 release APK（Windows）
  apply-release-signing.js  把仓库内固定证书绑到生成的 build.gradle 的 release 变体
  inject-signing.js       往生成的 build.gradle 里注入 release 签名配置（CI 私有证书）
  check-version.js        版本号一致性检查（package.json / app.json / 生成的 build.gradle）
  link-node-modules.bat   把 node_modules 移到短路径并联接回来（解决 260 字符限制）
  patch-sdk-ninja.bat     给 SDK 的 ninja.exe 打长路径补丁
  longpath-manifest.xml   上面那个脚本用的 manifest
signing/
  shadow-cast.keystore    发布用固定证书（公开证书，非隐私密钥；别名/口令见 README）
```

`src/lib/` 下的模块刻意不 import `react-native`：这样测试能在 node 环境里直接跑，
不需要 mock RN，也不必引入 jest-expo 那一套。每个模块旁边的 `*.test.ts` 就是它的用例。

`android/` 与 `ios/` 由 `npx expo prebuild` 生成，已在 `.gitignore` 中忽略。

## 数据与隐私

- 照片保存在 App 私有目录下的 `photos/` 子目录（SDK 58 expo-file-system：`new Directory(Paths.document, 'photos')`），删除卡片 / 清空数据时同步删除
- 卡片元数据（日期、天气、心情、地点、短句、模板、照片路径）存于 SQLite（`shadow-cast.db`）
- **本应用不包含任何网络上传逻辑**：没有后端、没有云同步、没有分析 SDK。照片与文字从不离开你的手机，导出 PNG 只写入系统相册
- 清空数据会删除 SQLite 全部记录与 `photos/` 目录，**不可恢复**
- **升级不会丢数据**：覆盖安装（从 Release 页下新版直接装）只替换 App 本体，`files/` 下的数据库与照片原地保留。会丢数据的情况只有两种 —— 主动卸载，以及签名变化导致的「必须卸载才能装」。

## 发版约定

本项目通过 GitHub Release 分发 APK，没有应用商店的更新通道，所以版本号和数据库结构都得手工守住。两条硬规则：

**1. 每次发版必须同时改三处，`versionCode` 必须严格递增**

| 文件 | 字段 |
| --- | --- |
| `app.json` | `expo.version`（语义版本，如 `1.3.0`） |
| `app.json` | `expo.android.versionCode`（**整数，只能变大**） |
| `package.json` | `version`（必须与 `expo.version` 相同） |

Android 拒绝安装 versionCode 不比旧包大的 APK（`INSTALL_FAILED_VERSION_DOWNGRADE`），而用户此时只能卸载重装 —— 数据一并清空。CI 里的 `scripts/check-version.js` 会拦下漏改：它比对 `package.json` 与 `app.json` 的版本是否一致、用上一个 tag 的 versionCode 要求严格递增、并检查生成的 `android/app/build.gradle` 里的 `versionCode` / `versionName` 与 `app.json` 一致（原生工程是 prebuild 出来的，忘了重生成就会带着旧 versionCode 打进去），任一不过直接失败。

**2. 改表结构必须写迁移**

`src/database.ts` 里的 `SCHEMA_VERSION` 是库结构版本，存在 SQLite 的 `PRAGMA user_version` 里；`MIGRATIONS[i]` 负责把库从版本 `i` 升到 `i+1`，整段跑在一个事务里，失败就整体回滚、下次启动重试。

加列 / 改列 / 建表时：**在 `MIGRATIONS` 末尾追加一步，并把 `SCHEMA_VERSION` 加一**。只改 `CREATE TABLE IF NOT EXISTS` 是无效的 —— 老用户的库已经存在那张表，`IF NOT EXISTS` 会直接跳过，新列永远不出现，查询报 `no such column`，表现就是「更新后历史页打不开、数据好像没了」。

**发版前最后一道人工验证**：在装着旧版、有数据的测试机上覆盖安装新包，确认历史卡片和照片还在。CI 能验签名和版本号，验不了真实数据。

## 路线图

- [x] 卡片编辑（改天气 / 心情 / 短句后重存）
- [x] 照片拖拽排序
- [ ] 更多模板（胶片 / 杂志风）与自定义配色
- [ ] 年度影子卡片合集（本地导出长图）
- [ ] Widget / 快捷指令直出当日卡片

## 支持项目

Shadow Cast 是开源软件（MIT），**免费、无广告、无内购**，也没有任何后端和付费墙。如果你用着顺手，一杯水就是最大的支持：

- **[爱发电 · shadowcast](https://afdian.com/a/shadowcast)** — 请我喝杯水 / 请我吃顿饭

也可以直接扫码：

<table>
  <tr>
    <td align="center">
      <img src="assets/donate/wechat.png" width="240" alt="微信收款码" /><br />
      <sub>微信</sub>
    </td>
    <td align="center">
      <img src="assets/donate/alipay.jpg" width="240" alt="支付宝收款码" /><br />
      <sub>支付宝</sub>
    </td>
  </tr>
</table>

赞助完全自愿，不影响任何功能使用；赞助的收入用于维护这个项目和开发新模板。

## 许可证

MIT License © 2026 ShadowOfJm

## 参与贡献

欢迎提 Issue 和 Pull Request。动手前建议先读一下：

- **[CONTRIBUTING.md](CONTRIBUTING.md)** — 怎么跑起来、怎么提 PR、提交信息怎么写
- **[docs/build-windows.md](docs/build-windows.md)** — Windows 构建的长路径坑

代码风格：TypeScript strict，组件拆到 `src/components/`，设计 token 集中在 `src/theme.ts`（不要在别处硬编码颜色和间距）。改完请跑 `npm run typecheck` 与 `npm test`（vitest，覆盖 `src/lib/` 下的纯函数）。
