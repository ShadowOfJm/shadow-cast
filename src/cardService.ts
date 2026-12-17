import { clearAll, deleteCard, listCardsWithParseIssues } from './database'
import {
  clearPhotosDir,
  listOrphanPhotoFiles,
  moveToTrash,
  purgeExpiredTrash,
  removePhoto,
  restoreFromTrash,
  withPhotosBusyLock,
} from './photo'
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
 * 读全库，得到「保留集合」以及「有没有卡片的 photoPaths 是未知的」。
 *
 * `unknown` 为 true 时，调用方**必须**放弃删除任何照片文件：
 * 有一张卡片的 `photoPaths` 解析失败（字段被截断 / 被写坏），
 * 我们就不知道它引用了哪些文件；此时任何「看起来没人引用」的文件
 * 都有可能是它正在用的，删掉就是在赌用户没点过那张卡。
 *
 * 这比「把未知卡片当没有照片」安全得多——代价只是多占一点磁盘，
 * 而误删的代价是用户永久丢失照片。
 */
function readReferencedState(): {
  referenced: Set<string>;
  unknown: boolean;
  cardCount: number;
} {
  const { cards, unknownPhotoPathCardIds } = listCardsWithParseIssues()
  return {
    referenced: collectReferencedPaths(cards),
    unknown: unknownPhotoPathCardIds.length > 0,
    cardCount: cards.length,
  }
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
  const state = readReferencedState()
  // 有未知卡片 → 它的文件可能正是这几张里的一张，本次不删任何文件。
  // 这和清扫是同一条规则：宁可文件多占一点，也不能把在用的照片删掉。
  if (state.unknown) {
    return deleted
  }
  await removeUnreferencedPhotos(deleted.photoPaths, state.referenced)
  return deleted
}

/**
 * 清空全部卡片与照片。
 *
 * 这里用 `clearPhotosDir()` 整目录删而不是逐个文件删：清空之后没有任何卡片了，
 * photos/ 里的东西（包括本来就没人引用的孤儿文件、失败留下的临时文件）
 * 全都不该留，整目录删最彻底也最快。
 *
 * 顺序是「先删目录、再清库」：原来先清库的话，目录删除失败（文件被占用、
 * 权限异常）会留下「库已空、照片全成孤儿」的状态——用户再也无法从卡片里
 * 找回那些照片。现在删目录失败就原样抛错，库一动不动，提示用户重试。
 */
export async function clearAllWithPhotos(): Promise<void> {
  // 删目录失败不吞：保留库，由调用方提示用户重试。
  await clearPhotosDir()
  clearAll()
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
    const state = readReferencedState()
    // 有未知卡片 → 我们不知道它是不是在用这张照片，不删。
    if (state.unknown) {
      return
    }
    const referenced = state.referenced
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
 * 清扫孤儿照片：photos/ 里存在、但没有任何卡片引用的文件移进回收站，
 * 回收站里过了宽限期（7 天）的文件真删掉。
 *
 * 只在 App 启动时调用。**不要在新建页的导入流程里调**——那时候照片刚落盘、
 * 卡片还没保存，一清扫就会把用户刚选的照片删掉。
 *
 * 三道闸门（每道都可能是「本次一个文件都不删」）：
 *
 * 1. **查库失败**（`listCards()` 抛错）→ 什么都不删。
 *    查不到引用集合就等于把整个 photos/ 当孤儿，那是删库级别的数据丢失。
 * 2. **库里 0 张卡片** → 什么都不删。
 *    「库里空了」有两种可能：用户真的清空了数据，或者库读出来是空的但
 *    文件还在（比如换机、库被系统回收、查询被截断）。这两种可能长得一样，
 *    分不出来时一律按后者处理——多占一点磁盘，错了只是清一次回收站。
 * 3. **有卡片的 photoPaths 解析失败（未知）** → 什么都不删。
 *    我们不知道那张卡片引用了哪些文件，它正在用的照片可能正躺在候选名单里。
 *
 * 宽限期：孤儿文件不会立刻消失，先 `move` 进 `photos/.trash/`，
 * 满 7 天（`ORPHAN_GRACE_MS`）才真删。理由见 `src/photo.ts` 的 `moveToTrash`。
 * 每次清扫还会先做一次「还原」：回收站里如果有文件仍被某张卡片引用，
 * 把它搬回 photos/（说明上次判错了，照片别丢）。
 *
 * 返回值语义：**本次处理的文件数**（移进回收站的 + 真删掉的）。
 * 之前这个值是「删掉的文件数」，语义变了但方向一致（都是本次动过的文件数），
 * 调用方（`app/_layout.tsx`）只拿它当日志用，不影响行为。
 *
 * 失败静默：清扫是纯粹的磁盘回收，扫不动最多是继续占着空间，
 * 绝不该让 App 起不来。
 */
export async function sweepOrphanPhotos(): Promise<number> {
  // 与备份恢复共用一把忙锁（`importBackup` 在写照片+写卡片期间也持有它）：
  // 5s 门控兜底超时后清扫可能仍在跑，只有互斥锁能保证「已落盘、卡片未写库」
  // 的照片不会被当孤儿移走（数据1 / 低15）。
  return withPhotosBusyLock(() => sweepOrphanPhotosLocked())
}

async function sweepOrphanPhotosLocked(): Promise<number> {
  try {
    // 闸门 1 + 3：查库失败 / 有未知卡片。
    // `readReferencedState()` 抛错时整个清扫放弃（catch 返回 0）。
    const state = readReferencedState()

    // 闸门 2：库里一张卡片都没有 → 本次不删任何文件。
    // 注意判据是「卡片数」而不是「引用集合大小」：一张没有照片的卡片
    // 也会让引用集合为空，但那不代表库里空了。
    if (state.cardCount === 0) {
      return 0
    }

    // 闸门 3：有未知卡片 → 本次不删任何文件。
    if (state.unknown) {
      return 0
    }

    const referenced = Array.from(state.referenced)

    // 先还原：回收站里仍被引用的文件说明上次判错了，搬回来。
    await restoreFromTrash(referenced)

    // 再回收：把没人引用的文件移进回收站（不是直接删）。
    // `unknownPhotoPaths` 再显式传一次：即使上面的闸门将来被改动，
    // 这一层也会在「有未知卡片」时返回空数组（一个文件都不删）。
    const orphans = listOrphanPhotoFiles(referenced, { unknownPhotoPaths: state.unknown })
    let handled = 0
    for (const uri of orphans) {
      const moved = await moveToTrash(uri)
      if (moved) {
        handled += 1
      }
    }

    // 最后清回收站：过了 7 天的文件真删。
    handled += purgeExpiredTrash()

    return handled
  } catch {
    return 0
  }
}
