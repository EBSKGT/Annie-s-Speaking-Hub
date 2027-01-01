import type {
  MaterialContentType,
  MaterialOrigin,
  MaterialPart,
} from "./material-rules.ts";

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
  year: number;
  quarter: number;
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

export type MaterialDetail = MaterialRow & {
  storage_bucket: string;
  storage_path: string;
  parsed_data: unknown;
  parsed_at: string | null;
  parsed_by: number | null;
  confirmed_at: string | null;
  confirmed_by: number | null;
};
