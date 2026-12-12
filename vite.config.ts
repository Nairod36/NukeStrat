import { defineConfig } from 'vite';
import { attachRooms } from './scripts/rooms';

export default defineConfig({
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
