// --- CONSTANTES Y ESTADO ---
const DB_NAME = 'ActivityDashboardDB';
const STORE_ARTICLES = 'articles';
const STORE_SYNC = 'syncQueue'; // ¡NUEVO! Cola de sincronización
const DB_VERSION = 2; // Subimos la versión a 2 para que cree la nueva tabla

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
        row.innerHTML = `
            <td data-label="Título">${article.title}</td>
            <td data-label="Estado"><span class="badge ${badgeClass}">${article.status}</span></td>
            <td data-label="Revisor">${article.reviewer || '<em style="color:#999">Sin asignar</em>'}</td>
            <td data-label="Acciones">
                ${isPending 
                    ? `<button class="btn-assign" onclick="openModal('${article.id}', '${article.title}')">Asignar</button>` 
                    : '<span style="color:green; font-weight:bold;">✓ Listo</span>'}
            </td>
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

// Escuchadores de eventos de Red del navegador
window.addEventListener('online', () => {
    console.log("🟢 Conexión recuperada. Procesando cola de sincronización...");
    attemptSync();
});

window.addEventListener('offline', () => {
    console.warn("🔴 Conexión perdida. Trabajando en modo Offline.");
});

document.addEventListener('DOMContentLoaded', initDB);