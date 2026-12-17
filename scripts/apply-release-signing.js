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
 * 都用同一把公钥签名。本脚本注入的就是这把「公开的发布证书」，不涉及
 * 任何私有证书 / Secret —— 换证书会让所有用户无法覆盖安装升级，所以
 * 这里刻意不提供那条路径。
 *
 * 用法：
 *   node scripts/apply-release-signing.js
 *
 * 环境变量（都有默认值，一般不用设）：
 *   COMMIT_KEYSTORE_FILE  keystore 路径。默认用仓库内相对路径 ../../signing/shadow-cast.keystore
 *   COMMIT_KEYSTORE_PASSWORD / COMMIT_KEY_ALIAS / COMMIT_KEY_PASSWORD  口令与别名
 *
 * 环境变量刻意用 COMMIT_ 前缀：与常见的 KEYSTORE_* 名字区分开，避免
 * 有人误以为这里能传一把不同的证书进来。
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

// 已经有 release signingConfig 就不动它 —— 不覆盖任何已有的签名配置。
if (gradle.includes('signingConfigs.release')) {
  console.log('[apply-release-signing] release signingConfig 已存在，跳过')
  process.exit(0)
}

// release buildType 里现在指向的 signingConfig 名（一般是 debug）。先记下来，
// 好知道要把哪一处替换成 signingConfigs.release。
//
// 正则加固：expo 模板的缩进/换行为空格，但不同版本可能混入 \r\n、行尾空格、
// 以及 `signingConfig signingConfigs.debug` 后面带注释。用 \s* 容忍空白与换行，
// 用 [^\n]* 容忍行尾注释，并只在 buildTypes 的 release 块里找（不误伤 signingConfigs.release）。
const releaseBlockPattern =
  /(?:^|\n)\s*buildTypes\s*\{[\s\S]*?(?:^|\n)[ \t]*release\s*\{[\s\S]*?(?:^|\n)[ \t]*signingConfig\s+signingConfigs\.([A-Za-z_][\w]*)/m
const anchor = gradle.match(releaseBlockPattern)
if (!anchor) {
  console.error(
    '[apply-release-signing] ERROR: 找不到 release buildType 里的 signingConfig 行，' +
      '无法确认要替换哪一处。'
  )
  process.exit(1)
}
const currentSigningConfig = anchor[1]
const indent = '        ' // signingConfigs 块内使用的缩进（见下方 releaseConfig）

// 把 release buildType 指向新的 signingConfigs.release。
// 用上面同一个健壮的 buildTypes 片段做替换，避免只凭一个宽松正则把别处的同名行改掉。
gradle = gradle.replace(
  releaseBlockPattern,
  (fullMatch) => {
    // release 块是 fullMatch 的结尾，替换最后出现的那处 signingConfig 行；
    // debug 块排在它前面，绝不能误伤。早先这里用的是不带 g 的 replace,
    // 只会改到第一处（debug 块），release 块原封不动 —— 注入后校验因此必然失败。
    const sigLine = /signingConfig\s+signingConfigs\.[A-Za-z_][\w]*/g
    let m, last = null
    while ((m = sigLine.exec(fullMatch)) !== null) last = m
    if (!last) return fullMatch
    return (
      fullMatch.slice(0, last.index) +
      'signingConfig signingConfigs.release' +
      fullMatch.slice(last.index + last[0].length)
    )
  }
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

// 插到 signingConfigs 的 debug 配置之后。\s* 容忍 \r\n 与缩进差异。
const signingAnchor = /(signingConfigs\s*\{[\s\S]*?debug\s*\{[\s\S]*?\n\s*\})/
if (!signingAnchor.test(gradle)) {
  console.error('[apply-release-signing] ERROR: 找不到 signingConfigs.debug 块')
  process.exit(1)
}
gradle = gradle.replace(signingAnchor, `$1\n${releaseConfig}`)

// 注入后断言：release buildType 必须真正指向 signingConfigs.release，
// 且新的 signingConfigs.release 块确实写进了文件。regex 加固再多，升级 expo 模板后
// 仍可能悄悄失配——到 Gradle 构建阶段才发现签名不对就太晚了（Users 会 INSTALL_FAILED_UPDATE_INCOMPATIBLE）。
const verifyPattern =
  /(?:^|\n)\s*buildTypes\s*\{[\s\S]*?(?:^|\n)[ \t]*release\s*\{[\s\S]*?(?:^|\n)[ \t]*signingConfig\s+signingConfigs\.release\b/m
const verifies = gradle.match(verifyPattern) && /\n\s*release\s*\{\s*\n[\s\S]*?storeFile\s+file\(/.test(gradle)
if (!verifies) {
  console.error(
    '[apply-release-signing] ERROR: 注入后校验失败 —— release buildType 未指向 ' +
      `signingConfigs.release（原来指向 ${currentSigningConfig}），或 signingConfigs.release 块缺失。`
  )
  process.exit(1)
}

fs.writeFileSync(gradlePath, gradle)
console.log(
  `[apply-release-signing] release 变体已绑定固定证书：${KEYSTORE_FILE}（别名 ${KEY_ALIAS}）`
)
