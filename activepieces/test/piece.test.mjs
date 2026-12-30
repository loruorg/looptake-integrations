// Tests the package that npm gets: dist/index.js, with the API replaced by nock.

import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, mock, test } from 'node:test';

import nock from 'nock';

const { looptake } = createRequire(import.meta.url)('../dist/index.js');
const actions = looptake.actions();
const { new_event: trigger } = looptake.triggers();

const HOST = 'https://studio.example.com';
const auth = { type: 'CUSTOM_AUTH', props: { baseUrl: `${HOST}/api/v1/`, apiKey: ' lt_live_test ' } };
const api = () => nock(`${HOST}/api/v1`, { reqheaders: { authorization: 'Bearer lt_live_test' } });
const ok = (data) => ({ success: true, data });
const refusal = (type, message) => ({ success: false, error: { type, message } });
const run = (name, propsValue) => actions[name].run({ auth, propsValue: { auth, wait_seconds: 60, ...propsValue } });
const uuid = (value) => /^[\da-f-]{36}$/.test(value);

const image = { url: 'https://cdn.example.com/a.png', kind: 'image', width: 1024, height: 1024 };
const labRun = (status, item) => ({
  id: 'r',
  status,
  items: [{ model: 'lab/m', status, error: null, outputs: [], ...item }],
});

nock.disableNetConnect();
// No test waits for the pauses.
beforeEach(() => {
  const { setTimeout: later } = globalThis;
  mock.method(globalThis, 'setTimeout', (done, ms, ...rest) => later(done, ms > 30_000 ? ms : 0, ...rest));
});
afterEach(() => {
  mock.restoreAll();
  assert.deepEqual(nock.pendingMocks(), []);
  nock.cleanAll();
});

test('the connection is checked against /me of the server of the user', async () => {
  const { validate } = looptake.auth;
  const check = () => validate({ auth: auth.props });
  api()
    .get('/me')
    .reply(200, ok({ team: {} }));
  assert.deepEqual(await check(), { valid: true });
  api().get('/me').reply(401, refusal('unauthorized', 'x'));
  assert.match((await check()).error, /key is not valid/);
  api().get('/me').reply(200, '<html>');
  assert.match((await check()).error, /must end in \/api\/v1/);
  api().get('/me').reply(301, '', { location: 'https://other.example.com' });
  assert.match((await check()).error, /must end in \/api\/v1/);
});

test('an image sends the filled fields and waits for the run', async () => {
  api()
    .post('/lab/runs', { kind: 'image', models: ['lab/m'], prompt: 'A fox', aspectRatio: '1:1', count: 1, draft: true })
    .matchHeader('idempotency-key', uuid)
    .reply(202, ok(labRun('queued')));
  api()
    .get('/lab/runs/r')
    .reply(200, ok(labRun('running')));
  api()
    .get('/lab/runs/r')
    .reply(200, ok(labRun('succeeded', { outputs: [image] })));
  const input = {
    model: 'lab/m',
    prompt: 'A fox',
    references: [],
    aspect_ratio: '1:1',
    resolution: null,
    count: 1,
    draft: true,
  };
  assert.deepEqual(await run('generate_image', input), {
    id: 'r',
    type: 'generation',
    status: 'succeeded',
    url: image.url,
    files: [image],
  });
});

test('a wait of 0 goes on at once', async () => {
  api()
    .post('/lab/runs', { kind: 'speech', models: ['lab/s'], prompt: 'Hello', voice: 'ada' })
    .reply(202, ok(labRun('queued')));
  const started = await run('generate_speech', { model: 'lab/s', text: 'Hello', voice: 'ada', wait_seconds: 0 });
  assert.deepEqual(started, { id: 'r', type: 'generation', status: 'queued', url: null, files: [] });
});

test('a video without sound says so, and a failed run fails the step with its reason', async () => {
  api()
    .post('/lab/runs', {
      kind: 'video',
      models: ['lab/v'],
      prompt: 'Waves',
      firstFrame: 'https://e.com/a.png',
      seconds: 4,
      audio: false,
    })
    .reply(202, ok(labRun('failed', { error: 'The model refused the picture.' })));
  const input = { model: 'lab/v', prompt: 'Waves', first_frame: 'https://e.com/a.png', seconds: 4, sound: false };
  await assert.rejects(
    run('generate_video', input),
    /^Error: The generation r failed: The model refused the picture\.$/,
  );
});

