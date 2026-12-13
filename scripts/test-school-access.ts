import assert from 'node:assert/strict';
import { ALL_PERMISSION_APP_IDS } from '../src/lib/appPermissions';
import {
  allowedAppsValue, buildJoinLink, defaultRoleApps, effectiveApps, isSchoolManagerRole, normalizeRoleApps,
  parseJoinCode, resolveSchoolRole, schoolIsVerified,
} from '../src/lib/schoolAccess';

const all = [...ALL_PERMISSION_APP_IDS];

// Gói mặc định: giáo viên dùng mọi ứng dụng như trước, nhân viên dùng công cụ văn phòng và KPI.
assert.deepEqual(defaultRoleApps().teacher, all);
assert.deepEqual(defaultRoleApps().staff, ['chatbot', 'kpi-manager', 'excel-merger', 'pdf-merger'].filter(id => all.includes(id as never)).sort((a, b) => all.indexOf(a as never) - all.indexOf(b as never)));

// Chuẩn hóa: bỏ mã lạ, giữ thứ tự danh mục, hiệu trưởng luôn có toàn bộ.
const normalized = normalizeRoleApps({ teacher: ['pdf-merger', 'khong-ton-tai', 'kpi-manager', 'kpi-manager'], principal: [] });
assert.deepEqual(normalized.teacher, ['kpi-manager', 'pdf-merger']);
assert.deepEqual(normalized.principal, all);
assert.deepEqual(normalized.reviewer, all);

// Công thức: gói tối đa ∩ (gói vai trò + cấp thêm − thu hồi).
const roleApps = { teacher: ['kpi-manager', 'chatbot'] };
assert.deepEqual(effectiveApps({ role: 'teacher', roleApps }), ['chatbot', 'kpi-manager']);
assert.deepEqual(effectiveApps({ role: 'teacher', roleApps, grantApps: ['exam-manager'], revokeApps: ['chatbot'] }), ['kpi-manager', 'exam-manager']);
assert.deepEqual(effectiveApps({ role: 'teacher', roleApps, grantApps: ['exam-manager'], ceiling: ['kpi-manager', 'chatbot'] }), ['chatbot', 'kpi-manager']);
assert.deepEqual(effectiveApps({ role: 'principal', roleApps, revokeApps: ['kpi-manager'], ceiling: ['kpi-manager'] }), ['kpi-manager']);

// Không giới hạn + đủ ứng dụng => xóa allowedApps để ứng dụng mới tự mở.
assert.equal(allowedAppsValue(all, undefined), null);
assert.deepEqual(allowedAppsValue(all, ['kpi-manager']), all);
assert.deepEqual(allowedAppsValue(['kpi-manager'], undefined), ['kpi-manager']);

// Vai trò tự xác định.
const school = { ownerUid: 'owner-1' };
assert.equal(resolveSchoolRole(school, null, 'owner-1'), 'principal');
assert.equal(resolveSchoolRole(school, { role: 'vice_principal', status: 'active' }, 'u2'), 'vice_principal');
assert.equal(resolveSchoolRole(school, { role: 'reviewer', status: 'disabled' }, 'u3'), null);
assert.equal(resolveSchoolRole(school, null, 'u4'), null);
assert.equal(resolveSchoolRole(null, { role: 'teacher', status: 'active' }, 'u5'), null);
assert.ok(isSchoolManagerRole('vice_principal'));
assert.ok(!isSchoolManagerRole('reviewer'));
assert.ok(schoolIsVerified({}));
assert.ok(!schoolIsVerified({ status: 'pending' }));

// Link mời.
assert.equal(buildJoinLink('https://hesinhthaiedu.vercel.app', '/', 'THCS-SAO-MAI'), 'https://hesinhthaiedu.vercel.app/?join=THCS-SAO-MAI');
assert.equal(parseJoinCode('?join=THCS-SAO-MAI'), 'THCS-SAO-MAI');
assert.equal(parseJoinCode('?school=ABCD'), 'ABCD');
assert.equal(parseJoinCode('?join=<script>'), null);
assert.equal(parseJoinCode(''), null);

console.info('School access model: default packages, normalization, ceiling/grant/revoke formula, auto role and invite links passed.');
