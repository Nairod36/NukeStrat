import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { attachRooms } from './scripts/rooms';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const release = { version, builtAt: new Date().toISOString() };

export default defineConfig(({ isSsrBuild }) => isSsrBuild ? {
  // Livrer le serveur de salons de la même révision, sans dépendre de tsx sur le VPS.
  ssr: { noExternal: ['ws'] },
  build: {
    outDir: 'dist-server',
    license: { fileName: 'LICENSES.md' },
    rolldownOptions: { output: { entryFileNames: 'server.mjs' } },
  },
} : {
  define: { __RELEASE__: JSON.stringify(release) },
  plugins: [{
    name: 'nukestrat-version',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify(release) });
    },
  }, {
    name: 'nukestrat-rooms',
    configureServer({ httpServer }) {
      if (httpServer) attachRooms(httpServer);
    },
    configurePreviewServer({ httpServer }) {
      attachRooms(httpServer);
    },
  }],
});
