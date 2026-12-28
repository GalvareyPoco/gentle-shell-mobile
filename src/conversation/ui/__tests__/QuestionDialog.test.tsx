import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { ANSWER_TTL_MS, keepPendingAnswer, takePendingAnswer } from '../../../notifications/answers';
import { asksNow } from '../../../notifications/live/asks';
import type { Question } from '../../types';
import { checkboxOption } from '../../checkboxOption';
import { QuestionDialog, splitCurrent } from '../QuestionDialog';

const question = (over: Partial<Question>): Question => ({
  id: 'q-1',
  kind: 'select',
  title: '',
  message: '',
  options: [],
  placeholder: '',
  prefill: '',
  timeout: null,
  state: 'open',
  error: '',
  ...over,
});

describe('the question dialog (dialogs.rs render_dialog)', () => {
  it('shows the oldest open question with its title, current value, options and "N more waiting"; Cancel answers cancelled', async () => {
    const onAnswer = jest.fn();
    await render(
      <QuestionDialog
        questions={[
          question({ id: 'q-1', title: 'Persona (current: gentleman)', options: ['gentleman — calm', 'pirate'] }),
          question({ id: 'q-2', kind: 'confirm', title: 'Run it?' }),
        ]}
        onAnswer={onAnswer}
      />,
    );
    const dialog = screen.getByLabelText('Question from the agent');
    expect(within(dialog).getByText('Persona')).toBeTruthy();
    expect(within(dialog).getByText('current: gentleman')).toBeTruthy();
    expect(within(dialog).getByLabelText('gentleman — calm').props.accessibilityState).toMatchObject({ selected: true });
    expect(within(dialog).getByText('1 more waiting')).toBeTruthy();
    expect(screen.queryByText('Run it?')).toBeNull();
    await fireEvent.press(within(dialog).getByLabelText('pirate'));
    expect(onAnswer).toHaveBeenLastCalledWith('q-1', { value: 'pirate' });
    await fireEvent.press(within(dialog).getByLabelText('Cancel'));
    expect(onAnswer).toHaveBeenLastCalledWith('q-1', { cancelled: true });
  });

  it('draws [x] options as checkboxes and the others of a multi-select as buttons, the first primary', async () => {
    const onAnswer = jest.fn();
    await render(<QuestionDialog questions={[question({ title: 'Pick', options: ['[x] tests', '[ ] docs', 'Done'] })]} onAnswer={onAnswer} />);
    expect(screen.getByLabelText('tests').props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByLabelText('docs').props.accessibilityState).toMatchObject({ checked: false });
    await fireEvent.press(screen.getByLabelText('Done'));
    expect(onAnswer).toHaveBeenLastCalledWith('q-1', { value: 'Done' });
    await fireEvent.press(screen.getByLabelText('docs'));
    expect(onAnswer).toHaveBeenLastCalledWith('q-1', { value: '[ ] docs' });
  });

  it('an input question has its field and Submit; a title-less select says "Choose"', async () => {
    const onAnswer = jest.fn();
    const view = await render(<QuestionDialog questions={[question({ kind: 'input', title: 'Branch name' })]} onAnswer={onAnswer} />);
    await fireEvent.changeText(screen.getByLabelText('Branch name'), 'feat/x');
    await fireEvent.press(screen.getByLabelText('Submit the answer'));
    expect(onAnswer).toHaveBeenLastCalledWith('q-1', { value: 'feat/x' });
    await view.rerender(<QuestionDialog questions={[question({ id: 'q-9', options: ['a'] })]} onAnswer={onAnswer} />);
    expect(screen.getByText('Choose')).toBeTruthy();
  });

  it('parses checkbox options and current values as dialogs.rs does', () => {
    expect(checkboxOption('[X] a')).toEqual([true, 'a']);
    expect(checkboxOption('☐ b')).toEqual([false, 'b']);
    expect(checkboxOption('c')).toBeNull();
    expect(splitCurrent('Mode (current: )')).toEqual(['Mode', null]);
    expect(splitCurrent('Plain')).toEqual(['Plain', null]);
  });
});

