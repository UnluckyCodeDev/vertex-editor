export interface EnvelopePoint {
  id: string;
  timeRatio: number; // 0 to 1 across clip duration
  value: number;     // 0 to 1 (or 0 to 1.5 for audio gain)
}

export interface ClipEnvelopes {
  audioPoints: EnvelopePoint[];
  opacityPoints: EnvelopePoint[];
}

export function createDefaultEnvelopes(
  baseVolume = 1,
  baseOpacity = 1
): ClipEnvelopes {
  return {
    audioPoints: [
      { id: 'a-start', timeRatio: 0, value: Math.min(1.5, Math.max(0, baseVolume)) },
      { id: 'a-end', timeRatio: 1, value: Math.min(1.5, Math.max(0, baseVolume)) },
    ],
    opacityPoints: [
      { id: 'o-start', timeRatio: 0, value: Math.min(1, Math.max(0, baseOpacity)) },
      { id: 'o-end', timeRatio: 1, value: Math.min(1, Math.max(0, baseOpacity)) },
    ],
  };
}

export function sampleEnvelopeAtRatio(
  points: EnvelopePoint[] | undefined,
  ratio: number,
  fallbackValue: number
): number {
  if (!points || points.length === 0) return fallbackValue;
  const sorted = [...points].sort((a, b) => a.timeRatio - b.timeRatio);
  const clampedRatio = Math.min(1, Math.max(0, ratio));

  if (clampedRatio <= sorted[0].timeRatio) return sorted[0].value;
  if (clampedRatio >= sorted[sorted.length - 1].timeRatio) {
    return sorted[sorted.length - 1].value;
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const p1 = sorted[i];
    const p2 = sorted[i + 1];
    if (clampedRatio >= p1.timeRatio && clampedRatio <= p2.timeRatio) {
      const span = Math.max(0.0001, p2.timeRatio - p1.timeRatio);
      const t = (clampedRatio - p1.timeRatio) / span;
      return p1.value + (p2.value - p1.value) * t;
    }
  }

  return fallbackValue;
}

export async function extractWaveformPeaks(
  file: File,
  bucketCount = 64
): Promise<number[]> {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return [];

    const arrayBuffer = await file.arrayBuffer();
    const ctx = new AudioCtx();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    await ctx.close();

    const channel = audioBuffer.getChannelData(0);
    const step = Math.max(1, Math.floor(channel.length / bucketCount));
    const peaks: number[] = [];

    for (let i = 0; i < bucketCount; i++) {
      const start = i * step;
      const end = Math.min(channel.length, start + step);
      let maxPeak = 0;
      for (let j = start; j < end; j++) {
        const amp = Math.abs(channel[j]);
        if (amp > maxPeak) maxPeak = amp;
      }
      peaks.push(Number(Math.min(1, maxPeak).toFixed(3)));
    }

    return peaks;
  } catch {
    return [];
  }
}