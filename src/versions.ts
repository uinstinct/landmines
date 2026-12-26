export function atLeast(version: string, minimum: readonly number[]): boolean {
  const match = /^(\d+)\.(\d+)\.(\d+)(-[\w.-]+)?(?:\+[\w.-]+)?$/.exec(version);
  if (!match) return false;
  for (const [index, component] of minimum.entries()) {
    const difference = Number(match[index + 1]) - component;
    if (difference !== 0) return difference > 0;
  }
  return match[4] === undefined;
}

export function requireSupportedNode() {
  if (!atLeast(process.versions.node, [22, 18, 0])) {
    throw new Error(`Landmines requires Node >=22.18.0 (found ${process.versions.node})`);
  }
}
