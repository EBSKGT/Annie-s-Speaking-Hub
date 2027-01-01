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
  part: 1;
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

export type PracticeAnswerStatus = "pending" | "recorded_placeholder" | "skipped";

export type PracticeAnswerDraft = {
  status: PracticeAnswerStatus;
  elapsedMs: number;
};

export type PracticeDraft = {
  version: 1;
  part: 1;
  savedAt: string;
  targetScore: TargetScore;
  queue: PracticeQueueItem[];
  currentIndex: number;
  answers: PracticeAnswerDraft[];
};

export type PracticeSessionItemInput = {
  question_id: string;
  status: "pending" | "skipped";
};

export type PracticeSessionSaveInput = {
  part: 1;
  target_score: TargetScore;
  items: PracticeSessionItemInput[];
};

/** 下一步接入真实评分时使用；本次仅作为占位展示类型 */
export type SpeakingCriteria = {
  fluency_coherence: number | null;
  lexical_resource: number | null;
  grammatical_range_accuracy: number | null;
  pronunciation: number | null;
};

export type SpeakingScore = {
  criteria: SpeakingCriteria;
  overall: number | null;
  strengths: string[];
  weaknesses: string[];
  improved_version: string | null;
};

export type RecordingState = "idle" | "recording" | "processing" | "done";
