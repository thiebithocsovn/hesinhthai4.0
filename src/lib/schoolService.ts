// Thao tác Firestore cho quản trị trường. Mọi quyền được Firestore rules kiểm tra lại;
// hàm ở đây chỉ gom các lần ghi liên quan vào một batch để không bị dở dang.

import { collection, deleteDoc, deleteField, doc, serverTimestamp, setDoc, updateDoc, writeBatch, type Firestore, type WriteBatch } from 'firebase/firestore';
import { DEFAULT_KPI_CRITERIA, type KpiMember, type KpiRole, type KpiSchool } from './kpi';
import { allowedAppsValue, auditEntry, effectiveApps, schoolCeiling, schoolIsVerified, type SchoolRole } from './schoolAccess';

export interface JoinRequest {
  uid: string;
  name: string;
  email: string;
  team: string;
  note?: string;
  createdAt?: { toDate?: () => Date } | null;
}

export interface AuditLogItem {
  id: string;
  action: string;
  actorUid: string;
  targetUid: string;
  detail: string;
  createdAt?: { toDate?: () => Date } | null;
}

function addAudit(batch: WriteBatch, db: Firestore, schoolId: string, actorUid: string, action: string, targetUid: string, detail: string) {
  const ref = doc(collection(db, 'kpiSchools', schoolId, 'auditLog'));
  batch.set(ref, { ...auditEntry({ action, actorUid, targetUid, detail }), createdAt: serverTimestamp() });
}

function teacherAppsPatch(school: KpiSchool, role: SchoolRole, member?: Partial<KpiMember>) {
  const ceiling = schoolCeiling(school);
  const apps = effectiveApps({ role, roleApps: school.roleApps, ceiling, grantApps: member?.grantApps, revokeApps: member?.revokeApps });
  const value = allowedAppsValue(apps, ceiling);
  return { apps, allowedApps: value === null ? deleteField() : value };
}

/** Khởi tạo trường mới: luôn ở trạng thái chờ quản trị hệ thống xác minh. */
export async function createSchool(db: Firestore, code: string, name: string, ownerUid: string): Promise<void> {
  await setDoc(doc(db, 'kpiSchools', code), {
    name: name.trim(), ownerUid, criteria: DEFAULT_KPI_CRITERIA, createdAt: serverTimestamp(), status: 'pending',
  });
}

/** Giáo viên gửi yêu cầu tham gia trường. Không cấp quyền gì cho tới khi được duyệt. */
export async function sendJoinRequest(db: Firestore, code: string, request: { uid: string; name: string; email: string; team: string; note?: string }): Promise<void> {
  const data: Record<string, unknown> = {
    uid: request.uid, name: request.name.trim().slice(0, 160), email: request.email, team: request.team.trim().slice(0, 120), createdAt: serverTimestamp(),
  };
  if (request.note?.trim()) data.note = request.note.trim().slice(0, 300);
  await setDoc(doc(db, 'kpiSchools', code, 'requests', request.uid), data);
}

export async function cancelJoinRequest(db: Firestore, code: string, uid: string): Promise<void> {
  await deleteDoc(doc(db, 'kpiSchools', code, 'requests', uid));
}

/**
 * Duyệt yêu cầu: tạo thành viên, gắn tài khoản vào trường, cấp ứng dụng theo vai trò
 * và (nếu trường đã xác minh) kích hoạt tài khoản — tất cả trong một lần ghi.
 */
export async function approveJoinRequest(db: Firestore, schoolId: string, school: KpiSchool, actorUid: string, request: JoinRequest, assignment: { team: string; role: KpiRole }): Promise<void> {
  const batch = writeBatch(db);
  const member: KpiMember = { uid: request.uid, name: request.name, team: assignment.team.trim(), role: assignment.role, status: 'active', email: request.email };
  const { allowedApps } = teacherAppsPatch(school, assignment.role, member);
  batch.update(doc(db, 'teachers', request.uid), {
    schoolId, allowedApps, ...(schoolIsVerified(school) ? { status: 'active' } : {}),
  });
  batch.set(doc(db, 'kpiSchools', schoolId, 'members', request.uid), member);
  batch.delete(doc(db, 'kpiSchools', schoolId, 'requests', request.uid));
  addAudit(batch, db, schoolId, actorUid, 'approve', request.uid, 'Duyệt ' + request.name + ' vào ' + member.team + ' (' + assignment.role + ')');
  await batch.commit();
}

