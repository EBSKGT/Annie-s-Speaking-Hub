export type AdminUserRole = "student" | "teacher" | "admin";

export type AdminUserRow = {
  id: number;
  username: string;
  display_name: string;
  student_no: string | null;
  role: AdminUserRole;
  is_approved: boolean;
  is_active: boolean;
  class_id: string | null;
  created_at: string;
};

export type InviteCodeUseRow = {
  user_id: number;
  username: string;
  display_name: string;
  used_at: string;
};

export type TeacherInviteCodeRow = {
  id: string;
  code: string;
  max_uses: number;
  used_count: number;
  expires_at: string | null;
  is_active: boolean;
  created_at: string;
  used_by: InviteCodeUseRow[];
};
