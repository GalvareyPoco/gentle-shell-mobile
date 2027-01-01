import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { chatKey, ChatWorks } from '../../conversation/chatWork';
import { DRAFTS_KEY } from '../../conversation/drafts';
import type { PickedImage } from '../../conversation/ui/images';
import { MemoryStorage } from '../../machines/store';
import { bench, card, field, home, press, s } from '../../testing/center/testBench';
import { pump } from '../../testing/relayHarness';
import { mountShell } from '../../testing/shell/testShell';
import { restoreWindow, setWindow } from '../../testing/shell/testWindow';
import { createCenter } from '../context';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';

let mockDrafts: ChatWorks<PickedImage>;
jest.mock('../../conversation/ui/appChats', () => ({ appChats: () => mockDrafts }));
jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const key = (id: string) => chatKey('box:47471', id);
const SESSIONS = () => [s('form', 'Fix the form', 'idle'), s('docs', 'Write the docs', 'idle'), s('calm', 'Quiet one', 'idle')];

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  resetLanguageForTest();
  await restoreWindow();
});

async function app(storage = new MemoryStorage(), sessions = SESSIONS()) {
  mockDrafts = new ChatWorks<PickedImage>({ storage });
  await mockDrafts.load();
  const env = await bench(sessions);
  stop = env.stop;
  const mounted = await mountShell(env.fleet, undefined, undefined, undefined, { kept: createCenter(new MemoryStorage()) });
  const ends = async () => {
    await mockDrafts.flush();
    await mounted.unmount();
    await act(async () => env.stop());
  };
  return { ...env, ...mounted, storage, ends };
}

const wrote = async (id: string, text: string) => {
  await act(async () => mockDrafts.chat(key(id)).write(text));
};
const offer = () => screen.queryByTestId('draft-offer');
const inOffer = () => within(screen.getByTestId('draft-offer'));
const goneBut = (...ids: string[]) => SESSIONS().filter(({ id }) => ids.includes(id));

