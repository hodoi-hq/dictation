import { invoke } from '@tauri-apps/api/core';

export type AiProviderId = 'none' | 'kilo' | 'gemini' | 'openai' | 'openrouter' | 'deepseek' | 'custom';

export interface AiTranslationConfigView {
  enabled: boolean;
  provider: AiProviderId;
  has_api_key: boolean;
  api_key_masked: string;
  model: string;
  base_url: string;
  verified: boolean;
  verified_at: string | null;
}

export interface SaveAiTranslationInput {
  enabled: boolean;
  provider: AiProviderId;
  api_key: string | null;
  model: string;
  base_url: string;
}

export interface AiTranslationTestResult {
  ok: boolean;
  sample_output: string;
  config: AiTranslationConfigView;
}

export const AI_PROVIDER_DEFAULTS: Record<AiProviderId, { defaultModel: string; requiresKey: boolean; supportsBaseUrl: boolean }> = {
  none: { defaultModel: '', requiresKey: false, supportsBaseUrl: false },
  kilo: { defaultModel: 'kilo-auto/free', requiresKey: false, supportsBaseUrl: false },
  gemini: { defaultModel: 'gemini-2.5-flash-lite', requiresKey: true, supportsBaseUrl: false },
  openai: { defaultModel: 'gpt-4o-mini', requiresKey: true, supportsBaseUrl: false },
  openrouter: { defaultModel: 'google/gemini-2.5-flash-lite', requiresKey: true, supportsBaseUrl: false },
  deepseek: { defaultModel: 'deepseek-chat', requiresKey: true, supportsBaseUrl: false },
  custom: { defaultModel: '', requiresKey: false, supportsBaseUrl: true },
};

export const getAiTranslationConfig = (): Promise<AiTranslationConfigView> =>
  invoke<AiTranslationConfigView>('get_ai_translation_config');

export const saveAiTranslationConfig = (input: SaveAiTranslationInput): Promise<AiTranslationConfigView> =>
  invoke<AiTranslationConfigView>('save_ai_translation_config', { input });

export const testAiTranslationConfig = (): Promise<AiTranslationTestResult> =>
  invoke<AiTranslationTestResult>('test_ai_translation_config');
