import type { CustomItem } from '../../types';
import { customLook } from '../format';

const look = (customType: string, details: unknown) => customLook({ kind: 'custom', key: 'k', customType, text: 'x', details } as CustomItem);

describe('customLook (session/view/cards.rs custom_look)', () => {
  it('reads extension details', () => {
    expect(look('gentle-agents.result', { gentleAgents: { agent: 'explorer', status: 'completed' } })).toEqual({ title: 'explorer', badge: 'completed', tone: 'ok', body: 'markdown' });
    expect(look('gentle-agents.result', { gentleAgents: { agent: 'reviewer', status: 'timed_out' } })).toMatchObject({ tone: 'bad', badge: 'timed out' });
    expect(look('gentle-agents.result', null).title).toBe('Agent answer');
    expect(look('gentle-jobs.notice', { gentleJobs: { label: 'npm test', status: 'exited', exitCode: 1 } })).toEqual({ title: 'npm test', badge: 'exit 1', tone: 'bad', body: 'tail' });
    expect(look('gentle-jobs.notice', { gentleJobs: { kind: 'monitor', status: 'exited', exitCode: 0 } })).toMatchObject({ title: 'Monitor', tone: 'ok', badge: 'exit 0' });
    expect(look('gentle-jobs.notice', { gentleJobs: { label: 'watch', event: 'events', status: 'running' } })).toMatchObject({ tone: 'info', badge: '' });
    expect(look('gentle-pi.review-preflight', {})).toEqual({ title: 'Review preflight', badge: '', tone: 'info', body: 'markdown' });
    expect(look('gentle-pi.exploration-budget', {}).title).toBe('Exploration budget');
    expect(look('gentle-pi.verifier-settle-reminder', {})).toMatchObject({ title: 'Verification reminder', tone: 'warn' });
    expect(look('some.type', {})).toEqual({ title: 'some.type', badge: '', tone: '', body: 'markdown' });
    expect(look('gentle-agents.message', { gentleAgents: { agent: 'scout' } })).toEqual({ title: 'Message from scout', badge: '', tone: 'info', body: 'markdown' });
  });
});
