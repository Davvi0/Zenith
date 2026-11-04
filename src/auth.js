require('dotenv').config();
const jwt = require('jsonwebtoken');
const pool = require('./db');
const config = require('./config');

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
    console.error('Defina JWT_SECRET (16+ caracteres) no arquivo .env');
    process.exit(1);
}

const assinar = usuario =>
    jwt.sign({ sub: usuario.id }, process.env.JWT_SECRET, { expiresIn: config.jwtExpira });

// Lê o token (Authorization: Bearer ...) e carrega o usuário do banco.
// O papel (paciente/admin) vem SEMPRE do banco, nunca do navegador.
async function carregarUsuario(req) {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    if (!m) return null;
    let payload;
    try {
        payload = jwt.verify(m[1], process.env.JWT_SECRET);
    } catch {
        return null;
    }
    const [rows] = await pool.query(
        'SELECT id, email, papel FROM usuarios WHERE id = ? LIMIT 1', [payload.sub]
    );
    return rows[0] || null;
}

async function exigirLogin(req, res, next) {
    try {
        const u = await carregarUsuario(req);
        if (!u) return res.status(401).json({ erro: 'login' });
        req.usuario = u;
        next();
    } catch (e) { next(e); }
}

async function exigirAdmin(req, res, next) {
    try {
        const u = await carregarUsuario(req);
        if (!u) return res.status(401).json({ erro: 'login' });
        if (u.papel !== 'admin') return res.status(403).json({ erro: 'sem_permissao' });
        req.usuario = u;
        next();
    } catch (e) { next(e); }
}

// Limite simples de tentativas por IP (em memória) para login/cadastro.
function limitar({ max, janelaMs }) {
    const hits = new Map();
    return (req, res, next) => {
        const agora = Date.now();
        const chave = req.ip;
        const lista = (hits.get(chave) || []).filter(t => agora - t < janelaMs);
        if (lista.length >= max) return res.status(429).json({ erro: 'muitas_tentativas' });
        lista.push(agora);
        hits.set(chave, lista);
        next();
    };
}

module.exports = { assinar, exigirLogin, exigirAdmin, limitar };
