// Wraps each trading route so a failure always reaches the visitor as a plain sentence.
import { defineEventHandler, setResponseHeader, setResponseStatus } from 'h3';
import { UserError } from '../../shared/trading/errors.js';
import { explainError } from './claude.js';

export const route = (run) => defineEventHandler(async (event) => {
  try {
    return await run(event);
  } catch (err) {
    const [status, message] = explainError(err);
    if (!(err instanceof UserError)) console.error('[trading]', err);
    setResponseStatus(event, status);
    setResponseHeader(event, 'Cache-Control', 'no-store');
    return { error: message };
  }
});

/** Lets the host answer repeat requests for the same prices without calling the provider again. */
export const share = (event, seconds) => setResponseHeader(event, 'Cache-Control', `public, max-age=0, s-maxage=${seconds}`);
