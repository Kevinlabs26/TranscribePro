import fs from 'node:fs'
import path from 'node:path'

export function recordLaunchedVersion(profile: string, version: string): void {
  const marker = path.join(profile, 'last-launched-version')
  const pending = `${marker}.tmp`
  fs.writeFileSync(pending, version, 'utf8')
  fs.renameSync(pending, marker)
}

export function getCompletedUpdate(profile: string, version: string, fromInstaller: boolean): string | null {
  const marker = path.join(profile, 'last-launched-version')
  const previous = fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8').trim() : ''
  if (previous === version) return null

  // The first release with version tracking also needs to recognize older profiles.
  const usedBefore = fs.existsSync(path.join(profile, 'Preferences'))
    || fs.existsSync(path.join(profile, 'config', 'settings.json'))
  const upgraded = /^\d+\.\d+\.\d+$/.test(previous)
    ? version.localeCompare(previous, 'en', { numeric: true }) > 0
    : fromInstaller || usedBefore
  if (upgraded) return version

  recordLaunchedVersion(profile, version)
  return null
}
