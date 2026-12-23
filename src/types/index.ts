export type Platform = 'douyin' | 'xiaohongshu' | 'shipinhao'

export type VideoStatus =
  | 'topic'
  | 'scripting'
  | 'review'
  | 'filming'
  | 'editing'
  | 'published'
  | 'archived'

export type ContentProductionState =
  | 'candidate'
  | 'ready_reserve'
  | 'daily_focus'
  | 'in_production'
  | 'closed'

export type PacketDispositionStatus =
  | 'auto_ready'
  | 'manual_decision'
  | 'failed'
  | 'user_promoted'
  | 'rejected'
  | 'skipped'
  | 'discarded'

export type TopicStatus = 'inspiration' | 'adopted' | 'in_progress' | 'done'

export type PlatformPublishStatus = 'published' | 'violated' | 'skipped'

export interface ViolationInfo {
  reason: string
  reportedAt: string
}

export interface Tag {
  id: string
  name: string
  color: string
  createdAt: string
}

export interface ChecklistItem {
  id: string
  text: string
  createdAt: string
}

export interface PlatformPublish {
  platform: Platform
  status: PlatformPublishStatus
  publishedAt?: string
  url?: string
  platformVideoId?: string
  violation?: ViolationInfo
  skipReason?: string
  promotionCost?: number
}

export type ShootingFormat =
  | 'landscape'
  | 'portrait'
  | 'talking'
  | 'demo'
  | 'talking_demo'

export const SHOOTING_FORMAT_LABELS: Record<ShootingFormat, string> = {
  landscape:    '横屏',
  portrait:     '竖屏',
  talking:      '口播',
  demo:         '演示',
  talking_demo: '口播+演示',
}

export const ALL_SHOOTING_FORMATS: ShootingFormat[] = [
  'landscape', 'portrait', 'talking', 'demo', 'talking_demo',
]

export interface StatusHistoryEntry {
  status: VideoStatus
  changedAt: string
}

export interface Video {
  id: string
  title: string
  status: VideoStatus
  tagIds: string[]
  shootingFormats?: ShootingFormat[]
  scriptId?: string
  topicId?: string
  statusHistory: StatusHistoryEntry[]
  platforms: PlatformPublish[]
  thumbnailNote?: string
  duration?: number
  description?: string
  createdAt: string
  updatedAt: string
  notes?: string
  productionState?: ContentProductionState
  qualityStatus?: PacketDispositionStatus
  packetId?: string
  packetVersion?: number
  packetContentHash?: string
  importedScriptHash?: string
  editorialStatus?: string
  editorialScore?: number
  complianceStatus?: ComplianceStatus
  complianceReport?: ContentComplianceReport
  coverPortrait?: string  // 竖屏封面文件扩展名（有值表示封面存在）
  coverLandscape?: string // 横屏封面文件扩展名（有值表示封面存在）
}

export interface VideoRelation {
  id: string
  fromVideoId: string
  toVideoId: string
  note?: string
  createdAt: string
  updatedAt: string
}

export interface Topic {
  id: string
  title: string
  description?: string
  status: TopicStatus
  tagIds: string[]
  inspiration?: string
  linkedVideoId?: string
  abandonedAt?: string
  createdAt: string
  updatedAt: string
}

export interface Script {
  approvedVoiceEdit?: { original: string; text: string; approvedAt: string; publicSafe: true } | null
  id: string
  videoId?: string
  topicId?: string
  title: string
  wordCount: number
  estimatedDuration: number
  tagIds: string[]
  version: number
  createdAt: string
  updatedAt: string
}

export interface ContentFlowImportPayload {
  topicTitle: string
  videoTitle: string
  videoDescription?: string
  scriptMarkdown: string
  thumbnailNote?: string
  notes?: string
  shootingFormats: ShootingFormat[]
  packetIdentity?: {
    packetId: string
    packetVersion: number
    contentHash?: string
  }
  productionDisposition?: {
    status: PacketDispositionStatus
    productionLayer?: ContentProductionState
    reason?: string
    decidedBy?: string
    decidedAt?: string
  }
  commercialIntent?: {
    stage?: string
    targetAudience?: string
    audiencePain?: string
    businessHypothesis?: string
    cta?: string
    relatedOffer?: string
  }
  complianceStatus?: ComplianceStatus
  complianceReview?: ContentComplianceReport
}

