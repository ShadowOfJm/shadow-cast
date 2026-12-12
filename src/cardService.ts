import { clearAll, deleteCard, listCards } from './database'
import { clearPhotosDir, listOrphanPhotoFiles, removePhoto } from './photo'
import type { Card } from './types'

/**
 * 卡片 + 照片文件的编排层。
 *
 * 为什么要有这一层：`src/database.ts` 只管 SQLite，`src/photo.ts` 只管文件系统，
 * 两者都不该知道对方存在。但「删卡片要不要删文件」这件事必须同时看两边——
 * 导入去重之后，同一张照片可能被两张卡片引用，直接删文件会把另一张卡片的
 * 照片删成空白。把这个判断收在这里，调用点（详情页 / 历史页 / 设置页）
 * 就只需要说「删这张卡片」，不用各自抄一遍引用检查。
 */

/** 库里所有卡片引用到的照片路径（去重）。清扫和引用计数都以它为「保留集合」。 */
function collectReferencedPaths(cards: Card[]): Set<string> {
  const referenced = new Set<string>()
  for (const card of cards) {
    for (const path of card.photoPaths) {
      referenced.add(path)
    }
  }
  return referenced
}

/**
 * 删掉这些照片文件里「已经没有任何卡片引用」的那些。
 *
 * `stillReferenced` 必须是**删除之后**重新查出来的集合：调用方先在库里删掉记录，
 * 再拿剩下的卡片来查，被删卡片自己的路径自然就不在集合里了。
 */
async function removeUnreferencedPhotos(paths: string[], stillReferenced: Set<string>): Promise<void> {
  // 同一张照片可能在一张卡片里出现两次，或者被同一批里的多张卡片引用，
  // 先本地去重，避免对同一个路径重复 stat / delete。
  const unique = new Set(paths)
  for (const path of unique) {
    if (stillReferenced.has(path)) {
      continue
    }
    try {
      await removePhoto(path)
    } catch {
      // 单张删不掉（被系统占用、已经被清理）不该中断整次删除，
      // 留下一个孤儿文件比「卡片删了一半」更容易收拾——启动清扫会兜底回收。
    }
  }
}

/**
 * 删除一张卡片，并回收只有它在用的照片文件。
 * 返回被删掉的卡片；卡片本来就不存在时返回 null（不删任何文件）。
 */
export async function deleteCardWithPhotos(id: string): Promise<Card | null> {
  const deleted = deleteCard(id)
  if (!deleted) {
    return null
  }
  // 记录已经删了，这里查到的就是「别的卡片」的引用。
  const stillReferenced = collectReferencedPaths(listCards())
  await removeUnreferencedPhotos(deleted.photoPaths, stillReferenced)
  return deleted
}

/**
 * 清空全部卡片与照片。
 *
 * 这里用 `clearPhotosDir()` 整目录删而不是逐个文件删：清空之后没有任何卡片了，
 * photos/ 里的东西（包括本来就没人引用的孤儿文件、失败留下的临时文件）
 * 全都不该留，整目录删最彻底也最快。
 */
export async function clearAllWithPhotos(): Promise<void> {
  clearAll()
  await clearPhotosDir()
}

/**
 * 从「还没保存的表单」里移除一张照片。
 *
 * 新建页的删除叉只表示「这张不放进这张卡片」，不代表文件该消失：
 * 导入去重之后它可能是某张已保存卡片正在用的那一份，直接删文件
 * 会让已保存的卡片变成空白。所以这里也走一次引用检查。
 */
export async function removePhotoIfUnreferenced(path: string): Promise<void> {
  try {
    const referenced = collectReferencedPaths(listCards())
    if (referenced.has(path)) {
      return
    }
  } catch {
    // 查库失败时不敢删：留着文件只是多占几百 KB，删错就是丢用户的照片。
    return
  }
  try {
    await removePhoto(path)
  } catch {
    // 删不掉就留着，启动清扫会兜底回收。
  }
}

/**
 * 清扫孤儿照片：photos/ 里存在、但没有任何卡片引用的文件全部删掉。
 *
 * 只在 App 启动时调用。**不要在新建页的导入流程里调**——那时候照片刚落盘、
 * 卡片还没保存，一清扫就会把用户刚选的照片删掉。
 *
 * 失败静默：清扫是纯粹的磁盘回收，扫不动最多是继续占着空间，
 * 绝不该让 App 起不来。
 */
export async function sweepOrphanPhotos(): Promise<number> {
  try {
    const referenced = collectReferencedPaths(listCards())
    const orphans = listOrphanPhotoFiles(Array.from(referenced))
    for (const uri of orphans) {
      try {
        await removePhoto(uri)
      } catch {
        // 单个文件删不掉就跳过，下次启动再试。
      }
    }
    return orphans.length
  } catch {
    return 0
  }
}
