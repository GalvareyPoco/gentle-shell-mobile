import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { installedVersion, lastOutputLines, offerFromStatus, parseUpdateStatus, piUpdateAvailable, statusRows, versionsLine } from '../status';

afterEach(() => resetLanguageForTest());

const DATA = {
  refreshed: false,
  offline: false,
  gentleShell: { current: '5.3.0', latest: '5.4.0', channel: 'release', state: 'update_available', command: 'gentle-shell upgrade', checkedAt: '2026-12-20T10:30:00.000Z' },
  pi: { current: '1.6.0', latest: '1.10.0', state: 'update_available', command: 'gentle-shell update', checkedAt: '2026-12-20T10:30:00.000Z' },
  packages: { available: false, items: [], truncated: false, command: 'gentle-shell update --extensions', checkedAt: null },
};

describe('parseUpdateStatus', () => {
  it('reads the desktop’s fields', () => {
    const status = parseUpdateStatus(DATA);
    expect(status.gentleShell).toEqual({ current: '5.3.0', latest: '5.4.0', channel: 'release', state: 'update_available', command: 'gentle-shell upgrade', checkedAt: '2026-12-20T10:30:00.000Z' });
    expect(status.pi.latest).toBe('1.10.0');
  });

  it('refuses what isn’t an update status', () => {
    expect(() => parseUpdateStatus(null)).toThrow();
    expect(() => parseUpdateStatus({ ...DATA, gentleShell: { ...DATA.gentleShell, channel: 'nightly' } })).toThrow();
    expect(() => parseUpdateStatus({ ...DATA, pi: { ...DATA.pi, state: 'fine' } })).toThrow();
  });
});

describe('the rows (status.rs status_rows)', () => {
  it('reads Versions, Channel, Gentle Shell, Update command, Pi and Last checked, as the desktop', () => {
    const status = parseUpdateStatus(DATA);
    expect(versionsLine(status)).toBe('gentle-shell 5.3.0 · pi 1.6.0');
    expect(statusRows(status)).toEqual([
      ['Channel', 'release'],
      ['Gentle Shell', '5.4.0 is available'],
      ['Update command', 'gentle-shell upgrade'],
      ['Pi', '1.10.0 is available (you have 1.6.0) · run `gentle-shell update`'],
      ['Last checked', '2026-12-20 10:30 UTC'],
    ]);
  });

  it('in Spanish, with the desktop’s words', () => {
    setLanguageForTest('es');
    expect(statusRows(parseUpdateStatus(DATA))).toEqual([
      ['Canal', 'release'],
      ['Gentle Shell', '5.4.0 está disponible'],
      ['Comando de actualización', 'gentle-shell upgrade'],
      ['Pi', '1.10.0 está disponible (tienes 1.6.0) · ejecuta `gentle-shell update`'],
      ['Última revisión', '2026-12-20 10:30 UTC'],
    ]);
  });

  it('never says up to date for unknown, and says why', () => {
    const status = parseUpdateStatus({
      ...DATA,
      gentleShell: { ...DATA.gentleShell, state: 'unknown', latest: null, checkedAt: null },
      pi: { ...DATA.pi, state: 'unknown', latest: null, checkedAt: null },
    });
    expect(statusRows(status)).toEqual([
      ['Channel', 'release'],
      ['Gentle Shell', 'not checked yet'],
      ['Update command', 'gentle-shell upgrade'],
      ['Pi', 'not checked yet'],
    ]);
    const shellOnly = parseUpdateStatus({ ...DATA, pi: { ...DATA.pi, state: 'unknown', latest: null, checkedAt: null } });
    expect(statusRows(shellOnly)[3]).toEqual(['Pi', 'not checked: Gentle Shell checks Pi only on bundled installs']);
    const offline = parseUpdateStatus({ ...DATA, offline: true, gentleShell: { ...DATA.gentleShell, state: 'unknown' } });
    expect(statusRows(offline)[1]).toEqual(['Gentle Shell', 'not checked: Gentle Shell is offline (PI_OFFLINE)']);
  });

  it('a gentle-ai install says gentle-ai updates it', () => {
    const status = parseUpdateStatus({ ...DATA, gentleShell: { ...DATA.gentleShell, channel: 'gentle-ai-managed' } });
    expect(statusRows(status).slice(0, 2)).toEqual([
      ['Channel', 'managed by gentle-ai'],
      ['Gentle Shell', 'updated by gentle-ai'],
    ]);
    expect(offerFromStatus(status, null)).toBeNull();
    expect(piUpdateAvailable(status)).toBe(false);
  });

  it('names unknown versions when the Shell doesn’t say them', () => {
    const status = parseUpdateStatus({ ...DATA, gentleShell: { ...DATA.gentleShell, current: null }, pi: { ...DATA.pi, current: null } });
    expect(versionsLine(status)).toBe('unknown');
  });
});

describe('the offer (status.rs offer_from_status)', () => {
  it('offers a newer stable release on a release install, with its release notes', () => {
    expect(offerFromStatus(parseUpdateStatus(DATA), null)).toEqual({
      current: '5.3.0',
      latest: '5.4.0',
      notesUrl: 'https://github.com/Gentleman-Programming/gentle-shell/releases/tag/v5.4.0',
    });
  });

  it('offers nothing for a skipped version, a main install, or a version that isn’t newer', () => {
    const status = parseUpdateStatus(DATA);
    expect(offerFromStatus(status, '5.4.0')).toBeNull();
    expect(offerFromStatus(status, '5.3.9')).not.toBeNull();
    expect(offerFromStatus(parseUpdateStatus({ ...DATA, gentleShell: { ...DATA.gentleShell, channel: 'main' } }), null)).toBeNull();
    expect(offerFromStatus(parseUpdateStatus({ ...DATA, gentleShell: { ...DATA.gentleShell, latest: '5.3.0' } }), null)).toBeNull();
    expect(offerFromStatus(parseUpdateStatus({ ...DATA, gentleShell: { ...DATA.gentleShell, latest: '5.4.0-rc.1' } }), null)).toBeNull();
    expect(offerFromStatus(parseUpdateStatus({ ...DATA, gentleShell: { ...DATA.gentleShell, latest: '5.4.0/../../x' } }), null)).toBeNull();
  });

  it('offers Pi when the Shell says a newer one exists', () => {
    expect(piUpdateAvailable(parseUpdateStatus(DATA))).toBe(true);
    expect(piUpdateAvailable(parseUpdateStatus({ ...DATA, pi: { ...DATA.pi, state: 'up_to_date' } }))).toBe(false);
  });
});

describe('the result', () => {
  it('keeps the last eight lines that say something', () => {
    const text = ['a', '', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', '  ', ''].join('\n');
    expect(lastOutputLines(text)).toEqual(['b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']);
  });

  it('names the version the upgrade installed, else the one offered', () => {
    expect(installedVersion("Upgraded to Gentle Shell 5.4.0 with Pi 1.6.0 (from 5.3.0-1.6.0). Run 'gentle-shell upgrade --rollback' to switch back.", '5.3.9')).toBe('5.4.0');
    expect(installedVersion('done', '5.4.0')).toBe('5.4.0');
  });
});
