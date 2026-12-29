import type { JSX } from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TemplateName } from '../types';
import { getTemplate } from '../templates';
import { Image, StyleSheet, Text, View } from 'react-native';
import { fontSize, lineHeight, radius, spacing, useTheme } from '../theme';
import type { ThemeColors, ThemeShadows } from '../theme';
import { CAPTION_MAX_LINES, fitCaption } from '../lib/captionLayout';
import { formatDisplayDate, parseDisplayDate } from '../lib/date';
import { formatWeather, getWeatherGradient, weatherGradientBands } from '../lib/weather';
import { buildSunArc } from '../lib/arc';
import type { SunTimes } from '../lib/sun';
import { sunProgress } from '../lib/sun';
import { PHOTO_GAP, cellWidth, photoLayout } from '../lib/photoLayout';

export interface CardViewProps {
  date: string;
  weather: string;
  mood: string;
  location: string;
  caption: string;
  template: TemplateName;
  photos: string[];
  width?: number;
  /**
   * 卡片当天的日出日落。传 null / 不传都表示「算不出来」：
   * 没在设置页选城市、日期解析不了、或者极昼极夜。
   * 这时**整条弧线不渲染**——画半条或画个空框比不画更像 bug。
   * 由调用方查好再传进来，`CardView` 自己不读设置、不读库。
   */
  sunTimes?: SunTimes | null;
  /**
   * 标「太阳现在在哪」用的参考时刻。默认取当前时间。
   * 之所以允许外部传入：同一张卡片在预览和导出副本里必须用同一个时刻，
   * 否则两张图的太阳点会差出几分钟的位置。
   */
  now?: number;
  /**
   * 导出前要确认图片已解码，否则 captureRef 截到的是空白框。
   * 只有传了这个回调的调用方（详情页）才会计数，预览页不传就没有额外开销。
   */
  onReadyChange?: (ready: boolean) => void;
}

const DEFAULT_CARD_WIDTH = 320;
const CARD_PADDING = 12;
const MAX_PHOTOS = 5;

/**
 * 天气渐变的分段数。
 *
 * 仓库没有渐变依赖，渐变是**一叠绝对定位的色块**拼出来的（见下方 gradientLayer）。
 * 段数按卡片宽度换算而不是写死：导出副本比预览宽一倍多（约 540dp vs 320dp），
 * 固定 24 段在 PNG 上每段会有 50dp 以上，相邻段的 alpha 差就能看出横条。
 * 以「每段约 13dp」为基准，钳在 24~48 段：320dp 卡片 24 段时每段 alpha 差不到 0.015，
 * 肉眼看不到接缝；再多段数只是白烧渲染时间。
 */
const BAND_TARGET_WIDTH = 13;
const MIN_GRADIENT_BANDS = 24;
const MAX_GRADIENT_BANDS = 48;

function gradientBandCount(width: number): number {
  const desired = Math.round(width / BAND_TARGET_WIDTH);
  return Math.min(MAX_GRADIENT_BANDS, Math.max(MIN_GRADIENT_BANDS, desired));
}

/**
 * 短句字号档位：先按正文字号排，排不下才降一档。
 * 下限锁在 fontSize.sm，再小就影响可读性，不如让行数多一行。
 */
const CAPTION_FONT_STEPS = [
  { fontSize: fontSize.md, lineHeight: lineHeight.md },
  { fontSize: fontSize.sm, lineHeight: lineHeight.sm },
] as const;

/**
 * 把「日出日落 + 当前时刻 + 卡片宽度」合成一条弧线的几何数据。
 *
 * 收成一个函数而不是写在 JSX 里，是因为「没有城市 / 没有日期 / 极昼极夜 / 宽度非法」
 * 这四种情况都必须让**整条弧线消失**，判断集中在一处才不会漏掉某条分支。
 */
function sunArcFor(
  sunTimes: SunTimes | null | undefined,
  now: number,
  contentWidth: number
): ReturnType<typeof buildSunArc> {
  if (!sunTimes) return null;
  const { progress, isDaytime } = sunProgress(now, sunTimes.sunrise, sunTimes.sunset);
  return buildSunArc({
    width: contentWidth,
    daylightMinutes: sunTimes.daylightMinutes,
    progress,
    isDaytime,
  });
}

