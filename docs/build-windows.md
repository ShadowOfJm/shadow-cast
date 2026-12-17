# Windows 构建踩坑

> 本页内容原本在 README 首屏，因为篇幅较长移到这里。Linux / macOS 上构建不需要看。

- **只发一个 ABI 能显著减小体积**：`./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a`。默认会构建 armeabi-v7a / arm64-v8a / x86 / x86_64 四套，APK 约 103 MB；只留 arm64-v8a 约 **34 MB**（本仓库发布的版本就是只留 arm64）
- **NDK 版本要对上**：Expo SDK 58 要求的 NDK 版本见 `android/build.gradle` 里的 `ndkVersion`

## 快速开始

```bat
REM 打包（会自动探测 JDK 17+ 与 Android SDK）
scripts\build-apk.bat
```

`JAVA_HOME`（指向 **JDK 17 及以上均可**，JDK 21/25 也支持 Expo 58 的 Gradle 插件）与 `ANDROID_HOME` 不强制要求预先设置：脚本会先检查它们，没设或版本不对时自动探测常见安装位置（与 `build-apk.sh` 一致），探测到后同时设置 `ANDROID_HOME` 与 `ANDROID_SDK_ROOT`（`patch-sdk-ninja.bat` 会读后者）。此外还需要已装好的 `node_modules`。若自动探测失败，可在 `scripts/build-apk.local.bat` 里显式设置 `JAVA_HOME` / `ANDROID_HOME`。

本机特有的路径（代理、独立的 gradle 缓存目录、额外的 PATH 目录）写进 `scripts/build-apk.local.bat`：

```bat
set "GRADLE_USER_HOME=D:\gradle-home"
set "PATH=D:\AndroidSdk\build-tools\36.0.0;%PATH%"
```

该文件已在 `.gitignore` 中，不会进仓库。

## Windows 长路径（最容易卡住的地方）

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

