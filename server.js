const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8000;

http.createServer((req, res) => {
    let filePath = '.' + new URL(req.url, 'http://localhost').pathname;
    if (filePath === './') {
        filePath = './index.html';
    }

    const extname = String(path.extname(filePath)).toLowerCase();
    const mimeTypes = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.webmanifest': 'application/manifest+json; charset=utf-8',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.gif': 'image/gif',
        '.svg': 'image/svg+xml',
        '.ico': 'image/x-icon',
        '.pdf': 'application/pdf',
        '.woff': 'font/woff',
        '.woff2': 'font/woff2'
    };

    const contentType = mimeTypes[extname] || 'application/octet-stream';

    const isStaticAsset = ['.pdf', '.png', '.jpg', '.jpeg', '.gif', '.svg', '.ico', '.woff', '.woff2'].includes(extname);

    fs.stat(filePath, (statErr, stats) => {
        if (statErr || !stats.isFile()) {
            if (statErr && statErr.code === 'ENOENT') {
                res.writeHead(404, { 'Content-Type': 'text/html' });
                res.end('404 Not Found', 'utf-8');
            } else {
                res.writeHead(500);
                res.end('Sorry, check with the site admin for error: ' + (statErr ? statErr.code : 'NOT_FILE') + ' ..\n');
            }
            return;
        }
        const headers = {
            'Content-Type': contentType,
            'Content-Length': stats.size,
            'Cache-Control': isStaticAsset
                ? 'public, max-age=3600'
                : 'no-store, no-cache, must-revalidate'
        };
        if (!isStaticAsset) {
            headers['Pragma'] = 'no-cache';
            headers['Expires'] = '0';
        }
        res.writeHead(200, headers);
        const stream = fs.createReadStream(filePath);
        stream.on('error', () => { if (!res.headersSent) res.writeHead(500); res.end(); });
        stream.pipe(res);
    });
}).listen(PORT, () => {
    console.log(`Servidor rodando em http://localhost:${PORT}/`);
});
