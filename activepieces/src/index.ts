import { createCustomApiCallAction } from '@activepieces/pieces-common';
import { createPiece } from '@activepieces/pieces-framework';
import { PieceCategory } from '@activepieces/shared';

import { generateImage } from './actions/generate-image';
import { generateSpeech } from './actions/generate-speech';
import { generateVideo } from './actions/generate-video';
import { getResult } from './actions/get-result';
import { makeProduction } from './actions/make-production';
import { runApp } from './actions/run-app';
import { uploadFile } from './actions/upload-file';
import { looptakeAuth } from './auth';
import { newEvent } from './new-event';

export const looptake = createPiece({
  displayName: 'Looptake',
  description:
    'Open-source AI video studio: make images, videos, speech and whole productions, and run one-click apps.',
  minimumSupportedRelease: '0.82.0',
  logoUrl: 'https://looptake.com/icon-512.png',
  authors: ['zhom'],
  categories: [PieceCategory.ARTIFICIAL_INTELLIGENCE, PieceCategory.CONTENT_AND_FILES, PieceCategory.MARKETING],
  auth: looptakeAuth,
  actions: [
    generateImage,
    generateVideo,
    generateSpeech,
    makeProduction,
    runApp,
    uploadFile,
    getResult,
    createCustomApiCallAction({
      auth: looptakeAuth,
      baseUrl: (auth) => auth?.props.baseUrl.trim().replace(/\/+$/, '') ?? '',
      authMapping: async (auth) => ({ Authorization: `Bearer ${auth.props.apiKey.trim()}` }),
    }),
  ],
  triggers: [newEvent],
});
