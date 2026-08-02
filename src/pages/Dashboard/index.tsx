import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAppStore } from '@/store/appStore'
import { PageContainer } from '@/components/layout/PageContainer'
import { StatusBadge } from '@/components/StatusBadge'
import { fromNow, formatDate } from '@/utils/date'

export function Dashboard() {
  const navigate = useNavigate()
  const videos = useAppStore(state => state.data?.videos ?? [])

  const dailyFocus = useMemo(
    () => videos.find(video => video.productionState === 'daily_focus' && !['published', 'archived'].includes(video.status)),
    [videos],
  )
  const inProduction = useMemo(
    () => videos.filter(video => video.productionState === 'in_production' || video.status === 'filming' || video.status === 'editing'),
    [videos],
  )
  const reserveCount = videos.filter(video => video.productionState === 'ready_reserve' && !['published', 'archived'].includes(video.status)).length
  const candidateCount = videos.filter(video => video.productionState === 'candidate' && video.status !== 'archived').length
  const activeCount = inProduction.length + (dailyFocus ? 1 : 0)
  const nextAction = dailyFocus
    ? dailyFocus.status === 'review' ? '先完成终稿审核，再推进到拍摄。'
      : dailyFocus.status === 'scripting' ? '先把口播稿改到可以自然说出口。'
        : dailyFocus.status === 'filming' ? '完成录制并把素材推进到剪辑。'
          : dailyFocus.status === 'editing' ? '完成剪辑、发布并补录平台数据。'
            : '打开今日焦点，完成它的下一步。'
    : candidateCount > 0 ? '从候选库存采用一条，作为今日焦点。' : '等待新的内容包同步，或手动补充一个生产灵感。'

  return (
    <PageContainer title="今日制作" subtitle={formatDate(new Date().toISOString())}>
      <div style={{ maxWidth: 980 }}>
        <section style={{ padding: '18px 0 22px', borderBottom: '1px solid var(--border-subtle)' }}>
          <p style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent)', marginBottom: 8 }}>当前下一步</p>
          <h2 style={{ fontSize: 22, lineHeight: 1.35, fontWeight: 700, color: 'var(--text-primary)' }}>{nextAction}</h2>
          <p style={{ marginTop: 8, fontSize: 12, color: activeCount > 2 ? 'var(--danger)' : 'var(--text-secondary)' }}>
            制作中 {activeCount}/2 · 候选 {candidateCount} · 备拍 {reserveCount}
            {activeCount > 2 ? ' · 建议先完成或归档一条' : ''}
          </p>
        </section>

        <section style={{ padding: '22px 0', borderBottom: '1px solid var(--border-subtle)' }}>
          <p style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 12 }}>今日焦点</p>
          {dailyFocus ? (
            <button
              type="button"
              onClick={() => navigate(`/videos/${dailyFocus.id}`)}
              style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr) auto', alignItems: 'center', gap: 12, width: '100%', padding: '12px 0', border: 'none', background: 'transparent', textAlign: 'left', cursor: 'pointer' }}
            >
              <StatusBadge status={dailyFocus.status} />
              <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 15, color: 'var(--text-primary)' }}>{dailyFocus.title}</strong>
              <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>{fromNow(dailyFocus.updatedAt)}</span>
            </button>
          ) : (
            <button type="button" onClick={() => navigate('/topics')} style={{ border: 'none', background: 'transparent', color: 'var(--accent)', padding: 0, fontSize: 13, cursor: 'pointer' }}>
              打开候选库存
            </button>
          )}
        </section>

        <section style={{ padding: '22px 0' }}>
          <p style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 12 }}>正在拍摄或剪辑</p>
          {inProduction.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--text-tertiary)' }}>暂无。先把今日焦点审核到可以录制。</p>
          ) : inProduction.map(video => (
            <button
              key={video.id}
              type="button"
              onClick={() => navigate(`/videos/${video.id}`)}
              style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr) auto', alignItems: 'center', gap: 12, width: '100%', padding: '11px 0', border: 'none', borderBottom: '1px solid var(--border-subtle)', background: 'transparent', textAlign: 'left', cursor: 'pointer' }}
            >
              <StatusBadge status={video.status} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 13, color: 'var(--text-primary)' }}>{video.title}</span>
              <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>{fromNow(video.updatedAt)}</span>
            </button>
          ))}
        </section>
      </div>
    </PageContainer>
  )
}