test('a busy server gets the same key again, and a refusal has the words of the API', async () => {
  const keys = [];
  const create = () =>
    api()
      .post('/lab/runs')
      .matchHeader('idempotency-key', (key) => keys.push(key) > 0);
  create().reply(429, refusal('rate_limited', 'Too many requests.'), { 'retry-after': '2' });
  create().reply(502, '<html>');
  create().reply(202, ok(labRun('succeeded', { outputs: [image] })));
  assert.equal((await run('generate_image', { model: 'lab/m', prompt: 'A fox' })).url, image.url);
  assert.equal(new Set(keys).size, 1);
  api().post('/lab/runs').reply(429, refusal('rate_limited', 'Too many requests.'), { 'retry-after': '900' });
  await assert.rejects(run('generate_image', { model: 'lab/m', prompt: 'A fox' }), /^Error: Too many requests\.$/);
  api().post('/lab/runs').reply(402, refusal('usage_limit_reached', 'The plan has no credits left.'));
  await assert.rejects(
    run('generate_image', { model: 'lab/m', prompt: 'A fox' }),
    /^Error: The plan has no credits left\.$/,
  );
});

const stages = (status, error) => [
  { stage: 'brief', status: 'done' },
  { stage: 'script', status, error },
  { stage: 'cast', status: 'waiting' },
];

test('a production runs through without stops, and gives the export', async () => {
  const idea = `${'A long idea '.repeat(10)}`.trim();
  api()
    .post('/productions', {
      template: 'trailer',
      idea,
      title: idea.slice(0, 80),
      gates: { script: 'auto', storyboard: 'auto' },
    })
    .reply(201, ok({ id: 'p', status: 'running', stages: stages('queued') }));
  api()
    .get('/productions/p')
    .reply(200, ok({ id: 'p', status: 'done', stages: stages('done') }));
  api()
    .get('/productions/p/export')
    .reply(
      200,
      ok({
        videoUrl: 'https://cdn.example.com/p.mp4',
        posterUrl: 'https://cdn.example.com/p.png',
        srtUrl: null,
        durationMs: 15500,
      }),
    );
  const made = await run('make_production', { template: 'trailer', idea });
  assert.equal(made.url, 'https://cdn.example.com/p.mp4');
  assert.equal(made.stage, null);
  assert.deepEqual(
    made.files.map(({ kind }) => kind),
    ['video', 'image'],
  );
});

test('a production that stops for approval ends the wait, and a failed one names its error', async () => {
  api()
    .post('/productions', { template: 'trailer', idea: 'x', title: 'T' })
    .reply(201, ok({ id: 'p', status: 'approval', stages: stages('approval') }));
  const waits = await run('make_production', { template: 'trailer', idea: 'x', title: ' T ', approve: true });
  assert.deepEqual(waits, { id: 'p', type: 'production', status: 'approval', stage: 'script', url: null, files: [] });
  api()
    .get('/productions/p')
    .reply(200, ok({ id: 'p', status: 'failed', stages: stages('failed', 'No model.') }));
  await assert.rejects(run('get_result', { type: 'production', id: ' p ' }), /The production p failed: No model\./);
});

const app = {
  id: 'dub',
  name: 'Dub',
  summary: 'Your clip in another language',
  inputs: [
    { key: 'clip', kind: 'video', label: 'Your clip', hint: 'An MP4.', optional: false },
    { key: 'note', kind: 'text', label: 'Note', placeholder: 'calm', optional: true },
    {
      key: 'language',
      kind: 'choice',
      label: 'Language',
      optional: false,
      options: [{ value: 'de', label: 'German' }],
    },
  ],
  steps: [{ tool: 'faceswap' }],
};

test('an app shows its own inputs, and gives the files of its last steps', async () => {
  api().get('/apps/dub').reply(200, ok(app));
  const fields = await actions.run_app.props.inputs.props({ auth, app: 'dub' }, {});
  assert.deepEqual(Object.keys(fields), ['clip', 'note', 'language', 'seconds', 'consent']);
  assert.deepEqual(
    [fields.clip.displayName, fields.clip.required, fields.note.required],
    ['Your clip (URL)', true, false],
  );

  const step = (number, from, runId) => ({ number, from, runId });
  const chain = {
    id: 'c',
    status: 'succeeded',
    error: null,
    steps: [step(1, [], 'r1'), step(2, [1], 'r2'), step(3, [1], 'r3')],
  };
  api()
    .post('/apps/dub/runs', { inputs: { clip: 'https://e.com/a.mp4', language: 'de' }, seconds: 6, consent: true })
    .reply(202, ok(chain));
  api()
    .get('/lab/runs/r2')
    .reply(200, ok(labRun('succeeded', { outputs: [image, image] })));
  api()
    .get('/lab/runs/r3')
    .reply(200, ok(labRun('succeeded', { outputs: [image] })));
  const made = await run('run_app', {
    app: 'dub',
    inputs: { clip: 'https://e.com/a.mp4', note: '', language: 'de', seconds: 6, consent: true },
  });
  assert.deepEqual([made.type, made.files.length], ['app_run', 3]);
});

