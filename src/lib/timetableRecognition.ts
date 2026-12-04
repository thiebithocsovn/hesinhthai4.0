import type { OldLesson } from './timetableOldImport';
export interface TimetableRecognition { lessons:OldLesson[]; issues:string[] }
const clean=(v:unknown,max:number)=>{if(typeof v!=='string'||v.length>max)throw new Error('AI trả dữ liệu chữ không đúng định dạng.');return v.trim();};
/** Strict boundary for untrusted model output; never drop rows or auto-fill unreadable values. */
export function decodeTimetableRecognition(raw:unknown):TimetableRecognition{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('AI không trả cấu trúc TKB hợp lệ.');
  const x=raw as Record<string,unknown>;
  if(!Array.isArray(x.lessons)||!Array.isArray(x.issues)||x.lessons.length>10000||x.issues.length>1000)throw new Error('AI trả danh sách không hợp lệ.');
  const issues=x.issues.map(v=>clean(v,1000)).filter(Boolean);
  const lessons=x.lessons.map((row,i):OldLesson=>{
    if(!Array.isArray(row)||row.length!==7)throw new Error('Dòng nhận diện '+(i+1)+' không đúng 7 trường.');
    const [day,period,classroom,subject,teacher,room,source]=row;
    if(!Number.isInteger(day)||day<0||day>6||!Number.isInteger(period)||period<1||period>20)throw new Error('Dòng '+(i+1)+' chưa rõ thứ hoặc tiết.');
    const l={day,period,classroom:clean(classroom,120),subject:clean(subject,160),teacher:clean(teacher,160),room:clean(room,120),source:clean(source,300)};
    if(!l.classroom||!l.subject||!l.teacher||!l.source)issues.push('Dòng '+(i+1)+' chưa đủ lớp, môn, giáo viên hoặc vị trí nguồn.');
    return l;
  });
  if(!lessons.length)issues.push('AI chưa nhận diện được tiết học nào.');
  return {lessons,issues};
}
export function validateReviewedLessons(lessons:OldLesson[]):void{
  if(!lessons.length||lessons.length>10000)throw new Error('Cần có 1–10.000 tiết.');
  for(const [i,l] of lessons.entries()){
    if(!Number.isInteger(l.day)||l.day<0||l.day>6||!Number.isInteger(l.period)||l.period<1||l.period>20||!l.classroom.trim()||!l.subject.trim()||!l.teacher.trim()||!l.source.trim())throw new Error('Dòng '+(i+1)+' còn thiếu dữ liệu hoặc có ngày/tiết không hợp lệ.');
  }
}

/** Fill only a blank teacher when the exact class/subject (and stated room) uniquely identifies a PCCM row. */
export function completeTeachersFromAssignments(recognition:TimetableRecognition,rows:Record<string,unknown>[]):TimetableRecognition{
  const key=(v:unknown)=>String(v??'').normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase('vi');
  const issues=[...recognition.issues];
  const lessons=recognition.lessons.map((l,i)=>{
    if(l.teacher||!l.classroom||!l.subject)return l;
    const matches=rows.filter(r=>key(r['Lớp'])===key(l.classroom)&&key(r['Môn'])===key(l.subject)&&(!l.room||key(r['Phòng'])===key(l.room)));
    if(matches.length!==1||typeof matches[0]['Giáo viên']!=='string'||!String(matches[0]['Giáo viên']).trim())return l;
    const teacher=String(matches[0]['Giáo viên']).trim();
    issues.push('Dòng '+(i+1)+': bổ sung GV '+teacher+' từ đúng một dòng PCCM; cần xác nhận.');
    return {...l,teacher,source:l.source+' | Đối chiếu PCCM: '+teacher};
  });
  return {lessons,issues};
}
