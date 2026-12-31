const path = require('node:path');
const APP_ROOT = path.resolve(__dirname, '../../../../../apps/dfarm-customer-app');
const REPO_ROOT = path.resolve(APP_ROOT, '../..');
const TS_JEST = require.resolve('ts-jest', { paths: [APP_ROOT, REPO_ROOT] });

module.exports = {
  testEnvironment: 'node',
  roots: [__dirname],
  testMatch: ['**/p3-sqlite-sync-gorilla.test.ts'],
  modulePaths: [path.join(APP_ROOT, 'node_modules'), path.join(REPO_ROOT, 'node_modules')],
  moduleNameMapper: {
    '^@/(.*)$': path.join(APP_ROOT, 'src/$1'),
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  transform: {
    '^.+\\.tsx?$': [
      TS_JEST,
      {
        tsconfig: {
          target: 'es2020',
          module: 'commonjs',
          moduleResolution: 'node',
          lib: ['esnext', 'dom'],
          allowJs: true,
          strict: true,
          esModuleInterop: true,
          skipLibCheck: true,
        },
        diagnostics: false,
      },
    ],
  },
};
