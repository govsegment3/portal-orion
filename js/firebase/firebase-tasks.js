'use strict';

window.OrionFirebaseTasks = (() => {

    const idOK = /^TSK-[A-Za-z0-9]{20}$/;
    const priorities = ['Low', 'Medium', 'High', 'Urgent'];

    function context() {

        const { auth, db, ready } = window.OrionFirebase;

        const u = me();
        const p = window.OrionFirebaseSession.getProfile();

        if (
            !ready ||
            !u ||
            !p ||
            !p.active ||
            auth.currentUser?.uid !== p.uid ||
            p.legacyId !== u.id ||
            p.roleId !== u.roleId ||
            !['agent', 'backroom', 'supervisor'].includes(p.roleId) ||
            !can('tasks', 'view')
        ) {
            throw new Error('Task access unavailable.');
        }

        return {
            db,
            uid: p.uid,
            id: p.legacyId,
            role: p.roleId,
            teams: p.teams || [],
            depts: p.depts || [],
            key: JSON.stringify([
                p.uid,
                p.legacyId,
                p.roleId,
                p.teams || [],
                p.depts || []
            ])
        };
    }

    function check(c) {
        if (context().key !== c.key) {
            throw new Error('Your session changed.');
        }
    }

    // Read tasks from Firestore

    async function list() {

        const c = context();
        const col = c.db.collection('tasks');

        const queries = [
            col.where('ownerId', '==', c.id),
            col.where('createdBy', '==', c.id)
        ];

        if (c.role === 'supervisor') {
            for (const team of c.teams) {
                queries.push(
                    col.where('teamId', '==', team)
                );
            }
        }

        const snapshots = await Promise.all(
            queries.map(q => q.get({ source: 'server' }))
        );

        check(c);

        const rows = new Map();

        for (const snapshot of snapshots) {
            for (const doc of snapshot.docs) {

                const t = doc.data();

                if (!idOK.test(doc.id) || t.id !== doc.id) {
                    throw new Error('Invalid task document.');
                }

                rows.set(doc.id, t);
            }
        }

        return [...rows.values()];
    }

    // Get eligible task owners

    async function owners() {

        const c = context();

        const result = [{
            id: c.id,
            name: 'Me',
            teamId: c.role === 'agent'
                ? (c.teams[0] || '')
                : ''
        }];

        if (
            c.role !== 'supervisor' ||
            !can('tasks', 'assign')
        ) {
            return result;
        }

        const ids = [...new Set(
            DB.users
                .filter(u =>
                    u.roleId === 'agent' &&
                    u.teams.some(t => c.teams.includes(t))
                )
                .map(u => u.id)
        )];

        const found = await Promise.all(

            ids.map(async id => {

                try {

                    const doc = await c.db
                        .collection('staff')
                        .doc(id)
                        .get({ source: 'server' });

                    if (!doc.exists) return null;

                    const p = doc.data();

                    const teamId = c.teams.find(
                        t => p.teams?.includes(t)
                    );

                    return (
                        p.active === true &&
                        p.roleId === 'agent' &&
                        teamId
                    )
                        ? {
                            id,
                            name: p.name,
                            teamId
                        }
                        : null;

                } catch (e) {

                    if (e.code === 'permission-denied') {
                        return null;
                    }

                    throw e;
                }
            })
        );

        check(c);

        return result.concat(found.filter(Boolean));
    }

    // Create new task

    async function create(p) {

        const c = context();

        if (!can('tasks', 'create')) {
            throw new Error('Task creation denied.');
        }

        const title = String(p.title || '').trim();
        const notes = String(p.notes || '').trim();
        const dueAt = +new Date(p.dueAt);
        const priority = p.priority;

        if (
            !title ||
            title.length > 200 ||
            notes.length > 2000 ||
            !Number.isSafeInteger(dueAt) ||
            dueAt <= Date.now() ||
            !priorities.includes(priority)
        ) {
            throw new Error(
                'Enter a valid title, future due date and priority.'
            );
        }

        const allowed = await owners();

        const owner = allowed.find(
            x => x.id === (p.ownerId || c.id)
        );

        if (!owner) {
            throw new Error('Selected owner is unavailable.');
        }

        let customerId = p.customerId || '';
        let refId = p.refId || '';

        // Validate related ticket

        if (refId) {

            if (!/^TCK-[A-Za-z0-9]{20}$/.test(refId)) {
                throw new Error(
                    'Only Firebase tickets can be linked.'
                );
            }

            const tickets =
                await window.OrionFirebaseTickets.getTickets();

            const t = tickets.find(
                x => x.id === refId
            );

            if (
                !t ||
                (
                    owner.id !== c.id &&
                    t.createdBy !== owner.id
                )
            ) {
                throw new Error(
                    'Ticket unavailable to the selected owner.'
                );
            }

            if (
                customerId &&
                customerId !== t.customerId
            ) {
                throw new Error(
                    'Customer must match the selected ticket.'
                );
            }

            customerId = t.customerId;
        }

        // Validate customer

        if (customerId) {

            const customers =
                await window.OrionFirebaseCustomers.list();

            if (!customers.some(x => x.id === customerId)) {
                throw new Error('Customer unavailable.');
            }
        }

        check(c);

        const id = 'TSK-' +
            c.db.collection('tasks').doc().id;

        const at = Date.now();

        if (dueAt <= at) {
            throw new Error('Due time has already passed.');
        }

        await c.db.collection('tasks').doc(id).set({

            id,
            title,
            notes,

            ownerId: owner.id,
            teamId: owner.teamId,

            refId,
            customerId,

            dueAt,
            priority,

            status: 'Open',

            createdBy: c.id,
            createdAt: at,

            updatedAt: at,
            updatedBy: c.id

        });

        check(c);

        return id;
    }

    // Update task status

    async function setStatus(id, status) {

        const c = context();

        if (
            !can('tasks', 'edit') ||
            !idOK.test(id) ||
            !['Open', 'Done'].includes(status)
        ) {
            throw new Error('Task update denied.');
        }

        const ref = c.db
            .collection('tasks')
            .doc(id);

        await c.db.runTransaction(async tr => {

            const doc = await tr.get(ref);

            check(c);

            if (!doc.exists) {
                throw new Error('Task not found.');
            }

            if (doc.data().status === status) {
                return;
            }

            tr.update(ref, {

                status,

                updatedAt: Date.now(),

                updatedBy: c.id

            });

        });

        check(c);
    }

    return {
        context,
        list,
        owners,
        create,
        setStatus
    };

})();


