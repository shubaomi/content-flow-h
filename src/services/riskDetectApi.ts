import type { ContentComplianceReport } from '@/types'

export async function detectRisk(content: string): Promise<ContentComplianceReport> {
  const res = await fetch('/api/detect-risk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  })

  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.error || `请求失败 (${res.status})`)
  }

  const body = await res.json()
  if (Array.isArray(body)) {
    return {
      schemaVersion: '1.0',
      source: 'content-flow-h.legacy-risk-api',
      reviewedAt: new Date().toISOString(),
      status: body.some(item => item.level === 'critical' || item.level === 'high') ? 'blocked' : body.length > 0 ? 'manual-review' : 'passed',
      scriptHash: '',
      policy: { version: 'legacy', loadedFiles: [] },
      reviewMode: 'legacy',
      findings: body,
      platforms: {},
      labelRecommendations: [],
      finalAssetChecklist: [],
      disclaimer: '旧版检测结果，仅供人工参考。',
    }
  }
  return body
}
