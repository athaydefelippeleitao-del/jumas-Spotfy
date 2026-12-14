import React from 'react';

const renderItalics = (text: string) => {
  if (!text.includes('_')) return text;
  return text.split(/(?<![\p{L}\p{N}_])_([^_\n]+)_(?![\p{L}\p{N}_])/u)
    .map((part, i) => i % 2 ? <em key={i}>{part}</em> : part);
};

const renderTextWithBold = (text: string) => {
  if (!text) return text;
  // In a fingering legend the stars are part of the printed chord name.
  if (/(?:^|\s)[A-G][^:\s]*\*\*:\s*[x?\d-]{6,}(?=\s|$)/i.test(text)) return text;
  const parts = text.split(/(\*\*.*?\*\*|\*.*?\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i} className="font-bold">{renderItalics(part.slice(2, -2))}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <strong key={i} className="font-bold">{renderItalics(part.slice(1, -1))}</strong>;
    }
    return <span key={i}>{renderItalics(part)}</span>;
  });
};

const CHORD = /^[A-G][#b]?(?:d7?|mag7|(?:maj|min|dim|aug|add|sus|semi°|[mM°ø\d+#b]|\([\w/+#°ø,-]+\)|\/(?:[A-G][#b]?m?|\d))*)(?:-|\*{1,2})?$/;
const printedLowerCaseChord = (name: string) => /^[a-g]/.test(name) && CHORD.test(name[0].toUpperCase() + name.slice(1));
const SEPARATOR = /^(?:[\s|().,x/–-]+|\/+:+|:+\/+|\(?(?:x\d+|\d+x)\)?|\(intro\.?\)|\(\d+[ªº]\.?\s+vez:\s*)$/i;
const INTRO = /^(\s*(?:(?:Intro(?:dução)?|Intr)(?:[.:]+|(?=\s*\())|\(intro\))\s*)/i;
const SOLFEGE: Record<string, string> = { do: 'C', re: 'D', mi: 'E', fa: 'F', sol: 'G', la: 'A', si: 'B' };

export type Fingerings = Record<string, (number | null)[]>;

export const extractCustomChords = (content: string): Fingerings => {
  const result: Fingerings = {};
  for (const line of (content || '').split('\n')) {
    // Unwrap bold legend entries while keeping suffixes such as A** distinct from A*.
    const clean = line.replace(/<[^>]*>?/g, '')
      .replace(/(^|\s)\*\*(\S.*?)\*\*(?=\s|$)/g, '$1$2')
      .replace(/(^|\s)\*\*([^\s:]+?)\*\*(?=[:=])/g, '$1$2');
    // Printed fingering tables may include several chord/shape pairs on one row.
    const pairs = clean.matchAll(/(?:^|\s)([^:=\s]+)(?::\*?\s*|\s*=\s*|\s+)([x?\d-]{6,})(?=\s|$)/gi);
    for (const [, name, rawFrets] of pairs) {
      const pitches = rawFrets.includes('-') ? rawFrets.split('-') : [...rawFrets];
      if (pitches.length !== 6 || !pitches.every(p => /^(?:[x?]|\d+)$/i.test(p))) continue;
      let alias = name;
      if (!CHORD.test(name)) {
        const normalized = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        alias = normalized.replace(/^(do|re|mi|fa|sol|la|si)/i, note => SOLFEGE[note.toLowerCase()]);
      }
      // Keep a score's lower-case chord label distinct from the corresponding upper-case chord.
      if (!CHORD.test(alias) && !printedLowerCaseChord(alias)) continue;
      const positions = pitches.map(p => p === '?' ? null : p.toLowerCase() === 'x' ? -1 : Number(p));
      result[name] = positions;
      result[alias] = positions;
    }
  }
  return result;
};

type ChordPart = { text: string; chord?: string };

function parseChordLine(line: string, fingerings: Fingerings): ChordPart[] | null {
  const isChord = (label: string) => CHORD.test(label) ||
    (printedLowerCaseChord(label) && Object.prototype.hasOwnProperty.call(fingerings, label));
  const key = line.match(/^(Tom:\s*)(.*)$/i);
  if (key) return [{ text: key[1] }, { text: key[2], chord: key[2].trim() }];

  const section = line.match(/^(\[.*?\]\s*)/) || line.match(INTRO);
  const prefix = section?.[0] || '';
  const parts: ChordPart[] = prefix ? [{ text: prefix }] : [];
  let containsChord = false;
  const tokens = line.slice(prefix.length).match(/Intro[ \t]+\(Final[ \t]+(?=[A-G][^\s()]*\))|[–-][ \t]+en[ \t]+(?=[A-G][#b]?\))|\((?:final:|en)[ \t]+(?=[A-G][^\s()]*\))|\(sube[ \t]+tono\)|\(\d+[ªº]\.?\s+vez:\s*|\s+|\S+(?:[ \t]+\/[A-G][#b]?(?=\s|$))?/gi) || [];
  let unresolved = false;
  for (const token of tokens) {
    if (containsChord && /^(?:Intro(?:[ \t]+\(Final[ \t]+)?|Intr\.|[–-][ \t]+en[ \t]+|\((?:final:|en)[ \t]+|\(sube[ \t]+tono\))$/i.test(token)) {
      parts.push({ text: token });
      continue;
    }
    // These spellings occur between normal chord symbols in the printed book.
    // Retain the text without offering an unverified fingering.
    if (['Fe', 'R9', 'RMI'].includes(token)) {
      unresolved = true;
      parts.push({ text: token });
      continue;
    }
    const elements = isChord(token) || SEPARATOR.test(token) ? [token] : token.split(/(\/+:+|:+\/+|[-–]+)/).filter(Boolean);
    for (const text of elements) {
      if (SEPARATOR.test(text) || (containsChord && !isChord(text) && (text === 'e' || text === 'r'))) {
        parts.push({ text });
        continue;
      }
      // Parentheses may enclose passing chords or be part of the chord itself, e.g. C#m7(b5).
      const opening = text.match(/^(?:\(*\*?(?=[A-G])|\(+)/)?.[0] || '';
      const bare = text.slice(opening.length);
      let end = bare.length;
      while (end > 0 && /[),./]/.test(bare[end - 1]) && !isChord(bare.slice(0, end))) end--;
      const label = bare.slice(0, end);
      const chord = label.replace(/[ \t]+(?=\/)/g, '');
      if (!isChord(chord)) return null;
      if (opening) parts.push({text: opening});
      parts.push({text: label, chord});
      if (end < bare.length) parts.push({text: bare.slice(end)});
      containsChord = true;
    }
  }
  if (unresolved && parts.filter(part => part.chord).length < 2) return null;
  return containsChord ? parts : null;
}

function chordSections(line: string, fingerings: Fingerings): { parts: ChordPart[]; bold?: boolean }[] | null {
  if (line.includes('**')) {
    const intro = line.match(INTRO)?.[0] || '';
    const bold = line.slice(intro.length).match(/^\*\*(.+)\*\*$/);
    if (bold) {
      if (!intro && !INTRO.test(bold[1])) return null;
      const parts = parseChordLine(bold[1], fingerings);
      if (!parts) return null;
      return intro ? [{parts: [{text: intro}]}, {parts, bold: true}] : [{parts, bold: true}];
    }
  }
  const parts = parseChordLine(line, fingerings);
  return parts ? [{parts}] : null;
}

export const renderSongContent = (content: string, isEditor = false, onChordClick?: (chord: string) => void) => {
  if (!content) return null;
  const chordClass = isEditor ? 'text-[#F27D26]' : 'text-[#F27D26] font-bold cursor-pointer hover:underline';
  const lines = content.split('\n');
  const fingerings = extractCustomChords(content);
  return lines.map((line, index) => {
    const clean = line.replace(/<[^>]*>?/g, '');
    const sections = chordSections(clean, fingerings);
    return (
      <span key={index}>
        {sections ? sections.map(({parts, bold}, sectionIndex) => {
          const labels = parts.map(({text, chord}, i) => chord
            ? <span key={i} className={chordClass} onClick={() => onChordClick?.(chord)}>{text}</span>
            : text);
          return bold
            ? <strong key={sectionIndex} className="font-bold">{labels}</strong>
            : <React.Fragment key={sectionIndex}>{labels}</React.Fragment>;
        }) : renderTextWithBold(clean)}
        {index < lines.length - 1 ? '\n' : ''}
      </span>
    );
  });
};

export const extractChords = (content: string): string[] => {
  const chords = new Set<string>();
  const fingerings = extractCustomChords(content);
  for (const line of (content || '').split('\n')) {
    const sections = chordSections(line.replace(/<[^>]*>?/g, ''), fingerings);
    for (const {parts} of sections || []) {
      for (const part of parts) if (part.chord) chords.add(part.chord);
    }
  }
  return [...chords];
};
