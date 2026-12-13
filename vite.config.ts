import { multiplayer } from './scripts/simulation';
import { defineConfig } from 'vite';
import { attachRooms } from './scripts/rooms';

const release = { ...multiplayer, builtAt: new Date().toISOString() };

export default defineConfig(({ isSsrBuild }) => isSsrBuild ? {
  // Livrer le serveur de salons de la même révision, sans dépendre de tsx sur le VPS.
  define: { __MULTIPLAYER__: JSON.stringify(multiplayer) },
  ssr: { noExternal: ['ws'] },
  build: {
    outDir: 'dist-server',
    license: { fileName: 'LICENSES.md' },
    rolldownOptions: { output: [
      { format: 'es', entryFileNames: 'server.mjs' },
      { format: 'cjs', entryFileNames: 'server.cjs' },
    ] },
  },
} : {
  server: { proxy: { '/api/': 'http://127.0.0.1:8788' } },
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