// ======================================================
// FIREBASE TASKS VIEW
// ======================================================

window.OrionFirebaseTasksView = (() => {

    const api = window.OrionFirebaseTasks;
    const legacy = V.tasks;

    let state = null;
    let opening = false;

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

    // Load tasks and customers

    async function load(s) {

        if (!s || s.status === 'loading') return;

        s.status = 'loading';
        s.error = '';
        s.rows = [];
        s.customers = [];

        try {

            const [rows, customers] = await Promise.all([

                api.list(),

                window.OrionFirebaseCustomers.list()

            ]);

            if (state !== s || key() !== s.key) return;

            s.rows = rows;
            s.customers = customers;
            s.status = 'ready';

        } catch (e) {

            if (state !== s || key() !== s.key) return;

            s.error = e.message || 'Unable to load tasks.';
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

    function refreshTasks() {

        const s = current();

        if (!s) return;

        load(s);

        render();
    }

    ACT.refreshFirebaseTasks = refreshTasks;

    // Integrate existing task UI

    V.tasks = (id, u) => {

        const s = current();

        if (!s) {
            return ph(
                'Tasks and follow-ups',
                'Task access unavailable.'
            );
        }

        if (s.status === 'idle') {
            load(s);
        }

        const msg =
            s.status === 'ready'
                ? 'Data source: Cloud Firestore'
                : s.status === 'error'
                    ? s.error
                    : 'Loading follow-ups from Firebase...';

        const bar =
            '<div class="row" style="margin-bottom:12px">' +
            '<span class="mut sm">' + esc(msg) + '</span>' +
            '<span class="sp"></span>' +
            btn('Refresh', 'refreshFirebaseTasks') +
            '</div>';

        if (s.status !== 'ready') {

            return bar + empty(
                s.status === 'error'
                    ? 'Unable to load tasks'
                    : 'Loading tasks'
            );
        }

        const original = Q.tasks;

        Q.tasks = () => s.rows;

        try {

            return bar +
                window.OrionFirebaseCustomers.withRows(

                    s.customers,

                    () => legacy(id, u)

                );

        } finally {

            Q.tasks = original;

        }
    };

    // New follow-up modal

    ACT.taskM = async d => {

        if (
            d.ref &&
            !/^TCK-[A-Za-z0-9]{20}$/.test(d.ref)
        ) {
            toast(
                'Follow-ups from demo interactions are not migrated yet.',
                1
            );

            return;
        }

        if (
            opening ||
            !can('tasks', 'create')
        ) return;

        opening = true;

        const k = key();
        const route = location.hash;

        try {

            const [customers, tickets, owners] =
                await Promise.all([

                    window.OrionFirebaseCustomers.list(),

                    window.OrionFirebaseTickets.getTickets(),

                    api.owners()

                ]);

            if (
                key() !== k ||
                location.hash !== route
            ) return;

            formModal(

                'New follow-up',

                'task',

                [

                    {
                        l: 'Title',
                        n: 'title',
                        req: 1,
                        w: 1
                    },

                    {
                        l: 'Due',
                        n: 'dueAt',
                        t: 'datetime-local',
                        req: 1,
                        v: localIso(now() + DAY)
                    },

                    {
                        l: 'Priority',
                        n: 'priority',
                        t: 'select',
                        o: PRIOS,
                        v: 'Medium'
                    },

                    ...(owners.length > 1 ? [{

                        l: 'Assign to',
                        n: 'ownerId',
                        t: 'select',

                        o: owners.map(
                            x => [x.id, x.name]
                        ),

                        w: 1

                    }] : []),

                    {
                        l: 'Customer (optional)',
                        n: 'customerId',
                        t: 'select',

                        o: [
                            ['', 'None'],
                            ...customers.map(
                                c => [c.id, c.name]
                            )
                        ],

                        v: d.cus || '',
                        w: 1
                    },

                    {
                        l: 'Ticket (optional)',
                        n: 'refId',
                        t: 'select',

                        o: [
                            ['', 'None'],
                            ...tickets.map(
                                t => [
                                    t.id,
                                    t.id + ' — ' + t.subject
                                ]
                            )
                        ],

                        v: d.ref || '',
                        w: 1
                    },

                    {
                        l: 'Notes',
                        n: 'notes',
                        t: 'area',
                        w: 1
                    }

                ],

                {
                    save: 'Save follow-up',
                    sub: 'Choose an existing Firebase customer or ticket, or leave both empty.'
                }

            );

        } catch (e) {

            toast(e.message, 1);

        } finally {

            opening = false;

        }
    };

    // Save follow-up

    FORMS.task = async (p, d, f) => {

        const button = f.querySelector(
            'button:not([type="button"])'
        );

        if (button?.disabled) return;

        if (button) button.disabled = true;

        try {

            await api.create(p);

            pop();

            toast('Follow-up saved to Firebase.');

            refreshTasks();

        } catch (e) {

            throw new Invalid(e.message);

        } finally {

            if (button) button.disabled = false;

        }
    };

    // Toggle task status

    CHG.tsk = async (d, el) => {

        if (el.disabled) return;

        el.disabled = true;

        const target = el.checked
            ? 'Done'
            : 'Open';

        try {

            await api.setStatus(d.id, target);

            toast('Task updated in Firebase.');

            refreshTasks();

        } catch (e) {

            el.checked = !el.checked;

            toast(e.message, 1);

        } finally {

            el.disabled = false;

        }
    };

    // Sidebar overdue task indicator

    function badge(u) {

        const s = current();

        if (!s) return 0;

        if (s.status === 'idle') {
            load(s);
        }

        return s.status === 'ready'

            ? s.rows.filter(t =>

                t.ownerId === u.id &&
                t.status === 'Open' &&
                t.dueAt < now()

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
        refresh: refreshTasks
    };

})();