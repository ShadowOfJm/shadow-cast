import { Image } from 'react-native'
import { Directory, File, Paths } from 'expo-file-system'
import * as ImageManipulator from 'expo-image-manipulator'
import * as ImagePicker from 'expo-image-picker'

const PHOTOS_DIR_NAME = 'photos'
const MAX_EDGE = 1600
/** 列表缩略图长边。history 的格子是 64dp，256px 在 3x 屏上还有余量。 */
const THUMB_MAX_EDGE = 256
const THUMB_SUFFIX = '.thumb.jpg'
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

function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 8)
}

function buildFileName(): string {
  return `${Date.now()}-${randomSuffix()}.jpg`
}

function photosDir(): Directory {
  return new Directory(Paths.document, PHOTOS_DIR_NAME)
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
      setTimeout(resolve, PHOTOS_READY_TIMEOUT_MS)
    })
  }
  return Promise.race([photosReady, photosReadyTimeout])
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

function computeTargetSize(width: number, height: number): { width: number; height: number } {
  const longest = Math.max(width, height)
  if (longest <= MAX_EDGE) {
    return { width, height }
  }
  const scale = MAX_EDGE / longest
  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  }
}

function computeThumbSize(width: number, height: number): { width: number; height: number } {
  const longest = Math.max(width, height)
  if (longest <= THUMB_MAX_EDGE) {
    return { width, height }
  }
  const scale = THUMB_MAX_EDGE / longest
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/**
 * 从原图路径推导缩略图路径：同目录下把扩展名换成 `.thumb.jpg`。
 * `file:///…/1733-abc.jpg` → `file:///…/1733-abc.thumb.jpg`
 * 纯字符串推导，不碰文件系统，可以在渲染里直接调用。
 * 已经是缩略图路径时原样返回（幂等），避免被重复调用时叠出 `.thumb.thumb.jpg`。
 */
export function getThumbnailPath(originalPath: string): string {
  if (originalPath.endsWith(THUMB_SUFFIX)) {
    return originalPath
  }
  const slash = originalPath.lastIndexOf('/')
  const dot = originalPath.lastIndexOf('.')
  if (dot > slash) {
    return `${originalPath.slice(0, dot)}${THUMB_SUFFIX}`
  }
  return `${originalPath}${THUMB_SUFFIX}`
}

/**
 * 取路径最后一段（文件名）。目录列举和卡片里存的路径要判等时只看文件名：
 * `list()` 返回的 uri 与 `new File()` 拼出来的 uri 在 scheme/父路径规范化上
 * 可能不一致，而 photos/ 下的文件名是我们自己生成的（纯 ASCII 数字字母和 `-`），
 * 不会被百分号编码，文件名才是稳定且唯一的键。
 */
function getFileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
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
 * 目录不存在时返回空数组而不是抛错，调用方（启动流程）不用先判断。
 */
export function listOrphanPhotoFiles(referencedPaths: string[]): string[] {
  const dir = photosDir()
  if (!dir.exists) {
    return []
  }
  const keep = new Set<string>()
  for (const path of referencedPaths) {
    keep.add(getFileName(path))
    keep.add(getFileName(getThumbnailPath(path)))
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
    if (!(entry instanceof File)) {
      continue
    }
    if (!keep.has(getFileName(entry.uri))) {
      orphans.push(entry.uri)
    }
  }
  return orphans
}

export async function clearPhotosDir(): Promise<void> {
  const dir = photosDir()
  if (dir.exists) {
    dir.delete()
  }
}
