"use strict";

window.OrionFirebase = {
    app: null,
    auth: null,
    db: null,
    ready: false
};

try {
    if (typeof firebase === "undefined") {
        throw new Error("Firebase SDK belum dimuat.");
    }

    if (!window.ORION_FIREBASE_CONFIG?.projectId) {
        throw new Error("Firebase configuration belum tersedia.");
    }

    const app = firebase.apps.length
        ? firebase.app()
        : firebase.initializeApp(
            window.ORION_FIREBASE_CONFIG
        );

    window.OrionFirebase.app = app;
    window.OrionFirebase.auth = app.auth();
    window.OrionFirebase.db = app.firestore();
    window.OrionFirebase.ready = true;

    console.info(
        "[Orion Firebase] SDK initialized:",
        app.options.projectId
    );

} catch (error) {
    console.error(
        "[Orion Firebase] Initialization failed:",
        error
    );
}