/**
 * 卡片视图。
 *
 * 实时预览每敲一个字都会重渲染，而色带（24-48 段）、弧线（7-29 点）、逐码点
 * 折行都是纯派生值——不缓存的话每次按键都要全量重算一遍，这是预览卡顿的主因。
 * 这里做两层防护：组件本身用 memo 挡住无关 props 变化；真正会变的字段也按
 * 各自依赖 useMemo，避免同一轮渲染里重复算同一份结果。派生值依赖各字段本身
 * 或宽度这类标量，只有真正相关的输入变了才重算。
 */
export const CardView = memo(function CardView(props: CardViewProps): JSX.Element {
  const { date, weather, mood, location, caption, template, photos, sunTimes, now, onReadyChange } = props;
  const { colors, shadow } = useTheme();
  const styles = useMemo(() => makeStyles(colors, shadow), [colors, shadow]);
  const width = props.width ?? DEFAULT_CARD_WIDTH;
  const theme = useMemo(() => getTemplate(template), [template]);
  const list = useMemo(() => photos.slice(0, MAX_PHOTOS), [photos]);
  const contentWidth = width - CARD_PADDING * 2;
  const rows = useMemo(() => photoLayout(list.length, contentWidth), [list.length, contentWidth]);
  const rowOffsets = useMemo(() => {
    const offsets: number[] = [];
    let cursor = 0;
    for (const row of rows) {
      offsets.push(cursor);
      cursor += row.count;
    }
    return offsets;
  }, [rows]);
  const dateParts = useMemo(() => parseDisplayDate(date), [date]);
  // 解析不了时用它兜底显示（原样返回入参）。
  const displayDate = useMemo(() => formatDisplayDate(date), [date]);
  // 天气带图标，心情本身已经带 emoji，地点是纯文本。
  // 空项先过滤再拼，避免出现「 ·  · 北京」这种空段。
  const meta = useMemo(
    () =>
      [formatWeather(weather), mood, location]
        .filter((item) => item.length > 0)
        .join('  ·  '),
    [weather, mood, location]
  );
  // 短句按实际可用宽度算行数，避免 80 字被固定 3 行吃掉。
  const captionFit = useMemo(
    () => fitCaption(caption, contentWidth, CAPTION_FONT_STEPS, CAPTION_MAX_LINES),
    [caption, contentWidth]
  );
  // 天气氛围层。空天气 / 未知天气时是 null，整层不渲染。
  const gradient = useMemo(() => getWeatherGradient(weather, template), [weather, template]);
  const bands = useMemo(
    () => (gradient ? weatherGradientBands(gradient, gradientBandCount(width)) : null),
    [gradient, width]
  );
  // 弧线同样「算不出来就整条不画」。now 取固定值参与计算，保证预览与导出副本一致。
  // now 未传时用 Date.now()，但只在依赖变化时重算：同一张卡片的弧线不会在
  // 每次表单重渲染时跳动几像素。
  const arc = useMemo(
    () => sunArcFor(sunTimes, now ?? Date.now(), contentWidth),
    [sunTimes, now, contentWidth]
  );

  // 已解码的图片数。用 ref 累计：onLoad 每张都触发，走 state 会让卡片多渲染几次。
  const loadedCount = useRef(0);
  // 用 state 只承载「全部就绪」这一个布尔，翻一次就稳定，不会反复重渲染。
  const [imagesReady, setImagesReady] = useState(list.length === 0);
  // 换照片后要重新计：同一实例只改宽度（导出副本）时 URI 没变，不会再触发 onLoad，
  // 所以重置只能由内容指纹驱动。
  const photoKey = list.join('|');
  useEffect(() => {
    loadedCount.current = 0;
    // 没有照片时视为已就绪，导出按钮不该被永久禁用。
    setImagesReady(list.length === 0);
    // photoKey 就是 list 的内容指纹，依赖它比依赖数组引用更可靠
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoKey]);

  const onImageLoaded = useCallback(() => {
    loadedCount.current += 1;
    // 只在该批照片全部解码后翻成 true：早翻会截到空白框。
    if (loadedCount.current >= list.length) {
      setImagesReady(true);
    }
  }, [list.length]);

  // 在 effect 里回调而不是在 onLoad 里直接调：父组件传内联箭头函数时也不会
  // 因为闭包过期而漏报，且同一份就绪状态只会通知一次。
  useEffect(() => {
    onReadyChange?.(imagesReady);
  }, [imagesReady, onReadyChange]);

  return (
    <View
      style={[
        styles.card,
        { width, backgroundColor: theme.backgroundColor, borderColor: theme.accent ?? colors.border },
      ]}
    >
      {/*
        天气氛围层：一叠等高的绝对定位色块拼出「上浓下淡」的渐变。
        为什么不用 expo-linear-gradient：仓库只允许为 D1 加这一个依赖，而纯 View
        能达标（见下方说明），少一个原生依赖就少一处截图失败的可能。
        为什么不用 RN 0.88 自带的 `backgroundImage: linear-gradient(...)`：
        它依赖原生层的渐变实现，一旦某台设备/某个渲染路径不支持就会**静默**退成
        纯色，而这张卡片的主要用途是导出 PNG，静默失败等于交付坏图；
        纯 View 的色块是普通背景色，截图必然包含。
        关键约束：这一层只用了 position/backgroundColor，没有任何只在交互时生效的
        效果（无 opacity 动画、无 transform），所以视口外的导出副本也能正确截到。
      */}
      {bands && (
        <View pointerEvents="none" style={[styles.gradientLayer, { borderRadius: radius.md - 1 }]}>
          {bands.map((color, i) => (
            <View
              key={i}
              style={[
                styles.gradientBand,
                // 每段占 1/n 高。高度多给 0.15%，让相邻两段轻微重叠：
                // 严丝合缝地首尾相接时，不同屏幕密度下会露出一条比底色还亮的细缝。
                {
                  top: `${(i / bands.length) * 100}%`,
                  height: `${100 / bands.length + 0.15}%`,
                  backgroundColor: color,
                },
              ]}
            />
          ))}
        </View>
      )}
      {/*
        内容层。卡片的内边距挪到了这一层，而不是留在根 View 上：
        Yoga 里绝对定位子元素的 inset 0 是相对**内边距边缘**的
        （AbsoluteLayout.cpp: position = border + padding），根 View 带 padding 时
        渐变层会缩成内嵌的一块、四周留一圈没染色的白框；而用负 inset 去抵消又会
        让宽度算成 parentWidth - border - (left+right)，反而溢出卡片。
        让渐变层的父级**不带 padding**，inset 0 就等于卡片内侧，两种情况都成立。
      */}
      <View style={styles.content}>
        {rows.length > 0 && (
          <View style={styles.photos}>
            {rows.map((row, r) => {
              const start = rowOffsets[r];
              const items = list.slice(start, start + row.count);
              const boxWidth = Math.floor(cellWidth(contentWidth, row.count));
              return (
                <View key={r} style={styles.photoRow}>
                  {items.map((path, i) => (
                    <View
                      key={i}
                      style={[
                        styles.photoBox,
                        { width: boxWidth, height: row.height },
                        theme.photoFrame ? styles.photoFrame : null,
                      ]}
                    >
                      <Image
                        source={{ uri: path }}
                        style={styles.image}
                        resizeMode="cover"
                        onLoad={onImageLoaded}
                        // 解码失败也要计数，否则一张坏图会让导出按钮永久禁用
                        onError={onImageLoaded}
                      />
                    </View>
                  ))}
                </View>
              );
            })}
          </View>
        )}
        {/*
          日光弧线：夹在照片与文字之间。不放在卡片最底部是因为底部没有别的元素兜底，
          弧线会被卡片圆角切掉两端；这里上下都有内容，留白也自然。
          整条弧线是纯几何点列，没有任何动画，导出副本能原样截到。
        */}
        {arc && (
          <View style={[styles.arcWrap, { width: arc.width, height: arc.height }]}>
            {arc.dots.map((point, i) => (
              <View
                key={i}
                style={[
                  styles.arcDot,
                  {
                    left: point.x - arc.dotRadius,
                    top: point.y - arc.dotRadius,
                    width: arc.dotRadius * 2,
                    height: arc.dotRadius * 2,
                    borderRadius: arc.dotRadius,
                    backgroundColor: theme.subColor,
                  },
                ]}
              />
            ))}
            {/* 日出 / 日落端点比中间的点大一号，作为这条弧的「起止标记」 */}
            {[arc.sunrise, arc.sunset].map((point, i) => (
              <View
                key={`end-${i}`}
                style={[
                  styles.arcDot,
                  {
                    left: point.x - arc.endpointRadius,
                    top: point.y - arc.endpointRadius,
                    width: arc.endpointRadius * 2,
                    height: arc.endpointRadius * 2,
                    borderRadius: arc.endpointRadius,
                    backgroundColor: theme.textColor,
                  },
                ]}
              />
            ))}
            {/* 太阳：只在白天画。夜间不画是刻意的——钉在端点上会和日出/日落点重叠，
                看起来像渲染错位，反而误导 */}
            {arc.sun && (
              <View
                style={[
                  styles.arcSun,
                  {
                    left: arc.sun.x - arc.sunRadius,
                    top: arc.sun.y - arc.sunRadius,
                    width: arc.sunRadius * 2,
                    height: arc.sunRadius * 2,
                    borderRadius: arc.sunRadius,
                    backgroundColor: theme.textColor,
                    // 描边用模板底色，让太阳点从弧线上「浮」起来；
                    // 用 borderColor 而不是再加一层 View，少一个节点
                    borderColor: theme.backgroundColor,
                  },
                ]}
              />
            )}
          </View>
        )}
        <View style={styles.textArea}>
          {dateParts ? (
            // 年小字、月日大字、星期小字，同一行靠基线对齐：
            // 完整中文日期（「2026 年 12 月 12 日」）比原来的 `2026-12-12` 长了近一半，
            // 全用 xl 字号在 320dp 卡片上会顶到边。把「年」和「星期」压成副行字号既保住了
            // 规定的完整格式，又不会让日期块比改动前更高（行高仍由 xl 决定）。
            // 星期放右侧而不是另起一行：另起一行会把 meta 和短句整体往下推，
            // 卡片高度随日期格式变化，导出 PNG 的版式就不稳了。
            <View style={styles.dateRow}>
              <Text style={[styles.dateYear, { color: theme.subColor }]}>{dateParts.year}</Text>
              <Text style={[styles.date, { color: theme.textColor }]}>{dateParts.monthDay}</Text>
              <Text style={[styles.dateWeekday, { color: theme.subColor }]}>{dateParts.weekdayShort}</Text>
            </View>
          ) : displayDate.length > 0 ? (
            // 老数据或格式被改坏时原样显示：宁可排版难看，也不能让卡片少一块信息。
            <Text style={[styles.date, { color: theme.textColor }]}>{displayDate}</Text>
          ) : null}
          {meta.length > 0 && <Text style={[styles.meta, { color: theme.subColor }]}>{meta}</Text>}
          <Text
            style={[
              styles.caption,
              {
                color: theme.textColor,
                fontSize: captionFit.fontSize,
                lineHeight: captionFit.lineHeight,
              },
            ]}
            numberOfLines={captionFit.numberOfLines}
          >
            {caption}
          </Text>
        </View>
      </View>
    </View>
  );
});

