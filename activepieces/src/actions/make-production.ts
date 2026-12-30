import { createAction, Property } from '@activepieces/pieces-framework';

import { looptakeAuth } from '../auth';
import { call } from '../client';
import { draftField, load, NO_RETRY, RESULT, waitField } from '../fields';
import { filled, start } from '../jobs';

const TITLE_LENGTH = 80;
/** The stages where the templates stop for a person. */
const NO_STOPS = { script: 'auto', storyboard: 'auto' };

export const makeProduction = createAction({
  auth: looptakeAuth,
  name: 'make_production',
  displayName: 'Make a Production',
  description: 'Makes a whole video from one idea: script, cast, storyboard, shots, voice, music and edit.',
  aiMetadata: {
    description:
      'Makes a whole video with many shots from one idea: Looptake writes the script and makes the cast, the storyboard, the shots, the sound and the edit. It takes many minutes, so start it with a wait of 0 and read it later with Get a Run or Production. Each call makes and bills a new production.',
    idempotent: false,
  },
  outputSchema: { fields: [...RESULT.fields, { key: 'stage', label: 'Stage' }] },
  errorHandlingOptions: NO_RETRY,
  props: {
    template: Property.Dropdown({
      auth: looptakeAuth,
      displayName: 'Template',
      description: 'The form of the video. It sets the frame, the length and the style.',
      required: true,
      refreshers: [],
      options: ({ auth }) =>
        load(auth, async (connection) =>
          (await call<{ id: string; name: string }[]>(connection, 'GET', '/productions/templates')).map(
            ({ id, name }) => ({ value: id, label: name }),
          ),
        ),
    }),
    idea: Property.LongText({
      displayName: 'Idea',
      description: 'What the video is about, in your own words.',
      required: true,
    }),
    title: Property.ShortText({
      displayName: 'Title',
      description: 'Leave it empty to use the start of the idea.',
      required: false,
    }),
    aspect_ratio: Property.StaticDropdown({
      displayName: 'Aspect Ratio',
      description: 'Leave it empty for the one of the template.',
      required: false,
      options: { options: ['9:16', '16:9', '1:1', '4:5'].map((value) => ({ value, label: value })) },
    }),
    seconds: Property.Number({
      displayName: 'Length in Seconds',
      description: 'The length to aim for. Leave it empty for the one of the template.',
      required: false,
    }),
    language: Property.ShortText({
      displayName: 'Language',
      description: 'The language of the lines, such as `en` or `pt-BR`.',
      required: false,
    }),
    draft: draftField,
    approve: Property.Checkbox({
      displayName: 'Stop for Approval',
      description: 'Stop after the script and after the storyboard, until a person approves them in Looptake.',
      required: false,
      defaultValue: false,
    }),
    wait_seconds: waitField(0),
  },
  async run({ auth, propsValue }) {
    const { template, idea, seconds, language, draft } = propsValue;
    const body = filled({
      template,
      idea,
      title: propsValue.title?.trim() || idea.trim().slice(0, TITLE_LENGTH),
      aspect: propsValue.aspect_ratio,
      seconds,
      language,
      draft,
      gates: propsValue.approve ? undefined : NO_STOPS,
    });
    return await start(auth.props, 'production', '/productions', body, propsValue.wait_seconds);
  },
});
