'use strict';

window.OrionFirebaseTickets = (() => {

    function workflowAllows(wf, from, to, role) {
        return Array.isArray(wf?.transitions?.[from]) &&
            wf.transitions[from].includes(to) &&
            Array.isArray(wf?.roles?.[to]) &&
            wf.roles[to].includes(role);
    }

    async function requireTransition(tr, db, from, to, role) {
        const snap = await tr.get(
            db.collection("settings").doc("ticketTransitions")
        );

        if (!snap.exists ||
            !workflowAllows(snap.data().wf, from, to, role)) {
            throw new Error(
                "This status change is disabled by the Administrator."
            );
        }
    }

    const TICKET_PRIORITIES = [
    "Low",
    "Medium",
    "High",
    "Urgent"
    ];


    async function createTicket(payload) {

        const firebaseContext = window.OrionFirebase;

        if (!firebaseContext?.ready) {
            throw new Error("Firebase is not ready.");
        }

        const { auth, db } = firebaseContext;

        const user = auth.currentUser;

        const profile =
            window.OrionFirebaseSession.getProfile();

        const crmUser = me();

        // Validate authentication
        if (!user || !profile || !crmUser) {
            throw new Error("Your session has ended.");
        }

        // Validate role and account status
        if (
            profile.active !== true ||
            profile.roleId !== "agent" ||
            crmUser.roleId !== "agent"
        ) {
            throw new Error("Agent access required.");
        }

        if (!can("tickets", "create")) {
            throw new Error(
                "You do not have permission to create tickets."
            );
        }

        if (crmUser.id !== profile.legacyId) {
            throw new Error("Invalid CRM user mapping.");
        }

        // Validate ticket fields
        const subject =
            String(payload.subject || "").trim();

        const desc =
            String(payload.desc || "").trim();

        if (!subject || subject.length > 200) {
            throw new Error("Enter a valid ticket subject.");
        }

        if (!desc || desc.length > 5000) {
            throw new Error("Enter a valid ticket description.");
        }

        if (!/^CUS-(?:1001|[A-Za-z0-9]{20})$/.test(payload.customerId || "")) {
            throw new Error("Select a valid Firebase customer.");
        }

        const categoryId=String(payload.categoryId||"");
        const [categorySnapshot,deptSnapshot]=await Promise.all([
            db.collection("categories").doc(categoryId).get({source:"server"}),
            db.collection("departments").doc(payload.deptId).get({source:"server"})
        ]);
        if(!categorySnapshot.exists || !deptSnapshot.exists)throw Error("Category or department is unavailable. Reopen the form.");
        const category=categorySnapshot.data().name;

        if (!TICKET_PRIORITIES.includes(payload.priority)) {
    throw new Error("Invalid ticket priority.");
}

const slaSnapshot = await db
    .collection("settings")
    .doc("ticketSla")
    .get({ source: "server" });

if (!slaSnapshot.exists) {
    throw new Error("Ticket SLA configuration not found.");
}

const slaHours = slaSnapshot.data().slaHours;
const hours = slaHours?.[payload.priority];

if (
    !Number.isSafeInteger(hours) ||
    hours < 1 ||
    hours > 8760
) {
    throw new Error("Invalid ticket SLA configuration.");
}

if (auth.currentUser?.uid !== user.uid) {
    throw new Error("Your session has changed.");
}

        // Generate unique ticket ID
        const uniqueId =
            db.collection("tickets").doc().id;

        const ref = db.collection("tickets")
            .doc("TCK-" + uniqueId);

        const createdAt = Date.now();

        const createdBy = crmUser.id;

        // Build ticket using the existing CRM structure
        const ticket = {

            id: ref.id,

            subject,
            desc,

            customerId: payload.customerId,
            interactionId: payload.interactionId || null,

            category,
            categoryId,
            sub: "",

            priority: payload.priority,
            status: "Open",

            deptId: payload.deptId,
            assigneeId: null,

            createdBy,
            createdAt,

            dueAt: createdAt + hours * 3600000,

            resolution: "",
            verified: null,

            parentId: null,

            remarks: [],
            docs: [],
            escalations: [],

            history: [{
                at: createdAt,
                by: createdBy,
                action: "Created",
                detail: payload.interactionId

    ? "Opened from " + payload.interactionId

    : "Opened manually"
            }]
        };

        // Save ticket to Cloud Firestore
        // Save ticket and interaction relationship

if (ticket.interactionId) {

    if (
        !/^INT-[A-Za-z0-9]{20}$/.test(
            ticket.interactionId
        )
    ) {
        throw new Error('Invalid interaction ID.');
    }

    const interactionRef = db

        .collection('interactions')

        .doc(ticket.interactionId);

    await db.runTransaction(async transaction => {

        const snapshot =
            await transaction.get(interactionRef);

        if (!snapshot.exists) {
            throw new Error('Interaction not found.');
        }

        const interaction = snapshot.data();

        if (
            auth.currentUser?.uid !== user.uid ||
            interaction.agentId !== createdBy ||
            interaction.source !== 'pilot' ||
            interaction.customerId !== ticket.customerId
        ) {
            throw new Error('Interaction access denied.');
        }

        if (
            !['active', 'pending'].includes(
                interaction.status
            )
        ) {
            throw new Error(
                'Interaction must be active or pending.'
            );
        }

        if (interaction.ticketId) {
            throw new Error(
                'This interaction already has a ticket.'
            );
        }

        transaction.set(ref, ticket);

        transaction.update(interactionRef, {
            ticketId: ticket.id
        });

    });

} else {

    await ref.set(ticket);

}

        console.log(
            "[Orion Firebase] Ticket saved:",
            ref.id
        );

        return ticket;
    }

    async function getTickets() {

        const { auth, db, ready } =
            window.OrionFirebase;

        const user = auth.currentUser;

        const profile =
            window.OrionFirebaseSession.getProfile();

        const crmUser = me();

        if (
            !ready ||
            !user ||
            !profile ||
            !crmUser ||
            profile.active !== true ||
            profile.legacyId !== crmUser.id ||
            profile.roleId !== crmUser.roleId
        ) {
            throw new Error("Invalid CRM session.");
        }

        if (!can("tickets", "view")) {
            throw new Error("Ticket access denied.");
        }

        const uid = user.uid;

        let query = db.collection("tickets");

        switch (profile.roleId) {

            case "agent":

                query = query.where(
                    "createdBy",
                    "==",
                    crmUser.id
                );

                break;

            case "backroom":

                if (
                    !Array.isArray(profile.depts) ||
                    profile.depts.length === 0
                ) {
                    return [];
                }

                query = query.where(
                    "deptId",
                    "in",
                    profile.depts
                );

                break;

            case "supervisor":

                // Supervisor can read all tickets
                break;

            default:

                throw new Error("Ticket access denied.");
        }

        const snapshot = await query.get({
            source: "server"
        });

        if (auth.currentUser?.uid !== uid) {
            throw new Error("User session has changed.");
        }

        const tickets = snapshot.docs.map(doc => ({
            ...doc.data(),
            id: doc.id
        }));

        console.log(
            "[Orion Firebase] Tickets loaded:",
            tickets.length
        );

        return tickets;
    }

async function updateTicketStatus(ticketId, nextStatus, resolution="", details={}) {
    const {auth, db} = window.OrionFirebase;
    const profile = window.OrionFirebaseSession.getProfile(), u=me();
    const uid=auth.currentUser?.uid;
    if (!uid || !profile || profile.uid!==uid || profile.legacyId!==u?.id ||
        profile.roleId!==u.roleId || !can("tickets","edit") ||
        !["backroom","supervisor"].includes(u.roleId)) throw Error("Ticket edit access denied.");

    await db.runTransaction(async tr => {
        const ref=db.collection("tickets").doc(ticketId);
        const snap=await tr.get(ref);
        if (!snap.exists || auth.currentUser?.uid!==uid) throw Error("Ticket unavailable.");
        const old=snap.data(), from=old.status, at=Date.now();
        const backroom=u.roleId==="backroom", own=old.assigneeId===u.id;
        if (backroom && !profile.depts.includes(old.deptId)) throw Error("Outside your department.");
        await requireTransition(tr,db,from,nextStatus,u.roleId);
        let patch={status:nextStatus}, action="Status", detail=from+" to "+nextStatus;
        const reason=String(details.reason||"").trim();
        if(nextStatus==="On Progress" && backroom &&
            ["Open","Assigned","Pending","Escalated","Reopened"].includes(from) &&
            (old.assigneeId===null || own)) {
            patch.assigneeId=u.id;
        } else if(nextStatus==="Pending" && backroom && own && ["Assigned","On Progress"].includes(from)) {
            // Keep current assignee.
        } else if(nextStatus==="Resolved" && backroom && own && ["On Progress","Pending"].includes(from)) {
            const text=String(resolution).trim();
            if(!text || text.length>5000) throw Error("Enter a valid resolution.");
            Object.assign(patch,{resolution:text,resolvedAt:at,verified:null});
            action="Resolved";
        } else if(nextStatus==="Assigned" && can("tickets","assign") &&
            ["Open","Escalated","Reopened"].includes(from) && old.assigneeId===null) {
            const a=await tr.get(db.collection("staff").doc(String(details.assigneeId||"")));
            if(!a.exists || !a.data().active || a.data().roleId!=="backroom" ||
                !a.data().depts.includes(old.deptId)) throw Error("Choose an active Backroom in this department.");
            patch.assigneeId=a.id; action="Assigned"; detail="To "+a.id;
        } else if(nextStatus==="Escalated" && can("tickets","transfer") &&
            ["Open","Assigned","On Progress","Pending"].includes(from) &&
            (!backroom || old.assigneeId===null || own)) {
            const dept=String(details.deptId||"");
            if(!dept || dept===old.deptId || !reason || reason.length>1000) throw Error("Choose another department and enter a reason.");
            const target=await tr.get(db.collection("departments").doc(dept));
            if(!target.exists) throw Error("Department unavailable.");
            Object.assign(patch,{deptId:dept,assigneeId:null,
                escalations:[...(old.escalations||[]),{from:old.deptId,to:dept,by:u.id,at,reason}]});
            action="Escalated"; detail=old.deptId+" to "+dept+": "+reason;
        } else if(nextStatus==="Reopened" && !backroom && can("tickets","approve") &&
            ["Resolved","Closed"].includes(from)) {
            if(!reason || reason.length>1000) throw Error("Enter a reopen reason.");
            Object.assign(patch,{assigneeId:null,verified:null,resolvedAt:null,closedAt:null});
            action="Reopened"; detail=reason;
        } else throw Error("Invalid ticket status change.");
        if(auth.currentUser?.uid!==uid) throw Error("Session changed.");
        patch.history=[...old.history,{at,by:u.id,action,detail}];
        tr.update(ref,patch);
    });
    return nextStatus;
}

async function finalizeTicket(ticketId, mode) {

    const { auth, db } =
        window.OrionFirebase;

    const firebaseUser = auth.currentUser;

    const profile =
        window.OrionFirebaseSession.getProfile();

    const crmUser = me();

    if (
        !firebaseUser ||
        !profile ||
        !crmUser ||
        profile.active !== true ||
        profile.legacyId !== crmUser.id ||
        profile.roleId !== crmUser.roleId
    ) {
        throw new Error("Invalid CRM session.");
    }

    const ref = db.collection("tickets")
        .doc(ticketId);

    await db.runTransaction(async transaction => {

        const snapshot =
            await transaction.get(ref);

        if (!snapshot.exists) {
            throw new Error("Ticket not found.");
        }

        if (
            auth.currentUser?.uid !== firebaseUser.uid
        ) {
            throw new Error("User session has changed.");
        }

        const ticket = snapshot.data();

        if (ticket.status !== "Resolved") {
            throw new Error(
                "Ticket must be resolved first."
            );
        }

        const at = Date.now();

        let changes;

        // Verify ticket
        if (mode === "verify") {

            const allowed =

                (
                    crmUser.roleId === "agent" &&
                    can("tickets", "edit") &&
                    ticket.createdBy === crmUser.id
                )

                ||

                (
                    crmUser.roleId === "supervisor" &&
                    can("tickets", "approve")
                );

            if (
                !allowed ||
                ticket.verified ||
                ticket.assigneeId === crmUser.id
            ) {
                throw new Error(
                    "Ticket verification is not allowed."
                );
            }

            changes = {

                verified: {

                    by: crmUser.id,

                    at
                },

                history: [
                    ...ticket.history,
                    {
                        at,
                        by: crmUser.id,
                        action: "Verified",
                        detail: "Outcome confirmed"
                    }
                ]
            };

        // Close ticket
        } else if (mode === "close") {

            const allowed =

                (
                    crmUser.roleId === "backroom" &&
                    ticket.assigneeId === crmUser.id &&
                    profile.depts.includes(ticket.deptId)
                )

                ||

                crmUser.roleId === "supervisor";

            if (
                !allowed ||
                !can("tickets", "edit")
            ) {
                throw new Error(
                    "Ticket closing is not allowed."
                );
            }

            const workflowSnapshot = await transaction.get(
    db.collection("settings").doc("ticketWorkflow")
);

if (
    !workflowSnapshot.exists ||
    typeof workflowSnapshot.data().requireVerify !== "boolean"
) {
    throw new Error("Workflow configuration unavailable.");
}

const requireVerify =
    workflowSnapshot.data().requireVerify;

if (requireVerify && !ticket.verified) {

    throw new Error(
        "Ticket must be verified before closing."
    );
}

            changes = {

                status: "Closed",

                closedAt: at,

                history: [
                    ...ticket.history,
                    {
                        at,
                        by: crmUser.id,
                        action: "Closed",
                        detail: "Resolved to Closed"
                    }
                ]
            };

        } else {

            throw new Error(
                "Invalid finalization action."
            );

        }

        if (mode === "close") {
            await requireTransition(
                transaction, db, ticket.status, "Closed", crmUser.roleId
            );
        }

        transaction.update(ref, changes);

    });

    console.log(
        "[Orion Firebase] Ticket finalized:",
        ticketId,
        mode
    );

    return true;
}

return {
    createTicket,
    getTickets,
    updateTicketStatus,
    finalizeTicket,
    workflowAllows
};

})();

