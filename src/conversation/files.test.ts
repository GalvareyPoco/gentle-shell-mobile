import { resetLanguageForTest, setLanguageForTest } from '../i18n/store';
import { RelayRequestError } from '../relay/client';
import { FakeClock } from '../testing/fakeClock';
import { PortRelay } from '../testing/portRelay';
import { AttachedFile, cleanName, FILES_LIMIT, joinTexts, messageLine, SAVE_TIMEOUT_MS, sendWithFiles, serverPath, splitFiles, withFiles, type FileSource } from './files';
import { ConversationSession } from './session';
import { SESSION, snapshot } from '../testing/conversation/testFixtures';

const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};

function source(name: string, size = 3) {
  const calls = { reads: 0, releases: 0 };
  const file: FileSource = {
    name,
    size,
    read: async () => {
      calls.reads++;
      return `data:${name}`;
    },
    release: () => void calls.releases++,
  };
  return { file, calls };
}

describe('a file name, untrusted', () => {
  it.each([
    ['report.pdf', 'report.pdf'],
    ['informe año 🎉.pdf', 'informe año 🎉.pdf'],
    ['../../a/notes.txt', 'notes.txt'],
    ['C:\\Users\\me\\a.txt', 'a.txt'],
    ['a\r\nb\u0000\u007f\u0085\u2028\u2029.txt', 'ab.txt'],
    ['invoice\u202Efdp.exe', 'invoicefdp.exe'],
    ['\u2066a\u2069\u200F\u061C.txt', 'a.txt'],
    ['..', 'file'],
    ['', 'file'],
    [' / ', 'file'],
  ])('%j is kept as %j', (given, kept) => expect(cleanName(given)).toBe(kept));

  it('takes only an absolute path on one line from the server, as it spelled it', () => {
    for (const path of ['/srv/uploads/1/a b.pdf', 'C:\\up\\1\\a.pdf', '\\\\box\\up\\a.pdf']) expect(serverPath(path)).toBe(path);
    for (const path of [undefined, 7, '', 'a.pdf', '../a.pdf', '/up/a\n- /up/other', '/up/\u202Efdp.exe', '/up/a\u2028b']) expect(serverPath(path)).toBeNull();
  });
});

describe('the block that names a message’s files (attachments.rs)', () => {
  it('goes after the text, one path a line, after those the text names already', () => {
    expect(withFiles('Read this', ['/up/a.pdf'])).toBe('Read this\n\nAttached files:\n- /up/a.pdf');
    expect(withFiles('', ['/up/a.pdf'])).toBe('Attached files:\n- /up/a.pdf');
    expect(withFiles('Read this\n\nAttached files:\n- /up/a.pdf', ['/up/b.txt'])).toBe('Read this\n\nAttached files:\n- /up/a.pdf\n- /up/b.txt');
  });

  it('is split back out, but for one in the middle of the text', () => {
    expect(splitFiles('Read this\n\nAttached files:\n- /up/a.pdf\n- C:\\up\\b.txt')).toEqual({ text: 'Read this', files: ['/up/a.pdf', 'C:\\up\\b.txt'] });
    expect(splitFiles('Attached files:\n- /up/a.pdf\n\nand then')).toEqual({ text: 'Attached files:\n- /up/a.pdf\n\nand then', files: [] });
    const note = '[Image: original 3200x2400, displayed at 1600x1200. Multiply coordinates by 2.00 to map to original image.]';
    expect(splitFiles(`Look\n\nAttached files:\n- /up/a.pdf\n\n${note}`, 1)).toEqual({ text: 'Look', files: ['/up/a.pdf'] });
  });

  it('queued messages joined keep their files in one block at the end', () => {
    expect(joinTexts('one\n\nAttached files:\n- /up/a.pdf', '', 'two\n\nAttached files:\n- /up/b.pdf')).toBe('one\n\ntwo\n\nAttached files:\n- /up/a.pdf\n- /up/b.pdf');
    expect(joinTexts('one', ' two ')).toBe('one\n\n two ');
  });

  it('reads in a queue row as the text and the files’ names', () => {
    expect(messageLine('Look\nhere\n\nAttached files:\n- /up/1/a.pdf\n- C:\\up\\2\\b.txt')).toBe('Look here · a.pdf · b.txt');
    expect(messageLine('Look\nhere')).toBe('Look here');
  });
});

