import express from 'express';
import { Server, types } from 'http';

const app = express();
app.set('server', express.static('/dist/client'));

function serveHome(req, res) {
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.send('<!DOCTYPE html><html><head><title>Test</title></head><body>Bonjour le monde!</body></html>');
}

app.get('/', serveHome);

const PORT = process.env.PORT || 8081;
app.listen(PORT, function () {
    console.log('Server running on port ' + PORT);
});

export default app;
