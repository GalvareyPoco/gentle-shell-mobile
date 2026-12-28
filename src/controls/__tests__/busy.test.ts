import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { DesktopRequestError } from '../../relay/desktop';
import { SessionControls, type ControlsPort } from '../controls';
import { message } from '../sheets/parts';

afterEach(() => resetLanguageForTest());

const SWITCHING = new DesktopRequestError('A session switch is in progress; retry after it answers', 'session_switching');
const APPLYING = new DesktopRequestError('A profile apply is in progress', 'profile_apply_busy');

function controls(error: Error) {
  const fail = jest.fn(async () => Promise.reject(error));
  return new SessionControls({ command: fail, desktopRequest: fail, desktopWrite: fail, commandWrite: fail } as unknown as ControlsPort);
}

describe('a request refused only for now', () => {
  it.each([
    ['en', 'This session is changing its conversation. Try again once it shows.', 'Not applied: Gentle Shell is applying a profile right now. Try again once it finishes.'],
    ['es', 'Esta sesión está cambiando de conversación. Inténtalo de nuevo cuando aparezca.', 'No se aplicó: Gentle Shell está aplicando un perfil ahora mismo. Inténtalo de nuevo cuando termine.'],
  ] as const)('says why and to try again, in %s', async (language, switching, applying) => {
    setLanguageForTest(language);
    const c = controls(SWITCHING);
    await expect(c.setPermission('auto')).rejects.toThrow(switching);
    await expect(c.setReview(true, 'clone')).rejects.toThrow(switching);
    expect(c.state.reviewError).toBe(switching);
    await expect(c.applyProfile('fast')).rejects.toThrow(switching);
    await expect(c.cancelJob('job-1')).rejects.toThrow(switching);
    await expect(controls(APPLYING).applyProfile('fast')).rejects.toThrow(applying);
    expect(message(SWITCHING)).toBe(switching);
  });

  it('does not take the control away as a session that doesn’t offer it would', async () => {
    const c = controls(SWITCHING);
    await c.readJobs();
    expect(c.state.jobs).toEqual({ status: 'unknown' });
    const refused = controls(new DesktopRequestError('not here', 'unsupported_method'));
    await refused.readJobs();
    expect(refused.state.jobs).toEqual({ status: 'refused' });
  });
});
