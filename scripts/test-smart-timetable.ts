import assert from 'node:assert/strict';
import {
  activeTimetableDays,
  analyzeTimetableScenario,
  createDefaultTimetableScenario,
  optimizeTimetable,
  timetableSlotKey,
} from '../src/lib/smartTimetable';
import { scenarioFromAssignmentRows } from '../src/lib/smartTimetableImport';

function assertNoResourceCollisions(entries: ReturnType<typeof optimizeTimetable>['entries']): void {
  const classSlots = new Set<string>();
  const teacherSlots = new Set<string>();
  const roomSlots = new Set<string>();
  for (const entry of entries) {
    const slot = timetableSlotKey(entry.dayIndex, entry.period);
    const classKey = `${entry.classId}:${slot}`;
    const teacherKey = `${entry.teacherId}:${slot}`;
    assert.ok(!classSlots.has(classKey), `Class collision at ${classKey}`);
    assert.ok(!teacherSlots.has(teacherKey), `Teacher collision at ${teacherKey}`);
    classSlots.add(classKey);
    teacherSlots.add(teacherKey);
    if (entry.roomId) {
      const roomKey = `${entry.roomId}:${slot}`;
      assert.ok(!roomSlots.has(roomKey), `Room collision at ${roomKey}`);
      roomSlots.add(roomKey);
    }
  }
}

const scenario = createDefaultTimetableScenario();
assert.equal(activeTimetableDays(scenario).length, 5, 'Default linked school uses five teaching days.');
assert.equal(analyzeTimetableScenario(scenario).length, 0, 'Default sample must pass preflight feasibility checks.');

const first = optimizeTimetable(scenario, [], 220);
assert.equal(first.diagnostics.unscheduled.reduce((sum, item) => sum + item.remaining, 0), 0, 'The linked-school sample should schedule every required lesson.');
assert.equal(first.diagnostics.hardConflicts.length, 0, 'The generated timetable must not contain hard conflicts.');
assertNoResourceCollisions(first.entries);

const fixedHomeroom = first.entries.find(entry => entry.assignmentId === 'a13');
assert.ok(fixedHomeroom, 'Fixed homeroom lesson must be present.');
assert.equal(fixedHomeroom?.dayIndex, 4, 'Fixed homeroom lesson remains on Friday.');
assert.equal(fixedHomeroom?.period, 5, 'Fixed homeroom lesson remains in period 5.');
assert.equal(fixedHomeroom?.fixed, true, 'Fixed lesson is marked as fixed.');

const ictBlock = first.entries.filter(entry => entry.assignmentId === 'a4').sort((a, b) => a.period - b.period);
assert.equal(ictBlock.length, 2, 'Primary ICT assignment produces a two-period block.');
assert.equal(ictBlock[0].dayIndex, ictBlock[1].dayIndex, 'Block lessons remain on the same day.');
assert.equal(ictBlock[1].period, ictBlock[0].period + 1, 'Block lessons are consecutive.');

const lockedBlockSeed = first.entries.find(entry => entry.blockId && !entry.fixed);
assert.ok(lockedBlockSeed, 'A generated block entry should exist for lock testing.');
const lockedBlockEntries = first.entries.filter(entry => entry.blockId === lockedBlockSeed?.blockId).map(entry => ({ ...entry, locked: true }));
const second = optimizeTimetable(scenario, lockedBlockEntries, 120);
for (const locked of lockedBlockEntries) {
  assert.ok(second.entries.some(entry => entry.assignmentId === locked.assignmentId && entry.dayIndex === locked.dayIndex && entry.period === locked.period && entry.locked === true), 'Locked block periods remain fixed after re-optimization.');
}
assertNoResourceCollisions(second.entries);

const constrainedScenario = createDefaultTimetableScenario();
const blockedTeacher = constrainedScenario.teachers.find(teacher => teacher.id === 'gv-tin');
assert.ok(blockedTeacher, 'Sample ICT teacher should exist.');
blockedTeacher.unavailableSlots = ['0:1', '0:2', '0:3', '1:1'];
const constrained = optimizeTimetable(constrainedScenario, [], 180);
for (const entry of constrained.entries.filter(item => item.teacherId === 'gv-tin')) {
  assert.ok(!blockedTeacher.unavailableSlots.includes(timetableSlotKey(entry.dayIndex, entry.period)), 'Teacher must never be scheduled in an unavailable slot.');
}
assertNoResourceCollisions(constrained.entries);

const sixDay = createDefaultTimetableScenario();
sixDay.daysPerWeek = 6;
assert.equal(activeTimetableDays(sixDay).length, 6, 'Six-day schools expose Saturday to the solver.');

