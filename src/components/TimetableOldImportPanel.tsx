import { useRef, useState } from 'react';
import { FileDown, Bot } from 'lucide-react';
import { parseOldTimetableMatrix, buildOldTimetable, type OldLesson, type OldTimetablePreview } from '../lib/timetableOldImport';
import type { TimetableScenario } from '../lib/smartTimetable';
import { completeTeachersFromAssignments, validateReviewedLessons, type TimetableRecognition } from '../lib/timetableRecognition';
import type { TimetableImportRow } from '../lib/smartTimetableImport';

async function readMatrices(file:File):Promise<{name:string;rows:unknown[][]}[]> {
  if(file.size>15*1024*1024)throw new Error('Tệp tối đa 15 MB.');
  if(/\.docx$/i.test(file.name)){
    const {default:JSZip}=await import('jszip');
    const zip=await JSZip.loadAsync(await file.arrayBuffer());
    const xml=await zip.file('word/document.xml')?.async('string');
    if(!xml)throw new Error('Không đọc được bảng trong DOCX.');
    const doc=new DOMParser().parseFromString(xml,'application/xml');
    if(doc.getElementsByTagName('parsererror').length)throw new Error('XML Word lỗi.');
    const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const children=(node:Element,local:string)=>Array.from(node.children).filter(x=>x.namespaceURI===ns&&x.localName===local);
    return Array.from(doc.getElementsByTagNameNS(ns,'tbl')).filter(t=>!Array.from((function*(){for(let p=t.parentElement;p;p=p.parentElement)yield p;})()).some(p=>p.namespaceURI===ns&&p.localName==='tbl')).map((table,i)=>({name:'Bảng Word '+(i+1),rows:children(table,'tr').map(tr=>children(tr,'tc').flatMap(tc=>{
      const span=Number(tc.getElementsByTagNameNS(ns,'gridSpan')[0]?.getAttributeNS(ns,'val')||1);
      if(!Number.isInteger(span)||span<1||span>100)throw new Error('Word có ô gộp bất thường.');
      const value=children(tc,'p').map(p=>Array.from(p.getElementsByTagNameNS(ns,'*')).filter(t=>['t','br','cr','tab'].includes(t.localName)).map(t=>t.localName==='t'?t.textContent||'':'\n').join('')).join('\n').trim();
      return [value,...Array.from({length:span-1},()=> '')];
    }))}));
  }
  if(!/\.(xlsx|xls|csv)$/i.test(file.name))throw new Error('Hỗ trợ Excel, CSV, DOCX có bảng. PDF và ảnh chưa được nhận diện trực tiếp.');
  const XLSX=await import('xlsx');const w=XLSX.read(await file.arrayBuffer(),{type:'array'});
  return w.SheetNames.map(name=>({name,rows:XLSX.utils.sheet_to_json<unknown[]>(w.Sheets[name],{header:1,defval:'',raw:false,blankrows:false})}));
}
export default function TimetableOldImportPanel({scenario,onStart}:{scenario:TimetableScenario;onStart:(preview:OldTimetablePreview|null,official:TimetableImportRow[]|undefined,command:string)=>string|undefined}){
  const [file,setFile]=useState<File|null>(null),[official,setOfficial]=useState<File|null>(null),[numbering,setNumbering]=useState<'absolute'|'session'>('session');
  const [command,setCommand]=useState(''),[replaceConfirmed,setReplaceConfirmed]=useState(false);
  const [preview,setPreview]=useState<OldTimetablePreview|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[confirmed,setConfirmed]=useState(false);
  const [tableName,setTableName]=useState(''), [sheetNames,setSheetNames]=useState<string[]>([]);
  const ref=useRef<HTMLInputElement>(null);
  const [recognition,setRecognition]=useState<TimetableRecognition|null>(null),[reviewed,setReviewed]=useState(false),[stage,setStage]=useState('');
  const clear=()=>{setPreview(null);setConfirmed(false);setError('');setRecognition(null);setReviewed(false);};
  const readOfficial=async():Promise<TimetableImportRow[]|undefined>=>{
    if(!official)return undefined;
    if(official.size>15*1024*1024)throw new Error('PCCM tối đa 15 MB.');
    const XLSX=await import('xlsx'),w=XLSX.read(await official.arrayBuffer());
    const s=w.Sheets[w.SheetNames.find(n=>n==='Phan cong')||w.SheetNames[0]];
    const rows=XLSX.utils.sheet_to_json<TimetableImportRow>(s,{defval:''});
    const required=['Lớp','Môn','Giáo viên','Tiết/tuần'];
    if(!rows.length||rows.some(r=>required.some(k=>!String(r[k]??'').trim())||!Number.isInteger(Number(r['Tiết/tuần']))||Number(r['Tiết/tuần'])<=0))throw new Error('PCCM cần đủ các cột Lớp, Môn, Giáo viên, Tiết/tuần; không bỏ qua dòng thiếu.');
    return rows;
  };
  const prepare=async(lessons:OldLesson[])=>{validateReviewedLessons(lessons);setPreview(buildOldTimetable(lessons,scenario,await readOfficial()));};
  const analyze=async()=>{
    if(!file)return;clear();setBusy(true);setStage('Đọc dữ liệu gốc…');
    try{
      if(!file.size)throw new Error('Tệp rỗng.');
      const isMedia=/\.(pdf|png|jpe?g|webp)$/i.test(file.name);
      let matrices:{name:string;rows:unknown[][]}[]|undefined;
      let localError='';
      if(!isMedia){
        const candidates=(await readMatrices(file)).filter(x=>x.rows.length>0);
        const selected=tableName?candidates.filter(x=>x.name===tableName):candidates;
        if(!selected.length)throw new Error('Không tìm thấy bảng đã chọn.');
        matrices=selected;
        const found:{name:string;lessons:OldLesson[]}[]=[],recognized:string[]=[];
        for(const x of selected){try{const parsed=parseOldTimetableMatrix(x.rows,scenario,numbering,x.name);if(parsed!==null){recognized.push(x.name);found.push({name:x.name,lessons:parsed});}}catch(e){recognized.push(x.name);localError=e instanceof Error?e.message:'Bảng chưa nhận diện được.';}}
        setSheetNames(recognized.length?recognized:candidates.map(x=>x.name));
        if(!tableName&&recognized.length>1)throw new Error('Có nhiều bảng TKB. Chọn đúng bảng toàn trường, tránh nhập trùng.');
        if(found.length===1&&!localError){
          setStage('Kiểm tra và đối chiếu phân công…');
          await prepare(found[0].lessons);
          return;
        }
      }
      setStage('AI tự kết nối Gemini và nhận diện tài liệu…');
      const {recognizeTimetable}=await import('../lib/timetableRecognitionAi');
      let result=await recognizeTimetable(file,scenario,numbering,matrices,setStage);
      const officialRows=await readOfficial();
      if(officialRows)result=completeTeachersFromAssignments(result,officialRows);
      setRecognition(result);setReviewed(false);
      if(!result.issues.length){
        try{await prepare(result.lessons);}catch(e){setError(e instanceof Error?e.message:'Cần sửa dữ liệu nhận diện.');}
      }else setError('Có ô hoặc nội dung chưa rõ. Đối chiếu tài liệu, sửa/bổ sung từng dòng trước khi kiểm định.');
    }catch(e){setError(e instanceof Error?e.message:'Không đọc được TKB.');}finally{setBusy(false);setStage('');}
  };
  const updateLesson=(i:number,k:keyof OldLesson,value:string)=>{
    setRecognition(old=>old?{...old,lessons:old.lessons.map((l,j)=>j===i?{...l,[k]:k==='day'||k==='period'?(value.trim()?Number(value):NaN):value}:l)}:old);
    setReviewed(false);setPreview(null);setConfirmed(false);setError('');
  };
  const recheck=async()=>{if(!recognition||!reviewed)return;setBusy(true);setPreview(null);setConfirmed(false);setError('');try{await prepare(recognition.lessons);}catch(e){setError(e instanceof Error?e.message:'Dữ liệu chưa hợp lệ.');}finally{setBusy(false);}};
  const start=async()=>{
    if(file){await analyze();return;}
    setError('');
    if(official&&!replaceConfirmed){setError('Vui lòng xác nhận thay dữ liệu bằng bảng phân công mới.');return;}
    setBusy(true);setStage('Kiểm tra dữ liệu và ràng buộc…');
    try{const issue=onStart(null,await readOfficial(),command);if(issue)setError(issue);}
    catch(e){setError(e instanceof Error?e.message:'Chưa thể xếp lịch.');}
    finally{setBusy(false);setStage('');}
  };
  const template=async()=>{const XLSX=await import('xlsx');const w=XLSX.utils.book_new();XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet([['Thứ','Buổi','Tiết','6A','6B'],['Thứ Hai','Sáng',1,'Toán · Nguyễn Văn A','Văn · Trần Thị B'],['Thứ Hai','Sáng',2,'Văn · Trần Thị B','Toán · Nguyễn Văn A']]),'TKB');XLSX.writeFile(w,'Mau_TKB_cu.xlsx');};
  return <section className="tt-panel mb-4 border-indigo-200 bg-indigo-50/40">
    <div className="mb-4 flex items-center gap-3"><Bot className="h-8 w-8 text-indigo-600"/><div><h3>AI Agent · Tạo thời khóa biểu</h3><p>Nhập dữ liệu → phân tích ràng buộc → tối ưu → kiểm tra độc lập.</p></div></div>
    <div className="grid gap-3 md:grid-cols-2">
      <div className="rounded-xl border border-dashed border-indigo-300 bg-white p-4"><b>1. Thời khóa biểu cũ (nếu có)</b><p>Excel, CSV, Word DOCX, PDF, ảnh PNG/JPG/WebP</p><input ref={ref} type="file" accept=".xlsx,.xls,.csv,.docx,.pdf,.png,.jpg,.jpeg,.webp" disabled={busy} onChange={e=>{setFile(e.target.files?.[0]||null);setSheetNames([]);setTableName('');clear();}} className="mt-3 w-full text-sm"/><button className="tt-button mt-3" type="button" disabled={busy} onClick={()=>void template()}><FileDown size={15}/>Tải mẫu bảng TKB</button></div>
      <div className="rounded-xl border border-slate-200 bg-white p-4"><b>2. Phân công chuyên môn (nếu có)</b><p>Excel theo mẫu phân công của hệ thống.</p><input type="file" accept=".xlsx,.xls" disabled={busy} onChange={e=>{setOfficial(e.target.files?.[0]||null);setReplaceConfirmed(false);clear();}} className="mt-3 w-full text-sm"/>{official&&!file&&<label className="mt-3 flex gap-2 text-xs"><input type="checkbox" checked={replaceConfirmed} onChange={e=>setReplaceConfirmed(e.target.checked)}/>Thay dữ liệu hiện tại bằng PCCM mới</label>}</div>
    </div>
    <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
      <label htmlFor="workflow-constraints" className="block font-bold">3. Ràng buộc và yêu cầu xếp lịch (nếu có)</label>
      <textarea id="workflow-constraints" rows={5} maxLength={4000} value={command} disabled={busy} onChange={e=>setCommand(e.target.value)} className="mt-3 w-full resize-y rounded-lg border border-slate-300 p-3 text-sm" placeholder={'Ví dụ: Giáo viên Nguyễn Văn A nghỉ thứ Ba\nLớp 6A không học sáng thứ Sáu\nGiáo viên Trần Thị B dạy tối đa 4 tiết mỗi ngày'}/>
      <p className="mt-2 text-xs">Mỗi dòng một yêu cầu, tối đa 30 dòng. Không nhập tệp mới thì sử dụng dữ liệu đang có. Ưu tiên giữ lịch cũ; yêu cầu chưa hỗ trợ sẽ được báo rõ.</p>
    </div>
    <details className="mt-3 rounded-lg border border-slate-200 bg-white p-3"><summary className="cursor-pointer text-xs font-semibold">Tùy chọn nhận diện tài liệu</summary>
      <div className="mt-3 flex flex-wrap gap-3 items-center"><label className="text-sm font-semibold">Cách ghi tiết <select disabled={busy} value={numbering} onChange={e=>{setNumbering(e.target.value as 'absolute'|'session');clear();}} className="ml-2 rounded border px-2 py-2"><option value="session">Đánh lại từ 1 mỗi buổi</option><option value="absolute">Liên tục cả ngày</option></select></label></div>
      <p className="mt-2 text-xs">Khung hiện tại: {scenario.daysPerWeek||5} ngày, {scenario.periodsPerDay} tiết/ngày. PDF, ảnh hoặc bảng phức tạp được gửi đến Gemini qua Firebase AI Logic nếu dịch vụ khả dụng. Chỉ tải dữ liệu được phép xử lý.</p>
    </details>
    {sheetNames.length>1&&<label className="mt-3 block text-sm font-semibold">Chọn bảng toàn trường <select disabled={busy} value={tableName} onChange={e=>{setTableName(e.target.value);clear();}} className="rounded border p-2"><option value="">Chọn bảng</option>{sheetNames.map(n=><option key={n}>{n}</option>)}</select></label>}
    <div className="mt-5 flex items-center gap-3"><button type="button" className="tt-button primary !px-6 !py-3" disabled={busy} onClick={()=>void start()}><Bot size={18}/>{busy?(stage||'Đang kiểm định…'):file?'AI phân tích và tạo lịch':'AI tạo thời khóa biểu'}</button><span className="text-xs text-slate-500">Tự kiểm tra trước khi cho phép xuất lịch.</span></div>
    {error&&<p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 !text-rose-800">{error}</p>}
    {recognition&&<div className="mt-4 rounded-xl border border-indigo-200 bg-white p-4">
      <h3>Nhận diện AI · đối chiếu tài liệu gốc</h3><p>{recognition.lessons.length} dòng · {recognition.issues.length} vấn đề do AI báo. AI có thể đọc sai hoặc thiếu; kiểm tra đầy đủ trước khi sử dụng.</p>
      {recognition.issues.map((issue,i)=><p key={i} className="text-xs !text-amber-800">{issue}</p>)}
      <div className="my-3 max-h-80 overflow-auto"><table className="text-xs"><thead><tr>{['Ngày (0–6)','Tiết','Lớp','Môn','GV','Phòng','Nguồn',''].map((h,i)=><th key={i} className="p-2">{h}</th>)}</tr></thead><tbody>{recognition.lessons.map((l,i)=><tr key={i} className="border-t">{(['day','period','classroom','subject','teacher','room','source'] as const).map(k=><td key={k} className="p-1"><input aria-label={'Dòng '+(i+1)+' '+k} className={'rounded border p-1 '+(k==='day'||k==='period'?'w-16':k==='source'?'w-60':'w-32')} type={k==='day'||k==='period'?'number':'text'} value={typeof l[k]==='number'&&!Number.isFinite(l[k] as number)?'':l[k]} onChange={e=>updateLesson(i,k,e.target.value)} disabled={busy}/></td>)}<td><button type="button" className="tt-button" disabled={busy} onClick={()=>{setRecognition(old=>old?{...old,lessons:old.lessons.filter((_,j)=>i!==j)}:old);setReviewed(false);setPreview(null);setConfirmed(false);}}>Bỏ dòng</button></td></tr>)}</tbody></table></div>
      <button type="button" className="tt-button" disabled={busy} onClick={()=>{setRecognition(old=>old?{...old,lessons:[...old.lessons,{day:0,period:1,classroom:'',subject:'',teacher:'',room:'',source:''}]}:old);setReviewed(false);setPreview(null);setConfirmed(false);}}>Thêm tiết còn thiếu</button>
      <label className="my-3 flex gap-2 text-sm"><input type="checkbox" checked={reviewed} disabled={busy} onChange={e=>setReviewed(e.target.checked)}/>Tôi đã đối chiếu toàn bộ tài liệu, xử lý mọi vấn đề nhận diện và bổ sung các tiết thiếu.</label>
      <button type="button" className="tt-button primary" disabled={!reviewed||busy} onClick={()=>void recheck()}>Kiểm định dữ liệu đã đối chiếu</button>
    </div>}
    {preview&&<div className="mt-4 rounded-xl border bg-white p-4"><h3>Xem trước · chưa ghi dữ liệu</h3><p>{preview.solution.entries.length} tiết · {preview.scenario.classes.length} lớp · {preview.scenario.teachers.length} giáo viên · {preview.scenario.subjects.length} môn</p>
    <div className="max-h-52 overflow-auto my-3"><table className="w-full text-left text-xs"><thead><tr>{['Thứ','Tiết','Lớp','Môn','GV','Phòng'].map(x=><th className="p-2" key={x}>{x}</th>)}</tr></thead><tbody>{preview.lessons.map((l,i)=><tr key={i} className="border-t">{[l.day===6?'CN':l.day+2,l.period,l.classroom,l.subject,l.teacher,l.room].map((v,j)=><td key={j} className="p-2">{v}</td>)}</tr>)}</tbody></table></div>
    {preview.warnings.map((w,i)=><p key={i} className="text-xs !text-amber-800">{w}</p>)}
    <label className="my-3 flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Tôi đã kiểm tra số tiết, tên giáo viên và cấu hình; đồng ý thay dữ liệu hiện tại bằng lịch gốc. Các ràng buộc chưa xác minh cần khai báo lại.</label>
    <button type="button" className="tt-button green" disabled={!confirmed||busy||Boolean(recognition&&!reviewed)} onClick={()=>{const issue=onStart(preview,undefined,command);if(issue){setError(issue);return;}setPreview(null);setConfirmed(false);setRecognition(null);setReviewed(false);}}>Xác nhận dữ liệu và tự động xếp lịch</button></div>}
  </section>;
}
