"use strict";

(() => {

    let state = null;

    // 1. Validasi session yang sedang aktif
    function isCurrent(request) {
        return state === request
            && sid === request.sessionId
            && window.OrionFirebase.auth.currentUser?.uid
                === request.uid
            && me()?.roleId === "admin";
    }

    // 2. Mengambil data dari Firestore
    async function loadDepartments(request) {

        try {
            const service = window.OrionFirestoreService;

            const [departments, teams, staff] =
                await Promise.all([
                    service.getCollection("departments"),
                    service.getCollection("teams"),
                    service.getCollection("staff")
                ]);

            if (!isCurrent(request)) return;

            request.departments = departments.map(x => x.data);
            request.teams = teams.map(x => x.data);
            request.staff = staff.map(x => x.data);

            request.status = "ready";

        } catch (error) {

            if (!isCurrent(request)) return;

            console.error(
                "[Firestore Departments]",
                error
            );

            request.status = "error";

        }

        if (
            isCurrent(request) &&
            parse().p === "departments"
        ) {
            render();
        }
    }

    // 3. Refresh data dari server
    ACT.refreshCloudUnits = () => {

        if (me()?.roleId !== "admin") return;

        state = null;

        render();
    };

    // 4. Mengganti sumber data tampilan Departments & Teams
    V.departments = function () {

        const uid =
            window.OrionFirebase.auth.currentUser?.uid;

        const heading = ph(
            "Departments and teams",
            "Master data from Cloud Firestore (read-only).",
            btn(
                "Refresh",
                "refreshCloudUnits",
                {},
                "x"
            )
        );

        // Session baru atau belum ada data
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

            void loadDepartments(state);
        }

        // Loading state
        if (state.status === "loading") {
            return heading + `
                <div class="card">
                    <div style="padding:24px">
                        Loading departments and teams...
                    </div>
                </div>
            `;
        }

        // Error state
        if (state.status === "error") {
            return heading + `
                <div class="err">
                    Unable to load data from Firestore.
                    Please click Refresh to retry.
                </div>
            `;
        }

        const { departments, teams, staff } = state;

        // Menampilkan nama staf berdasarkan Legacy ID
        const staffName = id =>
            staff.find(user => user.id === id)?.name || "-";

        // Daftar anggota departemen atau tim
        const members = (id, field) =>
            staff
                .filter(user =>
                    Array.isArray(user[field]) &&
                    user[field].includes(id)
                )
                .map(user => user.name)
                .join(", ") || "None";

        // 5. Tabel Departments
        const departmentTable = table(
            "cloud_departments",
            [
                {
                    k: "name",
                    l: "Name",
                    h: row => `<b class="b">${esc(row.name)}</b>`
                },
                {
                    k: "members",
                    l: "Members",
                    h: row => esc(
                        members(row.id, "depts")
                    )
                }
            ],
            departments
        );

        // 6. Tabel Teams
        const teamTable = table(
            "cloud_teams",
            [
                {
                    k: "name",
                    l: "Name",
                    h: row => `<b class="b">${esc(row.name)}</b>`
                },
                {
                    k: "leadId",
                    l: "Lead",
                    h: row => esc(
                        staffName(row.leadId)
                    )
                },
                {
                    k: "members",
                    l: "Members",
                    h: row => esc(
                        members(row.id, "teams")
                    )
                }
            ],
            teams
        );

        return heading + `
            <div class="grid">

                ${card(
                    "Departments",
                    departmentTable,
                    "s12"
                )}

                ${card(
                    "Teams",
                    teamTable,
                    "s12"
                )}

            </div>
        `;
    };

})();