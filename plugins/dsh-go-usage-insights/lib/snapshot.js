/** Combines the two provider reads into one snapshot and decides how long it stays fresh. */

const PROVIDERS = ['kimi', 'opencode']

/**
 * A failed refresh keeps the last good reading for that provider and flags it as
 * stale, so one broken provider never blanks the other one.
 */
export function mergeResults(previous, results, now = Date.now()) {
  const next = { checkedAt: now, updatedAt: undefined }
  for (const key of PROVIDERS) {
    const fresh = results[key]
    const old = previous?.[key]
    let value = fresh
    if (fresh.state === 'error' && old?.state === 'ok') {
      value = { ...old, staleError: fresh.code, ...(fresh.status === undefined ? {} : { staleStatus: fresh.status }) }
    }
    next[key] = value
    if (value.state === 'ok' && Number.isFinite(value.updatedAt)) {
      next.updatedAt = Math.max(next.updatedAt ?? 0, value.updatedAt)
    }
  }
  return next
}

export function cacheTtl(snapshot) {
  const degraded = PROVIDERS.some((key) => snapshot?.[key]?.state === 'error' || snapshot?.[key]?.staleError !== undefined)
  return degraded ? 15_000 : 60_000
}
