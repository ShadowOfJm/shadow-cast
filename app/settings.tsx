import { Alert, Pressable, ScrollView, Text, View } from 'react-native'
import { StyleSheet } from 'react-native'
import Constants from 'expo-constants'
import { clearAll } from '../src/database'
import { clearPhotosDir } from '../src/photo'
import { TabBar } from '../src/components/TabBar'

export default function SettingsScreen() {
  const version = Constants.expoConfig?.version ?? '1.0.0'

  const onClear = () => {
    Alert.alert('清空全部数据', '将删除所有卡片及其本地照片文件，且不可恢复', [
      { text: '取消' },
      {
        text: '清空',
        style: 'destructive',
        onPress: async () => {
          await clearAll()
          await clearPhotosDir()
          Alert.alert('已清空')
        },
      },
    ])
  }

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>设置</Text>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>版本</Text>
          <Text style={styles.rowValue}>{version}</Text>
        </View>
        <Pressable style={styles.dangerBtn} onPress={onClear}>
          <Text style={styles.dangerText}>清空全部数据</Text>
        </Pressable>
        <Text style={styles.privacy}>
          Shadow Cast 不上传任何数据。照片只保存在本机，删除卡片/清空数据会一并删除。
        </Text>
      </ScrollView>
      <TabBar activeKey="settings" />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  content: {
    padding: 16,
    paddingBottom: 80,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: '#14141f',
    marginBottom: 16,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderColor: '#e5e5ea',
  },
  rowLabel: {
    fontSize: 15,
    color: '#14141f',
  },
  rowValue: {
    fontSize: 15,
    color: '#9a9aa8',
  },
  dangerBtn: {
    backgroundColor: '#e5484d',
    borderRadius: 12,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 24,
  },
  dangerText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  privacy: {
    fontSize: 12,
    color: '#9a9aa8',
    lineHeight: 18,
    marginTop: 16,
  },
})
