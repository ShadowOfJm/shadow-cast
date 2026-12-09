import type { JSX } from 'react';
import type { TemplateName } from '../types';
import { getTemplate } from '../templates';
import { Image, StyleSheet, Text, View } from 'react-native';

export interface CardViewProps {
  date: string;
  weather: string;
  mood: string;
  location: string;
  caption: string;
  template: TemplateName;
  photos: string[];
}

const CARD_WIDTH = 320;
const CARD_PADDING = 12;
const PHOTO_GAP = 4;
const CONTENT_WIDTH = CARD_WIDTH - CARD_PADDING * 2;

const PHOTO_HEIGHTS: Record<number, number> = {
  1: 230,
  2: 170,
  3: 120,
  4: 120,
  5: 105,
};

function photoColumns(count: number): number {
  if (count <= 1) return 1;
  if (count === 2 || count === 4) return 2;
  return 3;
}

function chunk<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    rows.push(items.slice(i, i + size));
  }
  return rows;
}

export function CardView(props: CardViewProps): JSX.Element {
  const { date, weather, mood, location, caption, template, photos } = props;
  const theme = getTemplate(template);
  const list = photos.slice(0, 5);
  const cols = photoColumns(list.length);
  const height = PHOTO_HEIGHTS[list.length] ?? 120;
  const width =
    cols === 1
      ? CONTENT_WIDTH
      : Math.floor((CONTENT_WIDTH - PHOTO_GAP * (cols - 1)) / cols);
  const meta = [weather, mood, location]
    .filter((item) => item.length > 0)
    .join('  ·  ');

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.backgroundColor, borderColor: theme.accent ?? '#ececec' },
      ]}
    >
      {list.length > 0 && (
        <View style={styles.photos}>
          {chunk(list, cols).map((row, r) => (
            <View key={r} style={styles.photoRow}>
              {row.map((path, i) => (
                <View
                  key={i}
                  style={[styles.photoBox, { width, height }, theme.photoFrame ? styles.photoFrame : null]}
                >
                  <Image source={{ uri: path }} style={styles.image} resizeMode="cover" />
                </View>
              ))}
            </View>
          ))}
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
    width: CARD_WIDTH,
    padding: CARD_PADDING,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  photos: {
    flexDirection: 'column',
    gap: PHOTO_GAP,
    borderRadius: 6,
    overflow: 'hidden',
  },
  photoRow: {
    flexDirection: 'row',
    gap: PHOTO_GAP,
  },
  photoBox: {
    height: 120,
    borderRadius: 6,
    overflow: 'hidden',
  },
  photoFrame: {
    padding: 6,
    backgroundColor: '#ffffff',
    borderRadius: 8,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  textArea: {
    marginTop: 10,
  },
  date: {
    fontSize: 22,
    fontWeight: 'bold',
    lineHeight: 30,
  },
  meta: {
    fontSize: 13,
    lineHeight: 20,
    marginTop: 4,
  },
  caption: {
    fontSize: 15,
    lineHeight: 22,
    marginTop: 8,
  },
});
