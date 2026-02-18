// --- CONFIGURACIÓN ---
const DB_NAME = 'ActivityDashboardDB';
const STORE_NAME = 'articles';
const DB_VERSION = 1;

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

// --- INICIALIZACIÓN ---
function initDB() {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (e) => {
        const database = e.target.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
            const store = database.createObjectStore(STORE_NAME, { keyPath: 'id' });
            store.add({ id: 'A001', title: 'Impacto IA en Educación', status: 'Pendiente', reviewer: null });
            store.add({ id: 'A002', title: 'Energías Renovables', status: 'Pendiente', reviewer: null });
            store.add({ id: 'A003', title: 'Arquitectura Software', status: 'En Revisión', reviewer: 'Dr. Juan Pérez' });
        }
    };

    request.onsuccess = (e) => {
        db = e.target.result;
        loadArticles();
        loadReviewers();
    };
}

// --- RENDERIZADO (Con corrección para Responsive) ---
function loadArticles() {
    const transaction = db.transaction([STORE_NAME], 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.getAll();

    request.onsuccess = () => renderTable(request.result);
}

function renderTable(articles) {
    tableBody.innerHTML = '';
    
    articles.forEach(article => {
        const isPending = article.status === 'Pendiente';
        const badgeClass = isPending ? 'badge-pendiente' : 'badge-revision';
        
        const row = document.createElement('tr');
        
        // CORRECCIÓN RESPONSIVA: Agregamos 'data-label' a cada td
        // Esto permite que el CSS muestre el título de la columna en móviles
        row.innerHTML = `
            <td data-label="Título">${article.title}</td>
            <td data-label="Estado">
                <span class="badge ${badgeClass}">${article.status}</span>
            </td>
            <td data-label="Revisor">
                ${article.reviewer || '<em style="color:#999">Sin asignar</em>'}
            </td>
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

// --- MODAL ---
window.openModal = (id, title) => {
    currentArticleId = id;
    modalTitle.textContent = title;
    select.value = "";
    modal.showModal();
};

// --- LÓGICA DE NEGOCIO ---
confirmBtn.addEventListener('click', () => {
    const selectedReviewer = select.value;

    if (!selectedReviewer) {
        alert("⚠️ Por favor, selecciona un revisor.");
        return;
    }

    if (currentArticleId) {
        const transaction = db.transaction([STORE_NAME], 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        const getRequest = store.get(currentArticleId);

        getRequest.onsuccess = () => {
            const article = getRequest.result;
            if (article) {
                article.status = 'En Revisión';
                article.reviewer = selectedReviewer;
                const putRequest = store.put(article);

                putRequest.onsuccess = () => {
                    modal.close();
                    loadArticles();
                    alert(`✅ Asignado a: ${selectedReviewer}`);
                };
            }
        };
    }
});

document.addEventListener('DOMContentLoaded', initDB);