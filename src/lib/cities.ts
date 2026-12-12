/**
 * 离线城市表。
 *
 * 只用于日光弧线的日出日落计算，所以只需要经纬度，不需要行政区划树。
 * **必须是静态内置数据**：产品约束是不发任何网络请求，也不加 expo-location
 * （要额外权限，而卡片记录的是「用户觉得自己在哪」，不是 GPS 定位），
 * 所以城市由用户在设置页手选，这里只负责把名字翻成坐标。
 */

export interface City {
  /** 稳定 id，存进 settings 表。用它而不是中文名，改文案时不会让老设置失效 */
  id: string
  /** 展示名 */
  name: string
  latitude: number
  longitude: number
}

/**
 * 直辖市 + 省会 + 几个常被单独提到的城市，共 31 个。
 * 经纬度取市政府所在地的常见公开值，精度到 0.01° 即可——
 * 0.01° 纬度差约 1.1km，对日出日落的影响不到 4 秒，远小于算法本身的分钟级误差。
 * 按拼音序排列，设置页直接按这个顺序展示，用户找城市不用二次排序。
 */
export const CITIES: City[] = [
  { id: 'beijing', name: '北京', latitude: 39.9042, longitude: 116.4074 },
  { id: 'changchun', name: '长春', latitude: 43.8171, longitude: 125.3235 },
  { id: 'changsha', name: '长沙', latitude: 28.2282, longitude: 112.9388 },
  { id: 'chengdu', name: '成都', latitude: 30.5728, longitude: 104.0668 },
  { id: 'chongqing', name: '重庆', latitude: 29.563, longitude: 106.5516 },
  { id: 'fuzhou', name: '福州', latitude: 26.0745, longitude: 119.2965 },
  { id: 'guangzhou', name: '广州', latitude: 23.1291, longitude: 113.2644 },
  { id: 'guiyang', name: '贵阳', latitude: 26.647, longitude: 106.6302 },
  { id: 'haikou', name: '海口', latitude: 20.0444, longitude: 110.1999 },
  { id: 'hangzhou', name: '杭州', latitude: 30.2741, longitude: 120.1551 },
  { id: 'harbin', name: '哈尔滨', latitude: 45.8038, longitude: 126.5349 },
  { id: 'hefei', name: '合肥', latitude: 31.8206, longitude: 117.2272 },
  { id: 'hohhot', name: '呼和浩特', latitude: 40.8414, longitude: 111.7519 },
  { id: 'jinan', name: '济南', latitude: 36.6512, longitude: 117.1201 },
  { id: 'kunming', name: '昆明', latitude: 25.0389, longitude: 102.7183 },
  { id: 'lanzhou', name: '兰州', latitude: 36.0611, longitude: 103.8343 },
  { id: 'lhasa', name: '拉萨', latitude: 29.652, longitude: 91.1721 },
  { id: 'nanchang', name: '南昌', latitude: 28.682, longitude: 115.8579 },
  { id: 'nanjing', name: '南京', latitude: 32.0603, longitude: 118.7969 },
  { id: 'nanning', name: '南宁', latitude: 22.817, longitude: 108.3665 },
  { id: 'shanghai', name: '上海', latitude: 31.2304, longitude: 121.4737 },
  { id: 'shenyang', name: '沈阳', latitude: 41.8057, longitude: 123.4315 },
  { id: 'shijiazhuang', name: '石家庄', latitude: 38.0428, longitude: 114.5149 },
  { id: 'taiyuan', name: '太原', latitude: 37.8706, longitude: 112.5489 },
  { id: 'tianjin', name: '天津', latitude: 39.3434, longitude: 117.3616 },
  { id: 'urumqi', name: '乌鲁木齐', latitude: 43.8256, longitude: 87.6168 },
  { id: 'wuhan', name: '武汉', latitude: 30.5928, longitude: 114.3055 },
  { id: 'xian', name: '西安', latitude: 34.3416, longitude: 108.9398 },
  { id: 'xining', name: '西宁', latitude: 36.6171, longitude: 101.7782 },
  { id: 'yinchuan', name: '银川', latitude: 38.4872, longitude: 106.2309 },
  { id: 'zhengzhou', name: '郑州', latitude: 34.7466, longitude: 113.6254 },
]

/** 按 id 查城市。查不到返回 null，调用方据此决定「整条弧线不渲染」 */
export function getCity(id: string): City | null {
  if (!id) return null
  return CITIES.find((city) => city.id === id) ?? null
}
