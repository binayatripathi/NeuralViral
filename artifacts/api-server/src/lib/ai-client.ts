import OpenAI from "openai";

export function createOpenAIClient(): OpenAI | null {
  const baseURL = process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
  const apiKey = process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
  if (!baseURL || !apiKey) return null;
  return new OpenAI({ apiKey, baseURL });
}

export const openai = createOpenAIClient();

/**
 * Strict JSON helper — used only by the Veo 3 prompt builder, NOT by the
 * inference pipeline (which is Modal-only). Returns parsed JSON or throws.
 */
export async function callJson<T>(systemPrompt: string, userPrompt: string): Promise<T> {
  if (!openai) throw new Error("OpenAI client not configured");
  const response = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    response_format: { type: "json_object" },
    temperature: 0.7,
    max_tokens: 1200,
  });
  const text = response.choices[0]?.message?.content ?? "{}";
  return JSON.parse(text) as T;
}
