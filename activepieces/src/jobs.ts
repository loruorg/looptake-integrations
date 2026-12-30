import { call, type Connection, sleep } from './client';

const FIRST_PAUSE_MS = 2000;
const LONGEST_PAUSE_MS = 10_000;

type Media = { url: string; kind: string; width?: number; height?: number; seconds?: number };
type State = { id: string; status: string; error?: string | null };

type Run = State & { items: { error: string | null; outputs: Media[] }[] };
type Step = { number: number; from: number[]; runId: string | null };
type Chain = State & { steps: Step[] };
type Stage = { stage: string; status: string; error?: string };
type Production = State & { stages: Stage[] };
type Export = { videoUrl: string | null; posterUrl: string | null; srtUrl: string | null; durationMs: number | null };

/** One sort of work that Looptake does in the background. */
type Work<T extends State> = {
  name: string;
  path: string;
  /** Why it failed. */
  failure: (state: T) => string | null | undefined;
  files: (connection: Connection, state: T) => Promise<Media[]>;
  /** What only this sort of work has to say. */
  more?: (state: T) => Record<string, unknown>;
};

const readRun = (connection: Connection, id: string) =>
  call<Run>(connection, 'GET', `/lab/runs/${encodeURIComponent(id)}`);
const outputsOf = ({ items }: Run) => items.flatMap(({ outputs }) => outputs);

const generation: Work<Run> = {
  name: 'generation',
  path: '/lab/runs',
  failure: ({ items }) => items.find(({ error }) => error)?.error,
  files: async (_, run) => outputsOf(run),
};

const appRun: Work<Chain> = {
  name: 'app run',
  path: '/lab/chains',
  failure: ({ error }) => error,
  // A step that no other step works on made a result of the app.
  files: async (connection, { steps }) => {
    const used = new Set(steps.flatMap(({ from }) => from));
    const last = steps.filter(({ number, runId }) => runId && !used.has(number));
    return (await Promise.all(last.map(({ runId }) => readRun(connection, String(runId))))).flatMap(outputsOf);
  },
};

const OPEN_STAGE = ['queued', 'running', 'approval', 'failed'];
const openStage = ({ stages }: Production) => stages.find(({ status }) => OPEN_STAGE.includes(status));

const production: Work<Production> = {
  name: 'production',
  path: '/productions',
  failure: (state) => openStage(state)?.error,
  files: async (connection, { id }) => {
    const { videoUrl, posterUrl, srtUrl, durationMs } = await call<Export>(
      connection,
      'GET',
      `/productions/${id}/export`,
    );
    return [
      ...(videoUrl ? [{ url: videoUrl, kind: 'video', seconds: (durationMs ?? 0) / 1000 }] : []),
      ...(posterUrl ? [{ url: posterUrl, kind: 'image' }] : []),
      ...(srtUrl ? [{ url: srtUrl, kind: 'subtitles' }] : []),
    ];
  },
  more: (state) => ({ stage: openStage(state)?.stage ?? null }),
};

const WORK = { generation, app_run: appRun, production };
export type WorkType = keyof typeof WORK;

const DONE = ['succeeded', 'done', 'published'];
const isOpen = ({ status }: State) => status === 'queued' || status === 'running';

/** Waits for the work up to a limit, and gives what a flow needs of it. A limit of 0 reads it once. */
async function result<T extends State>(
  connection: Connection,
  type: WorkType,
  work: Work<T>,
  first: T,
  waitSeconds: number,
) {
  const deadline = Date.now() + waitSeconds * 1000;
  let state = first;
  for (
    let pause = FIRST_PAUSE_MS;
    isOpen(state) && Date.now() < deadline;
    pause = Math.min(pause * 1.5, LONGEST_PAUSE_MS)
  ) {
    await sleep(Math.min(pause, deadline - Date.now()));
    state = await call<T>(connection, 'GET', `${work.path}/${first.id}`);
  }
  if (state.status === 'failed')
    throw new Error(`The ${work.name} ${state.id} failed: ${work.failure(state) ?? 'Looptake gave no reason.'}`);
  if (isOpen(state) && waitSeconds > 0) {
    throw new Error(
      `The ${work.name} ${state.id} is not ready after ${waitSeconds} seconds. It goes on in Looptake. Read it later with Get a Run or Production.`,
    );
  }
  const files = DONE.includes(state.status) ? await work.files(connection, state) : [];
  return { id: state.id, type, status: state.status, ...work.more?.(state), url: files[0]?.url ?? null, files };
}

/** Starts work and waits for it. */
export async function start(connection: Connection, type: WorkType, path: string, body: object, waitSeconds: number) {
  return await result(
    connection,
    type,
    WORK[type] as Work<State>,
    await call<State>(connection, 'POST', path, body),
    waitSeconds,
  );
}

/** Reads work that an earlier step started, and can wait for it. */
export async function read(connection: Connection, type: WorkType, id: string, waitSeconds: number) {
  const work = WORK[type] as Work<State>;
  const state = await call<State>(connection, 'GET', `${work.path}/${encodeURIComponent(id.trim())}`);
  return await result(connection, type, work, state, waitSeconds);
}

/** Leaves out the fields that a person left empty. */
export const filled = (fields: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(fields).filter(
      ([, value]) =>
        value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0),
    ),
  );
