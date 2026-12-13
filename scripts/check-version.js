#!/usr/bin/env node
/**
 * 发版前的版本号防呆检查。在 CI 里于 `expo prebuild` 之前跑，任何一项不过就退出 1。
 *
 * 为什么需要这个：Android 要求新包的 versionCode **严格大于**已安装的旧包，
 * 否则安装时直接报 INSTALL_FAILED_VERSION_DOWNGRADE。用户此时唯一的出路是
 * 卸载重装 —— 而卸载会连同 `files/` 里的 SQLite 和照片一起删掉，数据永久丢失。
 * versionCode 是手工改 app.json 的，漏改一次就是这个后果，所以让机器来拦。
 *
 * 检查项：
 *   1. app.json 的 expo.version 与 package.json 的 version 一致
 *   2. versionCode 是正整数
 *   3. 若环境变量 PREVIOUS_VERSION_CODE 有值（CI 用 git 取上一个 tag 的值传进来），
 *      则要求当前 versionCode 严格大于它
 *
 * 第 3 项刻意不在本脚本里调 git：脚本只做纯文本判断，不依赖 git 可执行文件，
 * 本地、CI、任何沙箱里跑出来的结果都一样。取上一个版本的活儿交给调用方
 * （.github/workflows/release-apk.yml 里的 shell 步骤）。
 */
const fs = require('fs')
const path = require('path')

const repoRoot = path.join(__dirname, '..')

function fail(message) {
  console.error(`[check-version] ERROR: ${message}`)
  process.exit(1)
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(repoRoot, file), 'utf8'))
}

const appJson = readJson('app.json')
const packageJson = readJson('package.json')

const version = appJson.expo?.version
const versionCode = appJson.expo?.android?.versionCode

if (typeof version !== 'string' || !version) {
  fail('app.json 缺少 expo.version')
}
if (!Number.isInteger(versionCode) || versionCode < 1) {
  fail(`app.json 的 expo.android.versionCode 必须是正整数，当前是 ${JSON.stringify(versionCode)}`)
}

// --- 1. 两处 version 必须一致 ---------------------------------------
if (packageJson.version !== version) {
  fail(
    `package.json 的 version (${packageJson.version}) 与 app.json 的 expo.version (${version}) 不一致`
  )
}

// --- 2. versionCode 必须递增 ----------------------------------------
const rawPrevious = process.env.PREVIOUS_VERSION_CODE
if (rawPrevious === undefined || rawPrevious === '') {
  console.log('[check-version] 未提供 PREVIOUS_VERSION_CODE，跳过 versionCode 递增检查')
} else {
  const previous = Number(rawPrevious)
  if (!Number.isInteger(previous)) {
    // 传了却传坏，不能当没传静默放过——那正是这道门要防的漏网。
    fail(`PREVIOUS_VERSION_CODE 不是整数：${JSON.stringify(rawPrevious)}`)
  }
  if (versionCode <= previous) {
    fail(
      `versionCode 没有递增：当前 ${versionCode}，上一个版本是 ${previous}。` +
        '\n          Android 会拒绝安装，用户只能卸载重装 —— 卸载会清空卡片与照片。' +
        '\n          改 app.json 的 expo.android.versionCode 为一个更大的整数后重试。'
    )
  }
  console.log(`[check-version] versionCode ${previous} → ${versionCode} ✓`)
}

console.log(`[check-version] version ${version} / versionCode ${versionCode} OK`)
