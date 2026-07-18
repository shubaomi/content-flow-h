import { config } from 'dotenv'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

// 显式从项目根目录加载 .env（不依赖 process.cwd()）
const __dirname = dirname(fileURLToPath(import.meta.url))
config({ path: join(__dirname, '..', '.env') })

import express from 'express'
import cors from 'cors'
import { contentComplianceHealth, detectContentCompliance } from './contentCompliance.js'

const app = express()
const PORT = 3001

app.use(cors())
app.use(express.json({ limit: '1mb' }))

// API 路由
app.post('/api/detect-risk', async (req, res) => {
  const { content } = req.body as { content?: string }

  if (!content || typeof content !== 'string' || !content.trim()) {
    res.status(400).json({ error: '请提供要检测的文本内容' })
    return
  }

  try {
    const report = await detectContentCompliance(content)
    res.json(report)
  } catch (error) {
    const message = error instanceof Error ? error.message : '检测失败'
    console.error('[server] 检测错误:', message)
    res.status(500).json({ error: message })
  }
})

// 健康检查
app.get('/api/health', (_req, res) => {
  const health = contentComplianceHealth()
  res.json({
    status: 'ok',
    deepseekConfigured: health.configured,
    rulesLoaded: health.rulesLoaded,
    policyVersion: health.policyVersion,
    policyEffectiveDate: health.policyEffectiveDate,
    loadedRuleFiles: health.loadedFiles.length,
  })
})

app.listen(PORT, () => {
  console.log(`[server] 内容风险检测 API 运行在 http://localhost:${PORT}`)
  console.log(`[server] DeepSeek API: ${process.env.DEEPSEEK_API_KEY ? '已配置' : '未配置'}`)
})
