/* Zenith | área do paciente: listar, cancelar, remarcar, perfil e senha.
   Equivale ao cliente.js do AutoMargem (cliente_agendamentos / cancelar / remarcar). */
(() => {
  const Z = window.Zenith;
  const $ = id => document.getElementById(id);
  const ROTULO = { confirmado: 'Confirmada', cancelado: 'Cancelada', compareceu: 'Realizada', faltou: 'Não compareceu' };
  let cfg, servicos = [], lista = [], perfil = null;

  async function iniciar() {
    if (!Z.sessao.token()) return login();
    try { perfil = await Z.api('/auth/eu'); } catch { return login(); }
    if (perfil.papel === 'admin') { location.href = 'admin.html'; return; }
    $('zAuth').hidden = true; $('zArea').hidden = false;
    $('zOla').textContent = (perfil.nome || '').split(' ')[0] || 'paciente';
    $('zpNome').value = perfil.nome || '';
    $('zpTel').value = Z.telBR(perfil.whatsapp || '');
    $('zpEmail').value = perfil.email;
    cfg = await Z.config();
    try { servicos = await Z.api('/servicos', { auth: false }); } catch { servicos = []; }
    await carregar();
  }

  function login() {
    $('zArea').hidden = true; $('zAuth').hidden = false;
    Z.authCard($('zAuth'), {
      titulo: 'Área do paciente',
      sub: 'Entre para ver, remarcar ou cancelar suas consultas.',
      onSucesso: () => iniciar()
    });
  }

  async function carregar() {
    try { lista = await Z.api('/paciente/agendamentos'); }
    catch (e) { if (e.codigo === 'login') return login(); Z.toast(e.message, true); return; }
    const agora = Date.now();
    const futura = a => a.status === 'confirmado' && new Date(`${a.data}T${a.horario}:00`).getTime() >= agora - 3600e3;
    const prox = lista.filter(futura).sort((a, b) => (a.data + a.horario).localeCompare(b.data + b.horario));
    const hist = lista.filter(a => !futura(a));
    $('zProximas').innerHTML = prox.length ? prox.map(item).join('') :
      '<div class="z-empty">Você não tem consultas marcadas. <a class="z-link" href="agendar.html">Agendar agora</a></div>';
    $('zHistorico').innerHTML = hist.length ? hist.map(item).join('') : '<div class="z-empty">Seu histórico aparecerá aqui.</div>';
    document.querySelectorAll('[data-cancelar]').forEach(b => b.addEventListener('click', () => cancelar(b.dataset.cancelar)));
    document.querySelectorAll('[data-remarcar]').forEach(b => b.addEventListener('click', () => abrirRemarcar(b.dataset.remarcar)));
  }

  function item(a) {
    const podeAlterar = a.status === 'confirmado' &&
      new Date(`${a.data}T${a.horario}:00`).getTime() - Date.now() >= cfg.antecedenciaHoras * 3600e3;
    return `<article class="z-item" id="it-${Z.esc(a.id)}">
      <div>
        <h4>${Z.esc(a.procedimento)}</h4>
        <p>${Z.diaSemana(a.data)}, ${Z.dataBR(a.data)} às ${Z.esc(a.horario)} · ${Z.moeda(a.valor)}</p>
      </div>
      <div class="z-actions">
        <span class="z-badge ${Z.esc(a.status)}">${Z.esc(ROTULO[a.status] || a.status)}</span>
        ${podeAlterar ? `<button class="z-btn ghost small" data-remarcar="${Z.esc(a.id)}" type="button">Remarcar</button>
        <button class="z-btn danger small" data-cancelar="${Z.esc(a.id)}" type="button">Cancelar</button>` : ''}
      </div>
    </article>`;
  }

  async function cancelar(id) {
    if (!confirm('Cancelar esta consulta? O horário voltará a ficar livre.')) return;
    try {
      await Z.api(`/paciente/agendamentos/${encodeURIComponent(id)}/cancelar`, { metodo: 'POST' });
      Z.toast('Consulta cancelada.');
      carregar();
    } catch (e) { Z.toast(e.message, true); }
  }

  async function abrirRemarcar(id) {
    const a = lista.find(x => x.id === id);
    const it = $('it-' + id);
    if (!a || !it) return;
    const ja = it.querySelector('.z-remarcar');
    if (ja) { ja.remove(); return; }
    const novo = { data: '', horario: '' };
    const box = document.createElement('div');
    box.className = 'z-remarcar';
    const opcoes = servicos.some(s => s.servico === a.procedimento) ? servicos
      : [{ servico: a.procedimento }, ...servicos];
    box.innerHTML = `
      <div class="form-grid">
        <div class="form-field"><label>Atendimento</label>
          <select data-f="serv">${opcoes.map(s => `<option${s.servico === a.procedimento ? ' selected' : ''}>${Z.esc(s.servico)}</option>`).join('')}</select></div>
        <div class="form-field"><label>Nova data</label><input type="date" data-f="data" min="${Z.hojeISO()}" max="${Z.somarDias(Z.hojeISO(), cfg.diasAFrente)}"></div>
      </div>
      <div data-f="hor" style="margin-top:16px"></div>
      <div class="z-row" style="margin-top:16px">
        <button class="z-btn small" data-f="ok" type="button">Salvar nova data</button>
        <button class="z-btn ghost small" data-f="x" type="button">Fechar</button>
      </div>
      <div class="z-msg" data-f="msg"></div>`;
    it.appendChild(box);
    const f = n => box.querySelector(`[data-f="${n}"]`);
    f('data').addEventListener('change', () => {
      novo.data = f('data').value; novo.horario = '';
      if (novo.data) Z.mostrarHorarios(f('hor'), novo.data, h => { novo.horario = h; });
    });
    f('x').onclick = () => box.remove();
    f('ok').onclick = async () => {
      if (!novo.data || !novo.horario) return Z.msg(f('msg'), 'Escolha a nova data e o horário.', 'err');
      f('ok').disabled = true;
      try {
        await Z.api(`/paciente/agendamentos/${encodeURIComponent(id)}/remarcar`, {
          metodo: 'POST', corpo: { procedimento: f('serv').value, data: novo.data, horario: novo.horario }
        });
        Z.toast('Consulta remarcada.');
        carregar();
      } catch (e) { Z.msg(f('msg'), e.message, 'err'); f('ok').disabled = false; }
    };
  }

  // abas
  document.querySelectorAll('.z-tab').forEach(t => t.addEventListener('click', () => {
    document.querySelectorAll('.z-tab').forEach(x => x.classList.toggle('on', x === t));
    document.querySelectorAll('[data-aba]').forEach(s => { s.hidden = s.dataset.aba !== t.dataset.t; });
  }));

  Z.mascaraTel($('zpTel'));
  $('zpSalvar').addEventListener('click', async () => {
    const m = $('zpMsg');
    const nome = $('zpNome').value.trim(), whatsapp = $('zpTel').value.replace(/\D/g, '');
    if (!nome) return Z.msg(m, 'Informe o nome.', 'err');
    if (whatsapp.length < 10) return Z.msg(m, 'Informe o WhatsApp com DDD.', 'err');
    try {
      await Z.api('/paciente/perfil', { metodo: 'PUT', corpo: { nome, whatsapp } });
      Z.msg(m, 'Dados atualizados.', 'ok');
      $('zOla').textContent = nome.split(' ')[0];
    } catch (e) { Z.msg(m, e.message, 'err'); }
  });

  $('zsSalvar').addEventListener('click', async () => {
    const m = $('zsMsg');
    if ($('zsNova').value.length < 8) return Z.msg(m, 'A nova senha precisa ter pelo menos 8 caracteres.', 'err');
    try {
      await Z.api('/auth/senha', { metodo: 'PUT', corpo: { atual: $('zsAtual').value, nova: $('zsNova').value } });
      Z.msg(m, 'Senha alterada.', 'ok');
      $('zsAtual').value = ''; $('zsNova').value = '';
    } catch (e) { Z.msg(m, e.message, 'err'); }
  });

  $('zSair').addEventListener('click', () => { Z.sessao.limpar(); location.reload(); });
  document.addEventListener('DOMContentLoaded', iniciar);
})();
