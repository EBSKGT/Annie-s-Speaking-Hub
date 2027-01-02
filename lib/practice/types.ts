export type PracticePart = 1 | 2 | 3;

export type Season = {
  year: number;
  /** 一年三季：1=1–4月，2=5–8月，3=9–12月 */
  quarter: 1 | 2 | 3;
};

/** 目标分数：0–9，步长 0.5 */
export const TARGET_SCORES = [
  0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9,
] as const;

export type TargetScore = (typeof TARGET_SCORES)[number];

export const DEFAULT_TARGET_SCORE: TargetScore = 6.5;

export function isValidTargetScore(value: unknown): value is TargetScore {
  return (
    typeof value === "number" &&
    (TARGET_SCORES as readonly number[]).includes(value)
  );
}

export type PracticeQuestion = {
  id: string;
  text: string;
};

export type PracticeTopic = {
  id: string;
  title: string;
  part: PracticePart;
  year: number;
  quarter: number;
  questions: PracticeQuestion[];
};

export type PracticeTopicGroupKey = "current" | "previous";

export type PracticeTopicGroup = {
  key: PracticeTopicGroupKey;
  label: string;
  topics: PracticeTopic[];
};

export type PracticeTopicsResponse = {
  /** P2+P3 合并练习按 2 返回，题目本身带有各自 part（2 或 3） */
  part: 1 | 2 | 3;
  current_season: Season;
  previous_season: Season;
  groups: PracticeTopicGroup[];
};

export type PracticeQueueItem = {
  questionId: string;
  questionText: string;
  topicId: string;
  topicTitle: string;
};

export type PracticeSessionStatus = "in_progress" | "completed" | "abandoned";

export type PracticeAnswerStatus =
  | "pending"
  | "recorded"
  | "transcribed"
  | "scored"
  | "skipped";

export type PracticeScoringStatus = "pending" | "processing" | "done" | "failed";

/** 四项评分；pronunciation 待接入音频评测前固定为 null，不伪造分数 */
export type SpeakingCriteria = {
  fluency_coherence: number | null;
  lexical_resource: number | null;
  grammatical_range_accuracy: number | null;
  pronunciation: number | null;
};

export type SpeakingScore = {
  criteria: SpeakingCriteria;
  overall: number | null;
  /** overall 仅由三项文本可评维度推导，不含发音 */
  overall_excludes_pronunciation?: boolean;
  strengths: string[];
  weaknesses: string[];
  improved_version: string | null;
  target_score?: number;
};

export type PracticeAnswerDetail = {
  id: string;
  session_id: string;
  question_id: string | null;
  position: number;
  prompt_snapshot: string;
  topic_title: string;
  status: PracticeAnswerStatus;
  audio_path: string | null;
  audio_url: string | null;
  audio_mime: string | null;
  audio_duration_ms: number | null;
  audio_size_bytes: number | null;
  transcript_raw: string | null;
  transcript_final: string | null;
  transcript_confirmed: boolean;
  scoring_status: PracticeScoringStatus;
  scoring_error: string | null;
  score: SpeakingScore | null;
  overall_band: number | null;
  target_score: number | null;
  updated_at: string;
};

export type PracticeSessionInfo = {
  id: string;
  status: PracticeSessionStatus;
  part: 1 | 2 | 3;
  mode: "free" | "assignment";
  assignment_id: string | null;
  assignment_title: string | null;
  assignment_direction: string | null;
  target_score: TargetScore;
  total_questions: number;
  current_index: number;
  selected_question_ids: string[];
  started_at: string;
  last_activity_at: string;
  completed_at: string | null;
};

export type PracticeHistoryItem = {
  id: string;
  mode: "free" | "assignment";
  assignment_id: string | null;
  assignment_title: string | null;
  direction: string | null;
  target_score: number;
  total_questions: number;
  started_at: string;
  completed_at: string | null;
  answered_count: number;
  scored_count: number;
  average_band: number | null;
  topic_titles: string[];
};

export type PracticeSessionDetail = {
  session: PracticeSessionInfo;
  answers: PracticeAnswerDetail[];
};

export type PracticeDraftSummary = {
  id: string;
  total_questions: number;
  current_index: number;
  answered_count: number;
  target_score: number;
  last_activity_at: string;
};

export type RecordingState = "idle" | "recording" | "processing" | "done";
