export type AIModelId = 'gemini-4-argon' | 'gemini-3.1-pro-preview' | 'gemini-4-hydrogen';

export interface PartVersion {
  id: string;
  title: string;
  summary: string;
  prompt: string;
  hasSketch: boolean;
  modelUsed: string;
  code: string;
  createdAt: string;
}

export interface PromptPreset {
  id: string;
  title: string;
  category: string;
  prompt: string;
  summary: string;
  code: string;
}
