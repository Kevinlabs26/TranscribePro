/**
 * Minimum supported version ("update policy").
 *
 * The official repository publishes a tiny update-policy.json:
 *   { "minimum_version": "1.0.62" }
 * A build older than that is covered by a blocking screen until it updates.
 * Only security fixes should raise it; ordinary releases leave it alone.
 */

const VERSION_RE = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/

/** The policy file's minimum version, or null when the file is malformed. */
export function parseUpdatePolicy(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const value = (raw as Record<string, unknown>).minimum_version
  if (typeof value !== 'string') return null
  const version = value.trim()
  return VERSION_RE.test(version) ? version : null
}

/** -1, 0 or 1; anything malformed compares as equal (never blocks). */
export function compareVersions(a: string, b: string): number {
  const pa = VERSION_RE.exec(String(a).trim())
  const pb = VERSION_RE.exec(String(b).trim())
  if (!pa || !pb) return 0
  for (let i = 1; i <= 3; i += 1) {
    const diff = Number(pa[i]) - Number(pb[i])
    if (diff !== 0) return diff < 0 ? -1 : 1
  }
  return 0
}

export function isBelowMinimum(current: string, minimum: string | null | undefined): boolean {
  return Boolean(minimum) && compareVersions(current, minimum as string) < 0
}

export interface UpdateRequirement {
  required: boolean
  currentVersion: string
  minimumVersion: string | null
}
