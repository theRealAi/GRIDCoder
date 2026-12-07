import { N, F } from './helpers.js';

export default [
  N('ai.llm', 'LLM Call / Prompt', 'ai', {
    icon: '\u2726', out: ['response:data|response', 'error:error|error'], kw: ['gpt', 'claude', 'openai', 'prompt', 'completion', 'chat', 'model', 'ai'],
    fields: [F.text('model', 'Model', 'gpt-4o'), F.area('system', 'System prompt', 'You are a helpful assistant.'), F.area('prompt', 'Prompt', '{{input}}')],
    summary: (d) => d.model || '',
    nextBy: { response: ['logic.parse', 'logic.validate', 'net.respond', 'ai.tool'], error: ['err.retry', 'err.log', 'err.fallback'] },
  }),
  N('ai.embed', 'Embedding / Vector Search', 'ai', {
    icon: '\u22C6', out: ['matches:data|matches', 'error:error|error'], kw: ['vector', 'pinecone', 'rag', 'similarity', 'semantic', 'embeddings'],
    fields: [F.text('index', 'Vector index', 'docs'), F.num('topK', 'Top K', 5, 1)],
    summary: (d) => (d.index ? `${d.index} (top ${d.topK || 5})` : ''),
    nextBy: { matches: ['ai.llm', 'logic.filter', 'logic.transform'] },
  }),
  N('ai.infer', 'Model Inference', 'ai', {
    icon: '\u25C9', out: ['prediction:data|prediction', 'error:error|error'], kw: ['predict', 'classifier', 'onnx', 'tensorflow', 'pytorch', 'ml'],
    fields: [F.text('model', 'Model', 'sentiment-v2')],
    summary: (d) => d.model || '',
  }),
  N('ai.tool', 'Tool / Function Call (agent)', 'ai', {
    icon: '\u2692', out: ['result:data|result', 'error:error|error'], kw: ['agent', 'function calling', 'tool use', 'mcp', 'action'],
    fields: [F.text('tool', 'Tool', 'search_web'), F.code('args', 'Arguments', 'json', '{ "q": "..." }')],
    summary: (d) => d.tool || '',
    nextBy: { result: ['ai.llm', 'logic.parse'] },
  }),
];
