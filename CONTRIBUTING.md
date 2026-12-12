# 参与贡献

欢迎提 Issue 和 Pull Request。这个项目很小，评审通常一两天内就有回复。

## 跑起来

需要 **Node.js ≥ 20**。

```bash
npm install
npx expo start
```

用手机上的 [Expo Go](https://expo.dev/go) 扫终端二维码就能跑。同 Wi-Fi；也可以用 Expo Go 的 "Enter URL manually" 输入终端里的 `exp://` 地址。

首次选照片 / 保存到相册时按系统弹窗授权即可。

## 改代码前

- 类型是 **TypeScript strict**，`npm run typecheck` 必须过（CI 也会跑这一步）
- **设计 token 集中在 `src/theme.ts`** —— 颜色、间距、圆角、字号、阴影都在那里。新增 UI 请用 token，不要在组件里硬编码 `#rrggbb` 或魔法数字
- 组件拆到 `src/components/`，单个组件超过 ~150 行就考虑再拆
- 日期相关的工具函数在 `src/lib/date.ts`，别在组件里另写一份
- **本地文件操作**统一走 `src/photo.ts`，它已经处理了原生搬移（而不是读全量 bytes 再写）、缩略图与并发导入

## 提交信息

用中文或英文都行，格式参考 [Conventional Commits](https://www.conventionalcommits.org/)：

```
feat: 新增照片拖拽排序
fix: 导出 PNG 在深色模板下偏灰
docs: 补充 Windows 长路径说明
refactor: 把日历网格抽到 src/lib/date.ts
```

## 提 PR 前

```bash
npm run typecheck
```

如果改了构建相关的东西，也跑一次 `scripts/build-apk.sh`（见 [docs/build-windows.md](docs/build-windows.md)）。

## 报告 Bug

请带上：

- 手机型号与系统版本（设置页里能看到的 App 版本号也一并附上）
- 复现步骤
- 截图或录屏

## 隐私

这个 App 没有后端、没有云同步、没有分析 SDK —— 照片与文字不离开手机。**提 Issue 时不要贴含有你照片的截图**，需要复现问题时用模板里自带的示例图，或者先把照片裁掉敏感部分。

## 签名

仓库的 CI 用 Android 通用 debug 证书给 Release APK 签名，这是开源项目的标准做法。**keystore 永远不要提交进仓库**（`.gitignore` 已经挡掉了 `*.keystore` / `*.jks` / `keystore.properties`）。

想要带自有证书的构建，配好这四个仓库 Secret 即可：`KEYSTORE_BASE64` / `KEYSTORE_PASSWORD` / `KEY_ALIAS` / `KEY_PASSWORD`。CI 会通过 `scripts/inject-signing.js` 自动注入。
