import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { createDefaultTimetableScenario, normalizeTimetableScenario, optimizeTimetable } from '../src/lib/smartTimetable';
import { auditTimetableSolution } from '../src/lib/smartTimetableAudit';
import { BASELINE_SHEET, importTimetableBaseline, type TimetableImportRow } from '../src/lib/smartTimetableImport';
import { diffTimetableBaseline, normalizeBaseline } from '../src/lib/timetableBaseline';
import { planTimetableAgentBatch } from '../src/lib/timetableAgent';
import { createTimetableWorkbook } from '../src/lib/timetableExcel';
import { applyEducationConfiguration, createEducationConfiguration } from '../src/lib/timetableEducation';

const old = [
  { 'Thứ': 'T2', 'Tiết': 1, 'Lớp': '8A', 'Môn': 'Toán', 'Giáo viên': 'Cô Hương' },
  { 'Thứ': 'Thứ Tư', 'Tiết': 2, 'Lớp': '8A', 'Môn': 'Toán', 'Giáo viên': 'Cô Hương' },
  { 'Thứ': 7, 'Tiết': 1, 'Lớp': '8A', 'Môn': 'Tin học', 'Giáo viên': 'Thầy Tuấn' },
];
const scenario = importTimetableBaseline(old, createDefaultTimetableScenario());
assert.equal(scenario.daysPerWeek, 6);
assert.equal(scenario.baseline?.length, 3);
assert.equal(scenario.assignments.find(a => a.teacherId === scenario.teachers[0].id)?.periodsPerWeek, 2);
assert.throws(() => importTimetableBaseline([...old, old[0]], scenario), /tiết lặp/);
assert.throws(() => importTimetableBaseline([{ ...old[0], 'Thứ': 'T8' }], scenario), /dòng 2/);
assert.throws(() => importTimetableBaseline(old, scenario, [{ ...old[0], 'Giáo viên': 'Cô Mai' }]), /không ghép được/);
assert.equal(normalizeBaseline([null, {}, ...scenario.baseline!, scenario.baseline![0]]).length, 3);

for (const source of [
  scenario,
  applyEducationConfiguration(scenario, createEducationConfiguration('lower-secondary'), false),
]) {
  const base = normalizeTimetableScenario({ ...source, daysPerWeek: 6 });
  const normal = optimizeTimetable(base, [], 30);
  assert.equal(auditTimetableSolution(base, normal).valid, true);
  assert.equal(diffTimetableBaseline(base.baseline!, normal.entries).kept, 3);

  const oldJson = JSON.stringify(base);
  const batch = planTimetableAgentBatch('Cô Hương nghỉ thứ Hai tiết 1\nThầy Tuấn nghỉ thứ Ba tiết 2', base, normal);
  assert.equal(batch.status, 'ready', batch.details.join(' '));
  assert.equal(JSON.stringify(base), oldJson);
  const unclear = planTimetableAgentBatch('Cô Hương nghỉ thứ Hai tiết 1\nsắp lịch tốt hơn', base, normal);
  assert.equal(unclear.status, 'unsupported');
  assert.equal(unclear.nextScenario, undefined);
  const revised = optimizeTimetable(batch.nextScenario!, [], 30);
  const checked = auditTimetableSolution(batch.nextScenario!, revised);
  assert.equal(checked.valid && checked.complete, true, checked.errors.join(' '));
  const diff = diffTimetableBaseline(base.baseline!, revised.entries);
  assert.equal(diff.kept, 2);
  assert.equal(diff.vacatedOldSlots[0].dayIndex, 0);
  assert.equal(diff.outsideOldSlots.length, 1);

  const invalid = { ...batch.nextScenario!, teachers: base.teachers.map(t => ({ ...t, unavailableSlots: Array.from({length: 6 * base.periodsPerDay}, (_, n) => `${Math.floor(n / base.periodsPerDay)}:${n % base.periodsPerDay + 1}`) })) };
  assert.equal(auditTimetableSolution(invalid, optimizeTimetable(invalid, [], 15)).complete, false);
}

const workbook = createTimetableWorkbook(scenario, optimizeTimetable(scenario));
const read = (name: string) => XLSX.utils.sheet_to_json<TimetableImportRow>(workbook.Sheets[name]);
const roundTrip = importTimetableBaseline(read(BASELINE_SHEET), scenario, read('Phan cong'));
assert.equal(roundTrip.baseline?.length, 3);
assert.equal(auditTimetableSolution(roundTrip, optimizeTimetable(roundTrip)).valid, true);
console.info('Timetable baseline: import, Excel roundtrip, both solvers, batch preview and independent audit passed.');
