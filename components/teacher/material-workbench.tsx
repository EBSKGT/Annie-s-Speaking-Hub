"use client";

import { useState } from "react";
import Link from "next/link";
import {
  MATERIAL_QUARTERS,
  formatFileSize,
  formatMaterialSeason,
  getMaterialOriginLabel,
  getMaterialPartLabel,
  getQuarterShortLabel,
} from "@/lib/material-rules";
import type {
  MaterialDetail,
  MaterialParseStatus,
  MaterialRow,
} from "@/lib/material-types";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { openMaterialFile } from "@/lib/materials-client";
import {
  DRAFT_REGIONS,
  createEmptyDraft,
  formatDraftErrors,
  parseDraftSchema,
  type ParseDraft,
  type ParseDraftHandout,
  type ParseDraftQuestion,
  type ParseDraftTopic,
} from "@/lib/parse-types";

const PARSE_STATUS_STYLES: Record<
  MaterialParseStatus,
  { label: string; className: string }
> = {
  pending: { label: "待解析", className: "bg-slate-200 text-slate-700" },
  parsing: { label: "解析中", className: "bg-blue-100 text-blue-700" },
  parsed: { label: "已解析（待确认）", className: "bg-yellow-100 text-yellow-700" },
  failed: { label: "解析失败", className: "bg-red-100 text-red-700" },
  confirmed: { label: "已发布", className: "bg-green-100 text-green-700" },
};

function resolveInitialDraft(material: MaterialDetail): ParseDraft {
  const parsed = parseDraftSchema.safeParse(material.parsed_data);
  if (parsed.success) return parsed.data;
  return createEmptyDraft({
    part: material.part,
    year: material.year,
    quarter: (material.quarter === 2
      ? 2
      : material.quarter === 3
        ? 3
        : 1) as 1 | 2 | 3,
  });
}

function cleanDraftForSubmit(draft: ParseDraft): ParseDraft {
  return {
    ...draft,
    topics: draft.topics.map((topic) => ({
      title: topic.title.trim(),
      questions: topic.questions.map((question) => ({
        text: question.text.trim(),
        corpus: question.corpus
          .map((item) => item.trim())
          .filter((item) => item.length > 0),
      })),
    })),
    handouts: draft.handouts.map((handout) => ({
      ...handout,
      title: handout.title.trim(),
      content: handout.content.trim(),
    })),
  };
}

