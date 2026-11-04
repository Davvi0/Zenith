// Cria (ou redefine a senha de) uma conta de administrador do painel.
//   npm run criar-admin -- email@clinica.com "SenhaForte123"
require('dotenv').config();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const pool = require('../src/db');

(async () => {
    const [email, senha] = [String(process.argv[2] || '').trim().toLowerCase(), String(process.argv[3] || '')];
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || senha.length < 8) {
        console.error('Uso: npm run criar-admin -- email@clinica.com "senha com 8+ caracteres"');
        process.exit(1);
    }
    const hash = await bcrypt.hash(senha, 10);
    await pool.query(
        `INSERT INTO usuarios (id, email, senha_hash, papel) VALUES (?, ?, ?, 'admin')
         ON DUPLICATE KEY UPDATE senha_hash = VALUES(senha_hash), papel = 'admin'`,
        [crypto.randomUUID(), email, hash]
    );
    console.log(`Administrador pronto: ${email}`);
    await pool.end();
})().catch(e => { console.error(e.message); process.exit(1); });
