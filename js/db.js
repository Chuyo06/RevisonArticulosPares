// --- CONSTANTES Y ESTADO ---
export const DB_NAME = 'ActivityDashboardDB';
export const STORE_ARTICLES = 'articles';
export const STORE_SYNC = 'syncQueue';
export const STORE_USERS = 'users';
export const STORE_EVALUATIONS = 'evaluations';
export const DB_VERSION = 4;

export let db = null;

// --- INICIALIZACIÓN DE INDEXEDDB ---
export function initDB(onSuccessCallback) {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (e) => {
        const database = e.target.result;
        
        if (!database.objectStoreNames.contains(STORE_USERS)) {
            const userStore = database.createObjectStore(STORE_USERS, { keyPath: 'id' });
            // Agregamos username y password a cada uno
            userStore.add({ id: 1, nombre: 'Autor Demo', rol: 'AUTHOR', username: 'autor', password: '123' });
            userStore.add({ id: 2, nombre: 'Editora Demo', rol: 'EDITOR', username: 'editor', password: '123' });
            userStore.add({ id: 3, nombre: 'Dr. Juan Pérez', rol: 'REVIEWER', username: 'juan', password: '123' });
            userStore.add({ id: 4, nombre: 'Dra. María González', rol: 'REVIEWER', username: 'maria', password: '123' });
            userStore.add({ id: 5, nombre: 'Ing. Carlos Ruiz', rol: 'REVIEWER', username: 'carlos', password: '123' });
        }
        if (!database.objectStoreNames.contains(STORE_ARTICLES)) {
            database.createObjectStore(STORE_ARTICLES, { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains(STORE_EVALUATIONS)) {
            database.createObjectStore(STORE_EVALUATIONS, { keyPath: 'id', autoIncrement: true });
        }
        if (!database.objectStoreNames.contains(STORE_SYNC)) {
            database.createObjectStore(STORE_SYNC, { keyPath: 'taskId', autoIncrement: true });
        }
    };

    request.onsuccess = (e) => {
        db = e.target.result;
        if (onSuccessCallback) onSuccessCallback();
    };
}

// --- SYNC MANAGER ---
export async function attemptSync() {
    if (!navigator.onLine) {
        console.warn("🌐 Offline. Tareas en cola local.");
        return;
    }

    const transaction = db.transaction([STORE_SYNC], 'readonly');
    const syncStore = transaction.objectStore(STORE_SYNC);
    const request = syncStore.getAll();

    request.onsuccess = async () => {
        const tasks = request.result;
        if (tasks.length === 0) return;

        for (const task of tasks) {
            try {
                const response = await fetch('http://10.21.35.73:3000/api/sync', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: task.action, payload: task.payload })
                });

                if (response.ok || response.status === 409) {
                    removeSyncTask(task.taskId);
                }
            } catch (error) {
                console.error("❌ Falló la red", error);
            }
        }
    };
}

function removeSyncTask(taskId) {
    const transaction = db.transaction([STORE_SYNC], 'readwrite');
    transaction.objectStore(STORE_SYNC).delete(taskId);
}

// --- SYNC DOWN (Descargar datos del Servidor a IndexedDB) ---
export async function syncDownArticles(onCompleteCallback) {
    if (!navigator.onLine) return; // Si no hay internet, no puede descargar

    try {
        // Pedimos los artículos frescos a tu servidor MySQL (¡Con tu IP!)
        const response = await fetch('http://10.21.35.73:3000/api/articles');
        if (!response.ok) throw new Error('Error al conectar con el servidor');
        
        const articlesFromServer = await response.json();

        // Abrimos la base de datos local para guardar lo que llegó
        const transaction = db.transaction([STORE_ARTICLES], 'readwrite');
        const store = transaction.objectStore(STORE_ARTICLES);

        // Guardamos o actualizamos cada artículo en la memoria del celular
        articlesFromServer.forEach(article => {
            store.put(article); 
        });

        transaction.oncomplete = () => {
            console.log("⬇️ Base de datos local actualizada con el servidor.");
            if (onCompleteCallback) onCompleteCallback();
        };
    } catch (error) {
        console.error("❌ Fallo la sincronización de bajada:", error);
    }
}