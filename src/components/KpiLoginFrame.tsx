import React from 'react';
import { ArrowLeft, ShieldCheck } from 'lucide-react';

export default function KpiLoginFrame({children,onBack,subtitle='Quản lý đánh giá cấp trường'}:{children:React.ReactNode;onBack?:()=>void;subtitle?:string}){
  return <div className="flex min-h-[calc(100vh-88px)] items-center justify-center bg-[#f6f4f5] px-4 py-8 sm:px-8">
    <div className="grid w-full max-w-[1000px] overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_12px_45px_-22px_rgba(15,23,42,.35)] md:grid-cols-[.95fr_1.05fr]">
      <div className="relative flex min-h-[180px] flex-col items-center justify-center overflow-hidden bg-[#007ca6] px-6 py-5 text-white md:min-h-[510px] md:px-9 md:py-12">
        <div className="absolute -bottom-36 -right-36 h-96 w-96 rounded-full border-[55px] border-white/5"/>
        <div className="relative flex items-center gap-2 text-sm font-bold tracking-widest text-white/90 md:absolute md:left-8 md:top-8">EDUKPI AI <span className="h-1 w-1 rounded-full bg-white/60"/> QUẢN TRỊ NHÀ TRƯỜNG</div>
        <svg className="relative mt-4 h-32 w-auto drop-shadow-xl md:mt-0 md:h-[330px] md:max-w-full" viewBox="0 0 300 370" role="img" aria-label="Minh họa báo cáo đánh giá KPI">
          <path d="M34 25h220v315H34z" fill="#b6d1db" opacity=".8" transform="translate(16 16)"/>
          <path d="M28 18h185l55 55v270H28z" fill="#fff"/>
          <path d="M213 18v55h55z" fill="#dce7eb"/>
          <path d="M45 42h130v12H45zM45 78h98v7H45zM45 91h110v7H45z" fill="#a02555"/>
          <path d="M45 190l31-45 28 16 25-51 30 4 21-33 20 13v96z" fill="#a02555"/>
          {[0,1,2,3,4,5].map(i=><rect key={i} x="210" y={91+i*16} width="40" height="8" rx="1" fill="#007ca6"/>)}
          <rect x="45" y="206" width="205" height="11" fill="#a02555"/>
          {[0,1,2,3,4,5].map(i=><rect key={i} x="45" y={238+i*15} width="74" height="7" fill="#007ca6"/>)}
          <circle cx="190" cy="280" r="53" fill="#a02555"/>
          <path d="M190 280l53-13a55 55 0 0 1-4 29z" fill="#007ca6" stroke="white" strokeWidth="3"/>
          <path d="M190 280l9-55a55 55 0 0 1 44 42z" fill="#b82b61" stroke="white" strokeWidth="3"/>
        </svg>
        <p className="relative mt-4 text-center text-xs font-medium text-white/80 md:absolute md:bottom-8 md:mt-0">Minh bạch · Chính xác · Bảo mật</p>
      </div>
      <section className="flex flex-col justify-center p-6 sm:p-8">
        {onBack&&<button type="button" onClick={onBack} className="mb-4 inline-flex w-fit items-center gap-2 text-xs font-semibold text-[#007ca6] hover:underline"><ArrowLeft size={15}/> Quay lại</button>}
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#a02555] text-white"><ShieldCheck size={26}/></div>
          <div><h1 className="text-xl font-extrabold tracking-tight text-slate-950">ĐĂNG NHẬP HỆ THỐNG</h1><p className="text-sm text-slate-600">{subtitle}</p></div>
        </div>
        {children}
      </section>
    </div>
  </div>;
}
