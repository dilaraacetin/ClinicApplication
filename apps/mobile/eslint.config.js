const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // database.types.ts Supabase şemasından üretilir; elle düzenlenmez.
    ignores: ['dist/*', '.expo/*', 'ios/*', 'android/*', 'src/lib/database.types.ts'],
  },
]);
