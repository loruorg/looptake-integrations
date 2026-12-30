import { createAction, Property } from '@activepieces/pieces-framework';

import { looptakeAuth } from '../auth';
import { RESULT, waitField } from '../fields';
import { read, type WorkType } from '../jobs';

export const getResult = createAction({
  auth: looptakeAuth,
  name: 'get_result',
  displayName: 'Get a Run or Production',
  description: 'Reads the state and the files of what an earlier step started.',
  aiMetadata: {
    description:
      'Reads a generation, an app run or a production by its ID: its status, and the URLs of its files when it is ready.',
    idempotent: true,
  },
  outputSchema: { fields: [...RESULT.fields, { key: 'stage', label: 'Stage' }] },
  props: {
    type: Property.StaticDropdown<WorkType, true>({
      displayName: 'Type',
      description: 'The `type` of the earlier step.',
      required: true,
      defaultValue: 'generation',
      options: {
        options: [
          { value: 'generation', label: 'Image, video or speech' },
          { value: 'app_run', label: 'App run' },
          { value: 'production', label: 'Production' },
        ],
      },
    }),
    id: Property.ShortText({ displayName: 'ID', description: 'The `id` of the earlier step.', required: true }),
    wait_seconds: waitField(0),
  },
  async run({ auth, propsValue: { type, id, wait_seconds: wait } }) {
    return await read(auth.props, type, id, wait);
  },
});
