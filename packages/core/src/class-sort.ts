const GRADE_ORDER: Record<string, number> = {
  X: 10,
  XI: 11,
  XII: 12,
};

/**
 * Mengurutkan nama kelas secara natural (X.1, X.2, ..., X.10, X.11, XI.1, ..., XII.11).
 */
export function naturalSortClassNames(a: string, b: string): number {
  const [gradeA, numAStr] = a.split('.');
  const [gradeB, numBStr] = b.split('.');
  const gA = GRADE_ORDER[gradeA] ?? 99;
  const gB = GRADE_ORDER[gradeB] ?? 99;
  if (gA !== gB) return gA - gB;

  const nA = Number(numAStr);
  const nB = Number(numBStr);
  if (Number.isFinite(nA) && Number.isFinite(nB) && nA !== nB) {
    return nA - nB;
  }
  return a.localeCompare(b, 'id');
}
