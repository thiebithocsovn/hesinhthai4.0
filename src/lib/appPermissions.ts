// Quyền sử dụng ứng dụng trong Edu AI OS.
//
// Mỗi hồ sơ giáo viên (teachers/{uid}) có thể mang trường `allowedApps`.
// - Không có trường này  -> được dùng mọi ứng dụng (giữ nguyên hành vi cũ cho tài khoản đã tồn tại).
// - Là một mảng          -> chỉ được dùng các ứng dụng có trong mảng.
// Quản trị viên luôn dùng được mọi ứng dụng.
// Firestore rules hiện tại chỉ cho quản trị viên ghi hồ sơ giáo viên,
// nên giáo viên không thể tự cấp thêm quyền cho mình.

import { ECOSYSTEM_APPLICATIONS, type EcosystemApplicationId } from '../ecosystem';
import { TEACHING_APPS, type TeachingAppId } from './teachingApps';

export type PermissionAppId = EcosystemApplicationId | TeachingAppId;

export interface PermissionApp {
  id: PermissionAppId;
  name: string;
  group: 'Đánh giá & Quản lý' | 'AI giáo dục' | 'Trò chơi lớp học' | 'Công cụ';
}

const ECOSYSTEM_GROUP: Record<EcosystemApplicationId, PermissionApp['group']> = {
  'gesture-class': 'Trò chơi lớp học',
  'question-studio': 'Đánh giá & Quản lý',
  'lucky-draw': 'Trò chơi lớp học',
  'lucky-draw-cards': 'Trò chơi lớp học',
  plicker: 'Đánh giá & Quản lý',
  'learning-wall': 'AI giáo dục',
  'head-shake-game': 'Trò chơi lớp học',
  chatbot: 'AI giáo dục',
  'exam-manager': 'Đánh giá & Quản lý',
  'kpi-manager': 'Đánh giá & Quản lý',
  'secret-box': 'Trò chơi lớp học',
  'drag-drop-game': 'Trò chơi lớp học',
  'excel-merger': 'Công cụ',
  'pdf-merger': 'Công cụ',
};

export const PERMISSION_APPS: readonly PermissionApp[] = [
  ...ECOSYSTEM_APPLICATIONS.map(app => ({ id: app.id, name: app.name, group: ECOSYSTEM_GROUP[app.id] })),
  ...TEACHING_APPS.map(app => ({ id: app.id, name: app.name, group: 'Trò chơi lớp học' as const })),
];

export const PERMISSION_GROUPS: readonly PermissionApp['group'][] = ['Đánh giá & Quản lý', 'AI giáo dục', 'Trò chơi lớp học', 'Công cụ'];

export const ALL_PERMISSION_APP_IDS: readonly PermissionAppId[] = PERMISSION_APPS.map(app => app.id);

const KNOWN_IDS = new Set<string>(ALL_PERMISSION_APP_IDS);

// Tên màn hình trong Thư viện tương tác khác với mã ứng dụng ở Start Menu.
const VIEW_ALIASES: Record<string, PermissionAppId> = {
  'create-exam': 'exam-manager',
};

export function isPermissionAppId(value: unknown): value is PermissionAppId {
  return typeof value === 'string' && KNOWN_IDS.has(value);
}

/** Chuẩn hóa giá trị đọc từ Firestore: bỏ mã lạ, bỏ trùng; trả về undefined nếu không phải mảng. */
export function normalizeAllowedApps(value: unknown): PermissionAppId[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return [...new Set(value.filter(isPermissionAppId))];
}

export interface PermissionSubject {
  allowedApps?: unknown;
}

/**
 * Kiểm tra một tài khoản có được mở ứng dụng hay không.
 * `user` là 'admin', hồ sơ giáo viên, hoặc null (chưa đăng nhập).
 * Mã không thuộc danh mục phân quyền (ví dụ 'smart-timetable', 'main') không bị chặn ở đây.
 */
export function canUseApp(user: PermissionSubject | 'admin' | null | undefined, appId: string): boolean {
  if (!user) return false;
  if (user === 'admin') return true;
  const id = VIEW_ALIASES[appId] || appId;
  if (!isPermissionAppId(id)) return true;
  const allowed = normalizeAllowedApps(user.allowedApps);
  return allowed === undefined || allowed.includes(id);
}

/** Danh sách ứng dụng mà tài khoản được phép (dùng để hiển thị số lượng). */
export function allowedAppIds(user: PermissionSubject | 'admin' | null | undefined): PermissionAppId[] {
  return ALL_PERMISSION_APP_IDS.filter(id => canUseApp(user, id));
}

/** Lưu tạm ứng dụng người dùng định mở trước khi đăng nhập, để mở thẳng sau khi đăng nhập xong. */
export const PENDING_APP_KEY = 'edu-ai.pending-app';

export function rememberPendingApp(storage: Pick<Storage, 'setItem'>, appId: string): void {
  try { storage.setItem(PENDING_APP_KEY, appId); } catch { /* storage unavailable */ }
}

export function takePendingApp(storage: Pick<Storage, 'getItem' | 'removeItem'>): PermissionAppId | null {
  try {
    const value = storage.getItem(PENDING_APP_KEY);
    storage.removeItem(PENDING_APP_KEY);
    return isPermissionAppId(value) ? value : null;
  } catch {
    return null;
  }
}
