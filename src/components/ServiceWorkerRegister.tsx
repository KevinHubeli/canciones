"use client";

import { useEffect } from "react";

// Cada cuánto, como mucho, se le pregunta al servidor si hay una versión nueva del service worker.
const UPDATE_CHECK_MIN_MS = 15 * 60 * 1000;

export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    // En desarrollo los archivos de /_next/static no llevan hash: un service worker
    // los dejaría guardados y se seguiría viendo código viejo. Ahí no se usa (y se
    // saca el que haya quedado de otra vez).
    if (process.env.NODE_ENV !== "production") {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => regs.forEach((r) => void r.unregister()))
        .catch(() => {});
      return;
    }

    let registration: ServiceWorkerRegistration | undefined;
    let lastCheck = Date.now();

    // Un celular puede tener la app abierta días sin recargar: el navegador solo
    // busca una versión nueva al navegar, así que también se busca al volver a la app.
    function checkForUpdate() {
      if (!registration || document.visibilityState !== "visible") return;
      if (Date.now() - lastCheck < UPDATE_CHECK_MIN_MS) return;
      lastCheck = Date.now();
      registration.update().catch(() => {});
    }

    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((reg) => {
        registration = reg;
      })
      .catch(() => {
        // no pasa nada si el navegador no lo soporta o falla el registro
      });

    document.addEventListener("visibilitychange", checkForUpdate);
    window.addEventListener("online", checkForUpdate);
    return () => {
      document.removeEventListener("visibilitychange", checkForUpdate);
      window.removeEventListener("online", checkForUpdate);
    };
  }, []);

  return null;
}
