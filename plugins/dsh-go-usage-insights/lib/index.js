import { dateTimeText, durationText, money, remainingPercent, toneForRemaining, usedPercent } from './format.js'
import { fetchKimi } from './kimi.js'
import { PLANS, fetchOpenCode, resolvePlan } from './opencode.js'
import { cacheTtl, mergeResults } from './snapshot.js'

export const name = 'dsh-go-usage-insights'

const PLAN_LABELS = { go: 'Go', 'go-plus': 'Go Plus', 'go-teams': 'Go Teams' }

const MESSAGES = {
  kimi: {
    'no-key': ['没有找到 Kimi Code 凭据，请先在「设置 › 模型」里登录。', 'No Kimi Code credential found. Sign in in Model settings.'],
    auth: ['Kimi Code 登录已失效，请重新登录。', 'Kimi Code sign-in expired. Sign in again.'],
    unsupported: ['Kimi Code 未开放用量查询。', 'Kimi Code does not expose usage here.'],
    'rate-limit': ['请求太频繁，请稍后刷新。', 'Too many requests. Try again shortly.'],
    timeout: ['Kimi Code 读取超时。', 'Kimi Code timed out.'],
    network: ['Kimi Code 网络连接失败。', 'Kimi Code network failed.'],
    'invalid-response': ['Kimi Code 返回了无法识别的数据。', 'Kimi Code returned an unreadable response.'],
    'invalid-url': ['Kimi Code 接口地址不受支持。', 'The Kimi Code endpoint is unsupported.'],
    http: ['Kimi Code 读取失败。', 'Kimi Code request failed.'],
  },
  opencode: {
    'no-key': ['没有找到 OpenCode 密钥，请先在「设置 › 模型」里添加。', 'No OpenCode key found. Add the provider in Model settings.'],
    auth: ['OpenCode 密钥无效，请重新填写。', 'The OpenCode key is invalid.'],
    forbidden: ['这个 OpenCode 账号没有 Go 订阅。', 'This OpenCode account has no Go subscription.'],
    unsupported: ['OpenCode 未开放用量查询。', 'OpenCode does not expose usage here.'],
    'rate-limit': ['请求太频繁，请稍后刷新。', 'Too many requests. Try again shortly.'],
    timeout: ['OpenCode 读取超时。', 'OpenCode timed out.'],
    network: ['OpenCode 网络连接失败。', 'OpenCode network failed.'],
    'invalid-response': ['OpenCode 返回了无法识别的数据。', 'OpenCode returned an unreadable response.'],
    'invalid-url': ['OpenCode 接口地址不受支持。', 'The OpenCode endpoint is unsupported.'],
    http: ['OpenCode 读取失败。', 'OpenCode request failed.'],
  },
}

const KIMI_NAMES = { limit5h: ['5 小时剩余', '5h left'], limit7d: ['本周剩余', 'Week left'], monthTotal: ['本月剩余', 'Month left'] }
const OPENCODE_NAMES = { rolling: ['5 小时剩余', '5h left'], weekly: ['本周剩余', 'Week left'], monthly: ['本月剩余', 'Month left'] }

function reasonFor(provider, code, zh) {
  const pair = MESSAGES[provider]?.[code]
  return pair ? pair[zh ? 0 : 1] : (zh ? '读取失败。' : 'Request failed.')
}

function meter(entry, zh, { configured, loading }) {
  if (loading) return { remaining: '…', used: zh ? '读取中…' : 'Loading…', tone: 'info' }
  if (!entry) {
    return {
      remaining: '—',
      used: configured ? (zh ? '官方未返回' : 'Not returned') : (zh ? '未配置' : 'Not configured'),
      tone: 'info',
    }
  }
  const used = zh ? `已用 ${usedPercent(entry.percent)}%` : `${usedPercent(entry.percent)}% used`
  const reset = durationText(entry.resetsAt, zh)
  return {
    remaining: `${remainingPercent(entry.percent)}%`,
    used: reset ? `${used} · ${reset}` : used,
    tone: entry.rateLimited ? 'bad' : toneForRemaining(entry.percent),
  }
}

function heading(provider, result, label, zh, loading) {
  if (loading) return label
  if (result.state === 'missing') return `${label} · ${zh ? '未配置' : 'Not configured'}`
  if (result.state === 'error') return `${label} · ${reasonFor(provider, result.code, zh)}`
  if (result.staleError) return `${label} · ${zh ? '上次数据' : 'Last data'}`
  return label
}

