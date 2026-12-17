const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fixText, fixSubtitleFile, decodeAuto } = require('../subtitle.js');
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
