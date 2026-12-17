const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fixText, fixSubtitleFile, processWithReport, decodeAuto } = require('../subtitle.js');
const R = '\u202b', P = '\u202c';

test('only RTL text gets an embedding and existing controls are preserved', () => {
  assert.equal(fixText('English 123'), 'English 123');
  assert.equal(fixText('<i>مرحبا Hello 123!</i>'), R + '<i>مرحبا Hello 123!</i>' + P);
  assert.equal(fixText('مرحبا\u200c بالعالم'), R + 'مرحبا\u200c بالعالم' + P);
  assert.equal(fixText('\u2067مرحبا\u2069'), '\u2067مرحبا\u2069');
  assert.equal(fixText(fixText('مرحبا')), fixText('مرحبا'));
});
test('SRT preserves CRLF, timings, indexes, tags, whitespace and already directed text', () => {
  const input = '1\r\n00:00:01,000 --> 00:00:03,000\r\n<i>أهلاً 42</i>\r\nEnglish\r\n\r\n2\r\n00:00:04,000 --> 00:00:05,000\r\n\u202bمرحبا\u202c\r\n';
  const output = input.replace('<i>أهلاً 42</i>', R + '<i>أهلاً 42</i>' + P);
  assert.equal(fixSubtitleFile(input, 'srt'), output);
  assert.equal(fixSubtitleFile(output, 'srt'), output);
});
test('VTT headers, notes, styles, cue settings and identifiers remain intact', () => {
  const input = 'WEBVTT\nKind: captions\nLanguage: ar\n\nNOTE ملاحظة\nنص الملاحظة\n\nSTYLE\n::cue { color: red }\n\nمعرّف\n00:01.000 --> 00:02.000 align:start\nمرحبا <b>world</b>\n\n00:03.000 --> 00:04.000\nأخرى\n';
  const expected = input.replace('مرحبا <b>world</b>', R + 'مرحبا <b>world</b>' + P).replace('أخرى', R + 'أخرى' + P);
  assert.equal(fixSubtitleFile(input, 'vtt'), expected);
});
test('ASS uses events format, preserves metadata, commas, overrides and line breaks', () => {
  const input = '[Script Info]\nTitle: عربي\n[Events]\nFormat: Start, End, Style, Text\nDialogue: 0,1,Default,{\\i1}أهلا, Hello\\Nسطر 2\nComment: 0,1,Default,تعليق\n';
  const expected = input.replace('{\\i1}أهلا, Hello\\Nسطر 2', R + '{\\i1}أهلا, Hello' + P + '\\N' + R + 'سطر 2' + P);
  assert.equal(fixSubtitleFile(input, 'ass'), expected);
  assert.equal(fixSubtitleFile(expected, 'ass'), expected);
  assert.equal(fixSubtitleFile('[Events]\nFormat: Text, Start\nDialogue: عربي,0', 'ass'), '[Events]\nFormat: Text, Start\nDialogue: عربي,0');
});
test('decoding prioritizes valid UTF-8 and detects UTF-16 and Windows-1256', () => {
  assert.equal(decodeAuto(Buffer.from('مرحبا é', 'utf8')).text, 'مرحبا é');
  assert.equal(decodeAuto(Buffer.from('\ufeffمرحبا', 'utf16le')).text, 'مرحبا');
  assert.equal(decodeAuto(Buffer.from('1\n00:00\nمرحبا', 'utf16le')).text, '1\n00:00\nمرحبا');
  assert.equal(decodeAuto(Buffer.from([0xe3, 0xd1, 0xcd, 0xc8, 0xc7])).text, 'مرحبا');
});

