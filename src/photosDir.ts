/**
 * 照片目录的唯一来源。
 *
 * 为什么单独成一个文件：目录路径原来只写在 `src/photo.ts` 里，但备份模块
 * （`src/backup.ts`）也要往同一个目录读写照片，而它不该 import `photo.ts`
 * ——那个模块拉着 react-native / expo-image-manipulator，和照片存取没有关系。
 * 把这个常量与两个目录构造器放这里，两边共用一份定义，路径就不会各写一份然后漂移。
 */
import { Directory, Paths } from 'expo-file-system'

/** 原图与缩略图的存放目录名（`Paths.document` 下）。 */
export const PHOTOS_DIR_NAME = 'photos'

/**
 * 宽限期回收站：孤儿照片先进这里，过期才真删。
 *
 * 名字带点，让它不可能和照片文件名（`<时间戳>-<随机>.jpg`）撞上；
 * 同时所有列举照片的地方都要跳过它，否则回收站里的文件会被当成新的孤儿。
 */
export const TRASH_DIR_NAME = '.trash'

/** 照片目录：`files/photos/`。不保证已存在，调用方自行判断。 */
export function photosDir(): Directory {
  return new Directory(Paths.document, PHOTOS_DIR_NAME)
}

/** 回收站目录：`files/photos/.trash/`，孤儿照片的过渡位置。 */
export function trashDir(): Directory {
  return new Directory(Paths.document, PHOTOS_DIR_NAME, TRASH_DIR_NAME)
}
