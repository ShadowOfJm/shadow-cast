import { Image } from 'react-native'
import { Directory, File } from 'expo-file-system'
import * as ImageManipulator from 'expo-image-manipulator'
import * as ImagePicker from 'expo-image-picker'
// 照片目录从契约文件取：`src/photosDir.ts` 是唯一来源（备份模块也用它）。
// 本文件原来自己抄了一份 `photosDir()` + `PHOTOS_DIR_NAME`，两份定义迟早漂移，
// 漂移的结果是备份写到另一个目录、清扫却去另一个目录找孤儿。
import { photosDir, trashDir } from './photosDir'
// 缩略图路径的推导是纯字符串逻辑，抽到零依赖的 lib 里是为了能被 vitest 直接测
// （本文件依赖 react-native，node 环境下加载不了）。这里转出，保持公开 API 不变。
// 同一个 lib 里还有：孤儿判定（解析失败当保留）、回收站宽限期与保留目录过滤——
// 这些都是「误删照片」事故的核心判据，必须有测试覆盖，而本文件没法在 node 下加载。
import {
  THUMB_SUFFIX,
  fileNameCandidates,
  getThumbnailPath,
  isReservedEntryName,
  isTrashExpired,
  makeTrashEntryName,
  parseTrashEntryName,
} from './lib/photoPath'
import { randomSuffix } from './lib/id'
import {
  computeTargetSize,
  computeThumbSize,
} from './lib/photoSize'

export { getThumbnailPath }
// 宽限期常量也从这里转出：调用方（清扫、数据体检界面）多半是 import `photo.ts`
// 而不是零依赖的 lib，定义仍然只有 lib 里那一份。
export { ORPHAN_GRACE_MS } from './lib/photoPath'

/** 同时解码的图片数量上限。1600px 位图很占内存，低端机并发太高会 OOM。 */
const IMPORT_CONCURRENCY = 2
/**
 * 内容指纹在文件名里的前缀。带这个前缀的文件名本身就嵌了指纹，
 * 判重时一次目录列举就能找到同内容的已有文件，不用额外维护索引文件。
 */
const HASH_PREFIX = 'h-'
/**
 * 指纹在文件名里只留前 16 个十六进制字符（64 bit）。
 * 全写 64 位会让文件名长得没法排查问题；而 64 bit 在「几十张照片」的量级上
 * 撞车概率约 10^-13，实际不会发生，也远低于用户重复选图带来的收益。
 */
const HASH_LENGTH = 16
/**
 * 启动清扫就绪门控的兜底时长。正常情况清扫几十毫秒就结束，这个计时器用不上；
 * 但万一启动流程异常、没人调 markPhotosReady()，也不能让「添加照片」永久卡住。
 */
const PHOTOS_READY_TIMEOUT_MS = 5000

function buildFileName(): string {
  return `${Date.now()}-${randomSuffix()}.jpg`
}

/* ---------------- 启动清扫的就绪门控 ---------------- */

let resolvePhotosReady: (() => void) | null = null
let photosReadyDone = false
const photosReady = new Promise<void>((resolve) => {
  resolvePhotosReady = resolve
})
/**
 * 兜底超时。惰性创建：没有导入发生时不该在模块加载时就挂一个计时器。
 * 只建一次，后续等待复用同一个 promise。
 */
let photosReadyTimeout: Promise<void> | null = null
/** 兜底超时是否触发过：触发后说明清扫「可能仍在跑」，导入必须靠互斥锁兜底。 */
let photosReadyTimedOut = false

/**
 * 等启动清扫结束再动照片目录。
 *
 * 启动时会把「没有任何卡片引用」的文件删掉，而导入恰好处在
 * 「文件已经落盘、卡片还没保存」的状态——两者并发时清扫会把用户刚选的照片
 * 当孤儿删掉，用户点保存后卡片里就是一片空白。所以所有会往 photos/ 写新文件的
 * 入口都先等这个 promise。
 */