function modelRows(snapshot, zh) {
  const result = snapshot?.opencode
  if (!result || result.state !== 'ok' || !result.models) return []
  const tone = result.usage?.monthly ? toneForRemaining(result.usage.monthly.percent) : 'info'
  return result.models.models.map((model) => {
    if (model.free) {
      return {
        title: model.name,
        subtitle: zh ? '免费模型 · 不计入额度' : 'Free · not metered',
        trailing: zh ? '免费' : 'Free',
        icon: 'model',
        tone: 'muted',
      }
    }
    return {
      title: model.name,
      subtitle: zh ? `月额度 ${money(model.limitUsd)}` : `Limit ${money(model.limitUsd)}`,
      trailing: zh ? `剩余 ${money(model.remainingUsd)}` : `${money(model.remainingUsd)} left`,
      icon: 'model',
      ...(tone === 'good' ? {} : { tone }),
    }
  })
}

function detailRows(snapshot, zh, plan) {
  const rows = [
    { label: zh ? '数据时间' : 'Data time', value: snapshot?.updatedAt ? dateTimeText(snapshot.updatedAt, zh, true) : '—' },
    { label: zh ? 'Kimi Code' : 'Kimi Code', value: stateLabel(snapshot?.kimi, zh) },
    { label: zh ? 'OpenCode Go' : 'OpenCode Go', value: stateLabel(snapshot?.opencode, zh) },
    { label: zh ? '额度档位' : 'Plan', value: PLAN_LABELS[plan] ?? 'Go' },
  ]
  const models = snapshot?.opencode?.models
  if (models) {
    rows.push({ label: zh ? '分模型' : 'Models', value: zh ? `共 ${models.total} 个付费模型` : `${models.total} paid models` })
    if (models.freeCount > 0) {
      rows.push({
        label: zh ? '免费模型' : 'Free models',
        value: zh ? `${models.freeCount} 个，已列出且不计额度` : `${models.freeCount} listed, not metered`,
      })
    }
    if (models.truncated) rows.push({ label: zh ? '显示' : 'Shown', value: zh ? '仅前 50 个' : 'First 50', tone: 'warn' })
  }
  return rows
}

function stateLabel(result, zh) {
  if (!result) return '—'
  if (result.state === 'missing') return zh ? '未配置' : 'Not configured'
  if (result.state === 'error') return zh ? '读取失败' : 'Failed'
  if (result.staleError) return zh ? '上次数据' : 'Last data'
  return zh ? '已连接' : 'Connected'
}

function summary(snapshot, zh, plan) {
  if (!snapshot) return { text: zh ? '正在读取用量…' : 'Reading usage…', tone: 'info' }
  const kimi = snapshot.kimi
  const opencode = snapshot.opencode
  const missing = kimi.state === 'missing' && opencode.state === 'missing'
  if (missing) {
    return {
      text: zh
        ? '还没有可读取的凭据。先在「设置 › 模型」里登录 Kimi Code，或添加 OpenCode Go 渠道。'
        : 'No credentials yet. Sign in to Kimi Code or add an OpenCode Go provider in Model settings.',
      tone: 'warn',
    }
  }
  const problems = []
  if (kimi.state === 'error') problems.push(`Kimi Code：${reasonFor('kimi', kimi.code, zh)}`)
  if (opencode.state === 'error') problems.push(`OpenCode：${reasonFor('opencode', opencode.code, zh)}`)
  if (kimi.staleError) problems.push(zh ? 'Kimi Code 显示上次成功数据。' : 'Kimi Code shows the last successful data.')
  if (opencode.staleError) problems.push(zh ? 'OpenCode 显示上次成功数据。' : 'OpenCode shows the last successful data.')
  if (problems.length > 0) return { text: problems.join(' '), tone: 'bad' }
  return {
    text: zh
      ? `额度共享、每 60 秒更新。OpenCode 分模型剩余按 ${PLAN_LABELS[plan] ?? 'Go'} 档折算。`
      : `Shared allowance, updated every 60s. OpenCode per-model figures use the ${PLAN_LABELS[plan] ?? 'Go'} tier.`,
    tone: 'info',
  }
}

function panelData(snapshot, zh, plan, loading = false) {
  const kimi = snapshot?.kimi
  const opencode = snapshot?.opencode
  const kimiConfigured = kimi?.state === 'ok'
  const opencodeConfigured = opencode?.state === 'ok'
  const kimiUsage = kimi?.state === 'ok' ? kimi.usage : {}
  const opencodeUsage = opencode?.state === 'ok' ? opencode.usage : {}
  const note = summary(snapshot, zh, plan)
  return {
    message: note.text,
    messageTone: note.tone,
    kimiHeading: heading('kimi', kimi ?? { state: 'missing' }, 'Kimi Code', zh, loading),
    opencodeHeading: heading('opencode', opencode ?? { state: 'missing' }, 'OpenCode Go', zh, loading),
    kimi: {
      limit5h: meter(kimiUsage.limit5h, zh, { configured: kimiConfigured, loading }),
      limit7d: meter(kimiUsage.limit7d, zh, { configured: kimiConfigured, loading }),
      monthTotal: meter(kimiUsage.monthTotal, zh, { configured: kimiConfigured, loading }),
    },
    opencode: {
      rolling: meter(opencodeUsage.rolling, zh, { configured: opencodeConfigured, loading }),
      weekly: meter(opencodeUsage.weekly, zh, { configured: opencodeConfigured, loading }),
      monthly: meter(opencodeUsage.monthly, zh, { configured: opencodeConfigured, loading }),
    },
    rows: loading ? [] : modelRows(snapshot, zh),
    details: detailRows(snapshot, zh, plan),
  }
}

