// Regras de agendamento da Zenith (equivalente ao config-site.js do AutoMargem).
// Altere aqui e reinicie o servidor.
module.exports = {
    fuso: 'America/Sao_Paulo',

    // Horários de consulta oferecidos (agenda única, 1 paciente por horário)
    horarios: ['08:00', '09:00', '10:00', '11:00', '14:00', '15:00', '16:00', '17:00'],

    // Dias da semana com atendimento: 0 = domingo ... 6 = sábado
    diasAtendimento: [1, 2, 3, 4, 5],

    // Cancelar/remarcar só com esta antecedência mínima (em horas)
    antecedenciaHoras: 2,

    // Quantos dias à frente o paciente pode agendar
    diasAFrente: 60,

    jwtExpira: '7d'
};
