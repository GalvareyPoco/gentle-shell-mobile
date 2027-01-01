import { lookup } from '../../i18n';
import { detailOf, labelsFor } from '../labels';

const KEYS = [
  'native.live.stale',
  'native.live.open',
  'native.live.tasks',
  'native.live.spoken',
  'native.live.spoken_tasks',
  'native.live.detail.working',
  'native.live.detail.needs_approval',
  'native.live.detail.needs_input',
  'native.live.detail.done',
  'native.live.detail.failed',
  'native.live.session',
];

describe('Live Activity words', () => {
  it('every key is in the catalog in English and in Spanish, with the same placeholders', () => {
    const placeholders = (text: string) => (text.match(/\{[a-z_]+\}/gi) ?? []).sort();
    for (const key of KEYS) {
      const en = lookup('en', key);
      const es = lookup('es', key);
      expect([key, typeof en]).toEqual([key, 'string']);
      expect([key, typeof es, es !== en]).toEqual([key, 'string', true]);
      expect([key, placeholders(es!)]).toEqual([key, placeholders(en!)]);
    }
  });

  it('gives the card its words with the placeholders kept, and the detail line per state', () => {
    expect(labelsFor('en')).toEqual({
      working: 'Working',
      needsApproval: 'Needs you',
      needsInput: 'Needs you',
      done: 'Done',
      failed: 'Failed',
      stale: 'Not updated: open Gentle Shell',
      open: 'Open',
      tasks: '{done}/{total} tasks',
      spoken: '{title}: {state}. On {machine}.',
      spokenTasks: '{done} of {total} tasks done.',
    });
    expect(labelsFor('es').tasks).toBe('{done}/{total} tareas');
    expect(detailOf('needsApproval', 'es')).toBe('Abre la sesión para aprobar o rechazar');
    expect(detailOf('working', 'en')).toBe('The agent is working');
  });
});
