import { createAction, Property } from '@activepieces/pieces-framework';

import { looptakeAuth } from '../auth';
import { modelField, NO_RETRY, RESULT, voiceField, waitField } from '../fields';
import { filled, start } from '../jobs';

export const generateSpeech = createAction({
  auth: looptakeAuth,
  name: 'generate_speech',
  displayName: 'Generate Speech',
  description: 'Speaks a text and gives an MP3.',
  aiMetadata: {
    description:
      'Speaks a text in a stock voice and gives the URL of an MP3. Each call makes and bills a new recording.',
    idempotent: false,
  },
  outputSchema: RESULT,
  errorHandlingOptions: NO_RETRY,
  props: {
    model: modelField('speech'),
    text: Property.LongText({ displayName: 'Text', required: true }),
    voice: voiceField,
    instructions: Property.ShortText({
      displayName: 'Delivery',
      description: 'Tone, pace or emotion, such as `Warm and unhurried`. Models without this setting ignore it.',
      required: false,
    }),
    wait_seconds: waitField(300),
  },
  async run({ auth, propsValue: { model, text: prompt, voice, instructions, wait_seconds: wait } }) {
    const body = filled({ kind: 'speech', models: [model], prompt, voice, instructions });
    return await start(auth.props, 'generation', '/lab/runs', body, wait);
  },
});
