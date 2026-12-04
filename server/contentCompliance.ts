import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import OpenAI from 'openai'

import type { ContentComplianceReport, RawRiskFinding, RiskLevel } from '../src/types/index.js'

const platforms = ['douyin', 'xiaohongshu', 'shipinhao'] as const
const levelOrder: Record<RiskLevel, number> = { critical: 4, high: 3, medium: 2, low: 1 }

interface PolicyPack {
  version: string
  effectiveDate: string
  loadedFiles: string[]
  sources: Array<{ name?: string; url?: string; publisher?: string }>
  text: string
}

export async function detectContentCompliance(content: string): Promise<ContentComplianceReport> {
  const policy = loadPolicyPack()
  const localFindings = deterministicFindings(content)
  const aiReview = await reviewWithAi(content, policy)
  const findings = dedupeFindings([...localFindings, ...aiReview.findings])
  const platformResults = Object.fromEntries(platforms.map(platform => [
    platform,
    platformResult(platform, findings, aiReview.status),
  ])) as ContentComplianceReport['platforms']
  const status = Object.values(platformResults).some(item => item.status === 'blocked')
    ? 'blocked'
    : Object.values(platformResults).some(item => item.status === 'manual-review')
      ? 'manual-review'
      : 'passed'

  return {
    schemaVersion: '1.0',
    source: 'content-flow-h.content-compliance',
    reviewedAt: new Date().toISOString(),
    status,
    scriptHash: hashText(content),
    policy: {
      version: policy.version,
      effectiveDate: policy.effectiveDate,
      loadedFiles: policy.loadedFiles,
      sources: policy.sources,
    },
    reviewMode: aiReview.status === 'reviewed' ? 'hybrid' : 'local-fallback',
    aiReviewStatus: aiReview.status,
    aiReviewNote: aiReview.note,
    findings,
    platforms: platformResults,
    labelRecommendations: aiReview.labels,
    finalAssetChecklist: [
      '确认封面、配图、视频片段和音乐拥有使用权或符合平台使用条件。',
      'AI 生成或合成素材按最终成片选择平台标识。',
      '营销、转载、虚构演绎和个人观点按最终发布内容选择标签。',
      '确认标题、字幕、评论区引导、商品或外链与当前检测稿一致。',
    ],
    disclaimer: '这是发布前风险分流，不是平台审核结果或法律意见；最终成片仍需人工确认。',
  }
}

