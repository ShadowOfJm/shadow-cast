# Shadow Cast 1.2.2 发版与推送计划（待审核草稿）

> 状态：**只是计划，尚未执行任何提交/推送**。你确认后再动手。
> 生成时间：2026-12-17 08:45（Asia/Shanghai）

---

## 一、结论先行

**不能只推本地已有的那 2 个提交。** 工作区里还压着 43 项未提交改动，而昨天给你测的那个 APK，用的正是工作区代码。更关键的是：工作区里有两个修复是 **CI 构建能不能跑通的必要条件**——不带上它们，推上去的 tag 触发的 Release 工作流会直接失败。

---

## 二、当前局势

| 项目 | 状态 |
|---|---|
| 分支 | `main`，`origin/main` ahead 2、behind 0 |
| 已提交 ① | `c18da9c` feat: 发版前改造（数据防丢、备份导出/导入、UI 组件化、固定签名）31 文件 +3630/−211 |
| 已提交 ② | `773341a` chore(release): 版本号提升到 1.2.2，versionCode 4 |
| 本地 tag | `v1.2.2` → 指向 `773341a`（**尚未推送到远端**） |
| 远端 | `origin/main` = `754a29f`（12-13 的 1.2.1 之后一个 docs 提交） |
| 工作区 | 27 修改 + 2 删除 + 14 未跟踪 = **43 项未提交** |
| 当前代码质量 | `tsc --noEmit` exit 0；`vitest run` 16 文件 / 276 测试全过 |
| 昨天交付的 APK | 32.9 MB，arm64-v8a，versionCode 4，sha256 `850D08CD...A0331EB`，已用固定证书签名并 `apksigner verify` 通过 |

---

## 三、为什么必须带上工作区改动（证据）

这两处不是"顺手优化"，是不带就构建失败：

1. **`scripts/apply-release-signing.js`（已修改）**：已提交版本里的 `releaseBlockPattern` 正则会跨到 `signingConfigs.debug` 块，先把 debug 的签名行替换掉，release 块仍指向 debug，注入后断言失败。这正是我昨天本地构建时撞到的报错：
   > `[apply-release-signing] ERROR: 注入后校验失败 —— release buildType 未指向 signingConfigs.release（原来指向 debug），或 signingConfigs.release 块缺失。`

   工作区版本已加固正则并补了断言。CI 的 `Restore signing keystore` 一步用的就是这个脚本——旧版必挂。

2. **`scripts/release-cert.json`（未跟踪）**：`.github/workflows/release-apk.yml:149` 有
   > `EXPECTED_SHA256=$(node -p "require('./scripts/release-cert.json').sha256")`

   文件不进仓库，CI 的证书校验步骤读不到，`require` 直接抛错，构建失败。它也是 README 里对外公示的证书指纹权威副本。

另外 `vitest.config.ts` 已删除、`vitest.config.mts` 新增（未跟踪）——不带走的话 `npm test` 配置丢失，CI 的 Test 步骤也会挂。

**一句话：只推 2 个 commit 会推上去一个建不出包的 1.2.2。**

---

## 四、推送清单

### ✅ 应当一起提交

- 上述 3 个构建/测试关键文件：`scripts/apply-release-signing.js`、`scripts/release-cert.json`、`vitest.config.mts`
- 其余工作区改动：`src/database.ts`（+38 行，数据库迁移相关）、`src/backup.ts`、`src/photo.ts`、`src/lib/*`、各组件与页面、测试用例、`README.md`、`CONTRIBUTING.md`、`docs/build-windows.md`、`.github/workflows/release-apk.yml`、`scripts/build-apk.bat`、`scripts/inject-signing.js` 的删除
- 新测试：`src/cardService.test.ts`、`src/database.test.ts`、`src/photo.test.ts`、`src/lib/photoName.test.ts`、`src/lib/photoSize.test.ts`

### ❌ 明确排除

| 文件 | 原因 |
|---|---|
| `17` | 0 字节空文件，昨天 prebuild 时产生的垃圾 |
| `_monitor_deploy.ps1` | 会话内用的部署监控脚本，写死了本机 `127.0.0.1:63117` 端口，不属于项目 |

### ❓ 请你拍板

| 文件 | 情况 |
|---|---|
| `docs/location-sunrise-design.md` | 设计稿，开头写着「状态：设计稿，仅文档，未改代码」，内容是「从手动选城市到一键定位」的改造方案。跟本次 1.2.2 发版无关，建议单独提交或先不推。 |

---

## 五、执行顺序（**注意 tag 陷阱**）

`v1.2.2` 现在指向旧的 `773341a`。如果先提交工作区改动，HEAD 会前进到新 commit，而 tag 还留在旧位置——**推 tag 后 CI checkout 的是旧代码，照样构建失败**。所以顺序必须是：

1. 精确 `git add`（按上面的清单，**不用 `git add -A`**，免得把垃圾文件带进去）
2. `git commit` — 建议信息：
   > `fix: 发版收尾——修复签名注入正则、补齐证书指纹与测试配置`
3. `git tag -f v1.2.2` — 把本地 tag 挪到新 HEAD（远端还没有这个 tag，本地强移是安全的）
4. `git push origin main`
5. `git push origin v1.2.2` — 推送 tag 触发 Release 工作流
6. 盯 GitHub Actions 跑完，确认 Release 页出现 `shadow-cast-release.apk`

---

## 六、风险与待确认

- **SSH 推送可能做不了**：本机 `git ls-remote origin HEAD` 报 `ssh.exe: couldn't create signal pipe, Win32 error 5` + `fatal: Could not read from remote repository.`。这是环境限制，不是权限配置问题。若 `git push` 同样失败，备选方案：
  - 改用 HTTPS remote + Personal Access Token；
  - 或你在自己的终端里执行第 4、5 步（我可以把命令给你）。
- **远端 tag 未知**：因为 SSH 不通，无法确认远端是否已有别人推的 `v1.2.2`。若有，第 5 步会被拒，需要你确认是否 force push。
- **APK ABI**：这个包只有 `arm64-v8a`。README 也是这么写的，但如果想覆盖 x86 设备，得改 `-PreactNativeArchitectures` 重新构建。

---

## 七、完成标准

- [ ] `main` 与 `v1.2.2` 都指向包含工作区修复的那个新 commit
- [ ] GitHub Actions `Release APK` 工作流全绿（Typecheck / Test / Check version / Build / Verify cert 均通过）
- [ ] Release 页出现 `shadow-cast-release.apk`，证书 SHA-256 = `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`
- [ ] 干净环境下的新用户能下载安装，老用户能覆盖安装保住数据
