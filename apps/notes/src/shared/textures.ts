import type { InvokeChannels } from '@thockdown/visualizer/shared/ipcContract';
import type { TextureCacheHit, TextureCacheRequest } from '@thockdown/look/textureTypes';

export type { TextureCacheHit, TextureCacheRequest };

export const TEXTURE_CHANNELS = {
  getCachedTexture: 'texture:cache:get',
  saveCachedTexture: 'texture:cache:save',
} as const satisfies InvokeChannels<TextureCacheApi>;

export interface TextureCacheApi {
  getCachedTexture(request: TextureCacheRequest): Promise<TextureCacheHit | null>;
  saveCachedTexture(request: TextureCacheRequest, payload: TextureCacheHit): Promise<void>;
}
