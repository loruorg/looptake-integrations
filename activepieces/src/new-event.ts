import { createTrigger, Property, TriggerStrategy } from '@activepieces/pieces-framework';

import { looptakeAuth } from './auth';
import { call, type Connection } from './client';
import { isSignatureValid } from './signature';

const SUBSCRIPTION = 'looptake_webhook';
const SEEN = 'looptake_deliveries';
const SEEN_KEPT = 100;

type Webhook = { id: string; url: string };
type Subscription = { id: string; secret: string };
type Delivery = {
  id: string;
  event: string;
  createdAt: string;
  data: { outputs?: ({ url: string } & Record<string, unknown>)[]; outputUrl?: string } & Record<string, unknown>;
};

const workspaceId = '91e14cbf-2c80-4b3b-a6bf-776bbde6b54c';
const target = { platform: 'instagram', outcome: 'posted', url: 'https://www.instagram.com/reel/abc/' };
const at = { id: '5b0d6f0a-6e0a-4a3e-8f2f-0d7a2d0e9b11', createdAt: '2027-01-12T09:00:00Z' };
const SAMPLES: Record<string, Delivery> = {
  'lab.item.finished': {
    ...at,
    event: 'lab.item.finished',
    data: {
      itemId: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
      runId: '5d8f2c1a-7b3e-4c9d-8e1f-2a3b4c5d6e7f',
      workspaceId,
      model: 'lab/video-model',
      tier: '720p',
      status: 'succeeded',
      outputs: [
        { url: 'https://cdn.looptake.com/media/0a1b2c3d.mp4', kind: 'video', width: 720, height: 1280, seconds: 5 },
      ],
    },
  },
  'content.ready': {
    ...at,
    event: 'content.ready',
    data: {
      contentId: '3c2b1a0f-9e8d-4c7b-a6f5-e4d3c2b1a09f',
      workspaceId,
      outputUrl: 'https://cdn.looptake.com/r/3c2b1a0f.mp4',
      thumbnailUrl: 'https://cdn.looptake.com/t/3c2b1a0f.png',
      durationMs: 15000,
    },
  },
  'post.published': {
    ...at,
    event: 'post.published',
    data: {
      postId: '7f6e5d4c-3b2a-4190-8f7e-6d5c4b3a2910',
      workspaceId,
      status: 'posted',
      sandbox: false,
      targets: [target],
    },
  },
  'post.failed': {
    ...at,
    event: 'post.failed',
    data: {
      postId: '7f6e5d4c-3b2a-4190-8f7e-6d5c4b3a2910',
      workspaceId,
      status: 'failed',
      sandbox: false,
      targets: [{ ...target, outcome: 'failed', url: null }],
    },
  },
};

const outputOf = ({ id, event, createdAt, data }: Delivery) => ({
  event_id: id,
  event,
  created_at: createdAt,
  url: data.outputs?.[0]?.url ?? data.outputUrl ?? null,
  ...data,
});

/** Removes the webhooks that match. One that a person already removed in Looptake is no failure. */
async function unsubscribe(connection: Connection, matches: (webhook: Webhook) => boolean): Promise<void> {
  const webhooks = await call<Webhook[]>(connection, 'GET', '/webhooks');
  await Promise.all(webhooks.filter(matches).map(({ id }) => call(connection, 'DELETE', `/webhooks/${id}`)));
}

export const newEvent = createTrigger({
  auth: looptakeAuth,
  name: 'new_event',
  displayName: 'Generation Ready or Post Published',
  description: 'Starts when a generation or a video is ready, or when a post is published or fails.',
  aiMetadata: {
    description:
      'Starts a flow when Looptake finishes a generation or a video, or when a post is published or fails. Gives the URL of the file and the IDs.',
  },
  outputSchema: {
    fields: [
      { key: 'event', label: 'Event' },
      { key: 'url', label: 'URL', format: 'url' },
      { key: 'created_at', label: 'Time', format: 'datetime' },
      { key: 'event_id', label: 'Event ID' },
      { key: 'workspaceId', label: 'Workspace ID' },
    ],
  },
  type: TriggerStrategy.WEBHOOK,
  props: {
    events: Property.StaticMultiSelectDropdown({
      displayName: 'Events',
      required: true,
      defaultValue: ['lab.item.finished'],
      options: {
        options: [
          { value: 'lab.item.finished', label: 'An image, a clip or a recording is ready' },
          { value: 'content.ready', label: 'A studio video is ready' },
          { value: 'post.published', label: 'A post is published' },
          { value: 'post.failed', label: 'A post failed' },
        ],
      },
    }),
  },
  sampleData: outputOf(SAMPLES['lab.item.finished']!),
  async onEnable({ auth, propsValue: { events }, store, webhookUrl }) {
    // Looptake takes one webhook for each address, and gives its secret only when it makes it.
    await unsubscribe(auth.props, ({ url }) => url === webhookUrl);
    const { id, secret } = await call<Subscription>(auth.props, 'POST', '/webhooks', { url: webhookUrl, events });
    await store.put<Subscription>(SUBSCRIPTION, { id, secret });
  },
  async onDisable({ auth, store }) {
    const subscription = await store.get<Subscription>(SUBSCRIPTION);
    if (subscription) await unsubscribe(auth.props, ({ id }) => id === subscription.id);
    await store.delete(SUBSCRIPTION);
    await store.delete(SEEN);
  },
  async run({ payload: { headers, rawBody }, store }) {
    const subscription = await store.get<Subscription>(SUBSCRIPTION);
    const raw = String(rawBody ?? '');
    if (!subscription || !isSignatureValid(raw, headers['looptake-signature'], subscription.secret)) return [];

    // Looptake sends an event again when an answer is lost.
    const delivery = JSON.parse(raw) as Delivery;
    const seen = (await store.get<string[]>(SEEN)) ?? [];
    if (seen.includes(delivery.id)) return [];
    await store.put(SEEN, [...seen, delivery.id].slice(-SEEN_KEPT));
    return [outputOf(delivery)];
  },
  async test({ propsValue: { events } }) {
    return events.flatMap((event) => SAMPLES[event] ?? []).map(outputOf);
  },
});
