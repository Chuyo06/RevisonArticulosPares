import { db, initDB, attemptSync, STORE_ARTICLES, STORE_USERS, STORE_SYNC, STORE_EVALUATIONS, syncDownArticles } from './db.js';
let currentUser = null;
let currentArticleId = null;

// --- DOM ---
const modal = document.getElementById('assignmentModal');
const confirmBtn = document.getElementById('confirmBtn');
const tableBody = document.getElementById('articleTableBody');
const modalTitle = document.getElementById('modalArticleTitle');

const loginScreen = document.getElementById('loginScreen');
const appDashboard = document.getElementById('appDashboard');
const roleWelcomeMessage = document.getElementById('roleWelcomeMessage');
const btnLogout = document.getElementById('btnLogout');
const btnNewArticle = document.getElementById('btnNewArticle');

const authorModal = document.getElementById('authorModal');
const formNewArticle = document.getElementById('formNewArticle');

const reviewerModal = document.getElementById('reviewerModal');
const evaluateArticleTitle = document.getElementById('evaluateArticleTitle');
const reviewerComments = document.getElementById('reviewerComments');
let articleToEvaluateId = null;

const notificationBell = document.getElementById('notificationBell');
const notificationBadge = document.getElementById('notificationBadge');

const editorAnalytics = document.getElementById('editorAnalytics');
const countTotal = document.getElementById('countTotal');
const countPending = document.getElementById('countPending');
const countReview = document.getElementById('countReview');
const countApproved = document.getElementById('countApproved');

// --- RENDERIZADO ---
function loadArticles() {
    const transaction = db.transaction([STORE_ARTICLES], 'readonly');
    transaction.objectStore(STORE_ARTICLES).getAll().onsuccess = (e) => renderTable(e.target.result);
}

