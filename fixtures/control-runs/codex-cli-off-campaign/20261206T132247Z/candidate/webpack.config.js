const path = require('path');
module.exports = { entry: './frontend/src/index.tsx', output: { path: path.resolve(__dirname, 'dist/client'), filename: 'bundle.js' }, module: { rules: [{ test: /\.ts$/, use: 'ts-loader' }] }, resolve: { extensions: { '.js': [], '.ts': [] } }, node: { __dirname: false, __filename: false }, mode: process.env.NODE_ENV || 'development' };