// Integrate existing ticket form with Firebase
FORMS.newTicket = async function (p, d, f) {

    const currentUser = me();

    if (!currentUser) {
        throw new Invalid("Your session has ended.");
    }

    // Do not fall back to local ticket creation.
    if (currentUser.roleId !== "agent") {
        throw new Invalid("Only Agent can create Firebase manual tickets at this stage.");
    }

    // Pilot supports standalone manual tickets
    if (d.parent) {

    throw new Invalid(
        "Child ticket creation is not migrated yet."
    );

}

    const button = f.querySelector(
        "button:not([type='button'])"
    );

    // Prevent duplicate submissions
    if (button?.disabled) {
        return;
    }

    if (button) {
        button.disabled = true;
    }

    try {

        const ticket =
            await window.OrionFirebaseTickets.createTicket({

                ...p,

                customerId: d.cus || p.customerId,

interactionId: d.int || null

            });

        pop();

        toast(
            ticket.id +
            " successfully saved to Firebase."
        );

        window.OrionFirebaseTicketView?.refresh();
        window.OrionFirebaseInboxView?.refresh();

    } catch (error) {

        console.error(
            "[Orion Firebase] Ticket creation failed:",
            error
        );

        throw new Invalid(
            error.message || "Failed to save ticket."
        );

    } finally {

        if (button) {
            button.disabled = false;
        }

    }

};

