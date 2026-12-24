import { transcriptText } from '../transcript';

const said = (result: string, ...segments: string[]) => ({ result, isAborted: false, segments: segments.map((text) => ({ text })) });

it.each(['[BLANK_AUDIO]', ' (music)', '[Música]', '[ Silence ] '])('drops a segment that is only the marker %s', (marker) => {
  expect(transcriptText(said(marker, marker), 'whisper')).toBe('');
  expect(transcriptText({ result: marker, isAborted: false }, 'whisper')).toBe('');
  expect(transcriptText(said(` Hello.${marker} Bye.`, ' Hello.', marker, ' Bye.'), 'whisper')).toBe('Hello. Bye.');
});

it.each([' Call foo(bar) now', ' (one) and (two)', ' [a] b', ' see [1]'])('keeps brackets inside spoken text: %s', (text) => {
  expect(transcriptText(said(text, text), 'whisper')).toBe(text.trim());
});

it('leaves Parakeet text as it is', () => {
  expect(transcriptText(said(' (music)', ' (music)'), 'parakeet')).toBe('(music)');
});
