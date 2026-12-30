import { createAction, Property } from '@activepieces/pieces-framework';

import { looptakeAuth } from '../auth';
import { aspectRatioField, draftField, modelField, NO_RETRY, resolutionField, RESULT, waitField } from '../fields';
import { filled, start } from '../jobs';

export const generateImage = createAction({
  auth: looptakeAuth,
  name: 'generate_image',
  displayName: 'Generate Image',
  description: 'Makes one or more images from a prompt, also from reference images.',
  aiMetadata: {
    description:
      'Makes images from a prompt and optional reference images on one model, and gives their URLs. Each call makes and bills new images.',
    idempotent: false,
  },
  outputSchema: RESULT,
  errorHandlingOptions: NO_RETRY,
  props: {
    model: modelField('image'),
    prompt: Property.LongText({ displayName: 'Prompt', required: true }),
    references: Property.Array({
      displayName: 'Reference Image URLs',
      description: 'Images that the result follows. Upload a File gives a URL.',
      required: false,
    }),
    aspect_ratio: aspectRatioField('image'),
    resolution: resolutionField('image'),
    count: Property.Number({ displayName: 'Number of Images', required: false, defaultValue: 1 }),
    draft: draftField,
    wait_seconds: waitField(300),
  },
  async run({
    auth,
    propsValue: {
      model,
      prompt,
      references,
      aspect_ratio: aspectRatio,
      resolution: tier,
      count,
      draft,
      wait_seconds: wait,
    },
  }) {
    const body = filled({ kind: 'image', models: [model], prompt, references, aspectRatio, tier, count, draft });
    return await start(auth.props, 'generation', '/lab/runs', body, wait);
  },
});