/* ==========================================
   FIREBASE TICKET VIEW INTEGRATION
========================================== */

window.OrionFirebaseTicketView = (() => {

    const originalView = V.tickets;
    const originalOpenTicket = ACT.openT;
    const originalExport = ACT.expT;

    const originalTicketLog = V.ticketlog;
    const originalActivityLog = V.activity;
    const originalTicketLogExport = ACT.expL;

    const ticketPages = [
    "tickets",
    "ticketlog",
    "activity",
    "customers",
    "journey",
    "tasks"
    ];

    let state = null;

    function sessionKey() {

        const user =
            window.OrionFirebase.auth.currentUser;

        const profile =
            window.OrionFirebaseSession.getProfile();

        const crmUser = me();

        if (
            !user ||
            !profile ||
            !crmUser ||
            profile.active !== true ||
            profile.legacyId !== crmUser.id ||
            profile.roleId !== crmUser.roleId ||
            !can("tickets", "view")
        ) {
            return null;
        }

        if (
            !["agent", "backroom", "supervisor"]
                .includes(profile.roleId)
        ) {
            return null;
        }

        return JSON.stringify([
            user.uid,
            profile.legacyId,
            profile.roleId,
            profile.depts || []
        ]);
    }

    function clearState() {

        state = null;

        S._tk = [];
        S._tl = [];

    }

    function getState() {

        const key = sessionKey();

        if (!key) {
            clearState();
            return null;
        }

        if (!state || state.key !== key) {

            state = {
                key,
                status: "idle",
                rows: [],
                customers: [],
                error: ""
            };
        }

        return state;
    }

    async function loadTickets(current) {

        if (!current ||
            current.status === "loading") {
            return;
        }

        current.status = "loading";
        current.rows = [];
        current.customers = [];
        current.error = "";

        S._tk = [];

        try {

            const [tickets, customers] = await Promise.all([
                window.OrionFirebaseTickets.getTickets(),
                window.OrionFirebaseCustomers.list()
            ]);

            if (
                state !== current ||
                sessionKey() !== current.key
            ) {
                return;
            }

            current.rows = tickets;
            current.customers = customers;
            current.status = "ready";

        } catch (error) {

            if (
                state !== current ||
                sessionKey() !== current.key
            ) {
                return;
            }

            current.rows = [];
            current.status = "error";

            current.error =
                error.message || "Unable to load tickets.";

            console.error(
                "[Orion Firebase]",
                error
            );
        }

        if (
            state === current &&
            sessionKey() === current.key &&
            ticketPages.includes(parse().p)
        ) {
            render();
        }
    }

    // Manual refresh
    function refreshTickets() {

        if (["customers","journey"].includes(parse().p)) {
            window.OrionFirebaseCustomerView?.refresh();
        }

        if (!ticketPages.includes(parse().p)) {
            return;
        }

        const current = getState();

        if (!current ||
            current.status === "loading") {
            return;
        }

        loadTickets(current);

        render();
    }

    ACT.refreshFirebaseTickets =
        refreshTickets;

    // Reuse the original Tickets view
    V.tickets = function (id, user) {

        const current = getState();

        if (!current) {

            return ph(
                "Tickets",
                "Ticket access unavailable."
            );
        }

        if (current.status === "idle") {
            loadTickets(current);
        }

        let message = "Data source: Cloud Firestore";

        if (current.status === "loading") {

            message = "Loading tickets from Firebase...";

        } else if (current.status === "error") {

            message = current.error;

        }

        const toolbar = `
            <div class="row"
                style="margin-bottom:12px">

                <span class="mut sm">
                    ${esc(message)}
                </span>

                <span class="sp"></span>

                ${btn(
                    "Refresh",
                    "refreshFirebaseTickets"
                )}

            </div>
        `;

        // Temporarily supply Firestore tickets
        // to the original synchronous view.
        const originalQuery = Q.tickets;

        Q.tickets = () => current.rows;

        try {

            const html = window.OrionFirebaseCustomers.withRows(
                current.customers,
                () => originalView(current.status === "ready" ? id : null, user)
            );

            return toolbar + html;

        } finally {

            // Restore the legacy query for
            // modules not migrated yet.
            Q.tickets = originalQuery;

        }
    };

    // Open Firebase ticket details
    ACT.firebaseWorkflowM = async function(data) {
        const current=getState(), ticket=current?.rows.find(x=>x.id===data.id);
        if(!ticket || !can("tickets","edit")) return;
        const key=sessionKey(), db=window.OrionFirebase.db, fields=[];
        try {
            if(data.next==="Assigned") {
                // Existing staff IDs only; validate each against cloud staff.
                const docs=await db.collection("staff").get({source:"server"});
                const rows=docs.docs.map(doc=>doc.data());
                const options=rows.filter(x=>x?.active && x.roleId==="backroom" &&
                    x.depts?.includes(ticket.deptId)).map(x=>[x.id,x.name]);
                if(!options.length) throw Error("No active Backroom in this department.");
                fields.push({n:"assigneeId",l:"Assignee",t:"select",o:options,req:1});
            } else if(data.next==="Escalated") {
                const docs=await db.collection("departments").get({source:"server"});
                const options=docs.docs.filter(x=>x.id!==ticket.deptId).map(x=>[x.id,x.data().name]);
                if(!options.length) throw Error("No other department available.");
                fields.push({n:"deptId",l:"Department",t:"select",o:options,req:1});
            }
            if(["Escalated","Reopened"].includes(data.next))
                fields.push({n:"reason",l:"Reason",t:"area",req:1,w:1});
            if(sessionKey()!==key) return;
            formModal("Set "+data.next,"firebaseWorkflowForm",fields,
                {d:{id:data.id,next:data.next},save:"Confirm "+data.next});
        } catch(e) { toast(e.message,1); }
    };
    FORMS.firebaseWorkflowForm=async function(p,d,f) {
        const button=f.querySelector("button[type='submit'],button.btn.p");
        if(button?.disabled) return;
        if(button) button.disabled=true;
        try {
            await window.OrionFirebaseTickets.updateTicketStatus(d.id,d.next,"",p);
            closeAll(); toast("Ticket is now "+d.next); refreshTickets();
        } catch(e) { throw new Invalid(e.message); }
        finally { if(button) button.disabled=false; }
    };

    ACT.openT = async function (data) {

        const cloudId =
            /^TCK-[A-Za-z0-9]{20}$/.test(data.id);

        if (
            !cloudId &&
            parse().p !== "tickets"
        ) {
            return originalOpenTicket(data);
        }

        const current = getState();

        let ticket = current?.status === "ready"
            ? current.rows.find(t => t.id === data.id)
            : null;

        if (!ticket && cloudId && current && current.status !== "loading") {
            const route = location.hash;
            await loadTickets(current);
            if (state !== current || sessionKey() !== current.key || location.hash !== route) return;
            ticket = current.rows.find(t => t.id === data.id);
        }

        if (!ticket) {
            toast("Firebase ticket is not available.", 1);
            return;
        }

        const key = current.key;

        const route = location.hash;

let requireVerify = true;
let wf = null;

try {

    const transitionSnapshot = await window.OrionFirebase.db
        .collection("settings")
        .doc("ticketTransitions")
        .get({source:"server"});

    wf = transitionSnapshot.exists
        ? transitionSnapshot.data().wf
        : null;
    const workflowSnapshot = await window.OrionFirebase.db
        .collection("settings")
        .doc("ticketWorkflow")
        .get({ source: "server" });

    if (
        workflowSnapshot.exists &&
        typeof workflowSnapshot.data().requireVerify === "boolean"
    ) {
        requireVerify = workflowSnapshot.data().requireVerify;
    }

} catch (error) {
    console.error("[Ticket Workflow]", error);
    toast("Unable to load ticket closing policy.", 1);
    return;
}

if (
    sessionKey() !== key ||
    state?.key !== key ||
    location.hash !== route
) {
    return;
}

        push({

            k: "drawer",

            title: ticket.id,

            html: () => {

                if (
                    sessionKey() !== key ||
                    state?.key !== key
                ) {
                    return head("Access unavailable");
                }

                const t = state.rows.find(
                    item => item.id === data.id
                );

                if (!t) {
                    return head("Ticket unavailable");
                }

                return head(
                    t.id,
                    "Cloud Firestore"
                ) + `

                    <div class="lb">

                        <div class="col">

                            <h3>${esc(t.subject)}</h3>

                            <p class="pre">
                                ${esc(t.desc)}
                            </p>

                            ${
                                t.resolution
                                    ? `
                                        <div class="card">
                                            <h3>Resolution</h3>
                                            <p class="pre">
                                                ${esc(t.resolution)}
                                            </p>
                                        </div>
                                    `
                                    : ""
                            }

                            <dl class="kv">

                                <dt>Customer</dt>
                                <dd>
                                    ${esc(state.customers.find(c => c.id === t.customerId)?.name || t.customerId)}
                                </dd>

                                <dt>Status</dt>
                                <dd>${esc(t.status)}</dd>

                                <dt>Priority</dt>
                                <dd>${esc(t.priority)}</dd>

                                <dt>Category</dt>
                                <dd>${esc(t.category)}</dd>

                                <dt>Department</dt>
                                <dd>
                                    ${esc(dname(t.deptId))}
                                </dd>

                                <dt>Created by</dt>
                                <dd>
                                    ${esc(uname(t.createdBy))}
                                </dd>

                                <dt>Created</dt>
                                <dd>${F.dt(t.createdAt)}</dd>

                                <dt>Due date</dt>
                                <dd>${F.dt(t.dueAt)}</dd>

                                <dt>Assignee</dt>
                                <dd>
                                    ${t.assigneeId
                                        ? esc(uname(t.assigneeId))
                                        : "Unassigned"}
                                </dd>

                                <dt>Verification</dt>

                                <dd>
                                    ${
                                        t.verified
                                            ? "Verified by " +
                                            esc(uname(t.verified.by)) +
                                            " — " +
                                            F.dt(t.verified.at)

                                            : "Not verified"
                                    }
                                </dd>

                            </dl>

                        </div>

                    </div>

                    <div class="lf">

                        ${
                            me()?.roleId === "backroom" &&
                            can("tickets", "edit") &&
                            ["Open","Assigned","Pending","Escalated","Reopened"].includes(t.status) &&
                            window.OrionFirebaseTickets.workflowAllows(wf,t.status,"On Progress",me()?.roleId) &&
                            (t.assigneeId === null || t.assigneeId === me()?.id)

                            ? btn(
                                t.status === "Pending" ? "Resume handling" : "Start handling",
                                "firebaseStartTicket",
                                { id: t.id },
                                "p"
                            )

                            : ""
                        }

                        ${
                            me()?.roleId === "backroom" &&
                            can("tickets", "edit") &&
                            ["On Progress","Pending"].includes(t.status) &&
                            window.OrionFirebaseTickets.workflowAllows(wf,t.status,"Resolved",me()?.roleId) &&
                            t.assigneeId === me().id

                            ? btn(
                                "Resolve ticket",
                                "firebaseResolveTicket",
                                { id: t.id },
                                "p"
                            )

                            : ""
                        }

                        ${
    t.status === "Resolved" &&
    !t.verified &&
    t.assigneeId !== me()?.id &&
    (
        (
            me()?.roleId === "agent" &&
            can("tickets", "edit") &&
            t.createdBy === me()?.id
        )
        ||
        (
            me()?.roleId === "supervisor" &&
            can("tickets", "approve")
        )
    )

    ? btn(
        "Verify ticket",
        "firebaseFinalizeM",
        {
            id: t.id,
            mode: "verify"
        },
        "p"
    )

    : ""
}

${
    t.status === "Resolved" &&
    (!requireVerify || t.verified) &&
    window.OrionFirebaseTickets.workflowAllows(
        wf,t.status,"Closed",me()?.roleId
    ) &&
    can("tickets", "edit") &&
    (
        (
            me()?.roleId === "backroom" &&
            t.assigneeId === me()?.id
        )
        ||
        me()?.roleId === "supervisor"
    )

    ? btn(
        "Close ticket",
        "firebaseFinalizeM",
        {
            id: t.id,
            mode: "close"
        },
        "p"
    )

    : ""
}

                        ${can("tickets","edit") && can("tickets","assign") &&
                           ["backroom","supervisor"].includes(me()?.roleId) && t.assigneeId===null &&
                           ["Open","Escalated","Reopened"].includes(t.status) &&
                           window.OrionFirebaseTickets.workflowAllows(wf,t.status,"Assigned",me()?.roleId)
                           ? btn("Assign","firebaseWorkflowM",{id:t.id,next:"Assigned"},"x") : ""}
                        ${can("tickets","edit") && me()?.roleId==="backroom" && t.assigneeId===me()?.id &&
                           ["Assigned","On Progress"].includes(t.status) &&
                           window.OrionFirebaseTickets.workflowAllows(wf,t.status,"Pending",me()?.roleId)
                           ? btn("Set pending","firebaseWorkflowM",{id:t.id,next:"Pending"},"x") : ""}
                        ${can("tickets","edit") && can("tickets","transfer") &&
                           ["backroom","supervisor"].includes(me()?.roleId) &&
                           (me().roleId==="supervisor" || t.assigneeId===null || t.assigneeId===me().id) &&
                           ["Open","Assigned","On Progress","Pending"].includes(t.status) &&
                           window.OrionFirebaseTickets.workflowAllows(wf,t.status,"Escalated",me()?.roleId)
                           ? btn("Escalate","firebaseWorkflowM",{id:t.id,next:"Escalated"},"x") : ""}
                        ${can("tickets","edit") && can("tickets","approve") && me()?.roleId==="supervisor" &&
                           ["Resolved","Closed"].includes(t.status) &&
                           window.OrionFirebaseTickets.workflowAllows(wf,t.status,"Reopened",me()?.roleId)
                           ? btn("Reopen","firebaseWorkflowM",{id:t.id,next:"Reopened"},"x") : ""}
                        ${btn("Close", "close")}

                    </div>
                `;
            }
        });
    };

    // Protect export against stale ticket data
    ACT.expT = function (data) {

        if (parse().p === "tickets") {

            if (
                !state ||
                state.status !== "ready" ||
                state.key !== sessionKey() ||
                !can("tickets", "export")
            ) {
                toast("Tickets are not available.", 1);
                return;
            }
        }

        if (parse().p === "tickets") {
            return csv('tickets','Tickets',['Ticket','Subject','Customer','Category','Priority','Status','Department','Assignee','Created','Due','Resolved'],
                S._tk.map(t=>[t.id,t.subject,state.customers.find(c=>c.id===t.customerId)?.name||t.customerId,t.category,t.priority,t.status,dname(t.deptId),t.assigneeId?uname(t.assigneeId):'',F.dt(t.createdAt),F.dt(t.dueAt),t.resolvedAt?F.dt(t.resolvedAt):'']));
        }
        return originalExport(data);
    };

    // Clear ticket data when leaving the page
    window.addEventListener("hashchange", () => {

        if (
            !ticketPages.includes(parse().p) &&
            state
        ) {
            clearState();
        }

    });

    // Clear ticket data when authentication changes
    window.OrionFirebase.auth.onAuthStateChanged(
        user => {

            if (
                state &&
                (!user || sessionKey() !== state.key)
            ) {
                clearState();
            }

        }
    );

    /* ==========================================
    FIREBASE LOG INTEGRATION
    ========================================== */

// Shared log toolbar
function logToolbar(current, label) {

    let message = label;

    if (current.status === "loading") {

        message = "Loading data from Firebase...";

    } else if (current.status === "error") {

        message = current.error;

    }

    return `
        <div class="row"
            style="margin-bottom:12px">

            <span class="mut sm">
                ${esc(message)}
            </span>

            <span class="sp"></span>

            ${btn(
                "Refresh",
                "refreshFirebaseTickets"
            )}

        </div>
    `;
}

// Reuse the original Ticket Log view
V.ticketlog = function () {

    if (!can("ticketlog", "view")) {

        S._tl = [];

        return ph(
            "Ticket log",
            "Access denied."
        );
    }

    const current = getState();

    if (!current) {

        S._tl = [];

        return ph(
            "Ticket log",
            "Ticket access unavailable."
        );
    }

    if (current.status === "idle") {

        loadTickets(current);

    }

    const originalQuery = Q.tickets;

    // Supply Firebase tickets to existing Ticket Log
    Q.tickets = () => current.rows;

    try {

        return logToolbar(
            current,
            "Data source: Cloud Firestore"
        ) + originalTicketLog();

    } finally {

        Q.tickets = originalQuery;

    }
};

// Protect Ticket Log export
ACT.expL = function (data) {

    if (
        !state ||
        state.status !== "ready" ||
        state.key !== sessionKey() ||
        !can("ticketlog", "export")
    ) {

        toast("Ticket log is not available.", 1);

        return;
    }

    return originalTicketLogExport(data);
};

// Reuse the original activity log components
V.activity = function (id, user) {

    // Preserve legacy activity for roles
    // without operational ticket access.
    if (
        !["agent", "backroom", "supervisor"]
            .includes(user.roleId)
    ) {

        return originalActivityLog(id, user);

    }

    if (!can("activity", "view")) {

        return ph(
            "My activity log",
            "Access denied."
        );
    }

    const current = getState();

    if (!current) {

        return ph(
            "My activity log",
            "Activity access unavailable."
        );
    }

    if (current.status === "idle") {

        loadTickets(current);

    }

    const labels = {

        Created: "Ticket created",

        Status: "Ticket status changed",

        Assigned: "Ticket assigned",

        Resolved: "Ticket resolved",

        Verified: "Ticket verified",

        Closed: "Ticket closed",

        Escalated: "Ticket escalated",

        Reopened: "Ticket reopened",

        Edited: "Ticket edited"
    };

    // Existing local activity logs
    const localActivities = DB.audit.filter(
        item => item.by === user.id
    );

    // Derive ticket activities from Firestore history
    const firebaseActivities = current.rows.flatMap(

        ticket =>

            (ticket.history || [])

                .map((h, index) => ({
                    history: h,
                    index
                }))

                .filter(item =>
                    item.history.by === user.id
                )

                .map(({ history, index }) => ({

                    id: ticket.id + "-H-" + index,

                    at: history.at,

                    by: history.by,

                    action:
                        labels[history.action]
                        || history.action,

                    target: ticket.id,

                    detail: history.detail || "",

                    ok: true
                }))
    );

    const q = flt("act", "q");

    const activities = [
        ...localActivities,
        ...firebaseActivities
    ].filter(item =>

        has(
            q,
            item.action,
            item.target,
            item.detail
        )

    );

    return logToolbar(

        current,

        "Ticket activities: Firebase | Other activities: local"

    ) + ph(

        "My activity log",

        "Everything you did in Kanalia, recorded automatically"

    ) + filters("act", [{

        t: "search",

        n: "q",

        l: "Search activity"

    }]) + logT("act", activities);
};

return {
    refresh: refreshTickets
};

})();

