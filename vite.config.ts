import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [react(), tailwindcss(), {
      name: 'jumas-offline',
      apply: 'build',
      // O service worker guarda as seções de uso offline sem executar o
      // afinador, o dicionário e os outros módulos ao abrir a biblioteca.
      transformIndexHtml(_, { bundle }) {
        if (!bundle) return;
        const assets = new Set<string>();
        function include(file: string) {
          const chunk = bundle?.[file];
          if (!chunk || chunk.type !== 'chunk' || chunk.isEntry || assets.has(file)) return;
          assets.add(file);
          chunk.viteMetadata?.importedCss.forEach(name => assets.add(name));
          chunk.imports.forEach(include);
        }
        for (const out of Object.values(bundle)) {
          if (out.type === 'chunk' && ['Tuner', 'PlaylistsView', 'ProfileView', 'ChordDiagrams', 'AcademyView'].includes(out.name)) {
            include(out.fileName);
          }
        }
        const content = [...assets].map(file => '/' + file).join(' ');
        return [{ tag: 'meta', attrs: { name: 'jumas-offline', content } }];
      },
    }],
    define: {
      'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY),
      'process.env.SUPABASE_URL': JSON.stringify(env.SUPABASE_URL),
      'process.env.SUPABASE_ANON_KEY': JSON.stringify(env.SUPABASE_ANON_KEY),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
        'react': path.resolve(__dirname, 'node_modules/react'),
        'react-dom': path.resolve(__dirname, 'node_modules/react-dom'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
