import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc, writeBatch, deleteField } from 'firebase/firestore';
import { DEFAULT_KPI_CRITERIA, calculateKpiTotal, type KpiScores } from '../src/lib/kpi';

// Trường học trong hệ sinh thái: khởi tạo, xin gia nhập, duyệt, phó hiệu trưởng,
// chuyển quyền chủ trường, gói ứng dụng và kiểm tra quyền ứng dụng ở phía máy chủ.
if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run school Firestore tests in the emulator only.');
const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
const environment = await initializeTestEnvironment({
  projectId: 'demo-learning-wall',
  firestore: { host, port: Number(port), rules: readFileSync('firestore.rules', 'utf8') },
});

const school = 'THCS-SAO-MAI';
const ids = {
  principal: 'principal-sao-mai-01',
  vice: 'vice-sao-mai-0002',
  leader: 'leader-sao-mai-003',
  newTeacher: 'newteacher-sm-0004',
  activeTeacher: 'active-teacher-005',
  stranger: 'stranger-account-06',
  otherPrincipal: 'other-principal-07',
};
const emails: Record<string, string> = Object.fromEntries(Object.entries(ids).map(([key, uid]) => [uid, key + '@truong.edu.vn']));
const ctx = (uid: string) => environment.authenticatedContext(uid, { email: emails[uid], email_verified: true }).firestore();
const adminCtx = () => environment.authenticatedContext('platform-admin', { admin: true }).firestore();
const month = '2026-12';
const scores: KpiScores = { ethics: 9, skills: 14, innovation: 5, quantity: 18, quality: 28, timeliness: 18 };
const entry = (uid: string, name: string, team: string) => ({
  uid, name, team, selfScores: scores, selfTotal: calculateKpiTotal(scores), status: 'submitted',
  reviewScores: null, reviewTotal: null, note: '', reviewedBy: '', approvedBy: '',
  createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
});
async function readTeacher(uid: string): Promise<Record<string, unknown> | undefined> {
  let data: Record<string, unknown> | undefined;
  await environment.withSecurityRulesDisabled(async context => {
    data = (await getDoc(doc(context.firestore(), 'teachers', uid))).data();
  });
  return data;
}
const member = (uid: string, name: string, team: string, role: string, extra: Record<string, unknown> = {}) => ({
  uid, name, team, role, status: 'active', ...extra,
});

