import { CHATGPT_API, type ChatGptSignInRequest } from '../../src/llm/chatgptProtocol.ts';
import { failed, nodeMiddleware, type LocalAnswer, type LocalApi, type LocalRequest } from '../localApi.ts';
import { readRequestFrom } from '../readRequest.ts';
import { ChatGptAccountManager, type AccountOptions } from './account.ts';
import { ChatGptClient, ChatGptRequestError } from './responses.ts';

export { isFromThisApp, isOnThisComputer } from '../localApi.ts';

export type HelperOptions = AccountOptions;

/** Answers the page's requests about a ChatGPT plan. Tokens stay in this process and its file. */
export function createChatGptApi(options: HelperOptions): LocalApi {
  const account = new ChatGptAccountManager(options);
  const client = new ChatGptClient({ account, ...(options.fetch ? { fetch: options.fetch } : {}) });

  const handle = async ({ method, route, body, signal }: LocalRequest): Promise<LocalAnswer> => {
    if (method === 'GET' && route === '/status') return { status: 200, body: await account.status() };
    if (method === 'GET' && route === '/models') return { status: 200, body: { models: await client.listModels() } };
    if (method === 'POST' && route === '/sign-in') {
      const { newAccount, enablePlan } = (await body()) as ChatGptSignInRequest;
      await account.signIn({ newAccount: newAccount === true, enablePlan: enablePlan === true });
      return { status: 200, body: await account.status() };
    }
    if (method === 'POST' && route === '/cancel-sign-in') {
      account.cancelSignIn();
      return { status: 200, body: await account.status() };
    }
    if (method === 'POST' && route === '/sign-out') {
      await account.signOut();
      return { status: 200, body: await account.status() };
    }
    if (method === 'POST' && route === '/read') {
      const request = readRequestFrom(await body());
      if (!request) return failed(400, 'other', 'That request could not be understood.');
      // Stopping in the app stops the request, so that it does not keep spending the plan.
      return { status: 200, body: await client.read(request, signal) };
    }
    return failed(404, 'other', 'No such request.');
  };

  return {
    address: CHATGPT_API,
    answer: async (request) => {
      try {
        return await handle(request);
      } catch (cause) {
        // Messages here are written by this helper, and hold no tokens.
        if (cause instanceof ChatGptRequestError) {
          const status = cause.kind === 'plan-limit' || cause.kind === 'rate-limit' ? 429 : cause.kind === 'auth' ? 401 : 502;
          return failed(status, cause.kind, cause.message, cause.usage);
        }
        return failed(500, 'other', 'The local sign-in helper hit a problem.');
      }
    },
    close: () => account.close(),
  };
}

/** The same, for a Node.js web server. */
export function createChatGptHelper(options: HelperOptions) {
  return nodeMiddleware(createChatGptApi(options));
}
