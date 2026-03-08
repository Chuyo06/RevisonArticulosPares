const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');

const app = express();
app.use(cors());
app.use(express.json());

// ¡ATENCIÓN! Ajusta tus credenciales de MySQL aquí
const dbConfig = {
    host: 'localhost',
    user: 'root',      
    password: '@Polloloko06',      
    database: 'article_manager'
};

app.post('/api/sync', async (req, res) => {
    const { action, payload } = req.body;

    if (action === 'CREATE_ARTICLE') {
        try {
            const connection = await mysql.createConnection(dbConfig);
            
            // Insertamos el nuevo artículo en MySQL con versión 1
            await connection.execute(
                'INSERT INTO articles (id, title, status, version) VALUES (?, ?, ?, 1)',
                [payload.id, payload.title, payload.status]
            );
            
            await connection.end();
            console.log(`✅ Sincronizado: Nuevo artículo creado -> [${payload.id}] ${payload.title}`);
            return res.status(200).json({ message: 'Artículo creado exitosamente' });
            
        } catch (error) {
            console.error('❌ Error insertando artículo en BD:', error);
            return res.status(500).json({ error: 'Error interno del servidor' });
        }
    }

   else if (action === 'ASSIGN_REVIEWER') {
        // Asumimos version 1 por defecto para el MVP
        const { articleId, reviewerName, clientVersion = 1 } = payload; 
        
        try {
            const connection = await mysql.createConnection(dbConfig);
            
            // 1. Obtener la versión actual en la base de datos central
            const [rows] = await connection.execute(
                'SELECT version, reviewer_name FROM articles WHERE id = ?', 
                [articleId]
            );
            
            if (rows.length === 0) {
                await connection.end();
                return res.status(404).json({ error: 'Artículo no encontrado' });
            }

            const serverVersion = rows[0].version;

            // 2. Lógica de Resolución de Conflictos (ADR 4)
            if (clientVersion < serverVersion) {
                await connection.end();
                console.log(`⚠️ Conflicto detectado en artículo ${articleId}. Versión servidor: ${serverVersion}`);
                return res.status(409).json({ 
                    error: 'Conflicto de versiones. El artículo fue modificado por otro usuario.',
                    serverData: rows[0] 
                });
            }

            // 3. Sincronización exitosa: Actualizar datos y subir versión
            const newVersion = serverVersion + 1;
            await connection.execute(
                'UPDATE articles SET status = ?, reviewer_name = ?, version = ? WHERE id = ?',
                ['En Revisión', reviewerName, newVersion, articleId]
            );
            
            await connection.end();
            console.log(`✅ Sincronizado: Artículo ${articleId} asignado a ${reviewerName} (v${newVersion})`);
            return res.status(200).json({ message: 'Sincronización exitosa' });
            
        } catch (error) {
            console.error('❌ Error en BD:', error);
            return res.status(500).json({ error: 'Error interno del servidor' });
        }
    } 
    // --- FLUJO DEL REVISOR: EVALUAR ARTÍCULO ---
    else if (action === 'EVALUATE_ARTICLE') {
        const { articleId, newStatus } = payload;
        
        try {
            const connection = await mysql.createConnection(dbConfig);
            
            // Actualizamos el estado y subimos la versión para evitar conflictos
            await connection.execute(
                'UPDATE articles SET status = ?, version = version + 1 WHERE id = ?',
                [newStatus, articleId]
            );
            
            await connection.end();
            console.log(`✅ Sincronizado: Artículo ${articleId} evaluado como [${newStatus}]`);
            return res.status(200).json({ message: 'Evaluación guardada exitosamente' });
            
        } catch (error) {
            console.error('❌ Error actualizando evaluación en BD:', error);
            return res.status(500).json({ error: 'Error interno del servidor' });
        }
    }
    else {
        return res.status(400).json({ error: 'Acción no reconocida' });
    }
});

const PORT = 3000;
app.listen(PORT, () => {
    console.log(`🚀 Servidor Backend corriendo en http://localhost:${PORT}`);
});