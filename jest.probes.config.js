// The probes run (`pnpm test:probes`, by hand or before a release):
// mutation checks that prove a guard test catches the faults it is meant to
// (`*.probes.test.ts(x)`), kept out of the default `jest` run. Same set-up as
// the default run (package.json `jest`).

const { jest: base } = require('./package.json');

module.exports = {
  ...base,
  testMatch: ['**/?(*.)probes.test.[jt]s?(x)'],
  testPathIgnorePatterns: ['/node_modules/', '/dist/'],
};
