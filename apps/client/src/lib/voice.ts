export type VoiceRecording = { blob: Blob; durationMs: number; waveform: number[] };

const WAVEFORM_SAMPLES = 48;
const MAX_SECONDS = 300;

export type VoiceRecorderController = {
  stop: () => void;
  cancel: () => void;
  waveform: () => number[];
};

export const startVoiceRecording = (options: {
  onTick: (ms: number) => void;
  onWaveform: (samples: number[]) => void;
  onReady: (recorder: VoiceRecorderController) => void;
  onFinish: (result: VoiceRecording | null) => void;
  onError: (error: unknown) => void;
}): void => {
  let stream: MediaStream | null = null;
  navigator.mediaDevices
    .getUserMedia({ audio: true })
    .then((s) => {
      stream = s;
      const preferred = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"].find((type) =>
        MediaRecorder.isTypeSupported(type)
      );
      const recorder = new MediaRecorder(stream, preferred === undefined ? undefined : { mimeType: preferred });
      const chunks: Blob[] = [];
      const context = new AudioContext();
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const waveform = new Array<number>(WAVEFORM_SAMPLES).fill(0);
      const startedAt = Date.now();
      let discarded = false;
      let tickHandle: number | null = null;
      let waveHandle: number | null = null;

      const cleanup = (): void => {
        stream?.getTracks().forEach((track) => track.stop());
        void context.close();
        if (tickHandle !== null) {
          window.clearInterval(tickHandle);
          tickHandle = null;
        }
        if (waveHandle !== null) {
          window.clearInterval(waveHandle);
          waveHandle = null;
        }
      };

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunks.push(event.data);
        }
      };
      recorder.onstop = () => {
        const duration = Date.now() - startedAt;
        cleanup();
        if (discarded || duration < 1000 || chunks.length === 0) {
          options.onFinish(null);
          return;
        }
        options.onFinish({ blob: new Blob(chunks, { type: recorder.mimeType }), durationMs: Math.min(duration, MAX_SECONDS * 1000), waveform: [...waveform] });
      };

      const controller: VoiceRecorderController = {
        stop: () => {
          if (recorder.state !== "inactive") {
            recorder.stop();
          } else {
            cleanup();
            options.onFinish(null);
          }
        },
        cancel: () => {
          discarded = true;
          if (recorder.state !== "inactive") {
            recorder.stop();
          } else {
            cleanup();
            options.onFinish(null);
          }
        },
        waveform: () => [...waveform]
      };

      recorder.start(200);
      tickHandle = window.setInterval(() => {
        const elapsed = Date.now() - startedAt;
        options.onTick(elapsed);
        if (elapsed >= MAX_SECONDS * 1000) {
          recorder.stop();
        }
      }, 200);
      waveHandle = window.setInterval(() => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) {
          const v = ((data[i] ?? 128) - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        const idx = Math.min(WAVEFORM_SAMPLES - 1, Math.floor((Date.now() - startedAt) / (MAX_SECONDS * 1000 / WAVEFORM_SAMPLES)));
        waveform[idx] = Math.max(waveform[idx] ?? 0, Math.min(1, rms * 2));
        options.onWaveform([...waveform]);
      }, 100);

      options.onReady(controller);
    })
    .catch((error) => {
      options.onError(error);
    });
};

let currentAudio: HTMLAudioElement | null = null;
let currentOnEnd: (() => void) | null = null;

export const playVoice = (url: string, onEnd?: () => void): HTMLAudioElement => {
  if (currentAudio !== null) {
    currentAudio.pause();
    currentAudio = null;
  }
  const audio = new Audio(url);
  currentAudio = audio;
  currentOnEnd = onEnd ?? null;
  audio.addEventListener("ended", () => {
    if (currentOnEnd !== null) {
      currentOnEnd();
    }
    currentAudio = null;
  });
  void audio.play();
  return audio;
};

export const pauseVoice = (): void => {
  currentAudio?.pause();
};

export const stopVoice = (): void => {
  if (currentAudio !== null) {
    currentAudio.pause();
    currentAudio.src = "";
    currentAudio = null;
  }
};

export const currentVoice = (): HTMLAudioElement | null => currentAudio;