function makeStyles(colors: ThemeColors, shadow: ThemeShadows) {
  return StyleSheet.create({
  card: {
    borderRadius: radius.md,
    borderWidth: 1,
    // 投影要露在卡片外面，所以这里不能再 overflow:hidden；
    // 照片圆角由内层 photos 自己裁切。
    // 注意：**内边距不在这里**，而在 content 上——见 JSX 里的说明。
    ...shadow.raised,
  },
  /**
   * 内容层：承担内边距，包住照片、弧线和文字。
   * 内边距放这里而不是根 View，是为了让渐变层（根 View 的绝对定位子元素）
   * 的 inset 0 正好等于卡片内侧，不被 padding 推成内嵌的一块。
   */
  content: {
    padding: CARD_PADDING,
  },
  /**
   * 天气氛围层：铺满整张卡片，压在照片和文字下面。
   *
   * 用 `overflow:'hidden'` 把色块的直角裁成卡片圆角。这一层不能撑大卡片：
   * 绝对定位不参与布局，卡片高度仍由内容层决定。
   * 它的父级（根 View）**没有 padding**，所以 inset 0 就是卡片内侧。
   */
  gradientLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  /** 单个色块。宽度撑满，纵向位置与高度由 weatherGradientBands 的段序号算出 */
  gradientBand: {
    position: 'absolute',
    left: 0,
    right: 0,
  },
  /**
   * 弧线容器。本身不画东西，只给下面那串绝对定位的圆点提供坐标系。
   * `alignSelf:'center'` 让它在卡片内容区里居中；宽度由 buildSunArc 算出。
   */
  arcWrap: {
    alignSelf: 'center',
    position: 'relative',
    marginTop: spacing.md,
  },
  /** 弧线上的一个点。坐标和半径全部由 buildSunArc 给出，这里只留 position */
  arcDot: {
    position: 'absolute',
  },
  /** 太阳点：加一圈模板底色的描边，让它从弧线上浮起来 */
  arcSun: {
    position: 'absolute',
    borderWidth: 1.5,
  },
  photos: {
    flexDirection: 'column',
    gap: PHOTO_GAP,
    borderRadius: radius.sm,
    // 不裁切，否则拍立得相纸的投影会被这里切掉；
    // 每张照片自己带圆角，不会溢出。
    overflow: 'visible',
  },
  photoRow: {
    flexDirection: 'row',
    gap: PHOTO_GAP,
  },
  photoBox: {
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  /** 拍立得：四边留白，下沿稍宽，像真实相纸 */
  photoFrame: {
    padding: 8,
    paddingBottom: 8,
    backgroundColor: colors.surface,
    borderRadius: 4,
    // 拍立得的投影要露在相纸外面，所以这一层不能裁切；
    // 里面的照片自己带圆角，不会溢出来。
    overflow: 'visible',
    ...shadow.card,
  },
  image: {
    width: '100%',
    height: '100%',
    borderRadius: 2,
  },
  textArea: {
    marginTop: spacing.md,
  },
  /**
   * 年 + 月日同行。用 alignItems:'baseline' 让两个不同字号坐在同一条基线上，
   * 视觉上是一个整体而不是两段错开的文字。
   */
  dateRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  /** 「2026 年」用小字压在月日左侧，行高不参与排版所以不会撑高日期块 */
  dateYear: {
    fontSize: fontSize.sm,
    lineHeight: lineHeight.sm,
    fontWeight: '600',
    marginRight: spacing.xs,
  },
  /**
   * 「周六」挂在月日右侧，是 dateYear 的镜像：同为小字，让整行成为「小 大 小」的对称结构。
   * 不另起一行，否则卡片高度会随日期格式变化，导出 PNG 的版式不稳定。
   * 320dp 卡片 contentWidth 296；按 captionLayout 的估算口径（ASCII 0.6 倍字号、其余满宽）
   * 这一行约 222dp（年 52 + 月日 136 + 星期 26 + 两处间隙 8），余量 74dp，不会溢出。
   */
  dateWeekday: {
    fontSize: fontSize.sm,
    lineHeight: lineHeight.sm,
    fontWeight: '600',
    marginLeft: spacing.xs,
  },
  date: {
    fontSize: fontSize.xl,
    fontWeight: '700',
    lineHeight: lineHeight.xl,
  },
  meta: {
    fontSize: fontSize.sm,
    lineHeight: lineHeight.sm,
    marginTop: spacing.xs,
  },
  /** 字号与行高由 fitCaption 逐条覆盖，这里只留不随内容变化的样式 */
  caption: {
    marginTop: spacing.sm,
  },
  })
}
