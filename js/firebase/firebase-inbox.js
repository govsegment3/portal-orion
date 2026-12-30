'use strict';

window.OrionFirebaseInbox = (() => {

    const channels = [
        'whatsapp', 'email', 'fbm',
        'fbc', 'igdm', 'igc', 'web'
    ];

    const categories = [
        'Delivery', 'Billing', 'Product',
        'Returns', 'Account', 'General'
    ];

    const outcomes = [
    "Resolved at first contact",
    "Ticket created",
    "No customer response"
    ];

    function context() {

        const { auth, db, ready } = window.OrionFirebase;
        const p = window.OrionFirebaseSession.getProfile();
        const u = me();

        if (
            !ready ||
            !p ||
            !u ||
            !p.active ||
            auth.currentUser?.uid !== p.uid ||
            p.legacyId !== u.id ||
            p.roleId !== 'agent' ||
            u.roleId !== 'agent' ||
            !can('inbox', 'view')
        ) {
            throw new Error('Inbox access unavailable.');
        }

        return {
            db,
            id: p.legacyId,
            teams: p.teams || [],
            key: JSON.stringify([
                p.uid,
                p.legacyId,
                p.teams || []
            ])
        };
    }

    function check(c) {

        if (context().key !== c.key) {
            throw new Error('Session changed.');
        }
    }

    function text(v, max) {

        const s = String(v || '').trim();

        if (!s || s.length > max) {
            throw new Error(
                'Invalid text (max ' + max + ' characters).'
            );
        }

        return s;
    }

    // Read interactions

    async function list() {

        const c = context();

        const snap = await c.db
            .collection('interactions')
            .where('agentId', '==', c.id)
            .get({ source: 'server' });

        check(c);

        return snap.docs.map(doc => {

            const d = doc.data();

            if (
                d.id !== doc.id ||
                d.source !== 'pilot' ||
                !Array.isArray(d.messages) ||
                !d.messages.length
            ) {
                throw new Error('Invalid pilot interaction.');
            }

            return {
                ...d,
                tags: [],
                sub: '',
                ticketId: d.ticketId || null,

                wait: d.acceptedAt
                    ? Math.round(
                        (d.acceptedAt - d.startedAt) / 1000
                    )
                    : null,

                aht: d.endedAt
                    ? Math.round(
                        (d.endedAt - d.acceptedAt) / 1000
                    )
                    : null
            };
        });
    }

    // Create test interaction

    async function create(p) {

        const c = context();

        if (
            !can('inbox', 'edit') ||
            !c.teams.length ||
            !p.channel || (me().channels?.length && !me().channels.includes(p.channel))
        ) {
            throw new Error('Invalid channel or team.');
        }

        const ch=await c.db.collection('channels').doc(p.channel).get({source:'server'});
        if(!ch.exists||ch.data().enabled!==true||ch.data().kind==='voice'||p.channel==='voice')throw Error('Channel unavailable.');
        const customers =
            await window.OrionFirebaseCustomers.list();

        check(c);

        if (!customers.some(x => x.id === p.customerId)) {
            throw new Error('Customer unavailable.');
        }

        const id = 'INT-' +
            c.db.collection('interactions').doc().id;

        const at = Date.now();

        await c.db
            .collection('interactions')
            .doc(id)
            .set({

                id,

                source: 'pilot',

                agentId: c.id,
                teamId: c.teams[0],

                customerId: p.customerId,
                channel: p.channel,

                subject: text(p.subject, 200),

                status: 'queued',

                startedAt: at,
                acceptedAt: null,
                endedAt: null,

                category: '',
                disposition: '',

                messages: [{
                    from: 'customer',
                    by: '',
                    text: text(p.message, 2000),
                    at
                }]

            });

        check(c);

        return id;
    }

    // Interaction lifecycle

    async function change(id, action, p = {}) {

        const c = context();

        if (
            !can('inbox', 'edit') ||
            !/^INT-[A-Za-z0-9]{20}$/.test(id)
        ) {
            throw new Error('Interaction update denied.');
        }

        const ref = c.db
            .collection('interactions')
            .doc(id);

        await c.db.runTransaction(async tr => {

            const snap = await tr.get(ref);

            check(c);

            if (!snap.exists) {
                throw new Error('Interaction not found.');
            }

            const o = snap.data();
            const at = Date.now();

            if (
                o.agentId !== c.id ||
                o.source !== 'pilot'
            ) {
                throw new Error('Access denied.');
            }

            let patch;

            if (
                action === 'accept' &&
                o.status === 'queued'
            ) {

                patch = {
                    status: 'active',
                    acceptedAt: at
                };

            } else if (
                ['active', 'pending'].includes(o.status)
            ) {

                if (action === 'park') {

                    patch = {
                        status: o.status === 'active'
                            ? 'pending'
                            : 'active'
                    };

                } else if (
                    action === 'reply' ||
                    action === 'note'
                ) {

                    if (o.messages.length >= 50) {
                        throw new Error(
                            'Pilot message limit reached.'
                        );
                    }

                    patch = {

                        messages: [
                            ...o.messages,
                            {
                                from: action === 'note'
                                    ? 'note'
                                    : 'agent',

                                by: c.id,

                                text: text(p.text, 2000),

                                at
                            }
                        ]

                    };

                } else if (
                    action === 'end' &&
                    !!p.categoryId &&
                    outcomes.includes(p.disposition)

                    && (
                    p.disposition !== "Ticket created"
                    || !!o.ticketId
                    )
                ) {

                    const cat=await tr.get(c.db.collection('categories').doc(p.categoryId));
                    if(!cat.exists)throw Error('Category unavailable.');
                    patch = {
                        status: 'ended',
                        endedAt: at,
                        category: cat.data().name,
                        categoryId: p.categoryId,
                        disposition: p.disposition
                    };
                }
            }

            if (!patch) {
                throw new Error(
                    'Action is not valid for this interaction.'
                );
            }

            tr.update(ref, patch);

        });

        check(c);
    }

    // Read interaction history for Customer Journey

async function listForJourney() {

    const { auth, db, ready } = window.OrionFirebase;

    const p = window.OrionFirebaseSession.getProfile();

    const u = me();

    if (
        !ready ||
        !p ||
        !u ||
        !p.active ||
        auth.currentUser?.uid !== p.uid ||
        p.legacyId !== u.id ||
        p.roleId !== u.roleId
    ) {
        throw new Error('Invalid session.');
    }

    // Agent only reads own interactions

    if (p.roleId === 'agent') {
        return list();
    }

    // Supervisor reads interactions within assigned teams

    if (
        p.roleId !== 'supervisor' ||
        !can('journey', 'view')
    ) {
        return [];
    }

    const snapshots = await Promise.all(

        (p.teams || []).map(teamId =>

            db.collection('interactions')

                .where('teamId', '==', teamId)

                .get({ source: 'server' })

        )

    );

    const latest =
        window.OrionFirebaseSession.getProfile();

    if (
        auth.currentUser?.uid !== p.uid ||
        latest?.roleId !== p.roleId ||
        latest?.legacyId !== p.legacyId ||
        JSON.stringify(latest?.teams || []) !==
            JSON.stringify(p.teams || [])
    ) {
        throw new Error('Session changed.');
    }

    const rows = new Map();

    snapshots.forEach(snapshot => {

        snapshot.docs.forEach(doc => {

            const d = doc.data();

            if (d.source !== 'pilot') return;

            rows.set(doc.id, {

                id: doc.id,
                customerId: d.customerId,
                channel: d.channel,
                subject: d.subject,

                agentId: d.agentId,
                teamId: d.teamId,

                status: d.status,

                startedAt: d.startedAt,
                acceptedAt: d.acceptedAt,
                endedAt: d.endedAt,

                category: d.category,
                disposition: d.disposition,

                wait: d.acceptedAt

                    ? Math.round(
                        (d.acceptedAt - d.startedAt) / 1000
                    )

                    : null,

                aht: d.endedAt

                    ? Math.round(
                        (d.endedAt - d.acceptedAt) / 1000
                    )

                    : null,

                fcr:
                    d.disposition === 'Resolved at first contact'

            });

        });

    });

    return [...rows.values()];
}


return {
    context,
    list,
    create,
    change,
    listForJourney,
    channels,
    categories,
    outcomes
};

})();


