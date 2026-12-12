import { Alert, Pressable, ScrollView, Text, View } from 'react-native'
import { StyleSheet } from 'react-native'
import Constants from 'expo-constants'
import { clearAll } from '../src/database'
import { clearPhotosDir } from '../src/photo'
import { TabBar } from '../src/components/TabBar'
import { useTabBarPadding } from '../src/hooks/useTabBarPadding'
import { colors, fontSize, radius, shadow, spacing } from '../src/theme'

export default function SettingsScreen() {
  const version = Constants.expoConfig?.version ?? '1.2.0'
  const bottomPadding = useTabBarPadding()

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
  privacy: {
    fontSize: fontSize.xs,
    color: colors.muted,
    lineHeight: 18,
    marginTop: spacing.sm,
  },
})
