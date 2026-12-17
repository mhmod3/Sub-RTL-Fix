/* Conservative subtitle processing. Direction is resolved by the Unicode BiDi
 * implementation in the subtitle renderer; characters are never reordered. */
(function (root) {
  'use strict';
  const bidi = (typeof module !== 'undefined' && module.exports ? require('./vendor/bidi.min.js') : root.bidi_js)();
  const detector = typeof module !== 'undefined' && module.exports ? require('./vendor/jschardet.min.js') : root.jschardet;
  const CONTROLS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;
  const RLE = '\u202b', PDF = '\u202c';

  function fixText(text) {
    // Existing directional controls may be intentional, including nested runs.
    // Do not add a second embedding or try to guess the author's intent.
    const visible = text.replace(/<[^>]*>|\{[^}]*\}/g, '');
    if (CONTROLS.test(text) || !Array.from(visible).some(ch => {
      const type = bidi.getBidiCharTypeName(ch);
      return type === 'R' || type === 'AL';
    })) return text;
    return RLE + text + PDF;
  }

  function processCues(content, vtt) {
    // Keep every original line ending, blank line, cue identifier and setting.
    const lines = content.split(/(\r\n|\n|\r)/);
    let inCue = false, block = vtt ? 'header' : null;
    // Accept common SRT timestamp deviations without changing the source line.
    // VTT uses its own stricter timestamp syntax.
    const timing = vtt
      ? /^\s*(?:\d{2,}:)?\d{2}:\d{2}\.\d{3}\s+-->\s+(?:\d{2,}:)?\d{2}:\d{2}\.\d{3}(?:\s|$)/
      : /^\s*(?:\d{2,}:)?\d{2}:\d{2}(?:[,.]\d{1,3})?\s*-->\s*(?:\d{2,}:)?\d{2}:\d{2}(?:[,.]\d{1,3})?(?:\s|$)/;
    for (let i = 0; i < lines.length; i += 2) {
      const line = lines[i];
      if (!line.trim()) { inCue = false; block = null; continue; }
      // NOTE blocks may not contain -->. A valid timing line there—or directly
      // after the WEBVTT header, whose blank separator is mandatory—is likely
      // a cue after a missing blank line; keep STYLE/REGION conservative so
      // their content is never accidentally promoted to subtitle text.
      if (timing.test(line) && (!block || block === 'NOTE' || block === 'header')) {
      // NOTE blocks may not contain -->. A valid timing line there is likely
      // a cue after a missing blank line; do not apply this to STYLE/REGION or
      // headers, whose content must not accidentally become subtitle text.
      if (timing.test(line) && (!block || block === 'NOTE')) {
        inCue = true; block = null; continue;
      }
      if (block) continue;
      if (vtt && !inCue && /^(NOTE(?:\s|$)|STYLE(?:\s|$)|REGION(?:\s|$)|WEBVTT(?:\s|$))/.test(line)) {
        block = line.match(/^(NOTE|STYLE|REGION|WEBVTT)/)[1];
        continue;
      }
      if (inCue) lines[i] = fixText(line);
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

  // Pure Arabic UTF-16 can have no NUL bytes. Only consider it when bytes
  // contain suspicious C0 controls and one byte order yields predominantly
  // Arabic letters; otherwise leave ambiguous input for the user to review.
  function guessArabicUtf16(bytes) {
    if (bytes.length < 8 || bytes.length % 2) return null;
    const sample = bytes.subarray(0, Math.min(bytes.length, 4096));
    let controls = 0;
    for (const byte of sample) if (byte < 32 && byte !== 9 && byte !== 10 && byte !== 13) controls++;
    if (controls < 2 || controls < sample.length / 8) return null;
    const candidates = [];
    for (const encoding of ['utf-16le', 'utf-16be']) {
      try {
        const text = new TextDecoder(encoding, { fatal: true }).decode(sample);
        const chars = Array.from(text);
        const arabic = chars.filter(ch => /\p{Script=Arabic}/u.test(ch) && /\p{Letter}/u.test(ch)).length;
        const bad = chars.filter(ch => /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ufffd]/u.test(ch)).length;
        if (arabic >= 4 && arabic / chars.length >= 0.6 && bad === 0) candidates.push({ encoding, arabic });
      } catch (_) { /* invalid UTF-16 */ }
    }
    return candidates.length === 1 ? candidates[0].encoding : null;
  }

  // Pure Arabic UTF-16 can have no NUL bytes. Only consider it when bytes
  // contain suspicious C0 controls and one byte order yields predominantly
  // Arabic letters; otherwise leave ambiguous input for the user to review.
  function guessArabicUtf16(bytes) {
    if (bytes.length < 8 || bytes.length % 2) return null;
    const sample = bytes.subarray(0, Math.min(bytes.length, 4096));
    let controls = 0;
    for (const byte of sample) if (byte < 32 && byte !== 9 && byte !== 10 && byte !== 13) controls++;
    if (controls < 2 || controls < sample.length / 8) return null;
    const candidates = [];
    for (const encoding of ['utf-16le', 'utf-16be']) {
      try {
        const text = new TextDecoder(encoding, { fatal: true }).decode(sample);
        const chars = Array.from(text);
        const arabic = chars.filter(ch => /\p{Script=Arabic}/u.test(ch) && /\p{Letter}/u.test(ch)).length;
        const bad = chars.filter(ch => /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ufffd]/u.test(ch)).length;
        if (arabic >= 4 && arabic / chars.length >= 0.6 && bad === 0) candidates.push({ encoding, arabic });
      } catch (_) { /* invalid UTF-16 */ }
    }
    return candidates.length === 1 ? candidates[0].encoding : null;
  }

  function decodeAuto(buffer) {
    const bytes = new Uint8Array(buffer);
    let encoding;
    if ((bytes[0] === 0xff && bytes[1] === 0xfe && bytes[2] === 0 && bytes[3] === 0) ||
        (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 0xfe && bytes[3] === 0xff)) {
      throw new Error('ترميز UTF-32 غير مدعوم؛ حوّل الملف إلى UTF-8 أولاً.');
    }
    if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'utf-16le';
    else if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'utf-16be';
    else if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) encoding = 'utf-8';
    else {
      // Detect common BOM-less UTF-16 files by their alternating ASCII NULs.
      let even = 0, odd = 0;
      const length = Math.min(bytes.length, 4096);
      for (let i = 0; i < length; i++) if (bytes[i] === 0) (i % 2 ? odd++ : even++);
      if (bytes.length % 2 === 0 && length >= 8 && odd > length / 8 && even < odd / 4) encoding = 'utf-16le';
      else if (bytes.length % 2 === 0 && length >= 8 && even > length / 8 && odd < even / 4) encoding = 'utf-16be';
      if (encoding) {
        try { return { text: new TextDecoder(encoding, { fatal: true }).decode(bytes), encoding: encoding.toUpperCase(), guessed: true }; }
        catch (_) { encoding = null; }
      }
      {
        const arabicUtf16 = guessArabicUtf16(bytes);
        if (arabicUtf16) {
          try { return { text: new TextDecoder(arabicUtf16, { fatal: true }).decode(bytes), encoding: arabicUtf16.toUpperCase(), guessed: true }; }
          catch (_) { /* Not valid across the full file; continue detection. */ }
        }
        try {
          const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
          return { text, encoding: 'UTF-8', guessed: /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(text) };
        }
        catch (_) {
          // Statistical detection is uncertain, particularly for short subtitle files.
          // Keep the Arabic-oriented fallback unless the detector has a stronger guess.
          let guess;
          try { guess = detector.detect(bytes.subarray(0, 65536)); } catch (_) { /* use fallback */ }
          encoding = 'windows-1256';
          if (guess && guess.encoding && guess.confidence >= 0.35 && guess.mimeType !== 'application/octet-stream') {
            try { new TextDecoder(guess.encoding); encoding = guess.encoding; } catch (_) { /* unsupported label */ }
          }
          return { text: new TextDecoder(encoding).decode(bytes), encoding: encoding.toUpperCase(), guessed: true };
        }
      }
    }
    return { text: new TextDecoder(encoding, { fatal: true }).decode(bytes), encoding: encoding.toUpperCase() };
  }

  // Also returns how many cue text lines were found so callers can warn when
  // a malformed file silently yields no subtitles.
  function processWithReport(content, format) {
    const kind = (format || '').toLowerCase() || (/^\ufeff?WEBVTT(?:\s|$)/i.test(content) ? 'vtt' : /^\s*\[Script Info\]/im.test(content) ? 'ass' : 'srt');
    if (kind === 'ass') return { text: processASS(content), kind };
    const text = processCues(content, kind === 'vtt');
    const cues = text.match(/^\s*(?:\d{2,}:)?\d{2}:\d{2}[,.]\d{1,3}\s*-->\s*(?:\d{2,}:)?\d{2}:\d{2}[,.]\d{1,3}/gm) || [];
    return { text, kind, cueCount: cues.length };
  }

  function fixSubtitleFile(content, format) {
    return processWithReport(content, format).text;
  }

  const api = { fixText, fixSubtitleFile, processWithReport, decodeAuto };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SubtitleFix = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