function renderTable(articles) {
    if (!tableBody) return; // Validación de seguridad
    tableBody.innerHTML = '';
    if (!currentUser) return;

    // --- NUEVO: Contadores para Notificaciones y Estadísticas ---
    let notifCount = 0;
    let editorStats = { total: 0, pending: 0, review: 0, approved: 0 }; 

    articles.forEach(article => {
        // --- SUMAR A ESTADÍSTICAS DEL EDITOR ---
        editorStats.total++;
        if (article.status === 'Pendiente') editorStats.pending++;
        else if (article.status === 'En Revisión' || article.status === 'Devuelto con Observaciones') editorStats.review++;
        else if (article.status === 'Aprobado' || article.status === 'Rechazado') editorStats.approved++;

        const isPending = article.status === 'Pendiente';
        let badgeClass = 'badge-pendiente'; 

        if (article.status === 'En Revisión') badgeClass = 'badge-revision';
        else if (article.status === 'Aprobado') badgeClass = 'btn-success';
        else if (article.status === 'Rechazado') badgeClass = 'btn-danger';
        else if (article.status === 'Devuelto con Observaciones') {
            badgeClass = 'btn-warning';
            // Si el usuario es el autor de este artículo devuelto, sumamos 1
            if (currentUser.rol === 'AUTHOR' && article.autor_id === currentUser.id) {
                notifCount++;
            }
        }

        const row = document.createElement('tr');
        
        // --- Filtros de privacidad para múltiples revisores ---
        if (currentUser.rol === 'REVIEWER') {
            const assignedList = article.reviewers || [];
            if (article.reviewer) assignedList.push(article.reviewer); // Retrocompatibilidad
            if (!assignedList.includes(currentUser.nombre)) return; // Si no está en la lista, no lo ve
        }
        if (currentUser.rol === 'AUTHOR' && article.autor_id !== currentUser.id) return;

        // --- Formatear texto de revisores para la tabla ---
        let revisoresTexto = '<em style="color:#555">Sin asignar</em>';
        if (article.reviewers && article.reviewers.length > 0) {
            revisoresTexto = article.reviewers.join(', ');
        } else if (article.reviewer) {
            revisoresTexto = article.reviewer; // Retrocompatibilidad con artículos viejos
        }

        let accionesHTML = '';
        
        // --- LA LÓGICA DE LOS BOTONES ---
        if (currentUser.rol === 'EDITOR') {
            accionesHTML = isPending 
                ? `<button class="btn-assign" onclick="window.openModal('${article.id}', '${article.title}')">Asignar</button>` 
                : '<span style="color:green; font-weight:bold;">✓ Asignado</span>';
        } 
        else if (currentUser.rol === 'REVIEWER') {
            // Si ya lo evaluó, ocultamos el botón para que no lo evalúe 2 veces
            if (article.status !== 'En Revisión') {
                accionesHTML = `<span style="color:green; font-weight:bold;">✓ Evaluado</span>`;
            } else {
                accionesHTML = `<button class="btn-confirm" onclick="window.openReviewModal('${article.id}', '${article.title}')">Evaluar PDF</button>`;
            }
        } 
        else if (currentUser.rol === 'AUTHOR') {
            // Mostramos el botón si el artículo fue devuelto o rechazado
            if (article.status === 'Devuelto con Observaciones' || article.status === 'Rechazado') {
                accionesHTML = `<button class="btn-warning" style="padding: 5px 10px; font-size: 0.8rem; border-radius:4px; font-weight:bold; color:#333; border: 1px solid #c69500;" onclick="window.viewFeedback('${article.id}')">Ver Observaciones</button>`;
            } else {
                accionesHTML = `<span style="color:#555;">Solo lectura</span>`;
            }
        }

        row.innerHTML = `
            <td data-label="Título">${article.title}</td>
            <td data-label="Estado"><span class="badge ${badgeClass}" style="border:none;">${article.status}</span></td>
            <td data-label="Revisor">${revisoresTexto}</td>
            <td data-label="Acciones">${accionesHTML}</td>
            <td data-label="Historial" style="text-align:center;">
                <button class="btn-assign" 
                        style="background:#6c757d; padding: 5px 10px;" 
                        onclick="window.showHistory('${article.id}')" 
                        title="Ver historial de cambios">
                    📜 Ver Bitácora
                </button>
            </td>
        `;
        tableBody.appendChild(row);
    });

    // --- Mostrar el resultado en la Campanita ---
    if (notificationBell && notificationBadge) {
        if (currentUser.rol === 'AUTHOR') {
            notificationBell.style.display = 'block'; // Mostrar campana al autor
            
            if (notifCount > 0) {
                notificationBadge.textContent = notifCount;
                notificationBadge.style.display = 'block';
                
                // Le damos interactividad al hacer clic
                notificationBell.onclick = () => {
                    alert(`Tienes ${notifCount} artículo(s) con observaciones. Revisa las filas resaltadas en amarillo en tu tabla.`);
                };
            } else {
                notificationBadge.style.display = 'none';
                notificationBell.onclick = () => alert("¡Todo al día! No tienes observaciones pendientes.");
            }
        } else {
            notificationBell.style.display = 'none'; // Ocultar para editores y revisores
        }
    }

    // --- Mostrar Analytics para el Editor ---
    if (editorAnalytics) {
        if (currentUser.rol === 'EDITOR') {
            editorAnalytics.style.display = 'grid'; // Lo mostramos como grid
            if (countTotal) countTotal.textContent = editorStats.total;
            if (countPending) countPending.textContent = editorStats.pending;
            if (countReview) countReview.textContent = editorStats.review;
            if (countApproved) countApproved.textContent = editorStats.approved;
        } else {
            editorAnalytics.style.display = 'none'; // Se oculta para Autores y Revisores
        }
    }

} 

function loadReviewers() {
    const container = document.getElementById('reviewerChecklist');
    if (!container) return;
    container.innerHTML = '';
    
    db.transaction([STORE_USERS], 'readonly').objectStore(STORE_USERS).getAll().onsuccess = (e) => {
        e.target.result.forEach(u => {
            if (u.rol === 'REVIEWER') {
                container.innerHTML += `
                    <label style="display: block; margin-bottom: 8px; cursor: pointer;">
                        <input type="checkbox" class="reviewer-cb" value="${u.nombre}"> ${u.nombre}
                    </label>
                `;
            }
        });
    };
}

