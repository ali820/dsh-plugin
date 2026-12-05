/** Small, dependency-free formatting helpers shared by both providers. */

export function clampPercent(value) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.max(0, Math.min(100, number)) : 0
}

export function remainingPercent(percent) {
  return String(Number((100 - clampPercent(percent)).toFixed(1)))
}

export function usedPercent(percent) {
  return String(Number(clampPercent(percent).toFixed(1)))
}

/** Remaining-below thresholds: under 15% is critical, under 50% is a warning. */
export function toneForRemaining(percent) {
  const left = 100 - clampPercent(percent)
  return left < 15 ? 'bad' : left < 50 ? 'warn' : 'good'
}

export function money(usd) {
  const value = Number.isFinite(usd) ? usd : 0
  return `$${value.toFixed(2)}`
}

export function durationText(resetAt, zh = true, now = Date.now()) {
  if (!resetAt) return ''
  const target = Date.parse(resetAt)
  if (!Number.isFinite(target)) return ''
  let seconds = Math.floor((target - now) / 1000)
  if (seconds <= 0) return zh ? '已重置' : 'Reset'
  const days = Math.floor(seconds / 86400)
  seconds %= 86400
  const hours = Math.floor(seconds / 3600)
  seconds %= 3600
  const minutes = Math.floor(seconds / 60)
  const parts = []
  if (days) parts.push(zh ? `${days}天` : `${days}d`)
  if (hours) parts.push(zh ? `${hours}小时` : `${hours}h`)
  if (minutes) parts.push(zh ? `${minutes}分钟` : `${minutes}m`)
  if (!parts.length) parts.push(zh ? `${seconds}秒` : `${seconds}s`)
  const duration = parts.join(zh ? '' : ' ')
  return zh ? `${duration}后重置` : `Resets in ${duration}`
}

export function dateTimeText(value, zh = true, withSeconds = false) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return '—'
  return new Intl.DateTimeFormat(zh ? 'zh-CN' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: withSeconds ? 'medium' : 'short',
  }).format(date)
}
