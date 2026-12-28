const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g;

export const plainText = (text: string): string => text.replace(/\r\n?/g, '\n').replace(HIDDEN, '');
