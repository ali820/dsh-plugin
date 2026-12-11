import { errorCode, officialUrl, readSecret, statusCode, timeoutSignal } from './credentials.js'

export const OPENCODE_BASE = 'https://opencode.ai/inference/go/v1'
const OPENCODE_HOSTS = ['opencode.ai']
const OPENCODE_KEYS = ['CUSTOM_OPENCODE_API_KEY', 'OPENCODE_API_KEY']
export const PLANS = ['go', 'go-plus', 'go-teams']
export const MAX_MODELS = 50

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

function numberValue(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

/** Reads the plan from OPENCODE_GO_PLAN; Go is the documented default tier. */
export function resolvePlan(value = process.env.OPENCODE_GO_PLAN) {
  const raw = String(value ?? '').trim().toLowerCase()
  return PLANS.includes(raw) ? raw : 'go'
}

/** `/usage` reports `percent` = used (0-100) for the rolling, weekly and monthly meters. */
export function parseOpenCodeUsage(payload) {
  const raw = isRecord(payload) && isRecord(payload.usage) ? payload.usage : {}
  const usage = {}
  for (const key of ['rolling', 'weekly', 'monthly']) {
    const entry = raw[key]
    if (!isRecord(entry)) continue
    const percent = numberValue(entry.percent)
    if (percent === undefined) continue
    usage[key] = {
      percent: Math.max(0, Math.min(100, percent)),
      rateLimited: entry.status === 'rate-limited',
      ...(typeof entry.resetsAt === 'string' && entry.resetsAt ? { resetsAt: entry.resetsAt } : {}),
    }
  }
  return usage
}

/**
 * Go covers a subset of the catalog: `go.monthly_usage[plan]` is the USD a model
 * may consume over the month. The allowance is shared, so a per-model figure is
 * a projection of what is left if that model alone is used from now on.
 *
 * Models Go does not meter (free / contributor tiers) are kept too, flagged as
 * `free` and listed after the paid ones, so the panel can show the whole catalog.
 */
export function parseOpenCodeModels(payload, plan, monthlyUsedPercent = 0) {
  const data = isRecord(payload) && Array.isArray(payload.data) ? payload.data : []
  const used = Math.max(0, Math.min(100, numberValue(monthlyUsedPercent) ?? 0))
  const paid = []
  const free = []
  for (const model of data) {
    if (!isRecord(model) || model.type !== 'chat') continue
    const id = typeof model.id === 'string' ? model.id : ''
    const name = typeof model.name === 'string' && model.name ? model.name : String(model.id ?? '')
    const usage = isRecord(model.go) && isRecord(model.go.monthly_usage) ? model.go.monthly_usage : undefined
    const limitUsd = usage ? numberValue(usage[plan]) ?? 0 : 0
    if (limitUsd <= 0) {
      free.push({ id, name, limitUsd: 0, remainingUsd: 0, free: true })
      continue
    }
    paid.push({
      id,
      name,
      limitUsd,
      remainingUsd: Math.round(limitUsd * (1 - used / 100) * 100) / 100,
    })
  }
  paid.sort((a, b) => b.remainingUsd - a.remainingUsd || a.name.localeCompare(b.name))
  free.sort((a, b) => a.name.localeCompare(b.name))
  const models = [...paid, ...free]
  return {
    models: models.slice(0, MAX_MODELS),
    total: paid.length,
    freeCount: free.length,
    truncated: models.length > MAX_MODELS,
  }
}

async function fetchJson(path, key, signal, timeoutMs) {
  const response = await fetch(officialUrl(OPENCODE_BASE, path, OPENCODE_HOSTS), {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json', 'User-Agent': 'dsh-go-usage-insights' },
    signal: timeoutSignal(signal, timeoutMs),
  })
  if (!response.ok) {
    const error = new Error('http-status')
    error.status = response.status
    throw error
  }
  return response.json()
}

/** @returns {{state:'ok', usage:object, models:object|null, modelsError?:string, updatedAt:number}|{state:'missing'}|{state:'error', code:string, status?:number}} */
export async function fetchOpenCode({ signal, timeoutMs = 10_000, plan = resolvePlan() } = {}) {
  const key = readSecret(OPENCODE_KEYS)
  if (!key) return { state: 'missing' }
  let usagePayload
  try {
    usagePayload = await fetchJson('usage', key, signal, timeoutMs)
  } catch (error) {
    const status = error?.status
    return status === undefined
      ? { state: 'error', code: errorCode(error) }
      : { state: 'error', code: statusCode(status, 'opencode'), status }
  }
  const usage = parseOpenCodeUsage(usagePayload)
  let models = null
  let modelsError
  try {
    const modelsPayload = await fetchJson('models', key, signal, timeoutMs)
    models = parseOpenCodeModels(modelsPayload, plan, usage.monthly?.percent ?? 0)
  } catch (error) {
    modelsError = error?.status === undefined ? errorCode(error) : statusCode(error.status, 'opencode')
  }
  return { state: 'ok', usage, models, modelsError, plan, updatedAt: Date.now() }
}
