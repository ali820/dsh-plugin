import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * Credential lookup shared by both providers.
 *
 * Order: the process environment first (the dsh-go engine exports provider keys
 * this way), then DSH's own credential store, which keeps provider references as
 * plain `NAME: value` lines. Nothing is logged, cached, or written back.
 */
export function readSecret(names) {
  for (const name of names) {
    const value = process.env[name]?.trim()
    if (value) return value
  }
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  let yaml
  try {
    yaml = readFileSync(join(home, '.credentials.yaml'), 'utf8')
  } catch {
    return undefined
  }
  for (const name of names) {
    const match = yaml.match(new RegExp(`^\\s*${name}\\s*:\\s*(.*?)\\s*$`, 'm'))
    if (!match) continue
    let value = match[1]
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    } else {
      value = value.split(/\s+#/)[0]
    }
    value = value.trim()
    if (value) return value
  }
  return undefined
}

/** Rejects anything that is not HTTPS on an allowed host before a key is attached. */
export function officialUrl(base, path, allowedHosts) {
  const url = new URL(`${base.replace(/\/+$/, '')}/${path}`)
  if (url.protocol !== 'https:') throw new Error('insecure-endpoint')
  if (!allowedHosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) {
    throw new Error('untrusted-endpoint')
  }
  return url.href
}

export function timeoutSignal(signal, ms) {
  const timeout = AbortSignal.timeout(ms)
  return signal ? AbortSignal.any([timeout, signal]) : timeout
}

/** Maps a thrown fetch/parse error to a stable, user-facing code. */
export function errorCode(error) {
  const message = String(error?.message ?? '')
  if (message === 'insecure-endpoint' || message === 'untrusted-endpoint') return 'invalid-url'
  if (message === 'invalid-response') return 'invalid-response'
  if (error?.name === 'AbortError' || error?.name === 'TimeoutError') return 'timeout'
  return 'network'
}

/** Maps an HTTP status to a stable, user-facing code. */
export function statusCode(status, kind) {
  if (status === 401) return 'auth'
  if (status === 403) return kind === 'opencode' ? 'forbidden' : 'auth'
  if (status === 404) return 'unsupported'
  if (status === 429) return 'rate-limit'
  return 'http'
}
