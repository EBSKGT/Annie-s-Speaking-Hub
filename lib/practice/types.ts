export type PracticePart = 1 | 2 | 3;

export type Season = {
  year: number;
  /** 一年三季：1=1–4月，2=5–8月，3=9–12月 */
  quarter: 1 | 2 | 3;
};

export type TargetScore = 6 | 6.5 | 7 | 8 | 9;

export const TARGET_SCORES: TargetScore[] = [6, 6.5, 7, 8, 9];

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
