import { useEffect, useRef } from 'react'
import { StatusBar } from 'expo-status-bar'
import { Stack } from 'expo-router'
import { initDb } from '../src/database'

export default function RootLayoutNav() {
  const ref = useRef<unknown>(null)
  useEffect(() => {
    initDb()
  }, [])
  return (
    <>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="history" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="card/[id]" options={{ headerShown: true, title: '卡片详情' }} />
      </Stack>
    </>
  )
}
