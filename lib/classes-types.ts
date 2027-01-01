import type { PracticeSessionDetail } from "@/lib/practice/types";

export type AssignmentDirection = "practice" | "exam" | "learn";

export const DIRECTION_LABELS: Record<AssignmentDirection, string> = {
  practice: "练习",
  exam: "考试",
  learn: "学习",
};

export type ClassSummary = {
  id: string;
  name: string;
  join_code: string;
  avatar_url: string | null;
  description: string | null;
  teacher_id: number | null;
  teacher_name: string | null;
  member_count: number;
  assignment_count: number;
  created_at: string;
};

export type ClassMemberItem = {
  student_id: number;
  display_name: string;
  real_name: string | null;
  email: string | null;
  joined_at: string;
};

export type AssignmentSummary = {
  id: string;
  class_id: string;
  class_name: string;
  title: string;
  description: string | null;
  direction: AssignmentDirection;
  part: number;
  total_questions: number;
  due_at: string | null;
  status: string;
  created_at: string;
  submitted_count: number;
  graded_count: number;
  total_students: number;
};

export type TeacherClassDetail = {
  class_info: {
    id: string;
    name: string;
    join_code: string;
    avatar_url: string | null;
    description: string | null;
    teacher_id: number | null;
    created_at: string;
  };
  members: ClassMemberItem[];
  assignments: AssignmentSummary[];
};

export type StudentClassItem = {
  id: string;
  name: string;
  join_code: string;
  avatar_url: string | null;
  description: string | null;
  teacher_name: string | null;
  assignment_count: number;
  joined_at: string;
};

export type HomeworkListItem = {
  id: string;
  class_id: string;
  class_name: string;
  title: string;
  description: string | null;
  direction: AssignmentDirection;
  part: number;
  total_questions: number;
  due_at: string | null;
  status: "pending" | "submitted" | "graded";
  created_at: string;
  submission_id: string | null;
  submitted_at: string | null;
  review_status: string | null;
  teacher_feedback: string | null;
  average_band: number | null;
  draft_session_id: string | null;
};

export type AssignmentQuestionItem = {
  id: string;
  text: string;
  topic_title: string;
};

export type StudentHomeworkDetail = {
  id: string;
  class_id: string;
  class_name: string;
  title: string;
  description: string | null;
  direction: AssignmentDirection;
  part: number;
  total_questions: number;
  due_at: string | null;
  status: "pending" | "submitted" | "graded";
  created_at: string;
  questions: AssignmentQuestionItem[];
  submission: {
    id: string;
    submitted_at: string | null;
    review_status: string | null;
    teacher_feedback: string | null;
    session_id: string | null;
  } | null;
  draft_session_id: string | null;
};

export type AvailableTopic = {
  id: string;
  title: string;
  year: number;
  quarter: number;
  questions: { id: string; text: string }[];
};

export type AssignmentRosterItem = {
  student_id: number;
  display_name: string;
  real_name: string | null;
  email: string | null;
  joined_at: string;
  submitted: boolean;
  submission_id: string | null;
  submitted_at: string | null;
  review_status: string | null;
  reviewed_at: string | null;
  session_id: string | null;
  teacher_feedback: string | null;
  average_band: number | null;
};

export type TeacherAssignmentDetail = {
  assignment: {
    id: string;
    class_id: string;
    class_name: string;
    title: string;
    description: string | null;
    direction: AssignmentDirection;
    part: number;
    total_questions: number;
    due_at: string | null;
    status: string;
    created_at: string;
  };
  questions: AssignmentQuestionItem[];
  roster: AssignmentRosterItem[];
  stats: {
    total_students: number;
    submitted_count: number;
    unsubmitted_count: number;
    graded_count: number;
  };
};

export type TeacherSubmissionDetail = {
  submission: {
    id: string;
    assignment_id: string;
    assignment_title: string;
    class_id: string;
    class_name: string;
    submitted_at: string | null;
    review_status: string;
    teacher_feedback: string | null;
    reviewed_at: string | null;
  };
  student: {
    id: number;
    display_name: string;
    real_name: string | null;
    email: string | null;
  };
  session: PracticeSessionDetail | null;
};
