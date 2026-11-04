// Painel administrativo (somente papel = 'admin').
// Equivale à agenda, aba Preços, Clientes, Financeiro e Dashboard do AutoMargem.
const express = require('express');
const crypto = require('crypto');
const pool = require('../db');
const { exigirAdmin } = require('../auth');
const U = require('../util');

const router = express.Router();
router.use(exigirAdmin);

const STATUS_OK = ['confirmado', 'cancelado', 'compareceu', 'faltou'];
const FORMAS_OK = ['pix', 'dinheiro', 'cartao_credito', 'cartao_debito', 'transferencia', 'convenio', 'outro'];

const SELECT_AGENDAMENTO = `
    SELECT id, nome, whatsapp, procedimento, data, TIME_FORMAT(horario, '%H:%i') AS horario,
           status, valor, pago, data_pagamento, forma_pagamento, observacoes, user_id
      FROM agendamentos`;

const bool = v => (v ? 1 : 0);
const dinheiro = v => {
    const n = Number(String(v).replace(',', '.'));
    return Number.isFinite(n) && n >= 0 && n < 1e8 ? Math.round(n * 100) / 100 : null;
};

// ===================== AGENDA =====================

// ?de=YYYY-MM-DD&ate=YYYY-MM-DD  (sem filtro: de 30 dias atrás em diante)
router.get('/agendamentos', U.rota(async (req, res) => {
    const de = U.dataValida(req.query.de) ? req.query.de : U.somarDias(U.agora().data, -30);
    const ate = U.dataValida(req.query.ate) ? req.query.ate : '9999-12-31';
    const [rows] = await pool.query(
        `${SELECT_AGENDAMENTO} WHERE data BETWEEN ? AND ? ORDER BY data, horario LIMIT 3000`, [de, ate]
    );
    res.json(rows);
}));

// Novo agendamento criado pela recepção (valor = preço vigente do serviço)
router.post('/agendamentos', U.rota(async (req, res) => {
    const nome = String(req.body.nome || '').trim();
    const whatsapp = U.soDigitos(req.body.whatsapp);
    const procedimento = String(req.body.procedimento || '').trim();
    const data = String(req.body.data || '');
    const horario = String(req.body.horario || '');
    if (!nome || nome.length > 120 || whatsapp.length < 8 || whatsapp.length > 13 || !procedimento
        || procedimento.length > 120 || !U.dataValida(data) || !U.horaValida(horario)) {
        return res.status(400).json({ erro: 'invalido' });
    }
    // valor NULL: o gatilho agendamentos_bi congela o preço vigente
    const valor = req.body.valor === undefined || req.body.valor === null || req.body.valor === ''
        ? null : dinheiro(req.body.valor);
    try {
        const id = crypto.randomUUID();
        await pool.query(
            `INSERT INTO agendamentos (id, nome, whatsapp, procedimento, data, horario, status, valor)
             VALUES (?, ?, ?, ?, ?, ?, 'confirmado', ?)`,
            [id, nome, whatsapp, procedimento, data, horario, valor]
        );
        res.status(201).json({ ok: true, id });
    } catch (e) {
        if (U.eDuplicado(e)) return res.status(409).json({ erro: 'ocupado' });
        throw e;
    }
}));

