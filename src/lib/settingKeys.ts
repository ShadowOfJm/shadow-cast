/**
 * settings 表的键，集中在这里避免多处硬编码拼错。
 *
 * 零依赖：`src/hooks/useSunTimes.ts`（React hook）、`src/backup.ts`（expo-*）
 * 和 `app/settings.tsx`（RN 页面）都要用，放在任一处都会被其他处拖进
 * 不需要的依赖（后者会导致 vitest 在 node 环境下解析失败）。
 */
export const CITY_SETTING_KEY = 'city'
export const LOCATION_MODE_KEY = 'locationMode' // 'city' | 'gps'
export const LATITUDE_KEY = 'latitude'
export const LONGITUDE_KEY = 'longitude'
export const THEME_MODE_KEY = 'themeMode' // 'system' | 'light' | 'dark'
