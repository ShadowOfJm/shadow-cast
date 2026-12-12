/**
 * 日光弧线的几何计算。
 *
 * 纯函数、不依赖 RN，`CardView` 只把这里算出的坐标画成小圆点。
 * 拆出来的理由：弧线坐标是「角度 + 椭圆」的推导，塞在组件里既没法测也没法复用
 * （导出副本用同一个函数、只是宽度不同，才能保证预览与 PNG 的弧线形状一致）。
 */

/**
 * 白昼时长的归一化区间。
 *
 * 为什么不用「白昼 / 24 小时」：中国境内各地白昼都在 7~17 小时之间，
 * 除以 24 之后全都落在 0.3~0.7，最短和最长只差一倍多一点点，
 * 12 月与 6 月的弧线肉眼几乎分不出来——而验收要求「12 月的北京弧线明显短于 6 月」。
 * 所以改成按「中国范围内可能出现的白昼跨度」拉伸：哈尔滨冬至约 520 分钟、
 * 漠河夏至约 1016 分钟，正好贴着下面这两个端点。
 */
const MIN_DAYLIGHT_MINUTES = 420
const MAX_DAYLIGHT_MINUTES = 1020

/**
 * 弧线最小跨度比例。
 * 不映射到 0：极短白昼（高纬冬季）时弧线会缩成一个点，看上去像渲染坏了。
 * 留 0.42 既保住「短」的观感，又保证还是一条能看出形状的弧。
 */
const MIN_SPAN_RATIO = 0.42

/** 弧线高宽比。扁平一点更像「日照轨迹」，太圆会像进度条 */
const ARC_ASPECT = 0.34

/** 基准卡片宽度下（320dp 卡片减左右各 12dp 内边距）的弧线参数，其它宽度按比例缩放 */
const REFERENCE_CONTENT_WIDTH = 296
const DOT_BASE_RADIUS = 1.6
const ENDPOINT_BASE_RADIUS = 2.4
const SUN_BASE_RADIUS = 4.6
/** 相邻两点的目标间距，据此反推该画几个点 */
const DOT_BASE_SPACING = 10

/** 点数上下限：太少看不出弧，太多在窄卡片上会糊成一条粗线 */
const MIN_DOT_COUNT = 7
const MAX_DOT_COUNT = 29

export interface ArcPoint {
  x: number
  y: number
}

export interface SunArcGeometry {
  /** 弧线占用区域的宽高（调用方据此设容器尺寸） */
  width: number
  height: number
  /** 沿弧线排布的点，按日出→日落顺序 */
  dots: ArcPoint[]
  /** 日出端 / 日落端，单独给大一点的点 */
  sunrise: ArcPoint
  sunset: ArcPoint
  /** 太阳位置。夜间（或进度无效）为 null，弧线上不标「现在」 */
  sun: ArcPoint | null
  dotRadius: number
  endpointRadius: number
  sunRadius: number
}

export interface SunArcInput {
  /** 卡片内容区宽度（`CardView` 的 contentWidth） */
  width: number
  /** 当天白昼分钟数，来自 computeSunTimes().daylightMinutes */
  daylightMinutes: number
  /** 太阳在日出→日落之间的进度 0~1，来自 sunProgress() */
  progress: number
  /** 是否在白天。false 时不画太阳点 */
  isDaytime: boolean
}

/** 把白昼时长压成 0~1 的弧线跨度比例，两端都钳住 */
function daylightSpanRatio(daylightMinutes: number): number {
  const normalized = (daylightMinutes - MIN_DAYLIGHT_MINUTES) / (MAX_DAYLIGHT_MINUTES - MIN_DAYLIGHT_MINUTES)
  const clamped = Math.min(1, Math.max(0, normalized))
  return MIN_SPAN_RATIO + (1 - MIN_SPAN_RATIO) * clamped
}

/**
 * 算出整条弧线的坐标。
 *
 * 参数不合理时返回 `null`（宽度非正、白昼时长非正、数字是 NaN），
 * 让调用方整条弧线都不渲染——画半条或画一条 NaN 坐标的弧线比不画更糟。
 */
export function buildSunArc(input: SunArcInput): SunArcGeometry | null {
  const { width, daylightMinutes, progress, isDaytime } = input
  if (!Number.isFinite(width) || width <= 0) return null
  if (!Number.isFinite(daylightMinutes) || daylightMinutes <= 0) return null

  // 所有尺寸按卡片实际宽度等比缩放：导出副本的宽度是预览的两倍左右（540dp vs 320dp），
  // 用固定 dp 的话同一张卡片在 PNG 里的弧线会显得又细又小。
  const scale = width / REFERENCE_CONTENT_WIDTH
  const dotRadius = DOT_BASE_RADIUS * scale
  const endpointRadius = ENDPOINT_BASE_RADIUS * scale
  const sunRadius = SUN_BASE_RADIUS * scale

  const spanRatio = daylightSpanRatio(daylightMinutes)
  // 半椭圆的长短半轴。短半轴跟着长半轴一起缩，弧线才整体变小；
  // 只缩横轴会让短白昼的弧变得又窄又陡，像被压扁的拱门。
  const rx = (width / 2 - endpointRadius) * spanRatio
  const ry = rx * ARC_ASPECT

  // 高度由短半轴**反推**，不能写死。
  // 第一版写死 26dp，结果长白昼时 ry 能到 43.8，弧顶的 y 算出来是 -20——
  // 圆点直接画到容器外面，在卡片上表现为弧线顶部被削平。
  // 现在：底部留端点半径，顶部留太阳点半径（太阳点比端点大，是最占地方的那个）。
  const height = ry + endpointRadius + sunRadius
  // 弧线是半椭圆，端点落在底线上
  const baselineY = height - endpointRadius
  const centerX = width / 2

  /** 角度从 π（日出，左侧）扫到 0（日落，右侧） */
  const pointAt = (t: number): ArcPoint => {
    const angle = Math.PI * (1 - Math.min(1, Math.max(0, t)))
    return { x: centerX + rx * Math.cos(angle), y: baselineY - ry * Math.sin(angle) }
  }

  const spanPx = rx * 2
  const desiredDots = Math.round(spanPx / (DOT_BASE_SPACING * scale)) + 1
  const dotCount = Math.min(MAX_DOT_COUNT, Math.max(MIN_DOT_COUNT, desiredDots))
  const dots: ArcPoint[] = []
  for (let i = 0; i < dotCount; i++) {
    dots.push(pointAt(i / (dotCount - 1)))
  }

  return {
    width,
    height,
    dots,
    sunrise: pointAt(0),
    sunset: pointAt(1),
    // 夜间不标「现在」：把点钉在端点上会和日出/日落点重叠，看起来像画错了
    sun: isDaytime ? pointAt(progress) : null,
    dotRadius,
    endpointRadius,
    sunRadius,
  }
}