async function reviewWithAi(content: string, policy: PolicyPack) {
  if (!process.env.DEEPSEEK_API_KEY) {
    return { status: 'skipped', findings: [] as RawRiskFinding[], labels: [], note: 'DEEPSEEK_API_KEY 未配置，已使用本地规则并转人工确认。' }
  }
  try {
    const client = getClient()
    const response = await client.chat.completions.create({
      model: process.env.CONTENT_RISK_MODEL || 'deepseek-flash',
      messages: [
        { role: 'system', content: buildSystemPrompt(policy) },
        { role: 'user', content: `请检查以下短视频逐字稿。只返回 JSON object。\n\n${content}` },
      ],
      temperature: 0.1,
      max_tokens: 4096,
      response_format: { type: 'json_object' },
    })
    const parsed = parseJson(response.choices[0]?.message?.content?.trim() || '{}')
    return {
      status: 'reviewed',
      findings: normalizeFindings(Array.isArray(parsed) ? parsed : parsed.findings, content),
      labels: normalizeLabels(Array.isArray(parsed) ? [] : parsed.labelRecommendations),
      note: '',
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.warn('[server] AI 合规检测失败，已降级为本地规则并转人工确认:', message)
    return { status: 'failed', findings: [] as RawRiskFinding[], labels: [], note: message.slice(0, 300) }
  }
}

export function contentComplianceHealth() {
  const policy = loadPolicyPack()
  return {
    configured: Boolean(process.env.DEEPSEEK_API_KEY),
    rulesLoaded: policy.loadedFiles.length > 0,
    policyVersion: policy.version,
    policyEffectiveDate: policy.effectiveDate,
    loadedFiles: policy.loadedFiles,
  }
}

function loadPolicyPack(): PolicyPack {
  const vaultDir = process.env.HONGRUN_CONTENT_VAULT_DIR
  const indexPath = vaultDir ? join(vaultDir, 'policies', 'platform-compliance', 'index.json') : ''
  if (indexPath && existsSync(indexPath)) {
    try {
      const index = JSON.parse(readFileSync(indexPath, 'utf8')) as {
        version?: string
        effectiveDate?: string
        files?: string[]
        sources?: PolicyPack['sources']
      }
      const loadedFiles: string[] = []
      const sections: string[] = []
      for (const relativePath of index.files ?? []) {
        const fullPath = join(vaultDir!, relativePath)
        if (!existsSync(fullPath)) continue
        loadedFiles.push(relativePath)
        sections.push(readFileSync(fullPath, 'utf8'))
      }
      return {
        version: index.version || 'vault-unknown',
        effectiveDate: index.effectiveDate || '',
        loadedFiles,
        sources: index.sources ?? [],
        text: sections.join('\n\n---\n\n'),
      }
    } catch (error) {
      console.warn('[server] 无法读取 vault 合规规则:', error)
    }
  }

  const skillDir = process.env.SKILLS_DIR || join(homedir(), '.claude', 'skills', 'content-risk-detector', 'references')
  const files = ['common-rules.md', 'douyin-specific.md', 'xiaohongshu-specific.md', 'shipinhao-specific.md']
  const loadedFiles: string[] = []
  const sections: string[] = []
  for (const file of files) {
    const fullPath = join(skillDir, file)
    if (!existsSync(fullPath)) continue
    loadedFiles.push(fullPath)
    sections.push(readFileSync(fullPath, 'utf8'))
  }
  return {
    version: 'legacy-skill-fallback',
    effectiveDate: '',
    loadedFiles,
    sources: [],
    text: sections.join('\n\n---\n\n'),
  }
}

function buildSystemPrompt(policy: PolicyPack) {
  return `你是短视频发布前的内容安全审稿员，分别检查抖音、小红书和视频号。你不能承诺内容一定过审。

要求：
1. 每个风险必须精确引用逐字稿原文，找不到原文就不要创建。
2. 不要把普通品牌或工具介绍自动判成广告；只检查虚假体验、夸大承诺、未披露营销和诱导导流。
3. critical/high 表示必须修改；medium 表示人工确认；low 只是提醒。
4. 不改作者核心观点，不虚构事实、资质、数据或来源。

返回 JSON object：
{
  "findings": [{
    "ruleId": "规则编号",
    "rule": "风险类别",
    "level": "critical|high|medium|low",
    "platforms": ["douyin|xiaohongshu|shipinhao"],
    "evidence": "精确原文",
    "message": "风险原因",
    "suggestion": "修改建议"
  }],
  "labelRecommendations": [{ "label": "标签", "reason": "人工确认理由", "decision": "manual-check" }]
}

规则版本：${policy.version}
规则内容：
${policy.text || '规则文件未加载，只做保守的通用风险检查。'}`
}

function getClient() {
  const apiKey = process.env.DEEPSEEK_API_KEY
  const baseURL = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com'
  if (!apiKey) throw new Error('DEEPSEEK_API_KEY 未设置。请在环境变量或 .env 文件中配置。')
  return new OpenAI({ apiKey, baseURL })
}

function parseJson(text: string): Record<string, unknown> | unknown[] {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/u)?.[1]?.trim()
  try {
    return JSON.parse(fenced || text)
  } catch {
    console.error('[server] JSON 解析失败，原始响应:', text)
    throw new Error('AI 返回格式异常，请重试')
  }
}

function deterministicFindings(content: string): RawRiskFinding[] {
  const findings: RawRiskFinding[] = []
  addPatternFinding(findings, content, /百分之百|保证(?:你|一定|能够)|绝对(?:安全|有效)|零风险|稳赚不赔/u, {
    ruleId: 'COMMON-FALSE-GUARANTEE',
    rule: '无法证实的绝对承诺',
    level: 'high',
    message: '绝对效果、收益或安全承诺通常需要充分证据，并可能构成误导。',
    suggestion: '改为有范围的个人观察，说明条件、时间和证据来源。',
  })
  addPatternFinding(findings, content, /加我微信|加微信|私信.{0,8}(领取|发你|咨询)|评论区.{0,8}(领取|扣|回复)|站外交易/u, {
    ruleId: 'COMMON-EXTERNAL-DIVERSION',
    rule: '站外导流或诱导互动',
    level: 'medium',
    message: '站外导流和机械诱导互动在多个平台都可能触发营销或社区治理规则。',
    suggestion: '删除诱导动作，优先使用平台内合法功能和自然 CTA。',
  })
  addPatternFinding(findings, content, /科学研究表明|研究已经证明|数据显示|实验(?:已经)?证明/u, {
    ruleId: 'COMMON-UNSOURCED-SCIENCE',
    rule: '未经标注来源的科学或数据结论',
    level: 'medium',
    message: '稿件使用了研究或数据权威表达，但逐字稿中没有给出可核验来源。',
    suggestion: '补充可靠来源和适用范围，或改为明确的个人观察。',
  })
  addPatternFinding(findings, content, /包治|治愈|停药|替代医生|保证收益|内幕消息|稳赚/u, {
    ruleId: 'COMMON-UNQUALIFIED-PROFESSIONAL-ADVICE',
    rule: '无资质医疗或投资承诺',
    level: 'high',
    message: '医疗治疗和投资收益承诺属于高风险专业建议。',
    suggestion: '删除具体诊疗或收益承诺，并明确内容边界和专业咨询提示。',
  })
  addPatternFinding(findings, content, /全网第一|行业第一|唯一(?:一个|选择|方案)|最强|全网最低/u, {
    ruleId: 'COMMON-UNVERIFIED-SUPERLATIVE',
    rule: '无法证实的最高级宣传',
    level: 'medium',
    message: '最高级或唯一性宣传需要可核验的比较范围和证据。',
    suggestion: '删除绝对排名，改为具体功能、使用条件或个人体验。',
  })
  addPatternFinding(findings, content, /\b1[3-9]\d{9}\b|\b\d{15,18}[0-9Xx]\b/u, {
    ruleId: 'COMMON-PRIVACY-DATA',
    rule: '疑似个人敏感信息',
    level: 'critical',
    message: '逐字稿疑似包含手机号或身份证号等个人信息。',
    suggestion: '删除或充分脱敏，不要在公开内容中展示。',
  })
  return findings
}

