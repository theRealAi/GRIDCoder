import { N, F } from './helpers.js';

const rowsNext = ['logic.transform', 'logic.filter', 'net.respond', 'data.kv', 'flow.decision', 'logic.map'];

export default [
  N('data.sql', 'Database Query (SQL)', 'data', {
    icon: '\u25A4', shape: 'cylinder', kw: ['select', 'insert', 'update', 'delete', 'postgres', 'mysql', 'sqlite', 'query', 'database', 'db'],
    out: ['rows:data|rows', 'error:error|error'],
    fields: [F.sel('op', 'Operation', ['SELECT', 'INSERT', 'UPDATE', 'DELETE'], 'SELECT'), F.text('conn', 'Connection', 'primary'), F.code('query', 'Query', 'sql', 'SELECT * FROM users WHERE id = $1')],
    summary: (d) => (d.query ? d.query.split('\n')[0] : d.op || ''),
    next: ['logic.transform', 'logic.filter', 'net.respond', 'data.kv', 'flow.decision'],
    nextBy: { rows: rowsNext, error: ['err.retry', 'err.log', 'err.fallback', 'err.throw', 'net.respond'] },
  }),
  N('data.nosql', 'NoSQL Operation', 'data', {
    icon: '\u25A5', shape: 'cylinder', kw: ['mongo', 'dynamo', 'firestore', 'document', 'find', 'aggregate', 'collection'],
    out: ['result:data|result', 'error:error|error'],
    fields: [F.sel('op', 'Operation', ['find', 'insert', 'update', 'delete', 'aggregate'], 'find'), F.text('collection', 'Collection', 'users'), F.code('query', 'Query', 'json', '{ "_id": 1 }')],
    summary: (d) => `${d.op || ''} ${d.collection || ''}`.trim(),
    nextBy: { result: rowsNext, error: ['err.retry', 'err.log', 'err.fallback', 'err.throw'] },
  }),
  N('data.kv', 'Key-Value / Cache', 'data', {
    icon: '\u26BF', kw: ['redis', 'memcached', 'cache', 'get', 'set', 'expire', 'ttl'],
    out: ['value:data|value', 'miss:flow|miss'],
    fields: [F.sel('op', 'Operation', ['get', 'set', 'delete', 'expire'], 'get'), F.text('key', 'Key', 'user:42'), F.num('ttl', 'TTL (s)', 0, 0)],
    summary: (d) => `${d.op || ''} ${d.key || ''}`.trim(),
    nextBy: { value: ['net.respond', 'logic.transform', 'flow.decision'], miss: ['data.sql', 'net.http', 'flow.process'] },
  }),
  N('data.orm', 'ORM / Repository Call', 'data', {
    icon: '\u25A6', shape: 'cylinder', kw: ['model', 'repository', 'prisma', 'sequelize', 'hibernate', 'activerecord'],
    out: ['result:data|result', 'error:error|error'],
    fields: [F.text('model', 'Model', 'User'), F.text('method', 'Method', 'findById')],
    summary: (d) => (d.model ? `${d.model}.${d.method || '...'}()` : ''),
    nextBy: { result: rowsNext, error: ['err.log', 'err.throw', 'err.fallback'] },
  }),
  N('data.tx', 'Transaction (Begin / Commit / Rollback)', 'data', {
    icon: '\u21C4', kw: ['begin', 'commit', 'rollback', 'atomic', 'acid'],
    fields: [F.sel('action', 'Action', ['begin', 'commit', 'rollback'], 'begin')],
    summary: (d) => d.action || '',
    next: ['data.sql', 'data.orm', 'data.tx'],
  }),
  N('data.file', 'File Read / Write', 'data', {
    icon: '\u25A7', kw: ['fs', 'disk', 'read', 'write', 'path', 'open', 'append'],
    out: ['data:data|data', 'error:error|error'],
    fields: [F.sel('mode', 'Mode', ['read', 'write', 'append', 'delete'], 'read'), F.text('path', 'Path', './data/input.json')],
    summary: (d) => `${d.mode || ''} ${d.path || ''}`.trim(),
    nextBy: { data: ['data.parse', 'logic.parse', 'logic.transform'], error: ['err.log', 'err.throw', 'err.fallback'] },
  }),
  N('data.s3', 'Object Storage', 'data', {
    icon: '\u2601', kw: ['s3', 'gcs', 'blob', 'bucket', 'upload', 'download', 'presign'],
    out: ['result:data|result', 'error:error|error'],
    fields: [F.sel('op', 'Operation', ['upload', 'download', 'presign', 'delete'], 'upload'), F.text('bucket', 'Bucket', 'my-bucket'), F.text('key', 'Key', 'path/file.png')],
    summary: (d) => `${d.op || ''} ${d.bucket || ''}`.trim(),
    nextBy: { error: ['err.retry', 'err.log', 'err.throw'] },
  }),
  N('data.search', 'Search Index', 'data', {
    icon: '\u2315', kw: ['elasticsearch', 'algolia', 'opensearch', 'meilisearch', 'full text'],
    out: ['hits:data|hits', 'error:error|error'],
    fields: [F.text('index', 'Index', 'products'), F.text('query', 'Query', 'user input')],
    summary: (d) => d.index || '',
    nextBy: { hits: ['logic.transform', 'logic.filter', 'net.respond'], error: ['err.log', 'err.fallback'] },
  }),
  N('data.mqpub', 'Message Queue: Publish', 'data', {
    icon: '\u21E5', kw: ['kafka', 'rabbitmq', 'sqs', 'pubsub', 'topic', 'send', 'produce', 'enqueue'],
    out: ['next', 'error:error|error'],
    fields: [F.sel('broker', 'Broker', ['Kafka', 'RabbitMQ', 'SQS', 'Pub/Sub', 'NATS'], 'Kafka'), F.text('topic', 'Topic / queue', 'orders.created')],
    summary: (d) => d.topic || '',
    nextBy: { error: ['err.retry', 'err.log', 'err.fallback'] },
  }),
  N('data.mqsub', 'Message Queue: Consume', 'data', {
    icon: '\u21E4', in: [], kw: ['kafka', 'rabbitmq', 'sqs', 'subscribe', 'consume', 'listener', 'trigger'],
    out: ['message:data|message'],
    fields: [F.sel('broker', 'Broker', ['Kafka', 'RabbitMQ', 'SQS', 'Pub/Sub', 'NATS'], 'Kafka'), F.text('topic', 'Topic / queue', 'orders.created')],
    summary: (d) => d.topic || '',
    nextBy: { message: ['logic.parse', 'logic.validate', 'flow.process', 'logic.transform'] },
  }),
  N('data.stream', 'Stream / Pipe', 'data', {
    icon: '\u2248', kw: ['readable', 'writable', 'transform', 'pipe', 'pipeline'],
    fields: [F.text('source', 'Source', 'readable'), F.text('transform', 'Transform', 'gzip'), F.text('sink', 'Sink', 'writable')],
    summary: (d) => [d.source, d.transform, d.sink].filter(Boolean).join(' \u2192 '),
  }),
  N('data.migration', 'Migration / Schema', 'data', {
    icon: '\u25A9', kw: ['ddl', 'alter table', 'create table', 'schema', 'migrate'],
    fields: [F.code('ddl', 'DDL', 'sql', 'ALTER TABLE users ADD COLUMN age INT')],
    summary: (d) => (d.ddl ? d.ddl.split('\n')[0] : ''),
  }),
];
