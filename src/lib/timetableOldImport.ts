import { scenarioFromAssignmentRows, type TimetableImportRow } from './smartTimetableImport';
import { auditTimetableSolution } from './smartTimetableAudit';
import { timetableMetrics } from './smartTimetableResources';
import type { ScheduleEntry, TimetableScenario, TimetableSolution } from './smartTimetable';

type Matrix = unknown[][];
export interface OldLesson { day: number; period: number; classroom: string; subject: string; teacher: string; room: string; source: string }
export interface OldTimetablePreview { scenario: TimetableScenario; solution: TimetableSolution; lessons: OldLesson[]; warnings: string[] }
const str = (v: unknown) => String(v ?? '').trim();
const fold = (v: unknown) => str(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export const isCommonPeriod = (subject: string) => fold(subject) === 'chao co';
export const isTeacherOptionalPeriod = (subject: string) => ['chao co','tu doc tv','tu doc tieng viet'].includes(fold(subject));
const nameKey = (v: string) => v.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
const lessonKey = (l: Pick<OldLesson,'classroom'|'subject'|'teacher'|'room'>) => JSON.stringify([l.classroom,l.subject,l.teacher,l.room].map(nameKey));
const classHeader = (v: unknown) => /^(?:lop )?(?:[1-9]|1[0-2])\s*[a-z][a-z0-9 ]*$/.test(fold(v));
const cleanClass = (v: unknown) => str(v).replace(/^lớp\s+/i, '');
const dayOf = (v: unknown): number => {
  const x = fold(v).replace(/ /g,'');
  return ['2','3','4','5','6','7'].includes(x) ? Number(x)-2 : ({t2:0,thu2:0,thuhai:0,t3:1,thu3:1,thuba:1,t4:2,thu4:2,thutu:2,thubon:2,t5:3,thu5:3,thunam:3,t6:4,thu6:4,thusau:4,t7:5,thu7:5,thubay:5,cn:6,chunhat:6} as Record<string,number>)[x] ?? -1;
};
const col = (row: unknown[], labels: string[]) => row.findIndex(v => labels.includes(fold(v)));
const subjectLabels=['mon','mon hoc','subject'];
const teacherLabels=['giao vien','gv','teacher'];
const dayLabels=['thu','ngay','day'];
const periodLabels=['tiet','tiet hoc','period'];
const classLabels=['lop','lop hoc','class'];
const sessionLabels=['buoi','session'];
const roomLabels=['phong','phong hoc','room'];
const isBlank = (v: unknown) => !str(v) || ['-','–','—'].includes(str(v)) || ['nghi','trong'].includes(fold(v));

/** Strict parsing: never infer a missing teacher from a subject or discard ambiguous nonempty cells. */
export function parseOldTimetableMatrix(matrix: Matrix, base: TimetableScenario, numbering: 'absolute'|'session', sheet = 'Bảng'): OldLesson[] | null {
  const index = matrix.findIndex(row => col(row,dayLabels)>=0 && col(row,periodLabels)>=0 && (row.some(classHeader) || (col(row,classLabels)>=0 && col(row,subjectLabels)>=0 && col(row,teacherLabels)>=0)));
  if (index<0) return null;
  const header=matrix[index], d=col(header,dayLabels), p=col(header,periodLabels), b=col(header,sessionLabels), c=col(header,classLabels), m=col(header,subjectLabels), t=col(header,teacherLabels), r=col(header,roomLabels);
  const long=c>=0 && m>=0 && t>=0;
  const classes=header.map((v,i)=>({name:cleanClass(v),i})).filter(x=>classHeader(header[x.i]));
  if (!long && !classes.length) throw new Error(sheet+': chưa thấy cột lớp.');
  if (!long && new Set(classes.map(x=>nameKey(x.name))).size!==classes.length) throw new Error(sheet+': trùng tiêu đề lớp.');
  if (!long && header.some((v,i)=>str(v) && ![d,p,b].includes(i) && !classes.some(x=>x.i===i))) throw new Error(sheet+': có cột chưa nhận diện. Chỉ giữ Thứ, Buổi, Tiết và các lớp.');
  if(numbering==='session' && b<0) throw new Error(sheet+': cần cột Buổi để sử dụng tiết đánh số lại theo buổi.');
  let day=-1, session='', previousPeriod=0;
  const lessons:OldLesson[]=[];
  const fail=(row:number,message:string):never=>{throw new Error(sheet+' · dòng '+(row+1)+': '+message);};
  for(let i=index+1;i<matrix.length;i++){
    const row=matrix[i];
    if(!row.some(v=>str(v)))continue;
    if(col(row,dayLabels)===d && col(row,periodLabels)===p) continue;
    if(str(row[d])){const nd=dayOf(row[d]);if(nd<0)fail(i,'Không nhận diện được thứ: '+str(row[d]));if(nd!==day){session='';previousPeriod=0;}day=nd;}
    if(b>=0 && str(row[b])){session=fold(row[b]);if(!['sang','chieu','toi'].includes(session))fail(i,'Buổi không hợp lệ.');}
    const rawPeriod=str(row[p]).replace(/^tiết\s*/i,'');
    if(day<0 || !/^\d{1,2}$/.test(rawPeriod))fail(i,'Thiếu thứ hoặc tiết hợp lệ.');
    const n=Number(rawPeriod), morning=base.morningPeriods??5, afternoon=base.afternoonPeriods??base.periodsPerDay-morning;
    if(numbering==='session'&&!session)fail(i,'Thiếu buổi.');
    if(numbering==='session'&&session==='sang'&&n>morning || numbering==='session'&&session==='chieu'&&n>afternoon)fail(i,'Tiết vượt số tiết của buổi; kiểm tra cấu hình.');
    const period=n+(numbering==='session'?(session==='chieu'?morning:session==='toi'?morning+afternoon:0):0);
    if(n<1||period>20)fail(i,'Tiết vượt giới hạn 1–20.');
    if(!long && previousPeriod && period<=previousPeriod)fail(i,'Tiết lặp/đảo thứ tự; kiểm tra chế độ đánh số theo buổi.');
    previousPeriod=period;
    if(b>=0&&session){const expected=period<=morning?'sang':period<=morning+afternoon?'chieu':'toi';if(expected!==session)fail(i,'Tiết không khớp buổi; chọn cách đánh số và khung tiết đúng.');}
    const push=(classroom:string,subject:string,teacher:string,room:string,source:string)=>{
      if(!classroom||!subject||(!teacher&&!isTeacherOptionalPeriod(subject)))fail(i,'Thiếu lớp, môn hoặc giáo viên ở '+source+'.');
      if(isCommonPeriod(subject))teacher='';
      lessons.push({day,period,classroom,subject,teacher,room,source});
    };
    if(!long && row.some((v,j)=>!isBlank(v)&&![d,p,b].includes(j)&&!classes.some(x=>x.i===j)))fail(i,'Có nội dung ngoài cột lớp được nhận diện.');
    if(long){if([row[c],row[m],row[t]].every(isBlank))continue;push(cleanClass(row[c]),str(row[m]),str(row[t]),r<0?'':str(row[r]),'dòng '+(i+1));}
    else for(const x of classes){
      const raw=str(row[x.i]);if(isBlank(raw))continue;
      if(raw.includes('\n\n'))fail(i,'Nhiều tiết/nhóm trong ô '+x.name+'; hãy dùng bảng từng tiết.');
      let parts=raw.split(/\s*·\s*|\r?\n|\s+[-–]\s+/).map(str).filter(Boolean);
      if(parts.length===1){const match=/^(.+?)\s*\(([^()]+)\)$/.exec(raw);if(match)parts=[str(match[1]),str(match[2])];}
      if((parts.length<2&&!isTeacherOptionalPeriod(parts[0]||''))||parts.length>3||parts.some(v=>v.includes('+')))fail(i,'Ô '+x.name+' chưa rõ Môn · Giáo viên [· Phòng]: '+raw);
      push(x.name,parts[0],parts[1]||'',parts[2]||'',sheet+'!'+(i+1)+' / '+x.name);
    }
  }
  return lessons;
}

export function buildOldTimetable(lessons: OldLesson[], base: TimetableScenario, officialRows?: TimetableImportRow[]): OldTimetablePreview {
  lessons=lessons.map(l=>isCommonPeriod(l.subject)?{...l,teacher:''}:l);
  if(!lessons.length)throw new Error('Không tìm thấy tiết học. Cần bảng có Thứ, Tiết, Lớp, Môn và Giáo viên.');
  if(lessons.length>10000)throw new Error('Tệp vượt 10.000 tiết.');
  const slots=new Set<string>(), group=new Map<string,OldLesson[]>();
  for(const field of ['classroom','subject','teacher','room'] as const){const seen=new Map<string,string>();for(const l of lessons){const value=l[field];if(!value)continue;const normalized=fold(value),prior=seen.get(normalized);if(prior&&nameKey(prior)!==nameKey(value))throw new Error('Tên có dấu/viết tắt không nhất quán: '+prior+' / '+value+'. Hãy chuẩn hóa trước khi nhập.');seen.set(normalized,value);}}
  for(const l of lessons){
    const slot=JSON.stringify([nameKey(l.classroom),l.day,l.period]);if(slots.has(slot))throw new Error('Trùng ô lớp '+l.classroom+' tại '+l.source+'. Không tự gộp tiết.');
    slots.add(slot);
    const k=lessonKey(l);group.set(k,[...(group.get(k)||[]),l]);
  }
  const rows:TimetableImportRow[]=[...group.values()].map(g=>({Lớp:g[0].classroom,Môn:g[0].subject,'Giáo viên':g[0].teacher,Phòng:g[0].room,'Tiết/tuần':g.length,'Tối đa/ngày':base.periodsPerDay,'Tiết đôi':1,
    'Cấp':(()=>{const n=Number(g[0].classroom.match(/^\d{1,2}/)?.[0]);return n>=10?'THPT':n>=6?'THCS':n>=1?'Tiểu học':'';})()}));
  const maxDay=Math.max(...lessons.map(l=>l.day)),maxPeriod=Math.max(...lessons.map(l=>l.period));
  if(maxPeriod>base.periodsPerDay || maxDay>=(base.daysPerWeek||5))throw new Error('TKB vượt khung ngày/tiết đã chọn. Hãy chỉnh Cấu hình → Ngày học / Buổi học trước khi nhập.');
  const seed={...base,teachers:[],classes:[],subjects:[],rooms:[],assignments:[],grades:[],campuses:[],studentGroups:[],lessonGroups:[],examRoomPlan:undefined,week12RulesEnabled:false,week12TeacherRemaps:undefined,week12FrozenStarts:undefined,week12MondayAfternoonSnapshot:undefined};
  let scenario=scenarioFromAssignmentRows(officialRows||rows,seed);
  if(!officialRows){
    // Observed load is not a declaration of limits. Do not invent teacher maxima or locked periods.
    scenario={...scenario,teachers:scenario.teachers.map(t=>({...t,maxPeriodsPerDay:undefined,maxConsecutivePeriods:undefined,level:new Set(scenario.assignments.filter(a=>a.teacherId===t.id).map(a=>scenario.classes.find(c=>c.id===a.classId)?.level)).size>1?'Liên cấp':t.level}))};
  }
  const byKey=new Map<string,typeof scenario.assignments[number]>();
  const name=(items:{id:string;name:string}[],id?:string)=>items.find(x=>x.id===id)?.name||'';
  for(const a of scenario.assignments){
    if(a.additionalClassIds?.length||a.additionalTeacherIds?.length||a.studentGroupId||a.additionalStudentGroupIds?.length||a.blockSize!==1||a.campusId||a.startWeek!==undefined||a.endWeek!==undefined||a.weekPattern==='odd'||a.weekPattern==='even')throw new Error('Bản nhập này chưa hỗ trợ PCCM ghép/nhóm, tiết đôi hoặc theo tuần; không tự làm mất ràng buộc.');
    const k=lessonKey({classroom:name(scenario.classes,a.classId),subject:name(scenario.subjects,a.subjectId),teacher:name(scenario.teachers,a.teacherId),room:name(scenario.rooms,a.roomId)});
    if(byKey.has(k))throw new Error('Phân công trùng lớp/môn/giáo viên/phòng; cần mã phân công rõ ràng.');byKey.set(k,a);
  }
  const entries:ScheduleEntry[]=[];const counts=new Map<string,number>();
  for(const l of lessons){
    const a=byKey.get(lessonKey(l));if(!a)throw new Error('TKB và phân công không khớp: '+l.classroom+' / '+l.subject+' / '+l.teacher+'.');
    const i=counts.get(a.id)||0;counts.set(a.id,i+1);
    if(i>=a.periodsPerWeek)throw new Error('TKB cũ có nhiều tiết hơn PCCM: '+l.classroom+' / '+l.subject+'.');
    const id='baseline-'+entries.length;
    entries.push({id,assignmentId:a.id,classId:a.classId,teacherId:a.teacherId,subjectId:a.subjectId,roomId:a.roomId,dayIndex:l.day,period:l.period,blockId:id,meetingIndex:i});
  }
  // A school-wide assembly occupies all imported classes and all real teachers once.
  // Do not infer other common subjects from identical lesson names.
  const commonAssignments=scenario.assignments.filter(a=>isCommonPeriod(name(scenario.subjects,a.subjectId)));
  if(commonAssignments.length){
    const commonIds=new Set(commonAssignments.map(a=>a.id));
    const grouped=new Map<string,ScheduleEntry[]>();
    for(const e of entries.filter(e=>commonIds.has(e.assignmentId))){const key=`${e.dayIndex}:${e.period}`;grouped.set(key,[...(grouped.get(key)||[]),e]);}
    if(commonAssignments.some(a=>(counts.get(a.id)||0)!==a.periodsPerWeek))throw new Error('PCCM Chào cờ chưa khớp lịch gốc.');
    for(const [key,items] of grouped){
      const first=items[0];
      if(entries.some(e=>!commonIds.has(e.assignmentId)&&e.dayIndex===first.dayIndex&&e.period===first.period))throw new Error('Chào cờ toàn trường trùng tiết khác tại '+key+'.');
      if(items.some(e=>e.subjectId!==first.subjectId||e.roomId!==first.roomId))throw new Error('Chào cờ có môn/phòng không thống nhất tại '+key+'.');
    }
    scenario={...scenario,assignments:scenario.assignments.filter(a=>!commonIds.has(a.id))};
    for(let i=entries.length-1;i>=0;i--)if(commonIds.has(entries[i].assignmentId))entries.splice(i,1);
    for(const [key,items] of grouped){
      const first=items[0], source=commonAssignments.find(a=>a.id===first.assignmentId)!;
      const id='common-'+key, additionalClassIds=scenario.classes.filter(c=>c.id!==first.classId).map(c=>c.id), additionalTeacherIds=scenario.teachers.map(t=>t.id);
      scenario.assignments.push({...source,id,teacherId:'',periodsPerWeek:1,maxPerDay:1,blockSize:1,fixedStartSlots:[key],additionalClassIds,additionalTeacherIds});
      entries.push({...first,id,assignmentId:id,teacherId:'',blockId:id,meetingIndex:0,locked:true,additionalClassIds,additionalTeacherIds});
      counts.set(id,1);
    }
  }
  if(scenario.classes.some(c=>scenario.education&&!scenario.education.levels.includes(c.level)))throw new Error('Có lớp ngoài cấp đã chọn; hãy chọn đúng loại TKB (ví dụ Tiểu học + THCS).');
  for(const items of [scenario.classes,scenario.teachers,scenario.subjects,scenario.rooms])if(new Set(items.map(x=>x.id)).size!==items.length)throw new Error('Tên đối tượng tạo mã trùng; cần phân biệt rõ trong tệp.');
  const quality=timetableMetrics(scenario,entries);
  const warnings=[officialRows?'Định mức lấy từ PCCM đã tải.':'Số tiết suy ra từ TKB cũ, chưa phải PCCM chính thức. Cần đối chiếu và bổ sung quy định.', 'Không suy đoán tiết khóa, tiết đôi, ngày nghỉ hoặc giờ làm việc từ ô trống. Kiểm tra cấu hình giờ và ràng buộc trước khi xếp.'];
  const solution:TimetableSolution={entries,teachingWeek:scenario.education?.activeWeek,generatedAt:new Date().toISOString(),score:0,diagnostics:{quality,teacherGaps:quality.teacherGaps,hardConflicts:[],warnings,preflight:[],unscheduled:scenario.assignments.map(a=>({assignmentId:a.id,remaining:a.periodsPerWeek-(counts.get(a.id)||0),reason:'Tiết mới trong PCCM chưa có trong TKB cũ.'})).filter(x=>x.remaining>0)}};
  const report=auditTimetableSolution(scenario,solution);
  solution.diagnostics.hardConflicts=report.errors;
  return {scenario,solution,lessons,warnings:[...warnings,...report.errors,...report.warnings]};
}
