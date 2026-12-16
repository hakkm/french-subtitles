import {jsonRequest, RequestError} from './browser-receiver.js';
import {codexRequest} from './capture-client.js';
import {buildPrompts, normalizeDetectedLanguage} from './languages.js';

export const freeGeminiModel = 'gemini-3.5-flash-lite';

export function geminiModel(value) {
  if (typeof value !== 'string' || !/^(?:models\/)?gemini-[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/.test(value)) {
    throw new Error('Enter a Gemini model ID, not a URL.');
  }
  return value.replace(/^models\//, '');
}

const gemini = {
  request(key, prompt, image, schema) {
    const parts = [{text: prompt}];
    if (image) parts.push({inlineData: {mimeType: 'image/jpeg', data: image.split(',')[1]}});
    return {headers: {'x-goog-api-key': key}, body: {contents: [{parts}],
      generationConfig: {responseMimeType: 'application/json', responseJsonSchema: schema}}};
  },
  read: result => result.candidates[0].content.parts[0].text
};

export const apiProviders = {
  gemini: {...gemini, name: 'Gemini', keyField: 'sceneGeminiKey'},
  gemini_paid: {...gemini, name: 'Paid Gemini', keyField: 'sceneGeminiPaidKey'},
  openai: {
    name: 'OpenAI', keyField: 'sceneOpenAIKey',
    url: 'https://api.openai.com/v1/chat/completions',
    request(key, prompt, image, schema) {
      const content = [{type: 'text', text: prompt}];
      if (image) content.push({type: 'image_url', image_url: {url: image}});
      return {headers: {Authorization: `Bearer ${key}`}, body: {
        model: 'gpt-5.4-mini', store: false, messages: [{role: 'user', content}],
        response_format: {type: 'json_schema', json_schema: {name: 'translation', strict: true, schema}}
      }};
    },
    read: result => result.choices[0].message.content
  },
  anthropic: {
    name: 'Claude', keyField: 'sceneAnthropicKey',
    url: 'https://api.anthropic.com/v1/messages',
    request(key, prompt, image, schema) {
      const content = [{type: 'text', text: prompt}];
      if (image) content.push({type: 'image', source: {type: 'base64', media_type: 'image/jpeg', data: image.split(',')[1]}});
      return {headers: {'x-api-key': key, 'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'}, body: {
        model: 'claude-haiku-4-5-20251001', max_tokens: 4096, messages: [{role: 'user', content}],
        output_config: {format: {type: 'json_schema', schema}}
      }};
    },
    read: result => result.content.find(block => block.type === 'text').text
  }
};

async function apiTranslation({provider, key, model}, {text, image}, prompts) {
  const {schema, textPrompt, imagePrompt} = prompts;
  const {name, url, request, read} = apiProviders[provider];
  const {headers, body} = request(key, text ? textPrompt(text) : imagePrompt, image, schema);
  const endpoint = url || `https://generativelanguage.googleapis.com/v1beta/models/${
    provider === 'gemini' ? freeGeminiModel : geminiModel(model)}:generateContent`;
  let result;
  try {
    result = await jsonRequest(endpoint, {
      method: 'POST', redirect: 'error', headers: {'Content-Type': 'application/json', ...headers},
      body: JSON.stringify(body)
    }, `${name} is unavailable. Try again later.`);
  } catch (error) {
    if (error.status === 429) throw new RequestError(`${name} quota exceeded.`, true);
    if (provider === 'gemini' && error.status === 403) {
      throw new Error('Gemini rejected the request. Check project verification in AI Studio and your key’s model access.');
    }
    if ([400, 401, 402, 403, 404].includes(error.status)) {
      throw new Error(`${name} rejected the request. Check the API key, billing and model access.`);
    }
    throw error;
  }
  try {
    return JSON.parse(read(result));
  } catch {
    throw new Error(`${name} returned no usable translation.`);
  }
}

export async function translate(selected, input, languages) {
  const prompts = buildPrompts(languages);
  const {spec, fields} = prompts;
  const {text} = input;
  const codex = selected.provider === 'codex';
  const name = codex ? 'Codex' : apiProviders[selected.provider].name;
  let row = codex
    ? (await codexRequest({operation: 'translate_codex', input, languages})).row
    : await apiTranslation(selected, input, prompts);
  // Accept legacy French response keys (arabic, english, explanation) as well as target1/target2.
  if (spec.isLegacyFrench && typeof row?.target1 !== 'string' && typeof row?.arabic === 'string') {
    row = {...row, target1: row.arabic, target2: row.english};
  }
  if (typeof row?.found !== 'boolean' || fields.some(name => typeof row[name] !== 'string')) {
    throw new Error(`${name} returned incomplete translation fields.`);
  }
  if (!row.found) {
    if (text) throw new Error(`${name} did not translate the captured subtitle.`);
    return null;
  }
  if (text) row.expression = text;
  if (fields.some(name => !row[name].trim() || row[name].length > 6000)) {
    throw new Error(`${name} returned incomplete translation fields.`);
  }
  const details = spec.details.map(item => row[item.key]);
  const output = {expression: row.expression, details};
  const detectedLanguage = normalizeDetectedLanguage(row.detected_language);
  if (detectedLanguage) output.detectedLanguage = detectedLanguage;
  if (spec.isLegacyFrench && details.length === 3) {
    output.arabic = details[0];
    output.english = details[1];
    output.explanation = details[2];
  }
  return output;
}
