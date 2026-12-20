export interface PiTheme {
  name: string;
  vars?: Record<string, string>;
  colors?: Record<string, string>;
  export?: Record<string, string>;
  bg?: string;
  text?: string;
  accent?: string;
  solid?: boolean;
  background?: unknown;
}

export const gentlemanCute: PiTheme = {
  name: 'Gentleman-Cute',
  vars: {
    bg: '#060407',
    bgPanel: '#100A0F',
    bgElement: '#100A0F',
    userMessageBg: '#2A1523',
    bgSubtle: '#100A0F',
    border: '#563040',
    borderSubtle: '#2A1720',
    text: '#F6EFF3',
    muted: '#A78E9B',
    dim: '#76616B',
    accent: '#F095C8',
    deepPink: '#C96AA2',
    activePink: '#FFB1DD',
    champagne: '#E0C27A',
    pearl: '#D2CBD0',
    softRose: '#D7A0B8',
    powderBlue: '#A9C7EE',
    mint: '#B4E7C7',
    peach: '#F2B86D',
    sky: '#C4DAF6',
    warning: '#F2B86D',
    error: '#FF718F',
    selection: '#28121E',
    toolPendingBg: '#100A0F',
    toolSuccessBg: '#151316',
    toolErrorBg: '#261019',
    infoBg: '#100A0F',
  },
  colors: {
    accent: 'accent',
    border: 'border',
    borderAccent: 'activePink',
    borderMuted: 'borderSubtle',
    success: 'mint',
    error: 'error',
    warning: 'warning',
    muted: 'muted',
    dim: 'dim',
    text: 'text',
    thinkingText: 'softRose',
    selectedBg: 'selection',
    userMessageBg: 'userMessageBg',
    toolTitle: 'champagne',
    mdHeading: 'champagne',
    mdLink: 'accent',
    mdCode: 'champagne',
    mdQuote: 'muted',
    mdQuoteBorder: 'deepPink',
    mdListBullet: 'accent',
    toolDiffAdded: 'mint',
    toolDiffRemoved: 'error',
    syntaxComment: 'muted',
    syntaxKeyword: 'accent',
    syntaxFunction: 'powderBlue',
    syntaxVariable: 'text',
    syntaxString: 'mint',
    syntaxNumber: 'peach',
    syntaxType: 'champagne',
    syntaxOperator: 'sky',
    syntaxPunctuation: 'muted',
  },
  export: { pageBg: 'bg', cardBg: 'bgElement', infoBg: 'infoBg' },
};
