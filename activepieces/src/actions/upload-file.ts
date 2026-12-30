import { createAction, Property } from '@activepieces/pieces-framework';

import { looptakeAuth } from '../auth';
import { call } from '../client';

/** What Looptake takes, by the first bytes: Activepieces gives a file from a URL often no extension. */
const TYPES: [RegExp, string][] = [
  [/^\x89PNG/, 'image/png'],
  [/^\xff\xd8\xff/, 'image/jpeg'],
  [/^RIFF.{4}WEBP/s, 'image/webp'],
  [/^RIFF.{4}WAVE/s, 'audio/wav'],
  [/^(ID3|\xff[\xe2\xe3\xf2\xf3\xfa\xfb])/, 'audio/mpeg'],
  [/^.{4}ftypM4A /s, 'audio/mp4'],
  [/^.{4}ftypqt {2}/s, 'video/quicktime'],
  [/^.{4}ftyp/s, 'video/mp4'],
  [/^\x1a\x45\xdf\xa3/, 'video/webm'],
];

type Upload = { assetId: string; uploadUrl: string; method: string; headers: Record<string, string> };
type Asset = { id: string; kind: string; url: string };

export const uploadFile = createAction({
  auth: looptakeAuth,
  name: 'upload_file',
  displayName: 'Upload a File',
  description: 'Puts an image, a clip or a recording in your library, and gives its URL for the other steps.',
  aiMetadata: {
    description:
      'Uploads an image, a video or an audio file to the Looptake library and gives the URL that the other actions take. Each call adds a new file.',
    idempotent: false,
  },
  outputSchema: {
    fields: [
      { key: 'id', label: 'ID' },
      { key: 'kind', label: 'Kind' },
      { key: 'url', label: 'URL', format: 'url' },
    ],
  },
  props: {
    file: Property.File({
      displayName: 'File',
      description: 'PNG, JPEG or WebP up to 20 MB, MP3, WAV or M4A up to 50 MB, MP4, MOV or WebM up to 500 MB.',
      required: true,
    }),
  },
  async run({ auth, propsValue: { file } }) {
    const start = file.data.subarray(0, 12).toString('latin1');
    const contentType = TYPES.find(([signature]) => signature.test(start))?.[1];
    if (!contentType) throw new Error('Looptake takes PNG, JPEG, WebP, MP4, MOV, WebM, MP3, WAV and M4A files.');
    const { assetId, uploadUrl, method, headers } = await call<Upload>(auth.props, 'POST', '/uploads', {
      filename: file.filename,
      contentType,
      bytes: file.data.length,
    });
    // The address has its own signature, so the storage does not get the API key.
    const stored = await fetch(uploadUrl, { method, headers, body: new Uint8Array(file.data) });
    if (!stored.ok) throw new Error(`The storage of your Looptake refused the file (status ${stored.status}).`);
    const { id, kind, url } = await call<Asset>(auth.props, 'POST', `/uploads/${assetId}/complete`, {});
    return { id, kind, url };
  },
});
