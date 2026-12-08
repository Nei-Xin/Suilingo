import { requestTranslation, StreamingProvider } from './stream';
import type { ProviderProfile } from '@/shared/types';
import { buildMessages } from './prompts';
import {
  ProviderError,
  type ProviderStreamCallbacks,
  type TranslateParams,
} from './types';

function mapGeminiError(status: number, bodyText: string): ProviderError {
  let detail = bodyText.slice(0, 240);
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string } };
    detail = parsed?.error?.message ?? detail;
  } catch {
    // keep raw snippet
  }
  if (status === 400 && /api key/i.test(detail)) {
    return new ProviderError('AUTH_ERROR', `Gemini API Key 无效: ${detail}`);
  }
  if (status === 401 || status === 403) {
    return new ProviderError('AUTH_ERROR', `Gemini 鉴权失败 (${status}): ${detail}`);
  }
  if (status === 429) {
    return new ProviderError('RATE_LIMIT', `Gemini 配额或频率受限 (${status}): ${detail}`);
  }
  return new ProviderError('PROVIDER_ERROR', `Gemini 接口错误 (${status}): ${detail}`);
}

export class GeminiProvider extends StreamingProvider {
  private endpoint(baseUrl: string, model: string, apiKey: string): string {
    const cleanBase = baseUrl.replace(/\/+$/, '');
    const cleanModel = model.replace(/^models\//, '');
    return `${cleanBase}/models/${encodeURIComponent(cleanModel)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey.trim())}`;
  }

  async translateStream(
    profile: ProviderProfile,
    params: TranslateParams,
    callbacks: ProviderStreamCallbacks,
    signal: AbortSignal,
  ): Promise<string> {
    if (!profile.apiKey.trim()) {
      throw new ProviderError('NO_API_KEY', '请先配置 Gemini API Key');
    }

    const { system, user } = buildMessages(params);
    return requestTranslation(this.endpoint(profile.baseUrl, profile.model, profile.apiKey), {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: { temperature: 0.2 },
    }, { 'Content-Type': 'application/json' }, {
      httpError: mapGeminiError,
      networkError: '网络请求失败',
      jsonError: '解析 Gemini JSON 失败',
      emptyStream: 'Gemini 响应流为空',
      emptyText: 'Gemini 返回内容为空，请检查模型配置',
      text(json, streaming) {
        const items = !streaming && Array.isArray(json) ? json : [json];
        return items.map((item) => {
          const { candidates } = item as { candidates?: Array<{
            content?: { parts?: Array<{ text?: string; thought?: boolean }> };
          }> };
          const parts = candidates?.[0]?.content?.parts ?? [];
          return parts.filter((part) => part.thought !== true).map((part) => part.text ?? '').join('');
        }).join('');
      },
    }, callbacks, signal);
  }
}