export default function MaterialWorkbench({
  material,
  initialChildren,
}: {
  material: MaterialDetail;
  initialChildren: MaterialRow[];
}) {
  const [parseStatus, setParseStatus] = useState<MaterialParseStatus>(
    material.parse_status,
  );
  const [parseError, setParseError] = useState(material.parse_error ?? "");
  const [children, setChildren] = useState<MaterialRow[]>(initialChildren);
  const [draft, setDraft] = useState<ParseDraft>(() =>
    resolveInitialDraft(material),
  );
  const [parsing, setParsing] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [summary, setSummary] = useState<string>("");

  const status =
    PARSE_STATUS_STYLES[parseStatus] ?? PARSE_STATUS_STYLES.pending;
  const editable =
    parseStatus === "parsed" || parseStatus === "confirmed";

  async function refreshChildren() {
    try {
      const res = await apiFetch("/api/materials", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.materials)) {
        setChildren(
          (data.materials as MaterialRow[]).filter(
            (item) => item.parent_id === material.id,
          ),
        );
      }
    } catch {
      // 忽略拆分件列表刷新失败，不影响主动作
    }
  }

  async function handleParse() {
    if (parsing) return;
    setParsing(true);
    setError("");
    setNotice("");
    setSummary("");
    setParseStatus("parsing");
    setParseError("");
    try {
      const res = await apiFetch(`/api/materials/${material.id}/parse`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const message = data.error ?? "解析失败，请稍后再试";
        setError(message);
        setParseError(message);
        setParseStatus("failed");
        return;
      }
      const parsed = parseDraftSchema.safeParse(data.draft);
      if (parsed.success) setDraft(parsed.data);
      setParseStatus("parsed");
      setNotice("AI 解析完成，请核对并编辑下方内容，确认无误后发布到题库。");
      await refreshChildren();
    } catch (err) {
      setError(errorMessage(err, "解析失败，请稍后再试"));
      setParseStatus(material.parse_status === "confirmed" ? "confirmed" : "failed");
    } finally {
      setParsing(false);
    }
  }

  function updateTopic(
    topicIndex: number,
    update: (topic: ParseDraftTopic) => ParseDraftTopic,
  ) {
    setDraft((prev) => ({
      ...prev,
      topics: prev.topics.map((topic, index) =>
        index === topicIndex ? update(topic) : topic,
      ),
    }));
  }

  function updateQuestion(
    topicIndex: number,
    questionIndex: number,
    update: (question: ParseDraftQuestion) => ParseDraftQuestion,
  ) {
    updateTopic(topicIndex, (topic) => ({
      ...topic,
      questions: topic.questions.map((question, index) =>
        index === questionIndex ? update(question) : question,
      ),
    }));
  }

  function addTopic() {
    setDraft((prev) => ({
      ...prev,
      topics: [
        ...prev.topics,
        { title: "", questions: [{ text: "", corpus: [] }] },
      ],
    }));
  }

  function removeTopic(topicIndex: number) {
    setDraft((prev) => ({
      ...prev,
      topics: prev.topics.filter((_, index) => index !== topicIndex),
      handouts: prev.handouts.map((handout) => {
        if (handout.topic_index === null) return handout;
        if (handout.topic_index === topicIndex) {
          return { ...handout, topic_index: null, question_index: null };
        }
        if (handout.topic_index > topicIndex) {
          return { ...handout, topic_index: handout.topic_index - 1 };
        }
        return handout;
      }),
    }));
  }

  function addQuestion(topicIndex: number) {
    updateTopic(topicIndex, (topic) => ({
      ...topic,
      questions: [...topic.questions, { text: "", corpus: [] }],
    }));
  }

  function removeQuestion(topicIndex: number, questionIndex: number) {
    setDraft((prev) => ({
      ...prev,
      topics: prev.topics.map((topic, index) =>
        index === topicIndex
          ? {
              ...topic,
              questions: topic.questions.filter(
                (_, qIndex) => qIndex !== questionIndex,
              ),
            }
          : topic,
      ),
      handouts: prev.handouts.map((handout) => {
        if (
          handout.topic_index !== topicIndex ||
          handout.question_index === null
        ) {
          return handout;
        }
        if (handout.question_index === questionIndex) {
          return { ...handout, question_index: null };
        }
        if (handout.question_index > questionIndex) {
          return { ...handout, question_index: handout.question_index - 1 };
        }
        return handout;
      }),
    }));
  }

  function updateHandout(
    handoutIndex: number,
    patch: Partial<ParseDraftHandout>,
  ) {
    setDraft((prev) => ({
      ...prev,
      handouts: prev.handouts.map((handout, index) =>
        index === handoutIndex ? { ...handout, ...patch } : handout,
      ),
    }));
  }

  function addHandout() {
    setDraft((prev) => ({
      ...prev,
      handouts: [
        ...prev.handouts,
        {
          title: "",
          content: "",
          topic_index: null,
          question_index: null,
        },
      ],
    }));
  }

  function removeHandout(handoutIndex: number) {
    setDraft((prev) => ({
      ...prev,
      handouts: prev.handouts.filter((_, index) => index !== handoutIndex),
    }));
  }

  async function handlePublish() {
    if (publishing) return;
    setError("");
    setNotice("");
    setSummary("");

    const cleaned = cleanDraftForSubmit(draft);
    if (!cleaned.year || !cleaned.quarter) {
      setError("请填写发布年份并选择季度");
      return;
    }
    const validated = parseDraftSchema.safeParse(cleaned);
    if (!validated.success) {
      setError(`发布内容校验失败：${formatDraftErrors(validated.error)}`);
      return;
    }
    if (!validated.data.topics.some((topic) => topic.questions.length > 0)) {
      setError("至少需要保留 1 道题目才能发布到题库");
      return;
    }
    if (
      !window.confirm(
        `确认将「${material.title}」发布到 ${getMaterialPartLabel(
          material.part,
        )} 题库？\n发布后会按 ${validated.data.year} ${getQuarterShortLabel(
          validated.data.quarter ?? 1,
        )} 写入主题、题目、语料和讲义；同名主题与重复题目/语料自动去重。`,
      )
    ) {
      return;
    }

    setPublishing(true);
    try {
      const res = await apiFetch(`/api/materials/${material.id}/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draft: validated.data }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "发布失败，请稍后再试");
        return;
      }
      setParseStatus("confirmed");
      const parsedDraft = parseDraftSchema.safeParse(data.draft);
      if (parsedDraft.success) setDraft(parsedDraft.data);
      const counts = data.counts ?? {};
      setNotice("发布成功");
      setSummary(
        `本次结果：新增主题 ${counts.topics_created ?? 0} 个，更新主题季度 ${
          counts.topics_updated ?? 0
        } 个；新增题目 ${counts.questions_created ?? 0} 道（跳过重复 ${
          counts.questions_skipped ?? 0
        } 道）；新增语料 ${counts.corpus_created ?? 0} 条（跳过重复 ${
          counts.corpus_skipped ?? 0
        } 条）；新增讲义 ${counts.handouts_created ?? 0} 份（跳过重复 ${
          counts.handouts_skipped ?? 0
        } 份）。`,
      );
    } catch (err) {
      setError(errorMessage(err, "发布失败，请稍后再试"));
    } finally {
      setPublishing(false);
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2 whitespace-pre-wrap">
          {error}
        </p>
      )}
      {notice && (
        <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded px-3 py-2">
          {notice}
        </p>
      )}
      {summary && (
        <p className="text-sm text-slate-700 bg-slate-100 border border-slate-200 rounded px-3 py-2">
          {summary}
        </p>
      )}

      <section className="bg-white rounded-lg shadow p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold">原文件信息</h2>
              <span
                className={`inline-block rounded px-2 py-0.5 text-xs ${status.className}`}
              >
                {status.label}
              </span>
            </div>
            <p className="text-sm text-slate-500">
              {material.original_filename} ·{" "}
              {formatFileSize(material.file_size)} ·{" "}
              {getMaterialPartLabel(material.part)} ·{" "}
              {formatMaterialSeason(draft.year ?? material.year, draft.quarter ?? material.quarter)}{" "}
              · 上传者 {material.uploader}（
              {getMaterialOriginLabel(material.origin)}）
            </p>
            {parseError && (
              <p className="text-xs text-red-600 whitespace-pre-wrap">
                上次解析失败原因：{parseError}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void openMaterialFile(material.id)}
              className="rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100"
            >
              查看原文件
            </button>
            <button
              type="button"
              onClick={handleParse}
              disabled={parsing || parseStatus === "parsing"}
              className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {parsing || parseStatus === "parsing"
                ? "AI 正在解析…（可能需要 30–120 秒）"
                : parseStatus === "pending" || parseStatus === "failed"
                  ? "开始 AI 解析"
                  : "重新解析"}
            </button>
          </div>
        </div>
        <p className="text-xs text-slate-500">
          支持 .docx、文字型 .pdf、.txt、.md；扫描件 PDF 暂不支持 OCR。AI 在服务端调用，未配置或调用失败时会显示具体原因，不会影响原文件。
          {parseStatus === "confirmed" &&
            " 该文件已发布，重新解析会更新拆分件草稿，发布后的题库数据不会自动删除。"}
        </p>
      </section>

      {children.length > 0 && (
        <section className="bg-white rounded-lg shadow p-5 space-y-3">
          <h2 className="text-lg font-semibold">拆分件（AI 生成）</h2>
          <ul className="space-y-2 text-sm">
            {children.map((child) => (
              <li
                key={child.id}
                className="flex flex-wrap items-center justify-between gap-2 border rounded px-3 py-2 bg-slate-50"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-block rounded bg-purple-100 px-2 py-0.5 text-xs text-purple-700">
                    {child.content_type ?? "拆分件"}
                  </span>
                  <span>{child.title}</span>
                  <span className="text-xs text-slate-400">
                    {child.original_filename} · {formatFileSize(child.file_size)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void openMaterialFile(child.id)}
                  className="text-blue-600 hover:underline text-xs"
                >
                  查看 JSON
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {editable && (
        <section className="bg-white rounded-lg shadow p-5 space-y-5">
          <div>
            <h2 className="text-lg font-semibold">预览与编辑</h2>
            <p className="text-sm text-slate-500">
              请核对 AI 提取的主题、题目、语料和讲义，可直接修改后再发布。发布时会写入
              topics / questions / corpus_items / handouts；同名主题匹配后更新季度，题目/语料/讲义重复项自动跳过，不删除历史数据。
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <div className="text-xs text-slate-500 mb-1">题型</div>
              <div className="border rounded px-3 py-1.5 text-sm bg-slate-100">
                {getMaterialPartLabel(material.part)}
              </div>
            </div>
            <div>
              <label
                htmlFor="publishYear"
                className="block text-xs text-slate-500 mb-1"
              >
                发布年份
              </label>
              <input
                id="publishYear"
                type="number"
                min={2000}
                max={2100}
                value={draft.year ?? ""}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    year: e.target.value === "" ? null : Number(e.target.value),
                  }))
                }
                className="w-full border rounded px-3 py-1.5 text-sm bg-white"
              />
            </div>
            <div>
              <label
                htmlFor="publishQuarter"
                className="block text-xs text-slate-500 mb-1"
              >
                发布季度
              </label>
              <select
                id="publishQuarter"
                value={draft.quarter ?? ""}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    quarter:
                      e.target.value === ""
                        ? null
                        : (Number(e.target.value) as 1 | 2 | 3),
                  }))
                }
                className="w-full border rounded px-3 py-1.5 text-sm bg-white"
              >
                <option value="">请选择季度</option>
                {MATERIAL_QUARTERS.map((quarterOption) => (
                  <option key={quarterOption.value} value={quarterOption.value}>
                    {quarterOption.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="publishRegion"
                className="block text-xs text-slate-500 mb-1"
              >
                地区
              </label>
              <select
                id="publishRegion"
                value={draft.region}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    region: e.target.value as ParseDraft["region"],
                  }))
                }
                className="w-full border rounded px-3 py-1.5 text-sm bg-white"
              >
                {DRAFT_REGIONS.map((regionOption) => (
                  <option key={regionOption.value} value={regionOption.value}>
                    {regionOption.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">
                主题与题目（{draft.topics.length} 个主题）
              </h3>
              <button
                type="button"
                onClick={addTopic}
                className="rounded border border-blue-300 px-3 py-1 text-sm text-blue-700 hover:bg-blue-50"
              >
                添加主题
              </button>
            </div>

            {draft.topics.length === 0 && (
              <p className="text-sm text-slate-400 border border-dashed rounded p-4 text-center">
                暂无主题，请点击“添加主题”手动补充。
              </p>
            )}

            {draft.topics.map((topic, topicIndex) => (
              <div
                key={topicIndex}
                className="border rounded-lg p-4 space-y-3 bg-slate-50/60"
              >
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex-1 min-w-[220px]">
                    <label
                      htmlFor={`topic-title-${topicIndex}`}
                      className="block text-xs text-slate-500 mb-1"
                    >
                      主题 {topicIndex + 1} 标题
                    </label>
                    <input
                      id={`topic-title-${topicIndex}`}
                      value={topic.title}
                      onChange={(e) =>
                        updateTopic(topicIndex, (current) => ({
                          ...current,
                          title: e.target.value,
                        }))
                      }
                      placeholder="例如：Describe a person you admire"
                      className="w-full border rounded px-3 py-1.5 text-sm bg-white"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => removeTopic(topicIndex)}
                    className="text-xs text-red-600 hover:underline pb-2"
                  >
                    删除主题
                  </button>
                </div>

                <div className="space-y-3">
                  {topic.questions.map((question, questionIndex) => (
                    <div
                      key={questionIndex}
                      className="border rounded p-3 bg-white space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-slate-500">
                          题目 {topicIndex + 1}.{questionIndex + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            removeQuestion(topicIndex, questionIndex)
                          }
                          className="text-xs text-red-600 hover:underline"
                        >
                          删除题目
                        </button>
                      </div>
                      <div>
                        <label
                          htmlFor={`question-text-${topicIndex}-${questionIndex}`}
                          className="block text-xs text-slate-500 mb-1"
                        >
                          题目内容
                        </label>
                        <textarea
                          id={`question-text-${topicIndex}-${questionIndex}`}
                          value={question.text}
                          onChange={(e) =>
                            updateQuestion(
                              topicIndex,
                              questionIndex,
                              (current) => ({
                                ...current,
                                text: e.target.value,
                              }),
                            )
                          }
                          rows={2}
                          className="w-full border rounded px-3 py-1.5 text-sm bg-white"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`question-corpus-${topicIndex}-${questionIndex}`}
                          className="block text-xs text-slate-500 mb-1"
                        >
                          语料 / 参考答案（每行一条，可留空）
                        </label>
                        <textarea
                          id={`question-corpus-${topicIndex}-${questionIndex}`}
                          value={question.corpus.join("\n")}
                          onChange={(e) =>
                            updateQuestion(
                              topicIndex,
                              questionIndex,
                              (current) => ({
                                ...current,
                                corpus: e.target.value.split("\n"),
                              }),
                            )
                          }
                          rows={3}
                          className="w-full border rounded px-3 py-1.5 text-sm bg-white"
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => addQuestion(topicIndex)}
                  className="rounded border border-slate-300 px-3 py-1 text-sm hover:bg-slate-100"
                >
                  添加题目
                </button>
              </div>
            ))}
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">
                讲义（{draft.handouts.length} 份）
              </h3>
              <button
                type="button"
                onClick={addHandout}
                className="rounded border border-blue-300 px-3 py-1 text-sm text-blue-700 hover:bg-blue-50"
              >
                添加讲义
              </button>
            </div>

            {draft.handouts.length === 0 && (
              <p className="text-sm text-slate-400 border border-dashed rounded p-4 text-center">
                暂无讲义。
              </p>
            )}

            {draft.handouts.map((handout, handoutIndex) => {
              const topicValue =
                handout.topic_index !== null &&
                draft.topics[handout.topic_index]
                  ? String(handout.topic_index)
                  : "";
              const selectedTopicQuestions =
                handout.topic_index !== null
                  ? draft.topics[handout.topic_index]?.questions ?? []
                  : [];
              const questionValue =
                handout.question_index !== null &&
                selectedTopicQuestions[handout.question_index]
                  ? String(handout.question_index)
                  : "";

              return (
                <div
                  key={handoutIndex}
                  className="border rounded-lg p-4 space-y-3 bg-slate-50/60"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-500">
                      讲义 {handoutIndex + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeHandout(handoutIndex)}
                      className="text-xs text-red-600 hover:underline"
                    >
                      删除讲义
                    </button>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <div>
                      <label
                        htmlFor={`handout-title-${handoutIndex}`}
                        className="block text-xs text-slate-500 mb-1"
                      >
                        讲义标题
                      </label>
                      <input
                        id={`handout-title-${handoutIndex}`}
                        value={handout.title}
                        onChange={(e) =>
                          updateHandout(handoutIndex, {
                            title: e.target.value,
                          })
                        }
                        className="w-full border rounded px-3 py-1.5 text-sm bg-white"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label
                          htmlFor={`handout-topic-${handoutIndex}`}
                          className="block text-xs text-slate-500 mb-1"
                        >
                          关联主题
                        </label>
                        <select
                          id={`handout-topic-${handoutIndex}`}
                          value={topicValue}
                          onChange={(e) =>
                            updateHandout(handoutIndex, {
                              topic_index:
                                e.target.value === ""
                                  ? null
                                  : Number(e.target.value),
                              question_index: null,
                            })
                          }
                          className="w-full border rounded px-2 py-1.5 text-sm bg-white"
                        >
                          <option value="">不关联</option>
                          {draft.topics.map((topicItem, index) => (
                            <option key={index} value={index}>
                              {index + 1}. {topicItem.title || "未命名主题"}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor={`handout-question-${handoutIndex}`}
                          className="block text-xs text-slate-500 mb-1"
                        >
                          关联题目
                        </label>
                        <select
                          id={`handout-question-${handoutIndex}`}
                          value={questionValue}
                          disabled={topicValue === ""}
                          onChange={(e) =>
                            updateHandout(handoutIndex, {
                              question_index:
                                e.target.value === ""
                                  ? null
                                  : Number(e.target.value),
                            })
                          }
                          className="w-full border rounded px-2 py-1.5 text-sm bg-white disabled:bg-slate-100"
                        >
                          <option value="">不关联</option>
                          {selectedTopicQuestions.map(
                            (questionItem, index) => (
                              <option key={index} value={index}>
                                {index + 1}.{" "}
                                {(questionItem.text || "未命名题目").slice(
                                  0,
                                  24,
                                )}
                              </option>
                            ),
                          )}
                        </select>
                      </div>
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor={`handout-content-${handoutIndex}`}
                      className="block text-xs text-slate-500 mb-1"
                    >
                      讲义正文
                    </label>
                    <textarea
                      id={`handout-content-${handoutIndex}`}
                      value={handout.content}
                      onChange={(e) =>
                        updateHandout(handoutIndex, {
                          content: e.target.value,
                        })
                      }
                      rows={4}
                      className="w-full border rounded px-3 py-1.5 text-sm bg-white"
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t">
            <button
              type="button"
              onClick={handlePublish}
              disabled={publishing}
              className="rounded bg-green-600 px-4 py-2 text-sm text-white hover:bg-green-700 disabled:opacity-60"
            >
              {publishing
                ? "正在发布…"
                : parseStatus === "confirmed"
                  ? "确认重新发布（去重追加）"
                  : "确认发布到题库"}
            </button>
            <span className="text-xs text-slate-500">
              确认前不会写入学生题库；发布后可在{" "}
              <Link href="/teacher/materials" className="text-blue-600 hover:underline">
                材料池
              </Link>{" "}
              查看状态。
            </span>
          </div>
        </section>
      )}
    </div>
  );
}
