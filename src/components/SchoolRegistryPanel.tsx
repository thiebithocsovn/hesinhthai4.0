import React, { useEffect, useMemo, useState } from 'react';
import { collection, deleteField, doc, onSnapshot, serverTimestamp, writeBatch, updateDoc } from 'firebase/firestore';
import { BadgeCheck, Building2, ChevronDown, Search, SlidersHorizontal } from 'lucide-react';
import { db } from '../firebase';
import type { Teacher } from '../types';
import type { KpiSchool } from '../lib/kpi';
import { permissionAppsByGroup, schoolCeiling } from '../lib/schoolAccess';

type SchoolRow = KpiSchool & { id: string };
type Props = { teachers: Teacher[] };

const secondary = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';
const primary = 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#31499c] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#21377c] disabled:opacity-50';

// Quản trị hệ thống: xác minh trường do hiệu trưởng khởi tạo và đặt gói ứng dụng tối đa.
// Việc duyệt từng giáo viên đã được giao cho ban giám hiệu của trường.
export default function SchoolRegistryPanel({ teachers }: Props) {
  const [schools, setSchools] = useState<SchoolRow[]>([]);
  const [open, setOpen] = useState(true);
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [ceilingFor, setCeilingFor] = useState<SchoolRow | null>(null);
  const [ceilingDraft, setCeilingDraft] = useState<string[] | null>(null);
  const groups = useMemo(() => permissionAppsByGroup(), []);

  useEffect(() => onSnapshot(collection(db, 'kpiSchools'),
    snapshot => setSchools(snapshot.docs.map(item => ({ id: item.id, ...item.data() } as SchoolRow))),
    err => setError((err as { code?: string }).code === 'permission-denied' ? 'Chưa đọc được danh sách trường: cần triển khai Firestore rules mới.' : String(err))), []);

  const owners = useMemo(() => new Map(teachers.map(t => [t.id, t])), [teachers]);
  const pending = schools.filter(s => s.status === 'pending');
  const rows = schools
    .filter(s => filter === 'all' || s.status === 'pending')
    .filter(s => (s.name + ' ' + s.id + ' ' + (owners.get(s.ownerUid)?.email || '')).toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')))
    .sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  async function run(action: () => Promise<string>) {
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try { setMessage(await action()); } catch (err) { setError(err instanceof Error ? err.message : 'Không lưu được.'); } finally { setBusy(false); }
  }

  function verify(school: SchoolRow) {
    void run(async () => {
      const owner = owners.get(school.ownerUid);
      const batch = writeBatch(db);
      batch.update(doc(db, 'kpiSchools', school.id), { status: 'verified', verifiedAt: serverTimestamp() });
      if (owner) {
        batch.update(doc(db, 'teachers', owner.id), { status: 'active', ...(owner.schoolId ? {} : { schoolId: school.id }) });
      }
      await batch.commit();
      return 'Đã xác minh ' + school.name + (owner ? ' và kích hoạt tài khoản hiệu trưởng ' + owner.name + '.' : '. (Không tìm thấy hồ sơ hiệu trưởng trong danh sách giáo viên.)');
    });
  }

  function unverify(school: SchoolRow) {
    if (!window.confirm('Chuyển ' + school.name + ' về trạng thái chờ xác minh? Ban giám hiệu sẽ không kích hoạt được tài khoản mới.')) return;
    void run(async () => { await updateDoc(doc(db, 'kpiSchools', school.id), { status: 'pending' }); return 'Đã chuyển ' + school.name + ' về chờ xác minh.'; });
  }

  function saveCeiling() {
    if (!ceilingFor) return;
    const target = ceilingFor;
    void run(async () => {
      await updateDoc(doc(db, 'kpiSchools', target.id), { appCeiling: ceilingDraft === null ? deleteField() : ceilingDraft });
      setCeilingFor(null);
      return 'Đã lưu gói tối đa cho ' + target.name + '. Ban giám hiệu cần bấm “Đồng bộ quyền ứng dụng” để áp dụng cho thành viên.';
    });
  }

  return <section className="mx-4 mt-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:mx-6">
    <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)} className="flex w-full items-center justify-between gap-3 text-left">
      <span className="flex items-center gap-2 font-bold text-slate-900"><Building2 size={18} className="text-indigo-700" /> Trường học trong hệ sinh thái
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">{schools.length}</span>
        {pending.length > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">{pending.length} chờ xác minh</span>}
      </span>
      <ChevronDown size={18} className={open ? 'rotate-180 transition-transform' : 'transition-transform'} />
    </button>
    {open && <div className="mt-3">
      <p className="text-sm text-slate-500">Hiệu trưởng tự khởi tạo trường; bạn chỉ cần xác minh trường thật. Sau khi xác minh, ban giám hiệu tự duyệt và kích hoạt giáo viên của trường mình.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <div className="flex rounded-lg bg-slate-100 p-1 text-xs font-semibold">
          <button type="button" onClick={() => setFilter('pending')} className={'rounded-md px-3 py-1.5 ' + (filter === 'pending' ? 'bg-white shadow-sm' : 'text-slate-600')}>Chờ xác minh</button>
          <button type="button" onClick={() => setFilter('all')} className={'rounded-md px-3 py-1.5 ' + (filter === 'all' ? 'bg-white shadow-sm' : 'text-slate-600')}>Tất cả</button>
        </div>
        <label className="relative min-w-52 flex-1"><Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
          <input aria-label="Tìm trường" value={search} onChange={e => setSearch(e.target.value)} placeholder="Tìm tên trường, mã, email hiệu trưởng..." className="w-full rounded-lg border border-slate-300 py-2 pl-8 pr-3 text-sm outline-none focus:border-indigo-500" /></label>
      </div>
      {message && <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-2.5 text-sm text-emerald-800">{message}</p>}
      {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-2.5 text-sm text-rose-800">{error}</p>}
      <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm">
        <thead className="border-b text-xs text-slate-500"><tr><th className="py-2">Trường</th><th>Hiệu trưởng</th><th>Trạng thái</th><th>Gói tối đa</th><th className="text-right">Thao tác</th></tr></thead>
        <tbody>{rows.map(school => {
          const owner = owners.get(school.ownerUid);
          const ceiling = schoolCeiling(school);
          const verified = school.status !== 'pending';
          return <tr key={school.id} className="border-b border-slate-100">
            <td className="py-2.5"><p className="font-semibold">{school.name}</p><p className="font-mono text-xs text-slate-500">{school.id}</p></td>
            <td>{owner ? <><p>{owner.name}</p><p className="text-xs text-slate-500">{owner.email} · {owner.province || owner.school}{owner.status !== 'active' ? ' · chưa kích hoạt' : ''}</p></> : <span className="text-xs text-slate-400">{school.ownerUid}</span>}</td>
            <td><span className={'rounded-full px-2 py-0.5 text-xs font-semibold ' + (verified ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800')}>{verified ? 'Đã xác minh' : 'Chờ xác minh'}</span></td>
            <td className="text-xs text-slate-600">{ceiling ? ceiling.length + ' ứng dụng' : 'Không giới hạn'}</td>
            <td className="space-x-1.5 text-right">
              {!verified && <button type="button" className={primary} disabled={busy} onClick={() => verify(school)}><BadgeCheck size={14} /> Xác minh</button>}
              <button type="button" className={secondary} disabled={busy} onClick={() => { setCeilingFor(school); setCeilingDraft(ceiling ? [...ceiling] : null); }}><SlidersHorizontal size={14} /> Gói</button>
              {verified && school.status === 'verified' && <button type="button" className={secondary} disabled={busy} onClick={() => unverify(school)}>Hủy xác minh</button>}
            </td>
          </tr>;
        })}</tbody>
      </table>{!rows.length && <p className="py-4 text-sm text-slate-500">{filter === 'pending' ? 'Không có trường nào chờ xác minh.' : 'Chưa có trường nào.'}</p>}</div>
    </div>}

    {ceilingFor && <div className="fixed inset-0 z-[120] overflow-y-auto bg-[#101d36]/65 p-4 backdrop-blur-sm"><div role="dialog" aria-modal="true" aria-label={'Gói tối đa của ' + ceilingFor.name} className="mx-auto my-6 max-w-xl rounded-3xl bg-white p-6 shadow-2xl">
      <h3 className="text-lg font-bold">Gói ứng dụng tối đa · {ceilingFor.name}</h3>
      <p className="mt-1 text-sm text-slate-500">Ban giám hiệu chỉ cấp được ứng dụng trong gói này.</p>
      <label className="mt-3 flex items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-4 w-4 accent-indigo-700" checked={ceilingDraft === null} onChange={e => setCeilingDraft(e.target.checked ? null : groups.flatMap(g => g.apps.map(a => a.id)))} /> Không giới hạn (mọi ứng dụng, kể cả ứng dụng thêm sau này)</label>
      {ceilingDraft !== null && <div className="mt-3 space-y-3">{groups.map(group => <div key={group.group}>
        <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{group.group}</p>
        <div className="mt-1 grid gap-1 sm:grid-cols-2">{group.apps.map(app => <label key={app.id} className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-indigo-700" checked={ceilingDraft.includes(app.id)} onChange={() => setCeilingDraft(old => old && (old.includes(app.id) ? old.filter(id => id !== app.id) : [...old, app.id]))} />{app.name}
        </label>)}</div>
      </div>)}</div>}
      <div className="mt-5 flex justify-end gap-2"><button type="button" className={secondary} onClick={() => setCeilingFor(null)}>Hủy</button><button type="button" className={primary} disabled={busy} onClick={saveCeiling}>Lưu gói</button></div>
    </div></div>}
  </section>;
}
