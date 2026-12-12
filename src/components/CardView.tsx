import type { JSX } from 'react';
import type { TemplateName } from '../types';
import { getTemplate } from '../templates';
import { Image, StyleSheet, Text, View } from 'react-native';
import { colors, fontSize, radius, shadow, spacing } from '../theme';

export interface CardViewProps {
  date: string;
  weather: string;
  mood: string;
  location: string;
  caption: string;
  template: TemplateName;
  photos: string[];
  width?: number;
}

const DEFAULT_CARD_WIDTH = 320;
const CARD_PADDING = 12;
const PHOTO_GAP = 4;
const MAX_PHOTOS = 5;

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
  const { date, weather, mood, location, caption, template, photos } = props;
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
  const meta = [weather, mood, location]
    .filter((item) => item.length > 0)
    .join('  ·  ');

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
                    <Image source={{ uri: path }} style={styles.image} resizeMode="cover" />
                  </View>
                ))}
              </View>
            );
          })}
        </View>
      )}
      <View style={styles.textArea}>
        <Text style={[styles.date, { color: theme.textColor }]}>{date}</Text>
        {meta.length > 0 && (
          <Text style={[styles.meta, { color: theme.subColor }]}>{meta}</Text>
        )}
        <Text style={[styles.caption, { color: theme.textColor }]} numberOfLines={3}>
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
  date: {
    fontSize: fontSize.xl,
    fontWeight: '700',
    lineHeight: 28,
  },
  meta: {
    fontSize: fontSize.sm,
    lineHeight: 20,
    marginTop: spacing.xs,
  },
  caption: {
    fontSize: fontSize.md,
    lineHeight: 23,
    marginTop: spacing.sm,
  },
});
