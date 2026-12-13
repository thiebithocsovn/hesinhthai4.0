export interface Teacher {
  id: string;
  name: string;
  username: string;
  email: string;
  school: string;
  province?: string;
  level: string;
  status: 'active' | 'inactive';
  avatar?: string;
  /** Danh sách mã ứng dụng được phép dùng. Không có trường này = được dùng tất cả.
   * Quản trị hệ thống hoặc ban giám hiệu của trường quản lý (schoolId) ghi được. */
  allowedApps?: string[];
  /** Mã trường đang quản lý tài khoản này (kpiSchools/{schoolId}). */
  schoolId?: string;
}
