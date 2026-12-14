

CREATE DATABASE IF NOT EXISTS zenith_clinica
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE zenith_clinica;

SET NAMES utf8mb4;


-- ---------------------------------------------------------------------
-- 1) usuarios  (substitui o auth.users do Supabase)
--    papel = 'admin' entra no painel; 'paciente' usa a área do paciente.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS usuarios (
    id           CHAR(36)     NOT NULL DEFAULT (UUID()),
    email        VARCHAR(190) NOT NULL,
    senha_hash   VARCHAR(100) NOT NULL,                       -- bcrypt, nunca a senha
    papel        ENUM('paciente', 'admin') NOT NULL DEFAULT 'paciente',
    criado_em    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ultimo_login DATETIME     NULL,
    PRIMARY KEY (id),
    UNIQUE KEY usuarios_email_uk (email),
    CONSTRAINT usuarios_email_ck CHECK (email LIKE '%_@_%._%')
) ENGINE = InnoDB;


-- ---------------------------------------------------------------------
-- 2) pacientes  (= clientes do AutoMargem; perfil: nome e WhatsApp)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pacientes (
    user_id   CHAR(36)     NOT NULL,
    nome      VARCHAR(120) NOT NULL,
    whatsapp  VARCHAR(13)  NOT NULL,                          -- só dígitos, com DDD
    criado_em DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id),
    KEY pacientes_whatsapp_idx (whatsapp),
    CONSTRAINT pacientes_user_fk FOREIGN KEY (user_id)
        REFERENCES usuarios (id) ON DELETE CASCADE,
    CONSTRAINT pacientes_nome_ck     CHECK (CHAR_LENGTH(TRIM(nome)) BETWEEN 1 AND 120),
    CONSTRAINT pacientes_whatsapp_ck CHECK (CHAR_LENGTH(whatsapp) BETWEEN 10 AND 13)
) ENGINE = InnoDB;


-- ---------------------------------------------------------------------
-- 3) servicos_precos  (consultas e procedimentos; 1 preço por serviço)
--    preco NULL = serviço ainda sem preço (não aparece para o paciente).
--    O nome é o valor gravado em agendamentos.procedimento.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS servicos_precos (
    nome          VARCHAR(120)  NOT NULL,
    preco         DECIMAL(10,2) NULL,
    descricao     VARCHAR(400)  NULL,
    disponivel    TINYINT(1)    NOT NULL DEFAULT 1,
    atualizado_em DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP
                                ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (nome),
    CONSTRAINT servicos_nome_ck  CHECK (CHAR_LENGTH(TRIM(nome)) BETWEEN 1 AND 120),
    CONSTRAINT servicos_preco_ck CHECK (preco IS NULL OR preco >= 0)
) ENGINE = InnoDB;


-- ---------------------------------------------------------------------
-- 4) agendamentos
--    status: confirmado | cancelado | compareceu | faltou   (igual ao AutoMargem)
--    valor : preço congelado no momento da criação (mudar o preço depois
--            NÃO altera agendamentos existentes).
--    pago / data_pagamento / forma_pagamento: separa "receita agendada"
--            de "pagamento recebido".
--
--    Regra "1 agendamento confirmado por dia + horário" (agenda única):
--    o MySQL não tem índice único parcial, então usamos duas colunas
--    geradas que só têm valor quando status = 'confirmado'. Valores NULL
--    não colidem no UNIQUE, logo cancelados/atendidos liberam o horário.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS agendamentos (
    id              CHAR(36)      NOT NULL DEFAULT (UUID()),
    nome            VARCHAR(120)  NOT NULL,
    whatsapp        VARCHAR(30)   NOT NULL,
    procedimento    VARCHAR(120)  NOT NULL,
    data            DATE          NOT NULL,
    horario         TIME          NOT NULL,
    status          ENUM('confirmado', 'cancelado', 'compareceu', 'faltou')
                                  NOT NULL DEFAULT 'confirmado',
    valor           DECIMAL(10,2) NULL,
    user_id         CHAR(36)      NULL,                       -- paciente logado que agendou
    pago            TINYINT(1)    NOT NULL DEFAULT 0,
    data_pagamento  DATETIME      NULL,
    forma_pagamento ENUM('pix', 'dinheiro', 'cartao_credito', 'cartao_debito',
                         'transferencia', 'convenio', 'outro') NULL,
    observacoes     VARCHAR(500)  NULL,
    criado_em       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    atualizado_em   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP
                                  ON UPDATE CURRENT_TIMESTAMP,

    slot_data       DATE GENERATED ALWAYS AS (IF(status = 'confirmado', data,    NULL)) STORED,
    slot_horario    TIME GENERATED ALWAYS AS (IF(status = 'confirmado', horario, NULL)) STORED,

    PRIMARY KEY (id),
    UNIQUE KEY agendamentos_slot_confirmado_uk (slot_data, slot_horario),
    KEY agendamentos_user_idx       (user_id, data),
    KEY agendamentos_data_idx       (data, horario),
    KEY agendamentos_pago_data_idx  (pago, data),
    KEY agendamentos_whatsapp_idx   (whatsapp),
    CONSTRAINT agendamentos_user_fk FOREIGN KEY (user_id)
        REFERENCES usuarios (id) ON DELETE SET NULL,
    CONSTRAINT agendamentos_nome_ck  CHECK (CHAR_LENGTH(TRIM(nome)) BETWEEN 1 AND 120),
    CONSTRAINT agendamentos_proc_ck  CHECK (CHAR_LENGTH(TRIM(procedimento)) BETWEEN 1 AND 120),
    CONSTRAINT agendamentos_valor_ck CHECK (valor IS NULL OR valor >= 0)
) ENGINE = InnoDB;


