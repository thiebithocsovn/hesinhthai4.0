import React from 'react';
import type {KpiCriterion,KpiKey,KpiScores} from '../lib/kpi';

type Props={
  criteria:KpiCriterion[];
  selfScores:Record<KpiKey,string>|KpiScores;
  reviewScores?:Record<KpiKey,string>|KpiScores|null;
  edit:'self'|'review'|'none';
  onChange?:(key:KpiKey,value:string)=>void;
};
const GROUPS=[{key:'general',title:'I. TIÊU CHÍ CHUNG'},{key:'results',title:'II. TIÊU CHÍ RIÊNG – KẾT QUẢ THỰC HIỆN NHIỆM VỤ'}] as const;
function validScore(raw:string|number|undefined,max:number):number|null{
  if(raw===undefined||String(raw).trim()==='')return null;
  const n=Number(String(raw).trim().replace(',','.'));
  return Number.isFinite(n)&&n>=0&&n<=max&&Math.round(n*2)===n*2?n:null;
}
function subtotal(criteria:KpiCriterion[],values:Props['selfScores']|null|undefined){
  if(!values||!criteria.length)return '—';
  const scores=criteria.map(c=>validScore(values[c.key],c.max));
  return scores.some(n=>n===null)?'—':scores.reduce<number>((a,n)=>a+(n??0),0).toLocaleString('vi-VN');
}
export default function KpiScoreTable({criteria,selfScores,reviewScores,edit,onChange}:Props){
  const number=(item:KpiCriterion,side:'self'|'review')=>{
    const value=(side==='self'?selfScores:reviewScores)?.[item.key];
    if(edit===side)return <input type="number" inputMode="decimal" min={0} max={item.max} step="0.5" value={value??''} onChange={e=>onChange?.(item.key,e.target.value)} aria-label={(side==='self'?'Điểm tự chấm: ':'Điểm tổ duyệt: ')+item.label} aria-invalid={value!==undefined&&String(value).trim()!==''&&validScore(value,item.max)===null} className="mx-auto block h-9 w-full max-w-[76px] min-w-0 rounded-md border border-slate-300 bg-white px-1 text-center text-sm font-semibold tabular-nums outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 aria-[invalid=true]:border-red-500 sm:text-base"/>;
    return <span className="font-medium tabular-nums text-slate-700">{value===undefined||value===null||value===''?'—':Number(String(value).replace(',','.')).toLocaleString('vi-VN')}</span>;
  };
  return <div className="overflow-hidden rounded-xl border border-slate-200">
    <table className="w-full table-fixed border-collapse text-xs sm:text-sm">
      <colgroup><col className="w-7 sm:w-10"/><col/><col className="w-[48px] sm:w-[82px]"/><col className="w-[68px] sm:w-[106px]"/><col className="w-[63px] sm:w-[106px]"/></colgroup>
      <thead className="bg-[#243d78] text-white"><tr><th scope="col" className="px-1 py-2.5 text-center">STT</th><th scope="col" className="px-2 py-2.5 text-left sm:px-3">Nội dung tiêu chí</th><th scope="col" className="px-1 py-2.5 text-center">Điểm tối đa</th><th scope="col" className="px-1 py-2.5 text-center">Tự chấm</th><th scope="col" className="px-1 py-2.5 text-center">Tổ duyệt</th></tr></thead>
      {GROUPS.map(group=>{const rows=criteria.filter(c=>c.group===group.key);return <tbody key={group.key}>
        <tr className="border-y border-indigo-100 bg-indigo-50 text-[#243d78]"><th scope="rowgroup" colSpan={2} className="px-2 py-2 text-left font-bold sm:px-3">{group.title}</th><td className="px-1 text-center font-bold tabular-nums">{rows.reduce((s,c)=>s+c.max,0)}</td><td className="px-1 text-center font-bold tabular-nums">{subtotal(rows,selfScores)}</td><td className="px-1 text-center font-bold tabular-nums">{subtotal(rows,reviewScores)}</td></tr>
        {rows.map((c,i)=><tr key={c.key} className="border-t border-slate-100 odd:bg-slate-50/50"><td className="px-1 py-2 text-center text-slate-500">{i+1}</td><th scope="row" className="break-words px-2 py-2 text-left font-medium leading-snug text-slate-800 sm:px-3">{c.label}</th><td className="px-1 text-center tabular-nums">{c.max}</td><td className="px-1 py-1.5 text-center">{number(c,'self')}</td><td className="px-1 py-1.5 text-center">{number(c,'review')}</td></tr>)}
      </tbody>})}
      <tfoot className="border-t-2 border-indigo-200 bg-slate-100 font-bold text-slate-900"><tr><th scope="row" colSpan={2} className="px-2 py-3 text-left sm:px-3">TỔNG CỘNG</th><td className="text-center tabular-nums">{criteria.reduce((s,c)=>s+c.max,0)}</td><td className="text-center tabular-nums text-indigo-800">{subtotal(criteria,selfScores)}</td><td className="text-center tabular-nums text-indigo-800">{subtotal(criteria,reviewScores)}</td></tr></tfoot>
    </table>
  </div>;
}