export function whenPhotosReady(): Promise<void> {
  // 已经就绪时直接返回，不再为一个早已完成的门控挂计时器。
  if (photosReadyDone) {
    return Promise.resolve()
  }
  if (!photosReadyTimeout) {
    photosReadyTimeout = new Promise<void>((resolve) => {
      setTimeout(() => {
        photosReadyTimedOut = true
        resolve()
      }, PHOTOS_READY_TIMEOUT_MS)
    })
  }
  return Promise.race([photosReady, photosReadyTimeout])
}

/**
 * 5s 兜底是否触发过。超时后「就绪」不再可靠，导入方必须持有互斥锁
 * 才能保证不与仍在运行的启动清扫并发（见 `withPhotosBusyLock`）。
 */
export function hasPhotosReadyTimedOut(): boolean {
  return photosReadyTimedOut
}

/**
 * 由启动流程在清扫结束后调用。**失败路径也必须调用**，
 * 否则导入会被门控卡到兜底超时，用户白等 5 秒。
 */
export function markPhotosReady(): void {
  photosReadyDone = true
  resolvePhotosReady?.()
  resolvePhotosReady = null
}

/* ---------------- 与启动清扫互斥的忙锁 ---------------- */

/**
 * 照片目录操作的串行锁，尾指针永远是一个已吞掉异常的 promise。
 *
 * 启动清扫（`sweepOrphanPhotos`）和备份恢复（`importBackup`）都会往 photos/
 * 写文件并读库；两者并发时清扫会把「已落盘、卡片还没写库」的照片当孤儿移走，
 * 恢复出的卡片就是一片空白。仅靠 `whenPhotosReady()` 不够：5s 兜底超时后
 * 清扫可能仍在跑（见 `hasPhotosReadyTimedOut`）。所以两个入口都持有同一把锁，
 * 由锁保证互斥，兜底超时只负责「不再无限等待」，不负责放行并发。
 */
let photosBusyTail: Promise<unknown> = Promise.resolve()

export function withPhotosBusyLock<T>(action: () => Promise<T>): Promise<T> {
  // 前一个任务无论成功失败都不阻断后一个；action 的异常原样抛给自己的调用方。
  const run = photosBusyTail.then(action, action)
  photosBusyTail = run.then(() => undefined, () => undefined)
  return run
}

/**
 * 列表显示该用哪个文件：缩略图存在就用缩略图，否则退回原图。
 * 缩略图是这次改动才有的，之前导入的照片没有，直接拿 `getThumbnailPath()`
 * 去渲染会指向不存在的文件（列表出空白），所以显示路径统一走这里。
 *
 * 注意：比 `getThumbnailPath()` 多一次同步的 `exists` 探测（一次 stat，
 * 微秒级）。相对于省掉的整张 1600px 位图解码，这点开销可以忽略。
 */
export function getDisplayPhotoPath(originalPath: string): string {
  const thumbPath = getThumbnailPath(originalPath)
  try {
    if (new File(thumbPath).exists) {
      return thumbPath
    }
  } catch {
    // 路径非法时当作没有缩略图。
  }
  return originalPath
}

/**
 * 生成列表用缩略图。缩略图只是加速列表，失败不应影响原图导入。
 * 失败时不复制原图顶替：那样「缩略图」还是 1600px，列表照样要把整张位图读进内存，
 * 等于白占一份磁盘。缺失的缩略图由 `getDisplayPhotoPath()` 退回原图路径。
 */
async function writeThumbnail(originalPath: string, width: number, height: number): Promise<void> {
  try {
    const result = await ImageManipulator.manipulateAsync(
      originalPath,
      [{ resize: computeThumbSize(width, height) }],
      { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG }
    )
    await new File(result.uri).move(new File(getThumbnailPath(originalPath)), { overwrite: true })
  } catch {
    // 缩略图生成失败不影响原图可用，列表会退回加载原图。
  }
}

/**
 * 恢复备份后的缩略图补生成。
 *
 * 备份只含原图字节（缩略图可再生）。恢复出来的原图没有缩略图时，
 * _history 列表要每次解码 1600px 位图，低端机上明显卡顿。这里读取图片尺寸
 * 后复用「缺缩略图则补生成」的同一条路径：尺寸读不出来就跳过（缩略图是可再生的
 * 加速产物，失败不该让整次恢复回滚）。
 */