export async function rejectJoinRequest(db: Firestore, schoolId: string, actorUid: string, request: JoinRequest): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'kpiSchools', schoolId, 'requests', request.uid));
  addAudit(batch, db, schoolId, actorUid, 'reject', request.uid, 'Từ chối yêu cầu của ' + request.name);
  await batch.commit();
}

/** Lưu vai trò, tổ, trạng thái và ngoại lệ ứng dụng của một thành viên rồi cập nhật quyền ứng dụng. */
export async function saveMember(db: Firestore, schoolId: string, school: KpiSchool, actorUid: string, member: KpiMember, detail: string): Promise<'synced' | 'member-only'> {
  const clean: KpiMember = {
    uid: member.uid, name: member.name.trim(), team: member.team.trim(), role: member.role, status: member.status,
    ...(member.email ? { email: member.email } : {}),
    ...(member.grantApps?.length ? { grantApps: member.grantApps } : {}),
    ...(member.revokeApps?.length ? { revokeApps: member.revokeApps } : {}),
  };
  const batch = writeBatch(db);
  batch.set(doc(db, 'kpiSchools', schoolId, 'members', member.uid), clean);
  addAudit(batch, db, schoolId, actorUid, 'member', member.uid, detail);
  await batch.commit();
  // Quyền ứng dụng ghi riêng: tài khoản thuộc trường khác hoặc chưa đồng bộ vẫn giữ được hồ sơ thành viên.
  try {
    const { allowedApps } = teacherAppsPatch(school, member.status === 'active' ? member.role : 'staff', clean);
    await updateDoc(doc(db, 'teachers', member.uid), { schoolId, allowedApps: member.status === 'active' ? allowedApps : [] });
    return 'synced';
  } catch {
    return 'member-only';
  }
}

/** Cho thành viên rời trường: xóa hồ sơ thành viên, trả tài khoản về trạng thái độc lập. */
export async function removeMember(db: Firestore, schoolId: string, actorUid: string, member: KpiMember): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'kpiSchools', schoolId, 'members', member.uid));
  addAudit(batch, db, schoolId, actorUid, 'remove', member.uid, 'Cho ' + member.name + ' rời trường');
  await batch.commit();
  await updateDoc(doc(db, 'teachers', member.uid), { schoolId: '', allowedApps: deleteField() }).catch(() => undefined);
}

/** Lưu gói ứng dụng theo vai trò. */
export async function saveRoleApps(db: Firestore, schoolId: string, actorUid: string, roleApps: Record<string, string[]>): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'kpiSchools', schoolId), { roleApps });
  addAudit(batch, db, schoolId, actorUid, 'role-apps', '', 'Cập nhật gói ứng dụng theo vai trò');
  await batch.commit();
}

/** Áp dụng gói ứng dụng cho mọi thành viên (và chủ trường). Trả về số tài khoản cập nhật được / thất bại. */
export async function syncSchoolApps(db: Firestore, schoolId: string, school: KpiSchool, members: KpiMember[]): Promise<{ ok: number; failed: string[] }> {
  const targets: { uid: string; name: string; role: SchoolRole; member?: KpiMember }[] = [
    { uid: school.ownerUid, name: 'Hiệu trưởng', role: 'principal' },
    ...members.filter(m => m.uid !== school.ownerUid).map(m => ({ uid: m.uid, name: m.name, role: m.role as SchoolRole, member: m })),
  ];
  const results = await Promise.allSettled(targets.map(target => {
    const disabled = target.member && target.member.status !== 'active';
    const { allowedApps } = teacherAppsPatch(school, target.role, target.member);
    return updateDoc(doc(db, 'teachers', target.uid), { schoolId, allowedApps: disabled ? [] : allowedApps });
  }));
  const failed = results.flatMap((result, index) => result.status === 'rejected' ? [targets[index].name] : []);
  return { ok: results.length - failed.length, failed };
}

/** Chuyển quyền chủ trường cho phó hiệu trưởng; hiệu trưởng cũ ở lại với vai trò phó hiệu trưởng. */
export async function transferOwnership(db: Firestore, schoolId: string, actorUid: string, actorName: string, target: KpiMember): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(db, 'kpiSchools', schoolId, 'members', actorUid), {
    uid: actorUid, name: actorName.slice(0, 160) || 'Hiệu trưởng', team: 'Ban giám hiệu', role: 'vice_principal', status: 'active',
  });
  batch.update(doc(db, 'kpiSchools', schoolId), { ownerUid: target.uid });
  addAudit(batch, db, schoolId, actorUid, 'transfer', target.uid, 'Chuyển quyền chủ trường cho ' + target.name);
  await batch.commit();
}
