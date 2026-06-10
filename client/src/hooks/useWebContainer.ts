import { useEffect, useRef, useState } from 'react';
import { WebContainer } from '@webcontainer/api';

// Enkel start-mal for React (Vite)
const files = {
  'index.html': {
    file: {
      contents: `
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>MatrixCore AI Studio Preview</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
      `,
    },
  },
  'package.json': {
    file: {
      contents: `
{
  "name": "matrixcore-preview",
  "private": true,
  "version": "0.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc && vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "react": "^18.2.0",
    "react-dom": "^18.2.0",
    "@matrixcore/storefront-sdk": "latest"
  },
  "devDependencies": {
    "@types/react": "^18.2.15",
    "@types/react-dom": "^18.2.7",
    "@vitejs/plugin-react": "^4.0.3",
    "typescript": "^5.0.2",
    "vite": "^4.4.5"
  }
}
      `,
    },
  },
  'vite.config.js': {
    file: {
      contents: `
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    hmr: {
      clientPort: 443
    }
  }
});
      `,
    },
  },
  'src': {
    directory: {
      'main.tsx': {
        file: {
          contents: `
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
          `,
        },
      },
      'App.tsx': {
        file: {
          contents: `
import React from 'react';

function App() {
  return (
    <div style={{ fontFamily: 'system-ui, sans-serif', padding: '2rem' }}>
      <h1>Velkommen til MatrixCore AI Studio</h1>
      <p>Beskriv hva du vil bygge i chatten, så oppdateres denne siden automatisk!</p>
    </div>
  );
}

export default App;
          `,
        },
      },
    },
  },
};

export function useWebContainer() {
  const [instance, setInstance] = useState<WebContainer | null>(null);
  const [isBooting, setIsBooting] = useState(true);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [logs, setLogs] = useState<string[]>([]);
  const bootedRef = useRef(false);

  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;

    async function boot() {
      try {
        setLogs(prev => [...prev, 'Booting WebContainer...']);
        // Call the StackBlitz WebContainer boot method
        const webcontainerInstance = await WebContainer.boot();
        
        setLogs(prev => [...prev, 'Mounting files...']);
        await webcontainerInstance.mount(files);
        
        setInstance(webcontainerInstance);

        // Run npm install
        setLogs(prev => [...prev, 'Running npm install...']);
        const installProcess = await webcontainerInstance.spawn('npm', ['install']);
        installProcess.output.pipeTo(new WritableStream({
          write(data) {
            setLogs(prev => [...prev, data]);
          }
        }));
        await installProcess.exit;

        // Run npm run dev
        setLogs(prev => [...prev, 'Starting dev server...']);
        const devProcess = await webcontainerInstance.spawn('npm', ['run', 'dev']);
        devProcess.output.pipeTo(new WritableStream({
          write(data) {
            setLogs(prev => [...prev, data]);
          }
        }));

        // Wait for the server-ready event to get the URL
        webcontainerInstance.on('server-ready', (port, url) => {
          setLogs(prev => [...prev, `Server ready at ${url}`]);
          setPreviewUrl(url);
          setIsBooting(false);
        });

      } catch (error: any) {
        setLogs(prev => [...prev, `Error: ${error.message}`]);
        setIsBooting(false);
      }
    }

    boot();
  }, []);

  // Hjelpefunksjon for å la AI-en skrive filer dynamisk
  const writeVirtualFile = async (path: string, content: string) => {
    if (!instance) return;
    await instance.fs.writeFile(path, content);
  };

  return { instance, isBooting, previewUrl, logs, writeVirtualFile };
}
