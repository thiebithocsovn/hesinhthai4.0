import { useRef, useState } from 'react';
import { Upload, FileDown, Bot } from 'lucide-react';
import { parseOldTimetableMatrix, buildOldTimetable, type OldLesson, type OldTimetablePreview } from '../lib/timetableOldImport';
import type { TimetableScenario } from '../lib/smartTimetable';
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
export default function TimetableOldImportPanel({scenario,onApply,onAssignmentImport}:{scenario:TimetableScenario;onApply:(preview:OldTimetablePreview)=>void;onAssignmentImport:()=>void}){
  const [file,setFile]=useState<File|null>(null),[official,setOfficial]=useState<File|null>(null),[numbering,setNumbering]=useState<'absolute'|'session'>('absolute');
  const [preview,setPreview]=useState<OldTimetablePreview|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[confirmed,setConfirmed]=useState(false);
  const [tableName,setTableName]=useState(''), [sheetNames,setSheetNames]=useState<string[]>([]);
  const ref=useRef<HTMLInputElement>(null);
  const clear=()=>{setPreview(null);setConfirmed(false);setError('');};
  const analyze=async()=>{
    if(!file)return;clear();setBusy(true);
    try{
      const matrices=await readMatrices(file);
      const candidates=matrices.filter(x=>x.rows.length>0);
      const found:{name:string;lessons:OldLesson[]}[]=[];
      const recognized:string[]=[];
      // A user selects exactly one table to avoid importing duplicate class/teacher views.
      const selected=tableName?candidates.filter(x=>x.name===tableName):candidates;
      if(!selected.length)throw new Error('Không tìm thấy bảng đã chọn.');
      for(const x of selected){try{const parsed=parseOldTimetableMatrix(x.rows,scenario,numbering,x.name);if(parsed!==null){recognized.push(x.name);found.push({name:x.name,lessons:parsed});}}catch(e){if(tableName||selected.length===1)throw e;recognized.push(x.name);}}
      setSheetNames(recognized.length?recognized:candidates.map(x=>x.name));
      if(!tableName&&recognized.length>1)throw new Error('Có nhiều bảng TKB. Hãy chọn đúng bảng toàn trường, tránh nhập trùng các bảng theo lớp/GV.');
      if(found.length!==1)throw new Error('Không nhận diện được bảng đầy đủ. Chọn bảng hoặc sửa tiêu đề/ô dữ liệu theo mẫu.');
      let rows:TimetableImportRow[]|undefined;
      if(official){
        if(official.size>15*1024*1024)throw new Error('PCCM tối đa 15 MB.');
        const XLSX=await import('xlsx'),w=XLSX.read(await official.arrayBuffer());
        const s=w.Sheets[w.SheetNames.find(n=>n==='Phan cong')||w.SheetNames[0]];
        rows=XLSX.utils.sheet_to_json<TimetableImportRow>(s,{defval:''});
        const required=['Lớp','Môn','Giáo viên','Tiết/tuần'];
        if(!rows.length||rows.some(r=>required.some(k=>!String(r[k]??'').trim())||!Number.isInteger(Number(r['Tiết/tuần']))||Number(r['Tiết/tuần'])<=0))throw new Error('PCCM cần đủ các cột Lớp, Môn, Giáo viên, Tiết/tuần; không bỏ qua dòng thiếu.');
      }
      setPreview(buildOldTimetable(found[0].lessons,scenario,rows));
    }catch(e){setError(e instanceof Error?e.message:'Không đọc được TKB.');}finally{setBusy(false);}
  };
  const template=async()=>{const XLSX=await import('xlsx');const w=XLSX.utils.book_new();XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet([['Thứ','Buổi','Tiết','6A','6B'],['Thứ Hai','Sáng',1,'Toán · Nguyễn Văn A','Văn · Trần Thị B'],['Thứ Hai','Sáng',2,'Văn · Trần Thị B','Toán · Nguyễn Văn A']]),'TKB');XLSX.writeFile(w,'Mau_TKB_cu.xlsx');};
  return <section className="tt-panel mb-4 border-indigo-200 bg-indigo-50/40">
    <div className="mb-4 flex items-center gap-3"><Bot className="h-8 w-8 text-indigo-600"/><div><h3>AI Agent · Tạo lịch từ thời khóa biểu cũ</h3><p>Nhập lịch gốc → kiểm tra dữ liệu → khai báo thay đổi → xếp lại ưu tiên giữ lịch.</p></div></div>
    <div className="grid gap-3 md:grid-cols-2">
      <div className="rounded-xl border border-dashed border-indigo-300 bg-white p-4"><b>Tải thời khóa biểu cũ</b><p>Excel, CSV, Word DOCX có bảng</p><input ref={ref} type="file" accept=".xlsx,.xls,.csv,.docx" disabled={busy} onChange={e=>{setFile(e.target.files?.[0]||null);setSheetNames([]);setTableName('');clear();}} className="mt-3 w-full text-sm"/><button className="tt-button mt-3" type="button" disabled={busy} onClick={()=>void template()}><FileDown size={15}/>Tải mẫu bảng TKB</button></div>
      <div className="rounded-xl border border-slate-200 bg-white p-4"><b>Bảng phân công chuyên môn (nếu có)</b><p>Excel theo mẫu phân công của hệ thống.</p><input type="file" accept=".xlsx,.xls" disabled={busy} onChange={e=>{setOfficial(e.target.files?.[0]||null);clear();}} className="mt-3 w-full text-sm"/><button className="tt-button mt-3" type="button" disabled={busy} onClick={onAssignmentImport}>Chỉ nhập PCCM</button></div>
    </div>
    <div className="mt-4 flex flex-wrap gap-3 items-center"><label className="text-sm font-semibold">Cách ghi tiết <select disabled={busy} value={numbering} onChange={e=>{setNumbering(e.target.value as 'absolute'|'session');clear();}} className="ml-2 rounded border px-2 py-2"><option value="absolute">Liên tục cả ngày (1–10)</option><option value="session">Đánh lại từ 1 mỗi buổi</option></select></label>
    {sheetNames.length>1&&<label className="text-sm font-semibold">Bảng <select disabled={busy} value={tableName} onChange={e=>{setTableName(e.target.value);clear();}} className="rounded border p-2"><option value="">Chọn bảng</option>{sheetNames.map(n=><option key={n}>{n}</option>)}</select></label>}
    <button type="button" className="tt-button primary" disabled={!file||busy} onClick={()=>void analyze()}><Upload size={15}/>{busy?'Đang phân tích…':'Phân tích thời khóa biểu cũ'}</button></div>
    <p className="mt-2 text-xs">Khung hiện tại: {scenario.daysPerWeek||5} ngày, {scenario.periodsPerDay} tiết/ngày, {scenario.morningPeriods??5} tiết sáng. Chọn đúng loại và cấu hình TKB trước khi nhập. Ô bảng cần ghi rõ Môn · Giáo viên [· Phòng]. PDF/ảnh và bảng không đủ tên GV chưa hỗ trợ.</p>
    {error&&<p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 !text-rose-800">{error}</p>}
    {preview&&<div className="mt-4 rounded-xl border bg-white p-4"><h3>Xem trước · chưa ghi dữ liệu</h3><p>{preview.solution.entries.length} tiết · {preview.scenario.classes.length} lớp · {preview.scenario.teachers.length} giáo viên · {preview.scenario.subjects.length} môn</p>
    <div className="max-h-52 overflow-auto my-3"><table className="w-full text-left text-xs"><thead><tr>{['Thứ','Tiết','Lớp','Môn','GV','Phòng'].map(x=><th className="p-2" key={x}>{x}</th>)}</tr></thead><tbody>{preview.lessons.map((l,i)=><tr key={i} className="border-t">{[l.day===6?'CN':l.day+2,l.period,l.classroom,l.subject,l.teacher,l.room].map((v,j)=><td key={j} className="p-2">{v}</td>)}</tr>)}</tbody></table></div>
    {preview.warnings.map((w,i)=><p key={i} className="text-xs !text-amber-800">{w}</p>)}
    <label className="my-3 flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Tôi đã kiểm tra số tiết, tên giáo viên và cấu hình; đồng ý thay dữ liệu hiện tại bằng lịch gốc. Các ràng buộc chưa xác minh cần khai báo lại.</label>
    <button type="button" className="tt-button green" disabled={!confirmed} onClick={()=>{onApply(preview);setPreview(null);setConfirmed(false);}}>Dùng TKB này và mở AI Agent</button></div>}
  </section>;
}
