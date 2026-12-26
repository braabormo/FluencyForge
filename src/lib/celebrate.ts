import confetti from 'canvas-confetti';

export function triggerCelebration(intensity: 'small' | 'big' = 'small'): void {
  const colors = ['#0EA5E9', '#22C55E', '#F59E0B', '#6366F1', '#38BDF8'];
  if (intensity === 'big') {
    confetti({
      particleCount: 85,
      spread: 75,
      origin: { y: 0.6 },
      colors,
    });
    setTimeout(() => {
      confetti({
        particleCount: 55,
        angle: 60,
        spread: 55,
        origin: { x: 0.1, y: 0.65 },
        colors,
      });
      confetti({
        particleCount: 55,
        angle: 120,
        spread: 55,
        origin: { x: 0.9, y: 0.65 },
        colors,
      });
    }, 180);
  } else {
    confetti({
      particleCount: 40,
      spread: 60,
      origin: { y: 0.65 },
      colors,
    });
  }
}

export function playChime(type: 'success' | 'levelup' | 'soft', enabled = true): void {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const notes =
      type === 'levelup'
        ? [523.25, 659.25, 783.99, 1046.5]
        : type === 'success'
        ? [523.25, 659.25, 783.99]
        : [392.0, 440.0];

    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.09, ctx.currentTime + i * 0.08 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.08 + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.08);
      osc.stop(ctx.currentTime + i * 0.08 + 0.24);
    });
    setTimeout(() => ctx.close().catch(() => {}), 800);
  } catch {
    // ignore autoplay restriction
  }
}