try {
  await environment.clearFirestore();
  await environment.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const profile = (uid: string, status: string) => setDoc(doc(db, 'teachers', uid), { id: uid, name: uid, email: emails[uid], status });
    await profile(ids.principal, 'inactive');
    await profile(ids.vice, 'active');
    await profile(ids.leader, 'active');
    await profile(ids.newTeacher, 'inactive');
    await profile(ids.activeTeacher, 'active');
    await profile(ids.stranger, 'active');
    await profile(ids.otherPrincipal, 'active');
  });
  const principal = ctx(ids.principal);
  const vice = ctx(ids.vice);
  const leader = ctx(ids.leader);
  const newTeacher = ctx(ids.newTeacher);
  const stranger = ctx(ids.stranger);
  const other = ctx(ids.otherPrincipal);
  const admin = adminCtx();

  // 1. Hiệu trưởng (tài khoản còn chờ duyệt) khởi tạo trường ở trạng thái chờ xác minh.
  const schoolDoc = { name: 'THCS Sao Mai', ownerUid: ids.principal, criteria: DEFAULT_KPI_CRITERIA, createdAt: serverTimestamp() };
  await assertFails(setDoc(doc(principal, 'kpiSchools', school), { ...schoolDoc, status: 'verified' }));
  await assertFails(setDoc(doc(principal, 'kpiSchools', school), schoolDoc));
  await assertSucceeds(setDoc(doc(principal, 'kpiSchools', school), { ...schoolDoc, status: 'pending' }));
  await assertFails(setDoc(doc(environment.unauthenticatedContext().firestore(), 'kpiSchools', 'ANON-SCHOOL'), { ...schoolDoc, ownerUid: 'x', status: 'pending' }));
  await assertFails(getDoc(doc(stranger, 'kpiSchools', school)));
  await assertFails(updateDoc(doc(principal, 'kpiSchools', school), { status: 'verified' }));
  await assertFails(getDocs(collection(principal, 'kpiSchools')));
  await assertSucceeds(getDocs(collection(admin, 'kpiSchools')));

  // 2. Giáo viên mới (chưa kích hoạt) gửi yêu cầu tham gia bằng mã trường.
  const request = (uid: string, name: string) => ({ uid, name, email: emails[uid], team: 'Toán', createdAt: serverTimestamp() });
  await assertFails(setDoc(doc(newTeacher, 'kpiSchools', 'KHONG-TON-TAI', 'requests', ids.newTeacher), request(ids.newTeacher, 'GV mới')));
  await assertFails(setDoc(doc(newTeacher, 'kpiSchools', school, 'requests', ids.stranger), request(ids.stranger, 'Mạo danh')));
  await assertFails(setDoc(doc(newTeacher, 'kpiSchools', school, 'requests', ids.newTeacher), { ...request(ids.newTeacher, 'GV mới'), email: 'khac@x.vn' }));
  await assertSucceeds(setDoc(doc(newTeacher, 'kpiSchools', school, 'requests', ids.newTeacher), request(ids.newTeacher, 'GV mới')));
  await assertSucceeds(getDoc(doc(newTeacher, 'kpiSchools', school, 'requests', ids.newTeacher)));
  await assertFails(getDocs(collection(newTeacher, 'kpiSchools', school, 'requests')));
  await assertFails(getDoc(doc(newTeacher, 'kpiSchools', school)));
  await assertSucceeds(getDocs(collection(principal, 'kpiSchools', school, 'requests')));

  // 3. Trường chưa xác minh: không thể kích hoạt tài khoản giáo viên.
  const approve = (db: ReturnType<typeof ctx>, uid: string, apps: string[]) => {
    const batch = writeBatch(db);
    batch.update(doc(db, 'teachers', uid), { status: 'active', schoolId: school, allowedApps: apps });
    batch.set(doc(db, 'kpiSchools', school, 'members', uid), member(uid, 'GV mới', 'Toán', 'teacher', { email: emails[uid] }));
    batch.delete(doc(db, 'kpiSchools', school, 'requests', uid));
    return batch.commit();
  };
  await assertFails(approve(principal, ids.newTeacher, ['kpi-manager']));

  // 4. Quản trị hệ thống xác minh trường, kích hoạt hiệu trưởng và đặt gói ứng dụng tối đa.
  await assertSucceeds(updateDoc(doc(admin, 'kpiSchools', school), {
    status: 'verified', verifiedAt: serverTimestamp(), appCeiling: ['kpi-manager', 'school-admin', 'exam-manager', 'chatbot', 'lucky-draw'],
  }));
  await assertSucceeds(updateDoc(doc(admin, 'teachers', ids.principal), { status: 'active', schoolId: school }));
  await assertFails(updateDoc(doc(admin, 'kpiSchools', school), { ownerUid: ids.stranger }));

  // 5. Duyệt yêu cầu: tạo thành viên + kích hoạt tài khoản + cấp ứng dụng trong một lần ghi.
  await assertFails(approve(principal, ids.newTeacher, ['kpi-manager', 'pdf-merger'])); // ngoài gói tối đa
  await assertFails(approve(stranger, ids.newTeacher, ['kpi-manager']));
  await assertSucceeds(approve(principal, ids.newTeacher, ['kpi-manager', 'chatbot']));
  const activated = await readTeacher(ids.newTeacher);
  assert.equal(activated?.status, 'active');
  assert.deepEqual(activated?.allowedApps, ['kpi-manager', 'chatbot']);

  // Hiệu trưởng không được sửa hồ sơ của giáo viên không thuộc trường hoặc chưa xin vào.
  await assertFails(updateDoc(doc(principal, 'teachers', ids.stranger), { schoolId: school, allowedApps: ['chatbot'] }));
  await assertFails(updateDoc(doc(principal, 'teachers', ids.newTeacher), { name: 'Đổi tên' }));
  await assertFails(updateDoc(doc(principal, 'teachers', ids.newTeacher), { status: 'inactive' }));
  await assertFails(updateDoc(doc(principal, 'teachers', ids.newTeacher), { role: 'admin' }));

  // 6. Phó hiệu trưởng và tổ trưởng (giáo viên đã hoạt động được thêm trực tiếp).
  await assertSucceeds(setDoc(doc(principal, 'kpiSchools', school, 'members', ids.vice), member(ids.vice, 'Phó HT', 'Ban giám hiệu', 'vice_principal')));
  await assertSucceeds(setDoc(doc(vice, 'kpiSchools', school, 'members', ids.leader), member(ids.leader, 'Tổ trưởng Toán', 'Toán', 'reviewer')));
  await assertFails(setDoc(doc(vice, 'kpiSchools', school, 'members', ids.activeTeacher), member(ids.activeTeacher, 'GV', 'Văn', 'vice_principal')));
  await assertFails(updateDoc(doc(vice, 'kpiSchools', school, 'members', ids.vice), { role: 'teacher' }));
  await assertFails(setDoc(doc(leader, 'kpiSchools', school, 'members', ids.activeTeacher), member(ids.activeTeacher, 'GV', 'Toán', 'teacher')));
  await assertFails(setDoc(doc(principal, 'kpiSchools', school, 'members', ids.stranger), member(ids.stranger, 'Lạ', 'Toán', 'teacher', { role: 'admin' })));
  await assertSucceeds(updateDoc(doc(vice, 'kpiSchools', school), { name: 'Trường THCS Sao Mai', roleApps: { teacher: ['kpi-manager', 'chatbot'], reviewer: ['kpi-manager', 'exam-manager'] } }));
  await assertFails(updateDoc(doc(leader, 'kpiSchools', school), { name: 'Tổ trưởng đổi tên' }));
  await assertFails(updateDoc(doc(vice, 'kpiSchools', school), { appCeiling: ['pdf-merger'] }));
  await assertSucceeds(getDocs(collection(vice, 'kpiSchools', school, 'members')));
  await assertFails(getDocs(collection(leader, 'kpiSchools', school, 'requests')));

  // Đăng nhập một lần: ban giám hiệu gắn trường cho thành viên cũ (chỉ trường schoolId).
  await assertSucceeds(updateDoc(doc(vice, 'teachers', ids.leader), { schoolId: school }));
  await assertSucceeds(updateDoc(doc(vice, 'teachers', ids.leader), { schoolId: school }));
  await assertFails(updateDoc(doc(vice, 'teachers', ids.activeTeacher), { schoolId: school }));
  await assertFails(updateDoc(doc(leader, 'teachers', ids.leader), { schoolId: 'THCS-KHAC' }));

  // Nhật ký phân quyền chỉ ghi thêm.
  const log = { action: 'approve', actorUid: ids.vice, targetUid: ids.newTeacher, detail: 'Duyệt vào tổ Toán', createdAt: serverTimestamp() };
  await assertSucceeds(setDoc(doc(vice, 'kpiSchools', school, 'auditLog', 'log-1'), log));
  await assertFails(setDoc(doc(vice, 'kpiSchools', school, 'auditLog', 'log-2'), { ...log, actorUid: ids.principal }));
  await assertFails(updateDoc(doc(vice, 'kpiSchools', school, 'auditLog', 'log-1'), { detail: 'Sửa' }));
  await assertFails(setDoc(doc(leader, 'kpiSchools', school, 'auditLog', 'log-3'), { ...log, actorUid: ids.leader }));

  // 7. KPI với phó hiệu trưởng: mở kỳ, tổ trưởng xét, phó hiệu trưởng phê duyệt.
  await assertSucceeds(setDoc(doc(vice, 'kpiSchools', school, 'periods', month), {
    month, status: 'open', criteria: DEFAULT_KPI_CRITERIA, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(setDoc(doc(newTeacher, 'kpiSchools', school, 'periods', month, 'entries', ids.newTeacher), entry(ids.newTeacher, 'GV mới', 'Toán')));
  await assertSucceeds(updateDoc(doc(leader, 'kpiSchools', school, 'periods', month, 'entries', ids.newTeacher), {
    status: 'reviewed', reviewScores: scores, reviewTotal: calculateKpiTotal(scores), reviewedBy: ids.leader, note: 'Đạt', updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(leader, 'kpiSchools', school, 'periods', month, 'entries', ids.newTeacher), {
    status: 'approved', approvedBy: ids.leader, updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(updateDoc(doc(vice, 'kpiSchools', school, 'periods', month, 'entries', ids.newTeacher), {
    status: 'approved', approvedBy: ids.vice, updatedAt: serverTimestamp(),
  }));

  // 8. Quyền ứng dụng được kiểm tra ở máy chủ: không có exam-manager thì không tạo đề.
  await assertFails(setDoc(doc(newTeacher, 'exams', 'exam-blocked'), { teacherId: ids.newTeacher, title: 'Đề thử' }));
  await assertSucceeds(setDoc(doc(stranger, 'exams', 'exam-free'), { teacherId: ids.stranger, title: 'Tài khoản độc lập' }));
  await assertSucceeds(updateDoc(doc(principal, 'teachers', ids.newTeacher), { allowedApps: ['kpi-manager', 'chatbot', 'exam-manager'] }));
  await assertSucceeds(setDoc(doc(newTeacher, 'exams', 'exam-allowed'), { teacherId: ids.newTeacher, title: 'Đề được phép' }));
  // Không có kpi-manager thì không chấm KPI.
  await assertSucceeds(updateDoc(doc(principal, 'teachers', ids.newTeacher), { allowedApps: ['chatbot'] }));
  await assertSucceeds(setDoc(doc(principal, 'kpiSchools', school, 'periods', '2026-11'), {
    month: '2026-11', status: 'open', criteria: DEFAULT_KPI_CRITERIA, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
  await assertFails(setDoc(doc(newTeacher, 'kpiSchools', school, 'periods', '2026-11', 'entries', ids.newTeacher), entry(ids.newTeacher, 'GV mới', 'Toán')));

  // 9. Hiệu trưởng trường khác không can thiệp được.
  await assertSucceeds(setDoc(doc(other, 'kpiSchools', 'THCS-KHAC'), { ...schoolDoc, ownerUid: ids.otherPrincipal, status: 'pending' }));
  await assertFails(updateDoc(doc(other, 'teachers', ids.newTeacher), { schoolId: 'THCS-KHAC', allowedApps: [] }));
  await assertFails(updateDoc(doc(other, 'teachers', ids.newTeacher), { schoolId: '', allowedApps: deleteField() }));

  // 10. Chuyển quyền chủ trường cho phó hiệu trưởng; hiệu trưởng cũ ở lại làm thành viên.
  await assertFails(updateDoc(doc(principal, 'kpiSchools', school), { ownerUid: ids.leader }));
  await assertFails(updateDoc(doc(vice, 'kpiSchools', school), { ownerUid: ids.vice }));
  const transfer = writeBatch(principal);
  transfer.set(doc(principal, 'kpiSchools', school, 'members', ids.principal), member(ids.principal, 'Hiệu trưởng cũ', 'Ban giám hiệu', 'vice_principal'));
  transfer.update(doc(principal, 'kpiSchools', school), { ownerUid: ids.vice });
  await assertSucceeds(transfer.commit());
  await assertFails(updateDoc(doc(principal, 'kpiSchools', school), { ownerUid: ids.principal }));
  await assertSucceeds(getDocs(collection(vice, 'kpiSchools', school, 'requests')));

  // 11. Cho thôi quản lý: trở về tài khoản độc lập, vẫn giữ trạng thái hoạt động.
  await assertSucceeds(updateDoc(doc(vice, 'teachers', ids.newTeacher), { schoolId: '', allowedApps: deleteField() }));
  await assertSucceeds(deleteDoc(doc(vice, 'kpiSchools', school, 'members', ids.newTeacher)));
  const released = await readTeacher(ids.newTeacher);
  assert.equal(released?.status, 'active');
  assert.equal(released?.allowedApps, undefined);
  // Giáo viên tự hủy yêu cầu của mình.
  await assertSucceeds(setDoc(doc(stranger, 'kpiSchools', school, 'requests', ids.stranger), request(ids.stranger, 'Người lạ')));
  await assertSucceeds(deleteDoc(doc(stranger, 'kpiSchools', school, 'requests', ids.stranger)));

  console.info('School tenant Firestore: pending school, join requests, verified activation, vice principal, ownership transfer, app ceiling, server-side app permissions and release passed.');
} finally {
  await environment.cleanup();
}
