/* Zenith | agendamento em 5 passos (Atendimento, Data, Horário, Dados, Confirmar).
   Mesmo fluxo do agendamento.js do AutoMargem, agora falando com a API MySQL. */
(() => {
  const Z = window.Zenith;
  const $ = id => document.getElementById(id);
  const est = { passo: 1, servico: null, data: '', horario: '', servicos: [] };
  let perfil = null;

  const wizard = $('zWizard'), authBox = $('zAuth');

  async function iniciar() {
    if (!Z.sessao.token()) return mostrarLogin();
    try {
      perfil = await Z.api('/auth/eu');
    } catch { return mostrarLogin(); }
    if (perfil.papel === 'admin') {
      authBox.hidden = true; wizard.hidden = true;
      authBox.hidden = false;
      authBox.innerHTML = '<div class="z-card z-narrow"><h2>Conta administrativa</h2><p class="z-sub">Esta conta é do painel. Para agendar como paciente, entre com uma conta de paciente.</p><div class="z-row"><a class="z-btn" href="admin.html">Abrir painel</a><button class="z-btn ghost" id="zSair">Sair</button></div></div>';
      $('zSair').onclick = () => { Z.sessao.limpar(); location.reload(); };
      return;
    }
    authBox.hidden = true; wizard.hidden = false;
    $('zNome').value = perfil.nome || '';
    $('zTel').value = Z.telBR(perfil.whatsapp || '');
    Z.mascaraTel($('zTel'));
    await carregarServicos();
    await carregarDias();
    ir(1);
  }

  function mostrarLogin() {
    wizard.hidden = true; authBox.hidden = false;
    Z.authCard(authBox, {
      titulo: 'Entre para agendar',
      sub: 'Use sua conta de paciente ou crie uma em menos de um minuto. É por ela que você acompanha, remarca ou cancela.',
      onSucesso: () => iniciar()
    });
  }

  async function carregarServicos() {
    const box = $('zServicos');
    try {
      est.servicos = await Z.api('/servicos', { auth: false });
    } catch (e) { box.innerHTML = `<div class="z-empty">${Z.esc(e.message)}</div>`; return; }
    if (!est.servicos.length) {
      box.innerHTML = '<div class="z-empty">Nenhum atendimento disponível para agendamento online no momento. Fale com a clínica pela página de contato.</div>';
      return;
    }
    box.innerHTML = est.servicos.map((s, i) => `
      <button type="button" class="z-option" data-i="${i}">
        <strong><span style="display:inline;margin:0;color:inherit;font-size:inherit">${Z.esc(s.servico)}</span><span style="display:inline;margin:0;color:var(--teal);font-size:inherit">${Z.moeda(s.preco)}</span></strong>
        ${s.descricao ? `<span>${Z.esc(s.descricao)}</span>` : ''}
      </button>`).join('');
    box.querySelectorAll('.z-option').forEach(b => b.addEventListener('click', () => {
      box.querySelectorAll('.z-option').forEach(x => x.classList.remove('on'));
      b.classList.add('on');
      est.servico = est.servicos[Number(b.dataset.i)];
      Z.msg($('zMsg'), '');
    }));
  }

  async function carregarDias() {
    const c = await Z.config();
    const dias = await Z.proximosDias(10);
    $('zDias').innerHTML = dias.map(d =>
      `<button type="button" class="z-chip" data-d="${d}"><small>${Z.diaSemana(d)}</small>${d.slice(8)}/${d.slice(5, 7)}</button>`).join('');
    $('zDias').querySelectorAll('.z-chip').forEach(b => b.addEventListener('click', () => escolherData(b.dataset.d)));
    const inp = $('zData');
    inp.min = Z.hojeISO();
    inp.max = Z.somarDias(Z.hojeISO(), c.diasAFrente);
    inp.addEventListener('change', () => inp.value && escolherData(inp.value));
    $('zRegra').textContent = `Você poderá cancelar ou remarcar com até ${c.antecedenciaHoras} horas de antecedência pela área do paciente.`;
  }

  function escolherData(d) {
    est.data = d; est.horario = '';
    $('zData').value = d;
    document.querySelectorAll('#zDias .z-chip').forEach(x => x.classList.toggle('on', x.dataset.d === d));
    Z.msg($('zMsg'), '');
  }

  function resumoHTML() {
    return [
      ['Atendimento', est.servico.servico],
      ['Data', `${Z.diaSemana(est.data)}, ${Z.dataBR(est.data)}`],
      ['Horário', est.horario],
      ['Paciente', $('zNome').value.trim()],
      ['WhatsApp', $('zTel').value],
      ['Valor', Z.moeda(est.servico.preco)]
    ].map(([k, v]) => `<li><span>${k}</span><b>${Z.esc(v)}</b></li>`).join('');
  }

  function ir(p) {
    est.passo = p;
    document.querySelectorAll('.z-pane').forEach(x => x.classList.toggle('on', x.dataset.p === String(p)));
    document.querySelectorAll('#zSteps li').forEach(li => {
      const n = Number(li.dataset.s);
      li.classList.toggle('on', n === p);
      li.classList.toggle('done', n < p || p === 'ok');
    });
    $('zVoltar').hidden = p === 1 || p === 'ok';
    $('zNav').hidden = p === 'ok';
    $('zAvancar').textContent = p === 5 ? 'Confirmar agendamento' : 'Continuar';
    Z.msg($('zMsg'), '');
    if (p === 3) {
      $('zDataTxt').textContent = `${Z.diaSemana(est.data)}, ${Z.dataBR(est.data)}`;
      Z.mostrarHorarios($('zHorarios'), est.data, h => { est.horario = h; Z.msg($('zMsg'), ''); }, est.horario);
    }
    if (p === 5) $('zResumo').innerHTML = resumoHTML();
  }

  async function avancar() {
    const m = $('zMsg');
    const p = est.passo;
    if (p === 1 && !est.servico) return Z.msg(m, 'Escolha um atendimento.', 'err');
    if (p === 2 && !est.data) return Z.msg(m, 'Escolha uma data.', 'err');
    if (p === 3 && !est.horario) return Z.msg(m, 'Escolha um horário.', 'err');
    if (p === 4) {
      if (!$('zNome').value.trim()) return Z.msg(m, 'Informe o nome completo.', 'err');
      if ($('zTel').value.replace(/\D/g, '').length < 10) return Z.msg(m, 'Informe o WhatsApp com DDD.', 'err');
    }
    if (p < 5) return ir(p + 1);

    const btn = $('zAvancar');
    btn.disabled = true; Z.msg(m, 'Confirmando…');
    try {
      await Z.api('/paciente/agendamentos', {
        metodo: 'POST',
        corpo: {
          procedimento: est.servico.servico, data: est.data, horario: est.horario,
          nome: $('zNome').value.trim(), whatsapp: $('zTel').value.replace(/\D/g, '')
        }
      });
      $('zResumoOk').innerHTML = resumoHTML();
      ir('ok');
    } catch (e) {
      Z.msg(m, e.message, 'err');
      if (e.codigo === 'ocupado') { est.horario = ''; ir(3); Z.msg(m, e.message, 'err'); }
      if (e.codigo === 'login') iniciar();
    }
    btn.disabled = false;
  }

  $('zAvancar').addEventListener('click', avancar);
  $('zVoltar').addEventListener('click', () => est.passo > 1 && ir(est.passo - 1));
  $('zNovo').addEventListener('click', () => { est.servico = null; est.data = ''; est.horario = ''; document.querySelectorAll('.z-option,.z-chip').forEach(x => x.classList.remove('on')); ir(1); });

  document.addEventListener('DOMContentLoaded', iniciar);
})();
