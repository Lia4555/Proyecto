// Configuración de Jest para las pruebas del backend (npm test).
export default {
  testEnvironment: 'node',
  transform: {},
  verbose: true,
  // Además de la consola, deja un informe en jest_html_reporters.html
  // (en esta carpeta). Se abre con: start jest_html_reporters.html
  reporters: [
    'default',
    ['jest-html-reporters', {
      publicPath: '<rootDir>',
      filename: 'jest_html_reporters.html',
      pageTitle: "D' VIAJE · Pruebas del backend",
      inlineSource: true
    }]
  ],
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.js'],
  setupFiles: ['<rootDir>/tests/setup.js'],
  setupFilesAfterEnv: ['<rootDir>/tests/silenciarConsola.js'],
  coverageProvider: 'v8',
  collectCoverageFrom: [
    'app.js',
    'config/**/*.js',
    'controllers/**/*.js',
    'middleware/**/*.js',
    'routers/**/*.js',
    'schemas/**/*.js'
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text-summary', 'text', 'html']
};
