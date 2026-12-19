# 从「手选城市」到「一键定位」——日出日落计算改造设计

> 状态：设计稿，仅文档，未改代码。
> 决策：采用「一键定位 + 保留手选」方案（用户已选）；只在用户点按时取一次 GPS，不常驻定位、不联网。

---

## 1. 背景：为什么要改，以及原来的约束

现在日出日落的计算链路是：

```
设置页选城市（31 个内置城市）
  → settings 表存 city id
  → useSunTimes 读 id、查经纬度
  → 按卡片日期算日出日落
```

代码位置：

- 城市表：`src/lib/cities.ts`（31 个直辖市/省会，经纬度精确到 0.01°）
- 设置 UI：`app/settings.tsx:161-191`（31 个城市胶囊）
- 计算 hook：`src/hooks/useSunTimes.ts`（读 `CITY_SETTING_KEY`，每次聚焦重算）
- 纯算法：`src/lib/sun.ts`（NOAA 算法，`computeSunTimes(lat, lon, date)`，误差 < 1 分钟）
- 设置键：`src/lib/settingKeys.ts`（`CITY_SETTING_KEY = 'city'`）
- 备份：`src/backup.ts:189-201`、`src/backup.ts:341-348`（设置随备份带走/恢复）

**原来的硬约束**（`src/lib/cities.ts:5-7`）：刻意不加 `expo-location`、不发网络请求，理由是卡片记的是「用户觉得自己在哪」，不是 GPS 真实位置——出差时也可能想按老家算。

这次改动要正面处理这个取舍：定位只作为**一次性填入经纬度**的快捷方式，手选城市保留作兜底，所以「想按老家算」这个意图不破。

---

## 2. 边界：这个方案不做什么

写清楚不做的事，比写做什么更能防止实现时跑偏：

1. **不做全 GPS 自动替换**：不删 31 个城市，启动不自动定位，不常驻监听位置。
2. **不发网络请求**：`expo-location` 读的是系统位置服务（GPS/基站/Wi-Fi 由系统决定），App 本身零网络请求。「离线 App」的产品定位不变。
3. **不把「当前位置」当成「拍照那天的位置」**：卡片记的是某一天，用户今天在哪和那张旧卡片拍在哪是两回事。定位只是把当前经纬度填进设置，之后所有卡片共用——和现在手选一个城市共用是同一个语义，不要更聪明。
4. **不联网反查城市名**：`expo-location` 的 reverse geocoding 要联网，不用。定位后界面用内置城市表（`src/data/nearbyCities.ts`，287 城）离线匹配最近城市，显示「XX附近（定位）」；超出 120km 或在境外则退回显示经纬度，绝不硬套城市名。
5. **不升备份格式版本**：备份里的 `settings` 是 `Record<string, string>`（`src/lib/backupFormat.ts:90-101`），经纬度按字符串存进去，格式不用改（详见第 5 节）。

---

## 3. 数据模型：怎么存

不再只存一个城市 id，改成两种位置来源共用一个坐标对。

### 3.1 新增两个设置键

在 `src/lib/settingKeys.ts` 增加：

```ts
export const LOCATION_MODE_KEY = 'locationMode'   // 'city' | 'gps'
export const LATITUDE_KEY = 'latitude'            // 字符串化的数字
export const LONGITUDE_KEY = 'longitude'          // 字符串化的数字
```

沿用 `settings` 表（`getSetting` / `setSetting` 都是 `string | null`，见 `src/database.ts:344-370`），不建新表。

### 3.2 各来源写入什么

| 来源 | locationMode | latitude / longitude | CITY_SETTING_KEY（city） |
| --- | --- | --- | --- |
| 默认（从未设置） | 不写入 | 不写入 | 不写入 |
| 手选城市（原有行为） | `'city'` | 不写（留空） | 城市 id，如 `beijing` |
| 一键定位 | `'gps'` | `String(lat)` / `String(lon)`，如 `39.9042` / `116.4074` | 保留原值作为「上次手选的城市」，不覆盖 |

**为什么定位后不清掉 city**：作为备份/恢复的兼容兜底——老版本 App 只读 `city`，看不到 `locationMode`；同时用户关掉定位权限后还能退回手选。清掉它反而丢了信息。

**为什么用字符串**：`settings` 表的值列本来就是字符串，不值得为两个数字改表结构；读出来 `Number()` 后校验 `Number.isFinite` 再进算法（`computeSunTimes` 本身已有这个校验，`src/lib/sun.ts:117-118`）。

### 3.3 经纬度精度

`expo-location` 返回的 `coords.latitude` / `coords.longitude` 直接用，不做城市表那种 0.01° 截断。算法是分钟级，多几位小数无害；存整数字面量反而引入不必要的舍入。

### 3.4 默认城市：上海，且只读时兜底、不写库

用户从没设置过任何位置时，按**上海**算，并在 UI 上标注「默认（上海）」。