/* ==========================================
   BACKROOM TICKET ACTIONS
========================================== */

// Start handling ticket
ACT.firebaseStartTicket = async function (data) {

    try {

        await window.OrionFirebaseTickets
            .updateTicketStatus(
                data.id,
                "On Progress"
            );

        closeAll();

        toast("Ticket is now On Progress.");

        window.OrionFirebaseTicketView.refresh();

    } catch (error) {

        console.error(error);

        toast(error.message, 1);

        window.OrionFirebaseTicketView.refresh();

    }
};

// Open resolution form
ACT.firebaseResolveTicket = function (data) {

    formModal(
        "Resolve ticket",
        "firebaseResolveForm",
        [{
            n: "resolution",
            l: "Resolution",
            t: "area",
            req: 1,
            w: 1
        }],
        {
            d: {
                id: data.id
            },
            save: "Resolve ticket"
        }
    );
};

// Submit resolution
FORMS.firebaseResolveForm = async function (p, d, f) {

    const button = f.querySelector(
        "button:not([type='button'])"
    );

    if (button?.disabled) {
        return;
    }

    if (button) {
        button.disabled = true;
    }

    try {

        await window.OrionFirebaseTickets
            .updateTicketStatus(
                d.id,
                "Resolved",
                p.resolution
            );

        closeAll();

        toast("Ticket successfully resolved.");

        window.OrionFirebaseTicketView.refresh();

    } catch (error) {

        console.error(error);

        throw new Invalid(error.message);

    } finally {

        if (button) {
            button.disabled = false;
        }

    }
};

/* ==========================================
   TICKET FINALIZATION ACTIONS
========================================== */

ACT.firebaseFinalizeM = function (data) {

    const verifying = data.mode === "verify";

    confirmM(

        verifying
            ? "Verify ticket"
            : "Close ticket",

        verifying
            ? "Confirm that the ticket resolution is correct."
            : "Confirm that this ticket can be closed.",

        verifying
            ? "Verify ticket"
            : "Close ticket",

        "firebaseFinalize",

        {
            id: data.id,
            mode: data.mode
        }
    );
};

FORMS.firebaseFinalize = async function (p, d, f) {

    const button = f.querySelector(
        "button:not([type='button'])"
    );

    if (button?.disabled) {
        return;
    }

    if (button) {
        button.disabled = true;
    }

    try {

        await window.OrionFirebaseTickets
            .finalizeTicket(d.id, d.mode);

        closeAll();

        toast(
            d.mode === "verify"
                ? "Ticket successfully verified."
                : "Ticket successfully closed."
        );

        window.OrionFirebaseTicketView.refresh();

    } catch (error) {

        console.error(error);

        throw new Invalid(error.message);

    } finally {

        if (button) {
            button.disabled = false;
        }
    }
};
