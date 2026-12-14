import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowDown, ArrowLeft, ArrowUp, AudioLines, Check, Guitar, Mic, MicOff, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { SectionHeading } from './SectionHeading';
import './tuner.css';

const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const STRINGS = [
  { number: 6, midi: 40, name: 'Mi' },
  { number: 5, midi: 45, name: 'La' },
  { number: 4, midi: 50, name: 'Re' },
  { number: 3, midi: 55, name: 'Sol' },
  { number: 2, midi: 59, name: 'Si' },
  { number: 1, midi: 64, name: 'Mi' },
];

const frequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
const octave = (midi: number) => Math.floor(midi / 12) - 1;
const noteLabel = (midi: number) => NOTES[midi % 12] + octave(midi);

interface Capture {
  context: AudioContext;
  stream?: MediaStream;
  timer?: number;
}

// Compare only periods in the tuner's range. Normalization keeps quiet tails
// from pulling the peak towards shorter periods and sharpening the reading.
function detectPitch(samples: Float32Array, rate: number, scores: Float32Array) {
  let energy = 0;
  for (const value of samples) energy += value * value;
  if (energy < samples.length * 0.015 ** 2) return null;

  const first = Math.max(2, Math.floor(rate / 1400));
  const last = Math.min(samples.length >> 1, Math.ceil(rate / 50));
  const stride = Math.max(1, Math.floor(rate / 12000));
  let best = 0;
  for (let period = first - 1; period <= last + 1; period++) {
    let correlation = 0;
    let power = 0;
    for (let i = 0; i < samples.length - period; i += stride) {
      const a = samples[i];
      const b = samples[i + period];
      correlation += a * b;
      power += a * a + b * b;
    }
    scores[period] = power ? 2 * correlation / power : 0;
    best = Math.max(best, scores[period]);
  }

  // Prefer the first strong peak, not a multiple of the fundamental period.
  for (let i = first; i <= last; i++) {
    const left = scores[i - 1];
    const peak = scores[i];
    const right = scores[i + 1];
    if (peak < Math.max(0.82, best * 0.96) || peak <= left || peak < right) continue;
    const offset = (right - left) / (2 * (2 * peak - left - right));
    return rate / (i + offset);
  }
  return null;
}

function observePitch(context: AudioContext, stream: MediaStream, report: (hz: number | null) => void) {
  const analyser = context.createAnalyser();
  analyser.fftSize = context.sampleRate > 96000 ? 8192 : context.sampleRate > 48000 ? 4096 : 2048;
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const scores = new Float32Array(samples.length / 2 + 2);
  let candidate = 0;
  let frames = 0;
  let lastSignal = 0;
  let smoothed = 0;

  return window.setInterval(() => {
    analyser.getFloatTimeDomainData(samples);
    const hz = detectPitch(samples, context.sampleRate, scores);
    if (hz && Math.abs(hz / candidate - 1) < 0.04) {
      frames++;
      smoothed += (hz - smoothed) * 0.35;
    } else {
      candidate = hz ?? 0;
      smoothed = candidate;
      frames = hz ? 1 : 0;
    }
    if (frames >= 4) {
      lastSignal = performance.now();
      report(smoothed);
    } else if (lastSignal && performance.now() - lastSignal > 500) {
      lastSignal = 0;
      report(null);
    }
  }, 70);
}

function useMicrophone() {
  const current = useRef<Capture | null>(null);
  const [state, setState] = useState<'off' | 'pending' | 'on'>('off');
  const [pitch, setPitch] = useState<number | null>(null);
  const [error, setError] = useState('');

  const release = useCallback(() => {
    const capture = current.current;
    if (!capture) return;
    current.current = null;
    window.clearInterval(capture.timer);
    capture.stream?.getTracks().forEach(track => track.stop());
    void capture.context.close().catch(() => {});
  }, []);

  const stop = useCallback(() => {
    release();
    setPitch(null);
    setState('off');
  }, [release]);

  useEffect(() => {
    const hide = () => { if (document.hidden) stop(); };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', stop);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', stop);
      release();
    };
  }, [release, stop]);

  const start = async () => {
    if (current.current) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('tuner.noMic');
      return;
    }
    setError('');
    setState('pending');
    let capture: Capture | undefined;
    try {
      const Context = window.AudioContext ?? (window as typeof window & { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      capture = { context: new Context() };
      current.current = capture;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      // Permission can resolve after cancellation, unmount or a new attempt.
      if (current.current !== capture) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      capture.stream = stream;
      const track = stream.getAudioTracks()[0];
      if (!track || track.readyState === 'ended') throw new DOMException('', 'NotFoundError');
      track.addEventListener('ended', () => {
        if (current.current === capture) {
          stop();
          setError('tuner.micError');
        }
      }, { once: true });
      if (capture.context.state === 'suspended') await capture.context.resume();
      if (current.current !== capture) return;
      capture.timer = observePitch(capture.context, stream, setPitch);
      setState('on');
    } catch (reason) {
      if (capture && current.current !== capture) return;
      stop();
      const name = reason instanceof Error ? reason.name : '';
      if (name === 'NotAllowedError') setError('tuner.micDenied');
      else if (name === 'NotFoundError') setError('tuner.noMic');
      else setError('tuner.micError');
    }
  };

  return { state, pitch, error, start, stop };
}

