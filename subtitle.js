/* Conservative subtitle processing. Direction is resolved by the Unicode BiDi
 * implementation in the subtitle renderer; characters are never reordered. */
(function (root) {
  'use strict';
  const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/u;
  const CONTROLS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;
  const RLE = '\u202b', PDF = '\u202c';

  function fixText(text) {
    // Existing directional controls may be intentional, including nested runs.
    // Do not add a second embedding or try to guess the author's intent.
    const visible = text.replace(/<[^>]*>|\{[^}]*\}/g, '');
    if (!RTL.test(visible) || CONTROLS.test(text)) return text;
    return RLE + text + PDF;
  }

  function processCues(content, vtt) {
    // Keep every original line ending, blank line, cue identifier and setting.
    const lines = content.split(/(\r\n|\n|\r)/);
    let inCue = false, skipBlock = vtt;
    for (let i = 0; i < lines.length; i += 2) {
      const line = lines[i];
      if (!line.trim()) { inCue = false; skipBlock = false; continue; }
      if (vtt && !inCue && /^(?:NOTE(?:\s|$)|STYLE(?:\s|$)|REGION(?:\s|$)|WEBVTT(?:\s|$))/.test(line)) skipBlock = true;
      if (skipBlock) continue;
      if (!inCue && /^\s*(?:\d{2,}:)?\d{2}:\d{2}[,.]\d{3}\s+-->\s+(?:\d{2,}:)?\d{2}:\d{2}[,.]\d{3}(?:\s|$)/.test(line)) {
        inCue = true;
      } else if (inCue) {
        lines[i] = fixText(line);
      }
    }
    return lines.join('');
  }

  function processASS(content) {
    const lines = content.split(/(\r\n|\n|\r)/);
    let events = false, fields = null;
    for (let i = 0; i < lines.length; i += 2) {
      const line = lines[i];
      const section = line.match(/^\s*\[([^\]]+)\]\s*$/);
      if (section) { events = section[1].toLowerCase() === 'events'; fields = null; continue; }
      if (!events) continue;
      const format = line.match(/^\s*Format\s*:\s*(.*)$/i);
      if (format) { fields = format[1].split(',').map(x => x.trim().toLowerCase()); continue; }
      const dialogue = line.match(/^(\s*Dialogue\s*:\s*)(.*)$/i);
      // Text must be last: commas in text make other layouts ambiguous.
      if (!dialogue || !fields || fields[fields.length - 1] !== 'text') continue;
      let pos = 0;
      for (let n = 1; n < fields.length; n++) {
        pos = dialogue[2].indexOf(',', pos);
        if (pos < 0) break;
        pos++;
      }
      if (pos >= 0) {
        const prefix = dialogue[2].slice(0, pos);
        // ASS line breaks are syntax, not literal newlines.
        const text = dialogue[2].slice(pos).split(/(\\[Nn])/);
        for (let n = 0; n < text.length; n += 2) text[n] = fixText(text[n]);
        lines[i] = dialogue[1] + prefix + text.join('');
      }
    }
    return lines.join('');
  }

  function fixSubtitleFile(content, format) {
    const kind = (format || '').toLowerCase() || (/^\ufeff?WEBVTT(?:\s|$)/i.test(content) ? 'vtt' : /^\s*\[Script Info\]/im.test(content) ? 'ass' : 'srt');
    if (kind === 'ass') return processASS(content);
    return processCues(content, kind === 'vtt');
  }

  function decodeAuto(buffer) {
    const bytes = new Uint8Array(buffer);
    let encoding;
    if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'utf-16le';
    else if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'utf-16be';
    else if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) encoding = 'utf-8';
    else {
      // Detect common BOM-less UTF-16 files by their alternating ASCII NULs.
      let even = 0, odd = 0;
      const length = Math.min(bytes.length, 4096);
      for (let i = 0; i < length; i++) if (bytes[i] === 0) (i % 2 ? odd++ : even++);
      if (length >= 8 && odd > length / 8 && even < odd / 4) encoding = 'utf-16le';
      else if (length >= 8 && even > length / 8 && odd < even / 4) encoding = 'utf-16be';
      else {
        try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'UTF-8' }; }
        catch (_) { encoding = 'windows-1256'; }
      }
    }
    return { text: new TextDecoder(encoding).decode(bytes), encoding: encoding.toUpperCase() };
  }

  const api = { fixText, fixSubtitleFile, decodeAuto };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SubtitleFix = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
