import { createAction, Property } from '@activepieces/pieces-framework';

import { looptakeAuth } from '../auth';
import {
  aspectRatioField,
  draftField,
  modelField,
  NO_RETRY,
  resolutionField,
  RESULT,
  secondsField,
  waitField,
} from '../fields';
import { filled, start } from '../jobs';

export const generateVideo = createAction({
  auth: looptakeAuth,
  name: 'generate_video',
  displayName: 'Generate Video',
  description: 'Makes one clip from a prompt, also from a first frame.',
  aiMetadata: {
    description:
      'Makes one video clip from a prompt on one model, optionally from a first frame, a last frame or reference images, and gives its URL. Each call makes and bills a new clip.',
    idempotent: false,
  },
  outputSchema: RESULT,
  errorHandlingOptions: NO_RETRY,
  props: {
    model: modelField('video'),
    prompt: Property.LongText({ displayName: 'Prompt', required: true }),
    first_frame: Property.ShortText({
      displayName: 'First Frame URL',
      description: 'The image that the clip starts on, such as the URL of Generate Image or of Upload a File.',
      required: false,
    }),
    last_frame: Property.ShortText({
      displayName: 'Last Frame URL',
      description: 'The image that the clip ends on.',
      required: false,
    }),
    references: Property.Array({
      displayName: 'Reference Image URLs',
      description: 'Images of people, products or places that the clip shows.',
      required: false,
    }),
    seconds: secondsField,
    aspect_ratio: aspectRatioField('video'),
    resolution: resolutionField('video'),
    sound: Property.Checkbox({
      displayName: 'Sound',
      description: 'Turn it off for a clip without sound. Some models never make sound.',
      required: false,
      defaultValue: true,
    }),
    draft: draftField,
    wait_seconds: waitField(540),
  },
  async run({ auth, propsValue }) {
    const { model, prompt, first_frame: firstFrame, last_frame: lastFrame, references, seconds, draft } = propsValue;
    const body = filled({
      kind: 'video',
      models: [model],
      prompt,
      firstFrame,
      lastFrame,
      references,
      seconds,
      aspectRatio: propsValue.aspect_ratio,
      tier: propsValue.resolution,
      audio: propsValue.sound === false ? false : undefined,
      draft,
    });
    return await start(auth.props, 'generation', '/lab/runs', body, propsValue.wait_seconds);
  },
});
