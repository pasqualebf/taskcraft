/* ============================================================
   TaskCraft · Enviador de recordatorios (backend)
   Se ejecuta con un cron (GitHub Actions) una vez al día.
   - Revisa las tareas automáticas de cada familia.
   - Crea las que ya vencen (igual que la app).
   - Envía la notificación push a los teléfonos registrados.
   No necesitas ejecutarlo a mano: el cron lo hace por ti.
   ============================================================ */
import admin from "firebase-admin";

// La credencial se lee de una variable de entorno (secreto de GitHub).
const svc = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
admin.initializeApp({ credential: admin.credential.cert(svc) });

const db = admin.firestore();
const messaging = admin.messaging();

/* ---- Helpers de fecha (idénticos a los de la app) ---- */
function toDateStr(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function parseDate(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
function advanceDue(s) {
  const d = parseDate(s.nextDue);
  if (s.unit === "day") d.setDate(d.getDate() + s.every);
  else if (s.unit === "week") d.setDate(d.getDate() + 7 * s.every);
  else {
    const day = s.anchorDay || d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + s.every);
    const dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, dim));
  }
  return toDateStr(d);
}

async function run() {
  const today = toDateStr(new Date());
  const snap = await db.collection("familias").get();
  console.log("Familias encontradas:", snap.size, "· fecha:", today);

  for (const docSnap of snap.docs) {
    const data = docSnap.data() || {};
    const payload = data.payload || {};
    const schedules = payload.schedules || [];
    const tasks = payload.tasks || [];
    const history = payload.history || [];
    const settings = payload.settings || {};
    const devices = settings.devices || {};
    const mode = settings.reminderMode || "due-only";

    let changed = false;
    const created = [];

    for (const s of schedules) {
      if (!s.enabled || !s.nextDue) continue;
      let guard = 0;
      while (s.nextDue && s.nextDue <= today && guard < 60) {
        guard++;
        const detId = "sch-" + s.id + "-" + s.nextDue.replace(/-/g, "");
        const exists = tasks.some(t => t.id === detId) || history.some(h => h.id === detId);
        if (!exists) {
          tasks.unshift({
            id: detId, type: s.type, title: s.title, description: s.description || "",
            priority: s.priority || "baja", categoryId: s.categoryId || null,
            subitems: (s.subitemsTemplate || []).map((t, i) => ({ id: "sub-" + detId + "-" + i, text: t.text, completed: false })),
            dueDate: s.nextDue, scheduleId: s.id, createdAt: new Date().toISOString()
          });
          if (s.notify !== false) created.push(s.title);
          changed = true;
        }
        if (s.repeat) s.nextDue = advanceDue(s);
        else { s.enabled = false; s.nextDue = null; break; }
      }
    }

    if (changed) {
      payload.tasks = tasks;
      payload.schedules = schedules;
      await docSnap.ref.set({ payload, updatedAt: new Date().toISOString() }, { merge: true });
      console.log("  " + docSnap.id + ": creadas", created.length, "tareas");
    }

    // ¿A quién y qué notificar?
    const tokens = Object.keys(devices).filter(t => devices[t] && devices[t].enabled !== false);
    if (!tokens.length || mode === "off") continue;

    let title = null, body = null;
    if (created.length) {
      title = "TaskCraft · Tarea programada";
      body = created.length === 1 ? created[0] : (created.length + " tareas nuevas para hoy");
    } else if (mode === "daily" && tasks.length > 0) {
      title = "TaskCraft · Recordatorio";
      body = "Tienes " + tasks.length + " tarea" + (tasks.length === 1 ? "" : "s") + " pendiente" + (tasks.length === 1 ? "" : "s");
    }
    if (!title) continue;

    const res = await messaging.sendEachForMulticast({ tokens, data: { title, body: body || "", url: "/" } });
    console.log("  " + docSnap.id + ": push enviados", res.successCount + "/" + tokens.length);

    // Limpiar tokens que ya no sirven
    const bad = [];
    res.responses.forEach((r, i) => {
      if (!r.success) {
        const c = r.error && r.error.code;
        if (c === "messaging/registration-token-not-registered" || c === "messaging/invalid-registration-token") bad.push(tokens[i]);
      }
    });
    if (bad.length) {
      bad.forEach(t => { delete devices[t]; });
      settings.devices = devices;
      payload.settings = settings;
      await docSnap.ref.set({ payload, updatedAt: new Date().toISOString() }, { merge: true });
    }
  }
  console.log("Terminado.");
}

run().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
