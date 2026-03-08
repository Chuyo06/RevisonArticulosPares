// --- CONSTANTES Y ESTADO ---
const DB_NAME = 'ActivityDashboardDB';
const STORE_ARTICLES = 'articles';
const STORE_SYNC = 'syncQueue'; // ¡NUEVO! Cola de sincronización
const DB_VERSION = 2; // Subimos la versión a 2 para que cree la nueva tabla

let currentRole = 'EDITOR'; // Puede ser 'AUTHOR', 'EDITOR' o 'REVIEWER'
let mockReviewerName = "Dr. Juan Pérez"; // Simulamos que entra este revisor

const reviewers = [
    { id: 1, name: "Dr. Juan Pérez" },
    { id: 2, name: "Dra. María González" },
    { id: 3, name: "Ing. Carlos Ruiz" }
];

let db = null;
let currentArticleId = null;

// --- DOM ---
const modal = document.getElementById('assignmentModal');
const select = document.getElementById('reviewerSelect');
const confirmBtn = document.getElementById('confirmBtn');
const tableBody = document.getElementById('articleTableBody');
const modalTitle = document.getElementById('modalArticleTitle');

const loginScreen = document.getElementById('loginScreen');
const appDashboard = document.getElementById('appDashboard');
const roleWelcomeMessage = document.getElementById('roleWelcomeMessage');
const btnLogout = document.getElementById('btnLogout');
const btnNewArticle = document.getElementById('btnNewArticle'); // El botón del autor que creaste

// --- 1. INICIALIZACIÓN DE INDEXEDDB ---
function initDB() {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (e) => {
        const database = e.target.result;
        
        // Tabla de Artículos
        if (!database.objectStoreNames.contains(STORE_ARTICLES)) {
            const store = database.createObjectStore(STORE_ARTICLES, { keyPath: 'id' });
            store.add({ id: 'A001', title: 'Impacto IA en Educación', status: 'Pendiente', reviewer: null });
            store.add({ id: 'A002', title: 'Energías Renovables', status: 'Pendiente', reviewer: null });
        }

        // ¡NUEVO! Tabla de Sincronización (SyncQueue)
        if (!database.objectStoreNames.contains(STORE_SYNC)) {
            // Usamos autoIncrement para generar IDs de tareas automáticos (1, 2, 3...)
            database.createObjectStore(STORE_SYNC, { keyPath: 'taskId', autoIncrement: true });
        }
    };

    request.onsuccess = (e) => {
        db = e.target.result;
        loadArticles();
        loadReviewers();
        
        // Al arrancar, intentamos sincronizar por si quedaron tareas pendientes
        attemptSync(); 
    };
}

// --- 2. RENDERIZADO (Se mantiene igual) ---
function loadArticles() {
    const transaction = db.transaction([STORE_ARTICLES], 'readonly');
    const request = transaction.objectStore(STORE_ARTICLES).getAll();
    request.onsuccess = () => renderTable(request.result);
}

function renderTable(articles) {
    tableBody.innerHTML = '';
    articles.forEach(article => {
        const isPending = article.status === 'Pendiente';
        const badgeClass = isPending ? 'badge-pendiente' : 'badge-revision';
        const row = document.createElement('tr');
        
        // Filtro visual para el Revisor: Si es revisor, solo ve los suyos
        if (currentRole === 'REVIEWER' && article.reviewer !== mockReviewerName) {
            return; // Salta este artículo, no es de él
        }

        let accionesHTML = '';

        // ¿Qué botones ve cada rol?
        if (currentRole === 'EDITOR') {
            accionesHTML = isPending 
                ? `<button class="btn-assign" onclick="openModal('${article.id}', '${article.title}')">Asignar</button>` 
                : '<span style="color:green; font-weight:bold;">✓ Asignado</span>';
        } else if (currentRole === 'REVIEWER') {
            accionesHTML = `<button class="btn-confirm" onclick="openReviewModal('${article.id}', '${article.title}')">Evaluar PDF</button>`;
        } else if (currentRole === 'AUTHOR') {
            accionesHTML = `<span style="color:#555;">Solo lectura</span>`;
        }

        row.innerHTML = `
            <td data-label="Título">${article.title}</td>
            <td data-label="Estado"><span class="badge ${badgeClass}">${article.status}</span></td>
            <td data-label="Revisor">${article.reviewer || '<em style="color:#555">Sin asignar</em>'}</td>
            <td data-label="Acciones">${accionesHTML}</td>
        `;
        tableBody.appendChild(row);
    });
}

function loadReviewers() {
    reviewers.forEach(r => {
        const option = document.createElement('option');
        option.value = r.name;
        option.textContent = r.name;
        select.appendChild(option);
    });
}

window.openModal = (id, title) => {
    currentArticleId = id;
    modalTitle.textContent = title;
    select.value = "";
    modal.showModal();
};