const Scale = memo(function Scale() {
  return (
    <div className="tuner-scale" aria-hidden="true">
      {Array.from({ length: 41 }, (_, i) => {
        const angle = (i - 20) * 3.2;
        const value = (i - 20) * 2.5;
        return (
          <span key={i} style={{ transform: `rotate(${angle}deg)` }}>
            {i % 10 === 0 && <b style={{ transform: `rotate(${-angle}deg)` }}>{value > 0 && '+'}{value}</b>}
          </span>
        );
      })}
    </div>
  );
});

export function Tuner({ onBack }: { onBack?: () => void }) {
  const { t, i18n } = useTranslation();
  const { state, pitch, error, start, stop } = useMicrophone();
  const [chromatic, setChromatic] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const target = chromatic ? null : selected;
  const detected = pitch ? Math.round(69 + 12 * Math.log2(pitch / 440)) : null;
  const reference = target ?? detected;
  const cents = pitch && reference !== null ? Math.round(1200 * Math.log2(pitch / frequency(reference))) : null;
  const inTune = cents !== null && Math.abs(cents) <= 8;
  const tooFar = cents !== null && Math.abs(cents) > 100;
  const note = detected ?? target;
  const hz = pitch ?? (target !== null ? frequency(target) : null);
  const angle = Math.max(-50, Math.min(50, cents ?? 0)) * 1.28;
  const buttonLabel = { off: 'tuner.start', pending: 'common.cancel', on: 'tuner.stop' };
  const MicIcon = { off: Mic, pending: X, on: MicOff }[state];

  function instruction() {
    if (state === 'pending') return t('common.wait');
    if (state === 'off' && !chromatic && !target) return t('tuner.prompt');
    if (cents === null) return t(chromatic ? 'tuner.ready' : 'tuner.listen');
    if (tooFar) return t('tuner.checkString');
    if (inTune) return t('tuner.inTune');
    return t(cents < 0 ? 'tuner.tighten' : 'tuner.loosen');
  }

  return (
    <main className="jumas-page">
      <SectionHeading title={t('songbook.tuner')} action={onBack && (
        <button type="button" className="tuner-back" onClick={onBack}>
          <ArrowLeft size={17} /> {t('common.back')}
        </button>
      )} />
      <div className="tuner-instrument">
        <section className="tuner-display" data-tuned={inTune}>
          <div className="tuner-reference">
            <span><Guitar size={19} /> {t('tuner.guitar')}</span>
            <span>A₄ = 440 Hz</span>
          </div>
          <div className="tuner-dial">
            <Scale />
            {cents !== null && (
              <span className="tuner-needle" aria-hidden="true" style={{ transform: `rotate(${angle}deg)` }} />
            )}
            <div className="tuner-note">
              {note !== null
                ? <span>{NOTES[note % 12]}<sub>{octave(note)}</sub></span>
                : <AudioLines size={52} strokeWidth={1.35} aria-hidden="true" />}
            </div>
          </div>
          <div className="tuner-value">
            {hz !== null && <span>{hz.toLocaleString(i18n.language, { maximumFractionDigits: 1, minimumFractionDigits: 1 })} Hz</span>}
            {cents !== null && <span>{cents > 0 && '+'}{cents} cents</span>}
          </div>
          <div className="tuner-advice" role="status">
            {inTune && <Check size={19} />}
            {cents !== null && !inTune && !tooFar && (cents < 0 ? <ArrowUp size={18} /> : <ArrowDown size={18} />)}
            {instruction()}
          </div>
        </section>
        <section className="tuner-settings">
          <div className="tuner-modes">
            <button type="button" aria-pressed={!chromatic} onClick={() => setChromatic(false)}>{t('tuner.stringByString')}</button>
            <button type="button" aria-pressed={chromatic} onClick={() => setChromatic(true)}>{t('tuner.chromatic')}</button>
          </div>
          {chromatic ? (
            <div className="tuner-notes" aria-hidden="true">
              {NOTES.map((name, index) => (
                <span key={name} data-active={detected !== null && detected % 12 === index}>{name}</span>
              ))}
            </div>
          ) : (
            <div className="tuner-strings">
              {STRINGS.map(({ number, midi, name }) => (
                <button type="button" key={number}
                  aria-label={`${t('tuner.string', { number })}, ${t('tuner.notes.' + name)}, ${noteLabel(midi)}`}
                  aria-pressed={selected === midi}
                  data-detected={!selected && detected === midi}
                  onClick={() => setSelected(selected === midi ? null : midi)}>
                  <span>{number}ª</span>
                  <strong>{NOTES[midi % 12]}<sub>{octave(midi)}</sub></strong>
                  <span>{t('tuner.notes.' + name)}</span>
                </button>
              ))}
            </div>
          )}
          <button type="button" className="jumas-primary tuner-mic" data-listening={state === 'on'}
            onClick={state === 'off' ? start : stop}>
            <MicIcon size={18} /> {t(buttonLabel[state])}
          </button>
          {error && <p role="alert" className="tuner-error"><AlertCircle size={18} /> {t(error)}</p>}
        </section>
      </div>
    </main>
  );
}
