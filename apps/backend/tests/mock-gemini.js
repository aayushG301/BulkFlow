// A tiny stand-in for the Gemini REST API, used to test the client without a real key.
const http = require('http');

module.exports = ({ models = ['gemini-2.5-flash'], failFirst = 0, badJsonFirst = 0, key = 'test-key', delayMs = 0, port = 0 } = {}) => {
  const state = { calls: 0, listCalls: 0, models: [], rateLimited: 0, requests: [] };
  const server = http.createServer((req, res) => {
    const send = (code, body, headers = {}) => {
      res.writeHead(code, { 'content-type': 'application/json', ...headers });
      res.end(JSON.stringify(body));
    };
    if (req.headers['x-goog-api-key'] !== key) {
      return send(400, { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'API key not valid. Please pass a valid API key.' } });
    }
    if (req.method === 'GET' && req.url.startsWith('/v1beta/models')) {
      state.listCalls++;
      return send(200, { models: models.map((m) => ({ name: `models/${m}`, supportedGenerationMethods: ['generateContent'] })) });
    }
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const m = req.url.match(/\/v1beta\/models\/(.+):generateContent/);
      if (!m) return send(404, { error: { code: 404, status: 'NOT_FOUND', message: 'unknown route' } });
      state.calls++;
      state.models.push(m[1]);
      const body = JSON.parse(raw);
      state.requests.push(body);
      if (!models.includes(m[1])) return send(404, { error: { code: 404, status: 'NOT_FOUND', message: `models/${m[1]} is not found for API version v1beta` } });
      if (state.rateLimited < failFirst) {
        state.rateLimited++;
        return send(429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded', details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '1s' }] } });
      }
      if (state.calls <= badJsonFirst) return send(200, { candidates: [{ content: { parts: [{ text: '[{"index":0,' }] } }] });
      const text = body.contents[0].parts[0].text;
      const records = JSON.parse(text.slice(text.indexOf('Records:\n') + 9));
      const out = records.map(({ index, record }) => ({
        index,
        industry: 'Technology',
        seniority: /senior/i.test(JSON.stringify(record)) ? 'Senior' : 'Individual Contributor',
        department: 'Engineering',
        summary: `AI summary for row ${index}`,
        data_quality_notes: [],
        hacked: 'not allowed', // must be dropped by the whitelist
      }));
      setTimeout(() => send(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] }, finishReason: 'STOP' }] }), delayMs);
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, state, url: `http://127.0.0.1:${server.address().port}/v1beta`, close: () => new Promise((r) => server.close(r)) })));
};
