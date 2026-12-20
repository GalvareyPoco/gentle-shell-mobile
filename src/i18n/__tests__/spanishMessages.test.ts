import { parsePermission, parseReview, SessionControls, type ControlsPort } from '../../controls/controls';
import { ConversationSession } from '../../conversation/session';
import { confirmRequest, SESSION, snapshot } from '../../conversation/testFixtures';
import { appendReply, assignmentRun, createBot, submitAssignment } from '../../relay/bots';
import { RelayClient } from '../../relay/client';
import { FakeTransport } from '../../relay/fakeTransport';
import { fromNative, type NativeRelayModule } from '../../relay/index';
import type { RelayMessage } from '../../relay/protocol';
import { parseFsFile } from '../../relay/tools';
import { parseConfigState, parseSetConfigResult, writeProblem, type ConfigState } from '../../settings/desktopConfig';
import { MAX_DEPTH, valueSafety } from '../../settings/jsonSafety';
import { parseShellStatus } from '../../settings/shellStatus';
import { FakeClock } from '../../testing/fakeClock';
import { PortRelay } from '../../testing/portRelay';
import { resetLanguageForTest, setLanguageForTest } from '../store';

afterEach(() => resetLanguageForTest());

/** The message `run` fails with, in English and then in Spanish. */
async function both(run: () => unknown): Promise<[string, string]> {
  const failure = async () => {
    try {
      await run();
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    throw new Error('it did not fail');
  };
  setLanguageForTest('en');
  const en = await failure();
  setLanguageForTest('es');
  const es = await failure();
  return [en, es];
}

function client(hello: Record<string, unknown> | null) {
  const clock = new FakeClock();
  const transport = new FakeTransport({ unknownHosts: 'pending' });
  const relay = new RelayClient({ transport, host: 'box', port: 47471, clock, requestTimeoutMs: 5000 });
  relay.start();
  if (hello) transport.connections[transport.connections.length - 1].accept(hello);
  return { relay, clock };
}

describe('connection errors and timeouts', () => {
  it('not connected', async () => {
    expect(await both(() => client(null).relay.list())).toEqual(['not connected', 'sin conexión']);
  });

  it('a request the host never answers', async () => {
    expect(
      await both(() => {
        const { relay, clock } = client({ type: 'hello', version: 1 });
        const answer = relay.browse('/srv');
        clock.advance(5000);
        return answer;
      }),
    ).toEqual(['browse timed out after 5000 ms', 'se agotó el tiempo de espera de browse tras 5000 ms']);
  });

  it('a feature the machine’s server doesn’t offer, named in the language', async () => {
    expect(await both(() => client({ type: 'hello', version: 1 }).relay.fsRead('/a', 10))).toEqual([
      "This machine's server doesn't offer reading files.",
      'El servidor de esta máquina no ofrece la lectura de archivos.',
    ]);
  });

  it('the native bridge’s send errors', async () => {
    const failing = (tag: string, inner?: { reason: string }): NativeRelayModule => ({
      connectTailnet: () => ({
        send: () => {
          throw Object.assign(new Error(`RelayError.${tag}`), { tag, ...(inner ? { inner } : {}) });
        },
        close: () => undefined,
      }),
    });
    const listener = { onConnected: () => undefined, onMessage: () => undefined, onClosed: () => undefined };
    const send = (native: NativeRelayModule) => () => fromNative(native).connectTailnet('box', 1, listener).send({ type: 'list' });
    expect(await both(send(failing('NotConnected')))).toEqual(['the connection is not up yet', 'la conexión todavía no está lista']);
    expect(await both(send(failing('Closed')))).toEqual(['the connection is closed', 'la conexión está cerrada']);
    expect(await both(send(failing('InvalidMessage', { reason: 'expected value' })))).toEqual(['not a JSON object: expected value', 'no es un objeto JSON: expected value']);
  });

  it('a request of a session being detached', async () => {
    expect(
      await both(() => {
        const { relay } = client({ type: 'hello', version: 1 });
        const answer = relay.request('s-1', { type: 'get_state' });
        void relay.detach('s-1').catch(() => undefined);
        return answer;
      }),
    ).toEqual(['the session was detached', 'la sesión se desvinculó']);
  });

  it('an error from the host that names no reason', async () => {
    expect(
      await both(() => {
        const { relay, conn } = toolClient();
        const answer = relay.browse('/srv');
        conn.deliver({ type: 'error', id: conn.sent[conn.sent.length - 1].id });
        return answer;
      }),
    ).toEqual(['the host refused the request', 'el host rechazó la solicitud']);
  });

  it('a file that is not base64', async () => {
    expect(await both(() => parseFsFile({ type: 'fs_read_result', data: '@@@@' }))).toEqual(['the server sent a file that is not base64', 'el servidor envió un archivo que no está en base64']);
  });
});

/** A client whose host offers every tool, and its connection (to answer as the host). */
function toolClient() {
  const clock = new FakeClock();
  const transport = new FakeTransport({ unknownHosts: 'pending' });
  const relay = new RelayClient({ transport, host: 'box', port: 47471, clock });
  relay.start();
  const conn = transport.connections[transport.connections.length - 1];
  conn.accept({ type: 'hello', version: 1, exec: true, botDefinitions: true, botAssignments: true, botAssignmentReplies: true, botAssignmentRuns: true });
  return { relay, conn };
}

/** `call`'s request answered with `answer(id)`, as the host would. */
function answered(call: (relay: RelayClient) => Promise<unknown>, answer: (id: unknown) => RelayMessage) {
  return () => {
    const { relay, conn } = toolClient();
    const result = call(relay);
    conn.deliver(answer(conn.sent[conn.sent.length - 1].id));
    return result;
  };
}

describe('what a tool answer the server sent can’t be read says', () => {
  const BOT = 'a1b2c3d4e5f60718';
  const ASSIGNMENT = '0123456789abcdef';

  it('a bot, an assignment, an assignment run and a reply', async () => {
    expect(await both(answered((r) => createBot(r, { name: 'Docs', instructions: 'x', cwd: '/d' }), (id) => ({ type: 'bot_created', id, bot: {} })))).toEqual([
      'the server sent an invalid bot definition',
      'el servidor envió una definición de bot no válida',
    ]);
    expect(await both(answered((r) => submitAssignment(r, BOT, 'Do it'), (id) => ({ type: 'bot_assignment_submitted', id, assignment: {} })))).toEqual([
      'the server sent an invalid assignment',
      'el servidor envió una asignación no válida',
    ]);
    expect(await both(answered((r) => assignmentRun(r, BOT, ASSIGNMENT, true), (id) => ({ type: 'bot_assignment_run', id, botId: 'ffffffffffffffff', assignmentId: ASSIGNMENT })))).toEqual([
      'the server sent an invalid assignment run',
      'el servidor envió una ejecución de asignación no válida',
    ]);
    expect(await both(answered((r) => appendReply(r, BOT, ASSIGNMENT, 'More'), (id) => ({ type: 'bot_assignment_reply_appended', id, reply: {} })))).toEqual([
      'the server sent an invalid reply',
      'el servidor envió una respuesta no válida',
    ]);
  });

  it('a program that did not run, with no reason from the server', async () => {
    expect(await both(answered((r) => r.exec({ cwd: '/srv', argv: ['git', 'status'] }), (id) => ({ type: 'exec_error', id })))).toEqual(['the program did not run', 'el programa no se ejecutó']);
    // The server's reason, when it gives one, is shown as it is.
    expect(await both(answered((r) => r.exec({ cwd: '/srv', argv: ['nope'] }), (id) => ({ type: 'exec_error', id, error: 'program not found: nope' })))).toEqual([
      'program not found: nope',
      'program not found: nope',
    ]);
  });
});

describe('the session controls’ answers that are not what they should be', () => {
  /** Session controls whose every Desktop write answers `data`. */
  const answering = (data: Record<string, unknown>) => {
    const port: ControlsPort = {
      command: async () => ({}),
      desktopRequest: async () => ({}),
      desktopWrite: async () => data,
      commandWrite: async () => ({}),
    };
    return new SessionControls(port);
  };

  it('a review mode change answered with an unknown status: the error and the sheet’s note', async () => {
    const mode = { effective: 'enabled', source: 'default', scopes: { global: 'unset', clone: 'unset' } };
    const notes: (string | null)[] = [];
    const run = async () => {
      const controls = answering({ status: 'queued', mode });
      try {
        await controls.setReview(true, 'clone');
      } finally {
        notes.push(controls.state.reviewError);
      }
    };
    const expected = [
      'The review mode request failed (Gentle Shell answered with an unknown status: queued.).',
      'La solicitud de modo de revisión falló (Gentle Shell respondió con un estado desconocido: queued.).',
    ];
    expect(await both(run)).toEqual(expected);
    expect(notes).toEqual(expected);
  });

  it('a profile confirmation without its title, message or token', async () => {
    expect(await both(() => answering({ status: 'confirmation_required', confirmation: { token: 'tok' } }).applyProfile('fast'))).toEqual([
      'Gentle Shell sent a confirmation without its title, message or token.',
      'Gentle Shell envió una confirmación sin su título, mensaje o token.',
    ]);
  });
});

describe('an answer to a question that did not land: the error and the question’s note', () => {
  /** Answers the open question, does `then`, and fails as the answer did; the question shows the same words when it opens again (`shown`). */
  const failing = (then: (conv: ConversationSession, clock: FakeClock) => void, shown = true) => async () => {
    const relay = new PortRelay();
    const clock = new FakeClock();
    const conv = new ConversationSession({ relay, session: SESSION, clock, answerTimeoutMs: 5000 });
    conv.start();
    relay.deliver(snapshot({ questions: [confirmRequest] }));
    const done = conv.answer('q-confirm', { confirmed: true });
    then(conv, clock);
    try {
      await done;
    } catch (error) {
      if (shown) expect(conv.view.transcript.questions.find((q) => q.id === 'q-confirm')).toMatchObject({ state: 'open', error: (error as Error).message });
      throw error;
    }
  };

  it('the conversation stopped', async () => {
    expect(await both(failing((conv) => conv.stop()))).toEqual(['conversation stopped', 'la conversación se detuvo']);
  });

  it('answered again', async () => {
    // The question then waits for the second answer (left pending here), so it shows no error.
    const second = (conv: ConversationSession) => void conv.answer('q-confirm', { confirmed: false }).catch(() => undefined);
    expect(await both(failing(second, false))).toEqual(['answered again', 'se respondió de nuevo']);
  });

  it('no answer in time', async () => {
    expect(await both(failing((_conv, clock) => clock.advance(5000)))).toEqual([
      'answer timed out after 5000 ms',
      'se agotó el tiempo de espera de la respuesta tras 5000 ms',
    ]);
  });

  it('the conversation was detached (the app went to the background)', async () => {
    expect(await both(failing((conv) => conv.suspend()))).toEqual(['the conversation was detached', 'la conversación se desvinculó']);
  });
});

describe('a document too deep to check, in the reason nothing is written', () => {
  const deep = '['.repeat(MAX_DEPTH + 1) + ']'.repeat(MAX_DEPTH + 1);

  it('valueSafety names it, and the write guard says it', async () => {
    const problems = async () => {
      throw new Error((valueSafety(deep) ?? []).join('; '));
    };
    expect(await both(problems)).toEqual([`the document nests deeper than ${MAX_DEPTH} levels`, `el documento anida más de ${MAX_DEPTH} niveles`]);
    const guard = async () => {
      const state: ConfigState = {
        store: 'profiles',
        status: 'ok',
        revision: 'v1',
        value: {},
        layers: [],
        writeTargets: [{ target: 'global', status: 'ok', writeRevision: 'r1' }],
        roundTrip: valueSafety(deep),
      };
      throw new Error(writeProblem(state, 'profiles', 'global', 'replace') ?? 'no problem');
    };
    expect(await both(guard)).toEqual([
      `Nothing was written: the document nests deeper than ${MAX_DEPTH} levels in the profiles store would not come back as read through this app, so a write could alter it.`,
      `No se escribió nada: el documento anida más de ${MAX_DEPTH} niveles en el store profiles no volvería tal como se leyó a través de esta app, así que una escritura podría alterarlo.`,
    ]);
  });
});

describe('Gentle Shell protocol errors', () => {
  it('permission and review modes', async () => {
    expect(await both(() => parsePermission({}))).toEqual(['Gentle Shell sent a permission state without its modes.', 'Gentle Shell envió un estado de permisos sin sus modos.']);
    expect(await both(() => parseReview({}))).toEqual(['Gentle Shell sent a review mode it does not define.', 'Gentle Shell envió un modo de revisión que no define.']);
  });

  it('the status Settings shows', async () => {
    expect(await both(() => parseShellStatus(null))).toEqual(['status must be an object', 'status debe ser un objeto']);
    expect(await both(() => parseShellStatus({}))).toEqual(['persona must be text', 'persona debe ser texto']);
    const status = { persona: 'gentleman', devBinary: { state: 'odd' }, assets: {}, modelConfig: {} };
    expect(await both(() => parseShellStatus(status))).toEqual(['devBinary.state must be one of inactive, active, invalid', 'devBinary.state debe ser uno de inactive, active, invalid']);
  });
});

describe('why nothing was written: a store Gentle Shell sent that is not what it should be', () => {
  const store = { store: 'profiles', scope: 'global', readOnly: false, status: 'ok', value: {}, layers: [], writeTargets: [{ target: 'global', status: 'ok', writeRevision: 'r1' }], revision: 'v1' };

  it.each([
    [null, 'config must be an object', 'config debe ser un objeto'],
    [{ store: 'nope' }, 'unknown store nope', 'store desconocido: nope'],
    [{ ...store, scope: 'project' }, 'profiles scope must be global', 'profiles: scope debe ser global'],
    [{ ...store, readOnly: true }, 'profiles readOnly must be false', 'profiles: readOnly debe ser false'],
    [{ ...store, status: 'gone' }, 'status must be ok, missing or invalid', 'status debe ser ok, missing o invalid'],
    [{ ...store, value: null }, 'profiles with status ok must carry a value object', 'profiles con status ok debe traer un objeto value'],
    [{ ...store, layers: null }, 'config has no layers array', 'config no tiene un array layers'],
    [{ ...store, layers: [{}] }, 'a layer needs a source and a status', 'una capa necesita source y status'],
    [{ ...store, writeTargets: null }, 'writable profiles has no writeTargets array', 'profiles se puede escribir pero no tiene un array writeTargets'],
    [{ ...store, writeTargets: [{ target: 'repo', status: 'ok', writeRevision: 'r1' }] }, 'profiles has no write target repo', 'profiles no tiene el destino de escritura repo'],
    [{ ...store, writeTargets: [{ target: 'global', status: 'gone', writeRevision: 'r1' }] }, 'write target status must be ok, missing or invalid', 'el status de un destino de escritura debe ser ok, missing o invalid'],
    [{ ...store, revision: '' }, 'revision must be non-empty text', 'revision debe ser texto no vacío'],
  ])('%j', async (data, en, es) => {
    expect(await both(() => parseConfigState(data, 'profiles'))).toEqual([en, es]);
  });

  it('asked for one store, got another; a read-only store offering targets', async () => {
    expect(await both(() => parseConfigState(store, 'banner'))).toEqual(['asked for banner, got profiles', 'se pidió banner y llegó profiles']);
    const models = { store: 'models', scope: 'global+project', readOnly: true, status: 'missing', layers: [], writeTargets: [], revision: 'v1' };
    expect(await both(() => parseConfigState(models))).toEqual(['read-only models must not offer writeTargets', 'models es de solo lectura y no debe ofrecer writeTargets']);
  });

  it('the answer to a write', async () => {
    const answer = { ...store, writeTarget: 'global', writeRevision: 'r2', changed: true };
    expect(await both(() => parseSetConfigResult(answer, 'profiles'))).toEqual(['writeRevision does not match the global write target', 'writeRevision no coincide con el destino de escritura global']);
    expect(await both(() => parseSetConfigResult({ ...answer, writeRevision: 'r1', changed: 'yes' }, 'profiles'))).toEqual(['changed must be true or false', 'changed debe ser true o false']);
  });
});