-- ---------------------------------------------------------------------
-- 5) despesas  (financeiro do painel)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS despesas (
    id        CHAR(36)      NOT NULL DEFAULT (UUID()),
    user_id   CHAR(36)      NOT NULL,                         -- admin que lançou
    descricao VARCHAR(160)  NOT NULL,
    categoria VARCHAR(60)   NULL,
    valor     DECIMAL(10,2) NOT NULL,
    data      DATE          NOT NULL,
    criado_em DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY despesas_data_idx (data),
    CONSTRAINT despesas_user_fk FOREIGN KEY (user_id)
        REFERENCES usuarios (id) ON DELETE CASCADE,
    CONSTRAINT despesas_valor_ck CHECK (valor >= 0),
    CONSTRAINT despesas_desc_ck  CHECK (CHAR_LENGTH(TRIM(descricao)) >= 1)
) ENGINE = InnoDB;


-- ---------------------------------------------------------------------
-- 6) contatos  (formulário "Solicite um contato" da página de contato)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contatos (
    id           CHAR(36)     NOT NULL DEFAULT (UUID()),
    nome         VARCHAR(120) NOT NULL,
    telefone     VARCHAR(13)  NOT NULL,
    email        VARCHAR(190) NULL,
    motivo       ENUM('agendamento', 'atendimento', 'geral') NULL,
    consentimento TINYINT(1)  NOT NULL DEFAULT 0,             -- LGPD: autorizou o uso dos dados
    atendido     TINYINT(1)   NOT NULL DEFAULT 0,
    criado_em    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY contatos_atendido_idx (atendido, criado_em),
    CONSTRAINT contatos_consent_ck CHECK (consentimento = 1)
) ENGINE = InnoDB;


-- ---------------------------------------------------------------------
-- 7) recuperacao_senhas  (links de "esqueci minha senha"; guarda só o hash)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS recuperacao_senhas (
    id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id      CHAR(36)     NOT NULL,
    token_hash   CHAR(64)     NOT NULL,
    expira_em    DATETIME     NOT NULL,
    utilizado    TINYINT(1)   NOT NULL DEFAULT 0,
    PRIMARY KEY (id),
    UNIQUE KEY recuperacao_token_uk (token_hash),
    KEY recuperacao_user_idx (user_id),
    CONSTRAINT recuperacao_user_fk FOREIGN KEY (user_id) REFERENCES usuarios (id) ON DELETE CASCADE
) ENGINE = InnoDB;


-- =====================================================================
-- GATILHOS
-- (o cliente mysql precisa do DELIMITER; no Workbench/phpMyAdmin rode o
--  arquivo inteiro normalmente)
-- =====================================================================
DELIMITER $$

-- pacientes: whatsapp só dígitos, nome sem espaços nas pontas
DROP TRIGGER IF EXISTS pacientes_bi $$
CREATE TRIGGER pacientes_bi BEFORE INSERT ON pacientes
FOR EACH ROW
BEGIN
    SET NEW.nome     = TRIM(NEW.nome);
    SET NEW.whatsapp = REGEXP_REPLACE(NEW.whatsapp, '[^0-9]', '');
END $$

DROP TRIGGER IF EXISTS pacientes_bu $$
CREATE TRIGGER pacientes_bu BEFORE UPDATE ON pacientes
FOR EACH ROW
BEGIN
    SET NEW.nome     = TRIM(NEW.nome);
    SET NEW.whatsapp = REGEXP_REPLACE(NEW.whatsapp, '[^0-9]', '');
END $$


