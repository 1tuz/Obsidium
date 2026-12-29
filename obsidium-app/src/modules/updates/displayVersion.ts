export function displayVersion(version: string): string {
  const match = /^(\d+)\.(\d+)\.(\d+)([-+].*)?$/.exec(version);
  if (!match) return version;
  const [, major, minor, patch, suffix = ''] = match;
  if (major === '0' && minor === '5' && patch !== '0') {
    return `0.${patch!.padStart(2, '0')}${suffix}`;
  }
  if (patch !== '0') return version;
  return `${major}.${minor!.padStart(2, '0')}${suffix}`;
}
