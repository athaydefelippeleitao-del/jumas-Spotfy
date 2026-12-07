import React from 'react';

const renderTextWithBold = (text: string) => {
  if (!text) return text;
  const parts = text.split(/(\*\*.*?\*\*|\*.*?\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i} className="font-bold">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <strong key={i} className="font-bold">{part.slice(1, -1)}</strong>;
    }
    return <span key={i}>{part}</span>;
  });
};

const CHORD = /^[A-G][#b]?(?:m|maj|min|dim|aug|add|°)?\d*M?(?:sus\d*)?[+°]?(?:\([^)]+\))?(?:\/[A-G][#b]?)?\*?$/;
const SEPARATOR = /^(?:[\s|().,x-]+|\(x\d+\)|x\d+)$/i;
const SOLFEGE: Record<string, string> = { do: 'C', re: 'D', mi: 'E', fa: 'F', sol: 'G', la: 'A', si: 'B' };

export const extractCustomChords = (content: string): Record<string, number[]> => {
  const result: Record<string, number[]> = {};
  for (const line of (content || '').split('\n')) {
    const match = line.replace(/<[^>]*>?/g, '').trim().match(/^([^:\s]+):\*?\s+([x\d-]+)$/i);
    if (!match) continue;
    const [, name, rawFrets] = match;
    const pitches = rawFrets.includes('-') ? rawFrets.split('-') : [...rawFrets];
    if (pitches.length !== 6 || !pitches.every(p => /^(?:x|\d+)$/i.test(p))) continue;
    let alias = name;
    if (!CHORD.test(name)) {
      const normalized = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      alias = normalized.replace(/^(do|re|mi|fa|sol|la|si)/i, note => SOLFEGE[note.toLowerCase()]);
    }
    if (!CHORD.test(alias)) continue;
    const positions = pitches.map(p => p.toLowerCase() === 'x' ? -1 : Number(p));
    result[name] = positions;
    result[alias] = positions;
  }
  return result;
};

type ChordPart = { text: string; chord?: string };

function parseChordLine(line: string): ChordPart[] | null {
  const key = line.match(/^(Tom:\s*)(.*)$/i);
  if (key) return [{ text: key[1] }, { text: key[2], chord: key[2].trim() }];

  const section = line.match(/^(\[.*?\]\s*)/);
  const prefix = section?.[0] || '';
  const parts: ChordPart[] = prefix ? [{ text: prefix }] : [];
  let containsChord = false;
  for (const token of line.slice(prefix.length).match(/\s+|\S+/g) || []) {
    // A dash can introduce a passing chord (e.g. "Cm -Bm"). Keep its exact width.
    const elements = CHORD.test(token) || SEPARATOR.test(token) ? [token] : token.split(/(-+)/).filter(Boolean);
    for (const text of elements) {
      if (CHORD.test(text)) {
        parts.push({ text, chord: text });
        containsChord = true;
      } else if (SEPARATOR.test(text)) {
        parts.push({ text });
      } else {
        return null;
      }
    }
  }
  return containsChord ? parts : null;
}

export const renderSongContent = (content: string, isEditor = false, onChordClick?: (chord: string) => void) => {
  if (!content) return null;
  const chordClass = isEditor ? 'text-[#F27D26]' : 'text-[#F27D26] font-bold cursor-pointer hover:underline';
  const lines = content.split('\n');
  return lines.map((line, index) => {
    const clean = line.replace(/<[^>]*>?/g, '');
    const parts = parseChordLine(clean);
    return (
      <span key={index}>
        {parts ? parts.map(({ text, chord }, i) => chord
          ? <span key={i} className={chordClass} onClick={() => onChordClick?.(chord)}>{text}</span>
          : text
        ) : renderTextWithBold(clean)}
        {index < lines.length - 1 ? '\n' : ''}
      </span>
    );
  });
};

export const extractChords = (content: string): string[] => {
  const chords = new Set<string>();
  for (const line of (content || '').split('\n')) {
    const parts = parseChordLine(line.replace(/<[^>]*>?/g, ''));
    for (const part of parts || []) {
      if (part.chord) chords.add(part.chord);
    }
  }
  return [...chords];
};
