import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as ReactChords from '@tombatossals/react-chords/lib/Chord';

// Handle both ES module default exports and CommonJS exports
const Chord = (ReactChords as any).default || ReactChords;
import guitarDb from '@tombatossals/chords-db/lib/guitar.json';
import { ChevronDown, Guitar } from 'lucide-react';
import type { Fingerings } from '../utils/chordParser';

interface ChordDiagramsProps {
  chords: string[];
  highlightedChord?: string | null;
  customChords?: Fingerings;
  onDismiss?: () => void;
}

export const ChordDiagrams: React.FC<ChordDiagramsProps> = ({
  chords, highlightedChord, customChords = {}, onDismiss,
}) => {
  const { t } = useTranslation();
  const [isVisible, setIsVisible] = useState(false);
  const dictionaryId = useId();
  const dictionary = useRef<HTMLDivElement>(null);
  const selectedDiagram = useRef<HTMLElement>(null);
  const selected = highlightedChord && chords.includes(highlightedChord) ? highlightedChord : null;

  useLayoutEffect(() => {
    if (selected) setIsVisible(true);
  }, [selected]);

  useLayoutEffect(() => {
    if (!isVisible || !selected) return;
    dictionary.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    selectedDiagram.current?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [isVisible, selected]);

  const toggleDictionary = () => {
    if (isVisible) onDismiss?.();
    setIsVisible(!isVisible);
  };

  if (chords.length === 0) return null;

  const db = guitarDb;
  const instrumentData = {
    strings: 6,
    fretsOnChord: 4,
    name: 'Guitar',
    keys: [],
    tunings: {
      standard: ['E', 'A', 'D', 'G', 'B', 'E']
    }
  };

  const getChordData = (chordName: string) => {
    const customFrets = customChords[chordName];
    if (customFrets) {
      const fretted = customFrets.filter((fret): fret is number => fret !== null && fret > 0);
      const baseFret = Math.max(...fretted) > 4 ? Math.min(...fretted) : 1;
      // react-chords draws one mark per array entry. An empty slot leaves that string unmarked.
      const frets = new Array<number>(customFrets.length);
      customFrets.forEach((fret, stringIndex) => {
        if (fret !== null) frets[stringIndex] = fret > 0 ? fret - baseFret + 1 : fret;
      });
      return { frets, baseFret };
    }
    if (chordName.endsWith('*')) return null;
    const match = chordName.match(/^([A-G])([#b]?)(.*?)(?:\/([A-G])([#b]?))?$/);
    if (!match) return null;
    const [, root, accidental, suffix, bass, bassAccidental] = match;
    const pitch = (note: string, alteration: string) => {
      const semitone: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
      return (semitone[note] + (alteration === '#' ? 1 : alteration === 'b' ? -1 : 0) + 12) % 12;
    };
    const keys = ['C', 'Csharp', 'D', 'Eb', 'E', 'F', 'Fsharp', 'G', 'Ab', 'A', 'Bb', 'B'];
    const variations = (db.chords as Record<string, typeof db.chords.C>)[keys[pitch(root, accidental)]];
    const aliases: Record<string, string> = {
      '': 'major', M: 'major', maj: 'major', m: 'minor', min: 'minor', '-': 'minor',
      '4': 'sus4', '7/4': '7sus4', '6/9': '69', '5+': 'aug',
      '7M': 'maj7', 'M7': 'maj7', '7+': 'maj7', 'M7+': 'maj7', '7M(9)': 'maj9',
      'm7M': 'mmaj7', '9M': 'maj9', '7+(b5)': 'maj7b5',
      '°': 'dim', 'º': 'dim', 'ø': 'm7b5', 'semi°': 'm7b5', 'm7(b5)': 'm7b5',
      'm7/5b': 'm7b5',
    };
    const wantedSuffix = aliases[suffix] ?? suffix;
    const exact = variations.find(v => v.suffix === wantedSuffix);
    if (!bass) return exact?.positions[0] ?? null;

    // A slash chord must sound the printed bass. A root-position shape would be misleading.
    const bassPitch = pitch(bass, bassAccidental);
    const matchingBass = (p: { midi: number[] }) => p.midi[0] % 12 === bassPitch;
    const inversion = exact?.positions.find(matchingBass);
    if (inversion) return inversion;
    if (wantedSuffix !== 'major') return null;
    return variations.find(v => v.suffix === '/' + bass + bassAccidental)?.positions.find(matchingBass) ?? null;
  };
  const diagrams = isVisible
    ? chords.map(name => ({ name, data: getChordData(name) })).filter(chord => chord.data)
    : [];
  const missingDiagram = selected && !diagrams.some(chord => chord.name === selected);

  return (
    <div ref={dictionary} className="my-3 min-w-0 border-y border-border-color">
      <div className="flex items-center justify-between gap-2">
        <h3 id={`${dictionaryId}-title`} className="flex items-center gap-2 text-sm font-semibold text-[var(--navy)]">
          <Guitar aria-hidden="true" size={16} className="shrink-0 text-[var(--gold)]" />
          {t('songbook.chordDictionary')}
        </h3>
        <button
          type="button"
          aria-expanded={isVisible}
          aria-controls={dictionaryId}
          onClick={toggleDictionary}
          className="flex min-h-10 shrink-0 items-center gap-1 rounded px-1 text-xs font-semibold text-text-secondary transition-colors hover:text-[var(--gold)] focus-visible:outline-2 focus-visible:outline-[var(--gold)]"
        >
          {isVisible ? t('songbook.hide') : t('songbook.show')}
          <ChevronDown aria-hidden="true" size={15} className={isVisible ? 'rotate-180' : ''} />
        </button>
      </div>
      <div id={dictionaryId} role="region" aria-labelledby={`${dictionaryId}-title`} hidden={!isVisible}>
        {diagrams.length > 0 && (
          <div className="flex items-start gap-2 overflow-x-auto overscroll-x-contain pb-3 pt-1 custom-scrollbar">
            {diagrams.map(({ name, data }) => {
              const current = selected === name;
              return (
                <figure
                  key={name}
                  ref={current ? selectedDiagram : undefined}
                  aria-current={current || undefined}
                  className={`flex shrink-0 flex-col items-center rounded-lg border p-2 ${
                    current
                      ? 'border-[var(--gold)] bg-[var(--gold)]/10 text-[var(--gold)]'
                      : 'border-border-color bg-bg-primary text-[var(--navy)]'
                  }`}
                >
                  <figcaption className="mb-1 text-sm font-bold">{name}</figcaption>
                  <div className="w-16 h-20 flex items-center justify-center chord-diagram-container">
                    <Chord chord={data} instrument={instrumentData} lite={true} />
                  </div>
                </figure>
              );
            })}
          </div>
        )}
        {isVisible && (missingDiagram || diagrams.length === 0) && (
          <p role="status" className="pb-3 text-xs text-text-secondary">
            {missingDiagram
              ? t('songbook.noDiagramForChord', { chord: selected })
              : t('songbook.noDiagrams')}
          </p>
        )}
      </div>
      <style>{`
        .chord-diagram-container svg {
          width: 100%;
          height: 100%;
        }
        .chord-diagram-container svg text {
          font-family: inherit;
          font-weight: bold;
        }
        .chord-diagram-container svg text[fill="#ffffff"],
        .chord-diagram-container svg text[fill="white"] {
          font-size: 12px !important;
        }
        .dark .chord-diagram-container svg {
          filter: invert(1) hue-rotate(180deg);
        }
      `}</style>
    </div>
  );
};
