import { decodeBase64, defineFunction, fail, json, type Handler } from "../_shared/http.ts";
import { isDbNotConfiguredError } from "../_shared/db.ts";
import {
  ClassError,
  createAssignment,
  createClass,
  getStudentHomeworkDetail,
  getSubmissionDetailForTeacher,
  getTeacherAssignmentDetail,
  getTeacherClassDetail,
  joinClassByCode,
  listAvailableAssignmentTopics,
  listStudentClasses,
  listStudentHomework,
  listTeacherClasses,
  reviewSubmission,
  updateClass,
  uploadClassBadge,
} from "../_shared/classes.ts";
import {
  PracticeSessionError,
  createAssignmentSession,
  isTargetScore,
} from "../_shared/practice/sessions.ts";
import { AVATAR_MIME_EXT, validateAvatarFile } from "../_shared/profile-rules.ts";
import { isStorageNotConfiguredError } from "../_shared/supabase/storage.ts";

function handleClassError(err: unknown, tag: string): Response {
  if (err instanceof ClassError) {
    return fail(err.message, err.status);
  }
  if (err instanceof PracticeSessionError) {
    return fail(err.message, err.status);
  }
  if (isStorageNotConfiguredError(err)) {
    return fail(err.message, 503);
  }
  if (isDbNotConfiguredError(err)) {
    return fail(err.message, 503);
  }
  console.error(`[${tag}]`, err);
  return fail("服务暂时不可用，请稍后再试", 500);
}

