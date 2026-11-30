// Streams a cover letter from the Claude API using the user's own API key.
import Anthropic from '@anthropic-ai/sdk';
import { SYSTEM_PROMPT } from './prompt.js';

export const MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (best writing)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (faster, cheaper)' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (fastest, cheapest)' },
];
export const DEFAULT_MODEL = MODELS[0].id;

export const EFFORTS = ['low', 'medium', 'high'];
export const DEFAULT_EFFORT = 'medium';

// Models that accept the server-side refusal fallback.
const FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5']);

export class RefusalError extends Error {}

/**
 * @param {object} opts
 * @param {string} opts.apiKey
 * @param {string} opts.model
 * @param {string} opts.effort
 * @param {string} opts.text      the full user message
 * @param {AbortSignal} opts.signal
 * @param {(fullText: string) => void} onText  called with the text so far
 */
export async function writeLetter({ apiKey, model, effort, text, signal }, onText) {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });

  const params = {
    model,
    max_tokens: 16000,
    system: SYSTEM_PROMPT,
    output_config: { effort },
    messages: [{ role: 'user', content: text }],
  };

  const stream = FALLBACK_MODELS.has(model)
    ? client.beta.messages.stream(
        { ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' },
        { signal },
      )
    : client.messages.stream(params, { signal });

  let output = '';
  stream.on('text', (delta) => {
    output += delta;
    onText(output);
  });

  const message = await stream.finalMessage();
  if (message.stop_reason === 'refusal') {
    throw new RefusalError('The model declined to write this letter. Check the job post and background, then try again.');
  }
  return output;
}

export function isAbort(error) {
  return error instanceof Anthropic.APIUserAbortError || (error instanceof DOMException && error.name === 'AbortError');
}

export function describeError(error) {
  if (error instanceof RefusalError) return error.message;
  if (error instanceof Anthropic.AuthenticationError) return 'Your API key was rejected. Check it in Settings.';
  if (error instanceof Anthropic.PermissionDeniedError) return 'This API key does not have access to that model. Pick another model in Settings.';
  if (error instanceof Anthropic.NotFoundError) return 'That model was not found. Pick another model in Settings.';
  if (error instanceof Anthropic.RateLimitError) return 'Rate limited by the API. Wait a moment and try again.';
  if (error instanceof Anthropic.BadRequestError) return `The API rejected the request: ${error.message}`;
  if (error instanceof Anthropic.APIConnectionError) return 'Could not reach the Claude API. Check your connection.';
  if (error instanceof Anthropic.APIError) return `API error ${error.status ?? ''}: ${error.message}`.trim();
  return error instanceof Error ? error.message : 'Generation failed. Try again.';
}
