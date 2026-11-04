// Cadastro e login (substitui o Supabase Auth do AutoMargem).
const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const pool = require('../db');

const { assinar, exigirLogin, limitar } = require('../auth');
const { soDigitos, emailValido, eDuplicado, rota } = require('../util');

const router = express.Router();
const limiteLogin = limitar({ max: 20, janelaMs: 15 * 60 * 1000 });


// Hash de uma senha qualquer: usado para gastar o mesmo tempo quando o e-mail não existe
const HASH_FALSO = bcrypt.hashSync('zenith-senha-falsa', 10);
// Configuração do envio de e-mails
const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_APP_PASSWORD
    }
});

// Solicitar recuperação de senha
router.post('/esqueci-senha', limiteLogin, rota(async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();

    if (!emailValido(email)) {
        return res.status(400).json({ erro: 'invalido' });
    }

    const [rows] = await pool.query(
        `SELECT id, email FROM usuarios
         WHERE email = ? AND papel = 'paciente'
         LIMIT 1`,
        [email]
    );

    // Resposta igual para e-mails existentes e inexistentes
    const mensagem = {
        mensagem: 'Se o e-mail estiver cadastrado, você receberá um link de recuperação.'
    };

    if (!rows.length) {
        return res.json(mensagem);
    }

    const usuario = rows[0];

    // Gera token aleatório e armazena somente seu hash
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    await pool.query(
        `DELETE FROM recuperacao_senhas
         WHERE user_id = ? OR expira_em < NOW()`,
        [usuario.id]
    );

    await pool.query(
        `INSERT INTO recuperacao_senhas
         (user_id, token_hash, expira_em)
         VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 30 MINUTE))`,
        [usuario.id, tokenHash]
    );

    const base = (process.env.SITE_URL || 'http://localhost:3000').replace(/\/$/, '');
    const link = `${base}/templates/redefinir-senha.html?token=${token}`;

    await transporter.sendMail({
        from: `"Clínica Zenith" <${process.env.EMAIL_USER}>`,
        to: usuario.email,
        subject: 'Recuperação de senha - Clínica Zenith',
        text: `Você solicitou a recuperação da sua senha. Acesse este link em até 30 minutos: ${link}`,
        html: `
            <div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:30px">
                <h2>Recuperação de senha</h2>
                <p>Recebemos uma solicitação para redefinir sua senha na Clínica Zenith.</p>
                <p>O link abaixo é válido por 30 minutos.</p>
                <a href="${link}" style="display:inline-block;padding:14px 22px;background:#222;color:#fff;text-decoration:none;border-radius:6px">
                    Criar nova senha
                </a>
                <p>Se você não solicitou essa alteração, ignore este e-mail.</p>
            </div>
        `
    });

    res.json(mensagem);
}));

// Redefinir senha usando o token recebido por e-mail
router.post('/redefinir-senha', limiteLogin, rota(async (req, res) => {
    const token = String(req.body.token || '');
    const novaSenha = String(req.body.senha || '');

    if (
        !/^[a-f0-9]{64}$/.test(token) ||
        novaSenha.length < 8 ||
        novaSenha.length > 72
    ) {
        return res.status(400).json({ erro: 'invalido' });
    }

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    const conn = await pool.getConnection();

    try {
        await conn.beginTransaction();

        const [rows] = await conn.query(
            `SELECT id, user_id
             FROM recuperacao_senhas
             WHERE token_hash = ?
               AND utilizado = 0
               AND expira_em > NOW()
             LIMIT 1
             FOR UPDATE`,
            [tokenHash]
        );

        if (!rows.length) {
            await conn.rollback();
            return res.status(400).json({
                erro: 'token_expirado'
            });
        }

        const recuperacao = rows[0];
        const hash = await bcrypt.hash(novaSenha, 10);

        await conn.query(
            'UPDATE usuarios SET senha_hash = ? WHERE id = ?',
            [hash, recuperacao.user_id]
        );

        await conn.query(
            'UPDATE recuperacao_senhas SET utilizado = 1 WHERE id = ?',
            [recuperacao.id]
        );

        // Invalida outros links de recuperação da mesma conta
        await conn.query(
            'DELETE FROM recuperacao_senhas WHERE user_id = ? AND id <> ?',
            [recuperacao.user_id, recuperacao.id]
        );

        await conn.commit();

        res.json({ ok: true });

    } catch (e) {
        await conn.rollback();
        throw e;
    } finally {
        conn.release();
    }
}));

// Criar conta de paciente. Cria usuário + perfil (nome/WhatsApp) juntos.
router.post('/cadastro', limiteLogin, rota(async (req, res) => {
    const nome = String(req.body.nome || '').trim();
    const whatsapp = soDigitos(req.body.whatsapp);
    const email = String(req.body.email || '').trim().toLowerCase();
    const senha = String(req.body.senha || '');

    if (nome.length < 1 || nome.length > 120 || whatsapp.length < 10 || whatsapp.length > 13
        || !emailValido(email) || senha.length < 8 || senha.length > 72) {
        return res.status(400).json({ erro: 'invalido' });
    }

    const id = crypto.randomUUID();
    const hash = await bcrypt.hash(senha, 10);
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        await conn.query(
            "INSERT INTO usuarios (id, email, senha_hash, papel) VALUES (?, ?, ?, 'paciente')",
            [id, email, hash]
        );
        await conn.query(
            'INSERT INTO pacientes (user_id, nome, whatsapp) VALUES (?, ?, ?)',
            [id, nome, whatsapp]
        );
        await conn.commit();
    } catch (e) {
        await conn.rollback();
        if (eDuplicado(e)) return res.status(409).json({ erro: 'email_em_uso' });
        throw e;
    } finally {
        conn.release();
    }
    res.status(201).json({ token: assinar({ id }), usuario: { email, papel: 'paciente', nome, whatsapp } });
}));

