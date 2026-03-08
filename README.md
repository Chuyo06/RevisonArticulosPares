# Revisión de Artículos Pares - PWA Offline-First

## Configuración del Entorno
1. Instalar dependencias del servidor: `npm install express cors mysql2`
2. Configurar Base de Datos: Ejecutar el script SQL proporcionado para crear la base de datos `article_manager` en MySQL 9.2.
3. Actualizar credenciales: En el archivo `server.js`, colocar el usuario y contraseña de su instancia local de MySQL.
4. Iniciar Backend: Ejecutar `node server.js` (El servidor correrá en el puerto 3000).
5. Iniciar Frontend: Abrir `index.html` con Live Server.

## ¿Cómo probar la funcionalidad Offline-First?
1. En el navegador, abrir las herramientas de desarrollador (F12) -> Pestaña Network -> Cambiar a modo **Offline**.
2. Asignar un revisor a un artículo en la interfaz. Notará que la UI se actualiza inmediatamente y se guarda en IndexedDB (tabla `syncQueue`).
3. Cambiar el modo Network nuevamente a **Online**.
4. Revisar la terminal de Node.js, donde aparecerá el mensaje de sincronización exitosa y la tarea será borrada de la cola local.
5. Para probar conflictos, intente sincronizar un artículo con una versión inferior a la almacenada en el servidor.