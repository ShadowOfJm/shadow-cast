import type { ComponentProps, JSX } from 'react'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import { router } from 'expo-router'
import { Pressable, Text, View } from 'react-native'
import { StyleSheet } from 'react-native'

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
  { key: 'index', label: '新建', outlineName: 'camera-outline', solidName: 'camera', path: 'index' },
  { key: 'history', label: '历史', outlineName: 'archive-outline', solidName: 'archive', path: 'history' },
  { key: 'settings', label: '设置', outlineName: 'cog-outline', solidName: 'cog', path: 'settings' },
]

export function TabBar({ activeKey }: { activeKey: TabKey }): JSX.Element {
  return (
    <View style={styles.tabBar}>
      {TABS.map((tab) => {
        const active = tab.key === activeKey
        return (
          <Pressable
            key={tab.key}
            style={styles.tab}
            onPress={() => {
              if (tab.key !== activeKey) router.replace(tab.path)
            }}
          >
            <MaterialCommunityIcons
              name={active ? tab.solidName : tab.outlineName}
              size={22}
              color={active ? '#14141f' : '#9a9aa8'}
              style={active ? styles.iconActive : null}
            />
            <Text style={[styles.label, active && styles.labelActive]}>{tab.label}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  tabBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 58,
    flexDirection: 'row',
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderColor: '#e5e5ea',
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'column',
  },
  iconActive: {
    fontWeight: '700',
  },
  label: {
    marginTop: 2,
    fontSize: 11,
    color: '#9a9aa8',
  },
  labelActive: {
    color: '#14141f',
    fontWeight: '600',
  },
})
