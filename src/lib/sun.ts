/**
 * 太阳时刻计算（NOAA 太阳位置算法）。
 *
 * 纯函数、无网络、无 RN 依赖，**时间一律由参数传入**，不在内部读 `Date.now()`：
 * 批次 5 的 vitest 要直接 import 这个文件跑用例，任何隐式时钟都会让用例不可复现。
 *
 * 精度：NOAA 算法本身约 30 秒级，中国范围内日出日落误差 < 1 分钟，
 * 远好于验收要求的 ±10 分钟（见 arc.ts 顶部的数值自检说明）。
 */

const MS_PER_DAY = 86_400_000
const MS_PER_MINUTE = 60_000

/** 1970-01-01T00:00:00Z 对应的儒略日 */
const JULIAN_UNIX_EPOCH = 2_440_587.5

/**
 * 日出/日落的天顶角。
 * 取 90.833° 而不是几何上的 90°：大气折射把太阳「抬」了约 0.5667°，
 * 加上太阳视半径 0.2667°，用 90.833° 才是「太阳上边缘刚碰到地平线」的观感，
 * 也是气象台公布日出日落的通用口径。
 */
const SUNRISE_ZENITH_DEG = 90.833

const DEG = Math.PI / 180
const RAD = 180 / Math.PI

/** 一整天的分钟数，arc.ts 用它把日照时长换算成弧线跨度比例 */
export const MINUTES_PER_DAY = 24 * 60

function toJulianDay(epochMs: number): number {
  return epochMs / MS_PER_DAY + JULIAN_UNIX_EPOCH
}

interface SolarParams {
  /** 太阳赤纬（弧度） */
  declination: number
  /** 均时差（分钟）：真太阳时 - 平太阳时 */
  equationOfTime: number
}

function normalizeDegrees(value: number): number {
  const wrapped = value % 360
  return wrapped < 0 ? wrapped + 360 : wrapped
}

/**
 * 某一时刻的赤纬与均时差。
 *
 * 公式取自 NOAA Solar Calculator（Meeus《Astronomical Algorithms》的截断版），
 * 自变量是「儒略世纪」。保留到 1 阶小量，赤纬误差约 0.01°，够用。
 */
function solarParams(epochMs: number): SolarParams {
  const t = (toJulianDay(epochMs) - 2_451_545) / 36_525

  // 太阳几何平黄经、平近点角、地球轨道离心率
  const meanLongitude = normalizeDegrees(280.46646 + t * (36_000.76983 + t * 0.0003032))
  const meanAnomaly = 357.52911 + t * (35_999.05029 - 0.0001537 * t)
  const eccentricity = 0.016708634 - t * (0.000042037 + 0.0000001267 * t)

  // 中心差 → 真黄经
  const m = meanAnomaly * DEG
  const equationOfCenter =
    Math.sin(m) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * m) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * m) * 0.000289
  const trueLongitude = meanLongitude + equationOfCenter

  // 视黄经：扣掉章动与光行差
  const omega = 125.04 - 1934.136 * t
  const apparentLongitude = trueLongitude - 0.00569 - 0.00478 * Math.sin(omega * DEG)

  // 黄赤交角：平值 + 章动修正
  const meanObliquity = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60
  const obliquity = (meanObliquity + 0.00256 * Math.cos(omega * DEG)) * DEG

  const declination = Math.asin(Math.sin(obliquity) * Math.sin(apparentLongitude * DEG))

  // 均时差：把平太阳时换成真太阳时。括号内是弧度，乘 RAD 换度数，
  // 再乘 4 换分钟（地球每 4 分钟转 1°）。
  const y = Math.tan(obliquity / 2) ** 2
  const l0 = meanLongitude * DEG
  const equationOfTime =
    4 *
    RAD *
    (y * Math.sin(2 * l0) -
      2 * eccentricity * Math.sin(m) +
      4 * eccentricity * y * Math.sin(m) * Math.cos(2 * l0) -
      0.5 * y * y * Math.sin(4 * l0) -
      1.25 * eccentricity * eccentricity * Math.sin(2 * m))

  return { declination, equationOfTime }
}

export interface SunTimes {
  /** 日出时刻（epoch ms，UTC 时间戳，按设备本地时区显示即为当地日出） */
  sunrise: number
  /** 日落时刻（epoch ms） */
  sunset: number
  /** 白昼时长（分钟），arc.ts 用它决定弧线跨度 */
  daylightMinutes: number
}