test('a file goes to the storage without the key', async () => {
  const headers = { 'Content-Type': 'image/png', 'Cache-Control': 'public' };
  api()
    .post('/uploads', { filename: 'unknown', contentType: 'image/png', bytes: 12 })
    .reply(201, ok({ assetId: 'f', uploadUrl: 'https://s3.example.com/f?sign=1', method: 'PUT', headers }));
  nock('https://s3.example.com', {
    reqheaders: { 'content-type': 'image/png', 'cache-control': 'public' },
    badheaders: ['authorization'],
  })
    .put('/f?sign=1')
    .reply(200);
  api()
    .post('/uploads/f/complete')
    .reply(201, ok({ id: 'f', kind: 'image', url: 'https://cdn.example.com/f.png', bytes: 3 }));
  const file = (start) => ({
    filename: 'unknown',
    extension: undefined,
    data: Buffer.from(start.padEnd(12, '\0'), 'latin1'),
  });
  assert.deepEqual(await run('upload_file', { file: file('\x89PNG') }), {
    id: 'f',
    kind: 'image',
    url: 'https://cdn.example.com/f.png',
  });
  await assert.rejects(run('upload_file', { file: file('GIF89a') }), /takes PNG, JPEG/);
  for (const [start, contentType] of [
    ['RIFF\0\0\0\0WAVE', 'audio/wav'],
    ['\0\0\0 ftypqt  ', 'video/quicktime'],
    ['\0\0\0 ftypisom', 'video/mp4'],
  ]) {
    api()
      .post('/uploads', { filename: 'unknown', contentType, bytes: 12 })
      .reply(400, refusal('invalid_input', 'stop'));
    await assert.rejects(run('upload_file', { file: file(start) }), /stop/);
  }
});

test('the dropdowns read the server, or say why they are empty', async () => {
  const { model, aspect_ratio: ratio, resolution } = actions.generate_image.props;
  const models = [
    { id: 'lab/m', name: 'M', aspectRatios: ['1:1', '9:16'], durations: [], price: { rates: { '*': 0.1, '1K': 0.1 } } },
  ];
  const list = () => api().get('/models').query({ kind: 'image', available: 'true' }).reply(200, ok({ models }));
  assert.equal((await model.options({}, {})).placeholder, 'Connect Looptake first.');
  assert.equal((await ratio.options({ auth }, {})).placeholder, 'Select a model first.');
  list();
  assert.deepEqual((await model.options({ auth }, {})).options, [{ value: 'lab/m', label: 'M' }]);
  list();
  assert.deepEqual(
    (await ratio.options({ auth, model: 'lab/m' }, {})).options.map(({ value }) => value),
    ['1:1', '9:16'],
  );
  list();
  assert.deepEqual((await resolution.options({ auth, model: 'lab/m' }, {})).options, [{ value: '1K', label: '1K' }]);
  api().get('/models').query(true).reply(403, refusal('forbidden_scope', 'The key has no such scope.'));
  assert.equal((await model.options({ auth }, {})).placeholder, 'The key has no such scope.');
});

test('the trigger makes its webhook, starts once for each signed event, and removes the webhook', async () => {
  const data = new Map();
  const store = {
    get: async (key) => data.get(key) ?? null,
    put: async (key, value) => data.set(key, value),
    delete: async (key) => data.delete(key),
  };
  const context = {
    auth,
    propsValue: { events: ['lab.item.finished'] },
    store,
    webhookUrl: 'https://ap.example.com/h',
  };
  api()
    .get('/webhooks')
    .reply(
      200,
      ok([
        { id: 'old', url: 'https://ap.example.com/h' },
        { id: 'other', url: 'https://e.com' },
      ]),
    );
  api().delete('/webhooks/old').reply(200, ok({}));
  api()
    .post('/webhooks', { url: 'https://ap.example.com/h', events: ['lab.item.finished'] })
    .reply(201, ok({ id: 'w', secret: 's' }));
  await trigger.onEnable(context);

  const deliver = (event, { secret = 's', age = 0 } = {}) => {
    const rawBody = JSON.stringify(event);
    const t = Math.floor(Date.now() / 1000) - age;
    const v1 = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
    return trigger.run({
      ...context,
      payload: { rawBody, body: event, headers: { 'looptake-signature': `t=${t},v1=${v1}` } },
    });
  };
  const event = { id: 'd', event: 'lab.item.finished', createdAt: 'T', data: { runId: 'r', outputs: [image] } };
  assert.deepEqual(await deliver(event, { secret: 'wrong' }), []);
  assert.deepEqual(await deliver(event, { age: 600 }), []);
  assert.deepEqual(await deliver(event), [
    { event_id: 'd', event: 'lab.item.finished', created_at: 'T', url: image.url, runId: 'r', outputs: [image] },
  ]);
  assert.deepEqual(await deliver(event), []);
  assert.deepEqual(await trigger.run({ ...context, payload: { rawBody: '{}', headers: {} } }), []);

  api()
    .get('/webhooks')
    .reply(200, ok([{ id: 'w', url: 'https://ap.example.com/h' }]));
  api().delete('/webhooks/w').reply(200, ok({}));
  await trigger.onDisable(context);
  assert.equal(data.size, 0);
  assert.equal((await trigger.test({ propsValue: { events: ['post.failed', 'content.ready'] } })).length, 2);
});
