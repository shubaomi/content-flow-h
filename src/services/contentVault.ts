import type {
  AppData,
  ContentFlowImportPayload,
  ContentFlowStateSnapshot,
  Platform,
  ShootingFormat,
  Video,
  VideoStatus,
} from '@/types'
import { ALL_SHOOTING_FORMATS } from '@/types'

const formatSet = new Set<string>(ALL_SHOOTING_FORMATS)
const activeStatuses = new Set<VideoStatus>(['topic', 'scripting', 'review', 'filming', 'editing'])
const closedDispositionStatuses = new Set(['rejected', 'skipped', 'discarded'])

export function parseContentFlowImport(input: unknown): ContentFlowImportPayload {
  const source = readRecord(input)
  const payload = readRecord(source.contentFlowImport ?? source)
  const productionDisposition = readProductionDisposition(payload.productionDisposition ?? source.productionDisposition)
  if (productionDisposition && closedDispositionStatuses.has(productionDisposition.status)) {
    throw new Error(`稿件当前状态为 ${productionDisposition.status}，已关闭，不能进入 ContentFlow`)
  }
  const commercialIntent = readCommercialIntent(payload.commercialIntent ?? source.commercialIntent)
  const viewpointSource = readViewpointSource(payload.viewpointSource ?? source.viewpointSource)
  const topicTitle = readRequiredString(payload, 'topicTitle')
  const videoTitle = readRequiredString(payload, 'videoTitle')
  const scriptMarkdown = readRequiredString(payload, 'scriptMarkdown')
  const shootingFormats = readShootingFormats(payload.shootingFormats)

  return {
    topicTitle,
    videoTitle,
    videoDescription: readOptionalString(payload, 'videoDescription'),
    scriptMarkdown,
    thumbnailNote: readOptionalString(payload, 'thumbnailNote'),
    notes: appendViewpointSourceNote(
      appendCommercialIntentNote(readOptionalString(payload, 'notes'), commercialIntent),
      viewpointSource,
    ),
    shootingFormats,
    commercialIntent,
    packetIdentity: readPacketIdentity(payload.packetIdentity ?? source.identity ?? source.packetIdentity),
    productionDisposition,
    complianceStatus: readStringValue(payload.complianceStatus ?? source.complianceStatus) as ContentFlowImportPayload['complianceStatus'],
    complianceReview: readComplianceReview(payload.complianceReview ?? source.complianceReview),
  }
}

interface ViewpointSourceNote {
  creatorName?: string
  platform?: string
  url?: string
  originalThesis?: string
  hongrunPosition?: string
  evidenceIds: string[]
}

function readViewpointSource(value: unknown): ViewpointSourceNote | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const source = record.source && typeof record.source === 'object' && !Array.isArray(record.source)
    ? record.source as Record<string, unknown>
    : {}
  const position = record.hongrunPosition && typeof record.hongrunPosition === 'object' && !Array.isArray(record.hongrunPosition)
    ? record.hongrunPosition as Record<string, unknown>
    : {}
  const creatorName = readStringValue(source.creatorName)
  const url = readStringValue(source.url)
  if (!creatorName && !url) return undefined
  return {
    creatorName,
    platform: readStringValue(source.platform),
    url,
    originalThesis: readStringValue(record.originalThesis),
    hongrunPosition: readStringValue(position.statement),
    evidenceIds: (Array.isArray(record.evidenceClaims) ? record.evidenceClaims : [])
      .map(item => item && typeof item === 'object' && !Array.isArray(item) ? readStringValue((item as Record<string, unknown>).id) : undefined)
      .filter((item): item is string => Boolean(item))
      .slice(0, 4),
  }
}