describe('the answer a notification carried', () => {
  const confirm = question({ id: 'q-7', kind: 'confirm', title: 'Run rm -rf build?' });
  const at = { machineId: 'm1', sessionId: 's1' };
  const selected = (label: string) => screen.getByLabelText(label).props.accessibilityState?.selected;

  afterEach(() => void takePendingAnswer('m1', 's1'));

  it('a stored Approve shows Yes preselected, sends nothing until pressed, and is taken once', async () => {
    keepPendingAnswer('m1', 's1', { questionId: 'q-7', confirmed: true });
    const onAnswer = jest.fn();
    const view = await render(<QuestionDialog questions={[confirm]} onAnswer={onAnswer} pendingFor={at} />);
    expect(selected('Yes')).toBe(true);
    expect(selected('No')).toBe(false);
    expect(screen.getByText('Your choice from the notification. Tap it to send.')).toBeTruthy();
    expect(onAnswer).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Yes'));
    expect(onAnswer).toHaveBeenCalledWith('q-7', { confirmed: true });
    expect(onAnswer).toHaveBeenCalledTimes(1);
    await view.unmount();
    await render(<QuestionDialog questions={[confirm]} onAnswer={jest.fn()} pendingFor={at} />);
    expect(selected('Yes')).toBeFalsy();
    expect(screen.queryByText('Your choice from the notification. Tap it to send.')).toBeNull();
  });

  it('a stored Deny shows No preselected', async () => {
    keepPendingAnswer('m1', 's1', { questionId: 'q-7', confirmed: false });
    const onAnswer = jest.fn();
    await render(<QuestionDialog questions={[confirm]} onAnswer={onAnswer} pendingFor={at} />);
    expect(selected('No')).toBe(true);
    expect(selected('Yes')).toBe(false);
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('expires after 5 minutes', async () => {
    keepPendingAnswer('m1', 's1', { questionId: 'q-7', confirmed: true }, Date.now() - ANSWER_TTL_MS - 1);
    await render(<QuestionDialog questions={[confirm]} onAnswer={jest.fn()} pendingFor={at} />);
    expect(selected('Yes')).toBeFalsy();
    expect(selected('No')).toBeFalsy();
  });

  it('applies only to its own question and session', async () => {
    keepPendingAnswer('m1', 's2', { questionId: 'q-7', confirmed: true });
    keepPendingAnswer('m1', 's1', { questionId: 'q-other', confirmed: true });
    await render(<QuestionDialog questions={[confirm]} onAnswer={jest.fn()} pendingFor={at} />);
    expect(selected('Yes')).toBeFalsy();
    expect(takePendingAnswer('m1', 's2')).toEqual({ questionId: 'q-7', confirmed: true });
  });

  it('a reply typed in the notification fills a free-text question`s field, sends nothing until submitted, and is taken once', async () => {
    const input = question({ id: 'q-9', kind: 'input', title: 'Which database?' });
    keepPendingAnswer('m1', 's1', { questionId: 'q-9', text: 'staging' });
    const onAnswer = jest.fn();
    const view = await render(<QuestionDialog questions={[input]} onAnswer={onAnswer} pendingFor={at} />);
    expect(screen.getByLabelText('Which database?').props.value).toBe('staging');
    expect(screen.getByText('Your answer from the notification. Check it, then submit it.')).toBeTruthy();
    expect(onAnswer).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Submit the answer'));
    expect(onAnswer).toHaveBeenCalledWith('q-9', { value: 'staging' });
    await view.unmount();
    await render(<QuestionDialog questions={[input]} onAnswer={jest.fn()} pendingFor={at} />);
    expect(screen.getByLabelText('Which database?').props.value).toBe('');
  });

  it('a reply fills an editor`s text in place of its prefill; a yes/no answer never fills a field', async () => {
    const editor = question({ id: 'q-9', kind: 'editor', title: 'Notes', prefill: 'draft' });
    keepPendingAnswer('m1', 's1', { questionId: 'q-9', text: 'final' });
    const view = await render(<QuestionDialog questions={[editor]} onAnswer={jest.fn()} pendingFor={at} />);
    expect(screen.getByLabelText('Notes').props.value).toBe('final');
    await view.unmount();
    keepPendingAnswer('m1', 's1', { questionId: 'q-9', confirmed: true });
    await render(<QuestionDialog questions={[editor]} onAnswer={jest.fn()} pendingFor={at} />);
    expect(screen.getByLabelText('Notes').props.value).toBe('draft');
    expect(screen.queryByText('Your answer from the notification. Check it, then submit it.')).toBeNull();
  });

  it('a reply never preselects a yes/no question', async () => {
    keepPendingAnswer('m1', 's1', { questionId: 'q-7', text: 'yes' });
    await render(<QuestionDialog questions={[confirm]} onAnswer={jest.fn()} pendingFor={at} />);
    expect(selected('Yes')).toBeFalsy();
    expect(selected('No')).toBeFalsy();
  });

  it('without a session to look up, preselects nothing', async () => {
    keepPendingAnswer('m1', 's1', { questionId: 'q-7', confirmed: true });
    await render(<QuestionDialog questions={[confirm]} onAnswer={jest.fn()} />);
    expect(selected('Yes')).toBeFalsy();
    expect(takePendingAnswer('m1', 's1')).toEqual({ questionId: 'q-7', confirmed: true });
  });
});

it('gives way whole when there is little room, so it never lies over what is under it', async () => {
  await render(<QuestionDialog questions={[question({ kind: 'select', title: 'Go on?', options: ['Yes', 'No'] })]} onAnswer={() => undefined} />);
  const card = screen.getByLabelText('Question from the agent');
  for (const node of [card, card.parent!]) expect(StyleSheet.flatten(node.props.style)).toMatchObject({ flexShrink: 1, minHeight: 0 });
});

describe('the open question it reports to the live updates', () => {
  const at = { machineId: 'm1', sessionId: 's1' };

  it('reports the question shown and its kind, follows the next one, and forgets it once closed', async () => {
    const view = await render(<QuestionDialog questions={[question({ id: 'q-1', kind: 'select' }), question({ id: 'q-2', kind: 'confirm' })]} onAnswer={jest.fn()} pendingFor={at} />);
    expect(asksNow().get('m1/s1')).toEqual({ questionId: 'q-1', kind: 'choice' });
    await view.rerender(<QuestionDialog questions={[question({ id: 'q-2', kind: 'confirm' })]} onAnswer={jest.fn()} pendingFor={at} />);
    expect(asksNow().get('m1/s1')).toEqual({ questionId: 'q-2', kind: 'confirm' });
    await view.rerender(<QuestionDialog questions={[question({ id: 'q-3', kind: 'input' })]} onAnswer={jest.fn()} pendingFor={at} />);
    expect(asksNow().get('m1/s1')).toEqual({ questionId: 'q-3', kind: 'text' });
    await view.rerender(<QuestionDialog questions={[]} onAnswer={jest.fn()} pendingFor={at} />);
    expect(asksNow().has('m1/s1')).toBe(false);
    await view.rerender(<QuestionDialog questions={[question({ id: 'q-4', kind: 'editor' })]} onAnswer={jest.fn()} pendingFor={at} />);
    await view.unmount();
    expect(asksNow().has('m1/s1')).toBe(false);
  });

  it('an answered question is not reported; without a session nothing is', async () => {
    await render(<QuestionDialog questions={[question({ id: 'q-1', state: 'answered' })]} onAnswer={jest.fn()} pendingFor={at} />);
    expect(asksNow().has('m1/s1')).toBe(false);
    await render(<QuestionDialog questions={[question({ id: 'q-1' })]} onAnswer={jest.fn()} />);
    expect(asksNow().size).toBe(0);
  });
});
