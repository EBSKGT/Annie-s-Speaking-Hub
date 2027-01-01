import type {
  MaterialContentType,
  MaterialOrigin,
  MaterialPart,
} from "./material-rules";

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
  uploader: string;
  origin: MaterialOrigin;
  is_original: boolean;
  parent_id: string | null;
  content_type: MaterialContentType | null;
  original_filename: string;
  mime_type: string | null;
  file_size: number | null;
  parse_status: MaterialParseStatus;
  parse_error: string | null;
  split_status: MaterialSplitStatus;
  uploaded_by: number | null;
  created_at: string;
};
