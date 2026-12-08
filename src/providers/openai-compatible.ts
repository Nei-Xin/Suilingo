import { requestTranslation, StreamingProvider } from './stream';
import type { ProviderProfile } from '@/shared/types';
import { buildMessages } from './prompts';
import {
  isLocalBaseUrl,
  ProviderError,
  type ProviderStreamCallbacks,
  type TranslateParams,
} from './types';

function mapHttpError(status: number, bodyText: string): ProviderError {
  let detail = bodyText.slice(0, 240);
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string }; message?: string };
    detail = parsed?.error?.message ?? parsed?.message ?? detail;
  } catch {
    // keep text snippet
  }

  if (status === 401 || status === 403) {
    return new ProviderError('AUTH_ERROR', `API Key 无效或无权限 (${status}): ${detail}`);
  }
  if (status === 429) {
    return new ProviderError('RATE_LIMIT', `请求频率受限 (${status}): ${detail}`);
  }
  return new ProviderError('PROVIDER_ERROR', `服务端返回错误 (${status}): ${detail}`);
}

export { consumeSseStream } from './stream';

export class OpenAICompatibleProvider extends StreamingProvider {
  private endpoint(baseUrl: string): string {
    const clean = baseUrl.replace(/\/+$/, '');
    return clean.endsWith('/chat/completions') ? clean : `${clean}/chat/completions`;
  }

  async translateStream(
    profile: ProviderProfile,
    params: TranslateParams,
    callbacks: ProviderStreamCallbacks,
    signal: AbortSignal,
  ): Promise<string> {
    if (!profile.apiKey.trim() && !isLocalBaseUrl(profile.baseUrl)) {
      throw new ProviderError('NO_API_KEY', '请先在扩展设置中配置 API Key');
    }

    const { system, user } = buildMessages(params);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (profile.apiKey.trim()) {
      headers.Authorization = `Bearer ${profile.apiKey.trim()}`;
    }

    return requestTranslation(this.endpoint(profile.baseUrl), {
      model: profile.model.trim(), stream: true, temperature: 0.2,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    }, headers, {
      httpError: mapHttpError,
      networkError: '网络请求失败，请检查 Base URL 或网络连通性',
      jsonError: '解析响应 JSON 失败',
      emptyStream: '响应流为空',
      emptyText: '模型返回内容为空，请检查模型名称或 API 配置',
      text(json, streaming) {
        const { choices } = json as { choices?: Array<{
          message?: { content?: string }; delta?: { content?: string }; text?: string;
        }> };
        const first = choices?.[0];
        if (streaming) return first?.delta?.content ?? first?.message?.content ?? '';
        return first?.message?.content ?? first?.text ?? '';
      },
    }, callbacks, signal);
  }
}
