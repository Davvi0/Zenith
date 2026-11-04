// Área do paciente: perfil e agendamentos PRÓPRIOS.
// Equivale a criar_agendamento, cliente_agendamentos, cliente_cancelar e
// cliente_remarcar do AutoMargem. Toda consulta filtra por req.usuario.id
// (vindo do token validado), nunca por um id enviado pelo navegador.
const express = require('express');
const crypto = require('crypto');
const pool = require('../db');
const config = require('../config');
const { exigirLogin } = require('../auth');
const U = require('../util');

const router = express.Router();
router.use(exigirLogin);

const HORAS_MS = config.antecedenciaHoras * 3600 * 1000;

// Códigos de erro -> status HTTP
const STATUS = {
    invalido: 400, servico_indisponivel: 422, horario_indisponivel: 422, passado: 422,
    nao_encontrado: 404, indisponivel: 409, prazo: 409, ocupado: 409
};
const falha = (res, codigo) => res.status(STATUS[codigo] || 400).json({ erro: codigo });

// ---------- Perfil ----------
router.put('/perfil', U.rota(async (req, res) => {
    const nome = String(req.body.nome || '').trim();
    const whatsapp = U.soDigitos(req.body.whatsapp);
    if (nome.length < 1 || nome.length > 120 || whatsapp.length < 10 || whatsapp.length > 13) {
        return falha(res, 'invalido');
    }
    await pool.query(
        `INSERT INTO pacientes (user_id, nome, whatsapp) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE nome = VALUES(nome), whatsapp = VALUES(whatsapp)`,
        [req.usuario.id, nome, whatsapp]
    );
    res.json({ ok: true });
}));

// ---------- Listar meus agendamentos (últimos 180 dias + futuros, máx. 60) ----------
router.get('/agendamentos', U.rota(async (req, res) => {
    const desde = U.somarDias(U.agora().data, -180);
    const [rows] = await pool.query(
        `SELECT id, nome, procedimento, data, TIME_FORMAT(horario, '%H:%i') AS horario, status, valor
           FROM agendamentos
          WHERE user_id = ? AND data >= ?
          ORDER BY data DESC, horario DESC
          LIMIT 60`, [req.usuario.id, desde]
    );
    res.json(rows);
}));

// ---------- Agendar ----------
router.post('/agendamentos', U.rota(async (req, res) => {
    const procedimento = String(req.body.procedimento || '').trim();
    const data = String(req.body.data || '');
    const horario = String(req.body.horario || '');

    const [perfil] = await pool.query('SELECT nome, whatsapp FROM pacientes WHERE user_id = ?', [req.usuario.id]);
    const nome = String(req.body.nome || (perfil[0] && perfil[0].nome) || '').trim();
    const whatsapp = U.soDigitos(req.body.whatsapp || (perfil[0] && perfil[0].whatsapp));

    if (nome.length < 1 || nome.length > 120 || procedimento.length < 1 || procedimento.length > 120
        || whatsapp.length < 10 || whatsapp.length > 13 || !U.dataValida(data) || !U.horaValida(horario)) {
        return falha(res, 'invalido');
    }
    if (!U.slotOferecido(data, horario)) return falha(res, 'horario_indisponivel');

    const hoje = U.agora();
    if (U.quandoMs(data, horario) <= hoje.ms || data > U.somarDias(hoje.data, config.diasAFrente)) {
        return falha(res, 'passado');
    }

    // preço vigente, congelado no agendamento (preco_servico do AutoMargem)
    const [preco] = await pool.query(
        `SELECT preco FROM servicos_precos
          WHERE nome = ? AND disponivel = 1 AND preco IS NOT NULL LIMIT 1`, [procedimento]
    );
    if (!preco[0]) return falha(res, 'servico_indisponivel');

    // grava o perfil se ainda não existir (como o "on conflict do nothing" do AutoMargem)
    await pool.query(
        'INSERT IGNORE INTO pacientes (user_id, nome, whatsapp) VALUES (?, ?, ?)',
        [req.usuario.id, nome, whatsapp]
    );

    const id = crypto.randomUUID();
    try {
        await pool.query(
            `INSERT INTO agendamentos (id, nome, whatsapp, procedimento, data, horario, status, valor, user_id)
             VALUES (?, ?, ?, ?, ?, ?, 'confirmado', ?, ?)`,
            [id, nome, whatsapp, procedimento, data, horario, preco[0].preco, req.usuario.id]
        );
    } catch (e) {
        if (U.eDuplicado(e)) return falha(res, 'ocupado');   // outro paciente pegou o horário
        throw e;
    }
    res.status(201).json({ ok: true, id });
}));

// Busca um agendamento que pertence ao usuário logado
async function meuAgendamento(req) {
    const [rows] = await pool.query(
        'SELECT * FROM agendamentos WHERE id = ? AND user_id = ? LIMIT 1',
        [req.params.id, req.usuario.id]
    );
    return rows[0] || null;
}

// ---------- Cancelar ----------
router.post('/agendamentos/:id/cancelar', U.rota(async (req, res) => {
    const a = await meuAgendamento(req);
    if (!a) return falha(res, 'nao_encontrado');
    if (a.status !== 'confirmado') return falha(res, 'indisponivel');
    if (U.quandoMs(a.data, a.horario) - U.agora().ms < HORAS_MS) return falha(res, 'prazo');

    await pool.query("UPDATE agendamentos SET status = 'cancelado' WHERE id = ? AND user_id = ?", [a.id, req.usuario.id]);
    res.json({ ok: true });
}));

// ---------- Remarcar (serviço, data e/ou horário) ----------
router.post('/agendamentos/:id/remarcar', U.rota(async (req, res) => {
    const procedimento = String(req.body.procedimento || '').trim();
    const data = String(req.body.data || '');
    const horario = String(req.body.horario || '');
    if (procedimento.length < 1 || procedimento.length > 120 || !U.dataValida(data) || !U.horaValida(horario)) {
        return falha(res, 'invalido');
    }

    const a = await meuAgendamento(req);
    if (!a) return falha(res, 'nao_encontrado');
    if (a.status !== 'confirmado') return falha(res, 'indisponivel');

    const agora = U.agora();
    if (U.quandoMs(a.data, a.horario) - agora.ms < HORAS_MS) return falha(res, 'prazo');
    if (!U.slotOferecido(data, horario)) return falha(res, 'horario_indisponivel');
    if (U.quandoMs(data, horario) - agora.ms < HORAS_MS) return falha(res, 'prazo');
    if (data > U.somarDias(agora.data, config.diasAFrente)) return falha(res, 'passado');

    // mesmo serviço mantém o valor congelado; serviço novo usa o preço vigente
    let valor;
    if (procedimento.toLowerCase() === String(a.procedimento).trim().toLowerCase()) {
        valor = a.valor;
    } else {
        const [preco] = await pool.query(
            `SELECT preco FROM servicos_precos
              WHERE nome = ? AND disponivel = 1 AND preco IS NOT NULL LIMIT 1`, [procedimento]
        );
        if (!preco[0]) return falha(res, 'servico_indisponivel');
        valor = preco[0].preco;
    }

    try {
        await pool.query(
            `UPDATE agendamentos SET data = ?, horario = ?, procedimento = ?, valor = ?
              WHERE id = ? AND user_id = ? AND status = 'confirmado'`,
            [data, horario, procedimento, valor, a.id, req.usuario.id]
        );
    } catch (e) {
        if (U.eDuplicado(e)) return falha(res, 'ocupado');
        throw e;
    }
    res.json({ ok: true });
}));

module.exports = router;
