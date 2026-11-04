// Rotas públicas (sem login): serviços, horários e formulário de contato.
// Equivalem a servicos_catalogo(), horarios_ocupados() e preco_servico() do AutoMargem.
const express = require('express');
const pool = require('../db');
const config = require('../config');
const { limitar } = require('../auth');
const { soDigitos, hhmm, agora, dataValida, slotOferecido, somarDias, emailValido, rota } = require('../util');

const router = express.Router();

// Configuração que o site precisa conhecer
router.get('/config', (req, res) => {
    res.json({
        horarios: config.horarios,
        diasAtendimento: config.diasAtendimento,
        antecedenciaHoras: config.antecedenciaHoras,
        diasAFrente: config.diasAFrente
    });
});

// Catálogo: só serviços disponíveis e COM preço
router.get('/servicos', rota(async (req, res) => {
    const [rows] = await pool.query(
        `SELECT nome AS servico, preco, descricao
           FROM servicos_precos
          WHERE disponivel = 1 AND preco IS NOT NULL
          ORDER BY nome`
    );
    res.json(rows);
}));

// Horários de um dia: { disponiveis: [...], ocupados: [...] }
// Só expõe os horários, nunca dados de pacientes.
router.get('/horarios', rota(async (req, res) => {
    const data = String(req.query.data || '');
    if (!dataValida(data)) return res.status(400).json({ erro: 'invalido' });

    const hoje = agora();
    const limite = somarDias(hoje.data, config.diasAFrente);
    if (data < hoje.data || data > limite) return res.json({ disponiveis: [], ocupados: [] });

    const [rows] = await pool.query(
        `SELECT TIME_FORMAT(horario, '%H:%i') AS h
           FROM agendamentos
          WHERE data = ? AND status = 'confirmado'`, [data]
    );
    const ocupados = rows.map(r => r.h);

    const disponiveis = config.horarios.filter(h =>
        slotOferecido(data, h) &&
        !ocupados.includes(h) &&
        !(data === hoje.data && h <= hoje.hora)
    );
    res.json({ disponiveis, ocupados });
}));

// Formulário "Solicite um contato"
router.post('/contato', limitar({ max: 10, janelaMs: 60 * 60 * 1000 }), rota(async (req, res) => {
    const nome = String(req.body.nome || '').trim();
    const telefone = soDigitos(req.body.telefone);
    const email = String(req.body.email || '').trim() || null;
    const motivo = ['agendamento', 'atendimento', 'geral'].includes(req.body.motivo) ? req.body.motivo : null;

    if (nome.length < 2 || nome.length > 120 || telefone.length < 10 || telefone.length > 13
        || (email && !emailValido(email)) || req.body.consentimento !== true) {
        return res.status(400).json({ erro: 'invalido' });
    }
    await pool.query(
        `INSERT INTO contatos (nome, telefone, email, motivo, consentimento)
         VALUES (?, ?, ?, ?, 1)`, [nome, telefone, email, motivo]
    );
    res.status(201).json({ ok: true });
}));

module.exports = router;
