import { useMemo } from 'react'
import type { ComponentProps, JSX } from 'react'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import { router } from 'expo-router'
import { StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { PressableScale } from './PressableScale'
import { TAB_BAR_HEIGHT, fontSize, useTheme } from '../theme'
import type { ThemeColors } from '../theme'

export type TabKey = 'index' | 'history' | 'settings'

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name']

interface TabDef {
  key: TabKey
  label: string
  outlineName: IconName
  solidName: IconName
  path: string
}

const TABS: TabDef[] = [
  { key: 'index', label: '新建', outlineName: 'camera-outline', solidName: 'camera', path: '/' },
  { key: 'history', label: '历史', outlineName: 'archive-outline', solidName: 'archive', path: 'history' },
  { key: 'settings', label: '设置', outlineName: 'cog-outline', solidName: 'cog', path: 'settings' },
]

export function TabBar({ activeKey }: { activeKey: TabKey }): JSX.Element {
  const insets = useSafeAreaInsets()
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])

  return (
    <View
      style={[
        styles.tabBar,
        // 标签栏背景一直铺到屏幕底边，再用手势条高度做内边距把图标和文字顶上去。
        // 只改 bottom 会让标签栏浮在手势条上方，底下露出页面底色的一条缝。
        { height: TAB_BAR_HEIGHT + insets.bottom, paddingBottom: insets.bottom },
      ]}
    >
      {TABS.map((tab) => {
        const active = tab.key === activeKey
        return (
          <View key={tab.key} style={styles.tabSlot}>
            <PressableScale
              onPress={() => {
                if (tab.key !== activeKey) router.replace(tab.path)
              }}
              activeScale={0.92}
              style={styles.tabContent}
              accessibilityLabel={tab.label}
            >
              <MaterialCommunityIcons
                name={active ? tab.solidName : tab.outlineName}
                size={22}
                color={active ? colors.ink : colors.muted}
              />
              <View style={[styles.indicator, active && styles.indicatorActive]} />
              <Text style={[styles.label, active && styles.labelActive]}>{tab.label}</Text>
            </PressableScale>
          </View>
        )
      })}
    </View>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
  tabBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  tabSlot: {
    flex: 1,
    justifyContent: 'center',
  },
  tabContent: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  /** 选中指示条：未选中时透明，占位不变以免切换时文字跳动 */
  indicator: {
    width: 16,
    height: 2,
    borderRadius: 1,
    marginTop: 1,
    backgroundColor: 'transparent',
  },
  indicatorActive: {
    backgroundColor: colors.ink,
  },
  label: {
    marginTop: 1,
    fontSize: fontSize.xs,
    color: colors.muted,
  },
  labelActive: {
    color: colors.ink,
    fontWeight: '600',
  },
  })
}