export interface ContentFlowStateSnapshot {
  schemaVersion: '1.0' | '1.1' | '1.2'
  source: 'content-flow-h'
  generatedAt: string
  summary: {
    readyToRecordCount: number
    scriptingCount: number
    editingCount: number
    publishedLast7Days: number
    activeVideoCount?: number
    pendingCoverCount?: number
    platformStatusCounts?: Record<string, number>
    candidateCount?: number
    readyReserveCount?: number
    dailyFocusCount?: number
    inProductionCount?: number
    recordedThisWeek?: number
    publishedThisWeek?: number
    averageAdoptToPublishHours?: number | null
    effectiveFeedbackCount?: number
  }
  activeVideos: Array<{
    id: string
    title: string
    status: VideoStatus
    topicId?: string
    scriptId?: string
    importMarker?: string
    importHash?: string
    importDate?: string
    nextAction: string
    shootingFormats: ShootingFormat[]
    platforms: Platform[]
    platformStatuses?: Array<{
      platform: Platform
      status: PlatformPublishStatus
      publishedAt?: string
      url?: string
      skipReason?: string
      violationReason?: string
    }>
    thumbnailNote?: string
    hasCoverPortrait?: boolean
    hasCoverLandscape?: boolean
    notesSummary?: string
    statusHistory?: StatusHistoryEntry[]
    createdAt?: string
    updatedAt: string
    productionState?: ContentProductionState
    qualityStatus?: PacketDispositionStatus
    packetId?: string
    packetVersion?: number
    packetContentHash?: string
    editorialStatus?: string
    editorialScore?: number
    complianceStatus?: ComplianceStatus
  }>
  candidateVideos?: ContentFlowStateSnapshot['activeVideos']
  readyReserveVideos?: ContentFlowStateSnapshot['activeVideos']
  stuckItems: Array<{
    id: string
    title: string
    status: VideoStatus
    nextAction: string
    updatedAt: string
  }>
  recentlyPublished: Array<{
    id: string
    title: string
    publishedAt?: string
    platforms: Platform[]
    updatedAt: string
  }>
  recentlyClosed?: Array<{
    id: string
    title: string
    status: VideoStatus
    importMarker?: string
    importHash?: string
    importDate?: string
    platforms: Platform[]
    platformStatuses?: Array<{
      platform: Platform
      status: PlatformPublishStatus
      publishedAt?: string
      url?: string
      skipReason?: string
      violationReason?: string
    }>
    updatedAt: string
  }>
}

export interface VideoMetrics {
  id: string
  videoId: string
  platform: Platform
  recordedAt: string
  dataDate: string
  plays: number
  likes: number
  comments: number
  shares: number
  saves?: number
  follows?: number
  completionRate?: number
  evidenceStatus?: 'observed' | 'insufficient-evidence'
  provenance?: {
    sourceType?: string
    sourceFile?: string
    importedAt?: string
    confidence?: string
  }
}

export interface AppSettings {
  theme: 'dark' | 'light'
  defaultPlatforms: Platform[]
  violationReasons: string[]
  skipReasons: string[]
}

// 抖音作品原始数据（直接从抖音后台导出）
export interface DouyinRawRecord {
  id: string
  title: string          // 作品名称
  publishedAt: string    // 发布时间
  genre: string          // 体裁
  status: string         // 审核状态
  plays: number          // 播放量
  completionRate: number // 完播率
  fiveSecRate: number    // 5s完播率
  coverCtr: string       // 封面点击率（可能为 '-'）
  twoSecBounceRate: number // 2s跳出率
  avgPlayDuration: number  // 平均播放时长（秒）
  likes: number          // 点赞量
  shares: number         // 分享量
  comments: number       // 评论量
  saves: number          // 收藏量
  profileVisits: number  // 主页访问量
  followerGain: number   // 粉丝增量
  createdAt: string
}

// 小红书笔记原始数据（直接从小红书后台导出）
export interface XiaohongshuRawRecord {
  id: string
  title: string           // 笔记标题
  publishedAt: string     // 首次发布时间
  genre: string           // 体裁
  impressions: number     // 曝光
  views: number           // 观看量
  coverCtr: number        // 封面点击率（如 0.068）
  likes: number           // 点赞
  comments: number        // 评论
  saves: number           // 收藏
  follows: number         // 涨粉
  shares: number          // 分享
  avgWatchDuration: number // 人均观看时长（秒）
  danmaku: number         // 弹幕
  createdAt: string
}

// 视频号动态原始数据（直接从视频号后台导出）
export interface ShipinhaoRawRecord {
  id: string
  description: string    // 视频描述
  videoId: string        // 视频ID
  publishedAt: string    // 发布时间
  completionRate: number // 完播率
  avgPlayDuration: string // 平均播放时长（含单位，如 "24.67秒"）
  plays: number          // 播放量
  recommendations: number // 推荐
  likes: number          // 喜欢
  comments: number       // 评论量
  shares: number         // 分享量
  follows: number        // 关注量
  forwardChat: number    // 转发聊天和朋友圈
  setRingtone: number    // 设为铃声
  setStatus: number      // 设为状态
  setMomentCover: number // 设为朋友圈封面
  createdAt: string
}

