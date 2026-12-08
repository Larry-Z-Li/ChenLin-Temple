// Local runs: keeps the walk the game writes down (client/src/dev/walkLog.ts) as lines in a file.
//   node scripts/walk-listen.mjs [file]      (port 8799; the file defaults to walk.jsonl beside where it's run)
import fs from 'fs';
import http from 'http';
const file = process.argv[2] || 'walk.jsonl';
let n = 0;
http.createServer((req, res) => {
  res.setHeader('access-control-allow-origin', '*');
  if (req.method !== 'POST' || req.url !== '/walk') return void res.writeHead(204).end();
  let body = '';
  req.on('data', (c) => { if (body.length < 8192) body += c; });
  req.on('end', () => {
    try { fs.appendFileSync(file, JSON.stringify(JSON.parse(body)) + '\n'); if (++n % 120 === 0) console.log(`${n} readings`); } catch { /* (not ours) */ }
    res.writeHead(204).end();
  });
}).listen(8799, '127.0.0.1', () => console.log(`listening on 8799, writing ${file}`));
