import React, { useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { Check, ClipboardList, Copy, Crown, History, Link2, QrCode, RefreshCw, ShieldCheck, Trash2, UserCheck, UserPlus, Users, X } from 'lucide-react';
import { db } from '../firebase';
import type { KpiMember, KpiRole, KpiSchool } from '../lib/kpi';
import {
  EDITABLE_ROLE_APPS, MEMBER_ROLES, buildJoinLink, effectiveApps, normalizeRoleApps, permissionAppsByGroup,
  roleLabel, schoolCeiling, schoolIsVerified, type SchoolRole,
} from '../lib/schoolAccess';
import {
  approveJoinRequest, rejectJoinRequest, removeMember, saveMember, saveRoleApps, syncSchoolApps, transferOwnership,
  type AuditLogItem, type JoinRequest,
} from '../lib/schoolService';
import type { PermissionAppId } from '../lib/appPermissions';

type Props = {
  schoolId: string;
  school: KpiSchool;
  uid: string;
  userName: string;
  role: SchoolRole;
};
type Tab = 'members' | 'apps' | 'invite' | 'log';

const box = 'rounded-[24px] border border-slate-200 bg-white p-5 sm:p-6 shadow-[0_14px_45px_-30px_rgba(15,23,42,0.3)]';
const inputClass = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100';
const primary = 'inline-flex items-center justify-center gap-2 rounded-xl bg-[#31499c] px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#21377c] disabled:opacity-50';
const secondary = 'inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';

function explain(error: unknown): string {
  const code = (error as { code?: string })?.code;
  if (code === 'permission-denied') {
    return 'Không đủ quyền hoặc tài khoản đang thuộc trường khác / chưa được kích hoạt. Nếu trường đang chờ xác minh, chỉ duyệt được tài khoản đã kích hoạt.';
  }
  if (code === 'not-found') return 'Không tìm thấy hồ sơ tài khoản Edu AI tương ứng.';
  return error instanceof Error ? error.message : 'Có lỗi khi lưu dữ liệu.';
}

function formatTime(value?: { toDate?: () => Date } | null): string {
  const date = value?.toDate?.();
  return date ? date.toLocaleString('vi-VN') : '';
}

export default function SchoolAdmin({ schoolId, school, uid, userName, role }: Props) {
  const isOwner = role === 'principal';
  const verified = schoolIsVerified(school);
  const [tab, setTab] = useState<Tab>('members');
  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [members, setMembers] = useState<KpiMember[]>([]);
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [assignments, setAssignments] = useState<Record<string, { team: string; role: KpiRole }>>({});
  const [editing, setEditing] = useState<KpiMember | null>(null);
  const [roleDraft, setRoleDraft] = useState(() => normalizeRoleApps(school.roleApps));
  const [roleDirty, setRoleDirty] = useState(false);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [qr, setQr] = useState('');
  const [transferTarget, setTransferTarget] = useState('');

  const joinLink = useMemo(() => buildJoinLink(window.location.origin, import.meta.env.BASE_URL || '/', schoolId), [schoolId]);
  const ceiling = schoolCeiling(school);
  const groups = useMemo(() => permissionAppsByGroup(), []);

  useEffect(() => {
    if (!roleDirty) setRoleDraft(normalizeRoleApps(school.roleApps));
  }, [school.roleApps, roleDirty]);

  useEffect(() => {
    const unsubRequests = onSnapshot(collection(db, 'kpiSchools', schoolId, 'requests'),
      snapshot => setRequests(snapshot.docs.map(item => item.data() as JoinRequest)),
      err => setError(explain(err)));
    const unsubMembers = onSnapshot(collection(db, 'kpiSchools', schoolId, 'members'),
      snapshot => setMembers(snapshot.docs.map(item => item.data() as KpiMember)),
      err => setError(explain(err)));
    return () => { unsubRequests(); unsubMembers(); };
  }, [schoolId]);

  useEffect(() => {
    if (tab !== 'log') return;
    return onSnapshot(query(collection(db, 'kpiSchools', schoolId, 'auditLog'), orderBy('createdAt', 'desc'), limit(60)),
      snapshot => setLogs(snapshot.docs.map(item => ({ id: item.id, ...item.data() } as AuditLogItem))),
      err => setError(explain(err)));
  }, [tab, schoolId]);

  useEffect(() => {
    if (tab !== 'invite' || qr) return;
    let cancelled = false;
    void import('qrcode').then(module => module.toDataURL(joinLink, { margin: 1, width: 240 })).then(url => { if (!cancelled) setQr(url); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [tab, joinLink, qr]);

  async function run(action: () => Promise<string | void>) {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const message = await action();
      if (message) setNotice(message);
    } catch (err) {
      setError(explain(err));
    } finally {
      setBusy(false);
    }
  }

  const teams = useMemo(() => [...new Set(members.map(m => m.team).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi')), [members]);
  const visibleMembers = members
    .filter(m => (m.name + ' ' + m.team + ' ' + (m.email || '')).toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')))
    .sort((a, b) => a.team.localeCompare(b.team, 'vi') || a.name.localeCompare(b.name, 'vi'));
  const canEditMember = (member: KpiMember) => isOwner || member.role !== 'vice_principal';
  const roleOptions = MEMBER_ROLES.filter(item => isOwner || item !== 'vice_principal');
  const vicePrincipals = members.filter(m => m.role === 'vice_principal' && m.status === 'active' && m.uid !== uid);

  function assignmentFor(request: JoinRequest) {
    return assignments[request.uid] || { team: request.team || '', role: 'teacher' as KpiRole };
  }

  async function approve(request: JoinRequest) {
    const assignment = assignmentFor(request);
    if (!assignment.team.trim()) { setError('Chọn tổ / bộ phận cho ' + request.name + ' trước khi duyệt.'); return; }
    await run(async () => {
      await approveJoinRequest(db, schoolId, school, uid, request, assignment);
      return 'Đã duyệt ' + request.name + (verified ? '. Tài khoản đã được kích hoạt và cấp ứng dụng theo vai trò.' : '. Ứng dụng đã được cấp theo vai trò.');
    });
  }

  async function approveAll() {
    const ready = requests.filter(r => assignmentFor(r).team.trim());
    if (!ready.length) { setError('Các yêu cầu cần có tổ / bộ phận trước khi duyệt nhanh.'); return; }
    await run(async () => {
      const failed: string[] = [];
      for (const request of ready) {
        try { await approveJoinRequest(db, schoolId, school, uid, request, assignmentFor(request)); } catch { failed.push(request.name); }
      }
      if (failed.length) throw new Error('Đã duyệt ' + (ready.length - failed.length) + ' yêu cầu. Chưa duyệt được: ' + failed.join(', ') + '.');
      return 'Đã duyệt ' + ready.length + ' yêu cầu.';
    });
  }

  async function saveEditing() {
    if (!editing) return;
    if (!editing.name.trim() || !editing.team.trim()) { setError('Nhập họ tên và tổ / bộ phận.'); return; }
    await run(async () => {
      const result = await saveMember(db, schoolId, school, uid, editing, 'Cập nhật ' + editing.name + ': ' + roleLabel(editing.role) + ', ' + editing.team + (editing.status === 'disabled' ? ' (tạm khóa)' : ''));
      setEditing(null);
      return result === 'synced' ? 'Đã lưu thành viên và cập nhật quyền ứng dụng.' : 'Đã lưu thành viên. Chưa cập nhật được quyền ứng dụng (tài khoản thuộc trường khác hoặc chưa xin vào trường).';
    });
  }

  async function remove(member: KpiMember) {
    if (!window.confirm('Cho ' + member.name + ' rời trường? Tài khoản trở về trạng thái độc lập, dữ liệu KPI đã nộp vẫn được giữ.')) return;
    await run(async () => { await removeMember(db, schoolId, uid, member); setEditing(null); return 'Đã cho ' + member.name + ' rời trường.'; });
  }

  async function saveRoles(applyNow: boolean) {
    await run(async () => {
      const payload: Record<string, string[]> = {};
      for (const item of EDITABLE_ROLE_APPS) payload[item] = roleDraft[item];
      await saveRoleApps(db, schoolId, uid, payload);
      setRoleDirty(false);
      if (!applyNow) return 'Đã lưu gói ứng dụng theo vai trò.';
      const result = await syncSchoolApps(db, schoolId, { ...school, roleApps: payload }, members);
      return 'Đã lưu và áp dụng cho ' + result.ok + ' tài khoản.' + (result.failed.length ? ' Chưa áp dụng được: ' + result.failed.join(', ') + '.' : '');
    });
  }

  async function syncNow() {
    await run(async () => {
      const result = await syncSchoolApps(db, schoolId, school, members);
      return 'Đã đồng bộ quyền cho ' + result.ok + ' tài khoản.' + (result.failed.length ? ' Chưa đồng bộ được: ' + result.failed.join(', ') + ' (thuộc trường khác hoặc chưa xin vào trường).' : '');
    });
  }

  async function transfer() {
    const target = vicePrincipals.find(m => m.uid === transferTarget);
    if (!target) return;
    if (!window.confirm('Chuyển quyền chủ trường cho ' + target.name + '? Bạn sẽ ở lại với vai trò Phó hiệu trưởng.')) return;
    await run(async () => { await transferOwnership(db, schoolId, uid, userName, target); setTransferTarget(''); return 'Đã chuyển quyền chủ trường cho ' + target.name + '.'; });
  }

  const copy = (value: string, label: string) => {
    void navigator.clipboard.writeText(value).then(() => setNotice(label)).catch(() => setError('Không sao chép được. Hãy sao chép thủ công.'));
  };

  function toggleRoleApp(roleId: KpiRole, appId: PermissionAppId) {
    setRoleDirty(true);
    setRoleDraft(old => {
      const has = old[roleId].includes(appId);
      return { ...old, [roleId]: has ? old[roleId].filter(id => id !== appId) : [...old[roleId], appId] };
    });
  }

  function toggleMemberApp(appId: PermissionAppId) {
    if (!editing) return;
    const base = new Set(normalizeRoleApps(school.roleApps)[editing.role]);
    const grant = new Set(editing.grantApps || []);
    const revoke = new Set(editing.revokeApps || []);
    const current = effectiveApps({ role: editing.role, roleApps: school.roleApps, ceiling, grantApps: editing.grantApps, revokeApps: editing.revokeApps }).includes(appId);
    if (current) {
      grant.delete(appId);
      if (base.has(appId)) revoke.add(appId);
    } else {
      revoke.delete(appId);
      if (!base.has(appId)) grant.add(appId);
    }
    setEditing({ ...editing, grantApps: [...grant], revokeApps: [...revoke] });
  }

  const tabs: { key: Tab; label: string; icon: typeof Users; badge?: number }[] = [
    { key: 'members', label: 'Thành viên & yêu cầu', icon: Users, badge: requests.length },
    { key: 'apps', label: 'Phân quyền ứng dụng', icon: ShieldCheck },
    { key: 'invite', label: 'Mời giáo viên', icon: UserPlus },
    { key: 'log', label: 'Nhật ký', icon: History },
  ];

  return <div className="space-y-4">
    <section className={box}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-indigo-600">Quản trị trường</p>
          <h2 className="mt-1 text-xl font-bold">{school.name}</h2>
          <p className="mt-1 text-sm text-slate-500">Mã trường <span className="font-mono font-semibold text-slate-700">{schoolId}</span> · Bạn là {roleLabel(role)} · {members.length} thành viên</p>
        </div>
        <span className={'rounded-full px-3 py-1 text-xs font-bold ' + (verified ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800')}>{verified ? 'Đã xác minh' : 'Chờ quản trị hệ thống xác minh'}</span>
      </div>
      {!verified && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm leading-6 text-amber-900">Trường đang chờ xác minh. Bạn vẫn dùng EduKPI và thêm được giáo viên <strong>đã kích hoạt</strong>; tài khoản mới đăng ký sẽ được kích hoạt tự động khi bạn duyệt sau khi trường được xác minh.</p>}
      <nav className="mt-4 flex gap-1 overflow-x-auto" aria-label="Quản trị trường">
        {tabs.map(item => <button key={item.key} type="button" onClick={() => setTab(item.key)} aria-current={tab === item.key ? 'page' : undefined}
          className={'flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold ' + (tab === item.key ? 'bg-[#243d78] text-white' : 'text-slate-600 hover:bg-slate-100')}>
          <item.icon size={16} />{item.label}{!!item.badge && <span className="rounded-full bg-amber-400 px-2 text-[11px] font-bold text-amber-950">{item.badge}</span>}
        </button>)}
      </nav>
    </section>

    {notice && <p role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
    {error && <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}

    {tab === 'members' && <>
      <section className={box}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h3 className="font-bold">Yêu cầu chờ duyệt ({requests.length})</h3><p className="text-sm text-slate-500">Chọn tổ và vai trò rồi bấm Duyệt. Tài khoản được gắn vào trường và nhận ứng dụng theo vai trò ngay.</p></div>
          {requests.length > 1 && <button type="button" className={secondary} disabled={busy} onClick={() => void approveAll()}><Check size={16} /> Duyệt tất cả</button>}
        </div>
        {!requests.length && <p className="mt-4 text-sm text-slate-500">Chưa có yêu cầu mới. Gửi link mời ở tab “Mời giáo viên”.</p>}
        <div className="mt-3 space-y-2">
          {requests.map(request => {
            const assignment = assignmentFor(request);
            return <div key={request.uid} className="grid gap-2 rounded-xl border border-slate-200 p-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.9fr)_auto] md:items-center">
              <div className="min-w-0"><p className="truncate font-semibold">{request.name}</p><p className="truncate text-xs text-slate-500">{request.email}{request.note ? ' · ' + request.note : ''}</p><p className="text-[11px] text-slate-400">{formatTime(request.createdAt)}</p></div>
              <label className="text-xs text-slate-600"><span className="sr-only">Tổ của {request.name}</span>
                <input list="school-teams" className={inputClass} placeholder="Tổ / bộ phận" value={assignment.team} onChange={e => setAssignments(old => ({ ...old, [request.uid]: { ...assignment, team: e.target.value } }))} /></label>
              <label className="text-xs text-slate-600"><span className="sr-only">Vai trò của {request.name}</span>
                <select className={inputClass} value={assignment.role} onChange={e => setAssignments(old => ({ ...old, [request.uid]: { ...assignment, role: e.target.value as KpiRole } }))}>
                  {roleOptions.map(item => <option key={item} value={item}>{roleLabel(item)}</option>)}
                </select></label>
              <div className="flex gap-2">
                <button type="button" className={primary} disabled={busy} onClick={() => void approve(request)}><UserCheck size={16} /> Duyệt</button>
                <button type="button" aria-label={'Từ chối ' + request.name} className={secondary} disabled={busy} onClick={() => void run(async () => { await rejectJoinRequest(db, schoolId, uid, request); return 'Đã từ chối yêu cầu của ' + request.name + '.'; })}><X size={16} /></button>
              </div>
            </div>;
          })}
        </div>
        <datalist id="school-teams">{teams.map(team => <option key={team} value={team} />)}</datalist>
      </section>

      <section className={box}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">Thành viên ({members.length})</h3>
          <div className="flex flex-wrap gap-2">
            <input aria-label="Tìm thành viên" className={inputClass + ' w-56'} placeholder="Tìm tên, tổ, email..." value={search} onChange={e => setSearch(e.target.value)} />
            <button type="button" className={secondary} disabled={busy} onClick={() => void syncNow()}><RefreshCw size={16} /> Đồng bộ quyền ứng dụng</button>
          </div>
        </div>
        <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b text-xs text-slate-500"><tr><th className="py-2">Họ tên</th><th>Tổ / bộ phận</th><th>Vai trò</th><th>Ứng dụng</th><th>Trạng thái</th><th></th></tr></thead>
          <tbody>
            <tr className="border-b border-slate-100"><td className="py-3 font-semibold"><Crown size={14} className="mr-1 inline text-amber-500" />{school.ownerUid === uid ? userName + ' (bạn)' : 'Chủ trường'}</td><td>Ban giám hiệu</td><td>Hiệu trưởng</td><td className="text-xs text-slate-500">Toàn bộ gói của trường</td><td className="text-xs text-emerald-700">Hoạt động</td><td></td></tr>
            {visibleMembers.map(member => {
              const apps = effectiveApps({ role: member.role, roleApps: school.roleApps, ceiling, grantApps: member.grantApps, revokeApps: member.revokeApps });
              const custom = !!(member.grantApps?.length || member.revokeApps?.length);
              return <tr key={member.uid} className="border-b border-slate-100">
                <td className="py-3"><p className="font-medium">{member.name}</p>{member.email && <p className="text-xs text-slate-500">{member.email}</p>}</td>
                <td>{member.team}</td><td>{roleLabel(member.role)}</td>
                <td className="text-xs text-slate-600">{member.status === 'active' ? apps.length + ' ứng dụng' : '—'}{custom && <span className="ml-1 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">riêng</span>}</td>
                <td className={'text-xs ' + (member.status === 'active' ? 'text-emerald-700' : 'text-rose-700')}>{member.status === 'active' ? 'Hoạt động' : 'Tạm khóa'}</td>
                <td className="text-right">{canEditMember(member) && <button type="button" className="text-xs font-semibold text-indigo-700 hover:underline" onClick={() => setEditing({ ...member })}>Chỉnh sửa</button>}</td>
              </tr>;
            })}
          </tbody>
        </table>{!members.length && <p className="py-4 text-sm text-slate-500">Chưa có thành viên. Duyệt yêu cầu tham gia để thêm.</p>}</div>
      </section>

      {isOwner && <section className={box}>
        <h3 className="font-bold">Chuyển quyền chủ trường</h3>
        <p className="mt-1 text-sm text-slate-500">Dùng khi hiệu trưởng nghỉ hưu hoặc chuyển công tác. Chỉ chuyển được cho phó hiệu trưởng đang hoạt động; bạn sẽ ở lại với vai trò phó hiệu trưởng.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <select aria-label="Người nhận quyền chủ trường" className={inputClass + ' w-auto min-w-60'} value={transferTarget} onChange={e => setTransferTarget(e.target.value)}>
            <option value="">{vicePrincipals.length ? 'Chọn phó hiệu trưởng' : 'Chưa có phó hiệu trưởng'}</option>
            {vicePrincipals.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}
          </select>
          <button type="button" className={secondary} disabled={busy || !transferTarget} onClick={() => void transfer()}><Crown size={16} /> Chuyển quyền</button>
        </div>
      </section>}
    </>}

    {tab === 'apps' && <section className={box}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h3 className="font-bold">Gói ứng dụng theo vai trò</h3>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">Bật / tắt ứng dụng cho cả nhóm vai trò thay vì từng người. Quyền thực tế = gói tối đa của trường ∩ (gói vai trò + cấp thêm riêng − thu hồi riêng). Hiệu trưởng luôn dùng toàn bộ gói của trường. Quyền được kiểm tra lại ở máy chủ.</p></div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={secondary} disabled={busy || !roleDirty} onClick={() => void saveRoles(false)}>Lưu</button>
          <button type="button" className={primary} disabled={busy} onClick={() => void saveRoles(true)}><ShieldCheck size={16} /> Lưu &amp; áp dụng cho thành viên</button>
        </div>
      </div>
      {ceiling && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">Gói tối đa do quản trị hệ thống đặt: {ceiling.length} ứng dụng. Ứng dụng ngoài gói được làm mờ.</p>}
      <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[620px] text-left text-sm">
        <thead className="sticky top-0 bg-white text-xs text-slate-500"><tr><th className="py-2">Ứng dụng</th>{EDITABLE_ROLE_APPS.map(item => <th key={item} className="px-2 text-center">{roleLabel(item)}</th>)}</tr></thead>
        <tbody>{groups.map(group => <React.Fragment key={group.group}>
          <tr><td colSpan={EDITABLE_ROLE_APPS.length + 1} className="bg-slate-50 px-2 py-2 text-xs font-bold uppercase tracking-wide text-slate-500">{group.group}</td></tr>
          {group.apps.map(app => {
            const outside = !!ceiling && !ceiling.includes(app.id);
            return <tr key={app.id} className={'border-b border-slate-100 ' + (outside ? 'opacity-40' : '')}>
              <td className="py-2 pr-2">{app.name}</td>
              {EDITABLE_ROLE_APPS.map(item => <td key={item} className="px-2 text-center">
                <input type="checkbox" className="h-4 w-4 accent-indigo-700" aria-label={app.name + ' cho ' + roleLabel(item)} disabled={outside}
                  checked={roleDraft[item].includes(app.id)} onChange={() => toggleRoleApp(item, app.id)} />
              </td>)}
            </tr>;
          })}
        </React.Fragment>)}</tbody>
      </table></div>
    </section>}

    {tab === 'invite' && <section className={box}>
      <h3 className="font-bold">Mời giáo viên tham gia</h3>
      <p className="mt-1 text-sm text-slate-500">Gửi link hoặc mã QR vào nhóm Zalo của trường. Giáo viên đăng ký / đăng nhập Edu AI rồi gửi yêu cầu; bạn chỉ cần bấm Duyệt. Không cần UID, không cần chờ quản trị hệ thống.</p>
      <div className="mt-4 grid gap-4 md:grid-cols-[260px_minmax(0,1fr)]">
        <div className="flex flex-col items-center rounded-2xl border border-slate-200 p-4">
          {qr ? <img src={qr} alt={'Mã QR mời vào ' + school.name} className="h-56 w-56" /> : <div className="flex h-56 w-56 items-center justify-center text-slate-400"><QrCode size={48} /></div>}
          {qr && <a href={qr} download={'Moi_vao_truong_' + schoolId + '.png'} className="mt-2 text-xs font-semibold text-indigo-700 hover:underline">Tải ảnh QR</a>}
        </div>
        <div className="space-y-3">
          <label className="block text-xs font-semibold text-slate-600">Link mời<div className="mt-1 flex gap-2"><input readOnly className={inputClass + ' font-mono'} value={joinLink} onFocus={e => e.currentTarget.select()} /><button type="button" className={secondary} onClick={() => copy(joinLink, 'Đã sao chép link mời.')}><Link2 size={16} /> Sao chép</button></div></label>
          <label className="block text-xs font-semibold text-slate-600">Mã trường<div className="mt-1 flex gap-2"><input readOnly className={inputClass + ' font-mono'} value={schoolId} /><button type="button" className={secondary} onClick={() => copy(schoolId, 'Đã sao chép mã trường.')}><Copy size={16} /> Sao chép</button></div></label>
          <button type="button" className={secondary} onClick={() => copy('Mời thầy cô tham gia ' + school.name + ' trên Edu AI: ' + joinLink + ' (mã trường: ' + schoolId + '). Sau khi gửi yêu cầu, ban giám hiệu sẽ duyệt.', 'Đã sao chép tin nhắn mời.')}><ClipboardList size={16} /> Sao chép tin nhắn mời</button>
          <p className="rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-600">Mã trường chỉ dùng để tìm trường, không phải mật khẩu: người có mã chỉ gửi được yêu cầu, không vào được dữ liệu cho tới khi được duyệt.</p>
        </div>
      </div>
    </section>}

    {tab === 'log' && <section className={box}>
      <h3 className="font-bold">Nhật ký phân quyền</h3>
      <p className="mt-1 text-sm text-slate-500">60 thao tác gần nhất. Nhật ký chỉ ghi thêm, không sửa hay xóa được.</p>
      <ul className="mt-3 divide-y divide-slate-100 text-sm">
        {logs.map(item => <li key={item.id} className="flex flex-wrap justify-between gap-2 py-2"><span>{item.detail}</span><span className="text-xs text-slate-400">{formatTime(item.createdAt)}</span></li>)}
      </ul>
      {!logs.length && <p className="mt-3 text-sm text-slate-500">Chưa có thao tác nào.</p>}
    </section>}

    {editing && <div className="fixed inset-0 z-[100] overflow-y-auto bg-[#101d36]/65 p-4 backdrop-blur-sm"><div role="dialog" aria-modal="true" aria-label={'Chỉnh sửa ' + editing.name} className="mx-auto my-6 max-w-2xl rounded-3xl bg-white p-6 shadow-2xl">
      <div className="flex items-start justify-between gap-3"><div><h3 className="text-lg font-bold">{editing.name}</h3>{editing.email && <p className="text-sm text-slate-500">{editing.email}</p>}</div><button type="button" className={secondary} onClick={() => setEditing(null)}>Đóng</button></div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <label className="text-xs font-medium text-slate-600">Họ và tên<input className={inputClass + ' mt-1'} value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })} /></label>
        <label className="text-xs font-medium text-slate-600">Tổ / bộ phận<input list="school-teams" className={inputClass + ' mt-1'} value={editing.team} onChange={e => setEditing({ ...editing, team: e.target.value })} /></label>
        <label className="text-xs font-medium text-slate-600">Vai trò<select className={inputClass + ' mt-1'} value={editing.role} onChange={e => setEditing({ ...editing, role: e.target.value as KpiRole })}>{roleOptions.map(item => <option key={item} value={item}>{roleLabel(item)}</option>)}</select></label>
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-rose-600" checked={editing.status === 'disabled'} onChange={e => setEditing({ ...editing, status: e.target.checked ? 'disabled' : 'active' })} /> Tạm khóa (không vào được EduKPI, không dùng ứng dụng của trường)</label>
      <h4 className="mt-5 text-sm font-bold">Ứng dụng của người này</h4>
      <p className="text-xs text-slate-500">Mặc định theo vai trò {roleLabel(editing.role)}. Bật / tắt để tạo ngoại lệ riêng.</p>
      <div className="mt-2 grid gap-1 sm:grid-cols-2">
        {groups.flatMap(group => group.apps).map(app => {
          const outside = !!ceiling && !ceiling.includes(app.id);
          const checked = effectiveApps({ role: editing.role, roleApps: school.roleApps, ceiling, grantApps: editing.grantApps, revokeApps: editing.revokeApps }).includes(app.id);
          const custom = editing.grantApps?.includes(app.id) || editing.revokeApps?.includes(app.id);
          return <label key={app.id} className={'flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm ' + (outside ? 'opacity-40' : 'hover:bg-slate-50')}>
            <input type="checkbox" className="h-4 w-4 accent-indigo-700" disabled={outside} checked={checked} onChange={() => toggleMemberApp(app.id)} />{app.name}{custom && <span className="text-[10px] font-semibold text-indigo-700">riêng</span>}
          </label>;
        })}
      </div>
      <div className="mt-5 flex flex-wrap justify-between gap-2">
        <button type="button" className={secondary + ' text-rose-700'} disabled={busy} onClick={() => void remove(editing)}><Trash2 size={16} /> Cho rời trường</button>
        <div className="flex gap-2">
          <button type="button" className={secondary} disabled={busy} onClick={() => setEditing({ ...editing, grantApps: [], revokeApps: [] })}>Về mặc định vai trò</button>
          <button type="button" className={primary} disabled={busy} onClick={() => void saveEditing()}><Check size={16} /> Lưu</button>
        </div>
      </div>
    </div></div>}
  </div>;
}
