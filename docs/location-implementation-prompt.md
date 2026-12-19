# 实现提示词：「一键定位 + 手选兜底」日出日落改造（subagent 协作版）

> 用途：把本文第一、二部分的提示词分别复制给 lead agent 和各个 subagent 执行。
> 前置：设计文档 `docs/location-sunrise-design.md` 已定稿，本提示词只负责落地，不改设计。
> 当前状态：**仅提示词，未执行、未改代码**。

---

## 协作拓扑（先看清谁改什么）

**铁律：文件所有权唯一。一个文件只能由一个 agent 写，任何 agent 不得碰别人的文件。** 这是并行不冲突的唯一保证。

| 阶段 | 执行者 | 独占文件 | 说明 |
| --- | --- | --- | --- |
| 阶段 0 | lead 本人 | `src/lib/settingKeys.ts` | 共享契约，必须先做完并冻结，再派活 |
| 阶段 1 | Subagent A | `app/settings.tsx` | 设置页 UI |
| 阶段 1 | Subagent B | `src/hooks/useSunTimes.ts`、新建 `src/lib/location.ts`、`src/lib/location.test.ts`、`src/lib/cities.test.ts` | 计算逻辑 + 纯函数 + 测试 |
| 阶段 1 | Subagent C | `src/backup.ts`、`src/lib/backupFormat.ts` | 备份兼容 |
| 阶段 1 | Subagent D | `package.json`、`app.json`、`package-lock.json` | 依赖与权限配置 |
| 阶段 2 | lead 本人 | 无（只 review + 跑验证） | 集成、typecheck、test、核对清单 |

**依赖顺序**：阶段 0 → 阶段 1（A/B/C/D 并行，互不依赖）→ 阶段 2。
B/C 依赖阶段 0 冻结的常量名，但在 prompt 里已写死常量名，所以他们不必等 A 或 D。

---

## 第一部分：给 lead 的总控提示词（整段复制）

````text
你是本项目（D:\sc，Expo/React Native 离线照片卡片 App）的 lead agent。请实现「一键定位 + 手选兜底」的日出日落位置改造。

第一步：完整阅读 docs/location-sunrise-design.md，严格遵守它。文档第 2 节"不做什么"是硬边界：不删 31 个城市、不联网、不反查城市名、不升备份格式版本。第 3.4 节的默认上海"只读兜底、不写库"是关键约束，不得打折。

第二步：你自己独占完成阶段 0，不要派给 subagent——
编辑 src/lib/settingKeys.ts，在现有 CITY_SETTING_KEY 之后加入三个常量，拼写必须与下面完全一致（所有 subagent 都按这个名字写代码）：
  export const LOCATION_MODE_KEY = 'locationMode'   // 'city' | 'gps'
  export const LATITUDE_KEY = 'latitude'
  export const LONGITUDE_KEY = 'longitude'
写完后把这个文件当作冻结契约，阶段 1 期间任何人不得再改它。

第三步：用 subagent 工具并行派出 4 个任务（A/B/C/D），把下面"第二部分"对应的子提示词原文交给各自 agent。每个 subagent 的 prompt 必须自包含（它们看不到本对话），所以照抄原文、不要省略。明确告诉每个 subagent：只改自己独占的文件，发现需要改别的文件时停下来报告，不要动手。

第四步：等全部 subagent 完成后，由你集成并 review 最终 diff，重点核对：
  - 没有 agent 越权改了别人的文件；
  - 四处对 settingKeys 的引用拼写一致；
  - 默认值只在读取时兜底，settings 表没有被写入默认城市；
  - 备份导出/导入覆盖了三个新键，且格式版本仍是 2。

第五步：按设计文档第 7 节验证清单逐条执行并给出证据——跑 npm run typecheck、npm test，贴出关键输出（退出码、通过数）。不要只说"看起来对"。

第六步：如实报告哪些验证做了、哪些（如真机 GPS 手测）做不了，不要含糊收尾。

严格按请求范围行动：做完就停，不顺手优化、重构、补无关测试。
````

---

## 第二部分：四个 subagent 的子提示词（分别整段复制）

### Subagent A — 设置页 UI

````text
任务：只修改 D:\sc\app\settings.tsx，实现位置来源的设置 UI。不要碰任何其他文件。