export async function ensureThumbnailForRestoredPhoto(originalPath: string): Promise<void> {
  if (hasThumbnail(originalPath)) {
    return
  }
  let size: { width: number; height: number } | null = null
  try {
    size = await Image.getSize(originalPath)
  } catch {
    size = null
  }
  if (size && size.width > 0 && size.height > 0) {
    await writeThumbnail(originalPath, size.width, size.height)
  }
}

function hasThumbnail(originalPath: string): boolean {
  try {
    return new File(getThumbnailPath(originalPath)).exists
  } catch {
    return false
  }
}

/**
 * 算文件内容指纹。SDK 58 的 `expo-file-system` 只有 `file.digest(算法)`
 * 这一个入口（没有 `File.hash()`），返回小写十六进制。
 *
 * 算不出来时返回 null：宁可这次不去重、多占一份磁盘，
 * 也不能因为指纹失败让用户存不了卡片。
 */
async function digestFile(file: File): Promise<string | null> {
  try {
    return await file.digest('SHA-256')
  } catch {
    return null
  }
}

/**
 * 目录里有没有同指纹的文件，有就返回它的路径。
 * 只比对文件名里的指纹段，不做全量 digest 复核：命中率取决于前缀长度，
 * 16 个十六进制字符的撞车概率可以忽略，复核反而要给每次导入多读一遍文件。
 *
 * 必须排除缩略图：`h-<指纹>-xxx.jpg` 的缩略图叫 `h-<指纹>-xxx.thumb.jpg`，
 * 同样以指纹段开头，不排除就会把缩略图当成「已有原图」返回，
 * 卡片里显示的就是一张 256px 的糊图。
 *
 * 返回值用 `new File(dir, name)` 重新拼一次，而不是直接用 `list()` 给的 uri：
 * 卡片里存的是 `target.uri` 这种拼法，两条路径必须字面相同，
 * 否则「同一张图」在照片数组里会因为字符串不等而变成两条。
 */
function findExistingByDigest(dir: Directory, digest: string): string | null {
  const marker = `${HASH_PREFIX}${digest.slice(0, HASH_LENGTH)}-`
  try {
    for (const entry of dir.list()) {
      // 跳过保留目录（回收站 `photos/.trash/`）：里面的文件是「等满宽限期才删」的孤儿，
      // 不是「正在使用的照片」。判重时命中它会让新导入的照片复用一份
      // 马上就要被删掉的文件——过几天卡片就变成空白。
      if (isReservedEntryName(entry.name)) {
        continue
      }
      if (!(entry instanceof File)) {
        continue
      }
      if (entry.name.endsWith(THUMB_SUFFIX)) {
        continue
      }
      if (entry.name.startsWith(marker)) {
        return new File(dir, entry.name).uri
      }
    }
  } catch {
    // 列举失败当作没有已有文件，继续走正常导入。
  }
  return null
}

export async function pickImages(maxCount: number): Promise<string[]> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ImagePicker.MediaTypeOptions.Images,
    allowsMultipleSelection: true,
    selectionLimit: maxCount,
    quality: 1,
  })
  if (result.canceled || !result.assets) {
    return []
  }
  return result.assets.map((asset) => asset.uri)
}

/**
 * 把压缩好的临时文件挪进 photos/ 并生成缩略图，返回最终路径。
 * 抽出来是为了让「判重 + 落盘」能在同一个临界区里完成（见 importPhoto）。
 */
async function persistCompressed(
  temp: File,
  dir: Directory,
  name: string,
  size: { width: number; height: number }
): Promise<string> {
  const target = new File(dir, name)
  try {
    await temp.move(target, { overwrite: true })
  } catch {
    // 跨卷或目标被占用时 move 会失败，退回原生 copy（同样不过 JS 堆）。
    await temp.copy(target, { overwrite: true })
    if (temp.exists) {
      temp.delete()
    }
  }
  await writeThumbnail(target.uri, size.width, size.height)
  return target.uri
}

/** 丢弃压缩出来的临时副本（它在 cache 目录，删不掉也不影响结果）。 */
function discardTemp(temp: File): void {
  try {
    if (temp.exists) {
      temp.delete()
    }
  } catch {
    // 系统会自己回收 cache 目录。
  }
}

