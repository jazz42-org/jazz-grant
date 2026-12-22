import fs from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { lingue } from './lingue/testi.mjs';

const en = JSON.parse(fs.readFileSync(new URL('./lingue/en.json', import.meta.url), 'utf8'));
export default defineConfig({ root: 'app', plugins: [lingue(en), react()], build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' }, server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/dati/**'] } } });