// --- EVENTOS GLOBALES (Modales) ---
// --- EVENTOS GLOBALES (Modales) ---
window.openModal = (id, title) => {
    currentArticleId = id;
    if (modalTitle) modalTitle.textContent = title;
    
    // Desmarcar todos los checkboxes de revisores antes de abrir el modal
    const checkboxes = document.querySelectorAll('.reviewer-cb');
    checkboxes.forEach(cb => cb.checked = false);

    if (modal) modal.showModal();
};

window.openReviewModal = (id, title) => {
    articleToEvaluateId = id;
    evaluateArticleTitle.textContent = title;
    reviewerComments.value = '';
    
    // 1. Buscamos el contenedor del PDF
    const pdfContainer = document.getElementById('pdfViewerContainer');
    pdfContainer.innerHTML = '<div class="pdf-placeholder"><span style="font-size: 2rem;">⏳</span><p>Cargando PDF...</p></div>';

    // 2. Buscamos el artículo en IndexedDB para sacar su PDF en Base64
    db.transaction([STORE_ARTICLES], 'readonly').objectStore(STORE_ARTICLES).get(id).onsuccess = (e) => {
        const article = e.target.result;
        if (article && article.pdf_data) {
            // 3. Mini barra de herramientas y el <iframe>
            pdfContainer.innerHTML = `
                <div style="width: 100%; height: 100%; display: flex; flex-direction: column; padding: 10px; box-sizing: border-box;">
                    
                    <div style="display: flex; justify-content: flex-end; gap: 10px; margin-bottom: 10px; flex-shrink: 0;">
                        <a href="${article.pdf_data}" target="_blank" style="background: #007bff; color: white; text-decoration: none; padding: 6px 15px; border-radius: 4px; font-weight: bold; font-size: 0.9rem; display: flex; align-items: center;">
                            Abrir
                        </a>
                        <a href="${article.pdf_data}" download="Articulo_${article.id}.pdf" style="background: #28a745; color: white; text-decoration: none; padding: 6px 10px; border-radius: 4px; font-size: 1.1rem; display: flex; align-items: center;" title="Descargar PDF">
                            📥
                        </a>
                    </div>
                    
                    <iframe src="${article.pdf_data}" style="flex-grow: 1; width: 100%; border: none; border-radius: 4px; background: white; box-shadow: 0 0 5px rgba(0,0,0,0.1);"></iframe>
                </div>
            `;
        } else {
            pdfContainer.innerHTML = '<div class="pdf-placeholder"><span style="font-size: 3rem;">📄</span><p>No hay PDF adjunto a este artículo.</p></div>';
        }
    };

    reviewerModal.showModal();
};
// --- LÓGICA EDITOR (Asignar Múltiples Revisores) ---
confirmBtn.addEventListener('click', () => {
    // 1. Obtenemos todos los checkboxes marcados
    const checkboxes = document.querySelectorAll('.reviewer-cb:checked');
    const selectedReviewers = Array.from(checkboxes).map(cb => cb.value);

    if (selectedReviewers.length === 0) return alert("⚠️ Selecciona al menos un revisor.");

    const transaction = db.transaction([STORE_ARTICLES, STORE_SYNC], 'readwrite');
    const articleStore = transaction.objectStore(STORE_ARTICLES);
    const syncStore = transaction.objectStore(STORE_SYNC);

    articleStore.get(currentArticleId).onsuccess = (e) => {
        const article = e.target.result;
        if (article) {
            article.status = 'En Revisión';
            // 2. Guardamos el arreglo de nombres (antes era un string solo)
            article.reviewers = selectedReviewers; 
            article.reviewer = null; // Limpiamos el viejo por si acaso

            articleStore.put(article);
            syncStore.add({ 
                action: 'ASSIGN_REVIEWER', 
                payload: { articleId: currentArticleId, reviewerNames: selectedReviewers }, 
                timestamp: new Date().toISOString() 
            });
        }
    };

    transaction.oncomplete = () => {
        document.getElementById('assignmentModal').close();
        loadArticles();
        attemptSync();
    };
});

// --- LÓGICA AUTOR (Subir) ---
document.getElementById('btnNewArticle').addEventListener('click', () => {
    document.getElementById('newArticleTitle').value = '';
    const pdfInput = document.getElementById('newArticlePdf');
    if(pdfInput) pdfInput.value = ''; // Limpiar el input file
    authorModal.showModal();
});

