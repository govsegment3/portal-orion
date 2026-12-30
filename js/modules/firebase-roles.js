"use strict";

(() => {
    let state = null;

    const scopes = {
        interactions: [
            ["none", "None"],
            ["own", "Own only"],
            ["team", "Own teams"],
            ["all", "All"]
        ],
        tickets: [
            ["none", "None"],
            ["own", "Own only"],
            ["team", "Own teams"],
            ["dept", "Own departments"],
            ["all", "All"]
        ],
        tasks: [
            ["own", "Own only"],
            ["team", "Own teams"],
            ["all", "All"]
        ]
    };

    const fields = [
        ["full", "Visible"],
        ["mask", "Partly masked"],
        ["hide", "Hidden"]
    ];

    function isCurrent(request) {
        return state === request
            && sid === request.sessionId
            && window.OrionFirebase.auth.currentUser?.uid
                === request.uid
            && me()?.roleId === "admin";
    }

    function canConfigure() {
        return me()?.roleId === "admin"
            && can("roles", "configure");
    }

    async function loadRoles(request) {
        try {
            const service = window.OrionFirestoreService;

            const [roles, staff] = await Promise.all([
                service.getCollection("roles"),
                service.getCollection("staff")
            ]);

            if (!isCurrent(request)) return;

            const order = [
                "agent",
                "backroom",
                "supervisor",
                "admin"
            ];

            request.roles = roles
                .map(item => item.data)
                .sort((a, b) =>
                    order.indexOf(a.id)
                    - order.indexOf(b.id)
                );

            request.staff = staff.map(item => item.data);

            if (!request.roles.some(
                role => role.id === request.selectedRole
            )) {
                request.selectedRole = request.roles[0]?.id;
            }

            request.status = "ready";

        } catch (error) {
            if (!isCurrent(request)) return;

            console.error("[Firestore Roles]", error);
            request.status = "error";
        }

        if (isCurrent(request) && parse().p === "roles") {
            render();
        }
    }

    ACT.refreshCloudRoles = () => {
        if (me()?.roleId !== "admin" || state?.busy) {
            return;
        }

        state = null;
        render();
    };

    ACT.selectCloudRole = data => {
        if (!state || !isCurrent(state) || state.busy) {
            return;
        }

        if (!state.roles?.some(role => role.id === data.id)) {
            return;
        }

        state.selectedRole = data.id;
        render();
    };

    async function saveRoleChange(roleId, change) {
        const request = state;

        if (
            !request ||
            !isCurrent(request) ||
            !canConfigure() ||
            request.busy
        ) {
            return;
        }

        request.busy = true;
        render();

        try {
            const db = window.OrionFirebase.db;
            const ref = db.collection("roles").doc(roleId);

            await db.runTransaction(async transaction => {
                if (!isCurrent(request)) {
                    throw new Error("Session has changed.");
                }

                const snapshot = await transaction.get(ref);

                if (!snapshot.exists) {
                    throw new Error("Role not found.");
                }

                const role = snapshot.data();
                const patch = change(role);

                transaction.update(ref, patch);
            });

            if (!isCurrent(request)) return;

            await loadRoles(request);

            if (isCurrent(request)) {
                toast("Role configuration saved to Firebase.");
            }

        } catch (error) {
            if (!isCurrent(request)) return;

            console.error("[Save Role]", error);
            toast(error.message || "Unable to save role.", 1);

        } finally {
            if (isCurrent(request)) {
                request.busy = false;

                if (parse().p === "roles") {
                    render();
                }
            }
        }
    }

    // Permission checkbox
    CHG.cloudPerm = (data, element) => {
        if (!MODULES.some(m => m[0] === data.m)) return;
        if (!ACTIONS.includes(data.a)) return;

        // Protect administrator role management
        if (data.r === "admin" && data.m === "roles") {
            render();
            return;
        }

        const checked = element.checked;

        void saveRoleChange(data.r, role => {
            const perms = { ...role.perms };

            const actions = new Set(
                perms[data.m] || []
            );

            if (checked) {
                actions.add(data.a);
            } else {
                actions.delete(data.a);
            }

            perms[data.m] = [...actions];

            return { perms };
        });
    };

    // Data access scope
    CHG.cloudScope = (data, element) => {
        const value = element.value;

        if (!scopes[data.k]?.some(
            option => option[0] === value
        )) {
            return;
        }

        void saveRoleChange(data.r, role => ({
            scope: {
                ...role.scope,
                [data.k]: value
            }
        }));
    };

    // Customer field visibility
    CHG.cloudField = (data, element) => {
        const value = element.value;

        if (!["phone", "email", "address"].includes(data.k)) {
            return;
        }

        if (!fields.some(option => option[0] === value)) {
            return;
        }

        void saveRoleChange(data.r, role => ({
            fields: {
                ...role.fields,
                [data.k]: value
            }
        }));
    };

    function selectOptions(options, value) {
        return options.map(([id, label]) => `
            <option
                value="${esc(id)}"
                ${id === value ? "selected" : ""}>
                ${esc(label)}
            </option>
        `).join("");
    }

    V.roles = function () {
        const uid =
            window.OrionFirebase.auth.currentUser?.uid;

        const heading = ph(
            "Roles and permissions",
            "Firestore role configuration",
            btn("Refresh", "refreshCloudRoles", {}, "x")
        );

        if (me()?.roleId !== "admin") {
            return heading + `
                <div class="err">Access denied.</div>
            `;
        }

        if (
            !state ||
            state.sessionId !== sid ||
            state.uid !== uid
        ) {
            state = {
                sessionId: sid,
                uid,
                status: "loading",
                busy: false
            };

            void loadRoles(state);
        }

        if (state.status === "loading") {
            return heading + `
                <div class="card" style="padding:24px">
                    Loading roles and permissions...
                </div>
            `;
        }

        if (state.status === "error") {
            return heading + `
                <div class="err">
                    Unable to load roles. Click Refresh.
                </div>
            `;
        }

        const role = state.roles.find(
            item => item.id === state.selectedRole
        ) || state.roles[0];

        if (!role) {
            return heading + `
                <div class="empty">No roles available.</div>
            `;
        }

        const editable = canConfigure() && !state.busy;

        const roleButtons = `
            <div class="filters">
                ${state.roles.map(item => `
                    <button
                        class="btn ${
                            item.id === role.id ? "p" : ""
                        }"
                        data-act="selectCloudRole"
                        data-id="${esc(item.id)}"
                        ${state.busy ? "disabled" : ""}>
                        ${esc(item.name)}
                        (${
                            state.staff.filter(
                                u => u.roleId === item.id
                            ).length
                        })
                    </button>
                `).join("")}
            </div>
        `;

        const matrix = `
            <div class="tw"
                style="max-height:62vh;margin-bottom:18px"
                data-keep="cloud-role-matrix">

                <table class="mx">
                    <thead>
                        <tr>
                            <th>Module</th>
                            ${ACTIONS.map(action => `
                                <th>
                                    ${esc(
                                        action[0].toUpperCase()
                                        + action.slice(1)
                                    )}
                                </th>
                            `).join("")}
                        </tr>
                    </thead>

                    <tbody>
                        ${MODULES.map(module => `
                            <tr>
                                <td>
                                    <b class="b">
                                        ${esc(module[1])}
                                    </b>
                                </td>

                                ${ACTIONS.map(action => {
                                    const locked =
                                        role.id === "admin"
                                        && module[0] === "roles";

                                    return `
                                        <td>
                                            <input
                                                type="checkbox"
                                                data-chg="cloudPerm"
                                                data-r="${esc(role.id)}"
                                                data-m="${esc(module[0])}"
                                                data-a="${esc(action)}"
                                                ${
                                                    role.perms[module[0]]
                                                        ?.includes(action)
                                                    ? "checked" : ""
                                                }
                                                ${
                                                    !editable || locked
                                                    ? "disabled" : ""
                                                }
                                                aria-label="${esc(
                                                    module[1] + ": " + action
                                                )}">
                                        </td>
                                    `;
                                }).join("")}
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            </div>
        `;

        const scopeContent = `
            <div class="fg">
                ${Object.keys(scopes).map(key => `
                    <label class="fl">
                        <span>${esc(key)}</span>

                        <select
                            class="in"
                            data-chg="cloudScope"
                            data-r="${esc(role.id)}"
                            data-k="${key}"
                            ${editable ? "" : "disabled"}>

                            ${selectOptions(
                                scopes[key],
                                role.scope[key]
                            )}
                        </select>
                    </label>
                `).join("")}
            </div>
        `;

        const fieldContent = `
            <div class="fg">
                ${["phone", "email", "address"].map(key => `
                    <label class="fl">
                        <span>${esc(key)}</span>

                        <select
                            class="in"
                            data-chg="cloudField"
                            data-r="${esc(role.id)}"
                            data-k="${key}"
                            ${editable ? "" : "disabled"}>

                            ${selectOptions(
                                fields,
                                role.fields[key]
                            )}
                        </select>
                    </label>
                `).join("")}
            </div>
        `;

        return heading
            + roleButtons
            + `<p class="mut">${esc(role.desc || "")}</p>`
            + `<div class="inf" style="margin:12px 0">
                ${
                    state.busy
                    ? "Saving configuration..."
                    : "Configuration saved to Firestore. "
                    + "Operational permission enforcement "
                    + "is not yet connected to this editor."
                }
            </div>`
            + matrix
            + `<div class="grid">
                ${card("Data access", scopeContent, "s6")}
                ${card("Customer fields", fieldContent, "s6")}
            </div>`;
    };
})();