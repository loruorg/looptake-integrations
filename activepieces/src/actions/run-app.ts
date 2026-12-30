import { createAction, type DynamicPropsValue, type InputPropertyMap, Property } from '@activepieces/pieces-framework';

import { looptakeAuth } from '../auth';
import { call } from '../client';
import { draftField, load, NO_RETRY, RESULT, waitField } from '../fields';
import { filled, start } from '../jobs';

type Input = {
  key: string;
  kind: 'image' | 'video' | 'audio' | 'character' | 'product' | 'location' | 'text' | 'url' | 'choice';
  label: string;
  hint?: string;
  placeholder?: string;
  optional: boolean;
  options?: { value: string; label: string }[];
};
type App = { id: string; name: string; summary: string; inputs: Input[]; steps: { tool: string }[] };

function fieldOf({ kind, label, hint, placeholder, optional, options = [] }: Input) {
  const field = {
    displayName: label,
    required: !optional,
    description: hint ?? (placeholder ? `Such as ${placeholder}` : undefined),
  };
  if (kind === 'choice') return Property.StaticDropdown({ ...field, options: { options } });
  if (kind === 'text') return Property.LongText(field);
  return Property.ShortText({ ...field, displayName: kind === 'url' ? label : `${label} (URL)` });
}

export const runApp = createAction({
  auth: looptakeAuth,
  name: 'run_app',
  displayName: 'Run an App',
  description: 'Runs a one-click app, such as Headshot, Product 360, Dub or Click to ad.',
  aiMetadata: {
    description:
      'Runs one of the one-click apps of Looptake with its inputs and gives the URLs of what it made. Each call makes and bills a new result.',
    idempotent: false,
  },
  outputSchema: RESULT,
  errorHandlingOptions: NO_RETRY,
  props: {
    app: Property.Dropdown({
      auth: looptakeAuth,
      displayName: 'App',
      description: 'The apps that your Looptake can run now.',
      required: true,
      refreshers: [],
      options: ({ auth }) =>
        load(auth, async (connection) =>
          (await call<App[]>(connection, 'GET', '/apps')).map(({ id, name, summary }) => ({
            value: id,
            label: `${name}: ${summary}`,
          })),
        ),
    }),
    inputs: Property.DynamicProperties({
      auth: looptakeAuth,
      displayName: 'Inputs',
      required: true,
      refreshers: ['app'],
      props: async ({ auth, app: chosen }) => {
        if (!auth || !chosen) return {};
        const { inputs, steps } = await call<App>(auth.props, 'GET', `/apps/${String(chosen)}`);
        const fields: InputPropertyMap = Object.fromEntries(inputs.map((input) => [input.key, fieldOf(input)]));
        if (inputs.some(({ kind }) => kind === 'video')) {
          fields['seconds'] = Property.Number({ displayName: 'Length of the Clip in Seconds', required: true });
        }
        if (steps.some(({ tool }) => tool === 'faceswap')) {
          fields['consent'] = Property.Checkbox({
            displayName: 'I have the right to use this face. I will not use it to impersonate or mislead anyone.',
            required: true,
            defaultValue: false,
          });
        }
        return fields;
      },
    }),
    draft: draftField,
    wait_seconds: waitField(540),
  },
  async run({ auth, propsValue: { app, inputs, draft, wait_seconds: wait } }) {
    const { seconds, consent, ...own } = inputs as DynamicPropsValue;
    const body = filled({ inputs: filled(own), seconds, consent, draft });
    return await start(auth.props, 'app_run', `/apps/${app}/runs`, body, wait);
  },
});