formNewArticle.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = document.getElementById('newArticleTitle').value.trim();
    const pdfInput = document.getElementById('newArticlePdf');
    
    // Verificamos que se haya escrito un título y subido un archivo
    if (!title || !pdfInput || pdfInput.files.length === 0) {
        alert("⚠️ Por favor, ingresa el título y selecciona un documento PDF.");
        return;
    }

    const file = pdfInput.files[0];

    // Validación de seguridad: Máximo 5MB
    if (file.size > 5 * 1024 * 1024) {
        return alert("⚠️ El PDF es muy grande. El tamaño máximo es 5MB.");
    }

    // Leemos el archivo PDF y lo convertimos a texto (Base64)
    const reader = new FileReader();
    reader.onload = function(event) {
        const base64Pdf = event.target.result; 
        const newId = 'A' + Math.floor(Math.random() * 1000).toString().padStart(3, '0');
        
        const transaction = db.transaction([STORE_ARTICLES, STORE_SYNC], 'readwrite');
        
        // ¡Aquí guardamos el PDF y tu ID de autor!
        const newArticle = { 
            id: newId, 
            title: title, 
            status: 'Pendiente', 
            reviewer: null, 
            pdf_data: base64Pdf,
            devoluciones: 0,
            autor_id: currentUser.id
        };
        
        transaction.objectStore(STORE_ARTICLES).add(newArticle);
        transaction.objectStore(STORE_SYNC).add({ 
            action: 'CREATE_ARTICLE', 
            payload: newArticle, 
            timestamp: new Date().toISOString() 
        });

        transaction.oncomplete = () => {
            authorModal.close();
            loadArticles();
            alert(`✅ Artículo "${title}" guardado con su PDF.\nSe sincronizará con el servidor.`);
            attemptSync();
        };
    };
    
    // Esta línea es la que dispara el proceso de conversión
    reader.readAsDataURL(file);
});

// --- LÓGICA REVISOR (Evaluar) ---
function processEvaluation(newStatus) {
    if (!articleToEvaluateId) return;
    const comentarios = reviewerComments.value.trim();
    if (!comentarios) return alert("⚠️ Escribe un comentario antes de evaluar.");

    const transaction = db.transaction([STORE_ARTICLES, STORE_SYNC, STORE_EVALUATIONS], 'readwrite');
    const articleStore = transaction.objectStore(STORE_ARTICLES);
    
    articleStore.get(articleToEvaluateId).onsuccess = (e) => {
        const article = e.target.result;
        if (article) {
            article.status = newStatus;
            articleStore.put(article);
            transaction.objectStore(STORE_EVALUATIONS).add({ article_id: articleToEvaluateId, reviewer_id: currentUser.id, comentarios: comentarios, fecha: new Date().toISOString() });
            transaction.objectStore(STORE_SYNC).add({ action: 'EVALUATE_ARTICLE', payload: { articleId: articleToEvaluateId, newStatus: newStatus, comentarios: comentarios }, timestamp: new Date().toISOString() });
        }
    };

    transaction.oncomplete = () => {
        reviewerModal.close();
        loadArticles();
        attemptSync();
    };
}

