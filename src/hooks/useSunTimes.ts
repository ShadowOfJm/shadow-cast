import { useCallback, useMemo, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import { getSetting } from '../database'
import { getCity } from '../lib/cities'
import { computeSunTimes } from '../lib/sun'
import type { SunTimes } from '../lib/sun'
import { parseDisplayDate } from '../lib/date'

/** settings 表里存城市 id 的键。只在设置页写、这里读，写成常量避免两处拼错 */
export const CITY_SETTING_KEY = 'city'

export interface SunTimesState {
  /** 算不出来（没选城市 / 日期非法 / 极昼极夜）时为 null，卡片据此整条弧线不渲染 */
  sunTimes: SunTimes | null
  /**
   * 标「太阳现在在哪」的参考时刻。
   * 由这个 hook 统一给出，而不是让每个 CardView 自己取 Date.now()：
   * 详情页的预览和导出副本必须用同一个时刻，否则两张图的太阳点会错开。
   */
  now: number
}

/**
 * 按卡片日期 + 设置里的城市算日出日落。
 *
 * 为什么放在 hook 而不是 `src/lib/`：要读 SQLite。`src/lib/sun.ts` 保持纯函数，
 * 批次 5 的 vitest 才能直接 import 它跑用例（不引入 expo-sqlite 的 mock）。
 *
 * 为什么用 `useFocusEffect` 重读设置：用户从设置页改完城市返回时，
 * 这个页面不会重新挂载（Stack 只是切到前台），只读一次会一直用旧城市算弧线。
 * 每次聚焦递增一个 epoch，`useMemo` 依赖它，回来就重算。
 */
export function useSunTimes(date: string): SunTimesState {
  // 用 epoch 触发重读。不能把 cityId 放进 state 再依赖它：
  // 那样设置没变时也要多一次 setState → 多一帧渲染。
  const [focusEpoch, setFocusEpoch] = useState(0)

  useFocusEffect(
    useCallback(() => {
      setFocusEpoch((value) => value + 1)
    }, [])
  )

  // getSetting / computeSunTimes 都是同步的（expo-sqlite 同步 API + 纯计算），
  // 所以可以直接在 useMemo 里算，不需要 loading 态，卡片也不会闪一下。
  const sunTimes = useMemo<SunTimes | null>(() => {
    // 没有日期就没有「哪一天」，直接不画弧线
    const parts = parseDisplayDate(date)
    if (!parts) return null
    const cityId = getSetting(CITY_SETTING_KEY)
    if (!cityId) return null
    const city = getCity(cityId)
    // 城市 id 可能来自被改过的库或旧版本文案，查不到就不画，而不是退回某个默认城市
    if (!city) return null
    // 解析回 Date：Date 构造函数拿到的年月日是本地时区，和 computeSunTimes 的口径一致
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim())
    if (!iso) return null
    const day = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
    if (Number.isNaN(day.getTime())) return null
    return computeSunTimes(city.latitude, city.longitude, day)
  }, [date, focusEpoch])

  // now 也跟着聚焦更新：隔夜放着不动时，太阳点会停在昨天日落的位置上
  const now = useMemo(() => Date.now(), [focusEpoch])

  return { sunTimes, now }
}