// ======================================================
// FIREBASE INBOX VIEW
// ======================================================

window.OrionFirebaseInboxView = (() => {

    const api = window.OrionFirebaseInbox;
    const legacy = V.inbox;

    let state = null;
    let busy = false;

    const key = () => {
        try {
            return api.context().key;
        } catch (e) {
            return null;
        }
    };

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
                rows: [],
                customers: [],
                error: ''
            };

        }

        return state;
    }

    // Load Firebase data

    async function load(s) {

        if (!s || s.status === 'loading') return;

        s.status = 'loading';
        s.rows = [];
        s.customers = [];

        try {

           const [rows, customers, tickets] = await Promise.all([

    api.list(),

    window.OrionFirebaseCustomers.list(true),

    window.OrionFirebaseTickets.getTickets()

]);

            if (state !== s || key() !== s.key) return;

            s.rows = rows;
            s.customers = customers;
            s.tickets = tickets;
            s.status = 'ready';

        } catch (e) {

            if (state !== s || key() !== s.key) return;

            s.error = e.message;
            s.status = 'error';
        }

        if (
            state === s &&
            key() === s.key &&
            me()
        ) {
            render();
        }
    }

    function refreshInbox() {

        const s = current();

        if (s) load(s);
    }

    ACT.refreshFirebaseInbox = refreshInbox;

    // Connect existing Inbox UI

    V.inbox = (id, u) => {

        const s = current();

        if (!s) {
            return ph(
                'Inbox',
                'Pilot Inbox is available to Agent only.'
            );
        }

        if (s.status === 'idle') {
            load(s);
        }

        if (s.status !== 'ready') {

            return ph(
                'Inbox',

                s.status === 'error'
                    ? s.error
                    : 'Loading from Firestore...',

                btn('Refresh', 'refreshFirebaseInbox')
            );
        }

        const q = Q.ints;

        Q.ints = () => s.rows;

        try {

            const html =
                window.OrionFirebaseCustomers.withRows(

                    s.customers,

                    () => legacy(id, u),

                    s.tickets || [],

                    s.rows

                );

            return html

                .replace(
                    'Inbox</h1>',
                    'Inbox <span class="mut sm">· Firestore pilot</span></h1>'
                )

                .replace(
                    '>Simulate</button>',
                    '>Simulate test</button>' +
                    btn(
                        'Refresh',
                        'refreshFirebaseInbox',
                        {},
                        'x'
                    )
                )

                .replace(
                    'class="ibx ',
                    'class="ibx firebase-inbox '
                );

        } finally {

            Q.ints = q;

        }
    };

    // Simulate incoming interaction

    ACT.simulate = async () => {

        const s = current();

        if (!s || s.status !== 'ready' || busy) return;
        try{await window.OrionCloudCatalog.refreshOperational();}catch(e){toast(e.message,1);return;}
        if(current()!==s)return;
        const options=DB.channels.filter(c=>c.enabled&&c.kind!=='voice'&&c.id!=='voice'&&(!me().channels?.length||me().channels.includes(c.id))).map(c=>[c.id,c.name]);
        if(!options.length){toast('No enabled channel assigned.',1);return;}
        formModal(

            'Simulate incoming test',

            'firebaseInboxCreate',

            [

                {
                    l: 'Customer',
                    n: 'customerId',
                    t: 'select',
                    req: 1,
                    ph: 'Choose test customer',
                    o: s.customers.map(
                        c => [c.id, c.name]
                    ),
                    w: 1
                },

                {
                    l: 'Channel',
                    n: 'channel',
                    t: 'select',
                    o: options,
                    v: options[0][0]
                },

                {
                    l: 'Subject',
                    n: 'subject',
                    req: 1,
                    w: 1
                },

                {
                    l: 'Test customer message',
                    n: 'message',
                    t: 'area',
                    req: 1,
                    w: 1
                }

            ],

            {
                save: 'Create test interaction',

                sub: 'Simulation only — no external message is received or sent.'
            }
        );
    };

    // Execute Firebase actions

    async function act(fn, success, onDone) {

        if (busy) return;

        busy = true;

        const k = key();
        const route = location.hash;

        try {

            const result = await fn();

            if (
                key() !== k ||
                location.hash !== route
            ) return;

            if (onDone) onDone(result);

            toast(success);

            refreshInbox();

        } catch (e) {

            toast(e.message, 1);

        } finally {

            busy = false;

        }
    }

    FORMS.firebaseInboxCreate = p => act(

        () => api.create(p),

        'Test interaction saved',

        id => {

            pop();

            S.tab.ibx = 'mine';

            go('#/inbox/' + id);

        }

    );

    // Accept interaction

    ACT.accept = d => act(

        () => api.change(d.id, 'accept'),

        'Interaction accepted',

        () => {
            S.tab.ibx = 'mine';
        }

    );

    // Pending and Resume

    ACT.park = d => act(

        () => api.change(d.id, 'park'),

        'Interaction status updated',

        () => {
            S.tab.ibx = 'mine';
        }

    );

    // Reply and internal notes

    FORMS.reply = (p, d) => act(

        () => api.change(
            d.id,
            S.note ? 'note' : 'reply',
            p
        ),

        'Message saved to Firestore (simulation)',

        () => {

            S.draft[d.id] = '';

            S.stick = true;

        }

    );

    // End interaction

    ACT.endM = async d => {
        const s=current();
        try{await window.OrionCloudCatalog.refreshOperational();}catch(e){toast(e.message,1);return;}
        if(!s||current()!==s)return;
        formModal(

        'End interaction',

        'firebaseInboxEnd',

        [

            {
                l: 'Category',
                n: 'categoryId',
                t: 'select',
                req: 1,
                ph: 'Choose category',
                o: DB.categories.map(c=>[c.id,c.name])
            },

            {
                l: 'Outcome',
                n: 'disposition',
                t: 'select',
                req: 1,
                ph: 'Choose outcome',
                o: api.outcomes
            }

        ],

        {
            d: { id: d.id },
            save: 'End interaction'
        }

    );

    };

    FORMS.firebaseInboxEnd = (p, d) => act(

        () => api.change(d.id, 'end', p),

        'Interaction ended',

        () => {

            pop();

            S.tab.ibx = 'ended';

        }

    );

    // Prevent unmigrated demo actions

    const unavailable = () => toast(
        'Not migrated in the Inbox pilot yet.',
        1
    );

    ACT.transferM = unavailable;
    ACT.untag = unavailable;
    ACT.callT = unavailable;

    CHG.cat = unavailable;
    CHG.sub = unavailable;
    CHG.tag = unavailable;
    CHG.attach = unavailable;

    FORMS.transfer = unavailable;
    FORMS.endInt = unavailable;

    // Sidebar Inbox badge

    function badge(u) {

        const s = current();

        if (!s) return 0;

        if (s.status === 'idle') {
            load(s);
        }

        return s.status === 'ready'

            ? s.rows.filter(o =>

                o.agentId === u.id &&
                o.status === 'queued'

            ).length

            : 0;
    }

    window.OrionFirebase.auth?.onAuthStateChanged(() => {

        if (
            state &&
            state.key !== key()
        ) {
            state = null;
        }

    });

    return {
        badge,
        refresh: refreshInbox
    };

})();
