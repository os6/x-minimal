import { answerAccountRequests } from '../lib/accounts';

// Runs in the page's own world. X keeps its accounts on api.x.com, which a
// content script may not call (x–minimal asks for `storage` alone), so the
// page's world makes the list and switch requests with X's own cookies. It
// listens for the content script's question and does nothing else.
export default defineContentScript({
  matches: ['https://x.com/*', 'https://twitter.com/*', 'https://pro.x.com/*'],
  runAt: 'document_start',
  world: 'MAIN',
  main: answerAccountRequests,
});