const handlers: Record<string, Handler> = {
  // ============================================================
  // 老师：班级管理
  // ============================================================
  class_list: async (_payload, ctx) => {
    const user = await ctx.authorize(["teacher", "admin"]);
    try {
      const classes = await listTeacherClasses(user);
      return json({ classes });
    } catch (err) {
      return handleClassError(err, "classes list");
    }
  },

  class_create: async (payload, ctx) => {
    const user = await ctx.authorize(["teacher", "admin"]);
    try {
      const created = await createClass({
        user,
        name: payload.body.name,
        description: payload.body.description,
      });
      return json({ ok: true, class: created }, 201);
    } catch (err) {
      return handleClassError(err, "class create");
    }
  },

  class_update: async (payload, ctx) => {
    const user = await ctx.authorize(["teacher", "admin"]);
    try {
      const updated = await updateClass({
        classId: payload.params.id,
        user,
        name: payload.body.name,
        description: payload.body.description,
        regenerate_code: payload.body.regenerate_code,
      });
      return json({ ok: true, class: updated });
    } catch (err) {
      return handleClassError(err, "class update");
    }
  },

  class_avatar: async (payload, ctx) => {
    const user = await ctx.authorize(["teacher", "admin"]);
    const body = payload.body;
    const classId =
      typeof body.class_id === "string" ? body.class_id.trim() : "";
    const fileBase64 =
      typeof body.file_base64 === "string" ? body.file_base64 : "";
    if (!fileBase64) {
      return fail("请选择要上传的班徽图片", 400);
    }
    let bytes: Uint8Array;
    try {
      bytes = decodeBase64(fileBase64);
    } catch {
      return fail("请求格式不正确", 400);
    }
    const fileType = typeof body.file_type === "string" ? body.file_type : "";
    if (!AVATAR_MIME_EXT[fileType]) {
      return fail("班徽仅支持 JPG、PNG、WebP 图片", 400);
    }
    const fileError = validateAvatarFile({ type: fileType, size: bytes.length });
    if (fileError) {
      return fail(fileError.replace("头像", "班徽"), 400);
    }
    try {
      const result = await uploadClassBadge({
        classId,
        user,
        bytes,
        contentType: fileType,
      });
      return json({ ok: true, avatar_url: result.avatar_url });
    } catch (err) {
      return handleClassError(err, "class avatar");
    }
  },

  class_detail: async (payload, ctx) => {
    const user = await ctx.authorize(["teacher", "admin"]);
    try {
      const detail = await getTeacherClassDetail({
        classId: payload.params.id,
        user,
      });
      return json(detail);
    } catch (err) {
      return handleClassError(err, "class detail");
    }
  },

  // ============================================================
  // 学生：加入班级 / 我的班级
  // ============================================================
  class_join: async (payload, ctx) => {
    const user = await ctx.authorize(["student", "teacher", "admin"]);
    try {
      const result = await joinClassByCode({
        userId: user.id,
        code: payload.body.code,
      });
      return json({ ok: true, ...result });
    } catch (err) {
      return handleClassError(err, "class join");
    }
  },

  student_class_list: async (_payload, ctx) => {
    const user = await ctx.authorize(["student", "teacher", "admin"]);
    try {
      const classes = await listStudentClasses({ userId: user.id });
      return json({ classes });
    } catch (err) {
      return handleClassError(err, "student class list");
    }
  },

  // ============================================================
  // 老师：布置作业 / 发布题目选择
  // ============================================================
  available_topics: async (_payload, ctx) => {
    await ctx.authorize(["teacher", "admin"]);
    try {
      const topics = await listAvailableAssignmentTopics();
      return json({ topics });
    } catch (err) {
      return handleClassError(err, "available topics");
    }
  },

  assignment_create: async (payload, ctx) => {
    const user = await ctx.authorize(["teacher", "admin"]);
    try {
      const result = await createAssignment({
        classId: payload.params.id,
        user,
        body: payload.body,
      });
      return json({ ok: true, ...result }, 201);
    } catch (err) {
      return handleClassError(err, "assignment create");
    }
  },

  assignment_detail: async (payload, ctx) => {
    const user = await ctx.authorize(["teacher", "admin"]);
    try {
      const detail = await getTeacherAssignmentDetail({
        assignmentId: payload.params.id,
        user,
      });
      return json(detail);
    } catch (err) {
      return handleClassError(err, "assignment detail");
    }
  },

  // ============================================================
  // 学生：我的作业
  // ============================================================
  homework_list: async (payload, ctx) => {
    const user = await ctx.authorize(["student", "teacher", "admin"]);
    try {
      const items = await listStudentHomework({
        userId: user.id,
        classId: payload.query.class_id ?? null,
      });
      return json({ items });
    } catch (err) {
      return handleClassError(err, "homework list");
    }
  },

  homework_detail: async (payload, ctx) => {
    const user = await ctx.authorize(["student", "teacher", "admin"]);
    try {
      const detail = await getStudentHomeworkDetail({
        userId: user.id,
        assignmentId: payload.params.id,
      });
      return json({ homework: detail });
    } catch (err) {
      return handleClassError(err, "homework detail");
    }
  },

  homework_start: async (payload, ctx) => {
    const user = await ctx.authorize(["student", "teacher", "admin"]);
    const targetScoreRaw = payload.body.target_score;
    let targetScore: Parameters<typeof createAssignmentSession>[0]["targetScore"];
    if (targetScoreRaw !== undefined) {
      if (!isTargetScore(targetScoreRaw)) {
        return fail("目标分数需为 0–9 之间、步长 0.5 的数值", 400);
      }
      targetScore = targetScoreRaw;
    }
    try {
      const result = await createAssignmentSession({
        studentId: user.id,
        assignmentId: payload.params.id,
        targetScore,
      });
      return json({ ok: true, session_id: result.sessionId });
    } catch (err) {
      return handleClassError(err, "homework start");
    }
  },

  // ============================================================
  // 老师：查看学生提交 / 批改
  // ============================================================
  submission_detail: async (payload, ctx) => {
    const user = await ctx.authorize(["teacher", "admin"]);
    try {
      const detail = await getSubmissionDetailForTeacher({
        submissionId: payload.params.id,
        user,
      });
      return json(detail);
    } catch (err) {
      return handleClassError(err, "submission detail");
    }
  },

  submission_review: async (payload, ctx) => {
    const user = await ctx.authorize(["teacher", "admin"]);
    try {
      const result = await reviewSubmission({
        submissionId: payload.params.id,
        user,
        feedback: payload.body.feedback,
        grade: payload.body.grade === true,
      });
      return json({ ok: true, submission: result });
    } catch (err) {
      return handleClassError(err, "submission review");
    }
  },
};

Deno.serve(defineFunction(handlers, "classes"));
