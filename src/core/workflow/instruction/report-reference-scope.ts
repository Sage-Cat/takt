/** Evaluate candidates lazily in order: current scope, exact snapshot, then parent scopes from nearest to the run root. */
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
