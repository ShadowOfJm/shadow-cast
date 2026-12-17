import { Linking, Pressable, ScrollView, Text, View } from 'react-native'
import { StyleSheet } from 'react-native'
import { useCallback, useState } from 'react'
import Constants from 'expo-constants'
import { useFocusEffect } from 'expo-router'
import { clearAllWithPhotos } from '../src/cardService'
import { exportBackup, importBackup } from '../src/backup'
import { getSetting, setSetting } from '../src/database'
import { getStorageHealth } from '../src/storageHealth'
import type { StorageHealth } from '../src/storageHealth'
import { CITIES, getCity } from '../src/lib/cities'
import { CITY_SETTING_KEY } from '../src/lib/settingKeys'
import { formatBytes } from '../src/lib/feedback'
import { Dialog } from '../src/components/Dialog'
import { showToast } from '../src/components/Toast'
import { TabBar } from '../src/components/TabBar'
import { useTabBarPadding } from '../src/hooks/useTabBarPadding'
import { colors, fontSize, radius, shadow, spacing } from '../src/theme'

/**
 * 支持项目的落地页。爱发电主页是我（作者）的个人赞助页，
 * 里面有两档方案（请我喝杯水 / 请我吃顿饭）。
 */
const SUPPORT_URL = 'https://afdian.com/a/shadowcast'

