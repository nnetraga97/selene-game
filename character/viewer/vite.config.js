import { resolve } from 'path';
export default { base: './', publicDir: '../out', build: { target: 'esnext', chunkSizeWarningLimit: 4000, rollupOptions: { input: { index: resolve('index.html'), room: resolve('room.html') } } }, server: { fs: { allow: ['..'] } } };
