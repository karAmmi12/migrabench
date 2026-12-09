"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.loadUsers = loadUsers;
exports.basicAuthMiddleware = basicAuthMiddleware;
const fs = __importStar(require("fs"));
function loadUsers() {
    const usersFile = process.env.USERS_FILE;
    if (!usersFile) {
        console.warn('USERS_FILE environment variable not set, using empty user list.');
        return [];
    }
    try {
        if (fs.existsSync(usersFile)) {
            const content = fs.readFileSync(usersFile, 'utf-8');
            return JSON.parse(content);
        }
    }
    catch (err) {
        console.error('Failed to read USERS_FILE:', err);
    }
    return [];
}
function basicAuthMiddleware(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Basic ')) {
        res.setHeader('WWW-Authenticate', 'Basic realm="Gestion des dossiers"');
        res.status(401).send('Authentication required');
        return;
    }
    try {
        const base64Credentials = authHeader.split(' ')[1];
        const credentials = Buffer.from(base64Credentials, 'base64').toString('utf-8');
        const colonIndex = credentials.indexOf(':');
        if (colonIndex === -1) {
            res.setHeader('WWW-Authenticate', 'Basic realm="Gestion des dossiers"');
            res.status(401).send('Invalid credentials');
            return;
        }
        const username = credentials.substring(0, colonIndex);
        const password = credentials.substring(colonIndex + 1);
        const users = loadUsers();
        const user = users.find((u) => u.username === username && u.password === password);
        if (!user) {
            res.setHeader('WWW-Authenticate', 'Basic realm="Gestion des dossiers"');
            res.status(401).send('Invalid username or password');
            return;
        }
        req.user = {
            username: user.username,
            role: user.role,
        };
        next();
    }
    catch (err) {
        res.setHeader('WWW-Authenticate', 'Basic realm="Gestion des dossiers"');
        res.status(401).send('Authentication error');
    }
}
