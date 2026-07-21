/* ============================================================
   Service Worker de NOTIFICACIONES PUSH (Firebase Cloud Messaging)
   Muestra las notificaciones cuando la app está cerrada o en segundo plano.
   Usa las librerías "compat" porque un service worker no puede usar imports normales.
   ============================================================ */
importScripts("https://www.gstatic.com/firebasejs/11.6.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/11.6.1/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyDggMRl4enEvsfFzZ70CxLGBrnS8lbvgLs",
  authDomain: "taskcraft-73609.firebaseapp.com",
  projectId: "taskcraft-73609",
  storageBucket: "taskcraft-73609.firebasestorage.app",
  messagingSenderId: "742157542767",
  appId: "1:742157542767:web:145a4ee3d8b2b264b0749a"
});

const messaging = firebase.messaging();

// El backend envía mensajes de tipo "data" (no "notification") para que
// nosotros controlemos exactamente cómo se muestra y evitar duplicados.
messaging.onBackgroundMessage((payload) => {
  const d = payload.data || {};
  const title = d.title || "TaskCraft";
  const options = {
    body: d.body || "",
    icon: "icons/icon-192.png",
    badge: "icons/icon-192.png",
    tag: d.tag || "taskcraft",
    data: { url: d.url || "/" }
  };
  self.registration.showNotification(title, options);
});

// Al tocar la notificación: abrir/enfocar la app
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ("focus" in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow(url);
    })
  );
});