router.post('/login', limiteLogin, rota(async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const senha = String(req.body.senha || '');

    const [rows] = await pool.query(
        `SELECT u.id, u.email, u.senha_hash, u.papel, p.nome, p.whatsapp
           FROM usuarios u LEFT JOIN pacientes p ON p.user_id = u.id
          WHERE u.email = ? LIMIT 1`, [email]
    );
    const u = rows[0];
    const ok = await bcrypt.compare(senha, u ? u.senha_hash : HASH_FALSO);
    if (!u || !ok) return res.status(401).json({ erro: 'credenciais' });

    await pool.query('UPDATE usuarios SET ultimo_login = NOW() WHERE id = ?', [u.id]);
    res.json({
        token: assinar(u),
        usuario: { email: u.email, papel: u.papel, nome: u.nome || null, whatsapp: u.whatsapp || null }
    });
}));

// Quem sou eu (usado ao abrir as páginas)
// Login/cadastro com Google
router.post('/google', limiteLogin, rota(async (req, res) => {
    const credential = String(req.body.credential || '');
    const whatsapp = soDigitos(req.body.whatsapp);
    const clientId = process.env.GOOGLE_CLIENT_ID;

    if (!clientId || credential.length < 100 || credential.length > 10000) {
        return res.status(400).json({ erro: 'invalido' });
    }

    const verificacao = await fetch(
        'https://oauth2.googleapis.com/tokeninfo?id_token=' +
        encodeURIComponent(credential)
    );

    if (!verificacao.ok) {
        return res.status(401).json({ erro: 'credenciais' });
    }

    const google = await verificacao.json();

    if (
        google.aud !== clientId ||
        google.email_verified !== 'true' ||
        !emailValido(String(google.email || ''))
    ) {
        return res.status(401).json({ erro: 'credenciais' });
    }

    const email = String(google.email).trim().toLowerCase();

    let [rows] = await pool.query(
        `SELECT u.id, u.email, u.papel, p.nome, p.whatsapp
         FROM usuarios u
         LEFT JOIN pacientes p ON p.user_id = u.id
         WHERE u.email = ? LIMIT 1`,
        [email]
    );

    let usuario = rows[0];

    // Se já existe uma conta, permite somente contas de pacientes.
    if (usuario && usuario.papel !== 'paciente') {
        return res.status(403).json({ erro: 'sem_permissao' });
    }

    // Se ainda não existe, solicita WhatsApp.
    if (!usuario) {
        if (whatsapp.length < 10 || whatsapp.length > 13 || req.body.consent !== true) {
            return res.json({
                precisaCadastro: true,
                nome: String(google.name || '').slice(0, 120),
                email,
                precisaWhatsApp: true
            });
        }

        const nome = String(google.name || '').trim().slice(0, 120);

        if (!nome) {
            return res.status(400).json({ erro: 'invalido' });
        }

        const id = crypto.randomUUID();
        const hash = await bcrypt.hash(
            crypto.randomBytes(32).toString('hex'),
            10
        );

        const conn = await pool.getConnection();

        try {
            await conn.beginTransaction();

            await conn.query(
                "INSERT INTO usuarios (id, email, senha_hash, papel) VALUES (?, ?, ?, 'paciente')",
                [id, email, hash]
            );

            await conn.query(
                'INSERT INTO pacientes (user_id, nome, whatsapp) VALUES (?, ?, ?)',
                [id, nome, whatsapp]
            );

            await conn.commit();

        } catch (e) {
            await conn.rollback();

            if (eDuplicado(e)) {
                return res.status(409).json({ erro: 'email_em_uso' });
            }

            throw e;

        } finally {
            conn.release();
        }

        usuario = {
            id,
            email,
            papel: 'paciente',
            nome,
            whatsapp
        };
    }

    await pool.query(
        'UPDATE usuarios SET ultimo_login = NOW() WHERE id = ?',
        [usuario.id]
    );

    res.json({
        token: assinar(usuario),
        usuario: {
            email: usuario.email,
            papel: usuario.papel,
            nome: usuario.nome || null,
            whatsapp: usuario.whatsapp || null
        }
    });
}));
router.get('/eu', exigirLogin, rota(async (req, res) => {
    const [rows] = await pool.query(
        'SELECT nome, whatsapp FROM pacientes WHERE user_id = ?', [req.usuario.id]
    );
    const p = rows[0] || {};
    res.json({ email: req.usuario.email, papel: req.usuario.papel, nome: p.nome || null, whatsapp: p.whatsapp || null });
}));

// Trocar a própria senha
router.put('/senha', exigirLogin, limiteLogin, rota(async (req, res) => {
    const atual = String(req.body.atual || '');
    const nova = String(req.body.nova || '');
    if (nova.length < 8 || nova.length > 72) return res.status(400).json({ erro: 'invalido' });

    const [rows] = await pool.query('SELECT senha_hash FROM usuarios WHERE id = ?', [req.usuario.id]);
    if (!rows[0] || !(await bcrypt.compare(atual, rows[0].senha_hash))) {
        return res.status(401).json({ erro: 'credenciais' });
    }
    await pool.query('UPDATE usuarios SET senha_hash = ? WHERE id = ?', [await bcrypt.hash(nova, 10), req.usuario.id]);
    res.json({ ok: true });
}));

module.exports = router;