/**
 * 正在落盘中的指纹 → 落盘任务的 promise。
 *
 * 判重是「先查目录、再写文件」，两个并发导入如果都先查、再各自写，
 * 就会都查不到对方（文件还没落），同一份内容存成两个文件。
 * 并发上限是 2，同一批里选到「内容相同但 uri 不同」的两张图（相册里的重复副本）
 * 正好会撞上。用这张表把同指纹的并发导入合并成一次落盘。
 */
const inFlightDigests = new Map<string, Promise<string>>()

export async function importPhoto(sourceUri: string): Promise<string> {
  // 启动清扫还在跑时先等它结束，否则刚写下的文件会被当孤儿删掉。
  await whenPhotosReady()
  const dir = photosDir()
  if (!dir.exists) {
    dir.create()
  }
  let size: { width: number; height: number } | null = null
  try {
    size = await Image.getSize(sourceUri)
  } catch {
    size = null
  }
  const actions = size
    ? [{ resize: computeTargetSize(size.width, size.height) }]
    : []
  const compressed = await ImageManipulator.manipulateAsync(
    sourceUri,
    actions,
    { compress: 0.85, format: ImageManipulator.SaveFormat.JPEG }
  )
  // manipulateAsync 的结果落在 cache 目录，是本次调用独占的临时文件，
  // 原生层直接 move 到目标路径，不用把几百 KB 的字节读进 JS 堆再写一遍。
  const temp = new File(compressed.uri)
  // 指纹算在**压缩后即将落盘的这份字节**上，而不是源文件：
  // 真正占磁盘的是这份 1600px jpg，同一份字节只该存一份；
  // 而源图换个副本、换个容器格式再选一次，本来就不该被当成同一张照片。
  const digest = await digestFile(temp)

  // 算不出指纹：退回老的随机命名。这次不去重，但导入不能因此失败。
  if (!digest) {
    return persistCompressed(temp, dir, buildFileName(), compressed)
  }

  const existing = findExistingByDigest(dir, digest)
  if (existing) {
    // 命中已有文件：丢掉刚压缩出来的临时副本，直接复用已有路径。
    // 代价只是一次白压缩，比「先落盘再删」少一次磁盘写入和一次删除。
    discardTemp(temp)
    // 上次导入时缩略图可能生成失败过，这里补一次；否则列表要整张原图解码。
    if (!hasThumbnail(existing)) {
      await writeThumbnail(existing, compressed.width, compressed.height)
    }
    return existing
  }

  // 同指纹的另一次导入正在落盘：等它，直接复用它的路径，自己不再写一份。
  const inFlight = inFlightDigests.get(digest)
  if (inFlight) {
    discardTemp(temp)
    return inFlight
  }

  // 有指纹就把指纹写进文件名，下次判重只需一次目录列举。
  const task = persistCompressed(
    temp,
    dir,
    `${HASH_PREFIX}${digest.slice(0, HASH_LENGTH)}-${randomSuffix()}.jpg`,
    compressed
  )
  inFlightDigests.set(digest, task)
  try {
    return await task
  } finally {
    inFlightDigests.delete(digest)
  }
}

/**
 * 批量导入，并发上限 2。原来 `Promise.all` 会同时解码全部图片，
 * 5 张 1600px 位图的峰值内存很容易把低端机顶穿。
 *
 * 逐张容错：某一张失败只跳过它，不中断整批——用户选 5 张，其中 1 张
 * 是不可读文件时，另外 4 张应该照常入库。返回值只含成功的路径，
 * 且保持传入顺序（并发完成顺序是不确定的，按完成顺序 push 会让照片乱序）。
 */
