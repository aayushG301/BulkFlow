const { deriveFields } = require('./rules');
const gemini = require('./gemini');

// Enriches a group of cleaned records. Never throws: when Gemini fails, every row in the
// group still gets rule-based enrichment and records why, so the UI can say exactly what ran.
// -> { results: [{ provider, model?, data, fallbackReason? }], ai, fallback, model?, error? }
const enrichGroup = async (records, provider) => {
  const rules = records.map(deriveFields);
  const enrichedAt = new Date();
  if (provider !== 'gemini') {
    return { results: rules.map((data) => ({ provider: 'rules', data, enrichedAt })), ai: 0, fallback: 0 };
  }
  try {
    const { fields, model } = await gemini.enrichBatch(records);
    return {
      results: rules.map((r, i) => ({ provider: 'gemini', model, data: { ...r, ...fields[i] }, enrichedAt })),
      ai: records.length,
      fallback: 0,
      model,
    };
  } catch (e) {
    return {
      results: rules.map((data) => ({ provider: 'rules', requestedProvider: 'gemini', fallbackReason: e.message, data, enrichedAt })),
      ai: 0,
      fallback: records.length,
      error: e.message,
    };
  }
};

module.exports = { enrichGroup };
