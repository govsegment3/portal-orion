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

    // 2. Load roles dan staff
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
                    order.indexOf(a.id) - order.indexOf(b.id)
                );

            request.staff = staff.map(item => item.data);

            request.selectedRole =
                request.roles[0]?.id;

            request.status = "ready";

        } catch (error) {

            if (!isCurrent(request)) return;

            console.error(
                "[Firestore Roles]",
                error
            );

            request.status = "error";
        }

        if (
            isCurrent(request) &&
            parse().p === "roles"
        ) {
            render();
        }
    }

    // 3. Refresh roles
    ACT.refreshCloudRoles = () => {

        if (me()?.roleId !== "admin") return;

        state = null;

        render();
    };

    // 4. Select role
    ACT.selectCloudRole = data => {

        if (!state || state.status !== "ready") return;

        if (!isCurrent(state)) return;

        if (
            !state.roles.some(role => role.id === data.id)
        ) return;

        state.selectedRole = data.id;

        render();
    };

    // 5. Roles view
    V.roles = function () {

        const uid =
            window.OrionFirebase.auth.currentUser?.uid;

        const heading = ph(
            "Roles and permissions",
            "Role configuration from Cloud Firestore (read-only).",
            btn(
                "Refresh",
                "refreshCloudRoles",
                {},
                "x"
            )
        );

        if (
            !state ||
            state.sessionId !== sid ||
            state.uid !== uid
        ) {

            state = {
                sessionId: sid,
                uid,
                status: "loading"
            };

            void loadRoles(state);
        }

        // Loading
        if (state.status === "loading") {

            return heading + `
                <div class="card">
                    <div style="padding:24px">
                        Loading roles and permissions...
                    </div>
                </div>
            `;
        }

        // Error
        if (state.status === "error") {

            return heading + `
                <div class="err">
                    Unable to load roles.
                    Please click Refresh to retry.
                </div>
            `;
        }

        const { roles, staff } = state;

        const role =
            roles.find(r => r.id === state.selectedRole)
            || roles[0];

        if (!role) {
            return heading + `
                <div class="empty">No roles available.</div>
            `;
        }

        // 6. Role selection buttons
        const roleButtons = `
            <div class="filters">

                ${roles.map(item => {

                    const total = staff.filter(
                        user => user.roleId === item.id
                    ).length;

                    return `
                        <button
                            class="btn ${
                                item.id === role.id ? "p" : ""
                            }"
                            data-act="selectCloudRole"
                            data-id="${esc(item.id)}">

                            ${esc(item.name)} (${total})

                        </button>
                    `;

                }).join("")}

            </div>
        `;

        // 7. Permission matrix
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

                                ${ACTIONS.map(action => `
                                    <td>
                                        <input
                                            type="checkbox"
                                            disabled
                                            ${
                                                role.perms[module[0]]
                                                    ?.includes(action)
                                                    ? "checked"
                                                    : ""
                                            }
                                            aria-label="${
                                                esc(
                                                    module[1]
                                                    + ": "
                                                    + action
                                                )
                                            }">
                                    </td>
                                `).join("")}

                            </tr>
                        `).join("")}

                    </tbody>

                </table>

            </div>
        `;

        // 8. Data scope
        const scopeLabels = {
            none: "None",
            own: "Own only",
            team: "Own teams",
            dept: "Own departments",
            all: "All"
        };

        const scopeContent = `
            <div class="fg">

                ${["interactions", "tickets", "tasks"]
                    .map(key => `
                        <label class="fl">

                            <span>
                                ${esc(
                                    key[0].toUpperCase()
                                    + key.slice(1)
                                )}
                            </span>

                            <input
                                class="in"
                                disabled
                                value="${
                                    esc(
                                        scopeLabels[role.scope[key]]
                                        || role.scope[key]
                                        || "-"
                                    )
                                }">

                        </label>
                    `).join("")}

            </div>
        `;

        // 9. Customer field permissions
        const fieldLabels = {
            full: "Visible",
            mask: "Partly masked",
            hide: "Hidden"
        };

        const fieldContent = `
            <div class="fg">

                ${["phone", "email", "address"]
                    .map(key => `
                        <label class="fl">

                            <span>
                                ${esc(
                                    key[0].toUpperCase()
                                    + key.slice(1)
                                )}
                            </span>

                            <input
                                class="in"
                                disabled
                                value="${
                                    esc(
                                        fieldLabels[role.fields[key]]
                                        || role.fields[key]
                                        || "-"
                                    )
                                }">

                        </label>
                    `).join("")}

            </div>
        `;

        // 10. Final rendering
        return heading
            + roleButtons
            + `<p class="mut">${esc(role.desc)}</p>`
            + `
                <div class="inf" style="margin:12px 0">
                    Staff counts include inactive staff.
                    Role configuration is read-only.
                </div>
            `
            + matrix
            + `
                <div class="grid">

                    ${card(
                        "Data access",
                        scopeContent,
                        "s6"
                    )}

                    ${card(
                        "Customer fields",
                        fieldContent,
                        "s6"
                    )}

                </div>
            `;
    };

})();