import React from 'react';
import { Clock3, LogOut, School } from 'lucide-react';
import SchoolJoinPanel from './SchoolJoinPanel';

type Props = {
  uid: string;
  name: string;
  email: string;
  joinCode?: string | null;
  onSignOut: () => void;
};

// Tài khoản đã đăng ký nhưng chưa được kích hoạt: không còn phải chờ quản trị hệ thống.
// Giáo viên gửi yêu cầu vào trường; hiệu trưởng khởi tạo trường của mình.
export default function PendingAccountScreen({ uid, name, email, joinCode, onSignOut }: Props) {
  return <main className="flex min-h-screen items-center justify-center bg-[#f4f6fa] p-4 text-slate-900">
    <section className="w-full max-w-lg rounded-[28px] border border-slate-200 bg-white p-6 shadow-[0_24px_60px_-35px_rgba(15,23,42,0.45)] sm:p-8">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-700"><School size={22} /></span>
        <div><p className="text-xs font-semibold uppercase tracking-widest text-indigo-600">Edu AI · Tham gia trường</p><h1 className="text-xl font-bold">Xin chào {name || 'thầy/cô'}</h1></div>
      </div>
      <p className="mt-4 flex items-start gap-2 rounded-xl bg-slate-50 p-3 text-sm leading-6 text-slate-600"><Clock3 size={18} className="mt-0.5 shrink-0 text-amber-600" />
        Tài khoản <strong className="mx-1">{email}</strong> chưa được kích hoạt. Hãy gửi yêu cầu vào trường của bạn — ban giám hiệu duyệt là dùng được ngay, không cần chờ quản trị hệ thống.</p>
      <div className="mt-5">
        <SchoolJoinPanel uid={uid} name={name} email={email} initialCode={joinCode || ''} allowCreate />
      </div>
      <button type="button" onClick={onSignOut} className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-slate-500 hover:text-slate-800"><LogOut size={16} /> Đăng xuất</button>
    </section>
  </main>;
}