describe('the draft of a session that disappears', () => {
  it('is never joined to what is written for a new session, and is offered with its title', async () => {
    const env = await app();
    await fireEvent.changeText(field(), 'Mine');
    await wrote('form', 'For the form');
    await env.change('form', null);
    expect(field().props.value).toBe('Mine');
    expect(inOffer().getByText('Draft of “Fix the form”')).toBeTruthy();
    expect(inOffer().getByText('For the form')).toBeTruthy();
    await press(within(home()).getByRole('button', { name: 'Send' }));
    expect(env.prompts()).toEqual(['Mine']);
  });

  describe('says where it comes from, and where it would go when that is another place', () => {
    const inDocs = () => [s('form', 'Fix the form', 'idle', { cwd: '/home/me/docs' }), s('calm', 'Quiet one', 'idle')];
    const GOES = 'If you restore it, it goes to a new session in shop.';
    const target = () => within(home()).getByTestId('center-target').props.accessibilityLabel as string;

    it('a draft of docs over a field for shop, whose destination stays', async () => {
      const env = await app(new MemoryStorage(), inDocs());
      await press(within(home()).getByTestId('center-target'));
      await press(screen.getByLabelText('New session in shop'));
      await wrote('form', 'For the form');
      await env.change('form', null);
      expect(inOffer().getByText('From docs')).toBeTruthy();
      expect(inOffer().getByText(GOES)).toBeTruthy();
      await press(inOffer().getByRole('button', { name: 'Restore' }));
      expect(target()).toBe('New session in shop');
      expect(field().props.value).toBe('For the form');
    });

    it('a draft of shop over a field for shop says only where it is from', async () => {
      const env = await app();
      await wrote('form', 'For the form');
      await env.change('form', null);
      expect(inOffer().getByText('From shop')).toBeTruthy();
      expect(inOffer().queryByText(GOES)).toBeNull();
    });

    it('also after a restart, and in New session', async () => {
      const first = await app(new MemoryStorage(), inDocs());
      await wrote('form', 'For the form');
      await first.ends();
      await app(first.storage, goneBut('calm'));
      expect(inOffer().getByText('From docs')).toBeTruthy();
      await press(within(home()).getByTestId('center-target'));
      await press(screen.getByRole('button', { name: 'Choose a folder' }));
      expect(inOffer().getByText('From docs')).toBeTruthy();
      expect(inOffer().getByText(GOES)).toBeTruthy();
    });
  });

  it('closed with another one: the line names both', async () => {
    const env = await app();
    await wrote('form', 'For the form');
    await wrote('docs', 'For the docs');
    await act(async () => env.host.setSessions(env.host.sessions.filter(({ id }) => id === 'calm')));
    await pump();
    expect(within(home()).getByTestId('center-note')).toHaveTextContent('These sessions closed: “Fix the form”, “Write the docs”.');
  });

  it('goes to the empty field when it is restored, once', async () => {
    const env = await app();
    await wrote('form', 'For the form');
    await env.change('form', null);
    expect(field().props.value).toBe('');
    await press(inOffer().getByRole('button', { name: 'Restore' }));
    expect(field().props.value).toBe('For the form');
    expect(offer()).toBeNull();
    expect(env.prompts()).toEqual([]);
  });

  it('can’t be restored over another text, which stays', async () => {
    const env = await app();
    await fireEvent.changeText(field(), 'Mine');
    await wrote('form', 'For the form');
    await env.change('form', null);
    expect(inOffer().getByRole('button', { name: 'Restore' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(inOffer().getByText('Send or clear what you wrote to restore it.')).toBeTruthy();
    await press(inOffer().getByRole('button', { name: 'Restore' }));
    expect(field().props.value).toBe('Mine');
    await fireEvent.changeText(field(), '');
    await press(inOffer().getByRole('button', { name: 'Restore' }));
    expect(field().props.value).toBe('For the form');
  });

  it('is not offered again once discarded, nor after the app starts again', async () => {
    const first = await app();
    await wrote('form', 'For the form');
    await first.change('form', null);
    await press(inOffer().getByRole('button', { name: 'Discard' }));
    expect([offer(), field().props.value]).toEqual([null, '']);
    await first.ends();
    await app(first.storage, goneBut('docs', 'calm'));
    expect([offer(), field().props.value]).toEqual([null, '']);
  });

  it('is offered apart from another one’s, one after the other', async () => {
    const env = await app();
    await wrote('form', 'For the form');
    await wrote('docs', 'For the docs');
    await env.change('form', null);
    await env.change('docs', null);
    expect(screen.getAllByTestId('draft-offer')).toHaveLength(1);
    expect(inOffer().getByText('For the form')).toBeTruthy();
    await press(inOffer().getByRole('button', { name: 'Discard' }));
    expect(inOffer().getByText('Draft of “Write the docs”')).toBeTruthy();
    expect(inOffer().getByText('For the docs')).toBeTruthy();
  });

  it('closed while the app was: keeps its title, and waits until it is decided', async () => {
    const first = await app();
    await wrote('form', 'For the form');
    await first.ends();
    const second = await app(first.storage, goneBut('calm'));
    expect(inOffer().getByText('Draft of “Fix the form”')).toBeTruthy();
    await second.ends();
    await app(first.storage, goneBut('calm'));
    expect(inOffer().getByText('Draft of “Fix the form”')).toBeTruthy();
    expect(field().props.value).toBe('');
  });

  it('stored by an earlier version, without a title, is read and offered', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(DRAFTS_KEY, JSON.stringify([{ key: key('old'), text: 'Written in 0.1.7', editedAt: 1 }]));
    await app(storage);
    expect(inOffer().getByText('Draft of a closed session')).toBeTruthy();
    expect(inOffer().getByText('Written in 0.1.7')).toBeTruthy();
  });

  it('is offered in New session too', async () => {
    const env = await app();
    await wrote('form', 'For the form');
    await env.change('form', null);
    await press(within(home()).getByTestId('center-target'));
    await press(screen.getByRole('button', { name: 'Choose a folder' }));
    await press(inOffer().getByRole('button', { name: 'Restore' }));
    expect(screen.getByLabelText('First message').props.value).toBe('For the form');
    expect(offer()).toBeNull();
  });

  it('chosen as it closes: the field is the new session’s, with nothing of it', async () => {
    const env = await app();
    await press(within(home()).getByTestId('center-target'));
    await press(screen.getByLabelText(/^Fix the form/));
    await fireEvent.changeText(field(), 'For the form');
    await env.change('form', null);
    expect(field().props.value).toBe('');
    expect(within(home()).getByTestId('center-note')).toHaveTextContent('The session “Fix the form” closed.');
    expect(inOffer().getByText('For the form')).toBeTruthy();
  });

  it('is offered in a wide window too', async () => {
    await setWindow(1300);
    const env = await app();
    await wrote('form', 'For the form');
    await env.change('form', null);
    await press(inOffer().getByRole('button', { name: 'Restore' }));
    expect(field().props.value).toBe('For the form');
  });

  it('says it in Spanish', async () => {
    setLanguageForTest('es');
    const env = await app();
    await wrote('form', 'Para el formulario');
    await env.change('form', null);
    expect(inOffer().getByText('Borrador de “Fix the form”')).toBeTruthy();
    for (const name of ['Recuperar', 'Descartar']) expect(inOffer().getByRole('button', { name })).toBeTruthy();
  });
});

it('a draft of a session that is there is offered to nobody', async () => {
  const env = await app();
  await wrote('form', 'For the form');
  await env.change('form', { state: 'working' });
  expect(offer()).toBeNull();
  await press(card('Fix the form'));
  expect(mockDrafts.chat(key('form')).draft?.text).toBe('For the form');
});