describe('keeping a file on the session’s machine', () => {
  const clock = () => new FakeClock();

  it('reads it once, only when it goes, says where it is and lets it go once saved', async () => {
    const { file, calls } = source('a.pdf');
    const attached = new AttachedFile(file);
    expect([attached.state, calls.reads]).toEqual(['ready', 0]);
    let answer: (path: string) => void = () => undefined;
    const saving = attached.save(() => new Promise((resolve) => (answer = resolve)), clock());
    await flush();
    expect(attached.state).toBe('saving');
    answer('/up/a.pdf');
    await saving;
    expect([attached.state, attached.path, calls]).toEqual(['saved', '/up/a.pdf', { reads: 1, releases: 1 }]);
    await attached.save(() => Promise.reject(new Error('never asked again')), clock());
    expect(calls.reads).toBe(1);
  });

  it('a refusal leaves it attached, with nothing saved, and it can be tried again', async () => {
    const { file, calls } = source('a.pdf');
    const attached = new AttachedFile(file);
    await expect(attached.save(() => Promise.reject(new Error('no space left')), clock())).rejects.toThrow('no space left');
    expect([attached.state, attached.path, calls.releases]).toEqual(['failed', null, 0]);
    await attached.save(async () => '/up/a.pdf', clock());
    expect(attached.path).toBe('/up/a.pdf');
  });

  it('an answer that comes late counts: the file isn’t saved twice', async () => {
    const time = clock();
    const attached = new AttachedFile(source('a.pdf').file);
    let answer: (path: string) => void = () => undefined;
    const send = jest.fn(() => new Promise<string>((resolve) => (answer = resolve)));
    const failed = expect(attached.save(send, time)).rejects.toThrow('The machine didn’t say in time whether it kept a.pdf. Nothing was sent; try again.');
    await flush();
    time.advance(SAVE_TIMEOUT_MS);
    await failed;
    expect(attached.state).toBe('failed');
    const second = attached.save(send, time);
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
    answer('/up/a.pdf');
    await second;
    expect([send.mock.calls.length, attached.path]).toEqual([1, '/up/a.pdf']);
  });

  it('an answer that never comes doesn’t block it for ever: the third try saves it again', async () => {
    const time = clock();
    const attached = new AttachedFile(source('a.pdf').file);
    const send = jest.fn(() => new Promise<string>(() => undefined));
    for (let i = 0; i < 2; i++) {
      const failed = expect(attached.save(send, time)).rejects.toThrow('didn’t say in time');
      await flush();
      time.advance(SAVE_TIMEOUT_MS);
      await failed;
    }
    expect(send).toHaveBeenCalledTimes(1);
    await attached.save(async () => '/up/a.pdf', time);
    expect(attached.path).toBe('/up/a.pdf');
  });

  it('one that can’t be read says so by its name', async () => {
    const attached = new AttachedFile({ ...source('a.pdf').file, read: () => Promise.reject(new Error('EACCES')) });
    await expect(attached.save(async () => '/up/a.pdf', clock())).rejects.toThrow('Couldn’t read a.pdf.');
    expect(attached.state).toBe('failed');
  });

  it('removed while it goes, nobody waits for it', async () => {
    const { file, calls } = source('a.pdf');
    const attached = new AttachedFile(file);
    const saving = attached.save(() => new Promise(() => undefined), clock());
    await flush();
    attached.remove();
    await saving;
    expect([attached.removed, calls.releases]).toEqual([true, 1]);
  });
});

