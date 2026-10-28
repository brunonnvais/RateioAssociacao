// [DECISÃO TÉCNICA] ESLint (flat config), o mesmo do PeopleFlow.
import js from '@eslint/js';
import globals from 'globals';

export default [
  // tests/oraculo/siga: código do SIGA copiado sem alteração de lógica (oráculo), não segue o nosso padrão.
  { ignores: ['node_modules/**', 'test-results/**', 'playwright-report/**', 'docs/**', 'tests/oraculo/siga/**', 'dist/**'] },
  js.configs.recommended,
  {
    files: ['src/web/**/*.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: globals.browser },
  },
  {
    files: ['src/server/**/*.js', 'scripts/**/*.js', 'scripts/**/*.mjs', 'tests/**/*.js', 'deploy/**/*.mjs', '*.config.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: globals.node },
  },
  {
    // Código passado a page.evaluate roda no navegador.
    files: ['tests/e2e/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      eqeqeq: ['error', 'always'],
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
    },
  },
];
