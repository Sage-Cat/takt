/** Now scope,exact snapshot,The order of the route from the last parent. Candidates evaluate delays. */
export function findReportInScopes<T>(
  current: () => T | undefined,
  snapshot: () => T | undefined,
  ancestors: Iterable<() => T | undefined>,
): T | undefined {
  const local = current();
  if (local !== undefined) return local;
  const exact = snapshot();
  if (exact !== undefined) return exact;
  for (const ancestor of ancestors) {
    const result = ancestor();
    if (result !== undefined) return result;
  }
  return undefined;
}