export async function importPhotos(sourceUris: string[]): Promise<string[]> {
  // 先把重复的源 uri 去掉：同一批里选了同一张图两次时，两个并发任务
  // 会各自算指纹、各自落一份文件（判重是「先查后写」，并发时都查不到对方），
  // 去重之后这种并发竞争根本不会发生。
  const sources = Array.from(new Set(sourceUris))
  const results: (string | null)[] = new Array<string | null>(sources.length).fill(null)
  let cursor = 0
  const run = async (): Promise<void> => {
    while (cursor < sources.length) {
      const index = cursor
      cursor += 1
      try {
        results[index] = await importPhoto(sources[index])
      } catch {
        // 单张坏图跳过，保留 null 占位，最后统一过滤
      }
    }
  }
  const workers: Promise<void>[] = []
  const workerCount = Math.min(IMPORT_CONCURRENCY, sources.length)
  for (let i = 0; i < workerCount; i++) {
    workers.push(run())
  }
  await Promise.all(workers)
  // 再按路径去一次重：不同 uri 指向同一份内容（比如同一张图的两个副本）时，
  // 指纹判重会让它们拿到同一条路径，卡片里不该出现两张一模一样的照片，
  // PhotoPicker 的 key 也不能重复。按输入顺序保留第一次出现的那张。
  const seen = new Set<string>()
  const unique: string[] = []
  for (const path of results) {
    if (path !== null && !seen.has(path)) {
      seen.add(path)
      unique.push(path)
    }
  }
  return unique
}

export async function removePhoto(storedPath: string): Promise<void> {
  const file = new File(storedPath)
  if (file.exists) {
    file.delete()
  }
  const thumbPath = getThumbnailPath(storedPath)
  // 幂等：传进来的已经是缩略图路径时，上面已经删掉，这里不再重复。
  if (thumbPath !== storedPath) {
    const thumb = new File(thumbPath)
    if (thumb.exists) {
      thumb.delete()
    }
  }
}

/**
 * 这里**故意不提供** `removePhotos()` 这种批量删文件的导出。
 * 导入去重之后，一个文件可能被多张卡片共用，无条件批量删就是 B6 要修的 bug。
 * 需要批量删时请走 `src/cardService.ts`，它会在删之前先查引用计数。
 */

/**
 * 列出 photos/ 里没有被任何卡片引用、可以删掉的文件。
 *
 * 保留集合里要带上每个原图的缩略图路径：缩略图是从原图推导出来的，
 * 原图被保留时它的缩略图必须留着；反过来「原图已删、缩略图还在」的悬空文件
 * 不在保留集合里，会被一起回收——比只扫原图更干净。
 *
 * `options.unknownPhotoPaths`：**有卡片的 photoPaths 解析失败**时必须传 true。
 *
 * 为什么要这个开关：解析失败意味着「我们不知道那张卡片引用了哪些文件」。
 * 此时任何文件都可能是它正在用的——把整个 photos/ 目录当成孤儿来回收，
 * 等于赌用户没点过那张卡。所以这里的做法是**一个都不删**（返回空数组）：
 * 「全部保留」是唯一能保证不丢照片的选项。
 *
 * 目录不存在时返回空数组而不是抛错，调用方（启动流程）不用先判断。
 */
export function listOrphanPhotoFiles(
  referencedPaths: string[],
  options?: { unknownPhotoPaths?: boolean }
): string[] {
  // 有未知卡片 → 全部按「被引用」处理，本次不回收任何文件。
  if (options?.unknownPhotoPaths) {
    return []
  }
  return listUnreferencedPhotoFiles(referencedPaths)
}

/**
 * 列出 photos/ 里没有被任何卡片引用、可以回收的文件（**不做**未知判断）。
 *
 * 与 `listOrphanPhotoFiles` 的区别只有「未知卡片」这一项：这里假设调用方
 * 已经知道所有卡片的引用集合是完整的。数据体检要统计孤儿数量，
 * 用的是这个版本（未知存在时它给出的只是一个上界，体检界面会同时显示
 * 「未知卡片数」，让用户知道这个数字不可全信）。
 *
 * 目录列举时跳过保留目录（`photos/.trash/`）：回收站里的文件是「已判定为孤儿、
 * 但还在宽限期内」的文件，不是「没人用的新文件」。把它们当成孤儿再处理一遍，
 * 回收站就会变成黑洞，文件永远出不来。
 */
