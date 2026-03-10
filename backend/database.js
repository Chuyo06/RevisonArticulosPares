const mysql = require('mysql2/promise');

// Creamos un "Pool" de conexiones (Estándar de la industria)
const pool = mysql.createPool({
    host: 'localhost',
    user: 'root',      
    password: '@Polloloko06',      
    database: 'article_manager',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

module.exports = pool;