const TARGET_SAMPLE_RATE = 16000;

function writeAscii(view: DataView, offset: number, text: string) {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/** 将浏览器录制的 webm/mp4/ogg 音频解码为 16kHz 单声道 16bit PCM WAV */
export async function convertAudioBlobToWav(
  blob: Blob,
  targetSampleRate = TARGET_SAMPLE_RATE,
): Promise<Blob> {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioContextCtor: typeof AudioContext | undefined =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioContextCtor) {
    throw new Error("当前浏览器不支持音频转换，请使用最新版 Chrome / Edge / Safari");
  }

  const ctx = new AudioContextCtor();
  let decoded: AudioBuffer;
  try {
    // decodeAudioData 会 detach 传入的 ArrayBuffer，这里传入副本
    decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
  } finally {
    await ctx.close().catch(() => {});
  }

  if (!decoded || decoded.length === 0) {
    throw new Error("未解码到有效录音数据，请重新录音");
  }

  const channels = decoded.numberOfChannels;
  const ratio = decoded.sampleRate / targetSampleRate;
  const outputLength = Math.max(1, Math.floor(decoded.length / ratio));
  const pcm = new Int16Array(outputLength);
  const channelData: Float32Array[] = [];
  for (let c = 0; c < channels; c += 1) {
    channelData.push(decoded.getChannelData(c));
  }

  for (let i = 0; i < outputLength; i += 1) {
    const pos = i * ratio;
    const idx = Math.min(decoded.length - 1, Math.floor(pos));
    const nextIdx = Math.min(decoded.length - 1, idx + 1);
    const frac = pos - idx;
    let sample = 0;
    for (let c = 0; c < channels; c += 1) {
      const data = channelData[c];
      sample += data[idx] * (1 - frac) + data[nextIdx] * frac;
    }
    sample /= channels;
    const clamped = Math.max(-1, Math.min(1, sample));
    pcm[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }

  const dataSize = pcm.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetSampleRate, true);
  view.setUint32(28, targetSampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataSize, true);
  const pcmBytes = new Uint8Array(pcm.buffer);
  new Uint8Array(buffer, 44).set(pcmBytes);

  return new Blob([buffer], { type: "audio/wav" });
}
