export function privacyName(value: string): string {
  let hash = 0;
  for (const ch of value) hash = (hash * 33 + ch.charCodeAt(0)) >>> 0;
  return `Hidden ${hash.toString(16).slice(0, 4)}`;
}
