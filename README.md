# Zenith — sistema para clínica neurológica

Site institucional com agendamento de consultas, área do paciente e painel administrativo, com API em Node.js e banco de dados MySQL.

## Funcionalidades

- Site com páginas sobre a clínica, especialidades, médicos e contato
- Cadastro e login de pacientes, com opção de entrar com Google
- Recuperação de senha por e-mail
- Agendamento online, cancelamento e remarcação
- Painel administrativo com agenda, preços, pacientes, mensagens de contato e financeiro
- Senhas armazenadas com bcrypt, sessões com JWT e limite de tentativas de login

## Tecnologias

HTML, CSS, JavaScript, Node.js, Express e MySQL.

## Como rodar localmente

Requisitos: Node.js 18 ou superior e MySQL 8.

1. Instale as dependências:

```
npm install
```

2. Importe `database/zenith-mysql.sql` no MySQL. Para ter preços de exemplo, importe também `database/seed-exemplo.sql`.

3. Crie um arquivo `.env` na raiz (não envie esse arquivo ao Git):

```
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=seu_usuario
DB_PASSWORD=sua_senha
DB_NAME=zenith_clinica
JWT_SECRET=um_texto_aleatorio_com_16_ou_mais_caracteres

# Opcionais: recuperação de senha e login com Google
EMAIL_USER=
EMAIL_APP_PASSWORD=
GOOGLE_CLIENT_ID=
SITE_URL=http://localhost:3000
```

4. Crie o administrador e inicie o servidor:

```
npm run criar-admin -- admin@exemplo.com "uma-senha-com-8-ou-mais"
npm start
```

Abra http://localhost:3000.
