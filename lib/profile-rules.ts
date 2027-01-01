export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function validateEmail(value: unknown): string | null {
  const email = normalizeEmail(value);
  if (!email) return "请填写邮箱";
  if (email.length > 254 || !EMAIL_RE.test(email)) {
    return "邮箱格式不正确";
  }
  return null;
}

export function validatePassword(value: unknown): string | null {
  if (typeof value !== "string" || value.length < 6) {
    return "密码长度至少 6 位";
  }
  if (value.length > 72) {
    return "密码长度不能超过 72 位";
  }
  return null;
}

export function validateDisplayName(value: unknown): string | null {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) return "请填写昵称";
  if (name.length > 50) return "昵称不能超过 50 个字";
  if (name.includes("@")) return "昵称不能包含 @ 符号（用于区分邮箱登录）";
  return null;
}

/** 真实姓名：可选，仅个人设置中补充，注册阶段不再强制填写 */
export function validateRealName(value: unknown): string | null {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) return null;
  if (name.length > 50) return "真实姓名不能超过 50 个字";
  return null;
}

export const AVATAR_MAX_SIZE = 2 * 1024 * 1024; // 2MB

export const AVATAR_MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function validateAvatarFile(input: {
  type: string;
  size: number;
}): string | null {
  if (!input.type || !AVATAR_MIME_EXT[input.type]) {
    return "头像仅支持 JPG、PNG、WebP 图片";
  }
  if (!Number.isFinite(input.size) || input.size <= 0) {
    return "图片文件不正确";
  }
  if (input.size > AVATAR_MAX_SIZE) {
    return "头像图片不能超过 2MB";
  }
  return null;
}
