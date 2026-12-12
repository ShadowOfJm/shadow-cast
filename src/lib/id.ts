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
