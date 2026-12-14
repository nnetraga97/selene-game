import { resolve } from 'path';
import fs from 'fs';
// The HUD's two typefaces (both OFL) are inlined into the page so that the staged build needs no font files.
const FONTS = [['Marcellus', 400, '@fontsource/marcellus/files/marcellus-latin-400-normal.woff2'], ['Nunito', 600, '@fontsource/nunito/files/nunito-latin-600-normal.woff2'], ['Nunito', 800, '@fontsource/nunito/files/nunito-latin-800-normal.woff2']];
const fonts = { name: 'inline-fonts', transformIndexHtml: (html) => html.replace('/*FONTS*/', FONTS.map(([f, w, p]) => `@font-face{font-family:"${f}";font-weight:${w};font-display:swap;src:url(data:font/woff2;base64,${fs.readFileSync(resolve('node_modules', p)).toString('base64')}) format("woff2")}`).join('')) };
export default { base: './', publicDir: '../out', plugins: [fonts], build: { target: 'esnext', chunkSizeWarningLimit: 4000, rollupOptions: { input: { index: resolve('index.html'), room: resolve('room.html') } } }, server: { fs: { allow: ['..'] } } };
