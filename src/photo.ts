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

function buildFileName(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`
}

function photosDir(): Directory {
  return new Directory(Paths.document, PHOTOS_DIR_NAME)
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

export async function importPhoto(sourceUri: string): Promise<string> {
  const dir = photosDir()
  if (!dir.exists) {
    dir.create()
  }
  const target = new File(dir, buildFileName())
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
  try {
    await temp.move(target, { overwrite: true })
  } catch {
    // 跨卷或目标被占用时 move 会失败，退回原生 copy（同样不过 JS 堆）。
    await temp.copy(target, { overwrite: true })
    if (temp.exists) {
      temp.delete()
    }
  }
  await writeThumbnail(target.uri, compressed.width, compressed.height)
  return target.uri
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
  const results: (string | null)[] = new Array<string | null>(sourceUris.length).fill(null)
  let cursor = 0
  const run = async (): Promise<void> => {
    while (cursor < sourceUris.length) {
      const index = cursor
      cursor += 1
      try {
        results[index] = await importPhoto(sourceUris[index])
      } catch {
        // 单张坏图跳过，保留 null 占位，最后统一过滤
      }
    }
  }
  const workers: Promise<void>[] = []
  const workerCount = Math.min(IMPORT_CONCURRENCY, sourceUris.length)
  for (let i = 0; i < workerCount; i++) {
    workers.push(run())
  }
  await Promise.all(workers)
  return results.filter((item): item is string => item !== null)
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

export async function removePhotos(storedPaths: string[]): Promise<void> {
  for (const storedPath of storedPaths) {
    await removePhoto(storedPath)
  }
}

export async function clearPhotosDir(): Promise<void> {
  const dir = photosDir()
  if (dir.exists) {
    dir.delete()
  }
}
