import { PieceAuth, Property } from '@activepieces/pieces-framework';

import { call } from './client';

export const looptakeAuth = PieceAuth.CustomAuth({
  description: `1. In Looptake, open **Settings > Developers** and create an API key with the scopes \`generations:read\`, \`generations:write\` and \`assets:write\`. The trigger also needs \`webhooks:write\`.
2. Copy the key. It starts with \`lt_live_\`.

Each [self-hosted server](https://looptake.com/developers/docs/self-host) has keys. On Looptake Cloud, keys come with every plan, also Free.`,
  required: true,
  props: {
    baseUrl: Property.ShortText({
      displayName: 'API URL',
      description: 'For your own server, its address and `/api/v1`, such as `https://studio.example.com/api/v1`.',
      required: true,
      defaultValue: 'https://looptake.com/api/v1',
    }),
    apiKey: PieceAuth.SecretText({ displayName: 'API Key', required: true }),
  },
  validate: async ({ auth }) => {
    try {
      await call(auth, 'GET', '/me');
      return { valid: true };
    } catch (error) {
      return { valid: false, error: error instanceof Error ? error.message : 'Looptake did not answer.' };
    }
  },
});