export function buildContentFlowSnapshot(data: AppData): ContentFlowStateSnapshot {
  const generatedAt = new Date().toISOString()
  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000
  const fourteenDaysAgo = Date.now() - 14 * 24 * 60 * 60 * 1000
  const readyReserveVideos = data.videos
    .filter(video => video.productionState === 'ready_reserve' && ['topic', 'scripting', 'review'].includes(video.status))
    .filter(video => video.complianceStatus !== 'blocked' && !['failed', 'manual_decision', 'blocked'].includes(video.qualityStatus ?? ''))
    .map(toVideoEvidence)
  const activeVideos = data.videos
    .filter(video => activeStatuses.has(video.status))
    .filter(video => video.productionState === 'daily_focus' || video.productionState === 'in_production' || video.status === 'filming' || video.status === 'editing')
    .map(toVideoEvidence)
  const candidateVideos = data.videos
    .filter(video => activeStatuses.has(video.status))
    .filter(video => video.productionState === 'candidate' || (!video.productionState && video.status !== 'filming' && video.status !== 'editing'))
    .map(toVideoEvidence)

  const recentlyPublished = data.videos
    .filter(video => video.status === 'published')
    .filter(video => Date.parse(video.updatedAt) >= sevenDaysAgo)
    .map(video => ({
      ...toVideoEvidence(video),
      publishedAt: latestPublishedAt(video),
    }))
  const recentlyClosed = data.videos
    .filter(video => video.status === 'published' || video.status === 'archived')
    .filter(video => Date.parse(video.updatedAt) >= fourteenDaysAgo)
    .map(toVideoEvidence)
  const platformStatusCounts = countPlatformStatuses(data.videos)

  return {
    schemaVersion: '1.2',
    source: 'content-flow-h',
    generatedAt,
    summary: {
      readyToRecordCount: data.videos.filter(video => video.status === 'filming').length,
      scriptingCount: data.videos.filter(video => video.status === 'scripting' || video.status === 'review').length,
      editingCount: data.videos.filter(video => video.status === 'editing').length,
      publishedLast7Days: recentlyPublished.length,
      activeVideoCount: activeVideos.length,
      pendingCoverCount: activeVideos.filter(video => !video.hasCoverPortrait && !video.hasCoverLandscape).length,
      platformStatusCounts,
      candidateCount: candidateVideos.length,
      readyReserveCount: readyReserveVideos.length,
      dailyFocusCount: activeVideos.filter(video => video.productionState === 'daily_focus').length,
      inProductionCount: activeVideos.filter(video => video.status === 'filming' || video.status === 'editing').length,
    },
    activeVideos,
    readyReserveVideos,
    candidateVideos,
    stuckItems: activeVideos.filter(video => video.status === 'topic' || video.status === 'scripting'),
    recentlyPublished,
    recentlyClosed,
  }
}

function toVideoEvidence(video: Video) {
  return {
    id: video.id,
    title: video.title,
    status: video.status,
    topicId: video.topicId,
    scriptId: video.scriptId,
    importMarker: extractImportMarker(video.notes),
    importDate: extractImportDate(video.notes),
    nextAction: nextActionForStatus(video.status),
    shootingFormats: video.shootingFormats ?? [],
    platforms: uniquePlatforms(video),
    platformStatuses: video.platforms.map(item => ({
      platform: item.platform,
      status: item.status ?? 'published',
      publishedAt: item.publishedAt,
      url: item.url,
      skipReason: item.skipReason,
      violationReason: item.violation?.reason,
    })),
    thumbnailNote: video.thumbnailNote ?? '',
    hasCoverPortrait: Boolean(video.coverPortrait),
    hasCoverLandscape: Boolean(video.coverLandscape),
    notesSummary: summarizeNotes(video.notes),
    statusHistory: video.statusHistory.slice(-6),
    createdAt: video.createdAt,
    updatedAt: video.updatedAt,
    productionState: video.status === 'filming' || video.status === 'editing' ? 'in_production' : video.productionState,
    qualityStatus: video.qualityStatus,
    packetId: video.packetId,
    packetVersion: video.packetVersion,
    packetContentHash: video.packetContentHash,
    editorialStatus: video.editorialStatus,
    editorialScore: video.editorialScore,
    complianceStatus: video.complianceStatus,
  }
}

function readComplianceReview(value: unknown): ContentFlowImportPayload['complianceReview'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const report = value as NonNullable<ContentFlowImportPayload['complianceReview']>
  return report.status ? report : undefined
}

function readPacketIdentity(value: unknown): ContentFlowImportPayload['packetIdentity'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const packetId = readStringValue(record.packetId)
  const packetVersion = Number(record.packetVersion ?? record.version)
  if (!packetId || !Number.isInteger(packetVersion) || packetVersion < 1) return undefined
  return {
    packetId,
    packetVersion,
    contentHash: readStringValue(record.contentHash),
  }
}

function readProductionDisposition(value: unknown): ContentFlowImportPayload['productionDisposition'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const status = readStringValue(record.status)
  if (!status) throw new Error('productionDisposition 缺少 status')
  return {
    status: status as NonNullable<ContentFlowImportPayload['productionDisposition']>['status'],
    productionLayer: readStringValue(record.productionLayer) as NonNullable<ContentFlowImportPayload['productionDisposition']>['productionLayer'],
    reason: readStringValue(record.reason),
    decidedBy: readStringValue(record.decidedBy),
    decidedAt: readStringValue(record.decidedAt),
  }
}

function countPlatformStatuses(videos: Video[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const video of videos) {
    for (const item of video.platforms) {
      const key = `${item.platform}:${item.status ?? 'published'}`
      counts[key] = (counts[key] ?? 0) + 1
    }
  }
  return counts
}

