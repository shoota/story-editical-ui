import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  // Tailwind CSS v4 reads the class names the sources use and writes only those rules
  plugins: [react(), tailwindcss()],
  // The alias that `components.json` names, so that `npx shadcn add <component>` writes imports
  // that resolve here. The components in this folder import nothing through it
  resolve: { alias: { '@': resolve(import.meta.dirname, 'src') } },
});
