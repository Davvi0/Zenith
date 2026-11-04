/* Zenith | painel administrativo (agenda, preços, financeiro, pacientes, contatos).
   Só abre com conta de papel "admin" (criada por: npm run criar-admin). */
(() => {
  const Z = window.Zenith;
  const $ = id => document.getElementById(id);
  const STATUS = ['confirmado', 'compareceu', 'faltou', 'cancelado'];
  const ROT = { confirmado: 'Confirmado', compareceu: 'Compareceu', faltou: 'Faltou', cancelado: 'Cancelado' };
  const FORMAS = { '': '—', pix: 'Pix', dinheiro: 'Dinheiro', cartao_credito: 'Cartão crédito', cartao_debito: 'Cartão débito', transferencia: 'Transferência', convenio: 'Convênio', outro: 'Outro' };
  const carregado = {};
  let servicos = [];

  async function iniciar() {
    if (!Z.sessao.token()) return login();
    let eu;
    try { eu = await Z.api('/auth/eu'); } catch { return login(); }
    if (eu.papel !== 'admin') {
      $('zPainel').hidden = true; $('zAuth').hidden = false;
      $('zAuth').innerHTML = '<div class="z-card z-narrow"><h2>Sem acesso</h2><p class="z-sub">Esta conta não é administrativa.</p><button class="z-btn" id="zOut" type="button">Sair</button></div>';
      $('zOut').onclick = sair;
      return;
    }
    $('zAuth').hidden = true; $('zPainel').hidden = false; $('zSair').hidden = false;
    const hoje = Z.hojeISO();
    $('agDe').value = Z.somarDias(hoje, -7);
    $('agAte').value = Z.somarDias(hoje, 30);
    $('fiDe').value = hoje.slice(0, 8) + '01';
    $('fiAte').value = Z.somarDias(hoje, 31);
    $('dsData').value = hoje;
    await carregarServicos();
    abrirAba('agenda');
  }

  function login() {
    $('zPainel').hidden = true; $('zSair').hidden = true; $('zAuth').hidden = false;
    Z.authCard($('zAuth'), { permitirCadastro: false, titulo: 'Painel da clínica', sub: 'Acesso restrito à equipe.', onSucesso: () => iniciar() });
  }
  function sair() { Z.sessao.limpar(); location.reload(); }
  $('zSair').addEventListener('click', e => { e.preventDefault(); sair(); });

  const trata = e => { if (e.codigo === 'login') return login(); Z.toast(e.message, true); };

  async function carregarServicos() {
    servicos = await Z.api('/admin/servicos');
    $('naServ').innerHTML = servicos.map(s => `<option>${Z.esc(s.nome)}</option>`).join('');
  }

  // ---------- abas ----------
  const carregadores = { agenda, precos, financeiro, pacientes, contatos };
  function abrirAba(nome) {
    document.querySelectorAll('.z-tab').forEach(x => x.classList.toggle('on', x.dataset.t === nome));
    document.querySelectorAll('[data-aba]').forEach(s => { s.hidden = s.dataset.aba !== nome; });
    carregadores[nome]().catch(trata);
  }
  document.querySelectorAll('.z-tab').forEach(t => t.addEventListener('click', () => abrirAba(t.dataset.t)));

  // ---------- AGENDA ----------
  async function agenda() {
    const l = await Z.api(`/admin/agendamentos?de=${$('agDe').value}&ate=${$('agAte').value}`);
    $('agLinhas').innerHTML = l.length ? l.map(a => `
      <tr data-id="${Z.esc(a.id)}">
        <td>${Z.dataBR(a.data)}</td><td>${Z.esc(a.horario)}</td>
        <td>${Z.esc(a.nome)}<br><small>${Z.esc(Z.telBR(a.whatsapp))}</small></td>
        <td>${Z.esc(a.procedimento)}</td><td class="num">${Z.moeda(a.valor)}</td>
        <td><select data-c="status">${STATUS.map(s => `<option value="${s}"${a.status === s ? ' selected' : ''}>${ROT[s]}</option>`).join('')}</select></td>
        <td><input type="checkbox" data-c="pago"${a.pago ? ' checked' : ''}${a.status === 'cancelado' ? ' disabled' : ''}></td>
        <td><select data-c="forma"${a.pago ? '' : ' disabled'}>${Object.entries(FORMAS).map(([k, v]) => `<option value="${k}"${(a.forma_pagamento || '') === k ? ' selected' : ''}>${v}</option>`).join('')}</select></td>
        <td><button class="z-btn danger small" data-c="del" type="button">Excluir</button></td>
      </tr>`).join('') : '<tr><td colspan="9"><div class="z-empty" style="border:0">Nenhum agendamento neste período.</div></td></tr>';
  }
  $('agFiltrar').addEventListener('click', () => agenda().catch(trata));

  $('agLinhas').addEventListener('change', async ev => {
    const el = ev.target, tr = el.closest('tr'); if (!tr || !el.dataset.c) return;
    const id = tr.dataset.id; let corpo;
    if (el.dataset.c === 'status') corpo = { status: el.value };
    else if (el.dataset.c === 'pago') corpo = { pago: el.checked };
    else if (el.dataset.c === 'forma') corpo = { forma_pagamento: el.value || null };
    else return;
    try {
      await Z.api('/admin/agendamentos/' + encodeURIComponent(id), { metodo: 'PATCH', corpo });
      Z.toast('Salvo.');
      await agenda();
    } catch (e) { trata(e); agenda().catch(() => { }); }
  });
  $('agLinhas').addEventListener('click', async ev => {
    const b = ev.target.closest('[data-c="del"]'); if (!b) return;
    if (!confirm('Excluir este agendamento definitivamente? Para manter o histórico, prefira marcar como Cancelado.')) return;
    try { await Z.api('/admin/agendamentos/' + encodeURIComponent(b.closest('tr').dataset.id), { metodo: 'DELETE' }); agenda(); }
    catch (e) { trata(e); }
  });

  Z.mascaraTel($('naTel'));
  $('agNovoBtn').addEventListener('click', () => { $('agNovo').hidden = false; });
  $('naFechar').addEventListener('click', () => { $('agNovo').hidden = true; });
  $('naSalvar').addEventListener('click', async () => {
    const m = $('naMsg');
    const corpo = {
      nome: $('naNome').value.trim(), whatsapp: $('naTel').value.replace(/\D/g, ''), procedimento: $('naServ').value,
      data: $('naData').value, horario: $('naHora').value, valor: $('naValor').value.trim()
    };
    if (!corpo.nome || corpo.whatsapp.length < 8 || !corpo.data || !corpo.horario) return Z.msg(m, 'Preencha paciente, WhatsApp, data e horário.', 'err');
    try {
      await Z.api('/admin/agendamentos', { metodo: 'POST', corpo });
      Z.msg(m, 'Agendamento criado.', 'ok');
      ['naNome', 'naTel', 'naValor', 'naHora'].forEach(i => { $(i).value = ''; });
      agenda();
    } catch (e) { Z.msg(m, e.message, 'err'); }
  });

  // ---------- PREÇOS ----------
  async function precos() {
    await carregarServicos();
    $('prLinhas').innerHTML = '';
    servicos.forEach(linhaPreco);
  }
  function linhaPreco(s) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><input data-f="nome" value="${Z.esc(s.nome || '')}" ${s.nome ? 'readonly' : ''} style="min-width:190px"></td>
      <td><input data-f="preco" inputmode="decimal" value="${s.preco ?? ''}" style="width:110px"></td>
      <td><input data-f="descricao" maxlength="400" value="${Z.esc(s.descricao || '')}" style="min-width:300px;width:100%"></td>
      <td><input type="checkbox" data-f="disp"${s.disponivel === 0 || s.disponivel === false ? '' : ' checked'}></td>
      <td>${s.nome ? '<button class="z-btn danger small" data-f="del" type="button">Remover</button>' : ''}</td>`;
    $('prLinhas').appendChild(tr);
  }
  $('prAdd').addEventListener('click', () => linhaPreco({ nome: '', disponivel: true }));
  $('prLinhas').addEventListener('click', async ev => {
    const b = ev.target.closest('[data-f="del"]'); if (!b) return;
    const nome = b.closest('tr').querySelector('[data-f="nome"]').value;
    if (!confirm(`Remover "${nome}"? Agendamentos antigos continuam guardados.`)) return;
    try { await Z.api('/admin/servicos/' + encodeURIComponent(nome), { metodo: 'DELETE' }); precos(); } catch (e) { trata(e); }
  });
  $('prSalvar').addEventListener('click', async () => {
    const itens = [...$('prLinhas').querySelectorAll('tr')].map(tr => {
      const g = n => tr.querySelector(`[data-f="${n}"]`);
      return { nome: g('nome').value.trim(), preco: g('preco').value.trim(), descricao: g('descricao').value, disponivel: g('disp').checked };
    }).filter(i => i.nome);
    try {
      const r = await Z.api('/admin/servicos', { metodo: 'PUT', corpo: itens });
      Z.msg($('prMsg'), `${r.total} serviço(s) salvo(s).`, 'ok');
      precos();
    } catch (e) { Z.msg($('prMsg'), e.message, 'err'); }
  });
  $('prAplicar').addEventListener('click', async () => {
    try {
      const r = await Z.api('/admin/aplicar-precos', { metodo: 'POST' });
      Z.msg($('prMsg'), `${r.atualizados} agendamento(s) sem valor foram preenchidos.`, 'ok');
    } catch (e) { Z.msg($('prMsg'), e.message, 'err'); }
  });

  // ---------- FINANCEIRO ----------
  async function financeiro() {
    const de = $('fiDe').value, ate = $('fiAte').value;
    const [r, ds] = await Promise.all([
      Z.api(`/admin/financeiro?de=${de}&ate=${ate}`),
      Z.api(`/admin/despesas?de=${de}&ate=${ate}`)
    ]);
    const card = (t, v) => `<div class="z-stat"><small>${t}</small><b>${v}</b></div>`;
    $('fiStats').innerHTML =
      card('Atendimentos', r.atendimentos) + card('Receita agendada', Z.moeda(r.receita_agendada)) +
      card('Receita recebida', Z.moeda(r.receita_recebida)) + card('Despesas', Z.moeda(r.despesas)) +
      card('Resultado (recebido − despesas)', Z.moeda(r.resultado_recebido));
    $('dsLinhas').innerHTML = ds.length ? ds.map(d => `
      <tr data-id="${Z.esc(d.id)}"><td>${Z.dataBR(d.data)}</td><td>${Z.esc(d.descricao)}</td><td>${Z.esc(d.categoria || '—')}</td>
      <td class="num">${Z.moeda(d.valor)}</td><td><button class="z-btn danger small" data-c="del" type="button">Excluir</button></td></tr>`).join('')
      : '<tr><td colspan="5"><div class="z-empty" style="border:0">Sem despesas no período.</div></td></tr>';
  }
  $('fiFiltrar').addEventListener('click', () => financeiro().catch(trata));
  $('dsSalvar').addEventListener('click', async () => {
    const m = $('dsMsg');
    const corpo = { descricao: $('dsDesc').value.trim(), categoria: $('dsCat').value.trim(), valor: $('dsValor').value.trim(), data: $('dsData').value };
    if (!corpo.descricao || !corpo.valor || !corpo.data) return Z.msg(m, 'Preencha descrição, valor e data.', 'err');
    try {
      await Z.api('/admin/despesas', { metodo: 'POST', corpo });
      Z.msg(m, 'Despesa adicionada.', 'ok');
      $('dsDesc').value = ''; $('dsCat').value = ''; $('dsValor').value = '';
      financeiro();
    } catch (e) { Z.msg(m, e.message, 'err'); }
  });
  $('dsLinhas').addEventListener('click', async ev => {
    const b = ev.target.closest('[data-c="del"]'); if (!b || !confirm('Excluir esta despesa?')) return;
    try { await Z.api('/admin/despesas/' + encodeURIComponent(b.closest('tr').dataset.id), { metodo: 'DELETE' }); financeiro(); } catch (e) { trata(e); }
  });

  // ---------- PACIENTES ----------
  async function pacientes() {
    const l = await Z.api('/admin/pacientes');
    $('paLinhas').innerHTML = l.length ? l.map(p => `
      <tr><td>${Z.esc(p.nome)}</td>
      <td><a href="https://wa.me/55${Z.esc(String(p.whatsapp).replace(/^55(?=\d{10,11}$)/, ''))}" target="_blank" rel="noopener">${Z.esc(Z.telBR(p.whatsapp))}</a></td>
      <td>${p.total_agendamentos}</td><td>${p.comparecimentos}</td><td>${p.cancelamentos}</td><td>${p.faltas}</td>
      <td>${Z.dataBR(p.ultima_data)}</td><td class="num">${Z.moeda(p.total_valor)}</td></tr>`).join('')
      : '<tr><td colspan="8"><div class="z-empty" style="border:0">Ainda não há pacientes.</div></td></tr>';
  }

  // ---------- CONTATOS ----------
  const MOTIVO = { agendamento: 'Agendamento', atendimento: 'Sobre atendimento', geral: 'Geral' };
  async function contatos() {
    const l = await Z.api('/admin/contatos');
    $('coLinhas').innerHTML = l.length ? l.map(c => `
      <tr data-id="${Z.esc(c.id)}"><td>${Z.esc(c.criado_em.slice(0, 16).replace('T', ' '))}</td><td>${Z.esc(c.nome)}</td>
      <td>${Z.esc(Z.telBR(c.telefone))}</td><td>${Z.esc(c.email || '—')}</td><td>${Z.esc(MOTIVO[c.motivo] || '—')}</td>
      <td><input type="checkbox"${c.atendido ? ' checked' : ''}></td></tr>`).join('')
      : '<tr><td colspan="6"><div class="z-empty" style="border:0">Nenhum contato recebido.</div></td></tr>';
  }
  $('coLinhas').addEventListener('change', async ev => {
    if (ev.target.type !== 'checkbox') return;
    try { await Z.api('/admin/contatos/' + encodeURIComponent(ev.target.closest('tr').dataset.id), { metodo: 'PATCH', corpo: { atendido: ev.target.checked } }); }
    catch (e) { trata(e); contatos(); }
  });

  document.addEventListener('DOMContentLoaded', iniciar);
})();