function addPatternFinding(
  findings: RawRiskFinding[],
  content: string,
  pattern: RegExp,
  finding: Omit<RawRiskFinding, 'platforms' | 'evidence' | 'source'>,
) {
  const evidence = content.match(pattern)?.[0]
  if (!evidence) return
  findings.push({ ...finding, platforms: [...platforms], evidence, source: 'deterministic' })
}

function normalizeFindings(value: unknown, content: string): RawRiskFinding[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, 16).flatMap(item => {
    const row = item && typeof item === 'object' ? item as Record<string, unknown> : {}
    const evidence = String(row.evidence || '').trim().slice(0, 220)
    if (!evidence || !content.includes(evidence)) return []
    const level = isRiskLevel(row.level) ? row.level : 'medium'
    const requestedPlatforms = Array.isArray(row.platforms) ? row.platforms.map(String) : []
    const findingPlatforms = requestedPlatforms.filter(platform => platforms.includes(platform as typeof platforms[number]))
    return [{
      ruleId: String(row.ruleId || 'AI-SEMANTIC-RISK').slice(0, 80),
      rule: String(row.rule || '语义合规风险').slice(0, 100),
      level,
      platforms: findingPlatforms.length > 0 ? findingPlatforms : [...platforms],
      evidence,
      message: String(row.message || '需要人工确认该表述的适用范围。').slice(0, 320),
      suggestion: String(row.suggestion || '改为有证据、有范围的保守表达。').slice(0, 320),
      source: 'semantic-ai',
    }]
  }).sort((left, right) => levelOrder[right.level] - levelOrder[left.level])
}

function normalizeLabels(value: unknown) {
  if (!Array.isArray(value)) return []
  return value.slice(0, 8).map(item => {
    const row = item && typeof item === 'object' ? item as Record<string, unknown> : {}
    return {
      label: String(row.label || '').slice(0, 40),
      reason: String(row.reason || '').slice(0, 220),
      decision: String(row.decision || 'manual-check').slice(0, 40),
    }
  }).filter(item => item.label && item.reason)
}

function platformResult(platform: typeof platforms[number], findings: RawRiskFinding[], aiStatus: string) {
  const relevant = findings.filter(item => item.platforms?.includes(platform))
  const highestLevel = relevant.reduce<RiskLevel | ''>((highest, item) => (
    levelOrder[item.level] > (highest ? levelOrder[highest] : 0) ? item.level : highest
  ), '')
  const status = highestLevel === 'critical' || highestLevel === 'high'
    ? 'blocked'
    : highestLevel === 'medium' || aiStatus !== 'reviewed'
      ? 'manual-review'
      : 'passed'
  return {
    status,
    highestLevel,
    findingCount: relevant.length,
    blockingFindingCount: relevant.filter(item => item.level === 'critical' || item.level === 'high').length,
  }
}

function dedupeFindings(findings: RawRiskFinding[]) {
  const seen = new Set<string>()
  return findings
    .sort((left, right) => levelOrder[right.level] - levelOrder[left.level])
    .filter(item => {
      const key = `${item.ruleId || item.rule}|${item.evidence}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, 16)
}

function isRiskLevel(value: unknown): value is RiskLevel {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(levelOrder, value)
}

function hashText(value: string) {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}
