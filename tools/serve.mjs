// Serve dist/ on this machine only: npm run serve [port]
import http from 'http';
import fs from 'fs';
const port = Number(process.argv[2]) || 8766;
http.createServer((_q, a) => {
  a.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  a.end(fs.readFileSync('dist/index.html'));
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}/`));
