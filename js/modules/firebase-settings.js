"use strict";

(() => {

    let state = null;

    const liveTransitions = {"Open":["Assigned","On Progress","Escalated"],"Assigned":["On Progress","Pending","Escalated"],"On Progress":["Pending","Escalated","Resolved"],"Pending":["On Progress","Escalated","Resolved"],"Escalated":["Assigned","On Progress"],"Resolved":["Closed","Reopened"],"Closed":["Reopened"],"Reopened":["Assigned","On Progress"]};
    const liveRoles = {"Assigned":["backroom","supervisor"],"On Progress":["backroom"],"Pending":["backroom"],"Escalated":["backroom","supervisor"],"Resolved":["backroom"],"Closed":["backroom","supervisor"],"Reopened":["supervisor"]};

    async function saveWorkflow(change) {
        const current = state;

        if (!current || !isCurrent(current) ||
            current.busy || !can("settings","configure")) return;

        current.busy = true;
        render();

        try {
            const db = window.OrionFirebase.db;
            const system = db.collection("settings").doc("system");
            const mirror = db.collection("settings").doc("ticketTransitions");

            await db.runTransaction(async tr => {
                const snap = await tr.get(system);

                if (!snap.exists || !isCurrent(current)) {
                    throw Error("Configuration unavailable.");
                }

                const wf = snap.data().wf;

                if (change) {
                    const list = wf[change.kind][change.key];

                    wf[change.kind][change.key] = change.checked
                        ? [...new Set([...list, change.value])]
                        : list.filter(x => x !== change.value);
                }

                tr.update(system, {wf});
                tr.set(mirror, {wf});
            });

            if (!isCurrent(current)) return;

            await loadSettings(current);

            if (isCurrent(current)) {
                toast("Ticket workflow saved to Firebase.");
            }

        } catch (error) {
            if (isCurrent(current)) toast(error.message, 1);
            console.error("[Ticket Workflow]", error);

        } finally {
            current.busy = false;

            if (isCurrent(current) && parse().p === "settings") {
                render();
            }
        }
    }

    ACT.syncCloudWorkflow = () => void saveWorkflow(null);

    CHG.cloudWf = (d, el) => {
        if (
            d.kind === "transitions" &&
            liveTransitions[d.key]?.includes(d.value) ||
            d.kind === "roles" &&
            liveRoles[d.key]?.includes(d.value)
        ) {
            void saveWorkflow({
                kind: d.kind,
                key: d.key,
                value: d.value,
                checked: el.checked
            });
        }
    };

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

            const mirror = settings.find(
                x => x.documentId === "ticketTransitions"
            );

            const normalize = value => {
    if (Array.isArray(value)) {
        return value.map(normalize);
    }

    if (value && typeof value === "object") {
        return Object.fromEntries(
            Object.keys(value)
                .sort()
                .map(key => [
                    key,
                    normalize(value[key])
                ])
        );
    }

    return value;
};

            request.workflowReady =
                !!mirror?.data?.wf &&
                JSON.stringify(normalize(mirror.data.wf)) ===
                JSON.stringify(normalize(system.data.wf));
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
            "Configuration from Cloud Firestore.",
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

    function numberField(label, name, value, max) {
    return `
        <label class="fl">
            <span>${esc(label)}</span>

            <input
                class="in"
                type="number"
                name="${esc(name)}"
                value="${esc(value)}"
                min="1"
                max="${max}"
                step="1"
                required>
        </label>
    `;
}

V.service = function (...args) {

    if (me()?.roleId !== "admin") {
        return `
            <div class="wrn">
                This view still uses local configuration.
            </div>
        ` + legacyServiceView(...args);
    }

    const current = ensureSettings();

    const heading = ph(
        "Service settings",
        "Configuration from Cloud Firestore",
        btn("Refresh", "refreshCloudSettings", {}, "x")
    );

    const pending = statusView(current, heading);
    if (pending) return pending;

    const s = current.system;

    const editable =
        can("service", "configure") && !current.busy;

    const channelContent = `
        <div class="fg">

            ${current.channels.map(channel =>
                numberField(
                    channel.name,
                    "channel_" + channel.id,
                    channel.slaSec,
                    31536000
                )
            ).join("")}

        </div>
    `;

    const ticketContent = `
        <div class="fg">

            ${PRIOS.map(priority =>
                numberField(
                    priority,
                    "sla_" + priority,
                    s.slaHours[priority],
                    8760
                )
            ).join("")}

        </div>
    `;

    const routingContent = `
        <div class="fg">

            <label class="fl">
                <span>Automatic routing</span>

                <select class="in" name="autoRoute">
                    <option value="false"
                        ${!s.autoRoute ? "selected" : ""}>
                        Disabled
                    </option>

                    <option value="true"
                        ${s.autoRoute ? "selected" : ""}>
                        Enabled
                    </option>
                </select>
            </label>

            <label class="fl">
                <span>Routing method</span>

                <select class="in" name="routing">

                    ${["Least busy", "Round robin"]
                        .map(method => `
                            <option
                                value="${esc(method)}"
                                ${
                                    s.routing === method
                                        ? "selected"
                                        : ""
                                }>
                                ${esc(method)}
                            </option>
                        `).join("")}

                </select>
            </label>

        </div>

        <p class="mut sm" style="margin-top:12px">
            Automatic dispatch is not yet active
            in the Firestore pilot.
        </p>
    `;

    return heading + `
        <form data-form="saveCloudService">

            <div class="ferr"></div>

            <fieldset
                style="border:0;padding:0;margin:0"
                ${editable ? "" : "disabled"}>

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

                <div style="margin-top:16px;text-align:right">

                    <button class="btn p" type="submit">
                        Save changes
                    </button>

                </div>

            </fieldset>

        </form>
    `;
};

FORMS.saveCloudService = async function (p, d, form) {

    const current = state;

    if (
        !current ||
        !isCurrent(current) ||
        !can("service", "configure") ||
        current.busy
    ) {
        return;
    }

    current.busy = true;

    const submit = form.querySelector(
        'button[type="submit"]'
    );

    if (submit) {
        submit.disabled = true;
        submit.textContent = "Saving...";
    }

    try {
        const db = window.OrionFirebase.db;
        const batch = db.batch();

        const slaHours = {};

        for (const priority of PRIOS) {

            const value = Number(
                p["sla_" + priority]
            );

            if (
                !Number.isSafeInteger(value) ||
                value < 1 ||
                value > 8760
            ) {
                throw new Error(
                    "Invalid SLA for " + priority
                );
            }

            slaHours[priority] = value;
        }

        for (const channel of current.channels) {

            const value = Number(
                p["channel_" + channel.id]
            );

            if (
                !Number.isSafeInteger(value) ||
                value < 1 ||
                value > 31536000
            ) {
                throw new Error(
                    "Invalid target for " + channel.name
                );
            }

            if (value !== channel.slaSec) {

                batch.update(
                    db.collection("channels")
                        .doc(channel.id),
                    { slaSec: value }
                );
            }
        }

        if (!["true", "false"].includes(p.autoRoute)) {
            throw new Error("Invalid routing status.");
        }

        if (!["Least busy", "Round robin"]
            .includes(p.routing)) {
            throw new Error("Invalid routing method.");
        }

        batch.update(
            db.collection("settings").doc("system"),
            {
                slaHours,
                autoRoute: p.autoRoute === "true",
                routing: p.routing
            }
        );

        batch.set(
            db.collection("settings").doc("ticketSla"),
            { slaHours }
        );

        if (!isCurrent(current)) {
            throw new Error("Session has changed.");
        }

        await batch.commit();

        if (!isCurrent(current)) return;

        await loadSettings(current);

        if (isCurrent(current)) {
            toast("Service settings saved to Firebase.");
        }

    } catch (error) {

        if (isCurrent(current)) {
            console.error("[Service Settings]", error);
            toast(error.message, 1);
        }

    } finally {

        current.busy = false;

        if (isCurrent(current) && parse().p === "service") {
            render();
        }
    }
};

    // ==================================================
    // SYSTEM CONFIGURATION
    // ==================================================

    FORMS.saveCloudClosingRules = async function (p, d, form) {

    const current = state;

    if (
        !current ||
        !isCurrent(current) ||
        !can("settings", "configure") ||
        current.busy
    ) {
        return;
    }

    if (!["true", "false"].includes(p.requireVerify)) {
        toast("Invalid configuration.", 1);
        return;
    }

    current.busy = true;

    const button = form.querySelector(
        'button[type="submit"]'
    );

    if (button) button.disabled = true;

    try {
        const db = window.OrionFirebase.db;

        const requireVerify = p.requireVerify === "true";

        const batch = db.batch();

        batch.update(
            db.collection("settings").doc("system"),
            { requireVerify }
        );

        batch.set(
            db.collection("settings").doc("ticketWorkflow"),
            { requireVerify }
        );

        await batch.commit();

        if (!isCurrent(current)) return;

        await loadSettings(current);

        if (isCurrent(current)) {
            toast("Closing rules saved to Firebase.");
        }

    } catch (error) {

        if (isCurrent(current)) {
            console.error(error);
            toast(error.message, 1);
        }

    } finally {

        current.busy = false;

        if (isCurrent(current) && parse().p === "settings") {
            render();
        }
    }
};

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
                                                        data-chg="cloudWf"
                                                        data-kind="transitions"
                                                        data-key="${esc(from)}"
                                                        data-value="${esc(to)}"
                                                        ${can("settings","configure") && !current.busy &&
                                                            current.workflowReady && liveTransitions[from]?.includes(to) ? "" : "disabled"}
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
                                                data-chg="cloudWf"
                                                data-kind="roles"
                                                data-key="${esc(status)}"
                                                data-value="${esc(role.id)}"
                                                ${can("settings","configure") && !current.busy &&
                                                    current.workflowReady && liveRoles[status]?.includes(role.id) ? "" : "disabled"}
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
    <form data-form="saveCloudClosingRules">

        <div class="ferr"></div>

        <fieldset
            style="border:0;padding:0"
            ${
                can("settings", "configure") && !current.busy
                ? ""
                : "disabled"
            }>

            <div class="fg">

                <label class="fl">
                    <span>Outcome verification required</span>

                    <select class="in" name="requireVerify">

                        <option value="true"
                            ${s.requireVerify ? "selected" : ""}>
                            Yes
                        </option>

                        <option value="false"
                            ${!s.requireVerify ? "selected" : ""}>
                            No
                        </option>

                    </select>
                </label>

                ${readField(
                    "All child tickets must be closed",
                    s.requireChildren ? "Yes" : "No"
                )}

            </div>

            <button
                class="btn p"
                style="margin-top:16px"
                type="submit">
                Save changes
            </button>

        </fieldset>

    </form>
`;

            return heading + tabBar + `
                <div class="row wrap" style="margin-bottom:12px">
                    <span class="mut sm">Supported ticket transitions can be customized.</span>
                    ${!current.workflowReady && can("settings","configure") && !current.busy
                        ? btn("Initialize workflow","syncCloudWorkflow",{},"p") : ""}
                </div>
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