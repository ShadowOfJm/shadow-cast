import { Linking, Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native'
import { StyleSheet } from 'react-native'
import { useCallback, useMemo, useState } from 'react'
import Constants from 'expo-constants'
// 用 next 接口：旧接口 getCurrentPositionAsync 在国内无 GMS 机型上走 Google
// 融合定位，拿不到坐标就抛 CurrentLocationIsUnavailableException。next 接口
// 默认 Fallback: GMS -> Android，能在无 GMS 时回退到系统 LocationManager。
import { Location, LocationProvider } from 'expo-location/next'
import { useFocusEffect } from 'expo-router'
import { clearAllWithPhotos } from '../src/cardService'
import { exportBackup, importBackup } from '../src/backup'
import { getSetting, setSetting } from '../src/database'
import { getStorageHealth } from '../src/storageHealth'
import type { StorageHealth } from '../src/storageHealth'
import { CITIES, getCity } from '../src/lib/cities'
import { resolveLocation } from '../src/lib/location'
import {
  CITY_SETTING_KEY,
  LATITUDE_KEY,
  LOCATION_MODE_KEY,
  LONGITUDE_KEY,
} from '../src/lib/settingKeys'
import { formatBytes } from '../src/lib/feedback'
import { formatGpsLocation } from '../src/lib/nearbyCity'
import { Dialog } from '../src/components/Dialog'
import { showToast } from '../src/components/Toast'
import { TabBar } from '../src/components/TabBar'
import { TopSafeArea } from '../src/components/TopSafeArea'
import { useTabBarPadding } from '../src/hooks/useTabBarPadding'
import { fontSize, radius, spacing, useTheme } from '../src/theme'
import type { ThemeColors, ThemePreference, ThemeShadows } from '../src/theme'

/**
 * 支持项目的落地页。爱发电主页是我（作者）的个人赞助页，
 * 里面有两档方案（请我喝杯水 / 请我吃顿饭）。
 */
const SUPPORT_URL = 'https://afdian.com/a/shadowcast'

/** 外观三档：标签与 settings 表里的取值一一对应 */
const THEME_OPTIONS: ReadonlyArray<{ label: string; value: ThemePreference }> = [
  { label: '跟随系统', value: 'system' },
  { label: '浅色', value: 'light' },
  { label: '深色', value: 'dark' },
]

export default function SettingsScreen() {
  // 不写死兜底版本号：写死的话，每次 bump 都会在设置页留下一个假版本，
  // 用户报问题时说不清到底装的哪一版。取不到就如实显示「未知」。
  const version = Constants.expoConfig?.version ?? '未知'
  const bottomPadding = useTabBarPadding()
  const { colors, shadow, preference, systemScheme, setPreference, refreshPreference } = useTheme()
  const styles = useMemo(() => makeStyles(colors, shadow), [colors, shadow])
  // 位置相关设置（手选城市 / 来源模式 / 经纬度）用 state 而不是每次渲染都读库：
  // 设置页会重渲染（改状态、弹窗），每渲染一次就同步查一次 SQLite 没必要。
  // 初始值用惰性初始化读一次；每次操作成功后再同步更新 state。
  const [cityId, setCityId] = useState<string>(() => getSetting(CITY_SETTING_KEY) ?? '')
  const [locationMode, setLocationMode] = useState<string | null>(() => getSetting(LOCATION_MODE_KEY))
  const [latitudeText, setLatitudeText] = useState<string | null>(() => getSetting(LATITUDE_KEY))
  const [longitudeText, setLongitudeText] = useState<string | null>(() => getSetting(LONGITUDE_KEY))
  const city = getCity(cityId)
  // 「当前」行用 resolveLocation 判断是否走上海兜底：它只看当前 state（含恢复备份后的重读），
  // 不依赖 hook 的 focusEpoch 缓存，页内改设置后立刻准确。兜底只在读取时发生，不写库。
  const location = resolveLocation(locationMode, latitudeText, longitudeText, cityId)
  // 清空全部数据的二次确认弹窗
  const [clearVisible, setClearVisible] = useState(false)
  // 城市选择弹层：把 31 个胶囊收进点开的弹层里，设置页平时不再平铺一长串
  const [cityPickerVisible, setCityPickerVisible] = useState(false)
  // 「无法打开支持页」的提示弹窗
  const [supportError, setSupportError] = useState<string | null>(null)
  // 备份 / 恢复失败时的提示弹窗
  const [backupError, setBackupError] = useState<{ title: string; message: string } | null>(null)
  // 正在进行的耗时操作：导出备份 / 从备份恢复 / 定位
  const [busy, setBusy] = useState<'export' | 'import' | 'location' | null>(null)
  // 数据体检结果。进页面先跑一次，之后每次备份/恢复/清空完再跑一次。
  const [health, setHealth] = useState<StorageHealth | null>(null)

  const refreshHealth = useCallback(() => {
    setHealth(getStorageHealth())
  }, [])

  // 从库里重读位置相关设置。备份恢复会直接写 settings 表，写完得把 state 同步回来，
  // 否则「当前」行和胶囊高亮还停在被恢复前的旧值。
  const refreshLocation = useCallback(() => {
    setCityId(getSetting(CITY_SETTING_KEY) ?? '')
    setLocationMode(getSetting(LOCATION_MODE_KEY))
    setLatitudeText(getSetting(LATITUDE_KEY))
    setLongitudeText(getSetting(LONGITUDE_KEY))
  }, [])

  // 用 useFocusEffect 而不是 useEffect：设置页是常驻标签页，不会因为切走再切回来
  // 而重新挂载，用户在历史页删过卡片之后回到这里，体检数字必须是最新的。
  useFocusEffect(
    useCallback(() => {
      refreshHealth()
      refreshLocation()
      // 备份恢复会直接写 settings 表，回到本页时把主题偏好同步回来
      refreshPreference()
    }, [refreshHealth, refreshLocation, refreshPreference])
  )

  const onSelectTheme = useCallback(
    (next: ThemePreference) => {
      if (next === preference) return
      try {
        // setPreference 先落库再更新 Context；写失败时界面维持库里的真实值
        setPreference(next)
      } catch (e) {
        const reason = e instanceof Error ? e.message : String(e)
        showToast(`外观设置失败：${reason}`, 'error')
      }
    },
    [preference, setPreference]
  )

  const onSelectCity = useCallback((next: string) => {
    // 先落库再改 state：写失败（磁盘满之类）时界面不会显示一个其实没存住的城市，
    // 用户下次进详情页才发现弧线没变化会更困惑。
    setSetting(CITY_SETTING_KEY, next)
    // 手选即切回 city 模式；经纬度两个键保留不动（老版本 App 只读 city，留着做兜底）。
    setSetting(LOCATION_MODE_KEY, 'city')
    setCityId(next)
    setLocationMode('city')
  }, [])

  /**
   * 使用当前位置（一次性定位）。
   *
   * 只在用户点按时才申请前台定位权限并取一次坐标：不在页面加载时申请，
   * 不常驻监听，不联网。定位后「当前」行用内置城市表离线匹配出最近城市名，
   * 不走 expo-location 的联网反查。权限被拒绝或取位置失败时只 toast，
   * 原有设置原样保留，不写任何半截坐标。
   * 成功后保留 city 值不覆盖：老版本 App 只读 city，用户关掉定位权限后也能退回手选。
   *
   * 定位实现走 expo-location 的 next 接口，Android 上显式选系统 LocationManager：
   * 旧接口走 GMS 融合定位，国内无 Google Play 的机型拿不到坐标会直接报错。
   * next 的 getPosition 在拿不到新 fix 时回退到最近一次已知位置，更适合这种
   * 点一次、粗精度就够（算日光弧线）的场景。
   */
  const onUseCurrentLocation = useCallback(async () => {
    if (busy) return
    setBusy('location')
    try {
      const { granted } = await Location.requestForegroundPermissions()
      if (!granted) {
        showToast('需要定位权限才能用当前位置', 'error')
        return
      }
      if (Platform.OS === 'android') {
        // 显式用系统定位，彻底绕开 GMS；这行在 iOS 上不可用，故按平台隔离
        Location.setLocationProvider(LocationProvider.Android())
      }
      // maxCachedAge 放宽到 5 分钟：算日出日落只需粗坐标，允许用近期缓存，
      // 免得室内/GPS 冷启动时干等一个新 fix。15 秒还没结果就按 last known 返回。
      const position = await Location.getPosition({ maxCachedAge: 300, timeout: 15 })
      if (!position) {
        showToast('定位失败：设备暂时没有可用的位置，请到室外再试', 'error')
        return
      }
      const { latitude, longitude } = position.coordinates
      // 两个坐标都合法才落库：避免写入半截/非法坐标让「当前」和弧线算错
      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180
      ) {
        showToast('定位失败：返回的坐标无效', 'error')
        return
      }
      const nextLatitude = String(latitude)
      const nextLongitude = String(longitude)
      // 先写坐标、最后写 locationMode：模式切到 gps 时两个坐标一定已经就位
      setSetting(LATITUDE_KEY, nextLatitude)
      setSetting(LONGITUDE_KEY, nextLongitude)
      setSetting(LOCATION_MODE_KEY, 'gps')
      setLatitudeText(nextLatitude)
      setLongitudeText(nextLongitude)
      setLocationMode('gps')
      showToast('已使用当前位置')
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e)
      showToast(`定位失败：${reason}`, 'error')
    } finally {
      setBusy(null)
    }
  }, [busy])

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
      // 恢复备份可能改写了位置 / 外观设置，结束后重读一次让界面和库里一致
      refreshLocation()
      refreshPreference()
      refreshHealth()
    }
  }, [busy, refreshHealth, refreshLocation, refreshPreference])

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

  // 「当前」行：gps 模式用最近城市名标注「定位」（离线匹配，境外/太远退回经纬度）；
  // 手选模式显示城市名；从未设置过（resolveLocation 的 isDefault）显示「默认（上海）」。
  let currentLocation: string
  if (locationMode === 'gps') {
    // 坐标缺失/非法时不冒充「定位」；此时 useSunTimes 也算不出弧线
    currentLocation = formatGpsLocation(latitudeText, longitudeText) ?? '未选择'
  } else if (city) {
    currentLocation = city.name
  } else if (location?.isDefault) {
    currentLocation = '默认（上海）'
  } else {
    currentLocation = '未选择'
  }
  // 「选择城市」按钮：手选模式带出当前城市名，gps 模式下 city 只是保留的上次手选、
  // 不是生效来源，就不冒充当前值，只写「选择城市」。
  const cityButtonText = locationMode !== 'gps' && city ? `${city.name} ›` : '选择城市 ›'

  return (
    <TopSafeArea style={styles.container}>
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

        <Text style={styles.groupTitle}>外观</Text>
        <View style={styles.group}>
          <View style={styles.themeWrap}>
            {THEME_OPTIONS.map((option) => {
              const active = preference === option.value
              return (
                <Pressable
                  key={option.value}
                  style={[styles.themeChip, active && styles.themeChipActive]}
                  onPress={() => onSelectTheme(option.value)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`外观 ${option.label}`}
                >
                  <Text style={[styles.themeChipText, active && styles.themeChipTextActive]}>
                    {option.label}
                  </Text>
                </Pressable>
              )
            })}
          </View>
          <Text style={styles.themeHint}>
            {preference === 'system'
              ? `跟随系统外观（当前系统：${systemScheme === 'dark' ? '深色' : '浅色'}）`
              : '已锁定当前外观，不随系统切换'}
          </Text>
        </View>

        {/*
          日出日落位置：只用于算卡片上的日光弧线（不影响其他内容）。
          来源有两种：点「选择城市」在弹层里手选，或点「使用当前位置」一次性取 GPS 经纬度。
          定位只在点按时申请权限并读取一次，不在启动时定位，不联网；
          位置用内置城市表离线匹配出最近城市名显示，不上传坐标。
          没设置过时由 useSunTimes 按上海兜底并标 isDefault，这里只显示「默认（上海）」，不写库。
        */}
        <Text style={styles.groupTitle}>日出日落位置</Text>
        <View style={styles.group}>
          <View style={[styles.row, styles.rowDivided]}>
            <Text style={styles.rowLabel}>当前</Text>
            <Text style={[styles.rowValue, styles.currentValue]}>{currentLocation}</Text>
          </View>
          <Pressable
            style={({ pressed }) => [
              styles.locationBtn,
              pressed && styles.locationBtnPressed,
              busy !== null && styles.rowDisabled,
            ]}
            onPress={() => void onUseCurrentLocation()}
            disabled={busy !== null}
            accessibilityRole="button"
            accessibilityLabel="使用当前位置"
            accessibilityState={{ disabled: busy !== null, busy: busy === 'location' }}
          >
            <Text style={styles.locationBtnText}>
              {busy === 'location' ? '定位中…' : '使用当前位置'}
            </Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [
              styles.locationBtn,
              styles.cityPickerBtn,
              pressed && styles.locationBtnPressed,
              busy !== null && styles.rowDisabled,
            ]}
            onPress={() => setCityPickerVisible(true)}
            disabled={busy !== null}
            accessibilityRole="button"
            accessibilityLabel={`选择城市，当前 ${cityButtonText}`}
          >
            <Text style={styles.locationBtnText}>{cityButtonText}</Text>
          </Pressable>
          <Text style={styles.cityHint}>
            用于计算卡片上的日出日落弧线，不影响其他内容；没设置过就按上海（默认）。定位只在点按时读取一次，不上传，城市名由内置数据离线匹配。
          </Text>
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
          {(busy === 'export' || busy === 'import') && (
            <Text style={styles.busyHint}>
              {busy === 'export'
                ? '正在打包卡片与照片，请稍候…'
                : '正在读取备份并合并到本机，请稍候…'}
            </Text>
          )}
          {busy !== 'export' && busy !== 'import' && (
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

      {/* 城市选择弹层：31 个城市收进这里，点开才铺开，选完自动关 */}
      <Modal
        visible={cityPickerVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setCityPickerVisible(false)}
      >
        <View style={styles.pickerRoot}>
          <Pressable
            style={styles.pickerMask}
            onPress={() => setCityPickerVisible(false)}
            accessibilityLabel="关闭城市选择"
          />
          <View style={styles.pickerCard}>
            <Text style={styles.pickerTitle}>选择城市</Text>
            <ScrollView style={styles.pickerList}>
              <View style={[styles.cityWrap, styles.pickerCityWrap]}>
                {CITIES.map((item) => {
                  const active = locationMode !== 'gps' && item.id === cityId
                  return (
                    <Pressable
                      key={item.id}
                      style={[styles.cityChip, active && styles.cityChipActive]}
                      onPress={() => {
                        onSelectCity(item.id)
                        setCityPickerVisible(false)
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={`城市 ${item.name}`}
                    >
                      <Text style={[styles.cityChipText, active && styles.cityChipTextActive]}>
                        {item.name}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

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
    </TopSafeArea>
  )
}

function makeStyles(colors: ThemeColors, shadow: ThemeShadows) {
  return StyleSheet.create({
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
  /** 「当前」行右侧的值可能是经纬度：允许收缩换行，别把左侧「当前」挤出去 */
  currentValue: {
    flexShrink: 1,
    marginLeft: spacing.sm,
    textAlign: 'right',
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
  /** 「使用当前位置」按钮：描边次要按钮，和详情页的次要按钮同一套观感 */
  locationBtn: {
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.ink,
    borderRadius: radius.md,
    marginTop: spacing.md,
  },
  locationBtnPressed: {
    backgroundColor: colors.canvas,
  },
  locationBtnText: {
    color: colors.ink,
    fontSize: fontSize.lg,
    fontWeight: '600',
  },
  /** 「选择城市」按钮和上面的定位按钮之间留一点缝 */
  cityPickerBtn: {
    marginTop: spacing.sm,
  },
  /** 城市胶囊的容器。31 个城市自动换行，和 ChipRow 同一套观感但间距更紧 */
  cityWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  /** 弹层里的胶囊容器：外层卡片已经给了内边距，这里不再叠 padding */
  pickerCityWrap: {
    paddingTop: 0,
    paddingBottom: 0,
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
  /** 城市选择弹层：遮罩 + 居中卡片，卡片高度封顶，超长列表滚动 */
  pickerRoot: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  pickerMask: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.overlay,
  },
  pickerCard: {
    width: '100%',
    maxWidth: 360,
    maxHeight: '70%',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    ...shadow.raised,
  },
  pickerTitle: {
    fontSize: fontSize.lg,
    fontWeight: '700',
    color: colors.ink,
    marginBottom: spacing.sm,
  },
  pickerList: {
    flexGrow: 0,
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
  /** 外观三选一胶囊：与 ChipRow 同一套边框 / 填充 / 语义色 */
  themeWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingTop: spacing.sm,
  },
  themeChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    marginRight: spacing.sm,
    marginBottom: spacing.sm,
  },
  themeChipActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  themeChipText: {
    color: colors.ink,
    fontSize: fontSize.sm,
  },
  themeChipTextActive: {
    color: colors.onInk,
  },
  themeHint: {
    fontSize: fontSize.xs,
    color: colors.muted,
    lineHeight: 18,
    paddingBottom: spacing.sm,
  },
  })
}
