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

    // 2. Load channel configuration
    async function loadChannels(request) {

        try {
            const documents =
                await window.OrionFirestoreService
                    .getCollection("channels");

            if (!isCurrent(request)) return;

            request.channels = documents.map(
                item => item.data
            );

            request.status = "ready";

        } catch (error) {

            if (!isCurrent(request)) return;

            console.error(
                "[Firestore Channels]",
                error
            );

            request.status = "error";
        }

        if (
            isCurrent(request) &&
            parse().p === "channels"
        ) {
            render();
        }
    }

    // 3. Refresh channel configuration
    ACT.refreshCloudChannels = () => {

        if (me()?.roleId !== "admin") return;

        state = null;

        render();
    };

    // 4. Channel integration view
    V.channels = function () {

        const uid =
            window.OrionFirebase.auth.currentUser?.uid;

        const heading = ph(
            "Channel integration",
            "Channel configuration from Cloud Firestore (read-only).",
            btn(
                "Refresh",
                "refreshCloudChannels",
                {},
                "x"
            )
        );

        // Initialize data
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

            void loadChannels(state);
        }

        // Loading state
        if (state.status === "loading") {

            return heading + `
                <div class="card">
                    <div style="padding:24px">
                        Loading channel configuration...
                    </div>
                </div>
            `;
        }

        // Error state
        if (state.status === "error") {

            return heading + `
                <div class="err">
                    Unable to load channels.
                    Please click Refresh to retry.
                </div>
            `;
        }

        const channels = state.channels;

        // 5. Channel summary
        const summary = kpis([
            [
                "Total channels",
                channels.length
            ],
            [
                "Enabled channels",
                channels.filter(c => c.enabled).length
            ],
            [
                "Disabled channels",
                channels.filter(c => !c.enabled).length
            ]
        ]);

        // 6. Channel configuration table
        const content = table(
            "cloud_channels",
            [
                {
                    k: "name",
                    l: "Channel",
                    h: row => `
                        <b class="b">
                            ${esc(row.name)}
                        </b>
                    `
                },
                {
                    k: "kind",
                    l: "Type",
                    h: row => esc(row.kind)
                },
                {
                    k: "enabled",
                    l: "Configuration",
                    h: row => row.enabled
                        ? bdg("Enabled", "good", 1)
                        : bdg("Disabled", "", 1)
                },
                {
                    k: "connection",
                    l: "Connection",
                    h: () => bdg(
                        "Not configured",
                        "warn",
                        1
                    )
                },
                {
                    k: "slaSec",
                    l: "Answer target",
                    r: 1,
                    h: row => F.dur(row.slaSec)
                }
            ],
            channels
        );

        // 7. Final rendering
        return heading
            + summary
            + `
                <div class="wrn">
                    Channel configurations are loaded from
                    Firestore. External channel connections
                    have not been configured.
                </div>
            `
            + card(
                "Channel configuration",
                content,
                "s12"
            );
    };

})();