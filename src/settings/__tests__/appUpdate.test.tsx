import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { MemoryStorage } from '../../machines/store';
import { fakeGithub, fakeUpdates, RELEASE_BUILD, releaseAnswer } from '../../testing/updates/testReleases';
import { AppUpdateSection } from '../AppUpdateSection';

const press = (name: string) => act(async () => void fireEvent.press(screen.getByRole('button', { name })));

async function mounted(options: Parameters<typeof fakeUpdates>[0] = {}) {
  const env = fakeUpdates(options);
  await env.updates.start();
  await render(<AppUpdateSection updates={env.updates} />);
  return env;
}

describe('Settings › Updates, the app itself', () => {
  it('shows the installed version and the newer one with the notice’s card', async () => {
    await mounted();
    expect(screen.getByLabelText('Version: 0.1.5')).toBeTruthy();
    expect(screen.getByText('Gentle Shell Mobile 0.1.6 is available')).toBeTruthy();
    expect(screen.getByText('you have 0.1.5 · 78 MB')).toBeTruthy();
    for (const name of ["What's new", 'Skip this version', 'Download']) expect(screen.getByRole('button', { name })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Later' })).toBeNull();
  });

  it('Check for updates says it is checking, once, and then the latest or the failure', async () => {
    const env = await mounted({ github: fakeGithub(releaseAnswer('0.1.5')) });
    expect(screen.queryByText("You're on the latest release.")).toBeNull();
    env.github.hold = true;
    await press('Check for updates');
    expect(screen.getByText('Checking GitHub for a newer release…')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Check for updates' })).toBeDisabled();
    await press('Check for updates');
    expect(env.github.asked).toHaveLength(2);
    await act(async () => env.github.release());
    expect(screen.getByText("You're on the latest release.")).toBeTruthy();
    env.github.hold = false;
    env.github.answer = new Error('offline');
    await press('Check for updates');
    expect(screen.getByText('Couldn’t check for updates. Try again in a while.')).toBeTruthy();
  });

  it('a skipped version says so, and a check shows it again', async () => {
    await mounted();
    await press('Skip this version');
    expect(screen.queryByText('Gentle Shell Mobile 0.1.6 is available')).toBeNull();
    expect(screen.getByText('Skipping 0.1.6. Check for updates to see it again.')).toBeTruthy();
    await press('Check for updates');
    expect(screen.getByText('Gentle Shell Mobile 0.1.6 is available')).toBeTruthy();
  });

  it('says a skip that couldn’t be kept', async () => {
    const storage = new MemoryStorage();
    await mounted({ storage });
    storage.setItem = async () => {
      throw new Error('disk full');
    };
    await press('Skip this version');
    expect(screen.getByText('Could not remember the skip: disk full')).toBeTruthy();
    expect(screen.getByText('Gentle Shell Mobile 0.1.6 is available')).toBeTruthy();
  });

  it('has the switch of the automatic check', async () => {
    const env = await mounted();
    const toggle = () => screen.getByRole('switch', { name: 'Check automatically' });
    expect(toggle()).toBeChecked();
    await act(async () => void fireEvent.press(toggle()));
    expect(toggle()).not.toBeChecked();
    expect(env.updates.view().automatic).toBe(false);
  });

  it('on a development build only says so', async () => {
    await mounted({ build: { ...RELEASE_BUILD, release: false } });
    expect(screen.getByLabelText('Version: 0.1.5 (development build)')).toBeTruthy();
    expect(screen.getByText('Development build: automatic update checks are off.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('is not there on iOS or in the demo', async () => {
    await mounted({ build: null });
    expect(screen.toJSON()).toBeNull();
  });
});
