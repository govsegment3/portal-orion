"use strict";

(() => {

    let state = null;

    // 1. Validate current session
    function isCurrent(request) {

        return state === request
            && sid === request.sessionId
            && window.OrionFirebase.auth.currentUser?.uid
                === request.uid
            && me()?.roleId === "admin";
    }

    // 2. Load staff and related collections
    async function loadUsers(request) {

        try {

            const service = window.OrionFirestoreService;

            const [
                staff,
                roles,
                teams,
                departments
            ] = await Promise.all([
                service.getCollection("staff"),
                service.getCollection("roles"),
                service.getCollection("teams"),
                service.getCollection("departments")
            ]);

            if (!isCurrent(request)) return;

            request.staff = staff.map(x => x.data);
            request.roles = roles.map(x => x.data);
            request.teams = teams.map(x => x.data);
            request.departments =
                departments.map(x => x.data);

            request.status = "ready";

        } catch (error) {

            if (!isCurrent(request)) return;

            console.error(
                "[Firestore Users]",
                error
            );

            request.status = "error";
        }

        if (
            isCurrent(request) &&
            parse().p === "users"
        ) {
            render();
        }
    }

    // 3. Refresh staff data
    ACT.refreshCloudUsers = () => {

        if (me()?.roleId !== "admin") return;

        state = null;

        render();
    };

    // 4. User Management view
    V.users = function () {

        const uid =
            window.OrionFirebase.auth.currentUser?.uid;

        const heading = ph(
            "Users",
            "Staff directory from Cloud Firestore (read-only).",
            btn(
                "Refresh",
                "refreshCloudUsers",
                {},
                "x"
            )
        );

        // Initialize session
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

            void loadUsers(state);
        }

        // Loading state
        if (state.status === "loading") {

            return heading + `
                <div class="card">
                    <div style="padding:24px">
                        Loading staff data...
                    </div>
                </div>
            `;
        }

        // Error state
        if (state.status === "error") {

            return heading + `
                <div class="err">
                    Unable to load staff data.
                    Please click Refresh to retry.
                </div>
            `;
        }

        const {
            staff,
            roles,
            teams,
            departments
        } = state;

        // 5. Resolve related entity names
        const roleName = id =>
            roles.find(r => r.id === id)?.name || id;

        const teamName = id =>
            teams.find(t => t.id === id)?.name || id;

        const departmentName = id =>
            departments.find(d => d.id === id)?.name || id;

        // 6. Summary
        const summary = kpis([
            [
                "Total staff",
                staff.length
            ],
            [
                "Active staff",
                staff.filter(u => u.active).length
            ],
            [
                "Inactive staff",
                staff.filter(u => !u.active).length
            ]
        ]);

        // 7. Search and filters
        const f = S.f.cloudUsers || {};

        const filtered = staff.filter(user => {

            const query =
                String(f.q || "").trim().toLowerCase();

            const searchable =
                (user.name + " " + user.id).toLowerCase();

            return searchable.includes(query)
                && (!f.rl || user.roleId === f.rl)
                && (!f.st || String(+user.active) === f.st);

        });

        const filterBar = filters(
            "cloudUsers",
            [
                {
                    t: "search",
                    n: "q",
                    l: "Search name or ID"
                },
                {
                    n: "rl",
                    l: "All roles",
                    o: roles.map(r => [r.id, r.name])
                },
                {
                    n: "st",
                    l: "Active and inactive",
                    o: [
                        ["1", "Active"],
                        ["0", "Inactive"]
                    ]
                }
            ]
        );

        // 8. User table
        const content = table(
            "cloud_users",
            [
                {
                    k: "name",
                    l: "User",
                    h: user => `
                        <div class="row">

                            ${av(user.name, "s")}

                            <div>
                                <b class="b">
                                    ${esc(user.name)}
                                </b>

                                <div class="mut sm">
                                    ${esc(user.id)}
                                </div>
                            </div>

                        </div>
                    `
                },
                {
                    k: "roleId",
                    l: "Role",
                    h: user => esc(
                        roleName(user.roleId)
                    )
                },
                {
                    k: "unit",
                    l: "Team or department",
                    h: user => esc(
                        [
                            ...user.teams.map(teamName),
                            ...user.depts.map(departmentName)
                        ].join(", ") || "-"
                    )
                },
                {
                    k: "cap",
                    l: "Interaction capacity",
                    r: 1,
                    h: user => esc(user.cap)
                },
                {
                    k: "active",
                    l: "Staff status",
                    h: user => user.active
                        ? bdg("Active", "good", 1)
                        : bdg("Inactive", "", 1)
                }
            ],
            filtered,
            {
                sort: "name",
                dir: 1,
                empty: "No users match"
            }
        );

        return heading
            + summary
            + `
                <div class="inf">
                    Staff status represents the operational
                    directory, not live Firebase Authentication
                    account status.
                </div>
            `
            + filterBar
            + content;
    };

})();