**为什么是上海不是北京**：中国标准时间（UTC+8）的基准经线是东经 120°，上海经度 121.47° 几乎压在这条线上，北京 116.4° 偏西约 3.6°。日出日落按上海算，和钟表上的「北京时间」最吻合；按北京算整体晚约 14 分钟。实话说两者日出日落只差约 20 分钟，对「默认占位」影响有限，别把这事当精度问题纠结。

**为什么默认不写库**：写进去就分不清「用户从没选过」和「用户主动选了上海」。前者该显示「默认（上海）」并提示可改，后者显示「上海」。所以默认值只在读取时兜底，`settings` 表保持干净。这同时要改写 `src/lib/cities.test.ts:64-70` 那条「没选城市就返回 null、不能返回兜底城市」的约束：改为「未设置时由兜底逻辑返回上海；`getCity('')` 仍返回 null，兜底不污染城市表本身」。

**覆盖时机**：手选任一城市或点定位后默认值立即失效，此后不再走兜底分支。

---

## 4. 实现改动清单

下列是**将来动手时**要碰的文件和位置，目前均未修改。

| 文件 | 改动 |
| --- | --- |
| `package.json` | 加 `expo-location` 依赖（与 expo 58 匹配的版本） |
| `app.json` | `plugins` 加 `["expo-location", { "locationWhenInUsePermission": "用于计算卡片上的日出日落时间，仅在你点按时读取一次，不上传。" }]` |
| `src/lib/settingKeys.ts` | 加 `LOCATION_MODE_KEY` / `LATITUDE_KEY` / `LONGITUDE_KEY` |
| `src/lib/cities.ts` | 保留不动（手选来源仍要它）；顶部注释里补一句「GPS 来源见 settingKeys」以免后来人误以为定位不存在 |
| `app/settings.tsx` | 「所在城市」分组改名为「日出日落位置」；在当前行下加「使用当前位置」按钮；手选胶囊保留；根据 `locationMode` 显示当前生效来源 |
| `src/hooks/useSunTimes.ts` | 按 `locationMode` 分支：`'gps'` 读经纬度算，`'city'` 走原逻辑查城市表；都没设置时用默认上海。返回值加 `isDefault: boolean` 供 UI 标注「默认」 |
| `src/lib/cities.test.ts` | 改写「没选城市返回 null」那条用例：未设置时走兜底上海，同时保留 `getCity('')` 返回 null |
| `src/backup.ts` | 导出的 `allSettings` 把三个新键一并带上；导入时把它们和 `city` 一样恢复（保持现有 try/catch 容错：`src/backup.ts:341-348`） |
| `src/lib/backupFormat.ts` | 无需改格式（`settings` 本就是任意字符串键值）；把 `BackupManifest.settings` 的注释从「目前是城市」更新为「城市或定位坐标」 |

### 4.1 设置页交互细节

```
所在城市/位置
├─ 当前：北京（城市）           ← 按 locationMode 显示来源
├─ [ 使用当前位置 ]            ← 新增按钮，点按才申请权限
├─ 城市胶囊：北京 上海 …        ← 保留，选任一城市即切回 'city' 模式
└─ 说明：日出日落按这个位置算；没设置过就按上海（默认）；定位只在点按时读取一次，不上传。
```

- 点「使用当前位置」：`Location.requestForegroundPermissionsAsync()` → 拒绝则 toast「需要定位权限才能用当前位置」并停；同意后 `Location.getCurrentPositionAsync({})` → 写三个键 → 更新 state。
- 取位置失败（信号弱/超时）：toast 失败原因，保留原设置不变，别把半截坐标写进去。
- 选城市胶囊：写 `locationMode='city'` + `city=id`，**不清**经纬度两个键（留着方便下次切回定位时对比，也让老备份恢复后仍可用）。
- 「当前」行的显示：`locationMode==='gps'` 时用 `formatGpsLocation` 显示最近城市（如「上海附近（定位）」），境外/超距退回经纬度并标注「定位」；手选时显示城市名；从没设置过时显示「默认（上海）」（由 `isDefault` 决定）。
- 按钮进行中态：和现有备份按钮一致，禁用 + 文案变「定位中…」，避免连点（`app/settings.tsx` 里的 `busy` 模式可复用）。

### 4.2 `useSunTimes` 的选择逻辑（伪代码）

```ts
const mode = getSetting(LOCATION_MODE_KEY) // 'city' | 'gps' | null
let lat: number, lon: number
let isDefault = false
if (mode === 'gps') {
  const latRaw = getSetting(LATITUDE_KEY)
  const lonRaw = getSetting(LONGITUDE_KEY)
  if (!latRaw || !lonRaw) return null
  lat = Number(latRaw)
  lon = Number(lonRaw)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
} else {
  // 默认走城市；从没选过就用上海兜底
  const cityId = getSetting(CITY_SETTING_KEY)
  const city = getCity(cityId ?? '') ?? getCity('shanghai')
  if (!city) return null
  isDefault = !cityId
  lat = city.latitude
  lon = city.longitude
}
return { sunTimes: computeSunTimes(lat, lon, day), isDefault }
```

