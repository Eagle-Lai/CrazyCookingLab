const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'build', 'web-mobile');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json',
    '.css': 'text/css', '.wasm': 'application/wasm', '.wav': 'audio/wav', '.png': 'image/png', '.jpg': 'image/jpeg' };

async function serveBuild() {
    const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://localhost').pathname;
        if (url === '/favicon.ico') { res.statusCode = 204; return res.end(); }
        const file = path.join(root, url === '/' ? 'index.html' : decodeURIComponent(url));
        if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
            res.statusCode = 404;
            return res.end();
        }
        if (mime[path.extname(file)]) res.setHeader('Content-Type', mime[path.extname(file)]);
        fs.createReadStream(file).pipe(res);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    return { address: 'http://127.0.0.1:' + server.address().port, close: () => server.close() };
}

module.exports = { serveBuild };