// --- 3. LÓGICA DE NEGOCIO OFFLINE-FIRST ---
confirmBtn.addEventListener('click', () => {
    const selectedReviewer = select.value;
    if (!selectedReviewer) {
        alert("⚠️ Por favor, selecciona un revisor.");
        return;
    }

    if (currentArticleId) {
        // ¡CAMBIO CLAVE! Abrimos transacción para AMBAS tablas al mismo tiempo
        const transaction = db.transaction([STORE_ARTICLES, STORE_SYNC], 'readwrite');
        const articleStore = transaction.objectStore(STORE_ARTICLES);
        const syncStore = transaction.objectStore(STORE_SYNC);

        const getRequest = articleStore.get(currentArticleId);

        getRequest.onsuccess = () => {
            const article = getRequest.result;
            if (article) {
                // 1. Modificar artículo local
                article.status = 'En Revisión';
                article.reviewer = selectedReviewer;
                articleStore.put(article);

                // 2. Registrar la acción en la cola de sincronización (SyncQueue)
                const syncTask = {
                    action: 'ASSIGN_REVIEWER',
                    payload: { articleId: currentArticleId, reviewerName: selectedReviewer },
                    timestamp: new Date().toISOString()
                };
                syncStore.add(syncTask);
            }
        };

        // Cuando la transacción completa (se guardó en ambas tablas)
        transaction.oncomplete = () => {
            modal.close();
            loadArticles();
            alert(`✅ Asignado localmente.\nEl sistema lo sincronizará en segundo plano.`);
            attemptSync(); // Disparar intento de sincronización inmediato
        };
    }
});

// --- 4. SYNC MANAGER (Motor de Sincronización) ---
async function attemptSync() {
    if (!navigator.onLine) {
        console.warn("🌐 Estás Offline. Las tareas se quedan en la cola local.");
        return;
    }

    const transaction = db.transaction([STORE_SYNC], 'readonly');
    const syncStore = transaction.objectStore(STORE_SYNC);
    const request = syncStore.getAll();

    request.onsuccess = async () => {
        const tasks = request.result;
        if (tasks.length === 0) return; // Nada que sincronizar

        console.log(`🚀 Intentando sincronizar ${tasks.length} tareas pendientes al servidor...`);

        // Usamos for...of para procesar una tarea a la vez (en orden)
        for (const task of tasks) {
            try {
                console.log(`Enviando al Backend -> Acción: ${task.action}`, task.payload);
                
                const response = await fetch('http://localhost:3000/api/sync', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        action: task.action,
                        payload: task.payload // Aquí va el articleId y reviewerName
                    })
                });

                if (response.ok) {
                    // 200 OK: Todo salió bien en MySQL
                    console.log(`✅ Tarea ${task.taskId} sincronizada con MySQL.`);
                    removeSyncTask(task.taskId); // Lo borramos de la cola local
                } else if (response.status === 409) {
                    // 409 Conflict: Lógica de Resolución de Conflictos (ADR 4)
                    const errorData = await response.json();
                    console.warn(`⚠️ Conflicto detectado:`, errorData);
                    alert(`⚠️ CONFLICTO EN SINCRONIZACIÓN\nEl artículo ${task.payload.articleId} ya fue modificado en el servidor.\nDatos actuales en BD: Asignado a ${errorData.serverData.reviewer_name}`);
                    
                    // Para este MVP, si hay conflicto, borramos la tarea local para no ciclar el error.
                    removeSyncTask(task.taskId);
                } else {
                    console.error(`❌ Error del servidor al sincronizar la tarea ${task.taskId}`);
                }
                
            } catch (error) {
                console.error("❌ Falló la red al intentar comunicarse con el servidor", error);
                // Si el fetch falla (ej. el servidor de Node está apagado), 
                // la tarea NO se borra de IndexedDB. Se intentará de nuevo más tarde.
            }
        }
    };
}

function removeSyncTask(taskId) {
    const transaction = db.transaction([STORE_SYNC], 'readwrite');
    transaction.objectStore(STORE_SYNC).delete(taskId);
    console.log(`✅ Tarea ${taskId} eliminada de la cola local.`);
}

// --- LÓGICA DE ROLES (Login Simulado) ---
function login(role) {
    currentRole = role;
    loginScreen.style.display = 'none';
    appDashboard.style.display = 'block';

    // Adaptar la interfaz según el rol
    if (role === 'AUTHOR') {
        roleWelcomeMessage.textContent = '👨‍🏫 Bienvenido, Autor. Aquí puedes subir y monitorear tus artículos.';
        btnNewArticle.style.display = 'inline-block'; // El autor sí puede subir
    } else if (role === 'EDITOR') {
        roleWelcomeMessage.textContent = '👩‍💻 Bienvenida, Editora. Gestione las asignaciones pendientes.';
        btnNewArticle.style.display = 'none'; // El editor no sube artículos
    } else if (role === 'REVIEWER') {
        roleWelcomeMessage.textContent = `🕵️‍♂️ Bienvenido, ${mockReviewerName}. Revise los artículos asignados a usted.`;
        btnNewArticle.style.display = 'none'; 
    }

    loadArticles(); // Recargamos la tabla para que aplique los filtros visuales
}

