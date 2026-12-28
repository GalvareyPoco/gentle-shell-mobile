const { jest: base } = require('./package.json');

module.exports = {
  ...base,
  testMatch: ['**/?(*.)probes.test.[jt]s?(x)'],
  testPathIgnorePatterns: ['/node_modules/', '/dist/'],
};
