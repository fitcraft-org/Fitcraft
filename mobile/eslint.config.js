// ESLint flat config for the mobile app, used by `npx expo lint`.
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', '.expo/*'],
  },
  {
    rules: {
      // Apostrophes in copy ("You'll", "don't") render correctly in React Native.
      'react/no-unescaped-entities': 'off',
    },
  },
]);
