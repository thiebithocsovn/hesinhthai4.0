import React from 'react';
import { ALL_PERMISSION_APP_IDS, PERMISSION_APPS, PERMISSION_GROUPS, normalizeAllowedApps, type PermissionAppId } from '../lib/appPermissions';

interface Props {
  /** undefined = được dùng tất cả ứng dụng; mảng = chỉ các ứng dụng được chọn. */
  value: unknown;
  onChange: (next: PermissionAppId[] | undefined) => void;
}

// Bảng chọn ứng dụng mà một giáo viên được phép sử dụng (chỉ quản trị viên thấy).
export default function AppPermissionEditor({ value, onChange }: Props) {
  const selected = normalizeAllowedApps(value);
  const restricted = selected !== undefined;
  const chosen = new Set<PermissionAppId>(selected ?? ALL_PERMISSION_APP_IDS);
  const toggle = (id: PermissionAppId) => {
    const next = new Set(chosen);
    if (next.has(id)) next.delete(id); else next.add(id);
    onChange(ALL_PERMISSION_APP_IDS.filter(item => next.has(item)));
  };

  return <fieldset className="rounded-lg border border-slate-200 p-3" data-app-permission-editor="true">
    <legend className="px-1 text-sm font-medium text-slate-700">Quyền sử dụng ứng dụng</legend>
    <div className="flex flex-col gap-1.5 text-sm text-slate-700 sm:flex-row sm:gap-4">
      <label className="flex items-center gap-2">
        <input type="radio" name="app-permission-mode" checked={!restricted} onChange={() => onChange(undefined)} />
        Tất cả ứng dụng
      </label>
      <label className="flex items-center gap-2">
        <input type="radio" name="app-permission-mode" checked={restricted} onChange={() => onChange([...chosen])} />
        Chỉ ứng dụng được chọn
      </label>
    </div>
    {restricted && <>
      <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
        <span>Đã chọn {chosen.size}/{ALL_PERMISSION_APP_IDS.length} ứng dụng</span>
        <span className="flex gap-2">
          <button type="button" className="font-medium text-indigo-600 hover:underline" onClick={() => onChange([...ALL_PERMISSION_APP_IDS])}>Chọn tất cả</button>
          <button type="button" className="font-medium text-indigo-600 hover:underline" onClick={() => onChange([])}>Bỏ chọn</button>
        </span>
      </div>
      <div className="mt-2 max-h-56 space-y-3 overflow-y-auto pr-1">
        {PERMISSION_GROUPS.map(group => {
          const apps = PERMISSION_APPS.filter(app => app.group === group);
          if (!apps.length) return null;
          return <div key={group}>
            <p className="mb-1 text-xs font-semibold uppercase text-slate-500">{group}</p>
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {apps.map(app => <label key={app.id} className="flex items-center gap-2 rounded px-1 py-0.5 text-sm text-slate-700 hover:bg-slate-50">
                <input type="checkbox" checked={chosen.has(app.id)} onChange={() => toggle(app.id)} data-app-permission={app.id} />
                <span className="truncate">{app.name}</span>
              </label>)}
            </div>
          </div>;
        })}
      </div>
    </>}
    <p className="mt-2 text-xs text-slate-500">Thay đổi có hiệu lực ngay, giáo viên không cần đăng nhập lại.</p>
  </fieldset>;
}
