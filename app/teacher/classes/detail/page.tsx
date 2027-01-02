"use client";

import { LoadingState } from "@/components/loading-state";
import Link from "next/link";
import {
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { useSearchParams } from "next/navigation";
import UserMenu from "@/components/user-menu";
import { BackLink } from "@/components/nav-link";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { RequireAuth } from "@/lib/auth-client";
import {
  DIRECTION_LABELS,
  type AssignmentDirection,
  type AvailableTopic,
  type TeacherClassDetail,
} from "@/lib/classes-types";

function formatTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function ClassDetail({ id }: { id: string }) {
  const [detail, setDetail] = useState<TeacherClassDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [showEdit, setShowEdit] = useState(false);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editPending, setEditPending] = useState(false);
  const [editMessage, setEditMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const [badgePending, setBadgePending] = useState(false);
  const [badgeMessage, setBadgeMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const badgeInputRef = useRef<HTMLInputElement | null>(null);

  const [showAssign, setShowAssign] = useState(false);
  const [topics, setTopics] = useState<AvailableTopic[]>([]);
  const [topicsLoaded, setTopicsLoaded] = useState(false);
  const [topicsLoading, setTopicsLoading] = useState(false);
  const [topicsError, setTopicsError] = useState("");
  const [topicsRetryKey, setTopicsRetryKey] = useState(0);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [direction, setDirection] = useState<AssignmentDirection>("practice");
  const [dueLocal, setDueLocal] = useState("");
  const [selectMode, setSelectMode] = useState<"topic" | "questions">("topic");
  const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
  const [count, setCount] = useState(5);
  const [selectedQuestions, setSelectedQuestions] = useState<string[]>([]);
  const [assignPending, setAssignPending] = useState(false);
  const [assignError, setAssignError] = useState("");
  const [assignMessage, setAssignMessage] = useState("");

  async function loadDetail() {
    try {
      const res = await apiFetch(`/api/classes/${id}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "加载班级失败");
      const info = data as TeacherClassDetail;
      setDetail(info);
      setEditName(info.class_info.name);
      setEditDescription(info.class_info.description ?? "");
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载班级失败");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      if (!active) return;
      void loadDetail();
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (!showAssign || topicsLoaded) return;
    let active = true;
    const timer = window.setTimeout(() => {
      if (!active) return;
      setTopicsLoading(true);
      setTopicsError("");
      apiFetch("/api/classes/available-topics", { cache: "no-store" })
        .then(async (res) => {
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error ?? "加载题库失败");
          if (!active) return;
          setTopics((data.topics as AvailableTopic[]) ?? []);
          setTopicsLoaded(true);
        })
        .catch((err) => {
          if (!active) return;
          setTopicsError(err instanceof Error ? err.message : "加载题库失败");
        })
        .finally(() => {
          if (active) setTopicsLoading(false);
        });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [showAssign, topicsLoaded, topicsRetryKey]);

  const selectedAvailable = useMemo(() => {
    return topics
      .filter((topic) => selectedTopics.includes(topic.id))
      .reduce((sum, topic) => sum + topic.questions.length, 0);
  }, [topics, selectedTopics]);

  async function handleSaveEdit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setEditMessage(null);
    if (!editName.trim()) {
      setEditMessage({ tone: "error", text: "请填写班级名称" });
      return;
    }
    setEditPending(true);
    try {
      const res = await apiFetch(`/api/classes/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName.trim(),
          description: editDescription.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEditMessage({ tone: "error", text: data.error ?? "保存失败" });
        return;
      }
      setEditMessage({ tone: "success", text: "已保存" });
      await loadDetail();
    } catch (err) {
      setEditMessage({ tone: "error", text: errorMessage(err, "保存失败") });
    } finally {
      setEditPending(false);
    }
  }

  async function handleRegenerateCode() {
    setEditMessage(null);
    setEditPending(true);
    try {
      const res = await apiFetch(`/api/classes/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ regenerate_code: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEditMessage({ tone: "error", text: data.error ?? "生成失败" });
        return;
      }
      setEditMessage({ tone: "success", text: "班级码已更新" });
      await loadDetail();
    } catch (err) {
      setEditMessage({ tone: "error", text: errorMessage(err, "生成失败") });
    } finally {
      setEditPending(false);
    }
  }

  async function handleBadgeChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBadgeMessage(null);
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setBadgeMessage({ tone: "error", text: "仅支持 JPG、PNG、WebP 图片" });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setBadgeMessage({ tone: "error", text: "图片大小不能超过 2MB" });
      return;
    }
    setBadgePending(true);
    try {
      const form = new FormData();
      form.append("class_id", id);
      form.append("file", file);
      const res = await apiFetch("/api/classes/avatar", {
        method: "POST",
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBadgeMessage({ tone: "error", text: data.error ?? "上传失败" });
        return;
      }
      setBadgeMessage({ tone: "success", text: "班徽已更新" });
      await loadDetail();
    } catch (err) {
      setBadgeMessage({ tone: "error", text: errorMessage(err, "上传失败") });
    } finally {
      setBadgePending(false);
    }
  }

  function toggleTopic(topicId: string) {
    const next = selectedTopics.includes(topicId)
      ? selectedTopics.filter((item) => item !== topicId)
      : [...selectedTopics, topicId];
    setSelectedTopics(next);
    const available = topics
      .filter((topic) => next.includes(topic.id))
      .reduce((sum, topic) => sum + topic.questions.length, 0);
    if (available > 0) {
      setCount((prev) => Math.min(Math.max(1, prev), available));
    }
    setAssignError("");
  }

  function toggleQuestion(questionId: string) {
    setSelectedQuestions((prev) =>
      prev.includes(questionId)
        ? prev.filter((item) => item !== questionId)
        : [...prev, questionId],
    );
    setAssignError("");
  }

  async function handleCreateAssignment(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setAssignError("");
    setAssignMessage("");
    if (!title.trim()) {
      setAssignError("请填写作业标题");
      return;
    }
    const payload: Record<string, unknown> = {
      title: title.trim(),
      description: description.trim() || null,
      direction,
      due_at: dueLocal ? new Date(dueLocal).toISOString() : null,
    };
    if (selectMode === "topic") {
      if (selectedTopics.length === 0) {
        setAssignError("请选择至少一个主题");
        return;
      }
      if (selectedAvailable === 0) {
        setAssignError("所选主题暂无可用题目");
        return;
      }
      if (!Number.isInteger(count) || count < 1 || count > selectedAvailable) {
        setAssignError(`题目数量需在 1–${selectedAvailable} 之间`);
        return;
      }
      payload.topic_ids = selectedTopics;
      payload.total_questions = count;
    } else {
      if (selectedQuestions.length === 0) {
        setAssignError("请选择至少一道题目");
        return;
      }
      payload.question_ids = selectedQuestions;
    }

    setAssignPending(true);
    try {
      const res = await apiFetch(`/api/classes/${id}/assignments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAssignError(data.error ?? "布置作业失败，请稍后重试");
        return;
      }
      setAssignMessage("作业已布置");
      setTitle("");
      setDescription("");
      setDueLocal("");
      setSelectedTopics([]);
      setSelectedQuestions([]);
      setCount(5);
      setShowAssign(false);
      await loadDetail();
    } catch (err) {
      setAssignError(errorMessage(err, "布置作业失败，请稍后重试"));
    } finally {
      setAssignPending(false);
    }
  }

  if (loading) return <LoadingState label="正在加载班级…" />;
  if (error || !detail) {
    return (
      <div className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        <p>{error || "班级不存在"}</p>
        <BackLink href="/teacher/classes" label="返回班级列表" />
      </div>
    );
  }

  const info = detail.class_info;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <BackLink href="/teacher/classes" label="返回班级列表" />
        <UserMenu />
      </div>

      {/* 班级信息 */}
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-4">
          {info.avatar_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={info.avatar_url}
              alt={info.name}
              className="h-16 w-16 rounded-full border border-slate-200 object-cover"
            />
          ) : (
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-blue-50 text-xl font-semibold text-blue-600">
              {info.name.slice(0, 1)}
            </span>
          )}
          <div className="min-w-0 flex-1 space-y-1">
            <h1 className="text-xl font-bold">{info.name}</h1>
            {info.description && (
              <p className="text-sm text-slate-500">{info.description}</p>
            )}
            <p className="text-sm text-slate-600">
              班级码：
              <span className="font-mono text-base font-semibold tracking-widest text-blue-700">
                {info.join_code}
              </span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => badgeInputRef.current?.click()}
              disabled={badgePending}
              className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              {badgePending ? "上传中…" : info.avatar_url ? "更换班徽" : "上传班徽"}
            </button>
            <input
              ref={badgeInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => void handleBadgeChange(e)}
            />
            <button
              type="button"
              onClick={() => setShowEdit((value) => !value)}
              className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
            >
              {showEdit ? "收起设置" : "班级设置"}
            </button>
          </div>
        </div>
        {badgeMessage && (
          <p
            className={`rounded border px-3 py-2 text-sm ${
              badgeMessage.tone === "success"
                ? "border-green-200 bg-green-50 text-green-700"
                : "border-red-200 bg-red-50 text-red-700"
            }`}
          >
            {badgeMessage.text}
          </p>
        )}

        {showEdit && (
          <form
            onSubmit={(e) => void handleSaveEdit(e)}
            className="space-y-3 border-t border-slate-100 pt-3"
          >
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder="班级名称"
                maxLength={50}
                className="rounded border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                placeholder="班级说明（选填）"
                maxLength={200}
                className="rounded border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            {editMessage && (
              <p
                className={`rounded border px-3 py-2 text-sm ${
                  editMessage.tone === "success"
                    ? "border-green-200 bg-green-50 text-green-700"
                    : "border-red-200 bg-red-50 text-red-700"
                }`}
              >
                {editMessage.text}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={editPending}
                className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {editPending ? "保存中…" : "保存设置"}
              </button>
              <button
                type="button"
                onClick={() => void handleRegenerateCode()}
                disabled={editPending}
                className="rounded border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                重新生成班级码
              </button>
            </div>
          </form>
        )}
      </section>

      {/* 学生成员 */}
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-800">
            班级成员（{detail.members.length}）
          </h2>
        </div>
        {detail.members.length === 0 ? (
          <p className="text-sm text-slate-500">暂无成员</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {detail.members.map((member) => (
              <li
                key={member.student_id}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
              >
                <div>
                  <span className="font-medium text-slate-800">
                    {member.display_name}
                  </span>
                  {member.real_name && (
                    <span className="ml-2 text-xs text-slate-500">
                      {member.real_name}
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-500">
                  {member.email || "—"} · 加入于 {formatTime(member.joined_at)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 作业 */}
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-800">口语作业</h2>
          <button
            type="button"
            onClick={() => {
              setShowAssign((value) => !value);
              setAssignError("");
              setAssignMessage("");
            }}
            className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700"
          >
            {showAssign ? "收起" : "布置作业"}
          </button>
        </div>

        {assignMessage && (
          <p className="rounded border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
            {assignMessage}
          </p>
        )}

        {showAssign && (
          <form
            onSubmit={(e) => void handleCreateAssignment(e)}
            className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4"
          >
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="作业标题"
                maxLength={100}
                className="rounded border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <select
                value={direction}
                onChange={(e) =>
                  setDirection(e.target.value as AssignmentDirection)
                }
                className="rounded border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="practice">练习</option>
                <option value="exam">考试</option>
                <option value="learn">学习</option>
              </select>
            </div>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="作业说明（选填）"
              rows={2}
              maxLength={1000}
              className="w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm"
            />
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <label className="text-slate-600">截止时间（选填）</label>
              <input
                type="datetime-local"
                value={dueLocal}
                onChange={(e) => setDueLocal(e.target.value)}
                className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm"
              />
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap gap-2 text-sm">
                <button
                  type="button"
                  onClick={() => setSelectMode("topic")}
                  className={`rounded border px-3 py-1.5 ${
                    selectMode === "topic"
                      ? "border-blue-500 bg-blue-50 text-blue-700"
                      : "border-slate-300 bg-white text-slate-600"
                  }`}
                >
                  按主题抽题
                </button>
                <button
                  type="button"
                  onClick={() => setSelectMode("questions")}
                  className={`rounded border px-3 py-1.5 ${
                    selectMode === "questions"
                      ? "border-blue-500 bg-blue-50 text-blue-700"
                      : "border-slate-300 bg-white text-slate-600"
                  }`}
                >
                  指定题目
                </button>
              </div>

              {topicsLoading && (
                <LoadingState label="正在加载题库…" compact />
              )}
              {topicsError && (
                <div className="flex flex-wrap items-center gap-2 text-sm text-red-600">
                  <span>{topicsError}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setTopicsError("");
                      setTopicsRetryKey((key) => key + 1);
                    }}
                    className="rounded border border-red-300 bg-white px-2 py-1 text-xs text-red-700 hover:bg-red-50"
                  >
                    重新加载题库
                  </button>
                </div>
              )}
              {!topicsLoading && !topicsError && topics.length === 0 && topicsLoaded && (
                <p className="text-sm text-slate-500">暂无可用题目</p>
              )}

              {!topicsLoading && !topicsError && selectMode === "topic" && (
                <div className="space-y-2">
                  <div className="max-h-64 space-y-1 overflow-y-auto rounded border border-slate-200 bg-white p-2">
                    {topics.map((topic) => (
                      <label
                        key={topic.id}
                        className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-slate-50"
                      >
                        <input
                          type="checkbox"
                          checked={selectedTopics.includes(topic.id)}
                          onChange={() => toggleTopic(topic.id)}
                          className="accent-blue-600"
                        />
                        <span className="flex-1 text-slate-700">
                          {topic.title}
                        </span>
                        <span className="text-xs text-slate-400">
                          {topic.questions.length} 题
                        </span>
                      </label>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <label className="text-slate-600">固定题目数量</label>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, selectedAvailable)}
                      value={count}
                      onChange={(e) => setCount(Number(e.target.value))}
                      className="w-20 rounded border border-slate-300 bg-white px-2 py-1 text-center text-sm"
                    />
                    <span className="text-xs text-slate-500">
                      已选 {selectedTopics.length} 个主题，可用 {selectedAvailable}{" "}
                      题
                    </span>
                  </div>
                </div>
              )}

              {!topicsLoading && !topicsError && selectMode === "questions" && (
                <div className="max-h-72 space-y-2 overflow-y-auto rounded border border-slate-200 bg-white p-2">
                  {topics.map((topic) => (
                    <div key={topic.id} className="space-y-1">
                      <div className="text-xs font-medium text-slate-500">
                        {topic.title}
                      </div>
                      {topic.questions.map((question) => (
                        <label
                          key={question.id}
                          className="flex cursor-pointer items-start gap-2 rounded px-2 py-1 text-sm hover:bg-slate-50"
                        >
                          <input
                            type="checkbox"
                            checked={selectedQuestions.includes(question.id)}
                            onChange={() => toggleQuestion(question.id)}
                            className="mt-1 accent-blue-600"
                          />
                          <span className="text-slate-700">{question.text}</span>
                        </label>
                      ))}
                    </div>
                  ))}
                  <p className="px-2 text-xs text-slate-500">
                    已选 {selectedQuestions.length} 题
                  </p>
                </div>
              )}
            </div>

            {assignError && (
              <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {assignError}
              </p>
            )}
            <button
              type="submit"
              disabled={assignPending}
              className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {assignPending ? "发布中…" : "布置作业"}
            </button>
          </form>
        )}

        {detail.assignments.length === 0 ? (
          <p className="text-sm text-slate-500">暂无作业</p>
        ) : (
          <div className="space-y-2">
            {detail.assignments.map((assignment) => (
              <Link
                key={assignment.id}
                href={`/teacher/submissions/?id=${assignment.id}`}
                className="block space-y-1 rounded-lg border border-slate-200 bg-white p-3 transition hover:border-blue-300"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-slate-900">
                    {assignment.title}
                  </span>
                  <span className="text-xs text-slate-500">
                    {DIRECTION_LABELS[assignment.direction]} ·{" "}
                    {assignment.total_questions} 题
                  </span>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                  <span>
                    已交 {assignment.submitted_count}/
                    {assignment.total_students} 人
                  </span>
                  <span>已批改 {assignment.graded_count} 人</span>
                  {assignment.due_at && (
                    <span>截止 {formatTime(assignment.due_at)}</span>
                  )}
                  <span>布置于 {formatTime(assignment.created_at)}</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function DetailView() {
  const searchParams = useSearchParams();
  const id = searchParams.get("id") ?? "";
  if (!id) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">
        班级不存在
      </div>
    );
  }
  return <ClassDetail id={id} />;
}

export default function TeacherClassDetailPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
      <RequireAuth roles={["teacher", "admin"]}>
        {() => (
          <div className="mx-auto max-w-3xl">
            <Suspense fallback={<LoadingState label="正在加载…" />}>
              <DetailView />
            </Suspense>
          </div>
        )}
      </RequireAuth>
    </main>
  );
}
