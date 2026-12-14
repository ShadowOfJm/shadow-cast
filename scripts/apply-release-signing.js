#!/usr/bin/env node
/**
 * 把「仓库内固定的那把发布证书」绑到生成工程的 release 变体上。
 *
 * 为什么要这个脚本：android/ 整个在 .gitignore 里，每次 `npx expo prebuild`
 * 都会重新生成，生成工程里 release 变体默认指向 `signingConfigs.debug`
 * （即 android/app/debug.keystore）。如果签名材料是「每台机器自己生成」的，
 * 不同机器、不同时间打出来的 APK 证书就不一样 —— 而 Android 只允许**同签名**
 * 的包覆盖安装，用户一升级就撞 INSTALL_FAILED_UPDATE_INCOMPATIBLE，
 * 只能卸载重装，卸载会连同 SQLite 和 photos/ 一起清掉，数据不可恢复。
 *
 * 所以证书必须**固定**：仓库里放一把 keystore，任何机器、任何时间构建，
 * 都用同一把公钥签名。scripts/inject-signing.js 是给 CI 注入「私有证书」
 * 用的（四个 Secret）；本脚本注入的是「公开的发布证书」。两者不冲突：
 * 先跑 inject-signing.js（若配了 Secret）再跑本脚本，本脚本只在
 * release signingConfig **还不存在**时补上，绝不覆盖 —— 私有证书优先。
 *
 * 用法：
 *   node scripts/apply-release-signing.js
 *
 * 环境变量（都有默认值，一般不用设）：
 *   COMMIT_KEYSTORE_FILE  keystore 路径。默认用仓库内相对路径 ../../signing/shadow-cast.keystore
 *   COMMIT_KEYSTORE_PASSWORD / COMMIT_KEY_ALIAS / COMMIT_KEY_PASSWORD  口令与别名
 *
 * 注意这里刻意**不**复用 inject-signing.js 的 KEYSTORE_FILE / KEYSTORE_PASSWORD /
 * KEY_ALIAS / KEY_PASSWORD：那四个名字是 CI 用来注入**私有**证书的，
 * 同名会让本脚本误以为要签私有证书。两边各用各的变量名，互不干扰。
 */
const fs = require('fs')
const path = require('path')

const repoRoot = path.join(__dirname, '..')
const gradlePath = path.join(repoRoot, 'android', 'app', 'build.gradle')

const KEYSTORE_PASSWORD = process.env.COMMIT_KEYSTORE_PASSWORD || 'shadowcast'
const KEY_ALIAS = process.env.COMMIT_KEY_ALIAS || 'shadowcast'
const KEY_PASSWORD = process.env.COMMIT_KEY_PASSWORD || 'shadowcast'

// keystore 路径在 gradle 里用**相对路径**（相对 android/app），这样生成出来的
// 工程挪到别的机器/别的目录也仍然指得对。CI 与本地都走这一条。
const DEFAULT_RELATIVE_KEYSTORE = '../../signing/shadow-cast.keystore'
const KEYSTORE_FILE = process.env.COMMIT_KEYSTORE_FILE || DEFAULT_RELATIVE_KEYSTORE

// 没有生成工程就没什么可注入的 —— 脚本不该因此失败（CI 里 prebuild 之后才调它）。
if (!fs.existsSync(gradlePath)) {
  console.warn(
    `[apply-release-signing] ${path.relative(repoRoot, gradlePath)} 不存在，跳过` +
      '（先跑 npx expo prebuild --platform android）'
  )
  process.exit(0)
}

// keystore 不在就别硬签，让 Gradle 自己报错会更清楚。
const keystorePath = path.isAbsolute(KEYSTORE_FILE)
  ? KEYSTORE_FILE
  : path.resolve(path.dirname(gradlePath), KEYSTORE_FILE)
if (!fs.existsSync(keystorePath)) {
  console.error(
    `[apply-release-signing] ERROR: 找不到 keystore：${keystorePath}\n` +
      '                仓库里应当有一份 signing/shadow-cast.keystore（见 README 的签名章节）。'
  )
  process.exit(1)
}

let gradle = fs.readFileSync(gradlePath, 'utf8')

// 已经有 release signingConfig（多半是 inject-signing.js 用私有证书注入了），
// 不动它 —— 私有证书优先级更高，不能被公开证书顶掉。
if (gradle.includes('signingConfigs.release')) {
  console.log('[apply-release-signing] release signingConfig 已存在，跳过')
  process.exit(0)
}

// release 变体现在指向的 signingConfig 名（一般是 debug）。先记下来，
// 好知道要把哪一处替换成 signingConfigs.release。
const releaseBlockPattern = /release \{\n(\s*)(?:(?:\/\/[^\n]*\n\s*)*)signingConfig signingConfigs\.(\w+)/
const anchor = gradle.match(releaseBlockPattern)
if (!anchor) {
  console.error(
    '[apply-release-signing] ERROR: 找不到 release buildType 里的 signingConfig 行，' +
      '无法确认要替换哪一处。'
  )
  process.exit(1)
}
const indent = anchor[1]

// 把 release 变体指向新的 signingConfigs.release
gradle = gradle.replace(
  new RegExp(
    `(release \\{\\n\\s*(?:\\/\\/[^\\n]*\\n\\s*)*)signingConfig signingConfigs\\.${anchor[2]}`
  ),
  '$1signingConfig signingConfigs.release'
)

// 在 signingConfigs 块里追加 release 配置。
const releaseConfig = [
  `${indent}release {`,
  `${indent}    // 仓库内固定的发布证书。必须是同一把，否则用户无法覆盖安装升级。`,
  `${indent}    storeFile file("${KEYSTORE_FILE.replace(/\\/g, '/')}")`,
  `${indent}    storePassword "${KEYSTORE_PASSWORD}"`,
  `${indent}    keyAlias "${KEY_ALIAS}"`,
  `${indent}    keyPassword "${KEY_PASSWORD}"`,
  `${indent}}`,
].join('\n')

// 插到 signingConfigs 的 debug 配置之后。
const signingAnchor = /(signingConfigs \{\s*\n\s*debug \{[\s\S]*?\n\s*\})/
if (!signingAnchor.test(gradle)) {
  console.error('[apply-release-signing] ERROR: 找不到 signingConfigs.debug 块')
  process.exit(1)
}
gradle = gradle.replace(signingAnchor, `$1\n${releaseConfig}`)

fs.writeFileSync(gradlePath, gradle)
console.log(
  `[apply-release-signing] release 变体已绑定固定证书：${KEYSTORE_FILE}（别名 ${KEY_ALIAS}）`
)