function extractImportMarker(notes?: string): string {
  return String(notes || '').match(/vault-import:[^\s]+/u)?.[0] ?? ''
}

function extractImportDate(notes?: string): string {
  return String(notes || '').match(/vault-import:contentflow-import\/(\d{4}-\d{2}-\d{2})\.json/u)?.[1] ?? ''
}

function summarizeNotes(notes?: string): string {
  return String(notes || '')
    .split(/\n+/u)
    .map(line => line.trim())
    .filter(Boolean)
    .filter(line => !line.startsWith('Source: vault-import:'))
    .slice(0, 6)
    .join('\n')
    .slice(0, 800)
}

function readRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('导入内容必须是 JSON 对象')
  }
  return value as Record<string, unknown>
}

function readRequiredString(record: Record<string, unknown>, key: string): string {
  const value = record[key]
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`缺少必填字段：${key}`)
  }
  return value.trim()
}

function readOptionalString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function readCommercialIntent(value: unknown): ContentFlowImportPayload['commercialIntent'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const intent = {
    stage: readStringValue(record.stage),
    targetAudience: readStringValue(record.targetAudience),
    audiencePain: readStringValue(record.audiencePain),
    businessHypothesis: readStringValue(record.businessHypothesis),
    cta: readStringValue(record.cta),
    relatedOffer: readStringValue(record.relatedOffer),
  }
  return Object.values(intent).some(Boolean) ? intent : undefined
}

function readStringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function appendCommercialIntentNote(notes: string | undefined, intent: ContentFlowImportPayload['commercialIntent']): string | undefined {
  const text = String(notes || '').trim()
  if (!intent || text.includes('商业意图:')) return text || undefined
  const block = [
    '商业意图:',
    intent.stage ? `- 阶段: ${intent.stage}` : '',
    intent.targetAudience ? `- 目标人群: ${intent.targetAudience}` : '',
    intent.audiencePain ? `- 痛点: ${intent.audiencePain}` : '',
    intent.businessHypothesis ? `- 假设: ${intent.businessHypothesis}` : '',
    intent.cta ? `- CTA: ${intent.cta}` : '',
    intent.relatedOffer ? `- 关联产品/服务: ${intent.relatedOffer}` : '',
  ].filter(Boolean).join('\n')
  return [text, block].filter(Boolean).join('\n\n')
}

function appendViewpointSourceNote(notes: string | undefined, viewpoint: ViewpointSourceNote | undefined): string | undefined {
  const text = String(notes || '').trim()
  if (!viewpoint || text.includes('创作者观点来源:')) return text || undefined
  const block = [
    '创作者观点来源:',
    viewpoint.creatorName ? `- 创作者: ${viewpoint.creatorName}` : '',
    viewpoint.platform ? `- 平台: ${viewpoint.platform}` : '',
    viewpoint.url ? `- 原链接: ${viewpoint.url}` : '',
    viewpoint.originalThesis ? `- 原观点: ${viewpoint.originalThesis}` : '',
    viewpoint.hongrunPosition ? `- 洪润回应: ${viewpoint.hongrunPosition}` : '',
    viewpoint.evidenceIds.length > 0 ? `- 证据 ID: ${viewpoint.evidenceIds.join(', ')}` : '',
    '- 使用边界: 必须署名；不得复制原文结构、模仿原作者语气或冒用原作者经历。',
  ].filter(Boolean).join('\n')
  return [text, block].filter(Boolean).join('\n\n')
}

function readShootingFormats(value: unknown): ShootingFormat[] {
  if (value === undefined) return ['talking']
  if (!Array.isArray(value)) throw new Error('shootingFormats 必须是数组')
  const formats = value.map(item => {
    if (typeof item !== 'string' || !formatSet.has(item)) {
      throw new Error(`不支持的拍摄格式：${String(item)}`)
    }
    return item as ShootingFormat
  })
  return formats.length > 0 ? formats : ['talking']
}

function nextActionForStatus(status: VideoStatus): string {
  switch (status) {
    case 'topic':
      return '确认选题角度'
    case 'scripting':
      return '完善口播稿'
    case 'review':
      return '检查口播稿和拍摄提示'
    case 'filming':
      return '今天录制'
    case 'editing':
      return '剪辑并准备发布'
    case 'published':
      return '记录数据和复盘'
    case 'archived':
      return '已归档'
  }
}

function uniquePlatforms(video: Video): Platform[] {
  return [...new Set(video.platforms.map(item => item.platform))]
}

function latestPublishedAt(video: Video): string | undefined {
  return video.platforms
    .map(item => item.publishedAt)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1)
}

