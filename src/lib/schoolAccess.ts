// Trường học trong Edu AI OS: vai trò, gói ứng dụng theo vai trò và quyền thực tế.
//
// Mô hình:
//   Quyền thực tế = Gói tối đa của trường ∩ (Gói theo vai trò + Cấp thêm riêng − Thu hồi riêng)
//
// - Gói tối đa (appCeiling) do quản trị hệ thống đặt; không có = mọi ứng dụng.
// - Gói theo vai trò (roleApps) do hiệu trưởng / phó hiệu trưởng chỉnh; thiếu vai trò nào thì dùng mặc định.
// - Ngoại lệ cá nhân (grantApps / revokeApps) lưu trên hồ sơ thành viên.
// Kết quả được ghi vào teachers/{uid}.allowedApps; Firestore rules kiểm tra lại ở máy chủ.

import { ALL_PERMISSION_APP_IDS, PERMISSION_APPS, isPermissionAppId, type PermissionAppId } from './appPermissions';
import type { KpiMember, KpiRole, KpiSchool } from './kpi';

export type SchoolRole = 'principal' | KpiRole;
export type MemberRole = KpiRole;

export const SCHOOL_ROLES: readonly { id: SchoolRole; label: string; description: string }[] = [
  { id: 'principal', label: 'Hiệu trưởng', description: 'Chủ trường: toàn quyền, chuyển quyền chủ trường' },
  { id: 'vice_principal', label: 'Phó hiệu trưởng', description: 'Quản lý toàn trường, duyệt thành viên và phân quyền' },
  { id: 'reviewer', label: 'Tổ trưởng', description: 'Xét duyệt KPI của tổ được phân công' },
  { id: 'teacher', label: 'Giáo viên', description: 'Dùng ứng dụng được cấp, tự đánh giá KPI' },
  { id: 'staff', label: 'Nhân viên', description: 'Dùng ứng dụng được cấp, tự đánh giá KPI' },
];

/** Vai trò thành viên có thể gán (chủ trường được xác định bởi ownerUid). */
export const MEMBER_ROLES: readonly MemberRole[] = ['vice_principal', 'reviewer', 'teacher', 'staff'];
/** Vai trò mà ban giám hiệu chỉnh được gói ứng dụng (hiệu trưởng luôn dùng toàn bộ gói của trường). */
export const EDITABLE_ROLE_APPS: readonly MemberRole[] = ['vice_principal', 'reviewer', 'teacher', 'staff'];

export const SCHOOL_CODE_PATTERN = /^[A-Za-z0-9_-]{4,128}$/;
export const NEW_SCHOOL_CODE_PATTERN = /^[A-Z0-9_-]{4,32}$/;

export function roleLabel(role: SchoolRole | null | undefined): string {
  return SCHOOL_ROLES.find(item => item.id === role)?.label || 'Thành viên';
}

export function isMemberRole(value: unknown): value is MemberRole {
  return typeof value === 'string' && (MEMBER_ROLES as readonly string[]).includes(value);
}

export function isSchoolManagerRole(role: SchoolRole | null | undefined): boolean {
  return role === 'principal' || role === 'vice_principal';
}

export function isReviewerRole(role: SchoolRole | null | undefined): boolean {
  return isSchoolManagerRole(role) || role === 'reviewer';
}

const STAFF_DEFAULT: readonly PermissionAppId[] = ['kpi-manager', 'chatbot', 'excel-merger', 'pdf-merger'];

/** Gói mặc định: giáo viên, tổ trưởng, ban giám hiệu dùng mọi ứng dụng; nhân viên dùng công cụ văn phòng và KPI. */
export function defaultRoleApps(): Record<SchoolRole, PermissionAppId[]> {
  const all = [...ALL_PERMISSION_APP_IDS];
  return {
    principal: all,
    vice_principal: [...all],
    reviewer: [...all],
    teacher: [...all],
    staff: ALL_PERMISSION_APP_IDS.filter(id => STAFF_DEFAULT.includes(id)),
  };
}

function cleanList(value: unknown): PermissionAppId[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const set = new Set(value.filter(isPermissionAppId));
  return ALL_PERMISSION_APP_IDS.filter(id => set.has(id));
}

