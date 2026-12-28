"use strict";

(() => {

    let state = null;

    // Mempertahankan service view Supervisor sementara
    const legacyServiceView = V.service;

    // 1. Validate session
    function isCurrent(request) {

        return state === request
            && sid === request.sessionId
            && window.OrionFirebase.auth.currentUser?.uid
                === request.uid
            && me()?.roleId === "admin";
    }

    // 2. Load system configuration
    async function loadSettings(request) {

        try {

            const service = window.OrionFirestoreService;

            const [settings, channels, roles] =
                await Promise.all([
                    service.getCollection("settings"),
                    service.getCollection("channels"),
                    service.getCollection("roles")
                ]);

            if (!isCurrent(request)) return;

            const system = settings.find(
                item => item.documentId === "system"
            );

            if (!system) {
                throw new Error(
                    "System configuration not found."
                );
            }

            request.system = system.data;
            request.channels = channels.map(x => x.data);
            request.roles = roles.map(x => x.data);

            request.status = "ready";

        } catch (error) {

            if (!isCurrent(request)) return;

            console.error(
                "[Firestore Settings]",
                error
            );

            request.status = "error";
        }

        if (
            isCurrent(request) &&
            ["service", "settings"].includes(parse().p)
        ) {
            render();
        }
    }

    // 3. Initialize shared configuration
    function ensureSettings() {

        const uid =
            window.OrionFirebase.auth.currentUser?.uid;

        if (
            !state ||
            state.sessionId !== sid ||
            state.uid !== uid
        ) {

            state = {
                uid,
                sessionId: sid,
                status: "loading"
            };

            void loadSettings(state);
        }

        return state;
    }

    // 4. Refresh settings
    ACT.refreshCloudSettings = () => {

        if (me()?.roleId !== "admin") return;

        state = null;

        render();
    };

    // 5. Common page heading
    function pageHeading(title) {

        return ph(
            title,
            "Configuration from Cloud Firestore (read-only).",
            btn(
                "Refresh",
                "refreshCloudSettings",
                {},
                "x"
            )
        );
    }

    // 6. Loading and error UI
    function statusView(current, heading) {

        if (current.status === "loading") {

            return heading + `
                <div class="card">
                    <div style="padding:24px">
                        Loading configuration...
                    </div>
                </div>
            `;
        }

        if (current.status === "error") {

            return heading + `
                <div class="err">
                    Unable to load configuration.
                    Please click Refresh to retry.
                </div>
            `;
        }

        return null;
    }

    // 7. Read-only field
    function readField(label, value) {

        return `
            <label class="fl">

                <span>${esc(label)}</span>

                <input
                    class="in"
                    value="${esc(value ?? "-")}"
                    disabled>

            </label>
        `;
    }

    // ==================================================
    // SERVICE SETTINGS
    // ==================================================

    V.service = function (...args) {

        // Supervisor masih menggunakan konfigurasi lokal
        if (me()?.roleId !== "admin") {

            return `
                <div class="wrn">
                    This view still uses local configuration.
                    Firestore access integration is pending.
                </div>
            ` + legacyServiceView(...args);
        }

        const current = ensureSettings();

        const heading = pageHeading(
            "Service settings"
        );

        const pending = statusView(current, heading);

        if (pending) return pending;

        const s = current.system;

        // Channel SLA
        const channelContent = `
            <div class="fg">

                ${current.channels.map(channel =>
                    readField(
                        channel.name,
                        channel.slaSec
                    )
                ).join("")}

            </div>
        `;

        // Ticket SLA
        const ticketContent = `
            <div class="fg">

                ${PRIOS.map(priority =>
                    readField(
                        priority,
                        s.slaHours[priority]
                    )
                ).join("")}

            </div>
        `;

        // Routing
        const routingContent = `
            <div class="fg">

                ${readField(
                    "Automatic routing",
                    s.autoRoute ? "Enabled" : "Disabled"
                )}

                ${readField(
                    "Routing method",
                    s.routing
                )}

            </div>
        `;

        return heading + `
            <div class="grid">

                ${card(
                    "Answer target by channel (seconds)",
                    channelContent,
                    "s7"
                )}

                <div class="s5 col">

                    ${card(
                        "Ticket SLA (hours)",
                        ticketContent,
                        ""
                    )}

                    ${card(
                        "Routing",
                        routingContent,
                        ""
                    )}

                </div>

            </div>
        `;
    };

    // ==================================================
    // SYSTEM CONFIGURATION
    // ==================================================

    V.settings = function () {

        const current = ensureSettings();

        const heading = pageHeading(
            "System configuration"
        );

        const pending = statusView(current, heading);

        if (pending) return pending;

        const s = current.system;

        const tabBar = tabs("cloudSettings", [
            ["workflow", "Ticket workflow"],
            ["approval", "Approval hierarchy"],
            ["system", "System"]
        ]);

        const selected = S.tab.cloudSettings;

        // 8. Ticket workflow
        if (selected === "workflow") {

            const workflowMatrix = `
                <div class="tw">

                    <table class="mx">

                        <thead>
                            <tr>

                                <th>From</th>

                                ${STATUSES.map(status =>
                                    `<th>${esc(status)}</th>`
                                ).join("")}

                            </tr>
                        </thead>

                        <tbody>

                            ${STATUSES.map(from => `
                                <tr>

                                    <td>
                                        <b class="b">
                                            ${esc(from)}
                                        </b>
                                    </td>

                                    ${STATUSES.map(to => `
                                        <td>

                                            ${
                                                from === to
                                                ? ""
                                                : `
                                                    <input
                                                        type="checkbox"
                                                        disabled
                                                        ${
                                                            s.wf.transitions[from]
                                                                ?.includes(to)
                                                                ? "checked"
                                                                : ""
                                                        }>
                                                `
                                            }

                                        </td>
                                    `).join("")}

                                </tr>
                            `).join("")}

                        </tbody>

                    </table>

                </div>
            `;

            const roleMatrix = `
                <div class="tw">

                    <table class="mx">

                        <thead>
                            <tr>

                                <th>Role</th>

                                ${STATUSES.slice(1).map(status =>
                                    `<th>${esc(status)}</th>`
                                ).join("")}

                            </tr>
                        </thead>

                        <tbody>

                            ${current.roles.map(role => `
                                <tr>

                                    <td>
                                        <b class="b">
                                            ${esc(role.name)}
                                        </b>
                                    </td>

                                    ${STATUSES.slice(1).map(status => `
                                        <td>

                                            <input
                                                type="checkbox"
                                                disabled
                                                ${
                                                    s.wf.roles[status]
                                                        ?.includes(role.id)
                                                        ? "checked"
                                                        : ""
                                                }>

                                        </td>
                                    `).join("")}

                                </tr>
                            `).join("")}

                        </tbody>

                    </table>

                </div>
            `;

            const closingContent = `
                <div class="fg">

                    ${readField(
                        "Outcome verification required",
                        s.requireVerify ? "Yes" : "No"
                    )}

                    ${readField(
                        "All child tickets must be closed",
                        s.requireChildren ? "Yes" : "No"
                    )}

                </div>
            `;

            return heading + tabBar + `
                <div class="grid">

                    ${card(
                        "Allowed status changes",
                        workflowMatrix,
                        "s12"
                    )}

                    ${card(
                        "Who may set each status",
                        roleMatrix,
                        "s12"
                    )}

                    ${card(
                        "Closing rules",
                        closingContent,
                        "s6"
                    )}

                </div>
            `;
        }

        // 9. Approval hierarchy
        if (selected === "approval") {

            const content = `
                <div class="fg">

                    ${s.approvals.map(item =>
                        readField(
                            item.type,
                            item.levels.join(" → ")
                        )
                    ).join("")}

                </div>
            `;

            return heading
                + tabBar
                + card(
                    "Approval levels by request type",
                    content,
                    "s12"
                );
        }

        // 10. System configuration
        const content = `
            <div class="fg">

                ${readField("Organization", s.org)}

                ${readField("Service hours", s.hours)}

                ${readField("Default language", s.lang)}

                ${readField(
                    "Service level target (%)",
                    s.slTarget
                )}

                ${readField(
                    "QA target (%)",
                    s.qaTarget
                )}

                ${readField(
                    "Live demo configuration",
                    s.liveDemo ? "Enabled" : "Disabled"
                )}

                ${readField(
                    "Automatic routing configuration",
                    s.autoRoute ? "Enabled" : "Disabled"
                )}

            </div>

            <p class="mut sm" style="margin-top:12px">

                Firestore configuration is read-only.
                Runtime configuration integration is pending.

            </p>
        `;

        return heading
            + tabBar
            + card(
                "System configuration",
                content,
                "s12"
            );
    };

})();