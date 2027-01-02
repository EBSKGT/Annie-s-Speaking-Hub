export type SttConfig = {
  provider: string;
  apiKey: string;
  resourceId: string;
  endpoint: string;
  language: string;
};

export class SttConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SttConfigError";
  }
}

export class SttRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SttRequestError";
  }
}

const DEFAULT_VOLC_RESOURCE_ID = "volc.seedasr.sauc.duration";
const DEFAULT_VOLC_ENDPOINT =
  "wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_nostream";
const DEFAULT_LANGUAGE = "en-US";

export function getSttMissingEnv(): string[] {
  const missing: string[] = [];
  if (!Deno.env.get("VOLCENGINE_API_KEY")?.trim()) {
    missing.push("VOLCENGINE_API_KEY");
  }
  return missing;
}

/** 读取服务端火山引擎语音识别配置；未配置时返回可直接展示的错误文案 */
export function getSttConfigStatus(): {
  config: SttConfig | null;
  error: string | null;
} {
  const apiKey = Deno.env.get("VOLCENGINE_API_KEY")?.trim() ?? "";
  if (!apiKey) {
    return {
      config: null,
      error:
        "火山引擎语音识别未配置：缺少 VOLCENGINE_API_KEY。请在 Supabase Edge Functions Secrets 中配置后重试。",
    };
  }
  return {
    config: {
      provider: "volcengine-bigasr",
      apiKey,
      resourceId:
        Deno.env.get("VOLCENGINE_ASR_RESOURCE_ID")?.trim() ||
        DEFAULT_VOLC_RESOURCE_ID,
      endpoint:
        Deno.env.get("VOLCENGINE_ASR_ENDPOINT")?.trim() ||
        DEFAULT_VOLC_ENDPOINT,
      language:
        Deno.env.get("VOLCENGINE_ASR_LANGUAGE")?.trim() || DEFAULT_LANGUAGE,
    },
    error: null,
  };
}

type VolcAudioConfig = {
  format: "wav" | "ogg" | "mp3" | "pcm";
  codec?: "opus" | "raw";
  rate: number;
  bits: number;
  channel: number;
};

function normalizeMime(mime: string): string {
  return mime.split(";")[0].trim().toLowerCase();
}

