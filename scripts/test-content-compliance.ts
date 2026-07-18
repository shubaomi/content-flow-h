import assert from 'node:assert/strict'

import { detectContentCompliance } from '../server/contentCompliance.js'

const previousKey = process.env.DEEPSEEK_API_KEY
process.env.DEEPSEEK_API_KEY = ''

try {
  const ordinary = await detectContentCompliance('这是我最近整理工作流时的一点个人观察，先把过程讲清楚。')
  assert.equal(ordinary.status, 'manual-review')
  assert.equal(ordinary.reviewMode, 'local-fallback')
  assert.equal(ordinary.aiReviewStatus, 'skipped')
  assert.equal(ordinary.findings.length, 0)

  const risky = await detectContentCompliance('这个方法百分之百有效，加我微信领取。')
  assert.equal(risky.status, 'blocked')
  assert.equal(risky.findings.some(item => item.ruleId === 'COMMON-FALSE-GUARANTEE'), true)
  assert.equal(risky.findings.some(item => item.ruleId === 'COMMON-EXTERNAL-DIVERSION'), true)

  console.log(JSON.stringify({
    ok: true,
    ordinaryStatus: ordinary.status,
    riskyStatus: risky.status,
    riskyFindingCount: risky.findings.length,
  }))
} finally {
  if (previousKey === undefined) delete process.env.DEEPSEEK_API_KEY
  else process.env.DEEPSEEK_API_KEY = previousKey
}
