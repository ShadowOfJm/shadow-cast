import { useEffect } from 'react'
import { StatusBar } from 'expo-status-bar'
import { Stack } from 'expo-router'
import { initDb } from '../src/database'
import { sweepOrphanPhotos } from '../src/cardService'
import { markPhotosReady } from '../src/photo'
import { ToastHost } from '../src/components/Toast'
import { ThemeProvider, useTheme } from '../src/theme'

export default function RootLayout() {
  // 启动顺序：建库 → 清扫孤儿照片 → 放开照片目录的写入。
  //
  // 不拿 ready state 卡住 <Stack> 的渲染：清扫只是磁盘回收，卡首帧会让每次冷启动
  // 都白屏一下，得不偿失。真正的竞态只发生在「导入正在往 photos/ 写文件」和
  // 「清扫正在删没被引用的文件」之间，所以门控放在写入口本身——
  // `importPhoto()` 会 `await whenPhotosReady()`，清扫没结束时它自己等。
  // 这样首帧立刻可见，用户点「添加照片」也不会被删掉刚选的照片。
  useEffect(() => {
    initDb()
    // 清扫是纯磁盘回收：失败（目录不存在、文件被系统占用）只意味着这次少回收几个文件，
    // 绝不能让它抛出来影响 App 启动。markPhotosReady() 放在 finally 里，
    // 保证任何路径下导入都不会被门控卡到兜底超时。
    // 注意 sweepOrphanPhotos() 的返回值语义：返回的是「本次处理的文件数」
    // （移进回收站的 + 真删掉的），不是「删掉的文件数」——这里不拿它做提示，
    // 用户可见的说法见设置页的数据体检。
    void sweepOrphanPhotos().finally(() => markPhotosReady())
  }, [])
  return (
    <ThemeProvider>
      <RootLayoutNav />
    </ThemeProvider>
  )
}

function RootLayoutNav() {
  const { colors, mode } = useTheme()
  // 浅色界面配深色状态栏图标，深色界面配浅色状态栏图标；
  // 原生标题栏同步用当前主题的 surface / ink，避免系统返回键和标题仍是白底黑字。
  const headerStyle = { backgroundColor: colors.surface }
  const headerTintColor = colors.ink
  const headerTitleStyle = { color: colors.ink }

  return (
    <>
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          headerStyle,
          headerTintColor,
          headerTitleStyle,
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="history" />
        <Stack.Screen name="settings" />
        {/* 年度影子书：从历史页进入的只读统计页，原生返回键回历史页 */}
        <Stack.Screen name="annual" options={{ headerShown: true, title: '年度影子书' }} />
        <Stack.Screen name="card/[id]" options={{ headerShown: true, title: '卡片详情' }} />
        {/* 编辑页用原生返回键回详情页，标题栏要显示 */}
        <Stack.Screen name="edit/[id]" options={{ headerShown: true, title: '编辑卡片' }} />
      </Stack>
      {/* Toast 宿主：整个 App 只有这一个实例，挂在根节点下，
          任何模块调 showToast() 都能弹出来，且不挡触摸。 */}
      <ToastHost />
    </>
  )
}
