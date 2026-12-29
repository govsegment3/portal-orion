
'use strict';

/* Firestore operational dashboard */

window.OrionFirebaseDashboard = (() => {

    const original = V.dashboard;
    const originalReports = V.reports;
    const originalInterlog = V.interlog;
    const originalMonitoring = V.monitoring;

    let state = null;

    function context() {

        const { auth, db, ready } =
            window.OrionFirebase;

        const p =
            window.OrionFirebaseSession.getProfile();

        const u = me();

        if (
            !ready ||
            !p ||
            !u ||
            !p.active ||
            auth.currentUser?.uid !== p.uid ||
            p.legacyId !== u.id ||
            p.roleId !== u.roleId ||
            !['agent', 'backroom', 'supervisor']
                .includes(p.roleId)
        ) {
            throw new Error(
                'Dashboard access unavailable.'
            );
        }

        return {
            db,
            id: p.legacyId,
            role: p.roleId,
            teams: p.teams || [],
            key: JSON.stringify([
                p.uid,
                p.legacyId,
                p.roleId,
                p.teams || [],
                p.depts || []
            ])
        };
    }

    function key() {
        try {
            return context().key;
        } catch (e) {
            return null;
        }
    }

    function normalizeInteraction(o) {

        return {
            ...o,

            wait: o.acceptedAt
                ? Math.round(
                    (o.acceptedAt - o.startedAt) / 1000
                )
                : null,

            aht: o.endedAt && o.acceptedAt
                ? Math.round(
                    (o.endedAt - o.acceptedAt) / 1000
                )
                : null,

            fcr:
                o.disposition ===
                'Resolved at first contact',

            csat: null
        };
    }

    async function loadInteractions(c) {

        if (c.role === 'backroom') {
            return [];
        }

        if (c.role === 'agent') {

            const rows =
                await window.OrionFirebaseInbox.list();

            return rows.map(normalizeInteraction);
        }

        const snapshots = await Promise.all(
            c.teams.map(team =>
                c.db.collection('interactions')
                    .where('teamId', '==', team)
                    .get({ source: 'server' })
            )
        );

        const rows = new Map();

        snapshots.forEach(snapshot => {

            snapshot.forEach(doc => {

                const data = doc.data();

                if (data.source === 'pilot') {

                    rows.set(
                        doc.id,
                        normalizeInteraction({
                            ...data,
                            id: doc.id
                        })
                    );
                }
            });
        });

        return [...rows.values()];
    }

    function current() {

        const k = key();

        if (!k) {
            state = null;
            return null;
        }

        if (state?.key !== k) {

            state = {
                key: k,
                status: 'idle',
                customers: [],
                tickets: [],
                interactions: [],
                error: ''
            };
        }

        return state;
    }

    async function load(s) {

        if (!s || s.status === 'loading') return;

        s.status = 'loading';
        s.error = '';

        try {

            const c = context();

            const [
                customers,
                tickets,
                interactions
            ] = await Promise.all([

                window.OrionFirebaseCustomers.list(),

                window.OrionFirebaseTickets.getTickets(),

                loadInteractions(c)
            ]);

            if (
                state !== s ||
                key() !== s.key
            ) {
                return;
            }

            s.customers = customers;
            s.tickets = tickets;
            s.interactions = interactions;
            s.status = 'ready';

        } catch (error) {

            if (
                state !== s ||
                key() !== s.key
            ) {
                return;
            }

            s.error = error.message;
            s.status = 'error';

            console.error(
                '[Orion Firebase] Dashboard:',
                error
            );
        }

        if (
            state === s &&
            key() === s.key &&
            me() &&
            [
    'dashboard',
    'reports',
    'interlog',
    'monitoring'
].includes(parse().p)
        ) {
            render();
        }
    }

    function refreshDashboard() {

        const s = current();

        if (!s) return;

        load(s);

        render();
    }

    ACT.refreshFirebaseDashboard =
        refreshDashboard;

    V.dashboard = (id, u) => {

        if (u.roleId === 'admin') {

            return `
                <div class="mut sm"
                     style="margin-bottom:12px">
                    Admin overview: hybrid data.
                </div>
            ` + original(id, u);
        }

        const s = current();

        if (!s) {
            return ph(
                'Dashboard',
                'Dashboard access unavailable.'
            );
        }

        if (
            s.status === 'idle' ||
            (
                curPage !== 'dashboard' &&
                s.status === 'ready'
            )
        ) {
            load(s);
        }

        const message =
            s.status === 'ready'
                ? 'Data source: Cloud Firestore — pilot tickets and interactions'
                : s.status === 'error'
                    ? s.error
                    : 'Loading dashboard from Firebase...';

        const toolbar = `
            <div class="row"
                 style="margin-bottom:12px">

                <span class="mut sm">
                    ${esc(message)}
                </span>

                <span class="sp"></span>

                ${btn(
                    'Refresh',
                    'refreshFirebaseDashboard'
                )}

            </div>
        `;

        if (s.status !== 'ready') {

            return toolbar + empty(
                s.status === 'error'
                    ? 'Unable to load dashboard'
                    : 'Loading dashboard'
            );
        }

        const oldInts = Q.ints;
        const oldTickets = Q.tickets;
        const oldQA = DB.qa;

        try {

            Q.ints = () => s.interactions;
            Q.tickets = () => s.tickets;

            // QA has not been migrated.
            DB.qa = [];

            const html =
                window.OrionFirebaseCustomers.withRows(
                    s.customers,
                    () => original(id, u),
                    s.tickets,
                    s.interactions
                );

            return toolbar + html

                .replace(
                    'Current status',
                    'Current status (local)'
                )

                .replace(
                    'Agent availability',
                    'Agent availability (local/demo)'
                )

                .replace(
                    'Requests to approve',
                    'Requests to approve (demo)'
                )

                .replace(
                    'QA performance',
                    'QA performance (not migrated)'
                )

                .replace(
                    'QA score',
                    'QA score (not migrated)'
                )

                .replace(
                    'Customer satisfaction',
                    'Customer satisfaction (not collected)'
                )

                .replace(
                    'Last 30 days',
                    'All accessible records'
                );

        } finally {

            Q.ints = oldInts;
            Q.tickets = oldTickets;
            DB.qa = oldQA;
        }
    };


V.reports = (id, u) => {

    if (
        u.roleId !== 'supervisor' ||
        !can('reports', 'view')
    ) {
        return ph(
            'Reports and analytics',
            'Report access unavailable.'
        );
    }

    const s = current();

    if (!s) {
        return ph(
            'Reports and analytics',
            'Firebase session unavailable.'
        );
    }

    if (
        s.status === 'idle' ||
        (
            curPage !== 'reports' &&
            s.status === 'ready'
        )
    ) {
        load(s);
    }

    const message =
        s.status === 'ready'
            ? 'Data source: Cloud Firestore — pilot operational reports'
            : s.status === 'error'
                ? s.error
                : 'Loading reports from Firebase...';

    const toolbar = `
        <div class="row"
             style="margin-bottom:12px">

            <span class="mut sm">
                ${esc(message)}
            </span>

            <span class="sp"></span>

            ${btn(
                'Refresh',
                'refreshFirebaseDashboard'
            )}

        </div>
    `;

    if (s.status !== 'ready') {

        return toolbar + empty(
            s.status === 'error'
                ? 'Unable to load reports'
                : 'Loading reports'
        );
    }

    const oldInts = Q.ints;
    const oldTickets = Q.tickets;
    const oldQA = DB.qa;

    try {

        Q.ints = () => s.interactions;
        Q.tickets = () => s.tickets;

        DB.qa = [];

        const html =
            window.OrionFirebaseCustomers.withRows(
                s.customers,
                () => originalReports(id, u),
                s.tickets,
                s.interactions
            );

        return toolbar + html

            .replace(
                'QA performance',
                'QA performance (not migrated)'
            )

            .replace(
                'Saved reports',
                'Saved reports (browser only)'
            );

    } finally {

        Q.ints = oldInts;
        Q.tickets = oldTickets;
        DB.qa = oldQA;

    }
};


function operationalView(page, originalView, id, u) {

    if (
        u.roleId !== 'supervisor' ||
        !can(page, 'view')
    ) {
        return ph(
            'Access unavailable',
            'Supervisor access required.'
        );
    }

    const s = current();

    if (!s) {
        return ph(
            'Access unavailable',
            'Firebase session unavailable.'
        );
    }

    if (
        s.status === 'idle' ||
        (
            curPage !== page &&
            s.status === 'ready'
        )
    ) {
        load(s);
    }

    const message =
        s.status === 'ready'
            ? 'Data source: Cloud Firestore — pilot interactions'
            : s.status === 'error'
                ? s.error
                : 'Loading interactions from Firebase...';

    const toolbar = `
        <div class="row"
             style="margin-bottom:12px">

            <span class="mut sm">
                ${esc(message)}
            </span>

            <span class="sp"></span>

            ${btn(
                'Refresh',
                'refreshFirebaseDashboard'
            )}

        </div>
    `;

    if (s.status !== 'ready') {

        return toolbar + empty(
            s.status === 'error'
                ? 'Unable to load interactions'
                : 'Loading interactions'
        );
    }

    const oldInts = Q.ints;
    const oldTickets = Q.tickets;

    try {

        Q.ints = () => s.interactions;
        Q.tickets = () => s.tickets;

        const html =
            window.OrionFirebaseCustomers.withRows(
                s.customers,
                () => originalView(id, u),
                s.tickets,
                s.interactions
            );

        return toolbar + html.replace(
            'Updates automatically while this page is open',
            'Firestore pilot: click Refresh to update. Agent presence is local/demo.'
        );

    } finally {

        Q.ints = oldInts;
        Q.tickets = oldTickets;

    }
}


V.interlog = (id, u) => {

    return operationalView(
        'interlog',
        originalInterlog,
        id,
        u
    );

};


V.monitoring = (id, u) => {

    return operationalView(
        'monitoring',
        originalMonitoring,
        id,
        u
    );

};


// Export interaction log using Firebase customer names.

const originalExportInteractions = ACT.expI;

ACT.expI = () => {

    const s = current();

    if (
        !s ||
        s.status !== 'ready' ||
        parse().p !== 'interlog' ||
        !can('interlog', 'export')
    ) {
        return;
    }

    window.OrionFirebaseCustomers.withRows(
        s.customers,
        () => originalExportInteractions(),
        s.tickets,
        s.interactions
    );

};


// Observe Firebase interaction in read-only mode.

const originalObserve = ACT.observe;

ACT.observe = d => {

    if (
        !['interlog', 'monitoring', 'dashboard']
            .includes(parse().p)
    ) {
        return originalObserve?.(d);
    }

    const s = current();

    if (
        !s ||
        s.status !== 'ready' ||
        !can('conversation', 'view')
    ) {
        toast('Conversation access unavailable.', 1);
        return;
    }

    const o = s.interactions.find(
        x => x.id === d.id
    );

    if (!o) {
        toast('Interaction not found.', 1);
        return;
    }

    const customer = s.customers.find(
        x => x.id === o.customerId
    );

    push({
        k: 'drawer',
        title: 'Interaction',

        html: head(
            o.id,
            esc(customer?.name || o.customerId)
        ) + `
            <div class="lb">

                <h3>${esc(o.subject)}</h3>

                <p class="mut">
                    Agent: ${esc(uname(o.agentId))}
                </p>

                <p class="mut">
                    Status: ${esc(o.status)}
                </p>

                <p class="mut">
                    Outcome:
                    ${esc(o.disposition || '-')}
                </p>

                <hr>

                <h3>Conversation history</h3>

                ${(o.messages || []).map(m => `
                    <div class="card"
                         style="padding:12px;margin:10px 0">

                        <b>
                            ${esc(
                                m.from === 'customer'
                                    ? customer?.name || 'Customer'
                                    : uname(m.by)
                            )}
                        </b>

                        <div class="mut sm">
                            ${esc(m.from)}
                            · ${F.dt(m.at)}
                        </div>

                        <p class="pre">
                            ${esc(m.text || '')}
                        </p>

                    </div>
                `).join('')}

            </div>
        `
    });
};


// Avoid displaying demo interactions in the agent drawer.

const originalAgentDetails = ACT.agentD;

ACT.agentD = d => {

    if (
        !['dashboard', 'monitoring']
            .includes(parse().p)
    ) {
        return originalAgentDetails?.(d);
    }

    const s = current();

    if (
        !s ||
        s.status !== 'ready' ||
        !can('monitoring', 'view')
    ) {
        return;
    }

    const agent = Q.agents().find(
        a => a.id === d.id
    );

    if (!agent) {
        toast('Agent outside your teams.', 1);
        return;
    }

    const rows = s.interactions.filter(
        o => o.agentId === agent.id
    );

    const m = metrics(today(rows));

    push({
        k: 'drawer',
        title: 'Agent',

        html: head(
            agent.name,
            'Firestore operational summary'
        ) + `
            <div class="lb">

                ${kpis([
                    ['Incoming today', m.total],
                    ['Handled today', m.handled],
                    ['Pending', m.pending],
                    ['Service level', F.pct(m.sl)],
                    [
                        'AHT',
                        m.aht ? F.dur(m.aht) : '-'
                    ]
                ])}

                <h3>Current interactions</h3>

                ${rows.filter(
                    o => [
                        'queued',
                        'active',
                        'pending'
                    ].includes(o.status)
                ).map(o => `
                    <div class="row"
                         style="padding:10px 0">

                        <span class="sp">
                            ${esc(o.subject)}
                        </span>

                        ${bdg(...intSt(o))}

                        ${btn(
                            'Observe',
                            'observe',
                            { id: o.id },
                            'x'
                        )}

                    </div>
                `).join('') || empty(
                    'No active interactions'
                )}

                <p class="mut sm">
                    Shared agent presence is not migrated yet.
                </p>

            </div>
        `
    });

};



    window.OrionFirebase.auth
        ?.onAuthStateChanged(() => {

            if (
                state &&
                state.key !== key()
            ) {
                state = null;
            }
        });

    return {
        refresh: refreshDashboard
    };

})();
