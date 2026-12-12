import { defineConfig } from 'vite';
import { attachRooms } from './scripts/rooms';

export default defineConfig(({ isSsrBuild }) => isSsrBuild ? {
  // Livrer le serveur de salons de la même révision, sans dépendre de tsx sur le VPS.
  ssr: { noExternal: ['ws'] },
  build: {
    outDir: 'dist-server',
    license: { fileName: 'LICENSES.md' },
    rolldownOptions: { output: { entryFileNames: 'server.mjs' } },
  },
} : {
  plugins: [{
    name: 'nukestrat-rooms',
    configureServer({ httpServer }) {
      if (httpServer) attachRooms(httpServer);
    },
    configurePreviewServer({ httpServer }) {
      attachRooms(httpServer);
    },
  }],
});
