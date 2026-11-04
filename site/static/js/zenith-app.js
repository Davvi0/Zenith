/* Zenith | núcleo comum das páginas com banco de dados.
   - Zenith.api():   chamadas à API (MySQL) com o token de login
   - Zenith.sessao:  guarda/limpa o login
   - Zenith.authCard(): formulário Entrar / Criar conta (paciente e admin)
   - helpers de formatação e de horários
   Equivale ao supabaseClient + helpers do AutoMargem. */
(() => {
  // Se o site for aberto por outro servidor (ex.: Live Server), aponte para a API:
  //   window.ZENITH_API = 'http://localhost:3000';   (antes de carregar este arquivo)
  const BASE = (window.ZENITH_API || '').replace(/\/$/, '');
  const CHAVE = 'zenith_token';
  const GOOGLE_CLIENT_ID = '900314389865-40m4vi92l9s8jre5f4tdjq27ge9pa3th.apps.googleusercontent.com';

  const sessao = {
    token() { try { return localStorage.getItem(CHAVE) || ''; } catch { return ''; } },
    salvar(t) { try { localStorage.setItem(CHAVE, t); } catch { /* navegação privada */ } },
    limpar() { try { localStorage.removeItem(CHAVE); } catch { /* ok */ } }
  };

  const MENSAGENS = {
    login: 'Faça login para continuar.',
    credenciais: 'E-mail ou senha incorretos.',
    email_em_uso: 'Este e-mail já tem uma conta. Use "Entrar".',
    invalido: 'Confira os dados informados.',
    ocupado: 'Esse horário acabou de ser reservado. Escolha outro.',
    prazo: 'Só é possível alterar com pelo menos {h} horas de antecedência.',
    servico_indisponivel: 'Esse serviço não está disponível no momento.',
    horario_indisponivel: 'Esse horário não é oferecido pela clínica.',
    passado: 'Escolha uma data futura dentro do período de agendamento.',
    indisponivel: 'Este agendamento não pode mais ser alterado.',
    nao_encontrado: 'Não encontramos este registro.',
    sem_permissao: 'Esta conta não tem acesso ao painel.',
    muitas_tentativas: 'Muitas tentativas. Aguarde alguns minutos.',
    erro_interno: 'Erro no servidor. Tente novamente em instantes.',
    rede: 'Não foi possível falar com o servidor. Verifique se a API está rodando.'
  };
  let antecedenciaHoras = 2;
  const textoErro = c => (MENSAGENS[c] || 'Algo deu errado. Tente novamente.').replace('{h}', antecedenciaHoras);

  async function api(caminho, { metodo = 'GET', corpo, auth = true } = {}) {
    const cab = {};
    if (corpo !== undefined) cab['Content-Type'] = 'application/json';
    if (auth && sessao.token()) cab.Authorization = 'Bearer ' + sessao.token();
    let r;
    try {
      r = await fetch(BASE + '/api' + caminho, {
        method: metodo, headers: cab, body: corpo !== undefined ? JSON.stringify(corpo) : undefined
      });
    } catch {
      const e = new Error(textoErro('rede')); e.codigo = 'rede'; throw e;
    }
    let dados = null;
    try { dados = await r.json(); } catch { /* resposta vazia */ }
    if (!r.ok) {
      const codigo = (dados && dados.erro) || 'erro_interno';
      if (r.status === 401 && auth && codigo === 'login') sessao.limpar();
      const e = new Error(textoErro(codigo)); e.codigo = codigo; e.status = r.status; throw e;
    }
    return dados;
  }

  // ---------- helpers ----------
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const moeda = v => (v === null || v === undefined || v === '') ? '—' :
    Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const dataBR = d => { const [a, m, di] = String(d).slice(0, 10).split('-'); return `${di}/${m}/${a}`; };
  const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const diaSemana = d => DIAS[new Date(d + 'T00:00:00').getDay()];
  const hojeISO = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const somarDias = (iso, n) => {
    const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const mascaraTel = el => el.addEventListener('input', () => {
    let d = el.value.replace(/\D/g, '').slice(0, 11);
    if (d.length > 10) d = d.replace(/^(\d{2})(\d{5})(\d{0,4})$/, '($1) $2-$3');
    else if (d.length > 6) d = d.replace(/^(\d{2})(\d{4})(\d{0,4})$/, '($1) $2-$3');
    else if (d.length > 2) d = d.replace(/^(\d{2})(\d+)$/, '($1) $2');
    el.value = d;
  });
  const telBR = d => {
    const s = String(d || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
    return s.length === 11 ? s.replace(/^(\d{2})(\d{5})(\d{4})$/, '($1) $2-$3')
      : s.length === 10 ? s.replace(/^(\d{2})(\d{4})(\d{4})$/, '($1) $2-$3') : s;
  };

  let toastEl, toastT;
  function toast(msg, erro = false) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'z-toast'; toastEl.setAttribute('role', 'status'); document.body.appendChild(toastEl); }
    toastEl.textContent = msg;
    toastEl.classList.toggle('err', erro);
    toastEl.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(() => toastEl.classList.remove('on'), 3800);
  }

  function msg(el, texto, tipo) {
    el.textContent = texto || '';
    el.className = 'z-msg' + (tipo ? ' ' + tipo : '');
  }

  // Carrega regras do servidor (antecedência, horários, dias de atendimento)
  let cfgCache;
  async function config() {
    if (!cfgCache) {
      cfgCache = await api('/config', { auth: false });
      antecedenciaHoras = cfgCache.antecedenciaHoras;
    }
    return cfgCache;
  }

  // Botões de horário livres de um dia. onEscolher(hora)
  async function mostrarHorarios(destino, data, onEscolher, selecionado) {
    destino.innerHTML = '<div class="z-empty">Carregando horários…</div>';
    try {
      const r = await api('/horarios?data=' + encodeURIComponent(data), { auth: false });
      if (!r.disponiveis.length) {
        destino.innerHTML = '<div class="z-empty">Sem horários livres nesta data. Escolha outro dia.</div>';
        return;
      }
      destino.innerHTML = '<div class="z-chips">' + r.disponiveis.map(h =>
        `<button type="button" class="z-chip${h === selecionado ? ' on' : ''}" data-h="${h}">${h}</button>`).join('') + '</div>';
      destino.querySelectorAll('.z-chip').forEach(b => b.addEventListener('click', () => {
        destino.querySelectorAll('.z-chip').forEach(x => x.classList.remove('on'));
        b.classList.add('on');
        onEscolher(b.dataset.h);
      }));
    } catch (e) {
      destino.innerHTML = `<div class="z-empty">${esc(e.message)}</div>`;
    }
  }

  // Próximos dias com atendimento (para os atalhos de data)
  async function proximosDias(qtd = 10) {
    const c = await config();
    const out = [];
    let d = hojeISO();
    for (let i = 0; i <= c.diasAFrente && out.length < qtd; i++, d = somarDias(d, 1)) {
      if (c.diasAtendimento.includes(new Date(d + 'T12:00:00').getDay())) out.push(d);
    }
    return out;
  }

  // Formulário Entrar / Criar conta. onSucesso(usuario)
  function authCard(destino, { onSucesso, permitirCadastro = true, titulo = 'Entre na sua conta', sub = '' } = {}) {
    destino.innerHTML = `
      <div class="z-card z-narrow">
        <h2>${esc(titulo)}</h2>
        <p class="z-sub">${esc(sub)}</p>
        ${permitirCadastro ? `<div class="z-tabs" role="tablist">
          <button type="button" class="z-tab on" data-m="entrar">Entrar</button>
          <button type="button" class="z-tab" data-m="criar">Criar conta</button></div>` : ''}
        <form id="zAuthForm" novalidate>
          <div class="form-grid">
            <div class="form-field full" data-so="criar" hidden><label for="zaNome">Nome completo *</label>
              <input id="zaNome" autocomplete="name" placeholder="Como podemos chamar você?"></div>
            <div class="form-field full" data-so="criar" hidden><label for="zaTel">WhatsApp com DDD *</label>
              <input id="zaTel" type="tel" inputmode="tel" autocomplete="tel" placeholder="(00) 00000-0000"></div>
            <div class="form-field full"><label for="zaEmail">E-mail *</label>
              <input id="zaEmail" type="email" autocomplete="email" placeholder="voce@exemplo.com"></div>
            <div class="form-field full"><label for="zaSenha">Senha *</label>
              <input id="zaSenha" type="password" autocomplete="current-password" placeholder="Mínimo de 8 caracteres"></div>
          </div>
          <div data-esqueci style="text-align:right;margin-top:8px">
  <button type="button" id="zaEsqueci"
    style="background:none;border:0;color:inherit;text-decoration:underline;cursor:pointer;font-size:13px">
    Esqueci minha senha
  </button>
</div>
          <label class="consent-row" data-so="criar" hidden><input id="zaConsent" type="checkbox">
            <span>Autorizo o uso dos meus dados para agendamento e contato sobre minhas consultas. *</span></label>
          <button class="z-btn" id="zaBtn" type="submit" style="width:100%;margin-top:18px">Entrar</button>

<div class="z-google-separator"><span>ou</span></div>

<div id="zGoogleButton" class="z-google-button"></div>

<div id="zGoogleExtra" hidden style="margin-top:14px">
    <label for="zGoogleTel">WhatsApp com DDD *</label>
    <input id="zGoogleTel" type="tel" inputmode="tel"
        placeholder="(00) 00000-0000">

    <button type="button" class="z-btn" id="zGoogleContinue"
        style="width:100%;margin-top:10px">
        Continuar
    </button>
</div>

<div id="zaMsg" class="z-msg" role="status" aria-live="polite"></div>
        </form>
      </div>`;
    let modo = 'entrar';
    const f = destino.querySelector('#zAuthForm');
    const $ = id => destino.querySelector('#' + id);
    $('zaEsqueci').addEventListener('click', async () => {
    const email = $('zaEmail').value.trim();

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return msg($('zaMsg'), 'Informe seu e-mail para receber o link de recuperação.', 'err');
    }

    try {
        $('zaEsqueci').disabled = true;
        msg($('zaMsg'), 'Enviando solicitação...');

        await api('/auth/esqueci-senha', {
            metodo: 'POST',
            corpo: { email },
            auth: false
        });

        msg($('zaMsg'), 'Se esse e-mail estiver cadastrado, você receberá um link de recuperação.');
    } catch (e) {
        msg($('zaMsg'), e.message, 'err');
    } finally {
        $('zaEsqueci').disabled = false;
    }
});
    mascaraTel($('zaTel'));
    const aplicar = () => {
      destino.querySelectorAll('[data-so]').forEach(el => { el.hidden = modo !== 'criar'; });
      destino.querySelectorAll('.z-tab').forEach(t => t.classList.toggle('on', t.dataset.m === modo));
      $('zaBtn').textContent = modo === 'criar' ? 'Criar conta' : 'Entrar';
      $('zaSenha').autocomplete = modo === 'criar' ? 'new-password' : 'current-password';
      msg($('zaMsg'), '');
      const esqueci = destino.querySelector('[data-esqueci]');
      if (esqueci) esqueci.hidden = modo !== 'entrar';
    };
    destino.querySelectorAll('.z-tab').forEach(t => t.addEventListener('click', () => { modo = t.dataset.m; aplicar(); }));
    f.addEventListener('submit', async ev => {
      ev.preventDefault();
      const m = $('zaMsg'), btn = $('zaBtn');
      const email = $('zaEmail').value.trim(), senha = $('zaSenha').value;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return msg(m, 'Informe um e-mail válido.', 'err');
      if (senha.length < 8) return msg(m, 'A senha precisa ter pelo menos 8 caracteres.', 'err');
      let corpo = { email, senha };
      if (modo === 'criar') {
        const nome = $('zaNome').value.trim(), whatsapp = $('zaTel').value.replace(/\D/g, '');
        if (!nome) return msg(m, 'Informe seu nome.', 'err');
        if (whatsapp.length < 10) return msg(m, 'Informe o WhatsApp com DDD.', 'err');
        if (!$('zaConsent').checked) return msg(m, 'É necessário autorizar o uso dos dados.', 'err');
        corpo = { ...corpo, nome, whatsapp };
      }
      btn.disabled = true; msg(m, 'Aguarde…');
      try {
        const r = await api(modo === 'criar' ? '/auth/cadastro' : '/auth/login', { metodo: 'POST', corpo, auth: false });
        sessao.salvar(r.token);
        onSucesso(r.usuario);
      } catch (e) { msg(m, e.message, 'err'); }
      btn.disabled = false;
    });
    aplicar();

    function carregarGoogle() {
      if (window.google?.accounts?.id) return iniciarGoogle();

      if (document.getElementById('zenithGoogleScript')) return;

      const script = document.createElement('script');
      script.id = 'zenithGoogleScript';
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = iniciarGoogle;

      script.onerror = () => {
        msg($('zaMsg'), 'Não foi possível carregar o Google.', 'err');
      };

      document.head.appendChild(script);
    }

    function iniciarGoogle() {
      if (!window.google?.accounts?.id || !$('zGoogleButton')) return;

      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: respostaGoogle,
        auto_select: false
      });

      window.google.accounts.id.renderButton($('zGoogleButton'), {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        shape: 'rectangular',
        text: 'continue_with',
        width: 320,
        locale: 'pt-BR'
      });
    }

    async function respostaGoogle(resposta, whatsapp = '') {
      const m = $('zaMsg');

      try {
        msg(m, 'Verificando sua conta Google…');

        const r = await api('/auth/google', {
          metodo: 'POST',
          corpo: {
            credential: resposta.credential,
            whatsapp
          },
          auth: false
        });

        if (r.precisaWhatsapp) {
          $('zGoogleExtra').hidden = false;

          msg(m, 'Informe seu WhatsApp para concluir o cadastro.');

          $('zGoogleContinue').onclick = () => {
            const tel = $('zGoogleTel').value.replace(/\D/g, '');

            if (tel.length < 10) {
              return msg(m, 'Informe um WhatsApp válido com DDD.', 'err');
            }

            respostaGoogle(resposta, tel);
          };

          return;
        }

        sessao.salvar(r.token);
        onSucesso(r.usuario);

      } catch (e) {
        msg(m, e.message, 'err');
      }
    }

    carregarGoogle();
  }

  window.Zenith = {
    api, sessao, esc, moeda, dataBR, diaSemana, hojeISO, somarDias, mascaraTel, telBR,
    toast, msg, config, mostrarHorarios, proximosDias, authCard, textoErro
  };

  document.addEventListener('DOMContentLoaded', () => {
    const y = document.getElementById('year'); if (y) y.textContent = new Date().getFullYear();
  });
})();
