import React, { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { Building2, Clock3, Plus, Send, X } from 'lucide-react';
import { db } from '../firebase';
import { NEW_SCHOOL_CODE_PATTERN, SCHOOL_CODE_PATTERN } from '../lib/schoolAccess';
import { cancelJoinRequest, createSchool, sendJoinRequest, type JoinRequest } from '../lib/schoolService';

type Props = {
  uid: string;
  name: string;
  email: string;
  initialCode?: string;
  /** Mã trường cố định (đã biết trường), chỉ hiển thị form gửi yêu cầu. */
  lockedCode?: string;
  /** Hiện phần khởi tạo trường mới cho hiệu trưởng. */
  allowCreate?: boolean;
  onCreated?: (code: string) => void;
};

const inputClass = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100';
const primary = 'inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#31499c] px-4 py-3 text-sm font-semibold text-white hover:bg-[#21377c] disabled:opacity-50';
const secondary = 'inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';
const REQUEST_KEY = 'edu-ai.join-request';

function rememberedCode(uid: string): string {
  try { return localStorage.getItem(REQUEST_KEY + '.' + uid) || ''; } catch { return ''; }
}

export default function SchoolJoinPanel({ uid, name, email, initialCode = '', lockedCode, allowCreate = false, onCreated }: Props) {
  const [code, setCode] = useState(lockedCode || initialCode || rememberedCode(uid));
  const [trackedCode, setTrackedCode] = useState(lockedCode || initialCode || rememberedCode(uid));
  const [team, setTeam] = useState('');
  const [note, setNote] = useState('');
  const [request, setRequest] = useState<JoinRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [schoolName, setSchoolName] = useState('');
  const [newCode, setNewCode] = useState('');

  useEffect(() => {
    setRequest(null);
    if (!SCHOOL_CODE_PATTERN.test(trackedCode)) return;
    return onSnapshot(doc(db, 'kpiSchools', trackedCode, 'requests', uid),
      snapshot => setRequest(snapshot.exists() ? snapshot.data() as JoinRequest : null),
      () => setRequest(null));
  }, [trackedCode, uid]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const target = (lockedCode || code).trim();
    if (!SCHOOL_CODE_PATTERN.test(target)) { setError('Mã trường gồm 4–128 ký tự: chữ, số, gạch ngang hoặc gạch dưới.'); return; }
    if (!email) { setError('Tài khoản cần có email để nhà trường nhận diện.'); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      await sendJoinRequest(db, target, { uid, name, email, team, note });
      try { localStorage.setItem(REQUEST_KEY + '.' + uid, target); } catch { /* storage unavailable */ }
      setTrackedCode(target);
      setMessage('Đã gửi yêu cầu tới trường ' + target + '. Ban giám hiệu duyệt xong, bạn đăng nhập lại là dùng được ngay.');
    } catch (err) {
      setError((err as { code?: string })?.code === 'permission-denied'
        ? 'Không gửi được: mã trường không đúng hoặc bạn đã có yêu cầu đang chờ. Kiểm tra lại mã do nhà trường gửi.'
        : err instanceof Error ? err.message : 'Không gửi được yêu cầu.');
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (!request) return;
    setBusy(true); setError('');
    try {
      await cancelJoinRequest(db, trackedCode, uid);
      try { localStorage.removeItem(REQUEST_KEY + '.' + uid); } catch { /* storage unavailable */ }
      setMessage('Đã hủy yêu cầu.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không hủy được yêu cầu.');
    } finally {
      setBusy(false);
    }
  }

  async function create() {
    const target = newCode.trim().toUpperCase();
    if (!NEW_SCHOOL_CODE_PATTERN.test(target)) { setError('Mã trường mới gồm 4–32 ký tự: chữ IN HOA, số, gạch ngang hoặc gạch dưới.'); return; }
    if (!schoolName.trim() || schoolName.trim().length > 160) { setError('Nhập tên trường (tối đa 160 ký tự).'); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      await createSchool(db, target, schoolName, uid);
      setMessage('Đã khởi tạo ' + schoolName.trim() + ' (mã ' + target + '). Trường đang chờ quản trị hệ thống xác minh; khi xác minh xong, tài khoản của bạn được kích hoạt.');
      setShowCreate(false);
      onCreated?.(target);
    } catch (err) {
      setError((err as { code?: string })?.code === 'permission-denied'
        ? 'Không khởi tạo được: mã trường có thể đã được dùng. Nếu trường đã có trên hệ thống, hãy gửi yêu cầu tham gia.'
        : err instanceof Error ? err.message : 'Không khởi tạo được trường.');
    } finally {
      setBusy(false);
    }
  }

  return <div>
    {request ? <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
      <p className="flex items-center gap-2 font-semibold text-amber-900"><Clock3 size={18} /> Đang chờ ban giám hiệu duyệt</p>
      <p className="mt-1 text-sm text-amber-900">Yêu cầu gửi tới trường <strong className="font-mono">{trackedCode}</strong>{request.team ? ' · tổ ' + request.team : ''}. Khi được duyệt, tài khoản sẽ được kích hoạt và cấp ứng dụng theo vai trò.</p>
      <button type="button" className={secondary + ' mt-3'} disabled={busy} onClick={() => void cancel()}><X size={16} /> Hủy yêu cầu</button>
    </div> : <form onSubmit={submit} className="space-y-3">
      {!lockedCode && <label className="block text-sm font-semibold text-slate-700">Mã trường
        <input className={inputClass + ' mt-1 font-mono'} value={code} onChange={e => setCode(e.target.value.trim())} placeholder="Mã do nhà trường gửi (hoặc mở link mời)" autoComplete="off" spellCheck={false} maxLength={128} /></label>}
      <label className="block text-sm font-semibold text-slate-700">Tổ / bộ phận <span className="font-normal text-slate-400">(không bắt buộc)</span>
        <input className={inputClass + ' mt-1'} value={team} onChange={e => setTeam(e.target.value)} placeholder="Ví dụ: Tổ Toán – Tin" maxLength={120} /></label>
      <label className="block text-sm font-semibold text-slate-700">Ghi chú cho ban giám hiệu <span className="font-normal text-slate-400">(không bắt buộc)</span>
        <input className={inputClass + ' mt-1'} value={note} onChange={e => setNote(e.target.value)} placeholder="Ví dụ: Giáo viên chủ nhiệm 7A" maxLength={300} /></label>
      <button type="submit" className={primary} disabled={busy}><Send size={16} /> Gửi yêu cầu tham gia trường</button>
    </form>}
    {message && <p role="status" className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}
    {error && <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {allowCreate && <div className="mt-5 border-t border-slate-100 pt-4">
      <button type="button" aria-expanded={showCreate} className="flex w-full items-center justify-between text-sm font-semibold text-slate-600" onClick={() => setShowCreate(v => !v)}>
        <span className="flex items-center gap-2"><Building2 size={16} /> Tôi là hiệu trưởng – khởi tạo trường mới</span><Plus size={16} />
      </button>
      {showCreate && <div className="mt-3 space-y-3">
        <label className="block text-sm font-medium">Tên trường<input className={inputClass + ' mt-1'} value={schoolName} onChange={e => setSchoolName(e.target.value)} placeholder="Tên đầy đủ của đơn vị" maxLength={160} /></label>
        <label className="block text-sm font-medium">Mã trường<input className={inputClass + ' mt-1 font-mono'} value={newCode} onChange={e => setNewCode(e.target.value.toUpperCase())} placeholder="Ví dụ: THCS-SAO-MAI" maxLength={32} autoComplete="off" spellCheck={false} /></label>
        <p className="text-xs leading-5 text-slate-500">Có thể dùng mã cơ sở giáo dục của Bộ GD&ĐT nếu đúng. Trường mới ở trạng thái chờ xác minh; quản trị hệ thống xác minh xong sẽ kích hoạt tài khoản của bạn và giáo viên được duyệt.</p>
        <button type="button" className={secondary + ' w-full'} disabled={busy || !schoolName.trim() || !NEW_SCHOOL_CODE_PATTERN.test(newCode.trim())} onClick={() => void create()}><Plus size={16} /> Khởi tạo trường</button>
      </div>}
    </div>}
  </div>;
}
