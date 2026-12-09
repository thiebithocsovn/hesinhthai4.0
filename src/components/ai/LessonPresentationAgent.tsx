import React,{useEffect,useRef,useState} from 'react';
import { ChevronLeft,ChevronRight,Download,Loader2,Presentation,RefreshCw } from 'lucide-react';
import {generateLessonDeck,exportLessonDeck,type LessonPresentationInput,type LessonDeck} from '../../lib/lessonPresentationSkill';

export default function LessonPresentationAgent({input}:{input:LessonPresentationInput}){
 const [deck,setDeck]=useState<LessonDeck|null>(null);
 const [busy,setBusy]=useState(true),[error,setError]=useState(''),[attempt,setAttempt]=useState(0),[index,setIndex]=useState(0),[approved,setApproved]=useState(false),[exporting,setExporting]=useState(false),[present,setPresent]=useState(false);
 const request=useRef<{attempt:number;input:LessonPresentationInput;promise:Promise<LessonDeck>}|null>(null);
 useEffect(()=>{
  let active=true;
  setBusy(true);setError('');setDeck(null);setApproved(false);setIndex(0);
  if(request.current?.attempt!==attempt||request.current?.input!==input)request.current={attempt,input,promise:generateLessonDeck(input)};
  request.current.promise.then(value=>{if(active)setDeck(value)}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Không tạo được trình chiếu.')}).finally(()=>{if(active)setBusy(false)});
  return()=>{active=false};
 },[input,attempt]);
 const slide=deck?.slides[index];
 useEffect(()=>{
  if(!present||!deck)return;
  const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')setPresent(false);else if(e.key==='ArrowRight')setIndex(i=>Math.min(i+1,deck.slides.length-1));else if(e.key==='ArrowLeft')setIndex(i=>Math.max(0,i-1));};
  window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);
 },[present,deck]);
 function removeMedia(){setDeck(d=>d?{...d,slides:d.slides.map((s,i)=>i===index?{...s,asset:undefined,mediaWarning:'Giáo viên đã loại bỏ học liệu.'}:s)}:null);setApproved(false)}
 async function download(){if(!deck||!approved)return;setExporting(true);setError('');try{await exportLessonDeck(deck)}catch(e){setError(e instanceof Error?e.message:'Không xuất được PowerPoint.')}finally{setExporting(false)}}
 const btn='inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 disabled:opacity-40';
 const slideView=slide&&<div className={'flex aspect-video min-h-0 w-full flex-col overflow-auto rounded-xl p-4 sm:p-8 '+(slide.layout==='cover'?'bg-indigo-950 text-white':'bg-slate-50 text-slate-900')}>
  <p className="mb-2 text-xs font-bold uppercase tracking-wide opacity-80 sm:text-sm">{slide.phase}</p>
  <h3 className="mb-3 break-words text-xl font-extrabold sm:text-3xl lg:text-4xl">{slide.title}</h3>
  <div className={'grid flex-1 items-start gap-4 '+(slide.asset?'grid-cols-1 sm:grid-cols-2':'grid-cols-1')}>
   {!slide.asset&&(['comparison','summary','process'].includes(slide.layout))&&slide.points.length>=2&&(slide.layout!=='comparison'||slide.points.length===2)?<div className="grid gap-3 sm:grid-cols-2">{slide.points.map((p,i)=><div key={i} className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-slate-900 sm:p-5"><p className="mb-2 text-xs font-bold text-indigo-700">{slide.layout==='process'?String(i+1).padStart(2,'0'):slide.layout==='comparison'?'ĐỐI CHIẾU':'GHI NHỚ'}</p><p className="break-words text-sm sm:text-xl">{p}</p></div>)}</div>:<ul className={'space-y-2 pl-5 text-sm leading-snug sm:text-xl lg:text-2xl '+(slide.layout==='task'?'rounded-xl bg-emerald-50 p-4 pl-9 text-slate-900':'')}>{slide.points.map((p,i)=><li className="list-disc break-words" key={i}>{p}</li>)}</ul>}
   {slide.asset&&<div className="min-w-0">
    {slide.asset.kind==='image'&&slide.asset.data&&<img src={slide.asset.data} alt={slide.asset.title} className="mx-auto max-h-40 w-full rounded-lg object-contain sm:max-h-72"/>}
    {slide.asset.kind==='video'&&slide.asset.data&&<video controls preload="metadata" src={slide.asset.data} className="max-h-72 w-full rounded-lg"/>}
    {!slide.asset.generated&&<a href={slide.asset.page} target="_blank" rel="noopener noreferrer" className="mt-2 block break-words text-sm underline">{slide.asset.kind==='video'?'▶ Mở video nguồn':'Xem ảnh nguồn'}</a>}
    <p className="break-words text-[10px] opacity-80">{slide.asset.author} · {slide.asset.license}</p>
   </div>}
  </div>
 </div>;
 const controls=deck&&<div className="flex flex-wrap items-center justify-between gap-2"><button type="button" className={btn} disabled={!index} onClick={()=>setIndex(i=>i-1)}><ChevronLeft size={18}/>Trước</button><span className="text-sm font-medium">{index+1} / {deck.slides.length}</span><button type="button" className={btn} disabled={index===deck.slides.length-1} onClick={()=>setIndex(i=>i+1)}>Tiếp<ChevronRight size={18}/></button></div>;
 return <section className="space-y-4 rounded-2xl border border-indigo-200 bg-white p-4 sm:p-5" aria-label="AI Presentation Agent">
  <header className="flex items-start gap-3"><Presentation className="h-6 w-6 shrink-0 text-indigo-700"/><div><h2 className="font-bold text-lg">AI Presentation Agent</h2><p className="text-sm text-slate-600">Đọc toàn bộ KHBD, phân tích số slide và thiết kế bài giảng 16:9 đủ 45 phút mỗi tiết, tự tìm hoặc thiết kế học liệu và kiểm định.</p></div></header>
  {busy&&<p role="status" className="flex items-center gap-2 rounded-lg bg-indigo-50 p-3 text-sm text-indigo-800"><Loader2 className="h-5 w-5 animate-spin"/>Đang phân tích KHBD, lập kịch bản 45 phút, thiết kế, kiểm định và tìm học liệu…</p>}
  {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
  {!busy&&!deck&&<button type="button" className={btn} onClick={()=>setAttempt(i=>i+1)}><RefreshCw size={16}/>Thử tạo lại</button>}
  {deck&&slide&&<>
   <p className="text-sm text-slate-700">{deck.slides.length} slide · {deck.periodCount||1} tiết · {deck.totalMinutes||45} phút · {deck.slides.filter(s=>s.asset?.kind==='image'&&s.asset.data).length} ảnh nhúng · {deck.slides.filter(s=>s.asset?.kind==='video'&&s.asset.data).length} video nhúng · {deck.slides.filter(s=>s.asset?.kind==='video'&&!s.asset.data).length} video liên kết</p>
   <div className="rounded-xl bg-indigo-50 p-3 text-sm text-indigo-950"><p className="font-semibold">Tiết {slide.period||1} · Slide này: {slide.minutes||0} phút</p><p className="mt-1">Tiến độ dự kiến: {deck.slides.slice(0,index+1).filter(s=>s.period===slide.period).reduce((a,s)=>a+(s.minutes||0),0)} / 45 phút</p><div className="mt-2 h-2 overflow-hidden rounded bg-indigo-100"><div className="h-full rounded bg-indigo-600" style={{width:Math.min(100,deck.slides.slice(0,index+1).filter(s=>s.period===slide.period).reduce((a,s)=>a+(s.minutes||0),0)/45*100)+'%'}}/></div><details className="mt-3"><summary className="cursor-pointer font-semibold">Kịch bản thời lượng toàn bài</summary><div className="mt-2 max-h-64 space-y-1 overflow-y-auto">{deck.slides.map((s,i)=><button key={i} type="button" onClick={()=>setIndex(i)} className={'flex w-full gap-2 rounded px-2 py-1 text-left '+(i===index?'bg-indigo-200':'bg-white')}><span className="shrink-0">T{s.period} · {i+1}.</span><span className="flex-1">{s.title}</span><span className="shrink-0">{s.minutes}p</span></button>)}</div></details></div>
   {slideView}{controls}
   {slide.mediaWarning&&<p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">{slide.mediaWarning}</p>}
   <details className="rounded-lg border p-3 text-sm"><summary className="font-semibold">Ghi chú giáo viên, căn cứ và nguồn học liệu</summary><p className="mt-2 whitespace-pre-wrap">{slide.notes}</p><p className="mt-2 font-semibold">Trích KHBD: {slide.evidence}</p>{slide.asset&&<div className="mt-2 space-y-2">{slide.asset.generated?<p>{slide.asset.title} – {slide.asset.license}</p>:<a className="block break-words text-indigo-700 underline" href={slide.asset.page} target="_blank" rel="noopener noreferrer">{slide.asset.title} – {slide.asset.license}</a>}<button type="button" className={btn} onClick={removeMedia}>Loại bỏ học liệu không phù hợp</button></div>}</details>
   {deck.warnings.map(w=><p key={w} className="text-xs text-slate-600">{w}</p>)}
   <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={approved} onChange={e=>setApproved(e.target.checked)}/>Tôi đã kiểm tra nội dung, đáp án, hình ảnh, video và nguồn trước khi sử dụng.</label>
   <div className="flex flex-wrap gap-2"><button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40" disabled={!approved||exporting} onClick={()=>void download()}><Download size={18}/>{exporting?'Đang kiểm tra PPTX…':'Xuất PowerPoint (.pptx)'}</button><button type="button" className={btn} disabled={!approved} onClick={()=>{setIndex(0);setPresent(true)}}><Presentation size={18}/>Trình chiếu</button><button type="button" className={btn} disabled={exporting} onClick={()=>{if(window.confirm('Tạo lại và thay bản slide hiện tại?'))setAttempt(i=>i+1)}}><RefreshCw size={16}/>Tạo lại</button></div>
   {present&&<div role="dialog" aria-label="Trình chiếu bài giảng" className="fixed inset-0 z-[100] flex flex-col gap-3 overflow-auto bg-slate-950 p-3 sm:p-6"><div className="flex justify-end"><button type="button" className={btn} onClick={()=>setPresent(false)}>Thoát trình chiếu (Esc)</button></div><div className="mx-auto w-full max-w-[1200px]">{slideView}</div><div className="mx-auto w-full max-w-[1200px] text-white">{controls}</div></div>}
  </>}
 </section>
}
