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
 *   4. 若生成工程 android/app/build.gradle 存在，它的 versionCode/versionName
 *      必须与 app.json 一致（不存在则打印 warning 跳过）
 *
 * 第 3 项刻意不在本脚本里调 git：脚本只做纯文本判断，不依赖 git 可执行文件，
 * 本地、CI、任何沙箱里跑出来的结果都一样。取上一个版本的活儿交给调用方
 * （.github/workflows/release-apk.yml 里的 shell 步骤）。
 *
 * 第 4 项查的是「已经生成出来的原生工程」。android/ 在 .gitignore 里，
 * 每次 prebuild 都会重新生成 —— 如果 app.json 改了版本而生成工程还是旧的，
 * 打出来的 APK 带的就是旧 versionCode，装到用户手机上直接 VERSION_DOWNGRADE。
 * 所以 CI 在 prebuild 之后要再跑一次本脚本，让这种不一致硬失败。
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

// --- 4. 生成工程的版本号必须与 app.json 一致 ------------------------
// android/ 是 gitignore 的，prebuild 之前根本不存在，所以「不存在就跳过」——
// CI 里第一次跑本脚本就在 prebuild 之前，那时它必须安静放过。
const gradlePath = path.join(repoRoot, 'android', 'app', 'build.gradle')
if (!fs.existsSync(gradlePath)) {
  console.log(
    '[check-version] android/app/build.gradle 不存在，跳过生成工程版本号检查' +
      '（prebuild 之后才会生成；CI 里 prebuild 之后会再跑一次本脚本）'
  )
} else {
  const gradle = fs.readFileSync(gradlePath, 'utf8')
  const gradleVersionCode = gradle.match(/^\s*versionCode\s+(\d+)\s*$/m)
  const gradleVersionName = gradle.match(/^\s*versionName\s+["']([^"']+)["']\s*$/m)

  if (!gradleVersionCode) {
    fail('android/app/build.gradle 里找不到 versionCode')
  }
  if (!gradleVersionName) {
    fail('android/app/build.gradle 里找不到 versionName')
  }
  if (Number(gradleVersionCode[1]) !== versionCode) {
    fail(
      `生成工程的 versionCode (${gradleVersionCode[1]}) 与 app.json 的 ` +
        `expo.android.versionCode (${versionCode}) 不一致。` +
        '\n          打出来的 APK 会带旧 versionCode，Android 直接拒绝安装（VERSION_DOWNGRADE）。' +
        '\n          删掉 android/ 重新 npx expo prebuild --platform android 再试。'
    )
  }
  if (gradleVersionName[1] !== version) {
    fail(
      `生成工程的 versionName (${gradleVersionName[1]}) 与 app.json 的 ` +
        `expo.version (${version}) 不一致。` +
        '\n          删掉 android/ 重新 npx expo prebuild --platform android 再试。'
    )
  }
  console.log(
    `[check-version] 生成工程 version ${gradleVersionName[1]} / versionCode ${gradleVersionCode[1]} ✓`
  )
}
