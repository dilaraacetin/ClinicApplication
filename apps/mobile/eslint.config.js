const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // database.types.ts is generated from the Supabase schema; never edit it by hand.
    ignores: ['dist/*', '.expo/*', 'ios/*', 'android/*', 'src/lib/database.types.ts'],
  },
]);
