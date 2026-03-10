const express = require('express');
const cors = require('cors');
const helmet = require('helmet'); // [NUEVO]
const db = require('./database');

const app = express();

// --- SEGURIDAD: BEST PRACTICES ---
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            "default-src": ["'self'"],
            "script-src": ["'self'", "'unsafe-inline'"],
            "style-src": ["'self'", "'unsafe-inline'"],
            "img-src": ["'self'", "data:"],
            "connect-src": ["'self'", "http://10.21.35.73:3000", "http://10.21.35.73:5501"],
            "frame-src": ["'self'", "data:"], // [NUEVO] Para que el visor de PDF no sea bloqueado
            "object-src": ["'none'"], // [NUEVO] Mejora la puntuación de XSS
            "upgrade-insecure-requests": null // [NUEVO] Evita que intente forzar HTTPS en local
        }
    },
    crossOriginOpenerPolicy: { policy: "same-origin" },
    crossOriginEmbedderPolicy: false
}));
// HSTS y Clickjacking
app.use((req, res, next) => {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
});

app.use(cors());
app.use(express.json({ limit: '10mb' }));

app.post('/api/sync', async (req, res) => {
    const { action, payload } = req.body;

    try {
        // --- FLUJO DEL AUTOR: CREAR O ACTUALIZAR ARTÍCULO ---
    // --- FLUJO DEL AUTOR: CREAR O ACTUALIZAR ARTÍCULO ---
if (action === 'CREATE_ARTICLE') {
    try {
        await db.execute(
            `INSERT INTO articles (id, title, status, version, autor_id, pdf_data, devoluciones) 
             VALUES (?, ?, ?, 1, ?, ?, ?) 
             ON DUPLICATE KEY UPDATE 
             status = VALUES(status), 
             pdf_data = VALUES(pdf_data), 
             devoluciones = VALUES(devoluciones),
             version = version + 1`,
            [payload.id, payload.title, payload.status, payload.autor_id, payload.pdf_data, payload.devoluciones || 0]
        );

        // Registro detallado en Historial
        const msgAccion = payload.devoluciones > 0 
            ? `Re-envío de versión (Corrección #${payload.devoluciones})` 
            : 'Creación inicial del artículo';

        await db.execute(
            'INSERT INTO article_history (article_id, actor_nombre, accion, estado_resultado) VALUES (?, ?, ?, ?)',
            [payload.id, 'Autor', msgAccion, payload.status]
        );

        console.log(`✅ Artículo ${payload.id} procesado con éxito.`);
        return res.status(200).json({ message: 'Sincronizado y registrado en historial' });
    } catch (error) {
        console.error('❌ Error BD:', error);
        return res.status(500).json({ error: error.message });
    }
}

        else if (action === 'ASSIGN_REVIEWER') {
            await db.execute('UPDATE articles SET status = "En Revisión" WHERE id = ?', [payload.articleId]);
            
            // Hacemos un bucle para insertar a cada revisor seleccionado
            for (const reviewerName of payload.reviewerNames) {
                await db.execute(
                    'INSERT INTO evaluations (article_id, reviewer_id) VALUES (?, (SELECT id FROM users WHERE nombre = ?))', 
                    [payload.articleId, reviewerName]
                );
            }

            // Unimos los nombres con comas para el historial (Ej: "Juan, Maria")
            const nombresUnidos = payload.reviewerNames.join(', ');
            
            // Registro en Historial
            await db.execute(
                'INSERT INTO article_history (article_id, actor_nombre, accion, estado_resultado) VALUES (?, ?, ?, ?)',
                [payload.articleId, 'Editor', `Asignado a: ${nombresUnidos}`, 'En Revisión']
            );
        }

        else if (action === 'EVALUATE_ARTICLE') {
            await db.execute('UPDATE articles SET status = ?, version = version + 1 WHERE id = ?', [payload.newStatus, payload.articleId]);
            await db.execute('UPDATE evaluations SET comentarios = ? WHERE article_id = ?', [payload.comentarios, payload.articleId]);
            // Registro en Historial
            await db.execute(
                'INSERT INTO article_history (article_id, actor_nombre, accion, estado_resultado, observaciones) VALUES (?, ?, ?, ?, ?)',
                [payload.articleId, 'Revisor', 'Evaluación completada', payload.newStatus, payload.comentarios]
            );
        }

        return res.status(200).json({ message: 'Sincronizado y registrado en historial' });
    } catch (error) {
        console.error('❌ Error:', error);
        return res.status(500).json({ error: error.message });
    }
});

// --- NUEVA RUTA PARA DESCARGAR ARTÍCULOS (SYNC DOWN) ---
// --- NUEVA RUTA PARA DESCARGAR ARTÍCULOS (SYNC DOWN) ---
app.get('/api/articles', async (req, res) => {
    try {
        // 1. Traemos todos los artículos principales
        const [articles] = await db.execute('SELECT * FROM articles');
        
        // 2. Para cada artículo, buscamos quiénes son sus revisores asignados
        for (let article of articles) {
            const [evals] = await db.execute(`
                SELECT u.nombre 
                FROM evaluations e 
                JOIN users u ON e.reviewer_id = u.id 
                WHERE e.article_id = ?
            `, [article.id]);
            
            // 3. Le inyectamos el arreglo de nombres que tu frontend (app.js) espera leer
            article.reviewers = evals.map(e => e.nombre);
        }

        res.json(articles);
    } catch (error) {
        console.error('❌ Error al enviar artículos:', error);
        res.status(500).json({ error: error.message });
    }
});

// NUEVA RUTA PARA CONSULTAR EL HISTORIAL
app.get('/api/history/:id', async (req, res) => {
    try {
        const [rows] = await db.execute('SELECT * FROM article_history WHERE article_id = ? ORDER BY fecha DESC', [req.params.id]);
        res.json(rows);
    } catch (error) {
        res.status(500).send(error.message);
    }
}); 

const PORT = 3000;
app.listen(PORT, () => {
    console.log(`🚀 Servidor Backend corriendo en http://localhost:${PORT}`);
}); 