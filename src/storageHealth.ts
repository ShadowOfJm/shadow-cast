/**
 * 数据体检：一眼看出「库里的卡片」和「磁盘上的照片」是否还对得上。
 *
 * 为什么需要这个模块：照片丢失是**沉默**的——卡片还在、照片没了，
 * 用户只能看到一片空白，而 App 不会告诉他「有 3 张卡片的照片不见了」。
 * 发版前最需要的能力就是把这个事实显式化：缺图卡片、孤儿文件、
 * 解析失败（状态未知）的卡片各有多少。
 *
 * **同步函数**：调用方（设置页的「数据体检」按钮）在 React 里直接调用即可，
 * 不需要 await。底层 expo-file-system 的目录列举 / stat / size 都是同步的，
 * SQLite 用的也是 `openDatabaseSync`。
 */
import { listCardsWithParseIssues } from './database'
import { listPhotoFiles, listUnreferencedPhotoFiles } from './photo'
import { THUMB_SUFFIX, fileNameCandidates } from './lib/photoPath'

export interface StorageHealth {
  /** 库里的卡片总数。 */
  cardCount: number;
  /**
   * photos/ 下的**原图**数量（缩略图不计入）。
   *
   * 为什么不把缩略图算进去：用户心里的「我有几张照片」= 卡片里的照片张数，
   * 缩略图是列表加速的副产物。界面显示「照片 12 张」比「照片 24 张」更符合直觉。
   */
  photoFileCount: number;
  /**
   * photos/ 下的全部文件占用字节（原图 + 缩略图 + 待回收的孤儿）。
   *
   * 这里算全部：用户关心的是「照片一共占了多少空间」，缩略图也是实打实的磁盘占用。
   */
  photoBytes: number;
  /** 库里有引用、但文件已经不在磁盘上的卡片 id。 */
  missingPhotoCardIds: string[];
  /** photos/ 下没有任何卡片引用的文件数（原图与悬空缩略图都算，它们都能回收）。 */
  orphanFileCount: number;
  /** photoPaths 解析失败（状态未知）的卡片 id。 */
  unknownPhotoPathCardIds: string[];
}

/**
 * 跑一次数据体检。
 *
 * 为什么每一项都要「宁可多报也不漏报」：
 * - `missingPhotoCardIds`：库引用了、文件没了 = 用户已经丢了照片，必须报。
 * - `orphanFileCount`：文件还在、没人引用 = 白占磁盘，可以回收。
 *   **但如果同时存在未知卡片，这个数字只是一个上界**（见下），不能当成
 *   「这些文件一定没人用」——界面必须同时显示未知卡片数提醒用户。
 * - `unknownPhotoPathCardIds`：这些卡片的引用关系我们读不出来，
 *   既不能算缺图也不能算孤儿，只能原样报给用户。
 *
 * 为什么体检不触发任何删除：体检是**只读**的。它只是把事实报出来，
 * 删不删由用户决定（设置页可以提示去跑一次安全清扫）。
 */
export function getStorageHealth(): StorageHealth {
  const { cards, unknownPhotoPathCardIds } = listCardsWithParseIssues()

  // photos/ 下的文件（跳过回收站目录项 `photos/.trash/`）。
  const files = listPhotoFiles()
  let photoBytes = 0
  let photoFileCount = 0
  // **原图**的文件名集合：用来判断「卡片引用的文件还在不在」。
  // 不能用全部文件名：原图丢了但缩略图还在时，用全部文件名会判成「没丢」，
  // 而用户看到的确实是一片模糊/空白——那正是要报出来的缺图。
  const originalNames = new Set<string>()
  for (const file of files) {
    // `size` 读不出来时是 0，不会抛错；累加 0 不影响其它文件的统计。
    photoBytes += file.size
    if (!file.name.endsWith(THUMB_SUFFIX)) {
      photoFileCount += 1
      originalNames.add(file.name)
    }
  }

  // 缺图：库里有引用、磁盘上却没有对应文件。
  //
  // 只看原图：缩略图是从原图推导出来的，原图在、缩略图丢了时列表会退回原图，
  // 那不是用户丢了照片，不报缺图。
  const missingPhotoCardIds: string[] = []
  for (const card of cards) {
    if (card.photoPaths.length === 0) {
      // 未知卡片的 photoPaths 也是空数组——它已经被单独报进
      // `unknownPhotoPathCardIds` 了，不能同时算成「缺图」。
      continue
    }
    // 与备份导出 / 孤儿清扫同一口径：uri 里的文件名可能是百分号编码，
    // 磁盘上的真实名字是解码形式，两边候选名都试过才算「缺图」。
    const missing = card.photoPaths.some(
      (path) => !fileNameCandidates(path).some((name) => originalNames.has(name))
    )
    if (missing) {
      missingPhotoCardIds.push(card.id)
    }
  }

  // 孤儿：photos/ 下没有任何卡片引用的文件。
  // 未知卡片存在时这个数字是上界（可能把未知卡片正在用的文件也算进来），
  // 所以同时要看 `unknownPhotoPathCardIds`。
  const orphanFileCount = listUnreferencedPhotoFiles(
    cards.flatMap((card) => card.photoPaths)
  ).length

  return {
    cardCount: cards.length,
    photoFileCount,
    photoBytes,
    missingPhotoCardIds,
    orphanFileCount,
    unknownPhotoPathCardIds,
  }
}
