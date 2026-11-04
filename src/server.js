require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');
const pool = require('./db');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const origens = (process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
app.use(cors({ origin: origens.length ? origens : false }));
app.use(express.json({ limit: '50kb' }));

app.use('/api', require('./routes/publico'));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/paciente', require('./routes/paciente'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api', (req, res) => res.status(404).json({ erro: 'nao_encontrado' }));

// O próprio servidor entrega o site (../site): abra http://localhost:3000
app.use(express.static(path.join(__dirname, '..', '..', 'site')));

// Erros: não vaza detalhes do banco para o navegador
app.use((err, req, res, next) => {
    console.error(err);
    if (err.type === 'entity.parse.failed') return res.status(400).json({ erro: 'invalido' });
    res.status(500).json({ erro: 'erro_interno' });
});

const porta = Number(process.env.PORT || 3000);
pool.query('SELECT 1')
    .then(() => app.listen(porta, () => console.log(`Zenith rodando em http://localhost:${porta}`)))
    .catch(e => {
        console.error('Não consegui conectar ao MySQL. Confira o .env e se o schema foi importado.\n', e.message);
        process.exit(1);
    });
