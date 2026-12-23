import assert from 'node:assert/strict'
import { useAppStore } from '../src/store/appStore'
import { buildContentFlowSnapshot } from '../src/services/contentVault'
import { defaultAppData } from '../src/services/defaultData'
import type { Video } from '../src/types'

function video(id: string, status: Video['status'], productionState: Video['productionState']): Video {
  return { id, title: id, status, productionState, statusHistory: [], tagIds: [], platforms: [],
    updatedAt: '2026-06-30T09:00:00Z', createdAt: '2026-06-30T09:00:00Z' }
}

const focus = video('focus', 'review', 'daily_focus')
const filming = { ...video('shoot', 'filming', 'candidate'), coverPortrait: 'jpg', shootingFormats: ['landscape'] as Video['shootingFormats'] }
const reserve = video('reserve', 'review', 'ready_reserve')
const candidate = video('candidate', 'topic', 'candidate')
const data = { ...defaultAppData(), videos: [focus, filming, reserve, candidate, video('old', 'published', 'in_production')] }
const before = structuredClone(data)
const result = buildContentFlowSnapshot({ ...data, videos: [...data.videos, filming] })
assert.deepEqual(result.activeVideos.map(v => v.id), ['focus', 'shoot'])
assert.equal(result.summary.inProductionCount, 2)
assert.equal(result.summary.pendingCoverCount, 1)
assert.deepEqual(result.candidateVideos?.map(v => v.id), ['candidate'])
assert.deepEqual(result.readyReserveVideos?.map(v => v.id), ['reserve'])
assert.deepEqual(data, before)

// Never invoke real filesystem persistence in the store fixture.
useAppStore.setState({ data, saveData: async () => {} })
const store = useAppStore.getState()
let requests = 0
Object.assign(globalThis, { window: { confirm: () => { requests++; return false } } })
assert.equal(store.promoteCandidates(['candidate'], { overrideWipLimit: true }), false)
assert.equal(store.moveVideo('reserve', 'filming'), false)
assert.equal(store.moveVideo('candidate', 'review', { overrideWipLimit: true }), false)
assert.equal(requests, 3)
assert.deepEqual(useAppStore.getState().data, before)
Object.assign(globalThis, { window: { confirm: () => true } })
assert.equal(store.promoteCandidates(['candidate']), true)
const rows = useAppStore.getState().data!.videos
assert.equal(rows[0].productionState, 'ready_reserve')
assert.equal(rows[3].productionState, 'daily_focus')
assert.deepEqual(rows[1], before.videos[1])
console.log('Manual confirmation and export checks passed.')
