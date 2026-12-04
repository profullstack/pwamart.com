import { close } from '../packages/db/src/index.js';
import { sendTestDigest } from '../apps/web/src/weekly-digest.js';

const email = process.argv[2] ?? 'riotcoder@profullstack.com';
if (email.toLowerCase() !== 'riotcoder@profullstack.com') {
  throw new Error('This preview command only sends to riotcoder@profullstack.com');
}

try {
  console.log(JSON.stringify(await sendTestDigest({ email })));
} finally {
  await close();
}
