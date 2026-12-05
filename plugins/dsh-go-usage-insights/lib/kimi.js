import { errorCode, officialUrl, readSecret, statusCode, timeoutSignal } from './credentials.js'

export const KIMI_BASE = 'https://api.kimi.com/coding/v1'
const KIMI_HOSTS = ['api.kimi.com', 'api.kimi.ai']
const KIMI_KEYS = ['CUSTOM_KIMI_API_KEY', 'KIMI_API_KEY']
const FIELDS = {
  limit5h: 'limit_5h',
  limit7d: 'limit_7d',
  monthTotal: 'limit_month_total',
  monthCode: 'limit_month_code',
}

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

function numberValue(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

/**
 * The official payload is snake_case and reports `used_ratio` (0-1), not a
 * percentage, so it is normalised to percent here for both providers.
 */
export function parseKimiUsage(payload) {
  const raw = isRecord(payload) && isRecord(payload.usages) ? payload.usages : {}
  const usage = {}
  for (const [key, field] of Object.entries(FIELDS)) {
    const entry = raw[field]
    if (!isRecord(entry)) continue
    const usedRatio = numberValue(entry.used_ratio)
    if (usedRatio === undefined) continue
    usage[key] = {
      percent: Math.max(0, Math.min(100, usedRatio * 100)),
      ...(typeof entry.reset_time === 'string' && entry.reset_time ? { resetsAt: entry.reset_time } : {}),
    }
  }
  return usage
}

/** @returns {{state:'ok', usage:object, updatedAt:number}|{state:'missing'}|{state:'error', code:string, status?:number}} */
export async function fetchKimi({ signal, timeoutMs = 10_000 } = {}) {
  const key = readSecret(KIMI_KEYS)
  if (!key) return { state: 'missing' }
  try {
    const response = await fetch(officialUrl(KIMI_BASE, 'usages', KIMI_HOSTS), {
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json', 'User-Agent': 'dsh-go-usage-insights' },
      signal: timeoutSignal(signal, timeoutMs),
    })
    if (!response.ok) return { state: 'error', code: statusCode(response.status, 'kimi'), status: response.status }
    const payload = await response.json()
    return { state: 'ok', usage: parseKimiUsage(payload), updatedAt: Date.now() }
  } catch (error) {
    return { state: 'error', code: errorCode(error) }
  }
}