先读 docs/location-sunrise-design.md 的第 3、4.1、6 节。你的文件所有权仅限 app/settings.tsx；若发现必须改别的文件（例如需要新常量），停下来在返回值里报告，不要自己动手。

共享常量（已由 lead 在 src/lib/settingKeys.ts 中定义并冻结，直接 import 使用，拼写必须一致）：
  LOCATION_MODE_KEY = 'locationMode'  // 'city' | 'gps'
  LATITUDE_KEY = 'latitude'
  LONGITUDE_KEY = 'longitude'
  CITY_SETTING_KEY = 'city'           // 原有

要做的事：
1. 把「所在城市」分组标题改为「日出日落位置」，保留原来的 31 个城市胶囊（不从 CITIES 删除任何项）。
2. 在「当前」行下方加一个「使用当前位置」按钮：点按时才调用 expo-location 的 requestForegroundPermissionsAsync()，拒绝则 showToast 提示并停；同意后 getCurrentPositionAsync({}) 取经纬度，写 locationMode='gps' + latitude/longitude（String 化）三个键，保留原 city 值不覆盖。取位置失败时 toast 原因，不写任何半截坐标。
3. 「当前」行显示：gps 模式显示经纬度（toFixed(2)）并标注「定位」；手选模式显示城市名；从未设置过（由 useSunTimes 返回的 isDefault 判定）显示「默认（上海）」。
4. 点任一城市胶囊：写 city=id 且 locationMode='city'，不清经纬度两个键。
5. 按钮进行中态复用页面已有的 busy 模式：禁用 + 文案「定位中…」，防止连点。
6. 更新分组说明文案，点明"没设置过就按上海（默认）；定位只在点按时读取一次，不上传"。

约束：不联网、不反查城市名、不在 App 启动时申请权限。保持页面现有的中文文案风格、StyleSheet 结构和无障碍属性风格。

完成后报告：改了哪些行、是否发现越权需求、有无 typecheck 层面的疑虑。（不要自己跑全局 typecheck，那是 lead 的活。）
````

### Subagent B — 计算逻辑与纯函数测试

````text
任务：只修改 D:\sc\src\hooks\useSunTimes.ts 和 D:\sc\src\lib\cities.test.ts，并新建 D:\sc\src\lib\location.ts 与 D:\sc\src\lib\location.test.ts。不要碰任何其他文件。

先读 docs/location-sunrise-design.md 的第 3.2、3.4、4.2 节，以及现有 src/hooks/useSunTimes.ts、src/lib/sun.ts、src/lib/cities.test.ts。你的文件所有权仅限上述四个文件；需要改别的文件就停下来报告，不要动手。

共享常量（lead 已冻结在 src/lib/settingKeys.ts，直接 import，拼写一致）：
  LOCATION_MODE_KEY='locationMode'  LATITUDE_KEY='latitude'  LONGITUDE_KEY='longitude'  CITY_SETTING_KEY='city'

要做的事：
1. 新建 src/lib/location.ts：导出一个纯函数 resolveLocation(mode: string | null, latRaw: string | null, lonRaw: string | null, cityId: string | null): { latitude: number; longitude: number; isDefault: boolean } | null。逻辑：mode==='gps' 时读两个字符串转 Number，非法/缺失返回 null；否则按 cityId 查 getCity，查不到时用 getCity('shanghai') 兜底并置 isDefault=true，手选则 isDefault=false。注意：这个函数必须在 node 环境可跑（零 expo/react-native 依赖），getCity 来自 ./cities。
2. 改 src/hooks/useSunTimes.ts：用 resolveLocation 替换现在直接读 CITY_SETTING_KEY 的逻辑，computeSunTimes 保持调用不变。SunTimesState 增加 isDefault: boolean 字段供 UI 标注「默认」。保留现有 useFocusEffect + focusEpoch 机制（从设置页返回必须重算）。注意 mode 为 null 也要走兜底，不能返回 null。
3. 改 src/lib/cities.test.ts：把"没选城市返回 null、不能返回兜底城市"那条旧约束（约 64-70 行）改写为——未设置时由 resolveLocation 返回上海且 isDefault=true；getCity('') 与 getCity('北京') 仍返回 null，兜底不污染城市表本身。其余用例保持。
4. 新建 src/lib/location.test.ts：至少覆盖：gps 模式合法坐标、gps 坐标非法/缺失返回 null、手选城市 isDefault=false、无设置走上海 isDefault=true、未知 city id 走上海兜底。