-- agendamentos (INSERT):
--   * normaliza texto/WhatsApp
--   * valor_na_criacao: se vier sem valor, congela o preço vigente do serviço
--   * pagamento coerente: pago = 1 grava data/hora; pago = 0 limpa os campos
DROP TRIGGER IF EXISTS agendamentos_bi $$
CREATE TRIGGER agendamentos_bi BEFORE INSERT ON agendamentos
FOR EACH ROW
BEGIN
    SET NEW.nome         = TRIM(NEW.nome);
    SET NEW.procedimento = TRIM(NEW.procedimento);
    SET NEW.whatsapp     = REGEXP_REPLACE(NEW.whatsapp, '[^0-9]', '');

    IF NEW.valor IS NULL THEN
        SET NEW.valor = (
            SELECT p.preco FROM servicos_precos p
             WHERE p.nome = NEW.procedimento AND p.disponivel = 1
             LIMIT 1
        );
    END IF;

    IF NEW.pago = 1 THEN
        IF NEW.data_pagamento IS NULL THEN
            SET NEW.data_pagamento = NOW();
        END IF;
    ELSE
        SET NEW.data_pagamento  = NULL;
        SET NEW.forma_pagamento = NULL;
    END IF;
END $$


-- agendamentos (UPDATE):
--   * preencher_valor_servico: só preenche valor se ainda estiver vazio
--     (nunca sobrescreve um valor já gravado)
--   * pagamento coerente
DROP TRIGGER IF EXISTS agendamentos_bu $$
CREATE TRIGGER agendamentos_bu BEFORE UPDATE ON agendamentos
FOR EACH ROW
BEGIN
    SET NEW.nome         = TRIM(NEW.nome);
    SET NEW.procedimento = TRIM(NEW.procedimento);
    SET NEW.whatsapp     = REGEXP_REPLACE(NEW.whatsapp, '[^0-9]', '');

    IF NEW.valor IS NULL AND NEW.status IN ('confirmado', 'compareceu') THEN
        SET NEW.valor = (
            SELECT p.preco FROM servicos_precos p
             WHERE p.nome = NEW.procedimento AND p.disponivel = 1
             LIMIT 1
        );
    END IF;

    IF NEW.pago = 1 THEN
        IF NEW.data_pagamento IS NULL THEN
            SET NEW.data_pagamento = NOW();
        END IF;
    ELSE
        SET NEW.data_pagamento  = NULL;
        SET NEW.forma_pagamento = NULL;
    END IF;
END $$

DELIMITER ;


-- =====================================================================
-- VIEWS (conferência e dashboard)
-- Faturamento = agendamentos com valor, exceto cancelado e faltou
-- (mesma regra do painel do AutoMargem).
-- =====================================================================
CREATE OR REPLACE VIEW vw_faturamento_mensal AS
SELECT DATE_FORMAT(a.data, '%Y-%m')                                  AS mes,
       COUNT(*)                                                      AS atendimentos,
       COALESCE(SUM(a.valor), 0)                                     AS receita_agendada,
       COALESCE(SUM(CASE WHEN a.pago = 1 THEN a.valor END), 0)       AS receita_recebida
  FROM agendamentos a
 WHERE a.valor IS NOT NULL
   AND a.status NOT IN ('cancelado', 'faltou')
 GROUP BY DATE_FORMAT(a.data, '%Y-%m');

CREATE OR REPLACE VIEW vw_pacientes_resumo AS
SELECT a.whatsapp,
       SUBSTRING_INDEX(GROUP_CONCAT(a.nome ORDER BY a.data DESC, a.horario DESC SEPARATOR '|'), '|', 1) AS nome,
       COUNT(*)                                                         AS total_agendamentos,
       SUM(a.status = 'compareceu')                                     AS comparecimentos,
       SUM(a.status = 'cancelado')                                      AS cancelamentos,
       SUM(a.status = 'faltou')                                         AS faltas,
       MAX(a.data)                                                      AS ultima_data,
       COALESCE(SUM(CASE WHEN a.status NOT IN ('cancelado','faltou') THEN a.valor END), 0) AS total_valor
  FROM agendamentos a
 GROUP BY a.whatsapp;


-- =====================================================================
-- DADOS INICIAIS
-- Serviços entram SEM preço (como no AutoMargem): defina os valores no
-- painel (aba Preços) ou rode database/seed-exemplo.sql para testar.
-- O usuário administrador é criado por:  cd server && npm run criar-admin
-- =====================================================================
INSERT IGNORE INTO servicos_precos (nome, preco, descricao, disponivel) VALUES
 ('Neurologia clínica',  NULL, 'Avaliação e acompanhamento das condições que afetam o sistema nervoso.', 1),
 ('Memória e cognição',  NULL, 'Investigação cuidadosa de alterações de memória, atenção e outras funções cognitivas.', 1),
 ('Cefaleia e dor',      NULL, 'Avaliação das dores de cabeça e construção de um plano de cuidado individual.', 1),
 ('Retorno',             NULL, 'Consulta de retorno para acompanhar a evolução e os resultados de exames.', 1);
