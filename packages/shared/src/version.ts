/** `1.2.3` o `1.2.3-algo`; lo que no tenga esa forma es null. */
export function parseVersion(v: string): { nums: [number, number, number]; pre: string } | null {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/.exec(v.replace(/^v/, ''));
  if (!m) return null;
  return { nums: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ?? '' };
}

/** Negativo si a < b, positivo si a > b. Una pre-versión (`1.0.0-beta`) es menor que la final. */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    const diff = pa.nums[i]! - pb.nums[i]!;
    if (diff !== 0) return diff;
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre < pb.pre ? -1 : 1;
}