export default function SettingsScreen() {
  // 不写死兜底版本号：写死的话，每次 bump 都会在设置页留下一个假版本，
  // 用户报问题时说不清到底装的哪一版。取不到就如实显示「未知」。
  const version = Constants.expoConfig?.version ?? '未知'
  const bottomPadding = useTabBarPadding()
  // 城市用 state 而不是每次渲染都读库：设置页会重渲染（改状态、弹窗），
  // 每渲染一次就同步查一次 SQLite 没必要。初始值用惰性初始化读一次。
  const [cityId, setCityId] = useState<string>(() => getSetting(CITY_SETTING_KEY) ?? '')
  const city = getCity(cityId)
  // 清空全部数据的二次确认弹窗
  const [clearVisible, setClearVisible] = useState(false)
  // 「无法打开支持页」的提示弹窗
  const [supportError, setSupportError] = useState<string | null>(null)
  // 备份 / 恢复失败时的提示弹窗
  const [backupError, setBackupError] = useState<{ title: string; message: string } | null>(null)
  // 正在进行的耗时操作：导出备份 / 从备份恢复
  const [busy, setBusy] = useState<'export' | 'import' | null>(null)
  // 数据体检结果。进页面先跑一次，之后每次备份/恢复/清空完再跑一次。
  const [health, setHealth] = useState<StorageHealth | null>(null)

  const refreshHealth = useCallback(() => {
    setHealth(getStorageHealth())
  }, [])

  // 用 useFocusEffect 而不是 useEffect：设置页是常驻标签页，不会因为切走再切回来
  // 而重新挂载，用户在历史页删过卡片之后回到这里，体检数字必须是最新的。
  useFocusEffect(
    useCallback(() => {
      refreshHealth()
    }, [refreshHealth])
  )

  const onSelectCity = useCallback((next: string) => {
    // 先落库再改 state：写失败（磁盘满之类）时界面不会显示一个其实没存住的城市，
    // 用户下次进详情页才发现弧线没变化会更困惑。
    setSetting(CITY_SETTING_KEY, next)
    setCityId(next)
  }, [])

  const onClear = () => {
    setClearVisible(true)
  }

  /**
   * 导出备份。
   *
   * 导出走系统分享（备份文件写到 cache 目录后交给系统分享面板），
   * 所以成功文案说的是「导出了多少内容」，而不是「文件存在哪」——
   * 文件在 cache 里，由系统回收，用户存到哪取决于他分享到了哪里。
   */
  const onExportBackup = useCallback(async () => {
    if (busy) return
    setBusy('export')
    try {
      const result = await exportBackup()
      showToast(`已导出 ${result.cardCount} 张卡片、${result.photoCount} 张照片`)
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e)
      // 服务层没有包这一层前缀，所以这里拼。但如果原因里已经带了同样的前缀
      // （比如某个底层错误自己说了「导出备份失败」），就别拼成两遍。
      const message = reason.startsWith('导出备份失败：')
        ? reason
        : `导出备份失败：${reason}`
      setBackupError({ title: '导出备份', message })
    } finally {
      setBusy(null)
      refreshHealth()
    }
  }, [busy, refreshHealth])

  /**
   * 从备份恢复。
   *
   * 恢复是**合并**语义：本机已有的同 id 卡片会被跳过，不会被覆盖。
   * 用户取消选择文件时 `importBackup()` 返回全 0，那不是失败，界面静默返回。
   * 失败时直接透传 error.message（它已经是「恢复备份失败：…」的完整句子），
   * 不再自己包一层，否则会变成「恢复备份失败：恢复备份失败：…」。
   */
  const onImportBackup = useCallback(async () => {
    if (busy) return
    setBusy('import')
    try {
      const result = await importBackup()
      // 全 0 = 用户取消了选文件，不提示任何东西。
      if (result.restored === 0 && result.skipped === 0 && result.photoCount === 0) return
      showToast(
        `已恢复 ${result.restored} 张卡片，跳过 ${result.skipped} 张（已存在的卡片不会被覆盖）`
      )
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      setBackupError({ title: '从备份恢复', message })
    } finally {
      setBusy(null)
      refreshHealth()
    }
  }, [busy, refreshHealth])

  /**
   * 打开支持页面。
   * Linking 打不开时（设备没装浏览器、或被系统拦了）不能静默失败，
   * 提示用户手动打开链接，否则他只会觉得「点了没反应」。
   */
  const openSupportPage = async () => {
    try {
      const ok = await Linking.canOpenURL(SUPPORT_URL)
      if (!ok) {
        setSupportError(`请手动访问：${SUPPORT_URL}`)
        return
      }
      await Linking.openURL(SUPPORT_URL)
    } catch {
      setSupportError(`请手动访问：${SUPPORT_URL}`)
    }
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

        <Text style={styles.groupTitle}>支持项目</Text>
        <View style={styles.group}>
          <Pressable
            style={({ pressed }) => [styles.row, styles.rowDivided, pressed && styles.rowPressed]}
            onPress={() => openSupportPage()}
            accessibilityRole="link"
            accessibilityLabel="前往爱发电支持页面"
          >
            <Text style={styles.rowLabel}>爱发电</Text>
            <Text style={styles.rowValue}>请我喝杯水 ›</Text>
          </Pressable>
          <Text style={styles.supportHint}>
            Shadow Cast 是开源软件，免费、无广告、无内购。如果它帮到了你，一杯水就是最大的支持。
          </Text>
        </View>

        <Text style={styles.groupTitle}>数据与备份</Text>
        <View style={styles.group}>
          <Pressable
            style={({ pressed }) => [
              styles.row,
              styles.rowDivided,
              pressed && styles.rowPressed,
              busy !== null && styles.rowDisabled,
            ]}
            onPress={() => void onExportBackup()}
            disabled={busy !== null}
            accessibilityRole="button"
            accessibilityLabel="导出备份"
          >
            <Text style={styles.rowLabel}>导出备份</Text>
            <Text style={styles.rowValue}>{busy === 'export' ? '正在导出…' : '›'}</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [
              styles.row,
              pressed && styles.rowPressed,
              busy !== null && styles.rowDisabled,
            ]}
            onPress={() => void onImportBackup()}
            disabled={busy !== null}
            accessibilityRole="button"
            accessibilityLabel="从备份恢复"
          >
            <Text style={styles.rowLabel}>从备份恢复</Text>
            <Text style={styles.rowValue}>{busy === 'import' ? '正在恢复…' : '›'}</Text>
          </Pressable>
          <Text style={styles.backupHint}>
            导出备份会弹出系统分享，请在分享面板里选择保存位置（例如「文件」），导出的文件才能随时导入恢复。
          </Text>
          {busy !== null && (
            <Text style={styles.busyHint}>
              {busy === 'export'
                ? '正在打包卡片与照片，请稍候…'
                : '正在读取备份并合并到本机，请稍候…'}
            </Text>
          )}
          {!busy && (
            <Text style={styles.backupHint}>
              恢复是合并：已存在的卡片会被跳过，不会被覆盖。
            </Text>
          )}
        </View>

        <Text style={styles.groupTitle}>数据体检结果</Text>
        <View style={styles.group}>
          <View style={[styles.row, styles.rowDivided]}>
            <Text style={styles.rowLabel}>卡片数</Text>
            <Text style={styles.rowValue}>{health ? String(health.cardCount) : '—'}</Text>
          </View>
          <View style={[styles.row, styles.rowDivided]}>
            <Text style={styles.rowLabel}>照片数</Text>
            <Text style={styles.rowValue}>{health ? String(health.photoFileCount) : '—'}</Text>
          </View>
          <View style={[styles.row, styles.rowDivided]}>
            <Text style={styles.rowLabel}>占用字节</Text>
            <Text style={styles.rowValue}>{health ? formatBytes(health.photoBytes) : '—'}</Text>
          </View>
          <View style={[styles.row, styles.rowDivided]}>
            <Text style={styles.rowLabel}>缺图卡片数</Text>
            <Text style={styles.rowValue}>
              {health ? String(health.missingPhotoCardIds.length) : '—'}
            </Text>
          </View>
          <View
            style={[
              styles.row,
              health && health.unknownPhotoPathCardIds.length > 0 ? styles.rowDivided : null,
            ]}
          >
            <Text style={styles.rowLabel}>孤儿文件数</Text>
            <Text style={styles.rowValue}>{health ? String(health.orphanFileCount) : '—'}</Text>
          </View>
          {health && health.unknownPhotoPathCardIds.length > 0 && (
            <>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>未知卡片数</Text>
                <Text style={styles.rowValue}>{String(health.unknownPhotoPathCardIds.length)}</Text>
              </View>
              <Text style={styles.healthHint}>
                存在未知卡片时，孤儿文件数只是上界：这些卡片的引用关系读不出来，不能确定那些文件没人用。
              </Text>
            </>
          )}
          {health && health.missingPhotoCardIds.length > 0 && (
            <Text style={styles.healthHint}>
              有 {health.missingPhotoCardIds.length} 张卡片的照片已经丢失，正文仍然保留。
            </Text>
          )}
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

      {/* 清空全部数据：二次确认，危险样式 */}
      <Dialog
        visible={clearVisible}
        title="清空全部数据"
        message="将删除所有卡片及其本地照片文件，且不可恢复"
        actions={[
          { label: '取消', variant: 'plain' },
          {
            label: '清空',
            variant: 'danger',
            onPress: () => {
              void (async () => {
                try {
                  await clearAllWithPhotos()
                  showToast('已清空')
                } catch (e) {
                  const reason = e instanceof Error ? e.message : String(e)
                  // 目录删除失败时服务层原样抛错、库一动不动，提示用户重试。
                  setBackupError({
                    title: '清空失败',
                    message: `删除照片文件失败，数据未改动，请重试：${reason}`,
                  })
                } finally {
                  refreshHealth()
                }
              })()
            },
          },
        ]}
        onRequestClose={() => setClearVisible(false)}
      />

      {/* 支持页面打不开 */}
      <Dialog
        visible={supportError !== null}
        title="无法打开"
        message={supportError ?? undefined}
        actions={[{ label: '知道了' }]}
        onRequestClose={() => setSupportError(null)}
      />

      {/* 备份 / 恢复失败。message 直接是服务给的完整句子，不再包一层 */}
      <Dialog
        visible={backupError !== null}
        title={backupError?.title ?? ''}
        message={backupError?.message}
        actions={[{ label: '知道了' }]}
        onRequestClose={() => setBackupError(null)}
      />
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
  /** 支持项目入口的按压态：和城市胶囊一致，用浅底表示可点 */
  rowPressed: {
    backgroundColor: colors.canvas,
  },
  /** 耗时操作进行中：整行变灰，和 disabled 一起用 */
  rowDisabled: {
    opacity: 0.4,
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
  /** 支持项目分组下的说明文案 */
  supportHint: {
    fontSize: fontSize.xs,
    color: colors.muted,
    lineHeight: 18,
    paddingBottom: spacing.md,
  },
  /** 备份分组下的说明文案（恢复是合并语义） */
  backupHint: {
    fontSize: fontSize.xs,
    color: colors.muted,
    lineHeight: 18,
    paddingBottom: spacing.md,
  },
  /** 进行中状态提示文案 */
  busyHint: {
    fontSize: fontSize.xs,
    color: colors.muted,
    lineHeight: 18,
    paddingBottom: spacing.md,
  },
  /** 数据体检下的补充说明（孤儿上界、缺图提示） */
  healthHint: {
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
