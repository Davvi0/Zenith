const config = require('./config');

const soDigitos = v => String(v || '').replace(/\D/g, '');
const hhmm = v => String(v || '').slice(0, 5);

// "Agora" no fuso da clínica, como { data: 'YYYY-MM-DD', hora: 'HH:MM', ms }.
// ms = instante em "relógio de parede de São Paulo" tratado como UTC, para
// comparar com quandoMs(data, hora) sem depender do fuso do servidor.
function agora() {
    const s = new Date().toLocaleString('sv-SE', { timeZone: config.fuso }); // 'YYYY-MM-DD HH:mm:ss'
    return { data: s.slice(0, 10), hora: s.slice(11, 16), ms: Date.parse(s.replace(' ', 'T') + 'Z') };
}

function quandoMs(data, hora) {
    return Date.parse(`${data}T${hhmm(hora)}:00Z`);
}

function dataValida(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
    const d = new Date(s + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const horaValida = s => /^\d{2}:\d{2}$/.test(s || '');

// 0 = domingo ... 6 = sábado
function diaDaSemana(data) {
    return new Date(data + 'T00:00:00Z').getUTCDay();
}

function somarDias(data, n) {
    const d = new Date(data + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}

// A data/horário é um horário que a clínica oferece?
function slotOferecido(data, hora) {
    return config.diasAtendimento.includes(diaDaSemana(data)) && config.horarios.includes(hhmm(hora));
}

const eDuplicado = e => e && (e.code === 'ER_DUP_ENTRY' || e.errno === 1062);

const emailValido = s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s || '') && s.length <= 190;

// Envolve rota async para repassar erros ao handler central
const rota = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = {
    soDigitos, hhmm, agora, quandoMs, dataValida, horaValida, diaDaSemana,
    somarDias, slotOferecido, eDuplicado, emailValido, rota
};
