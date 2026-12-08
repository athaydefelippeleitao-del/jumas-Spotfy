import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import * as ReactChords from '@tombatossals/react-chords/lib/Chord';

// Handle both ES module default exports and CommonJS exports
const Chord = (ReactChords as any).default || ReactChords;
import guitarDb from '@tombatossals/chords-db/lib/guitar.json';
import { ChevronLeft, ChevronRight, Guitar, Music, X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import type { Fingerings } from '../utils/chordParser';

interface ChordDiagramsProps {
  chords: string[];
  highlightedChord?: string | null;
  customChords?: Fingerings;
}

export const ChordDiagrams: React.FC<ChordDiagramsProps> = ({ chords, highlightedChord, customChords = {} }) => {
  const { t } = useTranslation();
  const [isVisible, setIsVisible] = useState(true);

  // Auto-show if a chord is highlighted
  useEffect(() => {
    if (highlightedChord) {
      setIsVisible(true);
    }
  }, [highlightedChord]);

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
  const missingDiagram = highlightedChord && chords.includes(highlightedChord) && !getChordData(highlightedChord);

  return (
    <div className="mt-4 mb-6">
      <div className="flex items-center justify-between mb-4 px-2">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-full bg-[#F27D26]/10 flex items-center justify-center text-[#F27D26]">
            <Music size={14} />
          </div>
          <h3 className="text-sm font-black text-text-primary tracking-tight">{t('songbook.chordDictionary')}</h3>
        </div>
        
        <div className="flex items-center gap-4">
          <button 
            onClick={() => setIsVisible(!isVisible)}
            className="text-xs font-bold text-text-secondary hover:text-[#F27D26] transition-colors uppercase tracking-widest"
          >
            {isVisible ? t('songbook.hide') : t('songbook.show')}
          </button>
        </div>
      </div>

      <AnimatePresence>
        {isVisible && (
          <motion.div 
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="flex overflow-x-auto gap-2 p-2 bg-bg-primary rounded-xl border border-border-color shadow-inner custom-scrollbar items-start">
              {/* Database-resolved chords */}
              {chords.map((chordName, index) => {
                const chordData = getChordData(chordName);
                if (!chordData) return null;

                return (
                  <div 
                    key={`${chordName}-${index}`} 
                    className={`flex-shrink-0 flex flex-col items-center bg-bg-secondary p-2 rounded-xl border transition-all duration-300 ${
                      highlightedChord === chordName 
                        ? 'border-[#F27D26] ring-2 ring-[#F27D26]/20 scale-105 shadow-lg z-10' 
                        : 'border-border-color shadow-sm hover:border-text-secondary hover:shadow-md'
                    }`}
                  >
                    <span className={`text-sm font-black mb-1 text-[#F27D26] tracking-tight`}>
                      {chordName}
                    </span>
                    <div className="w-16 h-20 flex items-center justify-center chord-diagram-container">
                      <Chord
                        chord={chordData}
                        instrument={instrumentData}
                        lite={true}
                      />
                    </div>
                  </div>
                );
              })}
              {!missingDiagram && chords.every(c => !getChordData(c)) && (
                <p className="text-xs text-text-secondary italic w-full text-center py-4">
                  {t('songbook.noDiagrams')}
                </p>
              )}
            </div>
            {missingDiagram && (
              <p role="status" className="px-2 pt-2 text-xs text-text-secondary">
                {t('songbook.noDiagramForChord', { chord: highlightedChord })}
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>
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
