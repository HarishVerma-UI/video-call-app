// Role model: member (default) · recruiter (talent dashboard) · super_admin
// (platform console). Legacy stored values are normalized: 'user' → member,
// 'admin' → super_admin, so existing accounts keep working.

export function normalizeRole(role) {
  if (role === 'super_admin' || role === 'admin') return 'super_admin';
  if (role === 'recruiter') return 'recruiter';
  return 'member';
}

export const isSuperAdmin = (role) => normalizeRole(role) === 'super_admin';
export const isRecruiter = (role) => normalizeRole(role) === 'recruiter';
/** Recruiters and super-admins — anyone with a back-office dashboard. */
export const isStaff = (role) => {
  const r = normalizeRole(role);
  return r === 'recruiter' || r === 'super_admin';
};

export const ROLES = ['member', 'recruiter', 'super_admin'];

/**
 * Talent-partner features an admin switches on per partner (user.permissions):
 * the query builder, dashboard stats, creating candidates, own email templates.
 * Super admins always have them all.
 */
export const PERMISSIONS = ['talent.search', 'talent.stats', 'talent.create', 'talent.templates'];
export const cleanPermissions = (v) => (Array.isArray(v) ? [...new Set(v.filter((p) => PERMISSIONS.includes(p)))] : []);
export const hasPermission = (user, p) => isSuperAdmin(user?.role) || (isRecruiter(user?.role) && (user?.permissions ?? []).includes(p));
export const isValidRole = (r) => ROLES.includes(r);
