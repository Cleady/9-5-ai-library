/**
 * File: backend/config/permissions.js
 * Hệ thống phân quyền RBAC tập trung cho 9.5 AI CLUB (đặc biệt cho Comment & Feedback Center).
 * Hỗ trợ cấu hình linh hoạt quyền của Developer & Staff từ bảng site_settings (chỉ Owner sửa được).
 */

const ROLE_HIERARCHY = {
  owner: 5,
  admin: 4,
  staff: 3,
  developer: 2,
  member: 1
};

const VALID_ROLES = ['owner', 'admin', 'staff', 'developer', 'member'];

const FEEDBACK_ROLES = ['owner', 'admin', 'staff', 'developer'];

const DEFAULT_FEEDBACK_CONFIG = {
  developer_can_reply_students: true,
  developer_can_view_unassigned_bugs: false,
  developer_can_resolve_issues: true,
  staff_can_resolve_issues: true,
  owner_notify_critical: true
};

/**
 * Đọc cấu hình quyền Feedback động từ site_settings (có fallback an toàn)
 */
async function getFeedbackPermissionConfig(db) {
  const cfg = { ...DEFAULT_FEEDBACK_CONFIG };
  if (!db) return cfg;
  try {
    const keys = Object.keys(DEFAULT_FEEDBACK_CONFIG);
    const placeholders = keys.map(() => '?').join(',');
    const [rows] = await db.query(
      `SELECT setting_key, setting_value FROM site_settings WHERE setting_key IN (${placeholders})`,
      keys
    );
    for (const row of rows) {
      cfg[row.setting_key] = String(row.setting_value).toLowerCase() === 'true';
    }
  } catch (err) {
    // Fallback sang mặc định nếu site_settings chưa có bản ghi
  }
  return cfg;
}

/**
 * Tính toán bộ quyền chi tiết theo vai trò và cấu hình hiện tại
 */
function resolveFeedbackPermissions(role, config = DEFAULT_FEEDBACK_CONFIG) {
  const r = VALID_ROLES.includes(role) ? role : 'member';
  const cfg = { ...DEFAULT_FEEDBACK_CONFIG, ...(config || {}) };

  if (r === 'owner') {
    return {
      role: r,
      canAccessFeedbackCenter: true,
      canViewAllIssues: true,
      canViewAssignedOnly: false,
      canAssignIssues: true,
      canChangePriority: true,
      canChangeStatus: true,
      canCloseOrReject: true,
      canResolveIssues: true,
      canViewInternalNotes: true,
      canAddInternalNotes: true,
      canReplyPublicly: true,
      canModerateComments: true,
      canManageWorkflowSettings: true
    };
  }

  if (r === 'admin') {
    return {
      role: r,
      canAccessFeedbackCenter: true,
      canViewAllIssues: true,
      canViewAssignedOnly: false,
      canAssignIssues: true,
      canChangePriority: true,
      canChangeStatus: true,
      canCloseOrReject: true,
      canResolveIssues: true,
      canViewInternalNotes: true,
      canAddInternalNotes: true,
      canReplyPublicly: true,
      canModerateComments: true,
      canManageWorkflowSettings: false
    };
  }

  if (r === 'staff') {
    return {
      role: r,
      canAccessFeedbackCenter: true,
      canViewAllIssues: true,
      canViewAssignedOnly: false,
      canAssignIssues: false,
      canChangePriority: false,
      canChangeStatus: true,
      canCloseOrReject: false,
      canResolveIssues: Boolean(cfg.staff_can_resolve_issues),
      canViewInternalNotes: true,
      canAddInternalNotes: true,
      canReplyPublicly: true,
      canModerateComments: false,
      canManageWorkflowSettings: false
    };
  }

  if (r === 'developer') {
    return {
      role: r,
      canAccessFeedbackCenter: true,
      canViewAllIssues: false,
      canViewAssignedOnly: true,
      canViewUnassignedBugs: Boolean(cfg.developer_can_view_unassigned_bugs),
      canAssignIssues: false,
      canChangePriority: false,
      canChangeStatus: true, // Chỉ trên issue được giao cho mình
      canCloseOrReject: false,
      canResolveIssues: Boolean(cfg.developer_can_resolve_issues), // Chỉ trên issue được giao nếu được cấp quyền
      canViewInternalNotes: true, // Trên issue developer được xem
      canAddInternalNotes: true,  // Trên issue được giao
      canReplyPublicly: Boolean(cfg.developer_can_reply_students),
      canModerateComments: false,
      canManageWorkflowSettings: false
    };
  }

  // member
  return {
    role: 'member',
    canAccessFeedbackCenter: false,
    canViewAllIssues: false,
    canViewAssignedOnly: false,
    canAssignIssues: false,
    canChangePriority: false,
    canChangeStatus: false,
    canCloseOrReject: false,
    canResolveIssues: false,
    canViewInternalNotes: false,
    canAddInternalNotes: false,
    canReplyPublicly: false, // Member chỉ có thể trả lời trên chính issue mình báo cáo
    canModerateComments: false,
    canManageWorkflowSettings: false
  };
}

/**
 * Kiểm tra user có quyền xem 1 issue cụ thể không
 */
function canUserViewIssue(user, issue, perms) {
  if (!user || !issue) return false;
  if (perms.canViewAllIssues) return true;
  if (user.role === 'developer') {
    if (Number(issue.assigned_to) === Number(user.id)) return true;
    if (perms.canViewUnassignedBugs && issue.issue_type === 'bug' && !issue.assigned_to) return true;
    return false;
  }
  // Member chỉ xem được issue do chính mình báo cáo
  return Number(issue.reporter_id) === Number(user.id);
}

/**
 * Kiểm tra user có quyền chuyển sang trạng thái mới trên issue cụ thể không
 */
function canUserUpdateIssueStatus(user, issue, nextStatus, perms) {
  if (!user || !issue || !perms.canChangeStatus) return false;
  const r = user.role;

  if (r === 'owner' || r === 'admin') return true;

  if (r === 'staff') {
    const allowedStaffStatuses = perms.canResolveIssues
      ? ['open', 'reviewing', 'in_progress', 'resolved', 'duplicate']
      : ['open', 'reviewing', 'in_progress'];
    return allowedStaffStatuses.includes(nextStatus);
  }

  if (r === 'developer') {
    // Developer CHỈ được cập nhật trạng thái issue được giao cho chính mình
    if (Number(issue.assigned_to) !== Number(user.id)) return false;
    const allowedDevStatuses = perms.canResolveIssues
      ? ['reviewing', 'in_progress', 'resolved']
      : ['reviewing', 'in_progress'];
    return allowedDevStatuses.includes(nextStatus);
  }

  return false;
}

/**
 * Kiểm tra user có quyền đánh dấu báo cáo đã xử lý ("Mark as Fixed") không
 */
function canUserResolveIssue(user, issue, perms) {
  if (!user || !issue || !perms || !perms.canResolveIssues) return false;
  const r = user.role;
  if (r === 'owner' || r === 'admin') return true;
  if (r === 'staff') return Boolean(perms.canResolveIssues);
  if (r === 'developer') {
    return Boolean(perms.canResolveIssues) && Number(issue.assigned_to) === Number(user.id);
  }
  return false;
}

module.exports = {
  ROLE_HIERARCHY,
  VALID_ROLES,
  FEEDBACK_ROLES,
  DEFAULT_FEEDBACK_CONFIG,
  getFeedbackPermissionConfig,
  resolveFeedbackPermissions,
  canUserViewIssue,
  canUserUpdateIssueStatus,
  canUserResolveIssue
};
