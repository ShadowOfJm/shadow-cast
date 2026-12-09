import { useEffect, useState } from 'react'
import { Alert, Image, Pressable, Text, View, FlatList } from 'react-native'
import { StyleSheet } from 'react-native'
import { router } from 'expo-router'
import { deleteCard, listCards } from '../src/database'
import { removePhotos } from '../src/photo'
import { getTemplate } from '../src/templates'
import { TabBar } from '../src/components/TabBar'
import type { Card } from '../src/types'

export default function HistoryScreen() {
  const [cards, setCards] = useState<Card[]>([])

  useEffect(() => {
    setCards(listCards())
  }, [])

  const onDelete = (card: Card) => {
    Alert.alert('删除卡片', '同时删除本地照片文件', [
      { text: '取消' },
      {
        text: '删除',
        style: 'destructive',
        onPress: async () => {
          const c = deleteCard(card.id)
          if (c) await removePhotos(c.photoPaths)
          setCards(listCards())
        },
      },
    ])
  }

  return (
    <View style={styles.container}>
      <FlatList
        data={cards}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Pressable style={styles.row} onPress={() => router.push(`/card/${item.id}`)}>
              <View style={styles.thumbBox}>
                {item.photoPaths[0] ? (
                  <Image source={{ uri: item.photoPaths[0] }} style={styles.thumb} resizeMode="cover" />
                ) : (
                  <View style={styles.thumbPlaceholder} />
                )}
              </View>
              <View style={styles.info}>
                <Text style={styles.date}>{item.date}</Text>
                <Text style={styles.caption} numberOfLines={2}>{item.caption}</Text>
                <Text style={styles.templateLabel}>{getTemplate(item.template).label}</Text>
              </View>
            </Pressable>
            <Pressable style={styles.deleteBtn} onPress={() => onDelete(item)}>
              <Text style={styles.deleteText}>删除</Text>
            </Pressable>
          </View>
        )}
        ListEmptyComponent={<Text style={styles.empty}>还没有影子卡片，去新建一张吧</Text>}
        contentContainerStyle={styles.list}
      />
      <TabBar activeKey="history" />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f7f7f9',
  },
  list: {
    padding: 16,
    paddingBottom: 80,
  },
  card: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    flex: 1,
  },
  thumbBox: {
    width: 64,
    height: 64,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#e5e5ea',
  },
  thumb: {
    width: 64,
    height: 64,
  },
  thumbPlaceholder: {
    width: 64,
    height: 64,
    backgroundColor: '#e5e5ea',
    borderRadius: 8,
  },
  info: {
    flex: 1,
    marginLeft: 10,
    justifyContent: 'center',
  },
  date: {
    fontSize: 15,
    fontWeight: '700',
    color: '#14141f',
  },
  caption: {
    fontSize: 13,
    color: '#3c3c4a',
    marginTop: 4,
  },
  templateLabel: {
    fontSize: 11,
    color: '#9a9aa8',
    marginTop: 4,
  },
  deleteBtn: {
    justifyContent: 'center',
    paddingLeft: 8,
  },
  deleteText: {
    color: '#e5484d',
    fontSize: 13,
  },
  empty: {
    textAlign: 'center',
    color: '#9a9aa8',
    marginTop: 40,
  },
})