/**
 * 算某地某天的日出日落。
 *
 * `date` 只用它的**本地年月日**（getFullYear / getMonth / getDate），
 * 换算成「该日历日 0 点 UTC」当基准：NOAA 的太阳正午公式给出的是
 * 「距当日 0 点 UT 多少分钟」，所以基准必须是 UTC 零点，否则时区一换就差几小时。
 * 日出可能落在基准之前（东经 120° 以东、冬季），分钟数为负时时间戳自然回退到前一天，
 * 这正是「跨日」的正确表现，不需要特判。
 *
 * 极昼/极夜返回 `null`：此时 cos(时角) 超出 [-1,1]，acos 会得到 NaN，
 * 画到卡片上就是一条错位的弧线。中国境内不会遇到，但函数不能把 NaN 传给渲染层。
 */
export function computeSunTimes(latitude: number, longitude: number, date: Date): SunTimes | null {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  if (!Number.isFinite(date.getTime())) return null
  // 纬度越界（数据被手改坏）时直接放弃，而不是算出一组离谱的值
  if (latitude < -90 || latitude > 90) return null

  const baseUtc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())

  // 太阳正午 = 12:00 UT - 4 分钟/经度 - 均时差。
  // 均时差与赤纬取「正午那一刻」的值，所以先粗算一次正午、再回代一次；
  // 单次代入（取 0 点 UT 的值）在春分秋分前后会有 1~2 分钟偏差，回代一次就压掉了。
  const firstParams = solarParams(baseUtc)
  const firstNoonMinutes = 720 - 4 * longitude - firstParams.equationOfTime
  const params = solarParams(baseUtc + firstNoonMinutes * MS_PER_MINUTE)
  const solarNoonMinutes = 720 - 4 * longitude - params.equationOfTime

  // 球面天文的时角公式：
  //   cos(时角) = (cos(天顶角) - sin(纬度)·sin(赤纬)) / (cos(纬度)·cos(赤纬))
  // 分子里的 sin(纬度)sin(赤纬) 不能省：它正是季节变化的来源。漏掉它之后
  // 每一项都会退化成「春分」，于是北京 6 月和 12 月的白昼都算出 12 小时 07 分
  // ——这正是第一版实现的 bug，靠真实城市数值自检才抓到。
  const sinLat = Math.sin(latitude * DEG)
  const cosLat = Math.cos(latitude * DEG)
  const sinDec = Math.sin(params.declination)
  const cosDec = Math.cos(params.declination)
  const denominator = cosLat * cosDec
  // 高纬地区（|纬度| ≈ 90°）分母趋近 0，直接判定为算不出
  if (Math.abs(denominator) < 1e-9) return null
  const cosHourAngle = (Math.cos(SUNRISE_ZENITH_DEG * DEG) - sinLat * sinDec) / denominator
  // > 1：太阳整天不升起（极夜）；< -1：整天不落下（极昼）。都不是「一天的弧线」，
  // 交给调用方隐藏，而不是画一段假数据。
  if (!Number.isFinite(cosHourAngle) || cosHourAngle > 1 || cosHourAngle < -1) return null

  const hourAngleDeg = Math.acos(cosHourAngle) * RAD
  const halfDayMinutes = 4 * hourAngleDeg
  const sunrise = baseUtc + (solarNoonMinutes - halfDayMinutes) * MS_PER_MINUTE
  const sunset = baseUtc + (solarNoonMinutes + halfDayMinutes) * MS_PER_MINUTE
  const daylightMinutes = sunset - sunrise > 0 ? (sunset - sunrise) / MS_PER_MINUTE : 0

  return { sunrise, sunset, daylightMinutes }
}

export interface SunProgress {
  /** 太阳在日出→日落这段弧上的位置，0 = 日出端，1 = 日落端 */
  progress: number
  /** 是否落在日出与日落之间。夜间为 false，弧线上不标太阳 */
  isDaytime: boolean
}

/**
 * 太阳在当天弧线上的进度。
 *
 * 夜间必须给一个明确值而不是负的进度或 NaN：负值会让圆点画到弧线外面，
 * 所以日出前钳到 0、日落后钳到 1 —— 视觉上正好表示「还没升起来 / 已经落下去了」。
 */
export function sunProgress(now: number, sunrise: number, sunset: number): SunProgress {
  if (!Number.isFinite(now) || !Number.isFinite(sunrise) || !Number.isFinite(sunset)) {
    return { progress: 0, isDaytime: false }
  }
  // 日出晚于日落只可能是数据坏了，此时不给出「白天」的判断
  if (sunset <= sunrise) return { progress: 0, isDaytime: false }
  if (now <= sunrise) return { progress: 0, isDaytime: false }
  if (now >= sunset) return { progress: 1, isDaytime: false }
  return { progress: (now - sunrise) / (sunset - sunrise), isDaytime: true }
}