test('Unicode bidi classes avoid treating Arabic digits and punctuation as RTL letters', () => {
  assert.equal(fixText('١٢٣، 45'), '١٢٣، 45');
  assert.equal(fixText('😀 English 123'), '😀 English 123');
  assert.equal(fixText('𞤀 123'), R + '𞤀 123' + P);
  assert.equal(fixText('<span title="العربية">English</span>'), '<span title="العربية">English</span>');
});
test('statistical detection handles representative legacy subtitle text and labels guesses', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const arabic = decodeAuto(fs.readFileSync(path.join(__dirname, 'cp1256.bin')));
  const russian = decodeAuto(fs.readFileSync(path.join(__dirname, 'cp1251.bin')));
  assert.equal(arabic.encoding, 'WINDOWS-1256');
  assert.match(arabic.text, /^مرحبا بكم/);
  assert.equal(russian.encoding, 'WINDOWS-1251');
  assert.match(russian.text, /^Это русский/);
  assert.equal(arabic.guessed, true);
  assert.equal(russian.guessed, true);
  assert.throws(() => decodeAuto(Uint8Array.from([255, 254, 0, 0, 65, 0, 0, 0])), /UTF-32/);
});
test('vendored scripts work in a browser-like context without network or CommonJS', () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const path = require('node:path');
  const context = vm.createContext({ TextDecoder, TextEncoder, Uint8Array, ArrayBuffer, atob, console });
  for (const file of ['vendor/bidi.min.js', 'vendor/jschardet.min.js', 'subtitle.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  }
  assert.equal(context.SubtitleFix.fixText('مرحبا 42'), R + 'مرحبا 42' + P);
  assert.match(context.SubtitleFix.decodeAuto(Uint8Array.from([0xe3, 0xd1, 0xcd, 0xc8, 0xc7])).text, /^مرحبا$/);
});

test('accepts common malformed SRT timing without changing the timing lines', () => {
  for (const timestamp of ['00:00:01,05 --> 00:00:02,05', '00:00:01,000-->00:00:02,000', '00:00:01 --> 00:00:02']) {
    const input = `1\r\n${timestamp}\r\nمرحبا\r\n`;
    const expected = input.replace('مرحبا', R + 'مرحبا' + P);
    assert.equal(fixSubtitleFile(input, 'srt'), expected);
    assert.equal(fixSubtitleFile(expected, 'srt'), expected);
  }
});
test('recovers VTT timing after a malformed NOTE but keeps other blocks intact', () => {
  const input = 'WEBVTT\n\nNOTE comment\n00:00:01.000 --> 00:00:02.000\nمرحبا\n';
  assert.equal(fixSubtitleFile(input, 'vtt'), input.replace('مرحبا', R + 'مرحبا' + P));
  const style = 'WEBVTT\n\nSTYLE\n00:00:01.000 --> 00:00:02.000\nمرحبا\n';
  assert.equal(fixSubtitleFile(style, 'vtt'), style);
  const note = 'WEBVTT\n\nNOTE تذكير\nتعليق\n\n00:01.000 --> 00:02.000\nأهلا\n';
  assert.equal(fixSubtitleFile(note, 'vtt'), note.replace('أهلا', R + 'أهلا' + P));
});
test('guesses pure Arabic UTF-16 both byte orders and flags ambiguous text', () => {
  const le = Buffer.from('مرحبا', 'utf16le');
  const be = Buffer.from(le).swap16();
  for (const [bytes, encoding] of [[le, 'UTF-16LE'], [be, 'UTF-16BE']]) {
    const result = decodeAuto(bytes);
    assert.equal(result.text, 'مرحبا');
    assert.equal(result.encoding, encoding);
    assert.equal(result.guessed, true);
  }
  const ascii16 = decodeAuto(Buffer.from('1\n00:00\nمرحبا', 'utf16le'));
  assert.equal(ascii16.guessed, true);
  assert.equal(decodeAuto(Buffer.from('English text')).text, 'English text');
  assert.equal(decodeAuto(Buffer.from('a\x06b')).guessed, true);
  assert.equal(decodeAuto(Buffer.from('مرحبا', 'utf8')).text, 'مرحبا');
  assert.throws(() => decodeAuto(Uint8Array.from([255,254,65])), /encoded data/i);
});

test('recovers VTT timing after the WEBVTT header and reports unparsable files', () => {
  const input = 'WEBVTT\n00:00:01.000 --> 00:00:02.000\nمرحبا\n';
  const expected = input.replace('مرحبا', R + 'مرحبا' + P);
  assert.equal(fixSubtitleFile(input, 'vtt'), expected);
  const report = processWithReport(input, 'vtt');
  assert.equal(report.text, expected);
  assert.equal(report.cueCount, 1);
  assert.equal(processWithReport('WEBVTT\n\nSTYLE\n::cue { color: red }\n\nHello\n', 'vtt').cueCount, 0);
});