document.getElementById('btnApprove').onclick = () => processEvaluation('Aprobado');
document.getElementById('btnReject').onclick = () => processEvaluation('Rechazado');
document.getElementById('btnReturn').onclick = () => processEvaluation('Devuelto con Observaciones');
// --- LÓGICA AUTOR (Leer Feedback) ---
window.viewFeedback = (id) => {
    articleToEvaluateId = id; // ¡IMPORTANTE! Seteamos el ID actual
    
    db.transaction([STORE_ARTICLES, STORE_EVALUATIONS], 'readonly').objectStore(STORE_EVALUATIONS).getAll().onsuccess = (e) => {
        const evals = e.target.result.filter(ev => ev.article_id === id);
        const container = document.getElementById('checklistContainer');
        const resubmitSection = document.getElementById('resubmitSection');
        const returnCountSpan = document.getElementById('returnCount');
        
        container.innerHTML = '';
        resubmitSection.style.display = 'none'; // Resetear visibilidad

        if (evals.length > 0) {
            const ultimaEval = evals[evals.length - 1];
            // Separamos por líneas para crear los checks
            const lineas = ultimaEval.comentarios.split('\n').filter(l => l.trim() !== "");
            
            lineas.forEach((linea) => {
                const div = document.createElement('div');
                div.style.marginBottom = "10px";
                div.innerHTML = `
                    <label style="display: flex; align-items: flex-start; gap: 10px; cursor:pointer;">
                        <input type="checkbox" class="task-check" style="margin-top: 4px;"> 
                        <span>${linea}</span>
                    </label>
                `;
                container.appendChild(div);
            });

            // Escuchar cambios en los checkboxes
            container.onclick = () => {
                const total = container.querySelectorAll('.task-check').length;
                const checked = container.querySelectorAll('.task-check:checked').length;
                // Solo mostramos la subida si todos están marcados
                resubmitSection.style.display = (total > 0 && total === checked) ? 'block' : 'none';
            };
            
            // Cargar el conteo de devoluciones desde la tabla de artículos
            db.transaction([STORE_ARTICLES]).objectStore(STORE_ARTICLES).get(id).onsuccess = (ev) => {
                if (returnCountSpan) returnCountSpan.textContent = ev.target.result.devoluciones || 0;
            };
        }
        document.getElementById('feedbackModal').showModal();
    };
};
// --- LOGIN Y ARRANQUE ---
function login(userId, role, userName) {
    currentUser = { id: userId, nombre: userName, rol: role };
    loginScreen.style.display = 'none';
    appDashboard.style.display = 'block';

    btnNewArticle.style.display = role === 'AUTHOR' ? 'inline-block' : 'none';
    roleWelcomeMessage.textContent = role === 'AUTHOR' ? `👨‍🏫 Bienvenido, ${userName}. Sube tus artículos.` : 
                             role === 'EDITOR' ? `👩‍💻 Bienvenida, ${userName}. Asigna artículos.` : 
                             `🕵️‍♂️ Bienvenido, ${userName}. Evalúa artículos.`;
    
    // 🔄 Primero descargamos lo nuevo de MySQL, y luego mostramos la tabla
    syncDownArticles(() => {
        loadArticles();
    });
}

// --- NUEVO LOGIN REAL ---
// Usamos event delegation porque el formulario se inyecta dinámicamente
document.addEventListener('submit', (e) => {
    if (e.target && e.target.id === 'realLoginForm') {
        e.preventDefault();
        const userVal = document.getElementById('usernameInput').value.trim();
        const passVal = document.getElementById('passwordInput').value.trim();

        // Buscamos las credenciales en IndexedDB
        db.transaction([STORE_USERS], 'readonly').objectStore(STORE_USERS).getAll().onsuccess = (event) => {
            const users = event.target.result;
            // Validamos que exista un usuario con ese username y password
            const foundUser = users.find(u => u.username === userVal && u.password === passVal);

            if (foundUser) {
                // Limpiamos los campos
                document.getElementById('usernameInput').value = '';
                document.getElementById('passwordInput').value = '';
                // Iniciamos sesión con sus datos reales
                login(foundUser.id, foundUser.rol, foundUser.nombre);
            } else {
                alert("❌ Usuario o contraseña incorrectos");
            }
        };
    }
});

btnLogout.addEventListener('click', () => {
    // 1. Limpiamos el estado del usuario
    currentUser = null;
    currentArticleId = null;
    articleToEvaluateId = null;

    // 2. Limpiamos la tabla para que el siguiente no vea datos ajenos
    if (tableBody) tableBody.innerHTML = '';

    // 3. Reset de los números de analíticas (VITAL)
    if (countTotal) countTotal.textContent = '0';
    if (countPending) countPending.textContent = '0';
    if (countReview) countReview.textContent = '0';
    if (countApproved) countApproved.textContent = '0';

    // 4. Ocultamos las secciones de la UI
    appDashboard.style.display = 'none';
    loginScreen.style.display = 'block';
    
    console.log("🧹 UI Limpiada y sesión cerrada.");
});

