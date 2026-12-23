import type { Video } from '@/types'

export function isInProduction(video: Video) {
  return video.productionState !== 'closed' && !['published', 'archived'].includes(video.status)
    && (['filming', 'editing'].includes(video.status) || ['daily_focus', 'in_production'].includes(video.productionState ?? ''))
}

export function productionQueues(videos: Video[]) {
  const open = [...new Map(videos.map(video => [video.id, video])).values()]
    .filter(video => video.productionState !== 'closed' && !['published', 'archived'].includes(video.status))
  return {
    open,
    active: open.filter(isInProduction),
    candidates: open.filter(video => !isInProduction(video) && video.productionState === 'candidate'),
    reserves: open.filter(video => !isInProduction(video) && video.productionState === 'ready_reserve'
      && video.complianceStatus !== 'blocked' && !['failed', 'manual_decision', 'blocked'].includes(video.qualityStatus ?? '')),
  }
}

export function pendingCover(video: Video) {
  if (!isInProduction(video) || !['filming', 'editing'].includes(video.status) || video.complianceStatus === 'blocked'
    || ['blocked', 'failed', 'manual_decision', 'rejected', 'skipped', 'discarded'].includes(video.qualityStatus ?? '')) return false
  const portrait = video.shootingFormats?.includes('portrait')
  const landscape = video.shootingFormats?.includes('landscape')
  return portrait || landscape ? Boolean((portrait && !video.coverPortrait) || (landscape && !video.coverLandscape))
    : !video.coverPortrait && !video.coverLandscape
}