保留现在的 `useFocusEffect` + epoch 机制（`src/hooks/useSunTimes.ts:31-40`）——从设置页返回时必须重读模式，否则切了来源弧线不更新。

---

## 5. 备份兼容性（重要）

备份格式版本不变（`BACKUP_VERSION = 2`，`src/lib/backupFormat.ts:54`），`settings` 字段本来就是 `Record<string, string>`，多几个键是自然兼容的。要注意的是：

1. **导出**：`src/backup.ts:189-201` 的 `allSettings` 要显式把 `locationMode` / `latitude` / `longitude` 三个键也读出来写进去——现在代码只写了 `city`，不补就会漏。
2. **导入**：`src/backup.ts:341-348` 只恢复 `manifest.settings.city`。要改成遍历 `manifest.settings` 恢复所有键，或逐个读三个新键；保留现有的 try/catch（设置写失败不该让整次卡片恢复回滚）。
3. **老版本 App 读新备份**：老版只读 `city`，会用它算——若备份来自定位模式，老版会用「上次手选城市」算，弧线略有偏差但不会崩。这是可接受的降级（所以第 3.2 节要求定位后保留 city 值）。
4. **新版读老备份**：老备份没有 `locationMode`，新版按默认 `'city'` 分支走，和现在行为一致。

不建议为这个改动升 `BACKUP_VERSION`：升了会让老版 App 明确拒绝新备份（`src/lib/backupFormat.ts:37-40`），代价大于收益。

---

## 6. 权限与隐私说明

- **权限时机**：只在用户点「使用当前位置」时申请 `locationWhenInUse`，不在 App 启动时申请。拒绝权限不影响其他功能，手选城市照常可用。
- **权限文案**（写进 `app.json` 的 expo-location 插件配置）：明确「仅在你点按时读取一次，不上传」。
- **隐私承诺不变**：README 和设置页底部都写着「不上传任何数据」（`app/settings.tsx:316-318`）。定位数据是本地坐标，不上网，这条承诺仍成立。
- **Android 权限**：`expo run:android` / `prebuild` 后由插件自动写入 `AndroidManifest.xml` 的 `ACCESS_FINE_LOCATION`，无需手改原生文件。

---

## 7. 验证清单（将来实现后逐条跑）

1. `npx expo install expo-location` 安装版本与 Expo 58 匹配。
2. `npm run typecheck` 通过。
3. `npm test` 全绿；现有 `src/lib/sun.test.ts` / `src/lib/cities.test.ts` 不应被破坏（城市表不动）。
4. `src/hooks/useSunTimes.ts` 无法直接在 node 环境单测（它读 SQLite），新增的「模式选择」逻辑可抽成纯函数（接收 `(mode, latStr, lonStr, cityId)` 返回坐标或 null）放进 `src/lib/`，补 vitest 用例锁住：
   - `'gps'` 模式下坐标非法/缺失返回 null；
   - `'city'` 模式下未知 city id 返回 null；
   - 默认（无模式）走城市，与旧行为一致。
5. 真机手测：
   - 全新安装（无任何设置）→ 弧线按上海算，「当前」显示「默认（上海）」，`settings` 表不新增任何键；
   - 手选城市 → 卡片弧线按城市日出日落；
    - 点定位并同意 → 「当前」显示最近城市（如「上海附近（定位）」），境外退回经纬度，弧线按当前位置算；
   - 拒绝权限 → toast 提示，原设置不变；
   - 设置页改来源后返回详情页 → 弧线即时更新（验证 `useFocusEffect` epoch）；
   - 导出备份 → 确认 manifest.settings 含 `locationMode`/`latitude`/`longitude`；
   - 恢复备份 → 三个键都恢复，卡片弧线正确。
6. 默认值用例（纯函数层）：未设置时返回上海坐标且 `isDefault=true`；手选上海后 `isDefault=false`；`getCity('')` 仍返回 null。

---

## 8. 风险与后续

- **精度错觉**：GPS 给的是米级坐标，算法是分钟级，别在 UI 上显示到小数点后六位给人「很精确」的错觉，`toFixed(2)` 够。
- **室内定位**：室内 GPS 弱时坐标可能偏几公里，日出日落仍只差几十秒，不影响观感；但要在文档/提示里说清「按当前位置估算」。
- **iOS 位置精度**：`getCurrentPositionAsync` 默认精度可能返回缓存位置；如发现偏差大，可传 `Accuracy.High`，代价是更耗电（一次性取点可接受）。
- **未来若要「每张卡片记各自位置」**：那是另一个量级的设计（要存经纬度进 card 表、建表迁移、备份格式升级），不在本次范围。现在的方案是「全局一个位置」，和原来的「全局一个城市」语义对齐。