// --- LÓGICA DE RE-ENVÍO DEL AUTOR ---
const btnResubmit = document.getElementById('btnResubmit');
if (btnResubmit) {
    btnResubmit.onclick = () => {
        const pdfInput = document.getElementById('newVersionPdf');
        
        if (!pdfInput || pdfInput.files.length === 0) {
            alert("⚠️ Por favor, selecciona el nuevo archivo PDF corregido.");
            return;
        }

        const file = pdfInput.files[0];
        const reader = new FileReader();

        reader.onload = (event) => {
            const base64Pdf = event.target.result;
            const transaction = db.transaction([STORE_ARTICLES, STORE_SYNC], 'readwrite');
            const articleStore = transaction.objectStore(STORE_ARTICLES);
            const syncStore = transaction.objectStore(STORE_SYNC);

            articleStore.get(articleToEvaluateId).onsuccess = (e) => {
                const article = e.target.result;
                if (article) {
                    // Actualizamos los datos para la nueva vuelta
                    article.status = 'Pendiente'; 
                    article.pdf_data = base64Pdf;
                    article.devoluciones = (article.devoluciones || 0) + 1;
                    article.reviewer = null; // Se limpia para que el Editor lo asigne de nuevo

                    articleStore.put(article);

                    // Registramos en la cola de sincronización
                    syncStore.add({
                        action: 'CREATE_ARTICLE', // Usamos la misma acción de creación para que el server haga el UPSERT
                        payload: article,
                        timestamp: new Date().toISOString()
                    });
                }
            };

            transaction.oncomplete = () => {
                document.getElementById('feedbackModal').close();
                loadArticles();
                alert("🚀 Versión corregida enviada con éxito. El Editor deberá asignarla nuevamente.");
                attemptSync();
            };
        };

        reader.readAsDataURL(file);
    };
}

window.showHistory = async (id) => {
    try {
        const response = await fetch(`http://10.21.35.73:3000/api/history/${id}`);
        const history = await response.json();
        
        let html = '<div style="text-align:left;">';
        history.forEach(event => {
            const fecha = new Date(event.fecha).toLocaleString();
            html += `
                <div style="border-bottom:1px solid #eee; padding:10px 0;">
                    <small style="color:#666;">${fecha}</small><br>
                    <strong>${event.actor_nombre}</strong>: ${event.accion}<br>
                    <span class="badge">${event.estado_resultado}</span>
                    ${event.observaciones ? `<p style="font-size:0.85rem; font-style:italic;">"${event.observaciones}"</p>` : ''}
                </div>
            `;
        });
        html += '</div>';

        // Usamos un alert o un modal genérico para mostrarlo
        const historyModal = document.createElement('dialog');
        historyModal.innerHTML = `
            <div class="modal-content">
                <h3>Historial del Artículo</h3>
                <div style="max-height:400px; overflow-y:auto;">${html || 'Sin historial registrado.'}</div>
                <button class="btn-cancel" onclick="this.closest('dialog').close()">Cerrar</button>
            </div>
        `;
        document.body.appendChild(historyModal);
        historyModal.showModal();
    } catch (error) {
        alert("Error al cargar el historial. ¿Está prendido el servidor?");
    }
};

// --- ACTUALIZACIÓN SILENCIOSA EN SEGUNDO PLANO ---
document.addEventListener('visibilitychange', () => {
    // Si la aplicación vuelve a estar visible en la pantalla y hay alguien logueado
    if (document.visibilityState === 'visible' && currentUser) {
        console.log("🔄 App en primer plano: Buscando actualizaciones...");
        syncDownArticles(() => {
            loadArticles(); // Refresca la tabla automáticamente sin que el usuario haga nada
        });
    }
});

window.addEventListener('online', attemptSync);

// INICIAR APLICACIÓN
initDB(() => {
    loadArticles(); // 1. Carga rápido lo que haya offline
    loadReviewers(); 
    attemptSync();  // 2. Empuja cambios locales al servidor
    
    // 3. ¡NUEVO! Descarga artículos frescos del servidor y recarga la tabla
    syncDownArticles(() => {
        loadArticles();
    });
});