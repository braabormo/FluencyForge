export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export function base64ToBlob(base64: string, mimeType = 'audio/wav'): Blob {
  const bin = atob(base64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export function pickSupportedAudioMime(): string {
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

export class VoiceRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: BlobPart[] = [];
  private mimeType = 'audio/webm';

  async start(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('المتصفح لا يدعم تسجيل الميكروفون أو الصفحة ليست على HTTPS/localhost.');
    }
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    const preferred = pickSupportedAudioMime();
    this.mediaRecorder = preferred
      ? new MediaRecorder(this.stream, { mimeType: preferred })
      : new MediaRecorder(this.stream);
    this.mimeType = this.mediaRecorder.mimeType || preferred || 'audio/webm';
    this.chunks = [];

    this.mediaRecorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };
    this.mediaRecorder.start(250);
  }

  stop(): Promise<{ blob: Blob; mimeType: string }> {
    return new Promise((resolve, reject) => {
      if (!this.mediaRecorder) {
        reject(new Error('لا يوجد تسجيل نشط'));
        return;
      }
      const recorder = this.mediaRecorder;
      recorder.onstop = () => {
        const cleanMime = this.mimeType.split(';')[0] || 'audio/webm';
        const blob = new Blob(this.chunks, { type: cleanMime });
        this.cleanup();
        resolve({ blob, mimeType: cleanMime });
      };
      recorder.onerror = (e) => {
        this.cleanup();
        reject(e);
      };
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        const cleanMime = this.mimeType.split(';')[0] || 'audio/webm';
        const blob = new Blob(this.chunks, { type: cleanMime });
        this.cleanup();
        resolve({ blob, mimeType: cleanMime });
      }
    });
  }

  cancel(): void {
    try {
      if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
        this.mediaRecorder.stop();
      }
    } catch {
      // ignore
    }
    this.cleanup();
  }

  private cleanup(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.mediaRecorder = null;
    this.chunks = [];
  }
}

let activeAudioEl: HTMLAudioElement | null = null;
let activeAudioUrl: string | null = null;

export function stopActivePlayback(): void {
  if (activeAudioEl) {
    activeAudioEl.pause();
    activeAudioEl = null;
  }
  if (activeAudioUrl) {
    URL.revokeObjectURL(activeAudioUrl);
    activeAudioUrl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function playAudioBlob(
  blob: Blob,
  playbackRate = 1.0,
  onEnded?: () => void
): HTMLAudioElement {
  stopActivePlayback();
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  audio.playbackRate = playbackRate;
  (audio as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;
  activeAudioEl = audio;
  activeAudioUrl = url;
  audio.onended = () => {
    onEnded?.();
  };
  audio.play().catch(() => {
    onEnded?.();
  });
  return audio;
}

export function speakBrowserTTS(
  text: string,
  langCode = 'en-US',
  rate = 1.0,
  onEnd?: () => void
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onEnd?.();
    return false;
  }
  stopActivePlayback();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = langCode;
  utter.rate = rate;
  const voices = window.speechSynthesis.getVoices();
  const matched = voices.find((v) => v.lang.toLowerCase().startsWith(langCode.toLowerCase().slice(0, 2)));
  if (matched) utter.voice = matched;
  utter.onend = () => onEnd?.();
  utter.onerror = () => onEnd?.();
  window.speechSynthesis.speak(utter);
  return true;
}

/**
 * Slices a segment from a local audio/mp4 file directly in the browser (no server upload!)
 * and encodes the short 2-12s clip as a clean 16-bit PCM WAV Blob.
 */
export async function sliceLocalMediaToWav(
  file: File,
  startMs: number,
  endMs: number
): Promise<Blob | null> {
  try {
    const arrayBuffer = await file.arrayBuffer();
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));

    const padStartSec = Math.max(0, (startMs - 150) / 1000);
    const padEndSec = Math.min(decoded.duration, (endMs + 250) / 1000);
    if (padEndSec <= padStartSec) {
      await ctx.close();
      return null;
    }

    const sampleRate = decoded.sampleRate;
    const startSample = Math.floor(padStartSec * sampleRate);
    const endSample = Math.min(decoded.length, Math.floor(padEndSec * sampleRate));
    const frameCount = endSample - startSample;

    // Downmix to mono for ultra-lightweight caching & Drive sync
    const mono = new Float32Array(frameCount);
    const numCh = decoded.numberOfChannels;
    for (let ch = 0; ch < numCh; ch++) {
      const chData = decoded.getChannelData(ch);
      for (let i = 0; i < frameCount; i++) {
        mono[i] += chData[startSample + i] / numCh;
      }
    }

    const wavBlob = encodeMonoWav(mono, sampleRate);
    await ctx.close();
    return wavBlob;
  } catch {
    return null;
  }
}

function encodeMonoWav(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}