const imported = scenarioFromAssignmentRows([
  {
    'Cấp': 'Tiểu học', 'Lớp': '5A', 'Môn': 'Tin học', 'Giáo viên': 'Thầy Tuấn', 'Cấp GV': 'Liên cấp',
    'Phòng': 'Phòng Tin học', 'Tiết/tuần': 2, 'Tối đa/ngày': 2, 'Tiết đôi': 'Có', 'Buổi': 'Sáng', 'Tiết ưu tiên': 'T3-2;T5-2',
  },
  {
    'Cấp': 'THCS', 'Lớp': '6A', 'Môn': 'Sinh hoạt lớp', 'Giáo viên': 'Cô Hương', 'GVCN': 'Có',
    'Tiết/tuần': 1, 'Tiết cố định': 'T6-5',
  },
  {
    'Cấp': 'THCS', 'Lớp': '7A', 'Môn': 'Hoạt động trải nghiệm', 'Giáo viên': 'Thầy Nam',
    'Tiết/tuần': 1, 'Tiết cố định': 'T2-1;T3-1;T4-1',
  },
]);
assert.equal(imported.classes.length, 3, 'Excel rows create three classes.');
assert.equal(imported.teachers.length, 3, 'Excel rows create three teachers.');
assert.equal(imported.assignments[0].blockSize, 2, 'Excel boolean block column becomes a double period.');
assert.deepEqual(imported.assignments[1].fixedStartSlots, ['4:5'], 'Vietnamese fixed-slot notation is parsed.');
assert.equal(imported.assignments[2].fixedStartSlots?.length, 3, 'Import preserves all declared fixed starts for explicit review.');
assert.ok(analyzeTimetableScenario(imported).some(issue => issue.includes('số tiết cố định vượt')), 'Surplus hard constraints are reported instead of silently relaxed.');
assert.equal(imported.classes.find(item => item.name === '6A')?.homeroomTeacherId, imported.teachers.find(item => item.name === 'Cô Hương')?.id, 'GVCN import links class and homeroom teacher.');

console.info(`Smart timetable v2: ${first.entries.length} periods scheduled, score ${first.score}, ${first.diagnostics.quality.teacherGaps} teacher gaps.`);

// Baseline-aware reoptimization must keep all placements when a known valid baseline can be reproduced.
const baselineReoptimized = optimizeTimetable(scenario, [], 220, first.entries);
const placementKeys = (entries: typeof first.entries) => entries.map(e => [e.assignmentId, e.classId, e.subjectId, e.dayIndex, e.period].join(':')).sort();
assert.deepEqual(placementKeys(baselineReoptimized.entries), placementKeys(first.entries));
assertNoResourceCollisions(baselineReoptimized.entries);

import { parseOldTimetableMatrix, buildOldTimetable } from '../src/lib/timetableOldImport';
const importBase={...scenario,education:undefined,daysPerWeek:6 as const,periodsPerDay:10,morningPeriods:5,afternoonPeriods:5};
const oldGrid=[['Thứ','Buổi','Tiết','6A','6B'],['Thứ Hai','Sáng',1,'Toán · Nguyễn Văn A','Văn · Trần Thị B'],['','Sáng',2,'Văn · Trần Thị B','Toán · Nguyễn Văn A'],['','Chiều',1,'Toán · Nguyễn Văn A','']];
const oldLessons=parseOldTimetableMatrix(oldGrid,importBase,'session')!;
assert.equal(oldLessons.length,5);
assert.equal(oldLessons[4].period,6);
const importedOld=buildOldTimetable(oldLessons,importBase);
assert.equal(importedOld.solution.entries.length,5);
assert.equal(importedOld.scenario.assignments.reduce((n,a)=>n+a.periodsPerWeek,0),5);
assert.equal(importedOld.solution.diagnostics.hardConflicts.length,0);
assert.throws(()=>parseOldTimetableMatrix(oldGrid,importBase,'absolute'));
assert.throws(()=>parseOldTimetableMatrix([['Thứ','Tiết','6A'],['T2',1,'Toán']],importBase,'absolute'));
assert.throws(()=>buildOldTimetable([...oldLessons,oldLessons[0]],importBase));
const longRows=[['Thứ','Tiết','Lớp','Môn','Giáo viên'],['T2',1,'6A','Toán','Nguyễn Văn A'],['T2',1,'6B','Văn','Trần Thị B']];
assert.equal(parseOldTimetableMatrix(longRows,importBase,'absolute')?.length,2);

