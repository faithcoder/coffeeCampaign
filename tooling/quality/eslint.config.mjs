import globals from 'globals';
import js from '@eslint/js';
import ts from 'typescript-eslint';

export default [
  {
    files: ['**/*.{ts,tsx,mjs,js}'],
    rules: {
      ...js.configs.recommended.rules,
      'prefer-template': 'error',
      'no-var': 'error',
      'prefer-const': 'error',
    },
  },
  { files: ['**/*.mjs'], languageOptions: { globals: globals.node } },
  ...ts.configs.recommended.map((config) => ({ ...config, files: ['**/*.{ts,tsx}'] })),
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
];