/** Gói theo vai trò đã chuẩn hóa: bỏ mã lạ, vai trò thiếu dùng mặc định. Hiệu trưởng luôn có toàn bộ. */
export function normalizeRoleApps(value: unknown): Record<SchoolRole, PermissionAppId[]> {
  const defaults = defaultRoleApps();
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const result = { ...defaults };
  for (const role of EDITABLE_ROLE_APPS) {
    const list = cleanList(source[role]);
    if (list) result[role] = list;
  }
  result.principal = defaults.principal;
  return result;
}

/** Gói tối đa của trường; undefined = không giới hạn. */
export function schoolCeiling(school: Pick<KpiSchool, 'appCeiling'> | null | undefined): PermissionAppId[] | undefined {
  return cleanList(school?.appCeiling);
}

export interface EffectiveAppsInput {
  role: SchoolRole;
  roleApps?: unknown;
  ceiling?: readonly string[] | undefined;
  grantApps?: unknown;
  revokeApps?: unknown;
}

/** Danh sách ứng dụng thực tế, theo thứ tự danh mục. */
export function effectiveApps({ role, roleApps, ceiling, grantApps, revokeApps }: EffectiveAppsInput): PermissionAppId[] {
  const base = new Set<PermissionAppId>(normalizeRoleApps(roleApps)[role]);
  if (role !== 'principal') {
    for (const id of cleanList(grantApps) || []) base.add(id);
    for (const id of cleanList(revokeApps) || []) base.delete(id);
  }
  const limit = cleanList(ceiling);
  return ALL_PERMISSION_APP_IDS.filter(id => base.has(id) && (!limit || limit.includes(id)));
}

/**
 * Giá trị ghi vào teachers/{uid}.allowedApps.
 * Trả về null khi tài khoản dùng được mọi ứng dụng và trường không có gói tối đa:
 * khi đó xóa trường allowedApps để ứng dụng mới thêm sau này tự động dùng được.
 */
export function allowedAppsValue(apps: readonly PermissionAppId[], ceiling: readonly string[] | undefined): PermissionAppId[] | null {
  if (!cleanList(ceiling) && ALL_PERMISSION_APP_IDS.every(id => apps.includes(id))) return null;
  return [...apps];
}

/** Vai trò của tài khoản trong trường, tự xác định — không cần người dùng tự chọn. */
export function resolveSchoolRole(
  school: Pick<KpiSchool, 'ownerUid'> | null | undefined,
  member: Pick<KpiMember, 'role' | 'status'> | null | undefined,
  uid: string,
): SchoolRole | null {
  if (!school || !uid) return null;
  if (school.ownerUid === uid) return 'principal';
  if (!member || member.status !== 'active' || !isMemberRole(member.role)) return null;
  return member.role;
}

export function schoolIsVerified(school: Pick<KpiSchool, 'status'> | null | undefined): boolean {
  return !!school && school.status !== 'pending';
}

/** Đường dẫn mời giáo viên tham gia trường. */
export function buildJoinLink(origin: string, basePath: string, code: string): string {
  const url = new URL(basePath || '/', origin);
  url.search = '';
  url.searchParams.set('join', code);
  return url.toString();
}

/** Đọc mã trường từ ?join=… hoặc ?school=…; trả về null nếu không hợp lệ. */
export function parseJoinCode(search: string): string | null {
  const params = new URLSearchParams(search);
  const value = (params.get('join') || params.get('school') || '').trim();
  return SCHOOL_CODE_PATTERN.test(value) ? value : null;
}

/** Nhóm ứng dụng để hiển thị bảng phân quyền. */
export function permissionAppsByGroup() {
  const groups = new Map<string, { id: PermissionAppId; name: string }[]>();
  for (const app of PERMISSION_APPS) {
    const list = groups.get(app.group) || [];
    list.push({ id: app.id, name: app.name });
    groups.set(app.group, list);
  }
  return [...groups.entries()].map(([group, apps]) => ({ group, apps }));
}

export interface AuditEntryInput {
  action: string;
  actorUid: string;
  targetUid: string;
  detail: string;
}

export function auditEntry(input: AuditEntryInput): AuditEntryInput {
  return {
    action: input.action.slice(0, 60),
    actorUid: input.actorUid,
    targetUid: input.targetUid.slice(0, 128),
    detail: input.detail.slice(0, 500),
  };
}