function panelView(scope, caps) {
  const zh = !String(caps.locale).startsWith('en')
  const metric = (label, valuePath, captionPath, tonePath) => ({
    type: 'metric',
    label,
    value: { $: valuePath },
    caption: { $: captionPath },
    tone: { $: tonePath },
  })
  return {
    type: 'stack',
    title: zh ? '用量分析' : 'Usage insights',
    children: [
      { type: 'callout', text: { $: 'data.message' }, tone: { $: 'data.messageTone' } },
      { type: 'text', text: { $: 'data.kimiHeading' }, tone: 'muted' },
      { type: 'row', children: [
        metric(KIMI_NAMES.limit5h[zh ? 0 : 1], 'data.kimi.limit5h.remaining', 'data.kimi.limit5h.used', 'data.kimi.limit5h.tone'),
        metric(KIMI_NAMES.limit7d[zh ? 0 : 1], 'data.kimi.limit7d.remaining', 'data.kimi.limit7d.used', 'data.kimi.limit7d.tone'),
        metric(KIMI_NAMES.monthTotal[zh ? 0 : 1], 'data.kimi.monthTotal.remaining', 'data.kimi.monthTotal.used', 'data.kimi.monthTotal.tone'),
      ] },
      { type: 'text', text: { $: 'data.opencodeHeading' }, tone: 'muted' },
      { type: 'row', children: [
        metric(OPENCODE_NAMES.rolling[zh ? 0 : 1], 'data.opencode.rolling.remaining', 'data.opencode.rolling.used', 'data.opencode.rolling.tone'),
        metric(OPENCODE_NAMES.weekly[zh ? 0 : 1], 'data.opencode.weekly.remaining', 'data.opencode.weekly.used', 'data.opencode.weekly.tone'),
        metric(OPENCODE_NAMES.monthly[zh ? 0 : 1], 'data.opencode.monthly.remaining', 'data.opencode.monthly.used', 'data.opencode.monthly.tone'),
      ] },
      { type: 'list', items: { $: 'data.rows' } },
      { type: 'keyValue', items: { $: 'data.details' } },
      { type: 'actions', items: [{ label: zh ? '刷新' : 'Refresh', action: 'refresh', icon: 'refresh', style: 'primary' }] },
    ],
  }
}

export function apply(ctx) {
  ctx.inject(['dshGo'], (ctx) => {
    let cache
    let inflight

    async function load({ force = false, signal } = {}) {
      if (!force && cache && Date.now() - cache.checkedAt < cacheTtl(cache)) return cache
      if (!force && inflight) return inflight
      const previous = cache
      const request = (async () => {
        const plan = resolvePlan()
        const [kimi, opencode] = await Promise.all([
          fetchKimi({ signal }),
          fetchOpenCode({ signal, plan }),
        ])
        cache = mergeResults(previous, { kimi, opencode })
        return cache
      })()
      inflight = request
      try {
        return await request
      } finally {
        if (inflight === request) inflight = undefined
      }
    }

    ctx.dshGo.panel('usage-insights', {
      view: panelView,
      data: (scope, emit, caps) => {
        const zh = !String(caps.locale).startsWith('en')
        const plan = resolvePlan()
        let active = true
        const publish = async () => {
          const snapshot = await load()
          if (active) emit(panelData(snapshot, zh, plan))
        }
        emit(panelData(cache, zh, plan, true))
        void publish()
        const timer = setInterval(() => { void publish() }, 60_000)
        timer.unref?.()
        return () => { active = false; clearInterval(timer) }
      },
      actions: {
        refresh: (scope, event) => {
          const zh = !String(event.locale).startsWith('en')
          return {
            pending: { label: zh ? '正在刷新' : 'Refreshing', timeoutMs: 20_000 },
            result: async (signal) => {
              const snapshot = await load({ force: true, signal })
              const plan = resolvePlan()
              const states = [snapshot.kimi.state, snapshot.opencode.state]
              const healthy = states.includes('ok') && !states.includes('error')
              return {
                patch: panelData(snapshot, zh, plan),
                toast: healthy ? (zh ? '用量已更新' : 'Usage updated') : summary(snapshot, zh, plan).text,
              }
            },
          }
        },
      },
    })
  })
}

export { PLANS }