export type TransitionKey =
  | 'topic→scripting'
  | 'scripting→review'
  | 'review→filming'
  | 'filming→editing'

export interface AppData {
  version: string
  tags: Tag[]
  checklistItems: ChecklistItem[]
  transitionChecklists: Record<TransitionKey, ChecklistItem[]>
  videos: Video[]
  videoRelations: VideoRelation[]
  topics: Topic[]
  metrics: VideoMetrics[]
  scripts: Script[]
  settings: AppSettings
  douyinRecords: DouyinRawRecord[]
  shipinhaoRecords: ShipinhaoRawRecord[]
  xiaohongshuRecords: XiaohongshuRawRecord[]
}

export const VIDEO_STATUS_LABELS: Record<VideoStatus, string> = {
  topic: '待启动',
  scripting: '写稿中',
  review: '待审核',
  filming: '拍摄中',
  editing: '剪辑中',
  published: '已发布',
  archived: '已归档',
}

export const VIDEO_STATUS_ORDER: VideoStatus[] = [
  'topic', 'scripting', 'review', 'filming', 'editing', 'published', 'archived',
]

export const TOPIC_STATUS_LABELS: Record<TopicStatus, string> = {
  inspiration: '灵感',
  adopted: '已采纳',
  in_progress: '制作中',
  done: '已完成',
}

export const PLATFORM_LABELS: Record<Platform, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  shipinhao: '视频号',
}

export const ALL_PLATFORMS: Platform[] = ['douyin', 'xiaohongshu', 'shipinhao']

export const PLATFORM_STATUS_LABELS: Record<PlatformPublishStatus, string> = {
  published: '已发布',
  violated: '已违规',
  skipped: '已跳过',
}

export const PLATFORM_STATUS_COLORS: Record<PlatformPublishStatus, string> = {
  published: '#10B981',
  violated: '#EF4444',
  skipped: '#9CA3AF',
}

// ══════════════════════════════════════════════
// Content Risk Detection
// ══════════════════════════════════════════════

export type RiskLevel = 'critical' | 'high' | 'medium' | 'low'
export type ComplianceStatus = 'passed' | 'manual-review' | 'blocked' | 'skipped' | 'stale'

/** AI 返回的原始风险发现（不含位置信息） */
export interface RawRiskFinding {
  ruleId?: string
  rule: string
  level: RiskLevel
  platforms?: string[]
  evidence: string
  message: string
  suggestion: string
  source?: string
}

export interface ContentComplianceReport {
  schemaVersion: '1.0'
  source: string
  date?: string
  reviewedAt: string
  status: ComplianceStatus
  scriptHash: string
  policy: {
    version: string
    effectiveDate?: string
    loadedFiles?: string[]
    sources?: Array<{ name?: string; url?: string; publisher?: string }>
  }
  reviewMode: string
  aiReviewStatus?: string
  aiReviewNote?: string
  findings: RawRiskFinding[]
  platforms: Record<string, {
    status: 'passed' | 'manual-review' | 'blocked'
    highestLevel?: RiskLevel | ''
    findingCount: number
    blockingFindingCount: number
  }>
  labelRecommendations: Array<{ label: string; reason: string; decision?: string; source?: string }>
  finalAssetChecklist: string[]
  disclaimer: string
}

export function canEnterFilming(video: Video): boolean {
  return video.complianceStatus === 'passed' || video.complianceStatus === 'manual-review'
}

export function complianceGateMessage(video: Video): string {
  if (video.complianceStatus === 'blocked') return '平台合规检测存在严重或高风险，请先修改逐字稿并重新检测。'
  if (video.complianceStatus === 'stale') return '逐字稿已修改，原合规结果已过期，请在逐字稿页面重新检测。'
  return '这条稿件还没有有效的平台合规报告，请先在逐字稿页面完成检测。'
}

/** 前端使用的风险发现（含位置信息和 ID） */
export interface RiskFinding extends RawRiskFinding {
  id: string
  start: number    // 在全文中的字符偏移
  end: number
}

export const RISK_LEVEL_LABELS: Record<RiskLevel, string> = {
  critical: '严重',
  high: '高',
  medium: '中',
  low: '低',
}

export const RISK_LEVEL_COLORS: Record<RiskLevel, string> = {
  critical: '#EF4444',
  high: '#F97316',
  medium: '#EAB308',
  low: '#3B82F6',
}

export const RISK_LEVEL_ORDER: Record<RiskLevel, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
}