import {decodeTimetableRecognition,validateReviewedLessons,completeTeachersFromAssignments} from '../src/lib/timetableRecognition';
const recognizedOld=decodeTimetableRecognition({lessons:[[0,1,'6A','Toán','GV A','','Trang 1, ô 6A']],issues:[]});
assert.equal(recognizedOld.lessons.length,1);
validateReviewedLessons(recognizedOld.lessons);
const unclearOld=decodeTimetableRecognition({lessons:[[0,1,'6A','Toán','','','Trang 1']],issues:[]});
assert.ok(unclearOld.issues.length);
assert.throws(()=>validateReviewedLessons(unclearOld.lessons));
assert.throws(()=>decodeTimetableRecognition({lessons:[[7,1,'6A','Toán','GV A','','Trang 1']],issues:[]}));
assert.throws(()=>decodeTimetableRecognition({lessons:[['0',1,'6A','Toán','GV A','','Trang 1']],issues:[]}));
assert.throws(()=>decodeTimetableRecognition({lessons:[],issues:'không đúng'}));

const pccmMatch={'Lớp':'6A','Môn':'Toán','Giáo viên':'GV A','Tiết/tuần':1};
assert.equal(completeTeachersFromAssignments(unclearOld,[pccmMatch]).lessons[0].teacher,'GV A');
assert.equal(completeTeachersFromAssignments(unclearOld,[pccmMatch,{...pccmMatch,'Giáo viên':'GV B'}]).lessons[0].teacher,'');

import {timetableAiConnectionFailure} from '../src/lib/timetableRecognition';
assert.equal(timetableAiConnectionFailure({status:429}).retry,false);
assert.equal(timetableAiConnectionFailure({status:403}).retry,false);
assert.equal(timetableAiConnectionFailure({message:'App Check token invalid'}).retry,false);
assert.equal(timetableAiConnectionFailure({status:503}).retry,true);
assert.equal(timetableAiConnectionFailure({message:'Failed to fetch'}).retry,true);
assert.equal(timetableAiConnectionFailure({message:'Gemini hết thời gian phản hồi.'}).retry,false);
assert.ok(timetableAiConnectionFailure({status:403}).message.includes('giáo viên không cần'));

 
// Shared assembly is one real event, not multiple teacher collisions.
// Self-reading preserves the source teacher or the explicitly empty field.
import {assignmentTeacherIds,assignmentClassIds} from '../src/lib/smartTimetableResources';
import {schoolBoardEntryText} from '../src/lib/timetableSchoolBoard';
import {auditTimetableSolution as auditSharedPeriods} from '../src/lib/smartTimetableAudit';
const sharedGrid=[['Thứ','Tiết','6A','6B','6C'],
  ['T2',1,'Chào cờ','Chào cờ','Chào cờ'],
  ['',2,'Tự đọc TV','Tự đọc TV · Thao','Tự đọc TV'],
  ['',3,'Toán · GV A','Văn · GV B','']];
const sharedLessons=parseOldTimetableMatrix(sharedGrid,importBase,'absolute')!;
const shared=buildOldTimetable(sharedLessons,importBase);
const assembly=shared.solution.entries.find(e=>e.assignmentId.startsWith('common-'))!;
assert.ok(assembly);
assert.equal(assembly.teacherId,'');
assert.equal(assignmentClassIds(assembly).length,3);
assert.equal(assignmentTeacherIds(assembly).length,3);
assert.equal(schoolBoardEntryText(shared.scenario,assembly),'Chào cờ');
assert.equal(shared.solution.entries.filter(e=>e.period===1).length,1);
const reading=shared.solution.entries.filter(e=>e.period===2);
assert.equal(reading.filter(e=>!e.teacherId).length,2);
assert.equal(reading.filter(e=>assignmentTeacherIds(e).length===1).length,1);
assert.equal(shared.scenario.teachers.length,3);
assert.equal(shared.solution.diagnostics.hardConflicts.length,0);
const rearranged=optimizeTimetable(shared.scenario,[],30,shared.solution.entries);
assert.ok(auditSharedPeriods(shared.scenario,rearranged).complete);
assert.ok(auditSharedPeriods(shared.scenario,rearranged).valid);
assert.ok(rearranged.entries.some(e=>e.assignmentId===assembly.assignmentId&&e.dayIndex===0&&e.period===1));
const sharedRecognized=decodeTimetableRecognition({lessons:[[0,1,'6A','Chào cờ','','','Trang 1'],[0,2,'6A','Tự đọc TV','','','Trang 1']],issues:[]});
assert.equal(sharedRecognized.issues.length,0);
validateReviewedLessons(sharedRecognized.lessons);