export function listUnreferencedPhotoFiles(referencedPaths: string[]): string[] {
  const dir = photosDir()
  if (!dir.exists) {
    return []
  }
  const keep = new Set<string>()
  for (const path of referencedPaths) {
    for (const name of fileNameCandidates(path)) {
      keep.add(name)
    }
    for (const name of fileNameCandidates(getThumbnailPath(path))) {
      keep.add(name)
    }
  }
  let entries: (Directory | File)[] = []
  try {
    entries = dir.list()
  } catch {
    // 目录被系统回收 / 权限异常时当作空目录：清扫跳过，别让启动流程崩。
    return []
  }
  const orphans: string[] = []
  for (const entry of entries) {
    // 跳过保留目录（回收站）。
    if (isReservedEntryName(entry.name)) {
      continue
    }
    if (!(entry instanceof File)) {
      continue
    }
    // 候选名口径与备份导出一致：uri 可能是百分号编码，目录列举是解码后的名字。
    const names = fileNameCandidates(entry.uri)
    if (!names.some((name) => keep.has(name))) {
      orphans.push(entry.uri)
    }
  }
  return orphans
}

/* ---------------- 孤儿宽限期：回收站 ---------------- */

/**
 * 列出 photos/ 下的普通文件（不含回收站目录项、不含子目录）。
 *
 * 数据体检（`src/storageHealth.ts`）用它统计照片数与占用字节；
 * 回收站里的文件不计入——那些文件已经判定为孤儿，用户看到的
 * 「我的照片占了多少空间」应该只算真正还在用的照片。
 */
export function listPhotoFiles(): File[] {
  const dir = photosDir()
  if (!dir.exists) {
    return []
  }
  let entries: (Directory | File)[] = []
  try {
    entries = dir.list()
  } catch {
    return []
  }
  const files: File[] = []
  for (const entry of entries) {
    if (isReservedEntryName(entry.name)) {
      continue
    }
    if (entry instanceof File) {
      files.push(entry)
    }
  }
  return files
}

/** 列出回收站里的文件（`photos/.trash/` 下）。回收站不存在时返回空数组。 */
export function listTrashFiles(): File[] {
  const dir = trashDir()
  if (!dir.exists) {
    return []
  }
  let entries: (Directory | File)[] = []
  try {
    entries = dir.list()
  } catch {
    return []
  }
  const files: File[] = []
  for (const entry of entries) {
    if (entry instanceof File) {
      files.push(entry)
    }
  }
  return files
}

/**
 * 把一个孤儿文件移进回收站（`photos/.trash/`），不真删。
 *
 * 为什么要宽限期：孤儿判定本质是**猜**——卡片刚导入还没落库、
 * `photoPaths` 解析失败、或者引用它的卡片被误删，都会让一个**仍在使用**的文件
 * 被误判成孤儿。原来误判即删除，用户直接丢照片；现在误判只会让文件
 * 在回收站躺 7 天，期间还能被捞回来（见 `restoreFromTrash`）。
 *
 * 移不动（文件被占用、回收站建不出来）时返回 false：留在 photos/ 里
 * 总比半路失败把文件搞坏好，下次启动再试。
 */
export async function moveToTrash(uri: string): Promise<boolean> {
  try {
    const source = new File(uri)
    if (!source.exists) {
      return false
    }
    const dir = trashDir()
    if (!dir.exists) {
      // `intermediates` 保证连父目录（photos/）一起建；`idempotent` 让并发清扫
      // 撞到同一个回收站目录时不会抛错。
      dir.create({ intermediates: true, idempotent: true })
    }
    // 回收站里的文件名带「进入回收站的时间戳」：
    // 过期判断需要一个可靠的「它什么时候进的回收站」，而文件自身的 mtime
    // 是照片的创建时间（move 不会改 mtime），一张老照片会当场被真删。
    // 时间戳同时保证不撞名：同一个文件名被先后移进回收站两次也不会撞。
    //
    // 但同一毫秒里搬两个同名文件仍会撞（`move` 撞名会抛
    // DestinationAlreadyExists，文件留在原地，下次清扫再撞一次，永远搬不走）。
    // 撞名时把时间戳 +1ms 依次试：时间戳只用来算「躺了多久」，
    // 偏一毫秒完全不影响过期判断。
    const base = Date.now()
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const target = new File(dir, makeTrashEntryName(source.name, base + attempt))
      if (target.exists) {
        continue
      }
      await source.move(target)
      return true
    }
    return false
  } catch {
    return false
  }
}