约束：src/lib/sun.ts 与 CITIES 城市表不要改。纯函数零运行时依赖，能在 vitest 的 node 环境直接跑。

完成后报告：四个文件各改了什么、是否越权、纯函数签名。（不要跑全局 typecheck/test，那是 lead 的活。）
````

### Subagent C — 备份兼容

````text
任务：只修改 D:\sc\src\backup.ts 和 D:\sc\src\lib\backupFormat.ts。不要碰任何其他文件。

先读 docs/location-sunrise-design.md 第 5 节，以及现有 src/backup.ts 的 189-201、341-348 行和 src/lib/backupFormat.ts 的 90-101 行。你的文件所有权仅限这两个文件；需要改别的文件就停下来报告，不要动手。

共享常量（lead 已冻结在 src/lib/settingKeys.ts，直接 import，拼写一致）：
  CITY_SETTING_KEY='city'  LOCATION_MODE_KEY='locationMode'  LATITUDE_KEY='latitude'  LONGITUDE_KEY='longitude'

要做的事：
1. src/backup.ts 导出侧（约 189-201 行）：现在 allSettings 只写了 city，要把 locationMode / latitude / longitude 三个键也用 getSetting 读出来写进 allSettings（值为 null 则不写）。
2. src/backup.ts 导入侧（约 341-348 行）：现在只恢复 manifest.settings.city，要改成把 manifest.settings 里所有键都恢复（遍历写回 setSetting），或至少逐个恢复三个新键。保留现有 try/catch——单个设置写失败不能让整次卡片恢复回滚。
3. src/lib/backupFormat.ts：不要改 BACKUP_VERSION（保持 2）、不要改二进制格式。只把 BackupManifest.settings 的注释从"目前是城市"更新为"城市或定位坐标（locationMode/latitude/longitude）"。

硬约束：备份格式版本不升（升了老版 App 会拒绝新备份）。老备份没有新键时按默认 city 模式走，兼容分支必须保留。

完成后报告：两处改动的行号、是否越权、导入侧的容错是否保留。（不要跑全局验证，那是 lead 的活。）
````

### Subagent D — 依赖与权限配置

````text
任务：只修改 D:\sc\package.json、D:\sc\app.json、D:\sc\package-lock.json。不要碰任何其他文件。

先读 docs/location-sunrise-design.md 第 4 节表格和第 6 节。你的文件所有权仅限上述三个文件；需要改别的文件就停下来报告，不要动手。

要做的事：
1. 在项目根目录运行 npx expo install expo-location，让 CLI 自动选择与当前 Expo 58 匹配的版本并更新 package.json / package-lock.json。不要手写版本号猜版本。
2. app.json 的 expo.plugins 数组里加入：
     ["expo-location", { "locationWhenInUsePermission": "用于计算卡片上的日出日落时间，仅在你点按时读取一次，不上传。" }]
   保持现有插件配置不动，只追加这一项。
3. 不要手改 android/ 下的原生文件（AndroidManifest.xml 等），prebuild/run 时由插件生成。

约束：不联网下载与 expo-location 无关的东西；不修改 README；不修改版本号（version 仍是 1.2.2）。

完成后报告：安装到的 expo-location 版本、app.json 追加的插件行、是否越权。（不要跑全局验证，那是 lead 的活。）
````

---

## 第三部分：lead 集成后的验收口径（第 4 步用）

- **文件所有权**：`git diff --name-only` 里只能出现设计文档第 4 节表格列出的文件；出现计划外文件就是有 agent 越权，必须回退。
- **常量一致性**：全项目搜 `latitude` / `locationMode`，确认与 settingKeys 拼写完全一致，无硬编码字符串散落。
- **默认值无痕**：全新安装路径下 `settings` 表不新增键；`getCity('')` 仍返回 null。
- **备份自洽**：导出 manifest.settings 含三个新键；`BACKUP_VERSION === 2` 未变。
- **验证证据**：`npm run typecheck` 与 `npm test` 的退出码和关键输出，贴原文，不许用"应该没问题"代替。

---

> 这份提示词的价值不在"让 AI 多干活"，而在**把并行的边界提前切干净**——谁写哪个文件一开始就定死，协作才不会变成互相覆盖的返工。
