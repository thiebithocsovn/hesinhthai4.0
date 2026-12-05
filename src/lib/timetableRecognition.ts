import type { OldLesson } from './timetableOldImport';
export interface TimetableRecognition { lessons:OldLesson[]; issues:string[] }
const clean=(v:unknown,max:number)=>{if(typeof v!=='string'||v.length>max)throw new Error('AI trả dữ liệu chữ không đúng định dạng.');return v.trim();};
// A positively identified empty cell is not a lesson. Unreadable cells remain issues.
const foldBlank=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').toLowerCase().trim();
const explicitBlank=(v:string)=>/^(?:o\s+)?(?:trong|rong|khong co tiet(?: hoc)?|khong hoc|nghi|[-–—])(?:\s+(?:buoi\s+)?(?:sang|chieu|toi))?$/.test(foldBlank(v));
const blankCellIssue=(v:string)=>{
  const normalized=foldBlank(v);
  const message=normalized.includes(':')?normalized.slice(normalized.lastIndexOf(':')+1).trim():normalized;
  return /^(?:o\s+)?(?:trong|rong)(?:\s*[,;.-]?\s*(?:khong xac dinh duoc tiet(?:\s+(?:sang|chieu|toi))?|khong co tiet(?: hoc)?|khong hoc))?[.!]?$/.test(message);
};
const blankLesson=(l:OldLesson)=>{
  if(l.teacher||l.room)return false;
  if(l.subject&&!explicitBlank(l.subject))return false;
  if(explicitBlank(l.subject))return true;
  return blankCellIssue(l.source)||explicitBlank(l.source);
};
/** Strict boundary for model output; only omit cells positively identified as empty. */
export function decodeTimetableRecognition(raw:unknown):TimetableRecognition{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('AI không trả cấu trúc TKB hợp lệ.');
  const x=raw as Record<string,unknown>;
  if(!Array.isArray(x.lessons)||!Array.isArray(x.issues)||x.lessons.length>10000||x.issues.length>1000)throw new Error('AI trả danh sách không hợp lệ.');
  const issues=x.issues.map(v=>clean(v,1000)).filter(v=>Boolean(v)&&!blankCellIssue(v));
  const lessons=x.lessons.flatMap((row,i):OldLesson[]=>{
    if(!Array.isArray(row)||row.length!==7)throw new Error('Dòng nhận diện '+(i+1)+' không đúng 7 trường.');
    const [day,period,classroom,subject,teacher,room,source]=row;
    if(!Number.isInteger(day)||day<0||day>6||!Number.isInteger(period)||period<1||period>20)throw new Error('Dòng '+(i+1)+' chưa rõ thứ hoặc tiết.');
    const l={day,period,classroom:clean(classroom,120),subject:clean(subject,160),teacher:clean(teacher,160),room:clean(room,120),source:clean(source,300)};
    if(blankLesson(l))return [];
    if(!l.classroom||!l.subject||!l.teacher||!l.source)issues.push('Dòng '+(i+1)+' chưa đủ lớp, môn, giáo viên hoặc vị trí nguồn.');
    return [l];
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

/** Classify only connection failures, never malformed model output, without exposing raw API errors. */
export function timetableAiConnectionFailure(error:unknown):{message:string;retry:boolean}{
  const e=error&&typeof error==='object'?error as {code?:unknown;message?:unknown;status?:unknown}:{};
  const detail=(String(e.code??'')+' '+String(e.message??'')).toLowerCase();
  const status=Number(e.status??0);
  if(/app.?check|recaptcha|attestation|missing.*token|invalid.*token/.test(detail))return {message:'Dịch vụ AI chưa xác minh được tên miền. Quản trị viên cần kiểm tra Firebase App Check cho website. Giáo viên không cần nhập khóa.',retry:false};
  if(status===429||/429|quota|resource.exhausted|rate.limit|too many requests/.test(detail))return {message:'Dịch vụ AI đang hết hạn mức. Vui lòng thử lại sau hoặc báo quản trị viên kiểm tra hạn mức Firebase AI Logic.',retry:false};
  if(status===404||/404|model.*not.found|unsupported.model|not.found.*model/.test(detail))return {message:'Model AI hệ thống chưa khả dụng. Quản trị viên cần kiểm tra cấu hình Gemini; không cần nhập API key.',retry:false};
  if(status===401||status===403||/401|403|permission.denied|unauthenticated|api.*not.*enabled|service.disabled|api.key/.test(detail))return {message:'Dịch vụ AI chưa được cấp quyền ở cấp hệ thống. Quản trị viên cần kiểm tra Firebase AI Logic và cấu hình bảo mật; giáo viên không cần kết nối hoặc cấp khóa.',retry:false};
  if(/timeout|hết thời gian/.test(detail))return {message:'AI chưa phản hồi trong thời hạn xử lý. Thử lại với PDF ít trang hơn hoặc ảnh rõ nét. Tệp đang chọn vẫn được giữ.',retry:false};
  if(status===500||status===502||status===503||status===504||/failed to fetch|network|fetch.error|unavailable|503|502|504/.test(detail))return {message:'Kết nối AI tạm thời gián đoạn. Kiểm tra mạng hoặc thử lại. Tệp đang chọn vẫn được giữ.',retry:true};
  return {message:'Dịch vụ AI chưa xử lý được yêu cầu. Quản trị viên cần kiểm tra Firebase AI Logic. Tệp đang chọn vẫn được giữ.',retry:false};
}
