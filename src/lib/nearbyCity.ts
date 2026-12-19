/**
 * 定位后的「当前」行文案：把 GPS 坐标翻成最近城市名，全程离线。
 *
 * 产品约束：不联网、不反查城市名（见 docs/location-sunrise-design.md）。
 * 这里不用 expo-location 的 reverseGeocode（要联网、国内无 GMS 机型还会失败），
 * 而是拿坐标跟内置的 287 个城市中心点算球面距离，取最近的一个。
 *
 * 关键取舍：只报「城市名」，不报「你在某某市内」。一个城市辖区几十公里，
 * 用户可能在邻市边界、甚至境外，硬说「在深圳」是假的。所以文案用「附近」，
 * 不冒充精确行政区；距离超过阈值（说明离所有收录城市都很远，比如境外/海上）
 * 就退回经纬度，宁可不好看也不误导。
 */

import { NEARBY_CITIES } from '../data/nearbyCities'

/** 地球平均半径（km），Haversine 球面距离用 */
const EARTH_RADIUS_KM = 6371

/**
 * 超过这个距离就不报城市名了。
 * 中国地级市辖区半径多在 30~80km，相邻城市中心间距普遍 100km 以上。
 * 120km 意味着最近的市中心都在一天车程外，再说「XX附近」就是误导。
 */
const MAX_DISTANCE_KM = 120

/** 经纬度合法性：非法坐标不参与匹配，调用方据此退回经纬度文案 */
function isValidCoordinate(latitude: number, longitude: number): boolean {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  )
}

/** 把角度转成弧度 */
function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180
}

/**
 * Haversine 球面距离，返回公里数。
 * 比简单的经纬度差平方开根号准：高纬度地区经度 1° 的实际距离会缩水，
 * 用弧度 + 三角函数才不会把哈尔滨附近的城市算错。
 */
export function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const dLat = toRadians(lat2 - lat1)
  const dLon = toRadians(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)))
}

/**
 * 找出离给定坐标最近的城市及距离。
 * 坐标非法或城市表为空时返回 null，调用方退回经纬度文案。
 */
export function findNearestCity(
  latitude: number,
  longitude: number
): { name: string; distanceKm: number } | null {
  if (!isValidCoordinate(latitude, longitude) || NEARBY_CITIES.length === 0) return null

  let best: { name: string; distanceKm: number } | null = null
  for (const [name, cityLat, cityLon] of NEARBY_CITIES) {
    const distanceKm = haversineKm(latitude, longitude, cityLat, cityLon)
    if (best === null || distanceKm < best.distanceKm) {
      best = { name, distanceKm }
    }
  }
  return best
}

/**
 * GPS 模式「当前」行的文案。
 *
 * - 离最近城市 ≤120km：显示「XX附近（定位）」，够近又诚实。
 * - 超出阈值 / 坐标非法：退回经纬度 + 「（定位）」，不硬套城市名。
 */
export function formatGpsLocation(
  latitudeText: string | null,
  longitudeText: string | null
): string | null {
  if (latitudeText === null || longitudeText === null) return null
  // Number('') === 0，空串会被当成合法的 0°/0° 坐标，必须先挡掉
  if (latitudeText.trim() === '' || longitudeText.trim() === '') return null
  const latitude = Number(latitudeText)
  const longitude = Number(longitudeText)
  if (!isValidCoordinate(latitude, longitude)) return null

  // 经纬度兜底文案（境外 / 离所有城市都远时用）
  const lat = `${Math.abs(latitude).toFixed(2)}°${latitude >= 0 ? 'N' : 'S'}`
  const lon = `${Math.abs(longitude).toFixed(2)}°${longitude >= 0 ? 'E' : 'W'}`
  const fallback = `${lat}, ${lon}（定位）`

  const nearest = findNearestCity(latitude, longitude)
  if (nearest === null || nearest.distanceKm > MAX_DISTANCE_KM) return fallback
  return `${nearest.name}附近（定位）`
}
