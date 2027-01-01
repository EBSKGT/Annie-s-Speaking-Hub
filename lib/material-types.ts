import type { MaterialPart, MaterialSource } from "./material-rules";

export type MaterialParseStatus =
  | "pending"
  | "parsing"
  | "parsed"
  | "failed"
  | "confirmed";

export type MaterialSplitStatus =
  | "not_started"
  | "processing"
  | "done"
  | "failed";

export type MaterialRow = {
  id: string;
  title: string;
  category: string;
  part: MaterialPart;
  has_questions: boolean;
  has_corpus: boolean;
  has_handout: boolean;
  source: MaterialSource;
  original_filename: string;
  mime_type: string | null;
  file_size: number | null;
  parse_status: MaterialParseStatus;
  parse_error: string | null;
  split_status: MaterialSplitStatus;
  uploaded_by: number | null;
  uploader_name: string | null;
  created_at: string;
};
