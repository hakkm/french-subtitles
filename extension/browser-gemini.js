import {jsonRequest, RequestError} from './browser-receiver.js';
import {buildPrompts, normalizeDetectedLanguage} from './languages.js';

export async function translate(key, {text, image}, languages) {
  const {spec, fields, schema, textPrompt, imagePrompt} = buildPrompts(languages);
  const prompt = text ? textPrompt(text) : imagePrompt;
  const parts = [{text: prompt}];
  if (image) parts.push({inlineData: {mimeType: 'image/jpeg', data: image.split(',')[1]}});
  let result;
  try {
    result = await jsonRequest('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent', {
      method: 'POST', headers: {'Content-Type': 'application/json', 'x-goog-api-key': key},
      body: JSON.stringify({contents: [{parts}], generationConfig: {responseMimeType: 'application/json', responseJsonSchema: schema}})
    }, 'Gemini is unavailable. Try again later.');
  } catch (error) {
    if (error.status === 429) throw new RequestError('Gemini quota exceeded.', true);
    if (error.status === 403) throw new Error('Gemini rejected the request. Check project verification in AI Studio and your key’s model access.');
    if ([400, 401, 404].includes(error.status)) throw new Error('Gemini rejected the request. Check the API key and model access.');
    throw error;
  }
  let row;
  try {
    row = JSON.parse(result.candidates[0].content.parts[0].text);
  } catch {
    throw new Error('Gemini returned no usable translation.');
  }
  // Accept legacy French response keys (arabic, english, explanation) as well as target1/target2.
  if (spec.isLegacyFrench && typeof row?.target1 !== 'string' && typeof row?.arabic === 'string') {
    row = {...row, target1: row.arabic, target2: row.english};
  }
  if (typeof row?.found !== 'boolean' || fields.some(name => typeof row[name] !== 'string')) {
    throw new Error('Gemini returned incomplete translation fields.');
  }
  if (!row.found) {
    if (text) throw new Error('Gemini did not translate the captured subtitle.');
    return null;
  }
  if (text) row.expression = text;
  if (fields.some(name => !row[name].trim() || row[name].length > 6000)) {
    throw new Error('Gemini returned incomplete translation fields.');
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
