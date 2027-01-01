import { readDrawnPage, type DrawnPage, type ReadPage } from './pageReader';

export type PageMessage = { type: 'done'; result: ReadPage } | { type: 'error'; message: string };

const post = (message: PageMessage) => self.postMessage(message);

self.onmessage = (event: MessageEvent<DrawnPage>) => {
  try {
    post({ type: 'done', result: readDrawnPage(event.data) });
  } catch (error) {
    post({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