// Alterar status, pagamento, observações ou data/horário
router.patch('/agendamentos/:id', U.rota(async (req, res) => {
    const b = req.body || {};
    const sets = [];
    const vals = [];

    if (b.status !== undefined) {
        if (!STATUS_OK.includes(b.status)) return res.status(400).json({ erro: 'invalido' });
        sets.push('status = ?'); vals.push(b.status);
    }
    if (b.pago !== undefined) {
        sets.push('pago = ?'); vals.push(bool(b.pago));
        if (!b.pago) { sets.push('data_pagamento = NULL', 'forma_pagamento = NULL'); }
    }
    if (b.forma_pagamento !== undefined && b.forma_pagamento !== null && b.pago !== false) {
        if (!FORMAS_OK.includes(b.forma_pagamento)) return res.status(400).json({ erro: 'invalido' });
        sets.push('forma_pagamento = ?'); vals.push(b.forma_pagamento);
    }
    if (b.observacoes !== undefined) {
        sets.push('observacoes = ?'); vals.push(String(b.observacoes || '').slice(0, 500) || null);
    }
    if (b.data !== undefined) {
        if (!U.dataValida(b.data)) return res.status(400).json({ erro: 'invalido' });
        sets.push('data = ?'); vals.push(b.data);
    }
    if (b.horario !== undefined) {
        if (!U.horaValida(b.horario)) return res.status(400).json({ erro: 'invalido' });
        sets.push('horario = ?'); vals.push(b.horario);
    }
    if (b.valor !== undefined) {
        const v = dinheiro(b.valor);
        if (v === null) return res.status(400).json({ erro: 'invalido' });
        sets.push('valor = ?'); vals.push(v);
    }
    if (!sets.length) return res.status(400).json({ erro: 'invalido' });

    try {
        const [r] = await pool.query(`UPDATE agendamentos SET ${sets.join(', ')} WHERE id = ?`, [...vals, req.params.id]);
        if (!r.affectedRows) return res.status(404).json({ erro: 'nao_encontrado' });
    } catch (e) {
        if (U.eDuplicado(e)) return res.status(409).json({ erro: 'ocupado' });
        throw e;
    }
    res.json({ ok: true });
}));

router.delete('/agendamentos/:id', U.rota(async (req, res) => {
    const [r] = await pool.query('DELETE FROM agendamentos WHERE id = ?', [req.params.id]);
    if (!r.affectedRows) return res.status(404).json({ erro: 'nao_encontrado' });
    res.json({ ok: true });
}));

// ===================== PREÇOS (servicos_precos) =====================

router.get('/servicos', U.rota(async (req, res) => {
    const [rows] = await pool.query(
        'SELECT nome, preco, descricao, disponivel, atualizado_em FROM servicos_precos ORDER BY nome'
    );
    res.json(rows);
}));

// Recebe [{nome, preco, disponivel, descricao}, ...] (= salvar_precos do AutoMargem).
// Não altera agendamentos existentes: o valor deles é histórico.
router.put('/servicos', U.rota(async (req, res) => {
    const itens = Array.isArray(req.body) ? req.body : [];
    const conn = await pool.getConnection();
    let total = 0;
    try {
        await conn.beginTransaction();
        for (const it of itens) {
            const nome = String(it.nome || '').trim();
            const vazio = it.preco === null || it.preco === undefined || String(it.preco).trim() === '';
            const preco = vazio ? null : dinheiro(it.preco);
            if (!nome || nome.length > 120 || (!vazio && preco === null)) continue;
            const descricao = String(it.descricao || '').trim().slice(0, 400) || null;
            await conn.query(
                `INSERT INTO servicos_precos (nome, preco, descricao, disponivel)
                 VALUES (?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE preco = VALUES(preco), descricao = VALUES(descricao),
                                         disponivel = VALUES(disponivel)`,
                [nome, preco, descricao, it.disponivel === false ? 0 : 1]
            );
            total++;
        }
        await conn.commit();
    } catch (e) {
        await conn.rollback();
        throw e;
    } finally {
        conn.release();
    }
    res.json({ ok: true, total });
}));

router.delete('/servicos/:nome', U.rota(async (req, res) => {
    await pool.query('DELETE FROM servicos_precos WHERE nome = ?', [req.params.nome]);
    res.json({ ok: true });
}));

// Preenche agendamentos que ficaram SEM valor (nunca sobrescreve histórico)
router.post('/aplicar-precos', U.rota(async (req, res) => {
    const [r] = await pool.query(
        `UPDATE agendamentos a JOIN servicos_precos p ON p.nome = a.procedimento
            SET a.valor = p.preco
          WHERE a.valor IS NULL AND p.preco IS NOT NULL AND a.status IN ('confirmado', 'compareceu')`
    );
    res.json({ ok: true, atualizados: r.affectedRows });
}));

