(() => {
    const form = document.querySelector('#appointment-form'); if (!form) return;
    const feedback = document.querySelector('#form-feedback');
    const fields = { name: document.querySelector('#name'), phone: document.querySelector('#phone'), email: document.querySelector('#email'), consent: document.querySelector('#consent') };
    const errors = { name: document.querySelector('#name-error'), phone: document.querySelector('#phone-error'), email: document.querySelector('#email-error'), consent: document.querySelector('#consent-error') };
    const digits = v => v.replace(/\D/g, '');
    fields.phone.addEventListener('input', () => { let d = digits(fields.phone.value).slice(0, 11); if (d.length > 10) d = d.replace(/^(\d{2})(\d{5})(\d{0,4})$/, '($1) $2-$3'); else if (d.length > 6) d = d.replace(/^(\d{2})(\d{4})(\d{0,4})$/, '($1) $2-$3'); else if (d.length > 2) d = d.replace(/^(\d{2})(\d+)$/, '($1) $2'); fields.phone.value = d; });
    function setError(key, message) { fields[key].setAttribute('aria-invalid', message ? 'true' : 'false'); errors[key].textContent = message; }
    function validate() { let valid = true; if (fields.name.value.trim().length < 2) { setError('name', 'Informe seu nome completo.'); valid = false } else setError('name', ''); const p = digits(fields.phone.value); if (p.length < 10 || p.length > 11) { setError('phone', 'Informe um telefone com DDD.'); valid = false } else setError('phone', ''); const email = fields.email.value.trim(); if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setError('email', 'Confira o formato do e-mail.'); valid = false } else setError('email', ''); if (!fields.consent.checked) { setError('consent', 'É necessário autorizar o uso dos dados para continuar.'); valid = false } else setError('consent', ''); return valid; }
    Object.values(fields).forEach(field => field.addEventListener(field.type === 'checkbox' ? 'change' : 'input', () => { if (field.getAttribute('aria-invalid') === 'true') validate(); if (feedback) feedback.hidden = true; }));
    form.addEventListener('submit', async e => {
        e.preventDefault();
        const botao = form.querySelector('.submit-button');
        feedback.hidden = false;
        if (!validate()) { form.querySelector('[aria-invalid="true"]')?.focus(); feedback.classList.add('is-error'); feedback.classList.remove('success'); feedback.textContent = 'Revise os campos destacados para continuar.'; return; }
        botao.disabled = true; feedback.classList.remove('is-error', 'success', 'error'); feedback.textContent = 'Enviando…';
        try {
            await window.Zenith.api('/contato', { metodo: 'POST', auth: false, corpo: {
                nome: fields.name.value.trim(), telefone: digits(fields.phone.value),
                email: fields.email.value.trim(), motivo: document.querySelector('#reason')?.value || null, consentimento: true } });
            feedback.classList.add('success'); feedback.textContent = 'Recebemos sua solicitação. Nossa equipe entrará em contato em breve.';
            form.reset();
        } catch (err) { feedback.classList.add('error'); feedback.textContent = err.message; }
        botao.disabled = false;
    });
})();