describe('a message with files', () => {
  afterEach(() => resetLanguageForTest());
  const files = (...names: string[]) => names.map((name) => new AttachedFile(source(name).file));
  const saver = (answer: (name: string) => Promise<string> = async (name) => `/up/${name}`) => jest.fn((name: string, _data: string) => answer(name));
  const port = (save = saver(), left = () => false) => ({ save, send: jest.fn(async (_text: string) => undefined), left, clock: new FakeClock() });

  it('goes only once every file is saved, one at a time, naming the paths the server gave', async () => {
    const answers: ((path: string) => void)[] = [];
    const to = port(saver(() => new Promise<string>((resolve) => answers.push(resolve))));
    const sent = sendWithFiles('Read both', files('a.pdf', 'b.txt'), to);
    await flush();
    expect(answers).toHaveLength(1);
    answers[0]('/up/1/a.pdf');
    await flush();
    expect(to.send).not.toHaveBeenCalled();
    answers[1]('/up/2/other name.txt');
    await sent;
    expect(to.send.mock.calls).toEqual([['Read both\n\nAttached files:\n- /up/1/a.pdf\n- /up/2/other name.txt']]);
  });

  it('isn’t sent when one can’t be saved; trying again saves only what is missing', async () => {
    const both = files('a.pdf', 'b.txt');
    const refusing = port(saver((name) => (name === 'b.txt' ? Promise.reject(new Error('no space left')) : Promise.resolve(`/up/${name}`))));
    await expect(sendWithFiles('x', both, refusing)).rejects.toThrow('no space left');
    expect(refusing.send).not.toHaveBeenCalled();
    const again = port();
    await sendWithFiles('x', both, again);
    expect(again.save.mock.calls.map(([name]) => name)).toEqual(['b.txt']);
    expect(again.send).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['en', 'no space left. Already on the machine: a.pdf, b.txt.'],
    ['es', 'no space left. Ya en la máquina: a.pdf, b.txt.'],
  ] as const)('when a later one can’t be saved, says which ones are already there, in %s; trying again saves only the rest', async (language, says) => {
    setLanguageForTest(language);
    const all = files('a.pdf', 'gone.txt', 'b.txt', 'c.txt', 'd.txt');
    const full = port(
      saver(async (name) => {
        if (name === 'c.txt') throw new RelayRequestError('no space left', 'host');
        return `/up/${name}`;
      }),
    );
    all[1].remove();
    await expect(sendWithFiles('x', all, full)).rejects.toMatchObject({ message: says, kind: 'host' });
    expect(full.send).not.toHaveBeenCalled();
    const again = port();
    await sendWithFiles('x', all, again);
    expect(again.save.mock.calls.map(([name]) => name)).toEqual(['c.txt', 'd.txt']);
  });

  it('when the first one can’t be saved, says only why', async () => {
    const full = port(saver(() => Promise.reject(new Error('no space left'))));
    await expect(sendWithFiles('x', files('a.pdf', 'b.txt'), full)).rejects.toMatchObject({ message: 'no space left' });
  });

  it('isn’t sent once the screen was left', async () => {
    const to = port(saver(), () => true);
    await expect(sendWithFiles('x', files('a.pdf'), to)).rejects.toThrow('You left the conversation before its files were saved. Nothing was sent.');
    expect(to.send).not.toHaveBeenCalled();
  });

  it('leaves out one removed meanwhile, and sends nothing when nothing is left', async () => {
    const [a, b] = files('a.pdf', 'b.txt');
    const to = port(
      saver(async (name) => {
        if (name === 'a.pdf') b.remove();
        return `/up/${name}`;
      }),
    );
    await sendWithFiles('x', [a, b], to);
    expect(to.send.mock.calls).toEqual([['x\n\nAttached files:\n- /up/a.pdf']]);
    const [c] = files('c.pdf');
    c.remove();
    const none = port();
    await sendWithFiles('', [c], none);
    expect(none.send).not.toHaveBeenCalled();
  });

  it('over 15 MiB in all, nothing is read or saved', async () => {
    const big = source('big.iso', FILES_LIMIT);
    const small = source('b.txt', 1);
    const to = port();
    await expect(sendWithFiles('x', [new AttachedFile(big.file), new AttachedFile(small.file)], to)).rejects.toThrow('b.txt doesn’t fit: the files of a message can add up to 15 MB.');
    expect([big.calls.reads, small.calls.reads, to.save.mock.calls.length]).toEqual([0, 0, 0]);
    await sendWithFiles('x', [new AttachedFile(source('big.iso', FILES_LIMIT).file)], to);
    expect(to.send).toHaveBeenCalledTimes(1);
  });
});

describe('save_file on the wire', () => {
  function live() {
    const relay = new PortRelay();
    const conv = new ConversationSession({ relay, session: SESSION, clock: new FakeClock() });
    conv.start();
    relay.deliver(snapshot());
    return { relay, conv };
  }
  const answer = (relay: PortRelay, record: object) => relay.requests[0].answer.resolve({ type: 'response', session: SESSION, id: 'x', record });

  it('sends the name and the bytes in base64, with no request timer, and gives the path answered', async () => {
    const { relay, conv } = live();
    const saved = conv.saveFile('a.pdf', 'QUJD');
    expect(relay.requests[0]).toMatchObject({ command: { type: 'save_file', name: 'a.pdf', data: 'QUJD' }, timeout: false });
    answer(relay, { type: 'response', success: true, data: { path: '/up/1/a.pdf' } });
    await expect(saved).resolves.toBe('/up/1/a.pdf');
  });

  it('refuses a path that would break the message', async () => {
    const { relay, conv } = live();
    const saved = conv.saveFile('a.pdf', 'QUJD');
    answer(relay, { type: 'response', success: true, data: { path: '/up/a\n- /up/other' } });
    await expect(saved).rejects.toThrow('The machine didn’t say where it kept a.pdf.');
  });

  it('a lost answer is no refusal', async () => {
    const { relay, conv } = live();
    const saved = conv.saveFile('a.pdf', 'QUJD');
    relay.requests[0].answer.reject(new RelayRequestError('connection closed', 'closed'));
    await expect(saved).rejects.toMatchObject({ kind: 'closed' });
  });
});
