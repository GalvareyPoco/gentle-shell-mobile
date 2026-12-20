import { translate } from '..';

describe('the music player’s text', () => {
  it.each([
    ['native.music.title', 'Music', 'Música'],
    ['native.music.start', 'Start music', 'Empezar la música'],
    ['native.music.refused', 'Only the music player’s own controls can be sent.', 'Solo se pueden enviar los controles del reproductor de música.'],
    ['native.music.close', 'Close the player', 'Cerrar el reproductor'],
  ] as const)('%s', (key, en, es) => {
    expect(translate('en', key, {})).toBe(en);
    expect(translate('es', key, {})).toBe(es);
  });

  it('fills the mood and the piece', () => {
    expect(translate('en', 'native.music.job.composing', { mood: 'rain' })).toBe('Composing \u201crain\u201d…');
    expect(translate('es', 'native.music.now_playing', { name: 'Cafe Rain' })).toBe('Ahora suena Cafe Rain');
  });
});
