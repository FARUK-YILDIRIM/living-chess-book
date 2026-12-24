import type { Plugin } from 'vite';
import { defaultCredentialDir } from './chatgpt/credentials.ts';
import { createChatGptApi } from './chatgpt/helper.ts';
import { createCopilotApi } from './copilot/helper.ts';
import { gitHubClientId } from './copilot/registration.ts';
import { nodeMiddleware } from './localApi.ts';

/** Runs the local helper inside `npm run dev`, on the same address as the app. See ADR-0012. */
export function localHelperPlugin(): Plugin {
  return {
    name: 'living-chess-book-local-helper',
    configureServer(server) {
      const dir = defaultCredentialDir();
      const apis = [createChatGptApi({ dir }), createCopilotApi({ dir, clientId: gitHubClientId(), appVersion: 'dev' })];
      for (const api of apis) {
        const helper = nodeMiddleware(api);
        server.middlewares.use((req, res, next) => void helper(req, res, next));
        server.httpServer?.once('close', () => void helper.close());
      }
    },
  };
}
