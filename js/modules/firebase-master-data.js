"use strict";

(() => {

    let state = null;

    // 1. Validasi session
    function isCurrent(request) {
        return state === request
            && sid === request.sessionId
            && window.OrionFirebase.auth.currentUser?.uid
                === request.uid
            && me()?.roleId === "admin";
    }

    // 2. Load master data dari Firestore
    async function loadMaster(request) {

        try {
            const service = window.OrionFirestoreService;

            const [
                categories,
                templates,
                qaCriteria,
                settings
            ] = await Promise.all([
                service.getCollection("categories"),
                service.getCollection("templates"),
                service.getCollection("qaCriteria"),
                service.getCollection("settings")
            ]);

            if (!isCurrent(request)) return;

            const config = Object.fromEntries(
                settings.map(item => [
                    item.documentId,
                    item.data
                ])
            );

            if (
                !Array.isArray(config.tags?.values) ||
                !Array.isArray(config.aux?.values)
            ) {
                throw new Error(
                    "Incomplete master data configuration."
                );
            }

            request.data = {
                categories: categories.map(x => x.data),
                tags: config.tags.values,
                aux: config.aux.values,
                templates: templates.map(x => x.data),
                qaCriteria: qaCriteria.map(x => x.data)
            };

            request.status = "ready";

        } catch (error) {

            if (!isCurrent(request)) return;

            console.error(
                "[Firestore Master Data]",
                error
            );

            request.status = "error";
        }

        if (
            isCurrent(request) &&
            parse().p === "master"
        ) {
            render();
        }
    }

    // 3. Refresh master data
    ACT.refreshCloudMaster = () => {

        if (me()?.roleId !== "admin") return;

        state = null;

        render();
    };

    // 4. Master data view
    V.master = function () {

        const uid =
            window.OrionFirebase.auth.currentUser?.uid;

        const heading = ph(
            "Master data",
            "Shared master data from Cloud Firestore (read-only).",
            btn(
                "Refresh",
                "refreshCloudMaster",
                {},
                "x"
            )
        );

        // Initialize session data
        if (
            !state ||
            state.sessionId !== sid ||
            state.uid !== uid
        ) {

            state = {
                sessionId: sid,
                uid: uid,
                status: "loading"
            };

            void loadMaster(state);
        }

        // Loading state
        if (state.status === "loading") {

            return heading + `
                <div class="card">
                    <div style="padding:24px">
                        Loading master data...
                    </div>
                </div>
            `;
        }

        // Error state
        if (state.status === "error") {

            return heading + `
                <div class="err">
                    Unable to load master data.
                    Please click Refresh to retry.
                </div>
            `;
        }

        // 5. Master data tabs
        const tabBar = tabs("cloudMaster", [
            ["categories", "Categories"],
            ["tags", "Tags"],
            ["aux", "Status codes"],
            ["templates", "Reply templates"],
            ["qaCriteria", "QA criteria"]
        ]);

        const selected = S.tab.cloudMaster;

        const records = state.data[selected] || [];

        // 6. Menyesuaikan data untuk tabel
        const rows = records.map((item, index) => {

            let name = "";
            let detail = "";

            if (selected === "categories") {

                name = item.name;
                detail = item.subs.join(", ");

            } else if (selected === "templates") {

                name = item.name;
                detail = item.text;

            } else if (selected === "qaCriteria") {

                name = item.name;
                detail = item.weight + "%";

            } else {

                name = item;
                detail = "-";

            }

            return {
                id: index,
                name,
                detail
            };
        });

        // 7. Dynamic column label
        const detailLabel = {
            categories: "Subcategories",
            templates: "Text",
            qaCriteria: "Weight"
        }[selected] || "Detail";

        // 8. Validation QA criteria
        let warning = "";

        if (selected === "qaCriteria") {

            const totalWeight = records.reduce(
                (sum, item) => sum + Number(item.weight),
                0
            );

            if (totalWeight !== 100) {

                warning = `
                    <div class="err">
                        QA criteria weights add up to
                        ${esc(totalWeight)}%.
                        Total weight must equal 100%.
                    </div>
                `;
            }
        }

        // 9. Master data table
        const content = table(
            "cloud_master_" + selected,
            [
                {
                    k: "name",
                    l: "Name",
                    h: row =>
                        `<b class="b">${esc(row.name)}</b>`
                },
                {
                    k: "detail",
                    l: detailLabel,
                    h: row => esc(row.detail)
                }
            ],
            rows
        );

        return heading
            + tabBar
            + warning
            + content;
    };

})();