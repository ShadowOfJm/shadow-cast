/**
 * 本地主键生成。卡片存在本机 SQLite 里，不需要服务端发号。
 */

/** 生成 v4 形状的 UUID，只用于本地主键 */
export function makeId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

/**
 * 短随机串，用于文件名改名避让（`xxx-imported-<rand>.jpg`）。
 *
 * 原来 `photo.ts` 和 `backup.ts` 各抄了一份，行为一致但定义漂移时
 * 两边生成的文件名规则会悄悄分叉。抽到这里后只有这一份实现。
 * 6 位 36 进制约 21 亿种取值，避让时最多试 20 次，撞名概率可忽略。
 */
export function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 8)
}
