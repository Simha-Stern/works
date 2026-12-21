import type { FastifyPluginAsync } from 'fastify'
import fp from 'fastify-plugin'
import { processReadyTasks, scanExpiredJobs } from '../features/reliability/reliability.service'
import { recordComponentMetric } from '../features/monitoring/monitoring.service'

const reliabilityWorker: FastifyPluginAsync = async (fastify) => {
  let timer: NodeJS.Timeout | undefined
  const intervalMs = Number(process.env.WORKER_POLL_INTERVAL_MS ?? 30000)
  const safeInterval = Number.isFinite(intervalMs) && intervalMs >= 1000 ? intervalMs : 30000

  const run = async () => {
    const startedAt = Date.now()
    try {
      await scanExpiredJobs()
      await processReadyTasks()
      recordComponentMetric('reliability.worker', Date.now() - startedAt, false)
    } catch (error) {
      recordComponentMetric('reliability.worker', Date.now() - startedAt, true)
      fastify.log.error({ err: error }, 'Reliability worker cycle failed')
    }
  }

  if (process.env.DATABASE_URL) {
    void run()
    timer = setInterval(() => { void run() }, safeInterval)
  }

  fastify.addHook('onClose', async () => {
    if (timer) clearInterval(timer)
  })
}

export default fp(reliabilityWorker)
