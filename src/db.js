require('dotenv').config();
const mysql = require('mysql2/promise');

// dateStrings: DATE/TIME/DATETIME voltam como texto ('2026-11-04', '09:00:00'),
// igual ao banco do AutoMargem, sem conversão de fuso pelo driver.
const pool = mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || 'zenith_clinica',
    charset: 'utf8mb4',
    dateStrings: true,
    decimalNumbers: true,       // DECIMAL vira número (preço/valor)
    waitForConnections: true,
    connectionLimit: 10,
    namedPlaceholders: false
});

module.exports = pool;
