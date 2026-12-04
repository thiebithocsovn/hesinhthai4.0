import type { ScheduleEntry, TimetableSolution } from './smartTimetable.js';

// Match an assignment at the same class/môn and day/period, regardless of generated entry ID.
export const baselineKey = (entry: Pick<ScheduleEntry, 'assignmentId' | 'classId' | 'subjectId' | 'dayIndex' | 'period'>): string =>
  JSON.stringify([entry.assignmentId, entry.classId, entry.subjectId, entry.dayIndex, entry.period]);
export function retainedPeriods(entries: ScheduleEntry[], baseline: Set<string>): number {
  return new Set(entries.map(baselineKey).filter(k => baseline.has(k))).size;
}
export function preferTimetable(candidate: TimetableSolution, best: TimetableSolution, baseline: Set<string>): boolean {
  const rank = (s: TimetableSolution) => [s.diagnostics.hardConflicts.length,
    s.diagnostics.unscheduled.reduce((sum, item) => sum + item.remaining, 0),
    -retainedPeriods(s.entries, baseline), s.score];
  const a = rank(candidate), b = rank(best);
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}
