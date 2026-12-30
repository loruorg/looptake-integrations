// Installs a package in a running Activepieces and lets flows use the actions and the trigger against
// a real Looptake. Usage: e2e.mjs URL ARCHIVE (see run.sh for the environment).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const [url, archive] = process.argv.slice(2);
const { LOOPTAKE_API_KEY: apiKey, LOOPTAKE_API_URL: baseUrl } = process.env;
const {
  LOOPTAKE_IMAGE_MODEL: imageModel,
  LOOPTAKE_VIDEO_MODEL: videoModel,
  LOOPTAKE_SPEECH_MODEL: speechModel,
} = process.env;
const { name: pieceName, version: pieceVersion } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
);
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

let token;
async function call(method, path, body, status) {
  const isForm = body instanceof FormData;
  const response = await fetch(`${url}/api/v1${path}`, {
    method,
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body && !isForm && { 'content-type': 'application/json' }),
    },
    body: isForm ? body : body && JSON.stringify(body),
  });
  const text = await response.text();
  assert.ok(
    status ? response.status === status : response.ok,
    `${method} ${path}: ${response.status} ${text.slice(0, 600)}`,
  );
  return text ? JSON.parse(text) : undefined;
}

const person = {
  email: 'sam@example.com',
  password: 'Password1234!',
  firstName: 'Sam',
  lastName: 'Reed',
  trackEvents: false,
  newsLetter: false,
};
const signedUp = await call('POST', '/authentication/sign-up', person);
token = signedUp.token;
const projectId = signedUp.projectId ?? (await call('GET', '/projects')).data[0].id;

async function install(fields, file) {
  const form = new FormData();
  for (const [key, value] of Object.entries({ scope: 'PLATFORM', ...fields })) form.set(key, value);
  if (file) form.set('pieceArchive', new Blob([readFileSync(file)]), 'piece.tgz');
  await call('POST', '/pieces', form);
}
await install({ packageType: 'ARCHIVE', pieceName, pieceVersion }, archive);
const piece = await call('GET', `/pieces/${pieceName}?version=${pieceVersion}&projectId=${projectId}`);
assert.equal(piece.displayName, 'Looptake');
assert.equal(Object.keys(piece.actions).length, 8);
console.log('ok: install');

const connection = (key) => ({
  externalId: 'looptake',
  displayName: 'Looptake',
  pieceName,
  pieceVersion,
  projectId,
  type: 'CUSTOM_AUTH',
  value: { type: 'CUSTOM_AUTH', props: { baseUrl, apiKey: key } },
});
assert.match(JSON.stringify(await call('POST', '/app-connections', connection('lt_live_no'), 400)), /key is not valid/);
await call('POST', '/app-connections', connection(apiKey));
console.log('ok: connection');

const auth = "{{connections['looptake']}}";
const options = async (actionOrTriggerName, propertyName, input = {}) =>
  (
    await call('POST', '/pieces/options', {
      projectId,
      pieceName,
      pieceVersion,
      actionOrTriggerName,
      propertyName,
      input: { auth, ...input },
    })
  ).options;
const models = (await options('generate_image', 'model')).options;
assert.ok(models.some(({ value }) => value === imageModel));
assert.ok((await options('generate_video', 'seconds', { model: videoModel })).options.length > 0);
assert.ok((await options('make_production', 'template')).options.length > 0);
assert.ok((await options('run_app', 'app')).options.length > 0);
assert.ok((await options('run_app', 'inputs', { app: 'vertical-reframe' })).clip);
console.log('ok: the dropdowns read the server');

const lastUpdatedDate = new Date().toISOString();
const part = (type, name, displayName, about, key, input) => ({
  name,
  valid: true,
  displayName,
  lastUpdatedDate,
  type,
  ...(type === 'PIECE' && { skip: false }),
  settings: {
    ...about,
    [type === 'PIECE' ? 'actionName' : 'triggerName']: key,
    input,
    propertySettings: Object.fromEntries(Object.keys(input).map((k) => [k, { type: 'MANUAL' }])),
  },
});
const own = { pieceName, pieceVersion };
const action = (name, key, displayName, input) => part('PIECE', name, displayName, own, key, { auth, ...input });

async function publishFlow(displayName, trigger, steps) {
  const flow = await call('POST', '/flows', { displayName, projectId });
  const chain = steps.reduceRight((nextAction, step) => ({ ...step, ...(nextAction && { nextAction }) }), undefined);
  const change = (type, request) => call('POST', `/flows/${flow.id}`, { type, request });
  await change('IMPORT_FLOW', {
    displayName,
    trigger: { ...trigger, nextAction: chain },
    schemaVersion: null,
    notes: null,
  });
  await change('LOCK_AND_PUBLISH', { status: 'ENABLED' });
  for (let i = 0; i < 60; i++) {
    if ((await call('GET', `/flows/${flow.id}?projectId=${projectId}`)).status === 'ENABLED') return flow.id;
    await pause(500);
  }
  assert.fail(`the flow ${displayName} is not on`);
}

