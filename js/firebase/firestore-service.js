"use strict";

window.OrionFirestoreService = (() => {

    // 1. Daftar collection master data
    const MASTER_COLLECTIONS = [
        "departments",
        "teams",
        "channels",
        "staff",
        "roles",
        "categories",
        "qaCriteria",
        "templates",
        "settings"
    ];

    // Collection yang menggunakan field id
    const ID_COLLECTIONS = new Set([
        "departments",
        "teams",
        "channels",
        "staff",
        "roles",
        "qaCriteria"
    ]);

    // 2. Memvalidasi Firebase connection
    function getContext() {
        const service = window.OrionFirebase;

        if (!service?.ready || !service.db || !service.auth) {
            throw new Error(
                "Firebase service is not available."
            );
        }

        const user = service.auth.currentUser;

        if (!user) {
            throw new Error(
                "Firebase authentication required."
            );
        }

        return {
            db: service.db,
            uid: user.uid
        };
    }

    // 3. Memastikan session tidak berubah selama request
    function validateSession(uid) {
        const currentUid =
            window.OrionFirebase.auth.currentUser?.uid;

        if (currentUid !== uid) {
            throw new Error(
                "Firebase session has changed."
            );
        }
    }

    // 4. Membaca collection dari server Firestore
    async function getCollection(collectionName) {

        if (!MASTER_COLLECTIONS.includes(collectionName)) {
            throw new Error(
                "Unsupported collection: " + collectionName
            );
        }

        const { db, uid } = getContext();

        const snapshot = await db
            .collection(collectionName)
            .get({ source: "server" });

        validateSession(uid);

        return snapshot.docs.map(doc => {

            const data = doc.data();

            if (
                ID_COLLECTIONS.has(collectionName) &&
                data.id !== doc.id
            ) {
                throw new Error(
                    "Document ID mismatch: " +
                    collectionName + "/" + doc.id
                );
            }

            return {
                documentId: doc.id,
                data
            };

        });
    }

    // 5. Membaca seluruh master data
    async function loadMasterData() {

        const { uid } = getContext();

        const results = await Promise.all(
            MASTER_COLLECTIONS.map(async name => ({
                name,
                documents: await getCollection(name)
            }))
        );

        validateSession(uid);

        const master = Object.fromEntries(
            results.map(item => [
                item.name,
                item.documents
            ])
        );

        const settings = Object.fromEntries(
            master.settings.map(item => [
                item.documentId,
                item.data
            ])
        );

        if (
            !settings.system ||
            !Array.isArray(settings.tags?.values) ||
            !Array.isArray(settings.aux?.values)
        ) {
            throw new Error(
                "Incomplete system settings."
            );
        }

        return {
            departments: master.departments.map(x => x.data),
            teams: master.teams.map(x => x.data),
            channels: master.channels.map(x => x.data),
            staff: master.staff.map(x => x.data),
            roles: master.roles.map(x => x.data),
            categories: master.categories.map(x => x.data),
            qaCriteria: master.qaCriteria.map(x => x.data),
            templates: master.templates.map(x => x.data),

            settings: settings.system,
            tags: settings.tags.values,
            aux: settings.aux.values
        };
    }

    // 6. Create and update departments or teams
async function saveUnit({
    kind,
    id,
    name,
    leadId
}) {

    if (!["departments", "teams"].includes(kind)) {
        throw new Error("Unsupported unit type.");
    }

    const { db, uid } = getContext();

    const profile =
        window.OrionFirebaseSession.getProfile();

    if (profile?.roleId !== "admin") {
        throw new Error(
            "Administrator access required."
        );
    }

    const cleanName = String(name || "").trim();

    if (
        cleanName.length === 0 ||
        cleanName.length > 100
    ) {
        throw new Error(
            "Name must contain 1 to 100 characters."
        );
    }

    const collection = db.collection(kind);

    const ref = id
        ? collection.doc(id)
        : collection.doc();

    const fields = {
        name: cleanName
    };

    if (kind === "teams") {
        fields.leadId = String(leadId || "");
    }

    validateSession(uid);

    if (id) {

        // Update existing document
        await ref.update(fields);

    } else {

        // Create new document
        await ref.set({
            id: ref.id,
            ...fields
        });
    }

    return {
        id: ref.id,
        created: !id
    };
}

// 7. Expose public methods
return {
    getCollection,
    loadMasterData,
    saveUnit
};

})();