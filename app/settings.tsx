import { Alert, Pressable, ScrollView, Text, View } from 'react-native'
import { StyleSheet } from 'react-native'
import { useCallback, useState } from 'react'
import Constants from 'expo-constants'
import { clearAllWithPhotos } from '../src/cardService'
import { getSetting, setSetting } from '../src/database'
import { CITIES, getCity } from '../src/lib/cities'
import { CITY_SETTING_KEY } from '../src/hooks/useSunTimes'
import { TabBar } from '../src/components/TabBar'
import { useTabBarPadding } from '../src/hooks/useTabBarPadding'
import { colors, fontSize, radius, shadow, spacing } from '../src/theme'

export default function SettingsScreen() {
  const version = Constants.expoConfig?.version ?? '1.2.0'
  const bottomPadding = useTabBarPadding()
  // 城市用 state 而不是每次渲染都读库：设置页会重渲染（改状态、弹窗），
  // 每渲染一次就同步查一次 SQLite 没必要。初始值用惰性初始化读一次。
  const [cityId, setCityId] = useState<string>(() => getSetting(CITY_SETTING_KEY) ?? '')
  const city = getCity(cityId)

  const onSelectCity = useCallback((next: string) => {
    // 先落库再改 state：写失败（磁盘满之类）时界面不会显示一个其实没存住的城市，
    // 用户下次进详情页才发现弧线没变化会更困惑。
    setSetting(CITY_SETTING_KEY, next)
    setCityId(next)
  }, [])

  const onClear = () => {
    Alert.alert('清空全部数据', '将删除所有卡片及其本地照片文件，且不可恢复', [
      { text: '取消' },
      {
        text: '清空',
        style: 'destructive',
        onPress: async () => {
          await clearAllWithPhotos()
          Alert.alert('已清空')
        },
      },
    ])
  }

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomPadding }]}>
        <View style={styles.header}>
          <Text style={styles.title}>设置</Text>
          <Text style={styles.subtitle}>所有内容只保存在这台设备上</Text>
        </View>

        <Text style={styles.groupTitle}>信息</Text>
        <View style={styles.group}>
          <View style={[styles.row, styles.rowDivided]}>
            <Text style={styles.rowLabel}>版本</Text>
            <Text style={styles.rowValue}>{version}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>数据存储</Text>
            <Text style={styles.rowValue}>仅本机</Text>
          </View>
        </View>

        {/*
          所在城市：只用于算日出日落（卡片上的日光弧线）。
          不做定位：产品约束是不发网络请求、不额外要权限，而且卡片记的是
          「用户觉得自己在哪」，手动选比 GPS 更符合意图（出差时也可能想按家里算）。
          没选城市时弧线整条不渲染，所以这里给一句说明，让用户知道为什么卡片上没那条线。
        */}
        <Text style={styles.groupTitle}>所在城市</Text>
        <View style={styles.group}>
          <View style={[styles.row, styles.rowDivided]}>
            <Text style={styles.rowLabel}>当前</Text>
            <Text style={styles.rowValue}>{city ? city.name : '未选择'}</Text>
          </View>
          <View style={styles.cityWrap}>
            {CITIES.map((item) => {
              const active = item.id === cityId
              return (
                <Pressable
                  key={item.id}
                  style={[styles.cityChip, active && styles.cityChipActive]}
                  onPress={() => onSelectCity(item.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`城市 ${item.name}`}
                >
                  <Text style={[styles.cityChipText, active && styles.cityChipTextActive]}>{item.name}</Text>
                </Pressable>
              )
            })}
          </View>
          <Text style={styles.cityHint}>用于计算卡片上的日出日落弧线，不影响其他内容。</Text>
        </View>

        <Text style={styles.groupTitle}>危险操作</Text>
        <View style={styles.group}>
          <Pressable
            style={({ pressed }) => [styles.dangerBtn, pressed && styles.dangerBtnPressed]}
            onPress={onClear}
            accessibilityRole="button"
            accessibilityLabel="清空全部数据"
          >
            <Text style={styles.dangerText}>清空全部数据</Text>
          </Pressable>
        </View>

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
    backgroundColor: colors.canvas,
  },
  content: {
    padding: spacing.lg,
  },
  header: {
    marginBottom: spacing.xl,
  },
  title: {
    fontSize: fontSize.xl,
    fontWeight: '700',
    color: colors.ink,
  },
  subtitle: {
    marginTop: spacing.xs,
    fontSize: fontSize.sm,
    color: colors.muted,
  },
  /** 分组小标题：小号、次要色、拉开字距做出全大写的感觉 */
  groupTitle: {
    fontSize: fontSize.xs,
    color: colors.muted,
    letterSpacing: 0.5,
    marginBottom: spacing.sm,
    marginLeft: spacing.xs,
  },
  group: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.xl,
    ...shadow.card,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
  },
  rowDivided: {
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  rowLabel: {
    fontSize: fontSize.md,
    color: colors.ink,
  },
  rowValue: {
    fontSize: fontSize.md,
    color: colors.muted,
  },
  dangerBtn: {
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.danger,
    borderRadius: radius.sm,
    backgroundColor: 'transparent',
    marginVertical: spacing.md,
  },
  dangerBtnPressed: {
    backgroundColor: colors.dangerSoft,
  },
  dangerText: {
    color: colors.danger,
    fontSize: fontSize.lg,
    fontWeight: '600',
  },
  /** 城市胶囊的容器。31 个城市自动换行，和 ChipRow 同一套观感但间距更紧 */
  cityWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  cityChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    marginRight: spacing.sm,
    marginBottom: spacing.sm,
  },
  cityChipActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  cityChipText: {
    color: colors.ink,
    fontSize: fontSize.sm,
  },
  cityChipTextActive: {
    color: colors.onInk,
  },
  /** 说明文案压在胶囊下方，解释这条设置的作用范围 */
  cityHint: {
    fontSize: fontSize.xs,
    color: colors.muted,
    lineHeight: 18,
    paddingBottom: spacing.md,
  },
  privacy: {
    fontSize: fontSize.xs,
    color: colors.muted,
    lineHeight: 18,
    marginTop: spacing.sm,
  },
})
