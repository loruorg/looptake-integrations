import { randomUUID } from 'node:crypto';

/** What the connection of the user holds. */
export type Connection = { baseUrl: string; apiKey: string };

const ATTEMPTS = 3;
const TIMEOUT_MS = 60_000;
/** The API can ask for a longer pause than this. Then the step fails with the words of the API. */
const LONGEST_PAUSE_MS = 60_000;

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Calls the API and gives the `data` of its answer. Fails with the API's own words. */
export async function call<T>(
  { baseUrl, apiKey }: Connection,
  method: string,
  path: string,
  body?: object,
): Promise<T> {
  const url = `${baseUrl.trim().replace(/\/+$/, '')}${path}`;
  const headers: Record<string, string> = { Accept: 'application/json', Authorization: `Bearer ${apiKey.trim()}` };
  if (body) {
    headers['Content-Type'] = 'application/json';
    // The same for each attempt, so that a repeat never starts or bills a second job.
    headers['Idempotency-Key'] = randomUUID();
  }
  for (let attempt = 1; ; attempt++) {
    const last = attempt === ATTEMPTS;
    const pause = 1000 * 2 ** (attempt - 1);
    const response = await fetch(url, {
      method,
      headers,
      body: body && JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch((error: Error & { cause?: { code?: string } }) => {
      if (last)
        throw new Error(
          `${baseUrl} did not answer (${error.cause?.code ?? error.message}). Check the API URL of the connection.`,
        );
    });
    if (!response) {
      await sleep(pause);
      continue;
    }
    const answer = (await response.json().catch(() => null)) as { data?: T; error?: { message?: string } } | null;
    if (response.ok && answer?.data !== undefined) return answer.data;

    const wait = Math.max(pause, Number(response.headers.get('retry-after')) * 1000 || 0);
    const isBusy = response.status === 429 || response.status >= 500;
    if (!isBusy || last || wait > LONGEST_PAUSE_MS) throw new Error(explain(response.status, answer?.error?.message));
    await sleep(wait);
  }
}

function explain(status: number, message?: string): string {
  if (status === 401)
    return 'The API key is not valid. Make a key in Looptake under Settings, Developers, and connect again.';
  if (message) return message;
  if (status < 400) return 'The API URL did not answer as Looptake does. It must end in /api/v1.';
  return `Looptake did not answer correctly (status ${status}). Check the API URL of the connection, or try again later.`;
}