/**
 * 删掉回收站里已经过了宽限期的文件，返回真删掉的文件数。
 *
 * 判据优先用文件名里编进去的「进入回收站的时间戳」——
 * 那是唯一可靠的「它在回收站里躺了多久」的来源。
 *
 * 认不出时间戳（老版本移进来的文件）时退回用 `File.lastModified`：
 * 文件的 mtime 是照片的创建时间，所以这种情况下的过期判断偏保守
 * （老照片会马上被删），但只影响**本功能上线前**就已经在回收站里的文件，
 * 新流程移进来的文件一律带时间戳。
 *
 * 读不到 mtime 时**保留**（宁可多占一点磁盘，也不能因为读不到时间就删用户文件）。
 */
export function purgeExpiredTrash(now: number = Date.now()): number {
  let deleted = 0
  for (const file of listTrashFiles()) {
    const { enteredAt } = parseTrashEntryName(file.name)
    // 时间戳认不出来时退回文件 mtime；读不到 / 0 / 负数 / 非有限值都视为未知并保留。
    // `file.lastModified` 在某些环境会抛（权限 / 文件系统不支持），必须纳入 try/catch。
    let fallback: number | null = null
    try {
      const mtime = file.lastModified
      if (typeof mtime === 'number' && mtime > 0 && Number.isFinite(mtime)) {
        fallback = mtime
      }
    } catch {
      // 读不到 mtime 就保留。
    }
    const reference = enteredAt ?? fallback
    if (!isTrashExpired(reference, now)) {
      continue
    }
    try {
      file.delete()
      deleted += 1
    } catch {
      // 删不掉（被占用）就留着，下次启动再试。
    }
  }
  return deleted
}

/**
 * 把「卡片正在引用、但文件已经躺在回收站里」的文件搬回 photos/。
 *
 * 为什么需要：孤儿判定会出错。一个文件被误判成孤儿移进回收站之后，
 * 引用它的卡片就变成空白了（卡片里存的是完整 uri，文件挪走就找不到）。
 * 宽限期只有在「能搬回来」时才有意义，所以每次清扫前都先做一次还原：
 * 只要还有卡片引用这个文件名，就把它搬回 photos/。
 *
 * 搬回时以**文件名**为准（卡片里存的是 `photos/xxx.jpg` 这种完整 uri，
 * 但目录 uri 的规范化方式可能不同，比对文件名才稳）。
 *
 * 返回搬回来的文件数。
 */
export async function restoreFromTrash(referencedPaths: string[]): Promise<number> {
  const dir = photosDir()
  const trash = listTrashFiles()
  if (trash.length === 0) {
    return 0
  }
  // 回收站里的文件名带时间戳前缀，比对时要去掉前缀拿回原文件名。
  const trashByName = new Map<string, File>()
  for (const file of trash) {
    const { originalName } = parseTrashEntryName(file.name)
    trashByName.set(originalName, file)
  }
  const wanted = new Set<string>()
  for (const path of referencedPaths) {
    for (const name of fileNameCandidates(path)) {
      wanted.add(name)
    }
    for (const name of fileNameCandidates(getThumbnailPath(path))) {
      wanted.add(name)
    }
  }
  let restored = 0
  for (const name of wanted) {
    const source = trashByName.get(name)
    if (!source) {
      continue
    }
    try {
      if (!dir.exists) {
        dir.create({ intermediates: true, idempotent: true })
      }
      const target = new File(dir, name)
      if (target.exists) {
        // photos/ 下已经有同名文件（内容可能是另一张），不动它——
        // 覆盖会把正在用的文件换掉。
        continue
      }
      await source.move(target)
      restored += 1
    } catch {
      // 搬不回来就留着，等下一次启动再试。
    }
  }
  return restored
}

export async function clearPhotosDir(): Promise<void> {
  const dir = photosDir()
  if (dir.exists) {
    dir.delete()
  }
}
