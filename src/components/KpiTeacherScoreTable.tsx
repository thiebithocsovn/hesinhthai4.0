import React from 'react';
import { TEACHER_GROUPS, REFLECTION_FIELDS, type TeacherReflection } from '../lib/kpiTeacherRubric';
export function TeacherScoreTable({values,onChange,disabled=false,review}:{values:Record<string,string>;onChange?:(id:string,value:string)=>void;disabled?:boolean;review?:boolean}) {
 const groupTotal=(group:typeof TEACHER_GROUPS[number])=>group.items.reduce((total,item)=>total+(Number(values[item.id])||0),0);
 const filled=(group:typeof TEACHER_GROUPS[number])=>group.items.every(item=>(values[item.id]??'').trim()!=='');
 return <div className="space-y-4">
 {TEACHER_GROUPS.map((group,index)=><React.Fragment key={group.key}>
 {index===0||index===3?<div className="rounded-lg bg-indigo-900 px-4 py-3 text-sm font-bold text-white">{index===0?'I. TIÊU CHÍ CHUNG (30 điểm)':'II. TIÊU CHÍ ĐÁNH GIÁ KẾT QUẢ THỰC HIỆN NHIỆM VỤ (70 điểm)'}</div>:null}
 <section className="overflow-hidden rounded-xl border border-slate-200">
 <div className="flex items-start justify-between gap-3 bg-indigo-50 px-4 py-3 text-sm font-bold text-indigo-900"><span>{group.code}. {group.label}</span><span className="shrink-0">{filled(group)?groupTotal(group):'—'}/{group.max}</span></div>
 <table className="w-full table-fixed text-left text-sm"><colgroup><col className="w-9"/><col/><col className="w-14 sm:w-20"/><col className="w-[76px] sm:w-28"/></colgroup><thead className="bg-slate-50 text-xs text-slate-600"><tr><th className="p-2">Mã</th><th className="p-2">Nội dung tiêu chí</th><th className="p-2 text-center">Tối đa</th><th className="p-2 text-center">Tự chấm</th></tr></thead>
 <tbody>{group.items.map(item=><React.Fragment key={item.id}>
 {item.heading&&<tr className="bg-slate-100"><th colSpan={4} className="px-3 py-2 text-left text-xs font-semibold">{item.heading}</th></tr>}
 <tr className="border-t border-slate-100 align-top"><td className="p-2 font-medium text-slate-500">{item.code}</td><td className="break-words p-2 leading-relaxed">{item.label}</td><td className="p-2 text-center font-medium">{item.max}</td><td className="p-1.5 text-center">{review||!onChange?<span>{values[item.id]||'—'}</span>:<input type="number" inputMode="decimal" min={0} max={item.max} step="0.5" disabled={disabled} aria-label={'Điểm '+group.code+'.'+item.code} className="w-full min-w-0 rounded-md border border-slate-300 bg-white px-1 py-2 text-center font-bold disabled:bg-slate-100" value={values[item.id]??''} onChange={e=>onChange(item.id,e.target.value)}/>}</td></tr>
 </React.Fragment>)}</tbody></table></section></React.Fragment>)}</div>;
}
export function TeacherReflectionFields({value,onChange,disabled=false}:{value:TeacherReflection;onChange?:(v:TeacherReflection)=>void;disabled?:boolean}) {
 return <section className="mt-5 rounded-xl border border-slate-200 p-4"><h4 className="mb-3 font-bold text-slate-900">Tự nhận xét ưu điểm, hạn chế, biện pháp khắc phục</h4><div className="grid gap-3">{REFLECTION_FIELDS.map(field=><label key={field.key} className="block text-sm font-semibold text-slate-700">{field.label}<textarea rows={3} maxLength={4000} disabled={disabled||!onChange} value={value[field.key]} onChange={e=>onChange?.({...value,[field.key]:e.target.value})} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-3 font-normal disabled:bg-slate-50" placeholder={'Nhập '+field.label.toLowerCase()+' trong tháng...'}/></label>)}</div></section>;
}
