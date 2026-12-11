import assert from 'node:assert/strict'
import test from 'node:test'
import { clampPercent, durationText, money, remainingPercent, toneForRemaining, usedPercent } from '../lib/format.js'
import { parseKimiUsage } from '../lib/kimi.js'
import { MAX_MODELS, parseOpenCodeModels, parseOpenCodeUsage, resolvePlan } from '../lib/opencode.js'
import { cacheTtl, mergeResults } from '../lib/snapshot.js'

test('Kimi payload is normalised from used_ratio to percent', () => {
  assert.deepEqual(parseKimiUsage({
    usages: {
      limit_5h: { used_ratio: 0.0242, reset_time: '2026-11-29T02:03:13Z' },
      limit_7d: { used_ratio: '0.4178', reset_time: '2026-12-04T16:03:13Z' },
    },
  }), {
    limit5h: { percent: 2.42, resetsAt: '2026-11-29T02:03:13Z' },
    limit7d: { percent: 41.78, resetsAt: '2026-12-04T16:03:13Z' },
  })
  assert.deepEqual(parseKimiUsage({ usages: { limit_5h: { used_ratio: 'x' } } }), {})
  assert.deepEqual(parseKimiUsage(null), {})
})

test('OpenCode meters keep used percent and the rate-limited flag', () => {
  assert.deepEqual(parseOpenCodeUsage({ usage: {
    rolling: { status: 'ok', percent: 30, resetsAt: '2026-12-05T19:17:48.000Z' },
    weekly: { status: 'rate-limited', percent: 100 },
    monthly: { status: 'ok', percent: 140 },
  } }), {
    rolling: { percent: 30, rateLimited: false, resetsAt: '2026-12-05T19:17:48.000Z' },
    weekly: { percent: 100, rateLimited: true },
    monthly: { percent: 100, rateLimited: false },
  })
})

const modelsPayload = {
  data: [
    { id: 'glm-5.3', name: 'GLM-5.3', type: 'chat', go: { monthly_usage: { go: 200, 'go-plus': 400 } } },
    { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', type: 'chat', go: { monthly_usage: { go: 15, 'go-plus': 60 } } },
    { id: 'free-chat', name: 'Free Chat', type: 'chat' },
    { id: 'image-model', name: 'Image', type: 'image', go: { monthly_usage: { go: 999 } } },
  ],
}

test('OpenCode models are filtered by plan, projected, and free ones listed last', () => {
  const go = parseOpenCodeModels(modelsPayload, 'go', 0)
  assert.deepEqual(go.models.map((m) => m.id), ['glm-5.3', 'deepseek-v4-pro', 'free-chat'])
  assert.equal(go.freeCount, 1)
  assert.equal(go.truncated, false)
  assert.equal(go.models[2].free, true)
  assert.equal(go.models[0].free, undefined)

  const plus = parseOpenCodeModels(modelsPayload, 'go-plus', 50)
  assert.deepEqual(plus.models.map((m) => m.limitUsd), [400, 60, 0])
  assert.deepEqual(plus.models.map((m) => m.remainingUsd), [200, 30, 0])
  assert.equal(money(plus.models[1].remainingUsd), '$30.00')
})

test('a long model list is capped', () => {
  const data = Array.from({ length: MAX_MODELS + 3 }, (_, i) => ({
    id: `m${i}`, name: `M${i}`, type: 'chat', go: { monthly_usage: { go: 10 } },
  }))
  const parsed = parseOpenCodeModels({ data }, 'go', 0)
  assert.equal(parsed.models.length, MAX_MODELS)
  assert.equal(parsed.total, MAX_MODELS + 3)
  assert.equal(parsed.truncated, true)
})

test('plan falls back to Go for unknown values', () => {
  assert.equal(resolvePlan('go-plus'), 'go-plus')
  assert.equal(resolvePlan('GO-TEAMS'), 'go-teams')
  assert.equal(resolvePlan('enterprise'), 'go')
  assert.equal(resolvePlan(undefined), 'go')
})

test('formatting helpers stay in range', () => {
  assert.equal(clampPercent(140), 100)
  assert.equal(clampPercent(-5), 0)
  assert.equal(remainingPercent(30), '70')
  assert.equal(usedPercent(42.25), '42.3')
  assert.equal(toneForRemaining(10), 'good')
  assert.equal(toneForRemaining(60), 'warn')
  assert.equal(toneForRemaining(90), 'bad')
  const now = Date.parse('2026-12-05T00:00:00Z')
  assert.equal(durationText('2026-12-05T04:06:00Z', true, now), '4小时6分钟后重置')
  assert.equal(durationText('2026-12-04T00:00:00Z', true, now), '已重置')
  assert.equal(durationText(undefined, true, now), '')
})

test('a failed provider keeps its last good reading and shortens the cache', () => {
  const old = {
    checkedAt: 1,
    kimi: { state: 'ok', usage: { limit5h: { percent: 10 } }, updatedAt: 1000 },
    opencode: { state: 'missing' },
  }
  const merged = mergeResults(old, {
    kimi: { state: 'error', code: 'timeout' },
    opencode: { state: 'ok', usage: {}, models: null, updatedAt: 2000 },
  }, 3000)
  assert.equal(merged.kimi.state, 'ok')
  assert.equal(merged.kimi.staleError, 'timeout')
  assert.equal(merged.kimi.usage.limit5h.percent, 10)
  assert.equal(merged.updatedAt, 2000)
  assert.equal(cacheTtl(merged), 15_000)
  assert.equal(cacheTtl({ kimi: { state: 'ok' }, opencode: { state: 'missing' } }), 60_000)
})
