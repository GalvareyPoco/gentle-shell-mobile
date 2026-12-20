type Rec = Record<string, unknown>;

export const SESSION = 's-1';

export const userMessage = (text: string, images: Rec[] = []): Rec => ({
  role: 'user',
  content: [{ type: 'text', text }, ...images],
  timestamp: 1765000000000,
});

export const PNG = { type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgo=' };

export const assistantMessage = (content: Rec[], extra: Rec = {}): Rec => ({
  role: 'assistant',
  content,
  stopReason: 'stop',
  ...extra,
});

export const toolCall = (id: string, name: string, args: Rec): Rec => ({ type: 'toolCall', id, name, arguments: args });

export const toolResult = (toolCallId: string, toolName: string, text: string, isError = false): Rec => ({
  role: 'toolResult',
  toolCallId,
  toolName,
  content: [{ type: 'text', text }],
  isError,
  details: {},
});

export const HISTORY: Rec[] = [
  userMessage('List the files', [PNG]),
  assistantMessage(
    [
      { type: 'thinking', thinking: 'I should run ls.' },
      { type: 'text', text: 'Let me look.' },
      toolCall('call_1', 'bash', { command: 'ls -la' }),
    ],
    { stopReason: 'toolUse' },
  ),
  toolResult('call_1', 'bash', 'README.md\nsrc'),
  assistantMessage([{ type: 'text', text: 'There are two entries.' }]),
  { role: 'bashExecution', command: 'git status', output: 'clean', exitCode: 0 },
  { role: 'custom', customType: 'gentle-agents.result', content: 'found 3 files', display: true, details: { agent: 'scout' } },
];

export const STATE: Rec = {
  model: { id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5', provider: 'anthropic' },
  thinkingLevel: 'medium',
  isStreaming: false,
  isCompacting: false,
  steeringMode: 'all',
  followUpMode: 'one-at-a-time',
  messageCount: 6,
  pendingMessageCount: 0,
};

export const confirmRequest: Rec = {
  type: 'extension_ui_request',
  id: 'q-confirm',
  method: 'confirm',
  title: 'Clear session?',
  message: 'All messages will be lost.',
  timeout: 5000,
};
export const selectRequest: Rec = {
  type: 'extension_ui_request',
  id: 'q-select',
  method: 'select',
  title: 'Allow dangerous command?',
  options: ['Allow', 'Block'],
  timeout: 10000,
};
export const inputRequest: Rec = {
  type: 'extension_ui_request',
  id: 'q-input',
  method: 'input',
  title: 'Enter a value',
  placeholder: 'type something...',
};
export const editorRequest: Rec = {
  type: 'extension_ui_request',
  id: 'q-editor',
  method: 'editor',
  title: 'Edit some text',
  prefill: 'Line 1\nLine 2',
};

export const snapshot = (extra: Rec = {}): Rec => ({
  type: 'snapshot',
  session: SESSION,
  messages: HISTORY,
  state: STATE,
  questions: [],
  ...extra,
});

export const update = (assistantMessageEvent: Rec): Rec => ({ type: 'message_update', assistantMessageEvent });

export const event = (record: Rec, session = SESSION): Rec => ({ type: 'event', session, record });