document.getElementById('btnRoleAuthor').addEventListener('click', () => login('AUTHOR'));
document.getElementById('btnRoleEditor').addEventListener('click', () => login('EDITOR'));
document.getElementById('btnRoleReviewer').addEventListener('click', () => login('REVIEWER'));

btnLogout.addEventListener('click', () => {
    currentRole = null;
    appDashboard.style.display = 'none';
    loginScreen.style.display = 'block';
});

// --- 5. LÓGICA DEL AUTOR (Subir Artículo) ---
const authorModal = document.getElementById('authorModal');
const formNewArticle = document.getElementById('formNewArticle');

// Abrir el modal cuando el autor hace clic en el botón
document.getElementById('btnNewArticle').addEventListener('click', () => {
    document.getElementById('newArticleTitle').value = ''; // Limpiar el campo
    authorModal.showModal();
});

// Procesar el formulario cuando se le da a "Guardar y Subir"
formNewArticle.addEventListener('submit', (e) => {
    e.preventDefault(); // Evitamos que la página se recargue
    const title = document.getElementById('newArticleTitle').value.trim();
    if (!title) return;

    // Generamos un ID temporal (ej. A842)
    const newId = 'A' + Math.floor(Math.random() * 1000).toString().padStart(3, '0');

    // Transacción doble: Guardamos el artículo y encolamos la tarea
    const transaction = db.transaction([STORE_ARTICLES, STORE_SYNC], 'readwrite');
    const articleStore = transaction.objectStore(STORE_ARTICLES);
    const syncStore = transaction.objectStore(STORE_SYNC);

    const newArticle = { id: newId, title: title, status: 'Pendiente', reviewer: null };

    // 1. Guardar localmente para que se vea en la tabla
    articleStore.add(newArticle);

    // 2. Encolar tarea de sincronización para que viaje a Node.js
    syncStore.add({
        action: 'CREATE_ARTICLE',
        payload: newArticle,
        timestamp: new Date().toISOString()
    });

    transaction.oncomplete = () => {
        authorModal.close();
        loadArticles(); // Recargamos la tabla visualmente
        alert(`✅ Artículo "${title}" guardado localmente.\nSe sincronizará en segundo plano.`);
        attemptSync(); // Disparamos la sincronización hacia el backend
    };
});

// --- 6. LÓGICA DEL REVISOR (Evaluar Artículo) ---
const reviewerModal = document.getElementById('reviewerModal');
const evaluateArticleTitle = document.getElementById('evaluateArticleTitle');
let articleToEvaluateId = null;

// Abrir modal desde la tabla
window.openReviewModal = (id, title) => {
    articleToEvaluateId = id;
    evaluateArticleTitle.textContent = title;
    reviewerModal.showModal();
};

function processEvaluation(newStatus) {
    if (!articleToEvaluateId) return;

    // Transacción doble (Offline-First)
    const transaction = db.transaction([STORE_ARTICLES, STORE_SYNC], 'readwrite');
    const articleStore = transaction.objectStore(STORE_ARTICLES);
    const syncStore = transaction.objectStore(STORE_SYNC);

    // 1. Actualizar estado localmente
    const getReq = articleStore.get(articleToEvaluateId);
    getReq.onsuccess = () => {
        const article = getReq.result;
        if (article) {
            article.status = newStatus;
            articleStore.put(article);
            
            // 2. Encolar tarea de sincronización
            syncStore.add({
                action: 'EVALUATE_ARTICLE',
                payload: { articleId: articleToEvaluateId, newStatus: newStatus },
                timestamp: new Date().toISOString()
            });
        }
    };

    transaction.oncomplete = () => {
        reviewerModal.close();
        loadArticles(); // Actualiza la tabla visualmente
        alert(`✅ Artículo evaluado como "${newStatus}" localmente.\nSe sincronizará en segundo plano.`);
        attemptSync();
    };
}

// Conectar los botones de Aprobar y Rechazar
document.getElementById('btnApprove').addEventListener('click', () => processEvaluation('Aprobado'));
document.getElementById('btnReject').addEventListener('click', () => processEvaluation('Rechazado'));

// Escuchadores de eventos de Red del navegador
window.addEventListener('online', () => {
    console.log("🟢 Conexión recuperada. Procesando cola de sincronización...");
    attemptSync();
});

window.addEventListener('offline', () => {
    console.warn("🔴 Conexión perdida. Trabajando en modo Offline.");
});

document.addEventListener('DOMContentLoaded', initDB);