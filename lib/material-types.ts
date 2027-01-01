export type MaterialParseStatus =
  | "pending"
  | "parsing"
  | "parsed"
  | "failed"
  | "confirmed";

export type MaterialRow = {
  id: string;
  title: string;
  category: string;
  original_filename: string;
  mime_type: string | null;
  file_size: number | null;
  parse_status: MaterialParseStatus;
  parse_error: string | null;
  uploaded_by: number | null;
  uploader_name: string | null;
  created_at: string;
};