async function finishedRun(flowId) {
  for (let i = 0; i < 600; i++) {
    const { data } = await call('GET', `/flow-runs?projectId=${projectId}&flowId=${flowId}&limit=10`);
    const done = data.find(({ status }) => !['RUNNING', 'QUEUED', 'PAUSED'].includes(status));
    if (done) {
      const run = await call('GET', `/flow-runs/${done.id}`);
      const failed = Object.entries(run.steps).filter(([, step]) => step.status === 'FAILED');
      assert.equal(
        run.status,
        'SUCCEEDED',
        failed.map(([name, step]) => `${name}: ${JSON.stringify(step.errorMessage)}`).join('\n'),
      );
      return run.steps;
    }
    await pause(1000);
  }
  assert.fail(`no run of flow ${flowId}`);
}

// A new Activepieces has no pieces until its first sync, so the test installs the one it needs.
const webhook = { pieceName: '@activepieces/piece-webhook' };
webhook.pieceVersion = (await (await fetch(`https://registry.npmjs.org/${webhook.pieceName}/latest`)).json()).version;
await install({ packageType: 'REGISTRY', ...webhook });

const listen = await publishFlow(
  'When a picture is ready',
  part('PIECE_TRIGGER', 'trigger', 'Picture ready', own, 'new_event', { auth, events: ['lab.item.finished'] }),
  [action('step_1', 'get_result', 'Read the run', { type: 'generation', id: "{{trigger['runId']}}", wait_seconds: 0 })],
);
console.log('ok: the trigger makes its webhook');

const make = await publishFlow(
  'Product clip from one line',
  part('PIECE_TRIGGER', 'trigger', 'New product', webhook, 'catch_webhook', { authType: 'none', authFields: {} }),
  [
    action('step_1', 'generate_image', 'Product picture', {
      model: imageModel,
      prompt: '{{trigger.body.prompt}}',
      references: [],
      aspect_ratio: '1:1',
      count: 1,
      draft: true,
      wait_seconds: 300,
    }),
    action('step_2', 'upload_file', 'Save the picture', { file: "{{step_1['url']}}" }),
    action('step_3', 'generate_video', 'Clip from the picture', {
      model: videoModel,
      prompt: 'A slow push in, the steam rises.',
      first_frame: "{{step_2['url']}}",
      references: [],
      seconds: 3,
      sound: false,
      draft: true,
      wait_seconds: 540,
    }),
    action('step_4', 'run_app', 'Vertical version', {
      app: 'vertical-reframe',
      inputs: { clip: "{{step_3['url']}}", seconds: 3 },
      draft: true,
      wait_seconds: 540,
    }),
    action('step_5', 'generate_speech', 'Voice line', {
      model: speechModel,
      text: 'Fresh coffee, every morning.',
      wait_seconds: 0,
    }),
    action('step_6', 'get_result', 'Wait for the voice', {
      type: 'generation',
      id: "{{step_5['id']}}",
      wait_seconds: 300,
    }),
    action('step_7', 'custom_api_call', 'Check the key', {
      url: { url: '/me' },
      method: 'GET',
      headers: {},
      queryParams: {},
      failsafe: false,
      body_type: 'none',
      body: {},
    }),
  ],
);
await call('POST', `/webhooks/${make}`, {
  prompt: 'A cup of coffee on a wooden table by a window, morning light, photo',
});
const steps = await finishedRun(make);
for (const [step, kind] of [
  ['step_1', 'image'],
  ['step_3', 'video'],
  ['step_4', 'video'],
  ['step_6', 'audio'],
]) {
  const { files } = steps[step].output;
  assert.equal(files[0].kind, kind);
  assert.ok((await fetch(files[0].url)).ok, `${step}: the file does not open`);
}
assert.equal(steps.step_2.output.kind, 'image');
assert.equal(steps.step_5.output.url, null);
assert.equal(steps.step_7.output.status, 200);
console.log('ok: each action ran in a flow, and its files open');

const heard = await finishedRun(listen);
assert.equal(heard.trigger.output.event, 'lab.item.finished');
assert.equal(heard.step_1.output.status, 'succeeded');
console.log('ok: a finished generation starts a flow');
if (process.env.KEEP) {
  console.log(`Flow: ${url}/projects/${projectId}/flows/${make}`);
} else {
  await call('POST', `/flows/${listen}`, { type: 'CHANGE_STATUS', request: { status: 'DISABLED' } });
  await pause(5000);
}
