import type { JSX } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { TemplateName } from '../types';
import { getTemplate } from '../templates';
import { Image, StyleSheet, Text, View } from 'react-native';
import { colors, fontSize, lineHeight, radius, shadow, spacing } from '../theme';
import { CAPTION_MAX_LINES, fitCaption } from '../lib/captionLayout';
import { formatDisplayDate, parseDisplayDate } from '../lib/date';
import { formatWeather } from '../lib/weather';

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
   * 导出前要确认图片已解码，否则 captureRef 截到的是空白框。
   * 只有传了这个回调的调用方（详情页）才会计数，预览页不传就没有额外开销。
   */
  onReadyChange?: (ready: boolean) => void;
}

const DEFAULT_CARD_WIDTH = 320;
const CARD_PADDING = 12;
const PHOTO_GAP = 4;
const MAX_PHOTOS = 5;

/**
 * 短句字号档位：先按正文字号排，排不下才降一档。
 * 下限锁在 fontSize.sm，再小就影响可读性，不如让行数多一行。
 */
const CAPTION_FONT_STEPS = [
  { fontSize: fontSize.md, lineHeight: lineHeight.md },
  { fontSize: fontSize.sm, lineHeight: lineHeight.sm },
] as const;

interface PhotoRow {
  count: number;
  height: number;
}

function cellWidth(contentWidth: number, columns: number): number {
  return (contentWidth - PHOTO_GAP * (columns - 1)) / columns;
}

/**
 * 版式随可用宽度和照片数量推导，不查固定高度表。
 * 5 张时上排 2 张大图、下排 3 张小图，避免每张都缩到 90dp 左右。
 */
function photoLayout(count: number, contentWidth: number): PhotoRow[] {
  if (count <= 0) return [];
  if (count === 1) {
    return [{ count: 1, height: Math.round(contentWidth * 0.72) }];
  }
  if (count === 2) {
    return [{ count: 2, height: Math.round(cellWidth(contentWidth, 2) * 0.95) }];
  }
  if (count === 3) {
    return [{ count: 3, height: Math.round(cellWidth(contentWidth, 3) * 1.12) }];
  }
  if (count === 4) {
    const height = Math.round(cellWidth(contentWidth, 2) * 0.78);
    return [
      { count: 2, height },
      { count: 2, height },
    ];
  }
  return [
    { count: 2, height: Math.round(cellWidth(contentWidth, 2) * 0.78) },
    { count: 3, height: Math.round(cellWidth(contentWidth, 3) * 1.08) },
  ];
}

export function CardView(props: CardViewProps): JSX.Element {
  const { date, weather, mood, location, caption, template, photos, onReadyChange } = props;
  const width = props.width ?? DEFAULT_CARD_WIDTH;
  const theme = getTemplate(template);
  const list = photos.slice(0, MAX_PHOTOS);
  const contentWidth = width - CARD_PADDING * 2;
  const rows = photoLayout(list.length, contentWidth);
  const rowOffsets: number[] = [];
  let cursor = 0;
  for (const row of rows) {
    rowOffsets.push(cursor);
    cursor += row.count;
  }
  const dateParts = parseDisplayDate(date);
  // 解析不了时用它兜底显示（原样返回入参）。
  const displayDate = formatDisplayDate(date);
  // 天气带图标，心情本身已经带 emoji，地点是纯文本。
  // 空项先过滤再拼，避免出现「 ·  · 北京」这种空段。
  const meta = [formatWeather(weather), mood, location]
    .filter((item) => item.length > 0)
    .join('  ·  ');
  // 短句按实际可用宽度算行数，避免 80 字被固定 3 行吃掉。
  const captionFit = fitCaption(caption, contentWidth, CAPTION_FONT_STEPS, CAPTION_MAX_LINES);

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
      <View style={styles.textArea}>
        {dateParts ? (
          // 年小字、月日大字，同一行靠基线对齐：
          // 完整中文日期（「2026 年 12 月 12 日」）比原来的 `2026-12-12` 长了近一半，
          // 全用 xl 字号在 320dp 卡片上会顶到边。把「年」压成副行字号既保住了
          // 规定的完整格式，又不会让日期块比改动前更高（行高仍由 xl 决定）。
          <View style={styles.dateRow}>
            <Text style={[styles.dateYear, { color: theme.subColor }]}>{dateParts.year}</Text>
            <Text style={[styles.date, { color: theme.textColor }]}>{dateParts.monthDay}</Text>
          </View>
        ) : displayDate.length > 0 ? (
          // 老数据或格式被改坏时原样显示：宁可排版难看，也不能让卡片少一块信息。
          <Text style={[styles.date, { color: theme.textColor }]}>{displayDate}</Text>
        ) : null}
        {meta.length > 0 && (
          <Text style={[styles.meta, { color: theme.subColor }]}>{meta}</Text>
        )}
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
  );
}

const styles = StyleSheet.create({
  card: {
    padding: CARD_PADDING,
    borderRadius: radius.md,
    borderWidth: 1,
    // 投影要露在卡片外面，所以这里不能再 overflow:hidden；
    // 照片圆角由内层 photos 自己裁切。
    ...shadow.raised,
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
});
