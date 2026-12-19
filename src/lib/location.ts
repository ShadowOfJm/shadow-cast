/**
 * 日出日落位置的选择逻辑（纯函数）。
 *
 * 位置来源有两种（见 docs/location-sunrise-design.md 第 3 节）：
 * - 'gps'：用户点「使用当前位置」后存下的经纬度字符串；
 * - 其余（'city' / null / 未知值）：按 city id 查内置城市表，没设置过或 id 失效时按上海兜底。
 *
 * 零 expo / react-native 依赖：只依赖城市表，vitest 的 node 环境可以直接跑。
 */

import { getCity } from './cities'

/** 没设置过位置时的兜底城市：上海（东经 121.47°，最贴近 UTC+8 的基准经线 120°） */
const DEFAULT_CITY_ID = 'shanghai'

export interface ResolvedLocation {
  latitude: number
  longitude: number
  /** true = 没选过有效城市，当前按上海兜底；UI 据此标注「默认（上海）」 */
  isDefault: boolean
}

/** gps 模式下解析一个坐标字符串；缺失、空串、非数字、非有限值都返回 null */
function parseCoordinate(raw: string | null): number | null {
  if (raw === null) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : null
}

/**
 * 把设置里的原始值解析成生效的经纬度。
 *
 * - mode === 'gps'：两个坐标都必须合法，否则返回 null（不退回城市，避免用户以为在用当前位置）；
 * - 其他模式（含 mode 为 null 的老数据）：先按 cityId 查城市表，查不到就用上海兜底并置
 *   isDefault=true；手选到有效城市时 isDefault=false（即使选的就是上海）。
 */
export function resolveLocation(
  mode: string | null,
  latRaw: string | null,
  lonRaw: string | null,
  cityId: string | null
): ResolvedLocation | null {
  if (mode === 'gps') {
    const latitude = parseCoordinate(latRaw)
    const longitude = parseCoordinate(lonRaw)
    if (latitude === null || longitude === null) return null
    if (latitude < -90 || latitude > 90) return null
    if (longitude < -180 || longitude > 180) return null
    return { latitude, longitude, isDefault: false }
  }

  // 默认走城市分支：从没设置过（mode / cityId 都是 null）也走这里，不能返回 null
  const selected = getCity(cityId ?? '')
  const city = selected ?? getCity(DEFAULT_CITY_ID)
  if (!city) return null
  return {
    latitude: city.latitude,
    longitude: city.longitude,
    isDefault: selected === null,
  }
}
