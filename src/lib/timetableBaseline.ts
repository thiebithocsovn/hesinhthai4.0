import type { ScheduleEntry, TimetableSolution } from './smartTimetable';

export type TimetableBaselineEntry = Pick<ScheduleEntry, 'assignmentId' | 'dayIndex' | 'period'>;

export function baselineKey(assignmentId: string, dayIndex: number, period: number): string {
  return JSON.stringify([assignmentId, dayIndex, period]);
}

export function normalizeBaseline(value: unknown): TimetableBaselineEntry[] {
  if (!Array.isArray(value)) return [];
  const entries = new Map<string, TimetableBaselineEntry>();
  for (const row of value) {
    if (!row || typeof row.assignmentId !== 'string' || !row.assignmentId || !Number.isInteger(row.dayIndex) || row.dayIndex < 0 || row.dayIndex > 6 || !Number.isInteger(row.period) || row.period < 1 || row.period > 20) continue;
    const { assignmentId, dayIndex, period } = row;
    entries.set(baselineKey(assignmentId, dayIndex, period), { assignmentId, dayIndex, period });
  }
  return [...entries.values()];
}

export function baselineIndex(entries: readonly TimetableBaselineEntry[] = []): Set<string> {
  return new Set(entries.map(e => baselineKey(e.assignmentId, e.dayIndex, e.period)));
}

export function baselineOverlap(entries: readonly TimetableBaselineEntry[], reference: ReadonlySet<string>): number {
  let count = 0;
  for (const key of baselineIndex(entries)) if (reference.has(key)) count++;
  return count;
}

export function isBetterTimetable(candidate: TimetableSolution, best: TimetableSolution, reference: ReadonlySet<string>): boolean {
  if (!reference.size) return candidate.score < best.score;
  const difference = candidate.diagnostics.hardConflicts.length - best.diagnostics.hardConflicts.length;
  if (difference !== 0) return difference < 0;
  const missing = (s: TimetableSolution) => s.diagnostics.unscheduled.reduce((sum, x) => sum + x.remaining, 0);
  const missingDifference = missing(candidate) - missing(best);
  if (missingDifference !== 0) return missingDifference < 0;
  const kept = baselineOverlap(candidate.entries, reference) - baselineOverlap(best.entries, reference);
  return kept !== 0 ? kept > 0 : candidate.score < best.score;
}

export function diffTimetableBaseline(reference: readonly TimetableBaselineEntry[], current: readonly TimetableBaselineEntry[]) {
  const original = baselineIndex(reference);
  const next = baselineIndex(current);
  const outsideOldSlots = current.filter(e => !original.has(baselineKey(e.assignmentId, e.dayIndex, e.period)));
  const vacatedOldSlots = reference.filter(e => !next.has(baselineKey(e.assignmentId, e.dayIndex, e.period)));
  return { kept: original.size - vacatedOldSlots.length, total: original.size, outsideOldSlots, vacatedOldSlots };
}