function asciiAt(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function detectAudioConfig(bytes: Uint8Array, mime: string): VolcAudioConfig {
  const baseMime = normalizeMime(mime);
  const isWav =
    baseMime === "audio/wav" ||
    baseMime === "audio/x-wav" ||
    baseMime === "audio/wave" ||
    asciiAt(bytes, 0, "RIFF");

  if (isWav) {
    if (bytes.length < 44 || !asciiAt(bytes, 0, "RIFF") || !asciiAt(bytes, 8, "WAVE")) {
      throw new SttRequestError(
        "录音 WAV 文件格式不完整，请重新录音后再试",
      );
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const audioFormat = view.getUint16(20, true);
    const channels = view.getUint16(22, true);
    const sampleRate = view.getUint32(24, true);
    const bits = view.getUint16(34, true);
    if (audioFormat !== 1 || bits !== 16) {
      throw new SttRequestError(
        `录音编码不受支持（format=${audioFormat}，bits=${bits}），请重新录音后再试`,
      );
    }
    if (sampleRate !== 16000 || channels !== 1) {
      throw new SttRequestError(
        `录音参数不受支持（采样率 ${sampleRate}Hz，声道 ${channels}），火山引擎一句话识别需要 16000Hz 单声道；请重新录音后再试`,
      );
    }
    return { format: "wav", codec: "raw", rate: 16000, bits: 16, channel: 1 };
  }

  if (
    baseMime === "audio/ogg" ||
    baseMime === "audio/opus" ||
    asciiAt(bytes, 0, "OggS")
  ) {
    return { format: "ogg", codec: "opus", rate: 16000, bits: 16, channel: 1 };
  }

  if (
    baseMime === "audio/mpeg" ||
    baseMime === "audio/mp3" ||
    asciiAt(bytes, 0, "ID3")
  ) {
    return { format: "mp3", codec: "raw", rate: 16000, bits: 16, channel: 1 };
  }

  if (baseMime === "audio/pcm" || baseMime === "audio/raw") {
    return { format: "pcm", codec: "raw", rate: 16000, bits: 16, channel: 1 };
  }

  throw new SttRequestError(
    `火山引擎一句话识别不支持当前录音格式（${baseMime || "未知"}），仅支持 wav/pcm/ogg/mp3。请重新录音（浏览器会自动转为 16kHz WAV）后再试`,
  );
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function buildFullClientRequest(payloadObj: unknown): Uint8Array {
  const payload = encoder.encode(JSON.stringify(payloadObj));
  const frame = new Uint8Array(8 + payload.length);
  frame[0] = 0x11; // protocol version=1, header size=1(4 bytes)
  frame[1] = 0x10; // message type=full client request(1), flags=0
  frame[2] = 0x10; // serialization=JSON(1), compression=none(0)
  frame[3] = 0x00;
  new DataView(frame.buffer).setUint32(4, payload.length, false);
  frame.set(payload, 8);
  return frame;
}

function buildAudioRequest(chunk: Uint8Array, isLast: boolean): Uint8Array {
  const frame = new Uint8Array(8 + chunk.length);
  frame[0] = 0x11;
  frame[1] = isLast ? 0x22 : 0x20; // audio only(2), flags=2(last)/0
  frame[2] = 0x00; // raw bytes, no compression
  frame[3] = 0x00;
  new DataView(frame.buffer).setUint32(4, chunk.length, false);
  frame.set(chunk, 8);
  return frame;
}

async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new DecompressionStream("gzip");
  const writer = stream.writable.getWriter();
  await writer.write(bytes);
  await writer.close();
  const buffer = await new Response(stream.readable).arrayBuffer();
  return new Uint8Array(buffer);
}

type VolcServerFrame = {
  msgType: number;
  flags: number;
  serialization: number;
  compression: number;
  errorCode?: number;
  payload: Uint8Array;
};

function parseServerFrame(buffer: ArrayBuffer): VolcServerFrame {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 4) {
    throw new SttRequestError("火山引擎返回了无法解析的空数据帧");
  }
  const headerSize = (bytes[0] & 0x0f) * 4;
  if (headerSize < 4 || bytes.length < headerSize) {
    throw new SttRequestError("火山引擎返回的数据帧头格式不正确");
  }
  const msgType = (bytes[1] >> 4) & 0x0f;
  const flags = bytes[1] & 0x0f;
  const serialization = (bytes[2] >> 4) & 0x0f;
  const compression = bytes[2] & 0x0f;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = headerSize;
  let errorCode: number | undefined;

  if (msgType === 15) {
    if (bytes.length < offset + 8) {
      throw new SttRequestError("火山引擎返回了不完整的错误帧");
    }
    errorCode = view.getUint32(offset, false);
    offset += 4;
  } else if (flags === 0x01 || flags === 0x03) {
    // 带 sequence number 的响应帧
    if (bytes.length < offset + 4) {
      throw new SttRequestError("火山引擎返回的数据帧缺少 sequence");
    }
    offset += 4;
  }

  if (bytes.length < offset + 4) {
    throw new SttRequestError("火山引擎返回的数据帧缺少 payload 长度");
  }
  const payloadSize = view.getUint32(offset, false);
  offset += 4;
  if (offset + payloadSize > bytes.length) {
    throw new SttRequestError("火山引擎返回的数据帧长度异常");
  }
  return {
    msgType,
    flags,
    serialization,
    compression,
    errorCode,
    payload: bytes.slice(offset, offset + payloadSize),
  };
}

async function decodeFramePayload(
  frame: VolcServerFrame,
): Promise<unknown> {
  let bytes = frame.payload;
  if (frame.compression === 1) {
    bytes = await gunzip(bytes);
  }
  const text = decoder.decode(bytes).trim();
  if (!text) return null;
  if (frame.serialization === 1) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return text;
}

function extractTranscript(payload: unknown): string {
  if (!payload || typeof payload !== "object") {
    return typeof payload === "string" ? payload.trim() : "";
  }
  const root = payload as Record<string, unknown>;
  const result = root.result as Record<string, unknown> | unknown[] | undefined;
  if (result && !Array.isArray(result)) {
    if (typeof result.text === "string" && result.text.trim()) {
      return result.text.trim();
    }
    const utterances = result.utterances;
    if (Array.isArray(utterances)) {
      const joined = utterances
        .map((item) =>
          typeof (item as { text?: unknown })?.text === "string"
            ? ((item as { text: string }).text.trim())
            : "",
        )
        .filter(Boolean)
        .join(" ");
      if (joined) return joined;
    }
  }
  if (Array.isArray(result)) {
    const joined = result
      .map((item) =>
        typeof (item as { text?: unknown })?.text === "string"
          ? ((item as { text: string }).text.trim())
          : "",
      )
      .filter(Boolean)
      .join(" ");
    if (joined) return joined;
  }
  if (typeof root.text === "string" && root.text.trim()) {
    return root.text.trim();
  }
  return "";
}

function errorHintForCode(code: number | undefined): string {
  switch (code) {
    case 45000001:
      return "请求参数无效，请检查音频格式与音频参数";
    case 45000002:
      return "音频数据为空或过短";
    case 45000151:
      return "音频格式不受支持，请重新录音生成 WAV 后再试";
    case 45000010:
      return "服务未开通或资源 ID 无权限，请检查火山引擎控制台已开通流式语音识别 2.0 且资源 ID 匹配";
    default:
      return "";
  }
}

function volcCloseHint(code: number, reason: string): string {
  const base = `无法连接火山引擎语音识别（WebSocket 握手失败${
    code ? `，code ${code}` : ""
  }${reason ? `，${reason}` : ""}）`;
  return `${base}。请检查 VOLCENGINE_API_KEY 是否正确、已开通对应语音识别服务，以及资源 ID 是否有权限`;
}

async function transcribeWithVolcengine(
  input: { data: ArrayBuffer; mime: string; userId?: number },
  config: SttConfig,
): Promise<string> {
  const bytes = new Uint8Array(input.data);
  const audioConfig = detectAudioConfig(bytes, input.mime);
  const requestId = crypto.randomUUID();
  const connectId = crypto.randomUUID();
  const headers = new Headers({
    "X-Api-Key": config.apiKey,
    "X-Api-Resource-Id": config.resourceId,
    "X-Api-Request-Id": requestId,
    "X-Api-Sequence": "-1",
    "X-Api-Connect-Id": connectId,
  });

  const clientConfig = {
    user: {
      uid: input.userId ? `user-${input.userId}` : "ielts-speaking-hub",
    },
    audio: {
      format: audioConfig.format,
      codec: audioConfig.codec ?? "raw",
      rate: audioConfig.rate,
      bits: audioConfig.bits,
      channel: audioConfig.channel,
      language: config.language,
    },
    request: {
      model_name: "bigmodel",
      enable_itn: true,
      enable_punc: true,
      enable_ddc: false,
      result_type: "full",
    },
  };

  const audioDurationMs = Math.max(
    1000,
    Math.round((bytes.length / 32000) * 1000),
  );
  const timeoutMs = Math.min(150000, Math.max(30000, audioDurationMs + 45000));

  type WebSocketCtor = new (
    url: string,
    options?: { headers?: Headers },
  ) => WebSocket;
  const WebSocketClient = WebSocket as unknown as WebSocketCtor;

  return await new Promise<string>((resolve, reject) => {
    let settled = false;
    let latestText = "";
    let ws: WebSocket;
    let sendLoopStarted = false;

    const finish = (err: unknown, text?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        // ignore
      }
      if (err) reject(err);
      else resolve(text ?? "");
    };

    const timer = setTimeout(() => {
      finish(
        new SttRequestError(
          `火山引擎语音识别超时（超过 ${Math.round(timeoutMs / 1000)} 秒），请检查网络或缩短录音后重试`,
        ),
      );
    }, timeoutMs);

    try {
      ws = new WebSocketClient(config.endpoint, { headers });
    } catch (err) {
      clearTimeout(timer);
      reject(
        new SttRequestError(
          `创建火山引擎语音识别连接失败：${
            err instanceof Error ? err.message : "当前运行时可能不支持 WebSocket 自定义请求头"
          }`,
        ),
      );
      return;
    }

    ws.binaryType = "arraybuffer";

    ws.onopen = async () => {
      if (settled) return;
      try {
        ws.send(buildFullClientRequest(clientConfig));
        if (sendLoopStarted) return;
        sendLoopStarted = true;

        const CHUNK_BYTES = 6400; // ~200ms of 16kHz 16bit mono PCM
        const PACKET_DELAY_MS = 60;
        for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) {
          if (settled || ws.readyState !== 1) return;
          const end = Math.min(bytes.length, offset + CHUNK_BYTES);
          const isLast = end >= bytes.length;
          ws.send(buildAudioRequest(bytes.slice(offset, end), isLast));
          if (!isLast) {
            await new Promise((r) => setTimeout(r, PACKET_DELAY_MS));
          }
        }
      } catch (err) {
        finish(
          new SttRequestError(
            `向火山引擎发送音频失败：${
              err instanceof Error ? err.message : "未知错误"
            }`,
          ),
        );
      }
    };

    ws.onmessage = async (event: MessageEvent) => {
      if (settled) return;
      try {
        let buffer: ArrayBuffer;
        if (event.data instanceof ArrayBuffer) {
          buffer = event.data;
        } else if (event.data instanceof Blob) {
          buffer = await event.data.arrayBuffer();
        } else if (ArrayBuffer.isView(event.data)) {
          const view = event.data as ArrayBufferView;
          buffer = view.buffer.slice(
            view.byteOffset,
            view.byteOffset + view.byteLength,
          ) as ArrayBuffer;
        } else if (typeof event.data === "string") {
          // 极少数代理可能返回文本帧
          const parsed = JSON.parse(event.data);
          const text = extractTranscript(parsed);
          if (text) latestText = text;
          return;
        } else {
          throw new SttRequestError("火山引擎返回了未知类型的数据帧");
        }

        const frame = parseServerFrame(buffer);
        if (frame.msgType === 15) {
          const decoded = await decodeFramePayload(frame).catch(() => null);
          const detail =
            typeof decoded === "string"
              ? decoded
              : JSON.stringify(decoded ?? {});
          const hint = errorHintForCode(frame.errorCode);
          finish(
            new SttRequestError(
              `火山引擎语音识别失败（错误码 ${
                frame.errorCode ?? "未知"
              }${hint ? `，${hint}` : ""}）：${detail.slice(0, 300)}`,
            ),
          );
          return;
        }
        if (frame.msgType !== 9) return;

        const payload = await decodeFramePayload(frame);
        const text = extractTranscript(payload);
        if (text) latestText = text;
        const isLast =
          (frame.flags & 0x02) === 0x02 ||
          (payload &&
            typeof payload === "object" &&
            (payload as { is_last_package?: unknown }).is_last_package === true);
        if (isLast) {
          const finalText = text || latestText;
          if (!finalText.trim()) {
            finish(
              new SttRequestError(
                "火山引擎未识别到有效语音内容，请靠近麦克风用英语重新录音后再试",
              ),
            );
            return;
          }
          finish(null, finalText.trim());
        }
      } catch (err) {
        finish(
          err instanceof SttRequestError
            ? err
            : new SttRequestError(
                `解析火山引擎返回结果失败：${
                  err instanceof Error ? err.message : "未知错误"
                }`,
              ),
        );
      }
    };

    ws.onerror = () => {
      finish(
        new SttRequestError(
          `无法连接火山引擎语音识别（${config.endpoint}，资源 ID：${config.resourceId}）。请检查 VOLCENGINE_API_KEY 是否正确有效、已开通对应语音识别服务且网络可访问`,
        ),
      );
    };

    ws.onclose = (event: CloseEvent) => {
      if (!settled) {
        finish(
          new SttRequestError(volcCloseHint(event.code, event.reason || "")),
        );
      }
    };
  });
}

export async function transcribeAudio(input: {
  data: ArrayBuffer;
  mime: string;
  userId?: number;
}): Promise<string> {
  const { config, error } = getSttConfigStatus();
  if (!config) throw new SttConfigError(error ?? "火山引擎语音识别未配置");
  try {
    return await transcribeWithVolcengine(input, config);
  } catch (err) {
    if (err instanceof SttConfigError || err instanceof SttRequestError) {
      throw err;
    }
    throw new SttRequestError(
      `调用火山引擎语音识别失败：${
        err instanceof Error ? err.message : "未知错误"
      }`,
    );
  }
}