// ===================== DESPESAS / FINANCEIRO =====================

router.get('/despesas', U.rota(async (req, res) => {
    const de = U.dataValida(req.query.de) ? req.query.de : '1000-01-01';
    const ate = U.dataValida(req.query.ate) ? req.query.ate : '9999-12-31';
    const [rows] = await pool.query(
        'SELECT id, descricao, categoria, valor, data FROM despesas WHERE data BETWEEN ? AND ? ORDER BY data DESC, criado_em DESC LIMIT 2000',
        [de, ate]
    );
    res.json(rows);
}));

router.post('/despesas', U.rota(async (req, res) => {
    const descricao = String(req.body.descricao || '').trim();
    const categoria = String(req.body.categoria || '').trim().slice(0, 60) || null;
    const valor = dinheiro(req.body.valor);
    const data = String(req.body.data || '');
    if (!descricao || descricao.length > 160 || valor === null || !U.dataValida(data)) {
        return res.status(400).json({ erro: 'invalido' });
    }
    await pool.query(
        'INSERT INTO despesas (id, user_id, descricao, categoria, valor, data) VALUES (?, ?, ?, ?, ?, ?)',
        [crypto.randomUUID(), req.usuario.id, descricao, categoria, valor, data]
    );
    res.status(201).json({ ok: true });
}));

router.delete('/despesas/:id', U.rota(async (req, res) => {
    await pool.query('DELETE FROM despesas WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
}));

// Resumo do período: receita agendada x recebida, despesas e resultado.
// Faturamento ignora cancelado e faltou (regra do AutoMargem).
router.get('/financeiro', U.rota(async (req, res) => {
    const de = U.dataValida(req.query.de) ? req.query.de : U.agora().data.slice(0, 8) + '01';
    const ate = U.dataValida(req.query.ate) ? req.query.ate : U.somarDias(U.agora().data, 31);

    const [[rec]] = await pool.query(
        `SELECT COUNT(*) AS atendimentos,
                COALESCE(SUM(valor), 0) AS receita_agendada,
                COALESCE(SUM(CASE WHEN pago = 1 THEN valor END), 0) AS receita_recebida
           FROM agendamentos
          WHERE data BETWEEN ? AND ? AND valor IS NOT NULL AND status NOT IN ('cancelado', 'faltou')`,
        [de, ate]
    );
    const [[desp]] = await pool.query(
        'SELECT COALESCE(SUM(valor), 0) AS despesas FROM despesas WHERE data BETWEEN ? AND ?', [de, ate]
    );
    const [porMes] = await pool.query('SELECT * FROM vw_faturamento_mensal ORDER BY mes DESC LIMIT 24');
    res.json({
        de, ate, ...rec, ...desp,
        resultado_recebido: Math.round((rec.receita_recebida - desp.despesas) * 100) / 100,
        por_mes: porMes
    });
}));

// ===================== PACIENTES e CONTATOS =====================

router.get('/pacientes', U.rota(async (req, res) => {
    const [rows] = await pool.query('SELECT * FROM vw_pacientes_resumo ORDER BY ultima_data DESC LIMIT 2000');
    res.json(rows);
}));

router.get('/contatos', U.rota(async (req, res) => {
    const [rows] = await pool.query(
        'SELECT id, nome, telefone, email, motivo, atendido, criado_em FROM contatos ORDER BY atendido, criado_em DESC LIMIT 500'
    );
    res.json(rows);
}));

router.patch('/contatos/:id', U.rota(async (req, res) => {
    await pool.query('UPDATE contatos SET atendido = ? WHERE id = ?', [bool(req.body.atendido), req.params.id]);
    res.json({ ok: true });
}));

module.exports = router;
