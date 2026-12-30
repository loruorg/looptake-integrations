import { type DropdownState, Property } from '@activepieces/pieces-framework';

import { looptakeAuth } from './auth';
import { call, type Connection } from './client';

type Model = {
  id: string;
  name: string;
  aspectRatios: string[];
  durations: number[];
  voices?: string[];
  price: { rates: Record<string, number> };
};

const closed = <T>(placeholder: string): DropdownState<T> => ({ disabled: true, options: [], placeholder });

/** The options of a dropdown, or the reason why it has none. */
export async function load<T>(
  auth: { props: Connection } | undefined,
  options: (connection: Connection) => Promise<DropdownState<T>['options']>,
): Promise<DropdownState<T>> {
  if (!auth) return closed('Connect Looptake first.');
  try {
    return { disabled: false, options: await options(auth.props) };
  } catch (error) {
    return closed(error instanceof Error ? error.message : 'Looptake did not answer.');
  }
}

type ModelKind = 'image' | 'video' | 'speech';

const listModels = async (connection: Connection, kind: ModelKind) =>
  (await call<{ models: Model[] }>(connection, 'GET', `/models?kind=${kind}&available=true`)).models;

/** The models that the server of the user can run now. */
export const modelField = (kind: ModelKind) =>
  Property.Dropdown({
    auth: looptakeAuth,
    displayName: 'Model',
    description: 'The models that your Looptake can run now.',
    required: true,
    refreshers: [],
    options: ({ auth }) =>
      load(auth, async (connection) =>
        (await listModels(connection, kind)).map(({ id, name }) => ({ value: id, label: name })),
      ),
  });

/** A setting whose values depend on the model that the person chose. */
const settingField = <T extends string | number>(
  kind: ModelKind,
  displayName: string,
  values: (model: Model) => T[],
  description = 'Leave it empty for the default of the model.',
) =>
  Property.Dropdown({
    auth: looptakeAuth,
    displayName,
    description,
    required: false,
    refreshers: ['model'],
    options: ({ auth, model: chosen }) => {
      if (!chosen) return Promise.resolve(closed<T>('Select a model first.'));
      return load(auth, async (connection) => {
        const model = (await listModels(connection, kind)).find(({ id }) => id === chosen);
        return (model ? values(model) : []).map((value) => ({ value, label: String(value) }));
      });
    },
  });

export const aspectRatioField = (kind: ModelKind) =>
  settingField(kind, 'Aspect Ratio', ({ aspectRatios }) => aspectRatios);
export const resolutionField = (kind: ModelKind) =>
  settingField(kind, 'Resolution or Quality', ({ price }) => Object.keys(price.rates).filter((tier) => tier !== '*'));
export const secondsField = settingField(
  'video',
  'Length in Seconds',
  ({ durations }) => durations,
  'Leave it empty for the shortest.',
);
export const voiceField = settingField('speech', 'Voice', ({ voices = [] }) => voices);

export const draftField = Property.Checkbox({
  displayName: 'Draft',
  description: 'Use the cheapest quality of the model.',
  required: false,
  defaultValue: false,
});

export const waitField = (seconds: number) =>
  Property.Number({
    displayName: 'Wait Up To (Seconds)',
    description:
      'The step fails when the result takes longer. Activepieces stops a flow after 10 minutes, if your server has no other limit. Enter 0 to go on at once, and read the result later with Get a Run or Production.',
    required: true,
    defaultValue: seconds,
  });

/** The output of each step that makes something. */
export const RESULT = {
  fields: [
    { key: 'id', label: 'ID' },
    { key: 'type', label: 'Type' },
    { key: 'status', label: 'Status' },
    { key: 'url', label: 'URL', format: 'url' as const },
    {
      key: 'files',
      label: 'Files',
      listItems: [
        { key: 'url', label: 'URL', format: 'url' as const },
        { key: 'kind', label: 'Kind' },
      ],
    },
  ],
};

/** A second try makes and bills a second result, so a retry is off until the person turns it on. */
export const NO_RETRY = { retryOnFailure: { defaultValue: false }, continueOnFailure: {} };
